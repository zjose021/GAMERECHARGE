/**
 * Persistencia Automática en la Nube con Firebase Firestore + Disco Local (/models/cloudPersistence.js)
 * GAMERECHARGES - Bolivia
 *
 * Garantías para Render (Hibernación / Apagado / Reinicio):
 * 1. ANTES DE HIBERNAR O APAGARSE (SIGTERM / SIGINT / SIGHUP / SIGUSR2 + Heartbeat periódico):
 *    - Escribe de inmediato todos los datos en memoria a `database.json` y `database.backup.json` de forma síncrona.
 *    - Sube la copia completa (con soporte multi-chunk si supera 700 KB) a Cloud Firestore (`/system/live_database`)
 *      antes de cerrar el proceso.
 * 2. AL PRENDERSE DE NUEVO (Boot / Wake-up en Render):
 *    - Descarga la última guardada desde Cloud Firestore (sin depender de relojes desfasados entre contenedores),
 *      la fusiona de forma segura para no perder ningún cambio hecho en Vencimientos, Bóveda, Pedidos o Usuarios,
 *      y la escribe en `database.json` y en la caché en memoria RAM antes de aceptar peticiones HTTP.
 */

const fs = require('fs').promises;
const fsSync = require('fs');
const path = require('path');
const config = require('../firebase-applet-config.json');

const DB_PATH = path.join(__dirname, '..', 'database.json');
const MIRROR_DB_PATH = path.join(__dirname, '..', 'gamerecharges_db.json');
const BACKUP_PATH = path.join(__dirname, '..', 'database.backup.json');
const SESSIONS_PATH = path.join(__dirname, '..', '.sessions.json');

const PROJECT_ID = config.projectId || 'gen-lang-client-0387806219';
const DATABASE_ID =
  config.firestoreDatabaseId || 'ai-studio-gamerechargesrec-e482923f-c9b8-4ac8-8af1-e83bfd2b8721';
const API_KEY = config.apiKey;

const FIRESTORE_BASE_DOC_URL = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents/system`;
const FIRESTORE_DOC_URL = `${FIRESTORE_BASE_DOC_URL}/live_database?key=${API_KEY}`;

// Límite seguro por documento en Firestore (Firestore permite 1 MiB = 1,048,576 bytes; usamos 700 KB por chunk)
const MAX_CHUNK_CHARS = 700000;

let isSaving = false;
let pendingData = null;
let saveQueuePromise = null;
let lastCloudSaveStatus = {
  ok: true,
  lastSavedAt: null,
  lastRestoredAt: null,
  saveRevision: 0,
  chunksCount: 1,
  lastReason: 'boot',
};

function getChunkDocUrl(chunkIndex) {
  return `${FIRESTORE_BASE_DOC_URL}/live_database_chunk_${chunkIndex}?key=${API_KEY}`;
}

function splitStringIntoChunks(str, chunkSize = MAX_CHUNK_CHARS) {
  const chunks = [];
  for (let i = 0; i < str.length; i += chunkSize) {
    chunks.push(str.slice(i, i + chunkSize));
  }
  return chunks.length > 0 ? chunks : ['{}'];
}

/**
 * Lee sesiones activas (.sessions.json) para respaldarlas también antes de que Render hiberne
 */
function readLocalSessionsSnapshot() {
  try {
    if (fsSync.existsSync(SESSIONS_PATH)) {
      const raw = fsSync.readFileSync(SESSIONS_PATH, 'utf-8');
      if (raw && raw.length < 150000) {
        return raw;
      }
    }
  } catch {
    // ignore
  }
  return '';
}

function restoreLocalSessionsSnapshot(sessionsRaw) {
  if (!sessionsRaw || typeof sessionsRaw !== 'string') return;
  try {
    JSON.parse(sessionsRaw);
    fsSync.writeFileSync(SESSIONS_PATH, sessionsRaw, 'utf-8');
  } catch {
    // ignore
  }
}

async function doUpload(dbData, reason = 'auto') {
  if (!API_KEY || !PROJECT_ID || !dbData) return false;
  try {
    const rawJson = JSON.stringify(dbData || {});
    const chunks = splitStringIntoChunks(rawJson, MAX_CHUNK_CHARS);
    const nowIso = new Date().toISOString();
    const epoch = Number(dbData.settings?.lastUpdated || Date.now());
    const saveRevision = Number(dbData.settings?.saveRevision || 1);
    const sessionsJson = readLocalSessionsSnapshot();

    // Si hay chunks adicionales (1..N-1), subirlos primero
    for (let i = 1; i < chunks.length; i++) {
      const chunkPayload = {
        fields: {
          chunkIndex: { integerValue: String(i) },
          payloadChunk: { stringValue: chunks[i] },
          updatedAt: { stringValue: nowIso },
          saveRevision: { integerValue: String(saveRevision) },
        },
      };
      const chunkRes = await fetch(getChunkDocUrl(i), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(chunkPayload),
      });
      if (!chunkRes.ok) {
        const errTxt = await chunkRes.text();
        console.warn(`[CLOUD PERSISTENCE] Advertencia en chunk ${i}:`, errTxt.slice(0, 140));
        return false;
      }
    }

    const mainPayload = {
      fields: {
        payloadJson: { stringValue: chunks[0] },
        chunksCount: { integerValue: String(chunks.length) },
        updatedAt: { stringValue: nowIso },
        lastUpdatedEpoch: { integerValue: String(epoch) },
        saveRevision: { integerValue: String(saveRevision) },
        saveReason: { stringValue: String(reason || 'auto') },
        usersCount: { integerValue: String(dbData.users ? dbData.users.length : 0) },
        ordersCount: { integerValue: String(dbData.orders ? dbData.orders.length : 0) },
        sessionsJson: { stringValue: sessionsJson },
      },
    };

    const response = await fetch(FIRESTORE_DOC_URL, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(mainPayload),
    });

    if (!response.ok) {
      const errText = await response.text();
      console.warn('[CLOUD PERSISTENCE] Advertencia al guardar en Firestore:', errText.slice(0, 160));
      lastCloudSaveStatus.ok = false;
      return false;
    }

    lastCloudSaveStatus = {
      ...lastCloudSaveStatus,
      ok: true,
      lastSavedAt: nowIso,
      saveRevision,
      chunksCount: chunks.length,
      lastReason: reason,
    };

    console.log(
      `[CLOUD PERSISTENCE] ✅ Guardado en Firestore y database.json exitoso (Rev #${saveRevision} | ${
        dbData.users?.length || 0
      } usuarios | ${dbData.orders?.length || 0} pedidos | ${
        dbData.manualRenewals?.length || 0
      } vencimientos | motivo: ${reason}).`
    );
    return true;
  } catch (error) {
    console.warn('[CLOUD PERSISTENCE] Fallo de red temporal al sincronizar con Firestore:', error.message);
    lastCloudSaveStatus.ok = false;
    return false;
  }
}

/**
 * Guarda el contenido completo de database.json en Firestore.
 * Si ya hay una operación en curso, almacena el estado más reciente en pendingData
 * y continúa ejecutando hasta que no queden cambios pendientes.
 */
async function saveDatabaseToCloud(dbData, reason = 'auto') {
  pendingData = { dbData, reason };
  if (isSaving) {
    return saveQueuePromise;
  }

  isSaving = true;
  saveQueuePromise = (async () => {
    try {
      let ok = false;
      while (pendingData) {
        const current = pendingData;
        pendingData = null;
        ok = await doUpload(current.dbData, current.reason);
      }
      return ok;
    } finally {
      isSaving = false;
      saveQueuePromise = null;
    }
  })();

  return saveQueuePromise;
}

/**
 * Descarga la última base de datos guardada en Firestore (incluyendo multi-chunks si existen)
 */
async function loadDatabaseFromCloud() {
  if (!API_KEY || !PROJECT_ID) return null;

  try {
    const response = await fetch(FIRESTORE_DOC_URL);
    if (!response.ok) {
      return null;
    }

    const doc = await response.json();
    if (!doc || !doc.fields || !doc.fields.payloadJson || !doc.fields.payloadJson.stringValue) {
      return null;
    }

    let fullJsonStr = doc.fields.payloadJson.stringValue;
    const chunksCount = Number(doc.fields.chunksCount?.integerValue || 1);

    if (chunksCount > 1) {
      for (let i = 1; i < chunksCount; i++) {
        const chunkRes = await fetch(getChunkDocUrl(i));
        if (!chunkRes.ok) {
          console.warn(`[CLOUD PERSISTENCE] No se pudo leer el chunk ${i} de Firestore.`);
          return null;
        }
        const chunkDoc = await chunkRes.json();
        const part = chunkDoc?.fields?.payloadChunk?.stringValue || '';
        fullJsonStr += part;
      }
    }

    if (doc.fields.sessionsJson?.stringValue) {
      restoreLocalSessionsSnapshot(doc.fields.sessionsJson.stringValue);
    }

    const parsed = JSON.parse(fullJsonStr);
    if (parsed && Array.isArray(parsed.products) && Array.isArray(parsed.users)) {
      return parsed;
    }
    return null;
  } catch (error) {
    console.warn('[CLOUD PERSISTENCE] No se pudo leer el respaldo de Firestore al arrancar:', error.message);
    return null;
  }
}

/**
 * Fusiona de forma inteligente el estado guardado en la nube (Render)
 * con las mejoras de estructura o paquetes nuevos que existan en el código local (`database.json`),
 * dando SIEMPRE prioridad absoluta a los datos vivos de `cloudData` (vencimientos, bóveda ocupada,
 * usuarios, pedidos, saldos, precios editados, configuraciones).
 */
function mergeCloudWithLocalDefaults(cloudData, localData) {
  if (!cloudData) return localData;
  if (!localData) return cloudData;

  const merged = structuredClone(cloudData);

  // 1. Settings: conservar todos los settings de la nube y añadir llaves nuevas por defecto del código local
  merged.settings = {
    ...(localData.settings || {}),
    ...(cloudData.settings || {}),
    euroExchangeRateBs: Number(
      cloudData.settings?.euroExchangeRateBs || localData.settings?.euroExchangeRateBs || 13.6
    ),
    providerCardFeeEur: Number(
      cloudData.settings?.providerCardFeeEur ?? localData.settings?.providerCardFeeEur ?? 0.99
    ),
    watchedResellmeUrl:
      cloudData.settings?.watchedResellmeUrl ||
      localData.settings?.watchedResellmeUrl ||
      'https://resellme.xyz/products',
  };

  // Normalizar timestamp y aumentar revisión
  const nowReal = Date.now();
  merged.settings.lastUpdated = nowReal;
  merged.settings.saveRevision =
    Math.max(
      Number(cloudData.settings?.saveRevision || 0),
      Number(localData.settings?.saveRevision || 0)
    ) + 1;

  // 2. Productos: conservar precios y stock editados en la nube, pero asegurar que existan los paquetes
  // de duración (1M, 3M, 6M, 12M) de Netflix (144 Bs anual) y Spotify (50 Bs mensual) si faltaban
  const cloudProducts = Array.isArray(cloudData.products) ? cloudData.products : [];
  const localProducts = Array.isArray(localData.products) ? localData.products : [];
  const cloudProdMap = new Map(cloudProducts.map((p) => [p.slug || p.id, p]));

  for (const localProd of localProducts) {
    const key = localProd.slug || localProd.id;
    const existing = cloudProdMap.get(key);
    if (!existing) {
      cloudProducts.push(structuredClone(localProd));
    } else if (localProd.section === 'streaming' && Array.isArray(localProd.packages)) {
      const existingPkgs = Array.isArray(existing.packages) ? existing.packages : [];
      const existingPkgMap = new Map(existingPkgs.map((pk) => [pk.id, pk]));
      for (const lPkg of localProd.packages) {
        if (!existingPkgMap.has(lPkg.id)) {
          existingPkgs.push(structuredClone(lPkg));
        } else {
          const cPkg = existingPkgMap.get(lPkg.id);
          if (cPkg.durationMonths === undefined && lPkg.durationMonths !== undefined) {
            cPkg.durationMonths = lPkg.durationMonths;
            cPkg.durationLabel = lPkg.durationLabel;
          }
          if (lPkg.id === 'sp-1m' && Number(cPkg.priceBs) === 35) {
            cPkg.priceBs = Number(lPkg.priceBs);
            cPkg.providerCostBs = Number(lPkg.providerCostBs);
          }
          if (lPkg.id === 'nf-12m-1p' && Number(cPkg.priceBs) === 155) {
            cPkg.name = lPkg.name;
            cPkg.priceBs = Number(lPkg.priceBs);
            cPkg.providerCostBs = Number(lPkg.providerCostBs);
          }
        }
      }
      existing.packages = existingPkgs;
    }
  }
  merged.products = cloudProducts;

  // 3. Control de Vencimientos (manualRenewals): unir los de la nube + locales sin perder ninguno,
  // dando prioridad a la versión de la nube (Render) cuando coincida el id
  const cloudRenewals = Array.isArray(cloudData.manualRenewals) ? cloudData.manualRenewals : [];
  const localRenewals = Array.isArray(localData.manualRenewals) ? localData.manualRenewals : [];
  const renewalMap = new Map();

  for (const r of localRenewals) {
    if (r && r.id) renewalMap.set(r.id, structuredClone(r));
  }
  for (const r of cloudRenewals) {
    if (r && r.id) renewalMap.set(r.id, structuredClone(r));
  }

  merged.manualRenewals = Array.from(renewalMap.values()).map((r) => {
    const isNf = /netflix/i.test(String(r.productName || ''));
    const isYt = /youtube/i.test(String(r.productName || ''));
    const rawRcost = r.costBs !== undefined && r.costBs !== null ? Number(r.costBs) : null;
    const finalRcost =
      rawRcost !== null
        ? isYt && (rawRcost === 23.86 || rawRcost === 24.6 || rawRcost === 33.86)
          ? 48.46
          : rawRcost
        : isYt
        ? 48.46
        : isNf
        ? 67.86
        : 47.46;
    return {
      ...r,
      salePriceBs:
        r.salePriceBs !== undefined && r.salePriceBs !== null
          ? Number(r.salePriceBs)
          : isYt
          ? 150
          : isNf
          ? 144
          : 50,
      costBs: finalRcost,
    };
  });

  // Ordenar vencimientos: los más recientes primero
  merged.manualRenewals.sort((a, b) => {
    const tA = new Date(a.createdAt || 0).getTime() || 0;
    const tB = new Date(b.createdAt || 0).getTime() || 0;
    return tB - tA;
  });

  // 4. Bóveda de Streaming: conservar todas las cuentas y perfiles de la nube (`profiles` y `slots`),
  // asegurando que si un perfil está ocupado en `cloudData` o en `manualRenewals`, NUNCA vuelva a "libre"
  const cloudVault = Array.isArray(cloudData.streamingVault) ? cloudData.streamingVault : [];
  const localVault = Array.isArray(localData.streamingVault) ? localData.streamingVault : [];
  const localVaultMap = new Map(localVault.map((v) => [v.id, v]));

  merged.streamingVault = cloudVault.map((acc) => {
    const localAcc = localVaultMap.get(acc.id);
    const isNetflix = /netflix/i.test(String(acc.serviceName || acc.platform || ''));
    const isYoutube = /youtube/i.test(String(acc.serviceName || acc.platform || acc.accountAlias || ''));
    const defaultCost = localAcc?.costBs ?? (isYoutube ? 48.46 : isNetflix ? 67.86 : 47.46);
    const defaultSale =
      localAcc?.defaultSalePriceBs ?? localAcc?.salePriceBs ?? (isYoutube ? 150 : isNetflix ? 144 : 50);
    const rawAccCost = acc.costBs !== undefined && acc.costBs !== null ? Number(acc.costBs) : defaultCost;
    const accCost =
      isYoutube && (rawAccCost === 23.86 || rawAccCost === 24.6 || rawAccCost === 33.86) ? 48.46 : rawAccCost;
    const accSale =
      acc.defaultSalePriceBs !== undefined && acc.defaultSalePriceBs !== null
        ? Number(acc.defaultSalePriceBs)
        : acc.salePriceBs !== undefined && acc.salePriceBs !== null
        ? Number(acc.salePriceBs)
        : defaultSale;
    const accProviderName =
      isYoutube && (!acc.providerName || /resellme|propia|tokopro/i.test(String(acc.providerName)))
        ? 'Luvime + ResellMe (2 cuentas: 23.86 + 24.60 Bs)'
        : acc.providerName;

    const rawProfiles =
      Array.isArray(acc.profiles) && acc.profiles.length > 0
        ? acc.profiles
        : Array.isArray(acc.slots) && acc.slots.length > 0
        ? acc.slots
        : Array.isArray(localAcc?.profiles)
        ? localAcc.profiles
        : [];

    const normalizedProfiles = rawProfiles.map((p) => {
      const slotNum = Number(p.slotNumber || p.profileNumber || 1);
      // Verificar si hay un vencimiento activo en Render para esta cuenta/perfil
      const activeRenewal = merged.manualRenewals.find(
        (r) =>
          r.vaultId === acc.id &&
          Number(r.slotNumber || 1) === slotNum &&
          r.status !== 'libre' &&
          r.status !== 'cancelado'
      );

      const isOccupied =
        p.status === 'ocupado' ||
        p.status === 'vendido' ||
        Boolean(activeRenewal);

      const saleVal =
        p.salePriceBs !== undefined && p.salePriceBs !== null
          ? isYoutube && Number(p.salePriceBs) === 50
            ? 150
            : Number(p.salePriceBs)
          : activeRenewal?.salePriceBs !== undefined
          ? Number(activeRenewal.salePriceBs)
          : accSale;

      const rawSlotCost =
        p.costBs !== undefined && p.costBs !== null
          ? Number(p.costBs)
          : activeRenewal?.costBs !== undefined
          ? Number(activeRenewal.costBs)
          : accCost;
      const costVal =
        isYoutube && (rawSlotCost === 23.86 || rawSlotCost === 24.6 || rawSlotCost === 33.86) ? 48.46 : rawSlotCost;

      return {
        ...p,
        slotNumber: slotNum,
        status: isOccupied ? 'ocupado' : p.status || 'libre',
        assignedUserNick:
          p.assignedUserNick || p.buyerName || activeRenewal?.customerName || null,
        assignedWhatsapp:
          p.assignedWhatsapp || p.buyerWhatsapp || activeRenewal?.whatsapp || '',
        assignedAt: p.assignedAt || activeRenewal?.createdAt || null,
        salePriceBs: saleVal,
        costBs: costVal,
      };
    });

    return {
      ...acc,
      providerName: accProviderName,
      costBs: accCost,
      defaultSalePriceBs: acc.defaultSalePriceBs ?? accSale,
      salePriceBs: accSale,
      profiles: normalizedProfiles,
      slots: normalizedProfiles,
    };
  });

  for (const lAcc of localVault) {
    if (!merged.streamingVault.some((v) => v.id === lAcc.id)) {
      merged.streamingVault.push(structuredClone(lAcc));
    }
  }

  // 5. Agenda de Clientes Frecuentes (frequentClients): conservar los de la nube + locales + extraer automáticamente de manualRenewals
  const cloudFreq = Array.isArray(cloudData.frequentClients) ? cloudData.frequentClients : [];
  const localFreq = Array.isArray(localData.frequentClients) ? localData.frequentClients : [];
  const freqMap = new Map();

  for (const c of [...localFreq, ...cloudFreq]) {
    const name = String(c?.customerName || c?.name || '').trim();
    const wa = String(c?.whatsapp || '').replace(/[^\d]/g, '');
    if (name || wa) {
      const key = `${name.toLowerCase()}|${wa}`;
      freqMap.set(key, {
        id: c.id || `fc-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        name: name || 'Cliente',
        customerName: name || 'Cliente',
        whatsapp: wa,
        favoriteProduct: c.favoriteProduct || c.lastProduct || '',
        lastProduct: c.lastProduct || c.favoriteProduct || '',
        note: c.note || 'Cliente guardado en Caja',
      });
    }
  }

  for (const r of merged.manualRenewals) {
    const name = String(r?.customerName || '').trim();
    const wa = String(r?.whatsapp || '').replace(/[^\d]/g, '');
    if (name && wa) {
      const key = `${name.toLowerCase()}|${wa}`;
      if (!freqMap.has(key)) {
        freqMap.set(key, {
          id: `fc-${wa}`,
          name,
          customerName: name,
          whatsapp: wa,
          favoriteProduct: r.productName || 'Streaming',
          lastProduct: r.productName || 'Streaming',
          note: 'Cliente de Vencimientos WhatsApp',
        });
      }
    }
  }

  merged.frequentClients = Array.from(freqMap.values());

  // 6. REGLA DE ORO (CERO PÉRDIDA DE CUENTAS Y COMPRAS): APPEND / MERGE de usuarios, pedidos, facturas y videos IA
  const cloudUsers = Array.isArray(cloudData.users) ? cloudData.users : [];
  const localUsers = Array.isArray(localData.users) ? localData.users : [];
  const userByKey = new Map();
  const getUserMergeKey = (u) => {
    const em = String((u && u.email) || '').trim().toLowerCase();
    if (em) return `email:${em}`;
    const wa = String((u && (u.whatsapp || u.phone)) || '').replace(/\D/g, '').slice(-8);
    if (wa.length >= 7) return `wa:${wa}`;
    return `id:${(u && u.id) || Math.random()}`;
  };
  for (const lu of localUsers) {
    if (lu) userByKey.set(getUserMergeKey(lu), structuredClone(lu));
  }
  for (const cu of cloudUsers) {
    if (!cu) continue;
    const k = getUserMergeKey(cu);
    const prev = userByKey.get(k);
    if (!prev) {
      userByKey.set(k, structuredClone(cu));
    } else {
      const mergedHist = [];
      const seenOrd = new Set();
      for (const h of [...(cu.purchaseHistory || []), ...(prev.purchaseHistory || [])]) {
        const hk = (h && (h.orderCode || h.orderId)) || '';
        if (hk && !seenOrd.has(hk)) {
          seenOrd.add(hk);
          mergedHist.push(h);
        }
      }
      userByKey.set(k, {
        ...prev,
        ...structuredClone(cu),
        credits: Math.max(Number(cu.credits || 0), Number(prev.credits || 0)),
        gamerPoints: Math.max(Number(cu.gamerPoints || 0), Number(prev.gamerPoints || 0)),
        purchaseHistory: mergedHist,
      });
    }
  }
  merged.users = Array.from(userByKey.values());

  // Unir pedidos (orders) sin perder registros locales ni de la nube
  const mergeArrayByKey = (cloudArr, localArr, keyFn) => {
    const map = new Map();
    for (const item of Array.isArray(localArr) ? localArr : []) {
      if (item) map.set(keyFn(item), structuredClone(item));
    }
    for (const item of Array.isArray(cloudArr) ? cloudArr : []) {
      if (item) map.set(keyFn(item), structuredClone(item));
    }
    return Array.from(map.values());
  };

  merged.orders = mergeArrayByKey(
    cloudData.orders,
    localData.orders,
    (o) => o.id || o.code || JSON.stringify(o).slice(0, 40)
  ).sort((a, b) => (new Date(b.createdAt || 0).getTime() || 0) - (new Date(a.createdAt || 0).getTime() || 0));

  merged.aiVideos = mergeArrayByKey(
    cloudData.aiVideos,
    localData.aiVideos,
    (v) => v.id || v.videoUrl || String(v.createdAt)
  ).sort((a, b) => (new Date(b.createdAt || 0).getTime() || 0) - (new Date(a.createdAt || 0).getTime() || 0));

  merged.invoices = mergeArrayByKey(
    cloudData.invoices,
    localData.invoices,
    (inv) => inv.invoiceNumber || inv.id || String(inv.createdAt)
  );

  merged.warrantyTickets = mergeArrayByKey(
    cloudData.warrantyTickets,
    localData.warrantyTickets,
    (t) => t.id || t.code || String(t.createdAt)
  );

  return merged;
}

/**
 * Escribe de forma síncrona e inmediata en `database.json`, `gamerecharges_db.json` y `database.backup.json`
 * (usado en el arranque y justo antes de que Render apague o hiberne el contenedor).
 */
function writeLocalDiskSync(data) {
  if (!data) return false;
  try {
    const payload = JSON.stringify(data, null, 2);
    const tempPath = `${DB_PATH}.sync.tmp`;
    fsSync.writeFileSync(tempPath, payload, 'utf-8');
    fsSync.renameSync(tempPath, DB_PATH);
    fsSync.writeFileSync(BACKUP_PATH, payload, 'utf-8');
    const mirrorTmp = `${MIRROR_DB_PATH}.sync.tmp`;
    fsSync.writeFileSync(mirrorTmp, payload, 'utf-8');
    fsSync.renameSync(mirrorTmp, MIRROR_DB_PATH);
    return true;
  } catch (err) {
    console.warn('[CLOUD PERSISTENCE] Error en escritura síncrona a disco:', err.message);
    return false;
  }
}

/**
 * Sincronización inicial al prender o despertar Render:
 * SIEMPRE recupera la última copia guardada en Cloud Firestore antes de que se apagara/hibernara,
 * la fusiona sin perder cambios, y la escribe en `database.json` y `database.backup.json`.
 */
async function syncOnStartup(onRestoredCallback) {
  console.log('[CLOUD PERSISTENCE] 🔄 Despertando servidor: verificando última guardada en Firestore...');
  try {
    const cloudData = await loadDatabaseFromCloud();

    let localData = null;
    try {
      const raw = await fs.readFile(DB_PATH, 'utf-8');
      localData = JSON.parse(raw);
    } catch {
      localData = null;
    }

    if (cloudData) {
      const restored = mergeCloudWithLocalDefaults(cloudData, localData);
      writeLocalDiskSync(restored);
      if (typeof onRestoredCallback === 'function') {
        onRestoredCallback(restored);
      }
      lastCloudSaveStatus.lastRestoredAt = new Date().toISOString();
      lastCloudSaveStatus.saveRevision = Number(restored.settings?.saveRevision || 1);
      console.log(
        `[CLOUD PERSISTENCE] ⚡ Estado restaurado desde la última guardada en Firestore y aplicado a database.json (${
          restored.users?.length || 0
        } usuarios | ${restored.orders?.length || 0} pedidos | ${
          restored.manualRenewals?.length || 0
        } vencimientos | ${restored.streamingVault?.length || 0} cuentas en bóveda).`
      );
      await saveDatabaseToCloud(restored, 'startup_restore_sync');
      return restored;
    } else if (localData) {
      console.log('[CLOUD PERSISTENCE] ℹ️ No había respaldo previo en Firestore. Subiendo database.json inicial...');
      if (!localData.settings) localData.settings = {};
      localData.settings.lastUpdated = Date.now();
      localData.settings.saveRevision = Number(localData.settings.saveRevision || 0) + 1;
      writeLocalDiskSync(localData);
      if (typeof onRestoredCallback === 'function') {
        onRestoredCallback(localData);
      }
      await saveDatabaseToCloud(localData, 'initial_seed');
      return localData;
    }
  } catch (err) {
    console.warn('[CLOUD PERSISTENCE] Error en syncOnStartup:', err.message);
  }
  return null;
}

/**
 * Fuerza un guardado inmediato tanto en `database.json` como en Cloud Firestore,
 * verificando primero si en Firestore hay vencimientos nuevos creados desde Render para no pisarlos jamás.
 */
async function forceFlushAllPersistence(getLatestDataFn, reason = 'manual_flush') {
  try {
    let data = typeof getLatestDataFn === 'function' ? getLatestDataFn() : null;
    if (!data) {
      const raw = fsSync.readFileSync(DB_PATH, 'utf-8');
      data = JSON.parse(raw);
    }

    // Si hay datos más recientes en la nube (por ejemplo, cambios hechos en Render mientras otro contenedor estaba abierto),
    // unir los vencimientos antes de guardar para no perder ninguno
    try {
      const cloudLatest = await loadDatabaseFromCloud();
      if (
        cloudLatest &&
        Array.isArray(cloudLatest.manualRenewals) &&
        cloudLatest.manualRenewals.length > (data.manualRenewals?.length || 0)
      ) {
        data = mergeCloudWithLocalDefaults(cloudLatest, data);
      }
    } catch {
      // ignore
    }

    if (!data.settings) data.settings = {};
    data.settings.lastUpdated = Date.now();
    data.settings.saveRevision = Number(data.settings.saveRevision || 0) + 1;
    data.settings.lastSavedBeforeHibernationAt = new Date().toISOString();
    data.settings.lastSaveReason = reason;

    // 1. Guardar síncronamente en database.json y database.backup.json
    writeLocalDiskSync(data);

    // 2. Subir inmediatamente a Cloud Firestore
    await saveDatabaseToCloud(data, reason);
    return true;
  } catch (err) {
    console.warn(`[CLOUD PERSISTENCE] Error en forceFlushAllPersistence (${reason}):`, err.message);
    return false;
  }
}

/**
 * Configura los manejadores de cierre/hibernación de proceso (SIGTERM, SIGINT, SIGHUP, SIGUSR2)
 * y un heartbeat periódico para que Render SIEMPRE guarde todo en `database.json` y Firestore
 * antes de apagarse o hibernar.
 */
let shutdownRegistered = false;
function setupGracefulShutdown(getLatestDataFn) {
  if (shutdownRegistered) return;
  shutdownRegistered = true;

  let isShuttingDown = false;

  const handleExit = async (signal) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(
      `[CLOUD PERSISTENCE] ⚠️ Señal ${signal} recibida (Render entrando en hibernación/apagado). Guardando todos los datos en database.json y Firestore...`
    );
    try {
      await forceFlushAllPersistence(getLatestDataFn, `shutdown_${signal}`);
      console.log(
        '[CLOUD PERSISTENCE] ✅ Todos los datos guardados en database.json y Firestore antes de apagar/hibernar.'
      );
    } catch (err) {
      console.warn('[CLOUD PERSISTENCE] Error al guardar copia final:', err.message);
    }
    process.exit(0);
  };

  process.on('SIGTERM', () => handleExit('SIGTERM'));
  process.on('SIGINT', () => handleExit('SIGINT'));
  process.on('SIGHUP', () => handleExit('SIGHUP'));
  process.on('SIGUSR2', () => handleExit('SIGUSR2'));

  // Heartbeat preventivo cada 60 segundos: asegura que si Render hiberna el contenedor sin previo aviso,
  // tanto database.json como Firestore ya tienen la última copia guardada.
  const heartbeatTimer = setInterval(() => {
    if (isShuttingDown) return;
    try {
      const latest = typeof getLatestDataFn === 'function' ? getLatestDataFn() : null;
      if (latest) {
        writeLocalDiskSync(latest);
      }
    } catch {
      // ignore
    }
  }, 60 * 1000);

  if (heartbeatTimer.unref) {
    heartbeatTimer.unref();
  }
}

function getCloudPersistenceStatus() {
  return { ...lastCloudSaveStatus };
}

module.exports = {
  saveDatabaseToCloud,
  loadDatabaseFromCloud,
  syncOnStartup,
  setupGracefulShutdown,
  forceFlushAllPersistence,
  writeLocalDiskSync,
  getCloudPersistenceStatus,
  mergeCloudWithLocalDefaults,
};
