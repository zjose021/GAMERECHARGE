/**
 * Manejador Seguro de Base de Datos JSON (/models/db.js)
 * - Usa fs.promises para operaciones asíncronas no bloqueantes.
 * - Implementa una cola/bloqueo (Mutex Lock / Promise Queue) en memoria
 *   para evitar Race Conditions y corrupción de database.json en escrituras concurrentes.
 * - Incluye tarea programada de respaldo automático (database.backup.json) cada 48 horas.
 */

const fs = require('fs').promises;
const path = require('path');
const { saveDatabaseToCloud } = require('./cloudPersistence');

const DB_PATH = path.join(__dirname, '..', 'database.json');
const BACKUP_PATH = path.join(__dirname, '..', 'database.backup.json');
const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;

// Estructura base por defecto si el archivo aún no existe
const DEFAULT_SCHEMA = {
  settings: {
    adminOnline: false,
    maintenanceMode: false,
    autoCloudSync: true,
    whatsappNumber: '59174652185',
    discordWebhookUrl:
      'https://discord.com/api/webhooks/1563929420840833066/4eGmkWUhGGjUfYWnzW8fTGY-_2Ny4NXayiuwo3GcTE0uG7xD718zdVD2B1_KnKIEYtvo',
    discordProofWebhookUrl:
      'https://discord.com/api/webhooks/1564079820701175969/-0wMaCObCMP7_WYi6siHPw3VIAwq9C200c5LcM_iMXOuz9ZOZJGF8M4E96ohltIPgU_7',
    lastBackupAt: null,
    doubleGpEvent: {
      active: false,
      expiresAt: null,
      durationMinutes: 60,
      startedAt: null,
      label: 'Evento Happy Hour 2x GP',
    },
    binanceAvailable: false, // Temporalmente deshabilitado hasta configurar la cuenta oficial
    binancePayId: '591746521',
    binanceAccountName: 'Hector Zelada Vera',
    binanceUsdtNetwork: 'USDT (Binance Pay / TRC-20)',
    usdExchangeRate: 12.11, // Tipo de cambio actual: 1 USD = 12.11 Bs en Bolivia
  },
  users: [],
  products: [],
  orders: [],
  giftCodes: [],
  coupons: [],
  feedback: [],
  news: [],
  reviews: [],
};

// Cola secuencial en memoria para garantizar exclusión mutua (Lock/Queue)
let writeQueue = Promise.resolve();
let backupIntervalId = null;

/**
 * Encola una operación exclusiva sobre database.json para que se ejecute secuencialmente.
 * @param {Function} task Función asíncrona que realiza lectura/escritura crítica
 * @returns {Promise<any>}
 */
function enqueueLock(task) {
  const nextTask = writeQueue.then(() => task());
  // Capturamos errores en la cadena para que un fallo no bloquee futuras operaciones en la cola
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
 * Lee el contenido actual de database.json de forma segura.
 * @returns {Promise<Object>}
 */
async function readDB() {
  await ensureDBExists();
  const raw = await fs.readFile(DB_PATH, 'utf-8');
  try {
    const parsed = JSON.parse(raw);
    return {
      settings: { ...DEFAULT_SCHEMA.settings, ...(parsed.settings || {}) },
      users: Array.isArray(parsed.users) ? parsed.users : [],
      products: Array.isArray(parsed.products) ? parsed.products : [],
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      giftCodes: Array.isArray(parsed.giftCodes) ? parsed.giftCodes : [],
      coupons: Array.isArray(parsed.coupons) ? parsed.coupons : [],
      feedback: Array.isArray(parsed.feedback) ? parsed.feedback : [],
      news: Array.isArray(parsed.news) ? parsed.news : [],
      reviews: Array.isArray(parsed.reviews) ? parsed.reviews : [],
    };
  } catch (err) {
    console.error('[DB PARSE ERROR] Intentando recuperar desde backup:', err.message);
    try {
      const backupRaw = await fs.readFile(BACKUP_PATH, 'utf-8');
      return JSON.parse(backupRaw);
    } catch {
      return JSON.parse(JSON.stringify(DEFAULT_SCHEMA));
    }
  }
}

/**
 * Escribe datos en database.json de forma atómica y secuencial usando la cola de bloqueo.
 * @param {Object} newData
 * @returns {Promise<Object>}
 */
function writeDB(newData) {
  return enqueueLock(async () => {
    if (!newData.settings) newData.settings = {};
    newData.settings.lastUpdated = Date.now();
    const tempPath = `${DB_PATH}.tmp`;
    const payload = JSON.stringify(newData, null, 2);
    await fs.writeFile(tempPath, payload, 'utf-8');
    await fs.rename(tempPath, DB_PATH);
    await fs.copyFile(DB_PATH, BACKUP_PATH).catch(() => {});
    await saveDatabaseToCloud(newData).catch((err) => {
      console.warn('[DB] Advertencia al sincronizar en la nube:', err.message);
    });
    return newData;
  });
}

/**
 * Ejecuta una transacción atómica de lectura-modificación-escritura dentro del bloqueo en memoria.
 * Evita condiciones de carrera cuando múltiples peticiones modifican database.json al mismo tiempo.
 * @param {(data: Object) => Promise<Object|void> | Object | void} mutatorFn
 * @returns {Promise<Object>}
 */
function updateDB(mutatorFn) {
  return enqueueLock(async () => {
    const currentData = await readDB();
    const updatedData = (await mutatorFn(currentData)) || currentData;
    if (!updatedData.settings) updatedData.settings = {};
    updatedData.settings.lastUpdated = Date.now();
    const tempPath = `${DB_PATH}.tmp`;
    const payload = JSON.stringify(updatedData, null, 2);
    await fs.writeFile(tempPath, payload, 'utf-8');
    await fs.rename(tempPath, DB_PATH);
    await fs.copyFile(DB_PATH, BACKUP_PATH).catch(() => {});
    await saveDatabaseToCloud(updatedData).catch((err) => {
      console.warn('[DB] Advertencia al sincronizar en la nube:', err.message);
    });
    return updatedData;
  });
}

/**
 * Crea una copia de respaldo en database.backup.json de manera segura dentro de la cola.
 */
function createBackup() {
  return enqueueLock(async () => {
    await ensureDBExists();
    const data = await readDB();
    data.settings.lastBackupAt = new Date().toISOString();
    const payload = JSON.stringify(data, null, 2);
    await fs.writeFile(DB_PATH, payload, 'utf-8');
    await fs.copyFile(DB_PATH, BACKUP_PATH);
    console.log(`[DB BACKUP] Respaldo database.backup.json actualizado (${data.settings.lastBackupAt})`);
    return true;
  });
}

/**
 * Inicia la tarea programada de respaldo automático cada 48 horas.
 */
function startAutoBackup() {
  if (backupIntervalId) return backupIntervalId;

  // Verificar si existe database.backup.json al arrancar; si no existe, crear el respaldo inicial
  fs.access(BACKUP_PATH).catch(() => {
    createBackup().catch((err) => console.error('[DB INITIAL BACKUP ERROR]:', err));
  });

  backupIntervalId = setInterval(() => {
    createBackup().catch((err) => console.error('[DB AUTO-BACKUP ERROR]:', err));
  }, FORTY_EIGHT_HOURS_MS);

  // No bloquear el cierre del proceso por el timer
  if (backupIntervalId.unref) {
    backupIntervalId.unref();
  }

  return backupIntervalId;
}

module.exports = {
  DB_PATH,
  BACKUP_PATH,
  FORTY_EIGHT_HOURS_MS,
  readDB,
  writeDB,
  updateDB,
  createBackup,
  startAutoBackup,
};
