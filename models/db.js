/**
 * Manejador Seguro de Base de Datos JSON (/models/db.js)
 * - Usa fs.promises para operaciones asíncronas no bloqueantes.
 * - Implementa una cola/bloqueo (Mutex Lock / Promise Queue) en memoria
 *   para evitar Race Conditions y corrupción de database.json en escrituras concurrentes.
 * - Sincroniza automáticamente cada cambio con database.json, database.backup.json y Cloud Firestore
 *   para que cuando Render hiberne o se apague y vuelva a prenderse, restaure exactamente la última guardada.
 */

const fs = require('fs').promises;
const fsSync = require('fs');
const path = require('path');
const { saveDatabaseToCloud } = require('./cloudPersistence');
const { auditVaultSlotsAndStatuses } = require('./coreOrchestrator');

const DB_PATH = path.join(__dirname, '..', 'database.json');
const MIRROR_DB_PATH = path.join(__dirname, '..', 'gamerecharges_db.json');
const TEMP_DB_PATH = path.join(__dirname, '..', 'db_temp.json');
const BACKUP_PATH = path.join(__dirname, '..', 'database.backup.json');
const AUTO_SAVE_INTERVAL_MS = 5 * 60 * 1000; // Auto-guardado cada 5 minutos (anti-suspensión Render)
const FORTY_EIGHT_HOURS_MS = AUTO_SAVE_INTERVAL_MS;

// Estructura base por defecto si el archivo aún no existe
const DEFAULT_SCHEMA = {
  settings: {
    adminOnline: false,
    maintenanceMode: false,
    autoCloudSync: true,
    whatsappNumber: '59174652185',
    cashierName: 'Jhoel',
    cashierSchedule: '09:00 a 23:30 BOT',
    cashierAvgTime: '4 min',
    discordWebhookUrl:
      'https://discord.com/api/webhooks/1563929420840833066/4eGmkWUhGGjUfYWnzW8fTGY-_2Ny4NXayiuwo3GcTE0uG7xD718zdVD2B1_KnKIEYtvo',
    discordProofWebhookUrl:
      'https://discord.com/api/webhooks/1564079820701175969/-0wMaCObCMP7_WYi6siHPw3VIAwq9C200c5LcM_iMXOuz9ZOZJGF8M4E96ohltIPgU_7',
    discordStockWebhookUrl:
      'https://discord.com/api/webhooks/1569437596839313550/RVarnvrx__BKaTyDJtjzt_lDEEXYeF_M_kON1QE_Jrmptmg9FN4Lc4smJskzjsRm-Luu',
    lastBackupAt: null,
    doubleGpEvent: {
      active: false,
      expiresAt: null,
      durationMinutes: 60,
      startedAt: null,
      label: 'Evento Happy Hour 2x GP',
    },
    binanceAvailable: true,
    binancePayId: '1054706158',
    binanceAccountName: 'xzjhoel',
    binanceUsdtNetwork: 'USDT (Binance Pay / TRC-20)',
    usdExchangeRate: 12.3, // Tipo de cambio actual fijado por Caja: 1 USD = 12.30 Bs en Bolivia
    euroExchangeRateBs: 13.6, // 1 EUR = 13.60 Bs
    providerCardFeeEur: 0.99, // +0.99 EUR comisión de pago con tarjeta en ResellMe
    watchedResellmeUrl: 'https://resellme.xyz/product/netflix?plan=pv_aeccff8225e0a3c4a113',
    favoriteResellmePlanKeys: [
      'netflix::pv_aeccff8225e0a3c4a113',
      'netflix::pv_nf_full_4k',
      'spotify::pv_sp_fa_1m',
      'youtube-premium::pv_yt_fa_1m',
      'canva-pro::pv_cv_3y',
      'capcut-pro::pv_cc_fa_1m',
    ],
    lastAdminSeenAt: new Date().toISOString(),
    bankStatusNotice:
      '⚡ Yape Bolivia, Soli, Tigo Money y Binance Pay (xzjhoel) operando al toque · ⚠️ Banco Unión puede demorar ~3 a 5 min en reflejar QR',
    bankStatusLevel: 'normal',
    dailyRestockLog:
      '📌 Bitácora de Jhoel hoy: Entraron +10 cuentas de YouTube Premium Anual, Spotify y licencias verificadas (Proveedor Perú #1). Netflix Ultra HD sigue en reposición (puedes pedir aviso por WhatsApp sin pagar aún).',
    dailyRestockUpdatedAt: new Date().toISOString(),
    resellerStockNotice:
      '📦 Lote Mayorista Hoy: Stock activo en YouTube Premium Anual, Crunchyroll, Spotify, Disney+ y Diamantes Free Fire con descuento automático por nivel.',
    specialEventNotice:
      '🇧🇴 Aviso de Caja Bolivia: Pagos por Yape, Soli, Tigo Money, QR Bancario (Hector Zelada Vera) y Binance Pay (xzjhoel) operando sin interrupciones.',
    subadminsLocked: false,
    subadminCommissionPerOrderBs: 2.0,
    storeShiftStatus: 'open',
    serviceDefaultPrices: {
      netflixAnnual1PBs: 144,
      netflixAnnual5PBs: 600,
      netflixMonthly1PBs: 15,
      spotifyMonthlyBs: 50,
      youtubeAnnualBs: 150,
      disneyMonthlyBs: 45,
    },
  },
  users: [],
  products: [],
  orders: [],
  giftCodes: [],
  coupons: [],
  feedback: [],
  news: [],
  reviews: [],
  chatReferences: [],
  quoteAppointments: [],
  adminAuditLogs: [],
  customerQuestions: [],
  streamingVault: [],
  manualRenewals: [],
  manualCommissions: [],
  frequentClients: [],
  providerPurchaseBatches: [],
  warrantyTickets: [],
  stockAlerts: [],
  aiVideos: [],
  invoices: [],
  vaultIncidents: [],
  customerCrmNotes: {},
  productViews: {},
};

// Cola secuencial en memoria para garantizar exclusión mutua (Lock/Queue)
let writeQueue = Promise.resolve();
let backupIntervalId = null;

// BLOQUE B (#4): CACHÉ EN MEMORIA RAM DE database.json PARA LECTURAS INSTANTÁNEAS (~0-1ms)
let inMemoryDbCache = null;
let inMemoryDbMtimeMs = 0;

const DEDICATED_SLUG_LOGOS = {
  'free-fire': '/images/games/free-fire.svg',
  'blood-strike': '/images/games/blood-strike.svg',
  'pubg-mobile': '/images/games/pubg-mobile.svg',
  'spotify': '/images/games/spotify.svg',
  'windows-11-pro': '/images/games/windows-11-pro.svg',
  'windows-10-pro-oem': '/images/games/windows-10-pro-oem.svg',
  'windows-10-11-pro-home': '/images/games/windows-10-11-pro-home.svg',
  'autodesk-6-meses': '/images/games/autodesk-6-meses.svg',
  's10-presupuestos': '/images/games/s10-presupuestos.svg',
  'autodesk-1-ano': '/images/games/autodesk-1-ano.svg',
  'office-2021-pro-plus': '/images/games/office-2021-pro-plus.svg',
  'canva-pro-1-ano': '/images/games/canva-pro-1-ano.svg',
  'capcut-pro-1-ano': '/images/games/capcut-pro-1-ano.svg',
  'eset-internet-security-1-ano': '/images/games/eset-internet-security-1-ano.svg',
};

function normalizeParsedDb(parsed) {
  const rawProducts = Array.isArray(parsed && parsed.products) ? parsed.products : [];
  const products = rawProducts.map((prod) => {
    if (!prod) return prod;
    const slugKey = String(prod.slug || '').toLowerCase();
    const forcedLogo = DEDICATED_SLUG_LOGOS[slugKey];
    let updatedProd = forcedLogo ? { ...prod, image: forcedLogo } : prod;

    if ((updatedProd.id === 'stream-netflix' || updatedProd.slug === 'netflix') && Array.isArray(updatedProd.packages)) {
      updatedProd = {
        ...updatedProd,
        currencyName: 'Planes 4K (Trimestral / Anual)',
        packages: updatedProd.packages.filter((pk) => {
          const id = String((pk && pk.id) || '').toLowerCase();
          const name = String((pk && pk.name) || '').toLowerCase();
          if (id === 'netflix-perfil-1m' || id === 'netflix-perfil-6m' || id === 'nf-1m-2p') return false;
          if (name.includes('1 mes') || name.includes('mensual') || name.includes('30 días') || name.includes('6 meses') || name.includes('semestral')) return false;
          return true;
        }),
      };
    }
    return updatedProd;
  });

  const normalizedVault = Array.isArray(parsed && parsed.streamingVault) ? parsed.streamingVault : [];
  auditVaultSlotsAndStatuses(normalizedVault);

  return {
    ...(parsed && typeof parsed === 'object' ? parsed : {}),
    settings: { ...DEFAULT_SCHEMA.settings, ...((parsed && parsed.settings) || {}) },
    users: Array.isArray(parsed && parsed.users)
      ? parsed.users.map((u) => (u && !Array.isArray(u.purchaseHistory) ? { ...u, purchaseHistory: [] } : u))
      : [],
    products,
    orders: Array.isArray(parsed && parsed.orders) ? parsed.orders : [],
    giftCodes: Array.isArray(parsed && parsed.giftCodes) ? parsed.giftCodes : [],
    coupons: Array.isArray(parsed && parsed.coupons) ? parsed.coupons : [],
    feedback: Array.isArray(parsed && parsed.feedback) ? parsed.feedback : [],
    news: Array.isArray(parsed && parsed.news) ? parsed.news : [],
    reviews: Array.isArray(parsed && parsed.reviews) ? parsed.reviews : [],
    chatReferences: Array.isArray(parsed && parsed.chatReferences) ? parsed.chatReferences : [],
    quoteAppointments: Array.isArray(parsed && parsed.quoteAppointments) ? parsed.quoteAppointments : [],
    adminAuditLogs: Array.isArray(parsed && parsed.adminAuditLogs) ? parsed.adminAuditLogs : [],
    customerQuestions: Array.isArray(parsed && parsed.customerQuestions) ? parsed.customerQuestions : [],
    streamingVault: normalizedVault,
    manualRenewals: Array.isArray(parsed && parsed.manualRenewals) ? parsed.manualRenewals : [],
    manualCommissions: Array.isArray(parsed && parsed.manualCommissions) ? parsed.manualCommissions : [],
    frequentClients: Array.isArray(parsed && parsed.frequentClients) ? parsed.frequentClients : [],
    providerPurchaseBatches: Array.isArray(parsed && parsed.providerPurchaseBatches) ? parsed.providerPurchaseBatches : [],
    warrantyTickets: Array.isArray(parsed && parsed.warrantyTickets) ? parsed.warrantyTickets : [],
    stockAlerts: Array.isArray(parsed && parsed.stockAlerts) ? parsed.stockAlerts : [],
    aiVideos: Array.isArray(parsed && parsed.aiVideos) ? parsed.aiVideos : [],
    invoices: Array.isArray(parsed && parsed.invoices) ? parsed.invoices : [],
    vaultIncidents: Array.isArray(parsed && parsed.vaultIncidents) ? parsed.vaultIncidents : [],
    customerCrmNotes:
      parsed && parsed.customerCrmNotes && typeof parsed.customerCrmNotes === 'object'
        ? parsed.customerCrmNotes
        : {},
    productViews:
      parsed && parsed.productViews && typeof parsed.productViews === 'object'
        ? parsed.productViews
        : {},
  };
}

function refreshInMemoryDbCache(rawData) {
  if (!rawData) {
    inMemoryDbCache = null;
    inMemoryDbMtimeMs = 0;
    return null;
  }
  const normalized = normalizeParsedDb(rawData);
  inMemoryDbCache = structuredClone(normalized);
  try {
    if (fsSync.existsSync(DB_PATH)) {
      inMemoryDbMtimeMs = fsSync.statSync(DB_PATH).mtimeMs;
    }
  } catch {
    inMemoryDbMtimeMs = Date.now();
  }
  return normalized;
}

function getInMemoryDbSnapshot() {
  return inMemoryDbCache ? structuredClone(inMemoryDbCache) : null;
}

/**
 * Encola una operación exclusiva sobre database.json para que se ejecute secuencialmente.
 * @param {Function} task Función asíncrona que realiza lectura/escritura crítica
 * @returns {Promise<any>}
 */
function enqueueLock(task) {
  const nextTask = writeQueue.then(() => task());
  writeQueue = nextTask.catch((err) => {
    console.error('[DB LOCK ERROR]:', err);
  });
  return nextTask;
}

/**
 * Verifica si database.json existe; si no, lo inicializa de forma segura.
 */
async function ensureDBExists() {
  try {
    await fs.access(DB_PATH);
  } catch {
    await fs.writeFile(DB_PATH, JSON.stringify(DEFAULT_SCHEMA, null, 2), 'utf-8');
  }
}

/**
 * Lee el contenido actual de database.json usando Caché en Memoria RAM (Bloque B #4)
 * y solo re-lee de disco si el archivo cambió (mtimeMs).
 * @returns {Promise<Object>}
 */
async function readDB() {
  await ensureDBExists();
  try {
    const stat = await fs.stat(DB_PATH);
    if (inMemoryDbCache && stat.mtimeMs === inMemoryDbMtimeMs) {
      return structuredClone(inMemoryDbCache);
    }
    const raw = await fs.readFile(DB_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    const normalized = normalizeParsedDb(parsed);
    inMemoryDbCache = normalized;
    inMemoryDbMtimeMs = stat.mtimeMs;
    return structuredClone(normalized);
  } catch (err) {
    console.error('[DB PARSE ERROR] Intentando recuperar desde backup:', err.message);
    try {
      const backupRaw = await fs.readFile(BACKUP_PATH, 'utf-8');
      const recovered = normalizeParsedDb(JSON.parse(backupRaw));
      inMemoryDbCache = recovered;
      return structuredClone(recovered);
    } catch {
      return JSON.parse(JSON.stringify(DEFAULT_SCHEMA));
    }
  }
}

/**
 * Helper interno de escritura atómica (`db_temp.json` -> `database.json` + espejo `gamerecharges_db.json` + `database.backup.json`)
 */
async function atomicPersistToDisk(normalized) {
  const payload = JSON.stringify(normalized, null, 2);
  await fs.writeFile(TEMP_DB_PATH, payload, 'utf-8');
  await fs.rename(TEMP_DB_PATH, DB_PATH);
  const stat = await fs.stat(DB_PATH).catch(() => null);
  inMemoryDbCache = structuredClone(normalized);
  if (stat) inMemoryDbMtimeMs = stat.mtimeMs;
  await fs.copyFile(DB_PATH, BACKUP_PATH).catch(() => {});
  const mirrorTmp = `${MIRROR_DB_PATH}.tmp`;
  await fs.writeFile(mirrorTmp, payload, 'utf-8').then(() => fs.rename(mirrorTmp, MIRROR_DB_PATH)).catch(() => {});
  return normalized;
}

/**
 * Escribe datos en database.json y gamerecharges_db.json de forma atómica, actualiza caché RAM y sincroniza en Firestore.
 */
function writeDB(newData, { awaitCloudSync = false, reason = 'writeDB' } = {}) {
  return enqueueLock(async () => {
    if (!newData.settings) newData.settings = {};
    newData.settings.lastUpdated = Date.now();
    newData.settings.saveRevision = Number(newData.settings.saveRevision || 0) + 1;
    newData.settings.lastSavedIso = new Date().toISOString();
    newData.settings.autoSaveIntervalMinutes = 5;
    const normalized = normalizeParsedDb(newData);
    await atomicPersistToDisk(normalized);

    const cloudPromise = saveDatabaseToCloud(normalized, reason).catch((err) => {
      console.warn('[DB] Advertencia al sincronizar en la nube:', err.message);
      return false;
    });
    if (awaitCloudSync) {
      await Promise.race([cloudPromise, new Promise((resolve) => setTimeout(resolve, 3500))]);
    }
    return normalized;
  });
}

/**
 * Ejecuta una transacción atómica de lectura-modificación-escritura dentro del bloqueo en memoria.
 */
function updateDB(mutatorFn, { awaitCloudSync = false, reason = 'updateDB' } = {}) {
  return enqueueLock(async () => {
    const currentData = await readDB();
    const updatedData = (await mutatorFn(currentData)) || currentData;
    if (!updatedData.settings) updatedData.settings = {};
    updatedData.settings.lastUpdated = Date.now();
    updatedData.settings.saveRevision = Number(updatedData.settings.saveRevision || 0) + 1;
    updatedData.settings.lastSavedIso = new Date().toISOString();
    updatedData.settings.autoSaveIntervalMinutes = 5;
    const normalized = normalizeParsedDb(updatedData);
    await atomicPersistToDisk(normalized);

    const cloudPromise = saveDatabaseToCloud(normalized, reason).catch((err) => {
      console.warn('[DB] Advertencia al sincronizar en la nube:', err.message);
      return false;
    });
    if (awaitCloudSync) {
      await Promise.race([cloudPromise, new Promise((resolve) => setTimeout(resolve, 3500))]);
    }
    return normalized;
  });
}

/**
 * Guardado inmediato prioritario (`guardar_inmediatamente = true`):
 * Espera tanto el reemplazo atómico en disco como la sincronización remota en Cloud Firestore
 * (crítico para registro de usuarios, compras, bóveda y vencimientos en Render).
 */
function updateDBImmediate(mutatorFn, reason = 'immediate_critical_save') {
  return updateDB(mutatorFn, { awaitCloudSync: true, reason });
}

/**
 * Crea una copia de respaldo atómica en `database.backup.json`, `gamerecharges_db.json` y Cloud Firestore.
 */
function createBackup(reason = 'auto_save_5min') {
  return enqueueLock(async () => {
    await ensureDBExists();
    const data = await readDB();
    data.settings.lastBackupAt = new Date().toISOString();
    data.settings.autoSaveIntervalMinutes = 5;
    const normalized = normalizeParsedDb(data);
    await atomicPersistToDisk(normalized);
    await saveDatabaseToCloud(normalized, reason).catch((err) => {
      console.warn('[DB AUTO-SAVE 5MIN CLOUD NOTICE]:', err.message);
    });
    console.log(
      `[DB AUTO-SAVE 5MIN] ✅ Respaldo atómico database.json + gamerecharges_db.json + Firestore (${data.settings.lastBackupAt})`
    );
    return true;
  });
}

/**
 * Inicia el Auto-Guardado Programado cada 5 minutos (`intervalo_autoguardado_minutos: 5`)
 * para sobrevivir hibernación y reinicios de Render tras 15 minutos de inactividad.
 */
function startAutoBackup() {
  if (backupIntervalId) return backupIntervalId;

  fs.access(MIRROR_DB_PATH).catch(() => {
    createBackup('initial_mirror_backup').catch((err) => console.error('[DB INITIAL BACKUP ERROR]:', err));
  });

  backupIntervalId = setInterval(() => {
    createBackup('scheduled_5min_autosave').catch((err) => console.error('[DB AUTO-SAVE 5MIN ERROR]:', err));
  }, AUTO_SAVE_INTERVAL_MS);

  if (backupIntervalId.unref) {
    backupIntervalId.unref();
  }

  return backupIntervalId;
}

module.exports = {
  DB_PATH,
  MIRROR_DB_PATH,
  BACKUP_PATH,
  AUTO_SAVE_INTERVAL_MS,
  FORTY_EIGHT_HOURS_MS,
  readDB,
  writeDB,
  updateDB,
  updateDBImmediate,
  createBackup,
  startAutoBackup,
  refreshInMemoryDbCache,
  getInMemoryDbSnapshot,
};
