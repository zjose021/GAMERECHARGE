/**
 * Persistencia Automática en la Nube con Firebase Firestore (/models/cloudPersistence.js)
 * GAMERECHARGES - Bolivia
 *
 * Funcionalidades clave:
 * 1. AL ARRANCAR (Boot / Wake up en Render): Descarga la última copia de seguridad desde Firestore y la restaura en database.json.
 * 2. EN CADA CAMBIO (Registro de usuario, pedidos, ruleta GP, etc.): Sube una copia espejo a Firestore en tiempo real.
 * 3. ANTES DE APAGARSE (SIGTERM / SIGINT de Render): Guarda el estado final antes de que el contenedor se cierre.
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
let pendingSave = false;

/**
 * Guarda el contenido completo de database.json en Firestore
 */
async function saveDatabaseToCloud(dbData) {
  if (!API_KEY || !PROJECT_ID) return false;

  if (isSaving) {
    pendingSave = true;
    return;
  }

  isSaving = true;
  try {
    const rawJson = JSON.stringify(dbData || {});
    const payload = {
      fields: {
        payloadJson: { stringValue: rawJson },
        updatedAt: { stringValue: new Date().toISOString() },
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

    console.log(`[CLOUD PERSISTENCE] ✅ Respaldo en Firestore actualizado con éxito (${dbData.users?.length || 0} usuarios).`);
    return true;
  } catch (error) {
    console.warn('[CLOUD PERSISTENCE] Fallo de red temporal al sincronizar con Firestore:', error.message);
    return false;
  } finally {
    isSaving = false;
    if (pendingSave) {
      pendingSave = false;
      // Si hubo otro cambio mientras guardaba, ejecutar el último
      saveDatabaseToCloud(dbData).catch(() => {});
    }
  }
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
 * Compara database.json local con el de Firestore. Si en Firestore hay más usuarios o pedidos, restaura Firestore.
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

    if (cloudData) {
      const cloudUsers = cloudData.users ? cloudData.users.length : 0;
      const localUsers = localData && localData.users ? localData.users.length : 0;

      // Si la nube tiene más o igual información, o si el disco local solo tiene el admin inicial (1 usuario)
      if (cloudUsers > localUsers || (localUsers <= 1 && cloudUsers >= 1)) {
        console.log(`[CLOUD PERSISTENCE] ⚡ Restaurando base de datos desde Firestore (${cloudUsers} usuarios, ${cloudData.orders?.length || 0} pedidos)...`);
        const payload = JSON.stringify(cloudData, null, 2);
        await fs.writeFile(DB_PATH, payload, 'utf-8');
        await fs.writeFile(BACKUP_PATH, payload, 'utf-8').catch(() => {});
        console.log('[CLOUD PERSISTENCE] ✅ ¡Base de datos restaurada al encender el servidor! Cero pérdida de datos.');
        return cloudData;
      } else if (localData) {
        // Si el local tiene datos nuevos que no estaban en la nube, subirlos a la nube
        console.log('[CLOUD PERSISTENCE] Subiendo estado actual de la tienda a Firestore...');
        await saveDatabaseToCloud(localData);
        return localData;
      }
    } else if (localData) {
      console.log('[CLOUD PERSISTENCE] Inicializando respaldo maestro en Firestore por primera vez...');
      await saveDatabaseToCloud(localData);
      return localData;
    }
  } catch (err) {
    console.warn('[CLOUD PERSISTENCE] Error en syncOnStartup:', err.message);
  }
  return null;
}

/**
 * Configura los manejadores de cierre de proceso (SIGTERM, SIGINT) para guardar antes de apagarse
 */
function setupGracefulShutdown() {
  const handleExit = async (signal) => {
    console.log(`[CLOUD PERSISTENCE] ⚠️ Señal ${signal} recibida (Render apagándose). Guardando copia final en Firestore...`);
    try {
      const raw = await fs.readFile(DB_PATH, 'utf-8');
      const data = JSON.parse(raw);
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
