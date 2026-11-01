/**
 * Persistencia Automática en la Nube con Firebase Firestore (/models/cloudPersistence.js)
 * GAMERECHARGES - Bolivia
 *
 * Funcionalidades clave:
 * 1. AL ARRANCAR (Boot / Wake up en Render): Descarga la última copia de seguridad desde Firestore y la compara por timestamp con la local.
 * 2. EN CADA CAMBIO: Sube una copia espejo a Firestore en tiempo real usando una cola no bloqueante pero con la garantía de que siempre se sube el estado más reciente.
 * 3. ANTES DE APAGARSE (SIGTERM / SIGINT de Render): Guarda el estado final con timestamp antes de que el contenedor se cierre.
 */

const fs = require('fs').promises;
const path = require('path');
const config = require('../firebase-applet-config.json');

const DB_PATH = path.join(__dirname, '..', 'database.json');
const BACKUP_PATH = path.join(__dirname, '..', 'database.backup.json');

const PROJECT_ID = config.projectId || 'gen-lang-client-0387806219';
const DATABASE_ID =
  config.firestoreDatabaseId || 'ai-studio-gamerechargesrec-e482923f-c9b8-4ac8-8af1-e83bfd2b8721';
const API_KEY = config.apiKey;

const FIRESTORE_DOC_URL = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents/system/live_database?key=${API_KEY}`;

let isSaving = false;
let pendingData = null;
let saveQueuePromise = null;

async function doUpload(dbData) {
  if (!API_KEY || !PROJECT_ID) return false;
  try {
    const rawJson = JSON.stringify(dbData || {});
    const nowIso = new Date().toISOString();
    const epoch = Number(dbData.settings?.lastUpdated || Date.now());

    const payload = {
      fields: {
        payloadJson: { stringValue: rawJson },
        updatedAt: { stringValue: nowIso },
        lastUpdatedEpoch: { integerValue: String(epoch) },
        usersCount: { integerValue: String(dbData.users ? dbData.users.length : 0) },
        ordersCount: { integerValue: String(dbData.orders ? dbData.orders.length : 0) },
      },
    };

    const response = await fetch(FIRESTORE_DOC_URL, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errText = await response.text();
      console.warn('[CLOUD PERSISTENCE] Advertencia al guardar en Firestore:', errText.slice(0, 160));
      return false;
    }

    console.log(`[CLOUD PERSISTENCE] ✅ Respaldo en Firestore actualizado con éxito (${dbData.users?.length || 0} usuarios | ${epoch}).`);
    return true;
  } catch (error) {
    console.warn('[CLOUD PERSISTENCE] Fallo de red temporal al sincronizar con Firestore:', error.message);
    return false;
  }
}

/**
 * Guarda el contenido completo de database.json en Firestore.
 * Si ya hay una operación en curso, almacena el estado más reciente en pendingData
 * y continúa ejecutando hasta que no queden cambios pendientes.
 */
async function saveDatabaseToCloud(dbData) {
  pendingData = dbData;
  if (isSaving) {
    return saveQueuePromise;
  }

  isSaving = true;
  saveQueuePromise = (async () => {
    try {
      while (pendingData) {
        const dataToUpload = pendingData;
        pendingData = null;
        await doUpload(dataToUpload);
      }
      return true;
    } finally {
      isSaving = false;
      saveQueuePromise = null;
    }
  })();

  return saveQueuePromise;
}

/**
 * Descarga la última base de datos guardada en Firestore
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

    const parsed = JSON.parse(doc.fields.payloadJson.stringValue);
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
 * Sincronización inicial al prender Render:
 * Compara database.json local con el de Firestore por timestamp y cantidad de usuarios.
 */
async function syncOnStartup() {
  console.log('[CLOUD PERSISTENCE] 🔄 Verificando respaldo persistente en Firebase Firestore...');
  try {
    const cloudData = await loadDatabaseFromCloud();

    let localData = null;
    try {
      const raw = await fs.readFile(DB_PATH, 'utf-8');
      localData = JSON.parse(raw);
    } catch {
      localData = null;
    }

    if (cloudData && localData) {
      const cloudTime = Number(cloudData.settings?.lastUpdated || 0);
      const localTime = Number(localData.settings?.lastUpdated || 0);
      const cloudUsers = cloudData.users ? cloudData.users.length : 0;
      const localUsers = localData.users ? localData.users.length : 0;

      // Si la nube tiene una versión con timestamp estrictamente posterior
      if (cloudTime > localTime) {
        console.log(`[CLOUD PERSISTENCE] ⚡ Respaldo en la nube más reciente (${cloudTime} > ${localTime}). Restaurando desde Firestore...`);
        const payload = JSON.stringify(cloudData, null, 2);
        await fs.writeFile(DB_PATH, payload, 'utf-8');
        await fs.writeFile(BACKUP_PATH, payload, 'utf-8').catch(() => {});
        return cloudData;
      } else if (localTime > cloudTime) {
        console.log(`[CLOUD PERSISTENCE] ⚡ Disco local más reciente (${localTime} > ${cloudTime}). Subiendo a Firestore...`);
        await saveDatabaseToCloud(localData);
        return localData;
      } else if (cloudUsers > localUsers) {
        console.log(`[CLOUD PERSISTENCE] ⚡ Nube tiene más usuarios (${cloudUsers} > ${localUsers}). Restaurando...`);
        const payload = JSON.stringify(cloudData, null, 2);
        await fs.writeFile(DB_PATH, payload, 'utf-8');
        await fs.writeFile(BACKUP_PATH, payload, 'utf-8').catch(() => {});
        return cloudData;
      }
      return localData;
    } else if (cloudData && !localData) {
      const payload = JSON.stringify(cloudData, null, 2);
      await fs.writeFile(DB_PATH, payload, 'utf-8');
      await fs.writeFile(BACKUP_PATH, payload, 'utf-8').catch(() => {});
      return cloudData;
    } else if (localData && !cloudData) {
      await saveDatabaseToCloud(localData);
      return localData;
    }
  } catch (err) {
    console.warn('[CLOUD PERSISTENCE] Error en syncOnStartup:', err.message);
  }
  return null;
}

/**
 * Configura los manejadores de cierre de proceso (SIGTERM, SIGINT) para guardar antes de apagarse en Render
 */
function setupGracefulShutdown() {
  const handleExit = async (signal) => {
    console.log(`[CLOUD PERSISTENCE] ⚠️ Señal ${signal} recibida (Render apagándose). Guardando copia final en Firestore...`);
    try {
      const raw = await fs.readFile(DB_PATH, 'utf-8');
      const data = JSON.parse(raw);
      if (!data.settings) data.settings = {};
      data.settings.lastUpdated = Date.now();
      await saveDatabaseToCloud(data);
      console.log('[CLOUD PERSISTENCE] ✅ Copia final guardada en Firestore antes de apagar.');
    } catch (err) {
      console.warn('[CLOUD PERSISTENCE] Error al guardar copia final:', err.message);
    }
    process.exit(0);
  };

  process.on('SIGTERM', () => handleExit('SIGTERM'));
  process.on('SIGINT', () => handleExit('SIGINT'));
}

module.exports = {
  saveDatabaseToCloud,
  loadDatabaseFromCloud,
  syncOnStartup,
  setupGracefulShutdown,
};
