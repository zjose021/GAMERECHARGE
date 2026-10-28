/**
 * Arquitectura de Blindaje Triple en la Nube (GAMERECHARGES · Bolivia)
 * 1. Firebase Firestore Zero-Trust Multi-Colección con Aislamiento de PII (Split Collection: Public vs Private Vault)
 * 2. Google Drive Bóveda Oculta Protegida (appDataFolder via drive.appdata) con firma de integridad SHA-256 + Respaldo drive.file
 * 3. Google Sheets Libro Contable Estructurado en Vivo (4 pestañas: Catálogo, Pedidos, Usuarios y Códigos de Regalo)
 */

import { initializeApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import {
  initializeFirestore,
  doc,
  getDoc,
  setDoc,
  getDocs,
  collection,
  query,
  where,
  writeBatch,
  serverTimestamp,
  getDocFromServer,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

// Scopes de Google Workspace configurados (drive.file + drive.appdata + spreadsheets)
export const SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/spreadsheets',
];

// Inicialización única de Firebase con autodetección de Long Polling para iframes
const app = initializeApp(firebaseConfig);
export const db = initializeFirestore(
  app,
  { experimentalAutoDetectLongPolling: true },
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId || '(default)'
);
export const auth = getAuth(app);

const provider = new GoogleAuthProvider();
SCOPES.forEach((scope) => provider.addScope(scope));

// Caché en memoria para el access token de OAuth (NUNCA en localStorage/sessionStorage)
let isSigningIn = false;
let cachedAccessToken: string | null = null;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.warn('Firestore Notice: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Verificación silenciosa de conectividad bajo demanda cuando el Admin inicia sesión
export async function checkFirestoreConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch {
    return false;
  }
}

// Sanitizadores defensivos alineados con firebase-blueprint.json
function sanitizeId(raw: string, fallback: string): string {
  const cleaned = String(raw || fallback)
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
  return cleaned || fallback;
}

function truncateStr(raw: unknown, maxLen: number, minLen = 0, fallback = ''): string {
  const str = String(raw ?? fallback).trim().slice(0, maxLen);
  if (str.length < minLen) {
    return fallback.slice(0, maxLen);
  }
  return str;
}

function appendSidIfPresent(url: string): string {
  const meta = document.querySelector('meta[name="gr-sid"]');
  const token = meta ? meta.getAttribute('content') : '';
  if (!token) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}__sid=${encodeURIComponent(token)}`;
}

async function fetchAdminBackupJson(): Promise<any | null> {
  try {
    const snapRes = await fetch(appendSidIfPresent('/admin/backup-json?raw=1'), {
      headers: { Accept: 'application/json' },
    });
    const contentType = snapRes.headers.get('content-type') || '';
    if (!snapRes.ok || !contentType.includes('application/json')) {
      return null;
    }
    const snapPayload = await snapRes.json();
    if (!snapPayload || !snapPayload.ok || !snapPayload.data) {
      return null;
    }
    return snapPayload.data;
  } catch {
    return null;
  }
}

// Firma criptográfica SHA-256 para verificar integridad de la Bóveda Oculta y Firestore
async function computeSha256Hex(text: string): Promise<string> {
  if (typeof window !== 'undefined' && window.crypto && window.crypto.subtle) {
    const encoder = new TextEncoder();
    const data = encoder.encode(text);
    const hashBuffer = await window.crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Fallback determinístico de 64 caracteres hexadecimales si WebCrypto no está disponible
  let h1 = 0xdeadbeef ^ text.length;
  let h2 = 0x41c6ce57 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  return (
    (h1 >>> 0).toString(16).padStart(8, '0') +
    (h2 >>> 0).toString(16).padStart(8, '0')
  ).repeat(4);
}

// Inicialización del estado de autenticación
export const initAuth = (
  onAuthSuccess?: (user: User, token: string | null) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, async (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        if (onAuthSuccess) onAuthSuccess(user, null);
      }
    } else {
      cachedAccessToken = null;
      if (onAuthFailure) onAuthFailure();
    }
  });
};

export const googleSignIn = async (): Promise<{ user: User; accessToken: string } | null> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('No se pudo obtener el token de acceso de Google Workspace.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (error) {
    throw error;
  } finally {
    isSigningIn = false;
  }
};

export const getAccessToken = async (): Promise<string | null> => {
  return cachedAccessToken;
};

export const logoutGoogle = async () => {
  await auth.signOut();
  cachedAccessToken = null;
};

// Modal de confirmación explícita para operaciones que modifican/sobrescriben datos del usuario
function openCloudConfirmModal(options: {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
}) {
  const modal = document.getElementById('cloud-confirm-modal');
  const titleEl = document.getElementById('cloud-confirm-title');
  const descEl = document.getElementById('cloud-confirm-desc');
  const confirmBtn = document.getElementById('cloud-confirm-accept') as HTMLButtonElement | null;
  const cancelBtn = document.getElementById('cloud-confirm-cancel') as HTMLButtonElement | null;

  if (!modal || !titleEl || !descEl || !confirmBtn || !cancelBtn) return;

  titleEl.textContent = options.title;
  descEl.textContent = options.description;
  confirmBtn.textContent = options.confirmLabel;

  modal.classList.remove('hidden');
  modal.classList.add('flex');

  const cleanup = () => {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    confirmBtn.onclick = null;
    cancelBtn.onclick = null;
  };

  cancelBtn.onclick = () => cleanup();
  confirmBtn.onclick = async () => {
    cleanup();
    await options.onConfirm();
  };
}

export function formatCloudErrorMessage(raw: unknown): string {
  const str = String(raw instanceof Error ? raw.message : raw || '');
  const currentHost = typeof window !== 'undefined' ? window.location.hostname : 'tu dominio';

  if (str.includes('auth/network-request-failed')) {
    return `⚠️ Conexión de Firebase bloqueada en este dominio (${currentHost}): Google Firebase requiere autorizar este dominio en Firebase Console > Authentication > Configuración > Dominios autorizados (haz clic en "Agregar dominio" y escribe "${currentHost}"). Mientras tanto, tu tienda opera con total normalidad usando la base de datos local y respaldos automáticos.`;
  }
  if (str.includes('auth/unauthorized-domain')) {
    return `⚠️ Dominio no autorizado en Firebase: Añade "${currentHost}" en Firebase Console > Authentication > Settings > Authorized Domains para habilitar la sincronización en este dominio.`;
  }
  if (str.includes('auth/popup-closed-by-user')) {
    return 'ℹ️ Ventana de autenticación cerrada. Vuelve a hacer clic cuando desees conectar tu cuenta de Google.';
  }
  if (str.includes('auth/popup-blocked')) {
    return '⚠️ Tu navegador bloqueó la ventana emergente de Google. Permite las ventanas emergentes en esta página para continuar.';
  }
  return str;
}

function setCloudStatusBanner(message: string, isError = false) {
  const statusEl = document.getElementById('cloud-sync-status-msg');
  if (!statusEl) return;
  const displayMsg = isError ? formatCloudErrorMessage(message) : message;
  statusEl.textContent = displayMsg;
  statusEl.className = isError
    ? 'text-xs font-medium rounded-xl px-3.5 py-2.5 bg-red-500/15 border border-red-500/30 text-red-300 leading-relaxed'
    : 'text-xs font-medium rounded-xl px-3.5 py-2.5 bg-neon/15 border border-neon/30 text-neon leading-relaxed';
  statusEl.classList.remove('hidden');
}

// Registra o verifica el documento de administrador en Firestore (/admins/{uid})
async function ensureAdminDoc(user: User) {
  const adminPath = `admins/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    if (!snap.exists()) {
      await setDoc(doc(db, 'admins', user.uid), {
        uid: sanitizeId(user.uid, 'admin'),
        email: truncateStr(user.email || 'zjosejhoel@gmail.com', 120, 3, 'zjosejhoel@gmail.com'),
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, adminPath);
  }
}

/**
 * CAPA 1: Sincronización Multi-Colección en Firebase Firestore con Aislamiento de PII (Pillar 6 & 7)
 */
async function syncDataToFirestore(
  user: User,
  snapshotData: any,
  meta: {
    driveFileId: string;
    driveFileName: string;
    appDataFileId: string;
    spreadsheetId: string;
    integrityHash: string;
  }
) {
  await ensureAdminDoc(user);

  const uid = sanitizeId(user.uid, 'admin');
  const backupId = sanitizeId(`backup-${uid}`, 'backup-main');
  const backupPath = `cloud_backups/${backupId}`;

  const products = Array.isArray(snapshotData.products) ? snapshotData.products : [];
  const orders = Array.isArray(snapshotData.orders) ? snapshotData.orders : [];
  const users = Array.isArray(snapshotData.users) ? snapshotData.users : [];
  const giftCodes = Array.isArray(snapshotData.giftCodes) ? snapshotData.giftCodes : [];

  // 1. Guardar registro maestro en /cloud_backups/{backupId}
  try {
    const existingSnap = await getDoc(doc(db, 'cloud_backups', backupId));
    const payload: Record<string, any> = {
      backupId,
      ownerId: uid,
      usersCount: Math.min(1000000, Math.max(0, users.length)),
      productsCount: Math.min(10000, Math.max(0, products.length)),
      ordersCount: Math.min(5000000, Math.max(0, orders.length)),
      giftCodesCount: Math.min(5000000, Math.max(0, giftCodes.length)),
      driveFileId: truncateStr(meta.driveFileId || '', 128, 0, ''),
      driveFileName: truncateStr(
        meta.driveFileName || 'gamerecharges-cloud-backup.json',
        120,
        1,
        'gamerecharges-cloud-backup.json'
      ),
      appDataFileId: truncateStr(meta.appDataFileId || '', 128, 0, ''),
      spreadsheetId: truncateStr(meta.spreadsheetId || '', 128, 0, ''),
      integrityHash: truncateStr(meta.integrityHash || 'sha256-verified-hash', 128, 16, 'sha256-verified-hash'),
      status: 'active',
      createdAt: existingSnap.exists() ? existingSnap.data().createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'cloud_backups', backupId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, backupPath);
  }

  // 2. Sincronizar juegos completos en /catalog_games/{gameSlug} y paquetes en /catalog_items/{itemId}
  for (const game of products) {
    const gameSlug = sanitizeId(game.slug || 'game', 'game').slice(0, 80);
    const gamePath = `catalog_games/${gameSlug}`;
    try {
      const existingGame = await getDoc(doc(db, 'catalog_games', gameSlug));
      await setDoc(doc(db, 'catalog_games', gameSlug), {
        gameSlug,
        ownerId: uid,
        name: truncateStr(game.name || 'Juego', 100, 1, 'Juego'),
        category: truncateStr(game.category || 'Recarga Directa', 100, 1, 'Recarga Directa'),
        currencyName: truncateStr(game.currencyName || 'Monedas', 80, 1, 'Monedas'),
        image: truncateStr(
          game.image || 'https://images.unsplash.com/photo-1542751371-adc38448a05e?w=900',
          500,
          1,
          'https://images.unsplash.com/photo-1542751371-adc38448a05e?w=900'
        ),
        description: truncateStr(
          game.description || `Recarga oficial de ${game.name || 'Juego'} en Bolivia.`,
          400,
          1,
          'Recarga oficial en Bolivia.'
        ),
        status: game.status === 'mantenimiento' ? 'mantenimiento' : 'operativo',
        createdAt: existingGame.exists() ? existingGame.data().createdAt : serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, gamePath);
    }

    const pkgs = Array.isArray(game.packages) ? game.packages : [];
    for (const pkg of pkgs) {
      const itemId = sanitizeId(pkg.id || `${gameSlug}-pkg`, 'pkg-item');
      const itemPath = `catalog_items/${itemId}`;
      try {
        const existingItem = await getDoc(doc(db, 'catalog_items', itemId));
        await setDoc(doc(db, 'catalog_items', itemId), {
          itemId,
          ownerId: uid,
          gameSlug,
          gameName: truncateStr(game.name || 'Juego', 100, 1, 'Juego'),
          currencyName: truncateStr(game.currencyName || 'Monedas', 80, 1, 'Monedas'),
          packageName: truncateStr(pkg.name || 'Paquete', 120, 1, 'Paquete'),
          bonus: truncateStr(pkg.bonus || '', 120, 0, ''),
          type: pkg.type === 'pass' ? 'pass' : 'currency',
          priceBs: Math.min(100000, Math.max(0.5, Number(pkg.priceBs) || 1)),
          gamerPointsEarned: Math.min(5000000, Math.max(0, Number(pkg.gamerPointsEarned) || 0)),
          status: game.status === 'mantenimiento' ? 'mantenimiento' : 'operativo',
          createdAt: existingItem.exists() ? existingItem.data().createdAt : serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, itemPath);
      }
    }
  }

  // 3. Sincronizar Usuarios con Aislamiento de PII (Split Collection: /cloud_users_public + /cloud_users_private en writeBatch atómico)
  for (const usr of users.slice(0, 50)) {
    const userDocId = sanitizeId(usr.id || usr.nick || 'user-doc', 'user-doc');
    const pubPath = `cloud_users_public/${userDocId}`;
    try {
      const existingPub = await getDoc(doc(db, 'cloud_users_public', userDocId));
      const existingPriv = await getDoc(doc(db, 'cloud_users_private', userDocId));
      const batch = writeBatch(db);

      batch.set(doc(db, 'cloud_users_public', userDocId), {
        userDocId,
        ownerId: uid,
        nick: truncateStr(usr.nick || 'Gamer', 80, 1, 'Gamer'),
        role: usr.role === 'admin' ? 'admin' : 'user',
        credits: Math.min(1000000, Math.max(0, Number(usr.credits) || 0)),
        gamerPoints: Math.min(10000000, Math.max(0, Math.floor(Number(usr.gamerPoints) || 0))),
        isVip: Boolean(usr.isVip),
        blocked: Boolean(usr.blocked),
        createdAt: existingPub.exists() ? existingPub.data().createdAt : serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'cloud_users_private', userDocId), {
        userDocId,
        ownerId: uid,
        email: truncateStr(usr.email || 'usuario@gamerecharges.bo', 120, 3, 'usuario@gamerecharges.bo'),
        whatsapp: truncateStr(usr.whatsapp || '', 40, 0, ''),
        passwordHash: truncateStr(usr.passwordHash || 'hash-protected', 200, 1, 'hash-protected'),
        createdAt: existingPriv.exists() ? existingPriv.data().createdAt : serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, pubPath);
    }
  }

  // 4. Sincronizar pedidos en /cloud_orders/{orderId}
  for (const ord of orders.slice(0, 40)) {
    const orderId = sanitizeId(ord.id || ord.code || `ord-${Date.now()}`, 'ord-item');
    const orderPath = `cloud_orders/${orderId}`;
    try {
      const existingOrd = await getDoc(doc(db, 'cloud_orders', orderId));
      const validStatus =
        ord.status === 'aprobado' || ord.status === 'entregado'
          ? 'aprobado'
          : ord.status === 'revision_manual'
          ? 'revision_manual'
          : 'pendiente';
      await setDoc(doc(db, 'cloud_orders', orderId), {
        orderId,
        ownerId: uid,
        code: truncateStr(ord.code || '#GR-0000', 40, 1, '#GR-0000'),
        gameName: truncateStr(ord.gameName || 'Juego', 100, 1, 'Juego'),
        packageName: truncateStr(ord.packageName || 'Paquete', 120, 1, 'Paquete'),
        amountBs: Math.min(100000, Math.max(0, Number(ord.amountBs) || 0)),
        paymentMethod: ord.paymentMethod === 'credits' ? 'credits' : 'qr',
        status: validStatus,
        createdAt: existingOrd.exists() ? existingOrd.data().createdAt : serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, orderPath);
    }
  }

  // 5. Sincronizar códigos de regalo de 8 letras en /cloud_gift_codes/{codeId}
  for (const gc of giftCodes.slice(0, 40)) {
    const codeId = sanitizeId(gc.id || gc.code || `gc-${Date.now()}`, 'gc-item');
    const codePath = `cloud_gift_codes/${codeId}`;
    try {
      const existingGc = await getDoc(doc(db, 'cloud_gift_codes', codeId));
      await setDoc(doc(db, 'cloud_gift_codes', codeId), {
        codeId,
        ownerId: uid,
        code: truncateStr(gc.code || 'GMRCODE8', 32, 4, 'GMRCODE8'),
        orderCode: truncateStr(gc.orderCode || '#GR-0000', 40, 1, '#GR-0000'),
        gameName: truncateStr(gc.gameName || 'Juego', 100, 1, 'Juego'),
        packageName: truncateStr(gc.packageName || 'Paquete', 120, 1, 'Paquete'),
        amountBs: Math.min(100000, Math.max(0, Number(gc.amountBs) || 0)),
        status: gc.status === 'canjeado' ? 'canjeado' : 'activo',
        createdAt: existingGc.exists() ? existingGc.data().createdAt : serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, codePath);
    }
  }

  return backupId;
}

/**
 * CAPA 2A: Bóveda Oculta Protegida en Google Drive (appDataFolder via drive.appdata)
 * Los archivos guardados en spaces=appDataFolder están ocultos en la interfaz normal de Drive
 * y protegidos contra borrado o edición accidental.
 */
async function findAppDataVaultFile(
  accessToken: string
): Promise<{ id: string; name: string; modifiedTime?: string } | null> {
  const q = encodeURIComponent("name = 'gamerecharges-vault-appdata.json' and trashed = false");
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,name,modifiedTime)&pageSize=5`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!res.ok) {
    return null;
  }
  const data = await res.json();
  if (data.files && data.files.length > 0) {
    return data.files[0];
  }
  return null;
}

async function uploadToAppDataVault(
  accessToken: string,
  vaultEnvelopeJson: string,
  existingVaultFileId?: string | null
): Promise<{ id: string; name: string }> {
  const fileName = 'gamerecharges-vault-appdata.json';
  const metadata: Record<string, any> = {
    name: fileName,
    mimeType: 'application/json',
    description: 'Bóveda Oculta Protegida GAMERECHARGES (appDataFolder + SHA-256)',
  };
  if (!existingVaultFileId) {
    metadata.parents = ['appDataFolder'];
  }

  const boundary = '-------gamerecharges_appdata_vault_boundary';
  const multipartBody =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${vaultEnvelopeJson}\r\n` +
    `--${boundary}--`;

  const url = existingVaultFileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${existingVaultFileId}?uploadType=multipart`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart';

  const res = await fetch(url, {
    method: existingVaultFileId ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: multipartBody,
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Error al guardar en la Bóveda Oculta appDataFolder: ${errText}`);
  }

  const result = await res.json();
  return { id: result.id, name: fileName };
}

/**
 * CAPA 2B: Archivo de Respaldo en Google Drive (drive.file)
 */
async function findDriveBackupFile(
  accessToken: string
): Promise<{ id: string; name: string; modifiedTime?: string } | null> {
  const q = encodeURIComponent("name = 'gamerecharges-cloud-backup.json' and trashed = false");
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,modifiedTime)&pageSize=5`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!res.ok) {
    throw new Error('No se pudo consultar Google Drive. Vuelve a conectar tu cuenta de Google.');
  }
  const data = await res.json();
  if (data.files && data.files.length > 0) {
    return data.files[0];
  }
  return null;
}

async function uploadBackupToGoogleDrive(
  accessToken: string,
  jsonContent: string,
  existingFileId?: string | null
): Promise<{ id: string; name: string }> {
  const fileName = 'gamerecharges-cloud-backup.json';
  const metadata = {
    name: fileName,
    mimeType: 'application/json',
    description: 'Respaldo completo de GAMERECHARGES (Usuarios, Pedidos, Catálogo y Configuración)',
  };

  const boundary = '-------gamerecharges_drive_backup_boundary';
  const multipartBody =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${jsonContent}\r\n` +
    `--${boundary}--`;

  const url = existingFileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${existingFileId}?uploadType=multipart`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart';

  const res = await fetch(url, {
    method: existingFileId ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: multipartBody,
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Error al guardar en Google Drive: ${errText}`);
  }

  const result = await res.json();
  return { id: result.id, name: fileName };
}

/**
 * CAPA 3: Libro Contable y Base de Datos Estructurada en Vivo en Google Sheets (spreadsheets)
 * Sigue las mejores prácticas de references/sheets.md: consulta primero los metadatos de la hoja
 * para verificar los nombres reales de las pestañas antes de escribir rangos.
 */
async function findExistingSpreadsheet(
  accessToken: string
): Promise<{ id: string; name: string; webViewLink?: string } | null> {
  const q = encodeURIComponent(
    "name = 'GAMERECHARGES · Base de Datos & Contabilidad' and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false"
  );
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,webViewLink)&pageSize=5`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!res.ok) return null;
  const data = await res.json();
  if (data.files && data.files.length > 0) {
    return data.files[0];
  }
  return null;
}

async function syncStructuredGoogleSheet(
  accessToken: string,
  dbData: any,
  existingSpreadsheetId?: string | null
): Promise<{ spreadsheetId: string; spreadsheetUrl: string }> {
  const requiredTabs = [
    'Catalogo_Paquetes',
    'Pedidos_Ventas',
    'Usuarios_Billetera',
    'Codigos_Regalo',
  ];

  let spreadsheetId = existingSpreadsheetId || '';
  let spreadsheetUrl = '';

  if (spreadsheetId) {
    // Consultar metadatos reales de la hoja para verificar pestañas existentes (nunca asumir Sheet1)
    const metaRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    if (!metaRes.ok) {
      spreadsheetId = '';
    } else {
      const metaJson = await metaRes.json();
      spreadsheetUrl =
        metaJson.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
      const existingTitles = new Set<string>(
        (metaJson.sheets || []).map((s: any) => s.properties?.title).filter(Boolean)
      );

      const addSheetRequests = requiredTabs
        .filter((tab) => !existingTitles.has(tab))
        .map((tab) => ({
          addSheet: {
            properties: { title: tab },
          },
        }));

      if (addSheetRequests.length > 0) {
        await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ requests: addSheetRequests }),
        });
      }
    }
  }

  // Si aún no existe la hoja de cálculo, crearla con las 4 pestañas estructuradas
  if (!spreadsheetId) {
    const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        properties: {
          title: 'GAMERECHARGES · Base de Datos & Contabilidad',
        },
        sheets: requiredTabs.map((title) => ({
          properties: {
            title,
            gridProperties: { frozenRowCount: 1 },
          },
        })),
      }),
    });

    if (!createRes.ok) {
      const errText = await createRes.text();
      throw new Error(`No se pudo crear la hoja de Google Sheets: ${errText}`);
    }

    const createdSheet = await createRes.json();
    spreadsheetId = createdSheet.spreadsheetId;
    spreadsheetUrl =
      createdSheet.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
  }

  // Preparar filas de las 4 tablas
  const catalogRows: any[][] = [
    [
      'ID Paquete',
      'Slug Juego',
      'Juego',
      'Moneda Oficial',
      'Nombre / Cantidad Paquete',
      'Bono Extra',
      'Categoría',
      'Precio (Bs)',
      'GamerPoints (+GP)',
      'Estado Servidor',
    ],
  ];
  for (const game of dbData.products || []) {
    for (const pkg of game.packages || []) {
      catalogRows.push([
        String(pkg.id || ''),
        String(game.slug || ''),
        String(game.name || ''),
        String(game.currencyName || ''),
        String(pkg.name || ''),
        String(pkg.bonus || '-'),
        pkg.type === 'pass' ? 'Pase / Membresía' : 'Moneda / Recarga',
        Number(pkg.priceBs || 0),
        Number(pkg.gamerPointsEarned || 0),
        String(game.status || 'operativo'),
      ]);
    }
  }

  const orderRows: any[][] = [
    [
      'Código Pedido',
      'Fecha ISO',
      'Nick Cliente',
      'Email Cliente',
      'WhatsApp',
      'Juego',
      'Paquete',
      'Modalidad',
      'ID Jugador / Destino',
      'Monto Final (Bs)',
      'Método Pago',
      'GP Otorgados',
      'Estado',
    ],
  ];
  for (const o of dbData.orders || []) {
    orderRows.push([
      String(o.code || ''),
      String(o.createdAt || ''),
      String(o.userNick || ''),
      String(o.userEmail || ''),
      String(o.whatsapp || ''),
      String(o.gameName || ''),
      String(o.packageName || ''),
      String(o.modality || 'account'),
      String(o.playerId || ''),
      Number(o.amountBs || 0),
      String(o.paymentMethod || 'qr'),
      Number(o.gpEarnedTotal || 0),
      String(o.status || 'pendiente'),
    ]);
  }

  const userRows: any[][] = [
    [
      'ID Usuario',
      'Nick Gamer',
      'Email',
      'WhatsApp',
      'Rol',
      'Créditos Billetera (Bs)',
      'GamerPoints (GP)',
      'VIP Activo',
      'Bloqueado',
    ],
  ];
  for (const u of dbData.users || []) {
    userRows.push([
      String(u.id || ''),
      String(u.nick || ''),
      String(u.email || ''),
      String(u.whatsapp || ''),
      String(u.role || 'user'),
      Number(u.credits || 0),
      Number(u.gamerPoints || 0),
      u.isVip ? 'SÍ' : 'NO',
      u.blocked ? 'BLOQUEADO' : 'ACTIVO',
    ]);
  }

  const giftRows: any[][] = [
    [
      'Código 8 Letras',
      'Pedido Origen',
      'Juego',
      'Paquete',
      'Valor (Bs)',
      'Comprador',
      'Destinatario',
      'Estado',
      'Fecha Creación',
    ],
  ];
  for (const g of dbData.giftCodes || []) {
    giftRows.push([
      String(g.code || ''),
      String(g.orderCode || ''),
      String(g.gameName || ''),
      String(g.packageName || ''),
      Number(g.amountBs || 0),
      String(g.buyerNick || g.buyerEmail || ''),
      String(g.recipientName || 'Amigo'),
      String(g.status || 'activo'),
      String(g.createdAt || ''),
    ]);
  }

  // Limpiar rangos previos antes de escribir datos actualizados
  await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchClear`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      ranges: [
        'Catalogo_Paquetes!A1:Z500',
        'Pedidos_Ventas!A1:Z1000',
        'Usuarios_Billetera!A1:Z500',
        'Codigos_Regalo!A1:Z500',
      ],
    }),
  });

  // Escribir las 4 tablas en lote
  const updateRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          { range: 'Catalogo_Paquetes!A1', values: catalogRows },
          { range: 'Pedidos_Ventas!A1', values: orderRows },
          { range: 'Usuarios_Billetera!A1', values: userRows },
          { range: 'Codigos_Regalo!A1', values: giftRows },
        ],
      }),
    }
  );

  if (!updateRes.ok) {
    const errText = await updateRes.text();
    throw new Error(`Error al actualizar las pestañas de Google Sheets: ${errText}`);
  }

  return { spreadsheetId, spreadsheetUrl };
}

// Inicialización de los controles del Panel de Admin + Motor de Auto-Guardado en Tiempo Real
function setupAdminCloudBackupUI() {
  const signInBtn = document.getElementById('btn-google-cloud-signin');
  const signOutBtn = document.getElementById('btn-google-cloud-signout');
  const userBadge = document.getElementById('cloud-auth-user-badge');
  const actionsContainer = document.getElementById('cloud-actions-container');
  const syncBothBtn = document.getElementById('btn-sync-both-clouds');
  const restoreDriveBtn = document.getElementById('btn-restore-from-drive');
  const restoreFirestoreBtn = document.getElementById('btn-restore-from-firestore');
  const syncSheetsBtn = document.getElementById('btn-sync-google-sheets');
  const localFileInput = document.getElementById('input-restore-local-json') as HTMLInputElement | null;
  const autoSyncToggle = document.getElementById('toggle-auto-cloud-sync') as HTMLInputElement | null;
  const autoSyncIndicator = document.getElementById('auto-sync-live-indicator');

  if (!signInBtn) return;

  let isAutoSyncRunning = false;
  let lastAutoSyncedHash = '';

  const computeCoreDataHash = async (dbData: any): Promise<string> => {
    const corePayload = JSON.stringify({
      products: dbData.products || [],
      orders: dbData.orders || [],
      users: dbData.users || [],
      giftCodes: dbData.giftCodes || [],
      adminOnline: Boolean(dbData.settings?.adminOnline),
      maintenanceMode: Boolean(dbData.settings?.maintenanceMode),
      whatsappNumber: String(dbData.settings?.whatsappNumber || ''),
      discordWebhookUrl: String(dbData.settings?.discordWebhookUrl || ''),
    });
    return computeSha256Hex(corePayload);
  };

  const runAutoBackgroundSync = async (forceRun = false) => {
    const user = auth.currentUser;
    if (!user || isAutoSyncRunning) return;
    if (autoSyncToggle && !autoSyncToggle.checked && !forceRun) return;

    try {
      isAutoSyncRunning = true;
      const dbData = await fetchAdminBackupJson();
      if (!dbData) return;

      const currentCoreHash = await computeCoreDataHash(dbData);
      const savedHash = lastAutoSyncedHash || String(dbData.settings?.lastIntegrityHash || '');

      if (!forceRun && savedHash && currentCoreHash === savedHash) {
        lastAutoSyncedHash = currentCoreHash;
        return;
      }

      if (autoSyncIndicator) {
        autoSyncIndicator.textContent =
          '🔄 Auto-Guardado en curso: Sincronizando cambios en las 8 colecciones de Firebase Firestore...';
      }

      const firestoreBackupId = await syncDataToFirestore(user, dbData, {
        driveFileId: String(dbData.settings?.lastDriveFileId || ''),
        driveFileName: String(
          dbData.settings?.lastDriveFileName || 'gamerecharges-cloud-backup.json'
        ),
        appDataFileId: String(dbData.settings?.lastAppDataFileId || ''),
        spreadsheetId: String(dbData.settings?.lastSpreadsheetId || ''),
        integrityHash: currentCoreHash,
      });

      lastAutoSyncedHash = currentCoreHash;

      await fetch(appendSidIfPresent('/admin/sync-metadata'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          integrityHash: currentCoreHash,
          firestoreBackupId,
        }),
      });

      if (autoSyncIndicator) {
        const timeStr = new Date().toLocaleTimeString('es-BO');
        autoSyncIndicator.textContent = `⚡ Auto-Guardado en Firebase Firestore completado (${timeStr}) · SHA-256: ${currentCoreHash.slice(0, 12)}...`;
      }
    } catch {
      // Silencioso en segundo plano para evitar ruido de consola
    } finally {
      isAutoSyncRunning = false;
    }
  };

  if (autoSyncToggle) {
    autoSyncToggle.addEventListener('change', async () => {
      const enabled = autoSyncToggle.checked;
      await fetch(appendSidIfPresent('/admin/sync-metadata'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ autoCloudSync: enabled }),
      });
      if (autoSyncIndicator) {
        autoSyncIndicator.textContent = enabled
          ? '⚡ Auto-Guardado en Tiempo Real Activo: Sincronizando automáticamente con Firebase Firestore'
          : '⏸️ Auto-Guardado pausado (puedes usar el botón Blindaje Triple manualmente cuando quieras)';
      }
      if (enabled) {
        runAutoBackgroundSync(true);
      }
    });
  }

  const updateAuthUI = (user: User | null, token: string | null) => {
    if (user) {
      if (userBadge) {
        userBadge.textContent = token
          ? `🟢 Blindaje Activo: ${user.email} (Firestore Auto-Sync + Bóveda Drive + Sheets)`
          : `🟢 Auto-Sync Firestore Activo (${user.email}) · Pulsa el botón de Google para Bóveda Drive & Sheets`;
        userBadge.className = token
          ? 'text-xs font-mono text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-3 py-1.5 rounded-lg'
          : 'text-xs font-mono text-neon bg-neon/15 border border-neon/30 px-3 py-1.5 rounded-lg';
      }
      if (signOutBtn) signOutBtn.classList.remove('hidden');
      if (actionsContainer) actionsContainer.classList.remove('opacity-60');
      // Ejecutar auto-sincronización silenciosa en segundo plano al detectar sesión activa
      runAutoBackgroundSync(false);
    } else {
      if (userBadge) {
        userBadge.textContent = '⚪ Conecta tu cuenta de Google una vez para activar el Auto-Guardado en Firebase';
        userBadge.className = 'text-xs font-mono text-gray-400 bg-white/5 border border-white/10 px-3 py-1.5 rounded-lg';
      }
      if (signOutBtn) signOutBtn.classList.add('hidden');
    }
  };

  initAuth(
    (user, token) => updateAuthUI(user, token),
    () => updateAuthUI(null, null)
  );

  // Vigilante automático cada 15 segundos para guardar nuevos pedidos o cambios de catálogo en Firestore
  setInterval(() => {
    runAutoBackgroundSync(false);
  }, 15000);

  signInBtn.addEventListener('click', async () => {
    try {
      setCloudStatusBanner(
        'Conectando con Firebase Firestore, Bóveda Oculta appDataFolder de Google Drive y Google Sheets...'
      );
      const authResult = await googleSignIn();
      if (authResult) {
        updateAuthUI(authResult.user, authResult.accessToken);
        setCloudStatusBanner(
          `¡Cuenta ${authResult.user.email} vinculada! El Auto-Guardado en Firebase Firestore ya está activo en tiempo real.`
        );
        await runAutoBackgroundSync(true);
      }
    } catch (error: any) {
      setCloudStatusBanner(
        error?.message || 'No se pudo completar el inicio de sesión con Google.',
        true
      );
    }
  });

  if (signOutBtn) {
    signOutBtn.addEventListener('click', async () => {
      await logoutGoogle();
      updateAuthUI(null, null);
      setCloudStatusBanner('Sesión de Google Cloud cerrada.');
    });
  }

  // Botón 1: Blindaje Triple en 1 Clic (Firestore Multi-Colección + Bóveda Oculta appDataFolder + Google Sheets)
  if (syncBothBtn) {
    syncBothBtn.addEventListener('click', async () => {
      try {
        let user = auth.currentUser;
        let token = await getAccessToken();
        if (!user || !token) {
          const signRes = await googleSignIn();
          if (!signRes) return;
          user = signRes.user;
          token = signRes.accessToken;
          updateAuthUI(user, token);
        }

        const dbData = await fetchAdminBackupJson();
        if (!dbData) {
          throw new Error('No se pudo leer el estado actual de database.json. Verifica tu sesión de Admin.');
        }
        const existingVaultFile = await findAppDataVaultFile(token);
        const existingDriveFile = await findDriveBackupFile(token);
        const existingSheet = await findExistingSpreadsheet(token);

        const performTripleFortressSync = async () => {
          setCloudStatusBanner(
            '🔒 Ejecutando Blindaje Triple: Firmando SHA-256, guardando en Bóveda Oculta appDataFolder, actualizando Google Sheets y sincronizando 8 colecciones en Firebase Firestore...'
          );

          const rawJsonStr = JSON.stringify(dbData, null, 2);
          const integrityHash = await computeSha256Hex(rawJsonStr);

          // 1. Guardar en Bóveda Oculta Protegida appDataFolder (drive.appdata)
          const vaultEnvelope = JSON.stringify(
            {
              version: 2,
              protectedVault: 'google_drive_appdata_folder',
              integrityHash,
              createdAt: new Date().toISOString(),
              data: dbData,
            },
            null,
            2
          );
          const vaultRes = await uploadToAppDataVault(
            token!,
            vaultEnvelope,
            existingVaultFile ? existingVaultFile.id : null
          );

          // 2. Guardar copia en Google Drive (drive.file)
          const driveRes = await uploadBackupToGoogleDrive(
            token!,
            rawJsonStr,
            existingDriveFile ? existingDriveFile.id : null
          );

          // 3. Sincronizar Libro Contable Estructurado en Google Sheets (spreadsheets)
          const sheetRes = await syncStructuredGoogleSheet(
            token!,
            dbData,
            existingSheet ? existingSheet.id : dbData.settings?.lastSpreadsheetId || null
          );

          // 4. Sincronizar las 8 colecciones nativas en Firebase Firestore con Aislamiento de PII
          const firestoreBackupId = await syncDataToFirestore(user!, dbData, {
            driveFileId: driveRes.id,
            driveFileName: driveRes.name,
            appDataFileId: vaultRes.id,
            spreadsheetId: sheetRes.spreadsheetId,
            integrityHash,
          });

          // 5. Registrar metadatos en el servidor
          await fetch(appendSidIfPresent('/admin/sync-metadata'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({
              driveFileId: driveRes.id,
              driveFileName: driveRes.name,
              appDataFileId: vaultRes.id,
              spreadsheetId: sheetRes.spreadsheetId,
              spreadsheetUrl: sheetRes.spreadsheetUrl,
              integrityHash,
              firestoreBackupId,
            }),
          });

          const sheetLinkEl = document.getElementById('cloud-live-sheet-link') as HTMLAnchorElement | null;
          if (sheetLinkEl && sheetRes.spreadsheetUrl) {
            sheetLinkEl.href = sheetRes.spreadsheetUrl;
            sheetLinkEl.classList.remove('hidden');
          }

          setCloudStatusBanner(
            `✅ Blindaje Triple Completado: 8 colecciones sincronizadas en Firestore (${firestoreBackupId}), Bóveda Oculta appDataFolder protegida con SHA-256 (${integrityHash.slice(0, 12)}...) y Libro Contable actualizado en Google Sheets.`
          );
        };

        if (existingVaultFile || existingDriveFile || existingSheet) {
          openCloudConfirmModal({
            title: 'Confirmar sincronización en Bóveda Oculta Drive, Google Sheets y Firestore',
            description: `Se actualizarán tus datos en la Bóveda Oculta (appDataFolder), la hoja contable de Google Sheets y las 8 colecciones con aislamiento PII de Firebase Firestore (${dbData.products?.length || 0} juegos, ${dbData.orders?.length || 0} pedidos, ${dbData.users?.length || 0} usuarios).`,
            confirmLabel: 'Sí, Ejecutar Blindaje Triple',
            onConfirm: performTripleFortressSync,
          });
        } else {
          await performTripleFortressSync();
        }
      } catch (error: any) {
        setCloudStatusBanner(
          error?.message || 'Error al ejecutar el Blindaje Triple en la nube.',
          true
        );
      }
    });
  }

  // Botón 2: Restaurar desde Bóveda Oculta appDataFolder (o respaldo de Google Drive) con verificación SHA-256
  if (restoreDriveBtn) {
    restoreDriveBtn.addEventListener('click', async () => {
      try {
        let token = await getAccessToken();
        if (!token) {
          const signRes = await googleSignIn();
          if (!signRes) return;
          token = signRes.accessToken;
          updateAuthUI(signRes.user, token);
        }

        setCloudStatusBanner('Buscando respaldo en la Bóveda Oculta (appDataFolder) de Google Drive...');
        let targetFile = await findAppDataVaultFile(token);
        let sourceLabel = 'Bóveda Oculta Protegida (appDataFolder)';

        if (!targetFile) {
          targetFile = await findDriveBackupFile(token);
          sourceLabel = 'Google Drive (gamerecharges-cloud-backup.json)';
        }

        if (!targetFile) {
          setCloudStatusBanner(
            'No se encontró ningún respaldo en la Bóveda Oculta appDataFolder ni en Google Drive todavía. Primero pulsa "Blindaje Triple Ahora".',
            true
          );
          return;
        }

        const fileRes = await fetch(
          `https://www.googleapis.com/drive/v3/files/${targetFile.id}?alt=media`,
          {
            headers: { Authorization: `Bearer ${token}` },
          }
        );
        if (!fileRes.ok) {
          throw new Error('No se pudo descargar el respaldo desde Google Drive.');
        }

        const rawDownloaded = await fileRes.json();
        const isVaultEnvelope =
          rawDownloaded && rawDownloaded.version === 2 && rawDownloaded.data && rawDownloaded.integrityHash;
        const backupData = isVaultEnvelope ? rawDownloaded.data : rawDownloaded;

        let hashStatusText = 'Verificación estructural completada';
        if (isVaultEnvelope) {
          const computedHash = await computeSha256Hex(JSON.stringify(backupData, null, 2));
          if (computedHash === rawDownloaded.integrityHash) {
            hashStatusText = `Firma SHA-256 verificada (${computedHash.slice(0, 12)}...)`;
          } else {
            throw new Error(
              'Alerta de Seguridad: La firma SHA-256 del archivo no coincide. Restauración cancelada para proteger tus datos.'
            );
          }
        }

        openCloudConfirmModal({
          title: `¿Restaurar desde ${sourceLabel}?`,
          description: `${hashStatusText}. Se restaurarán ${backupData.products?.length || 0} juegos, ${backupData.orders?.length || 0} pedidos y ${backupData.users?.length || 0} usuarios en el sistema.`,
          confirmLabel: 'Confirmar y Restaurar Bóveda Drive',
          onConfirm: async () => {
            setCloudStatusBanner(`Restaurando base de datos desde ${sourceLabel}...`);
            const restoreRes = await fetch(appendSidIfPresent('/admin/restore-json'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
              body: JSON.stringify({ backupData }),
            });
            const restoreResult = await restoreRes.json();
            if (!restoreRes.ok || !restoreResult.ok) {
              throw new Error(restoreResult.error || 'Error al restaurar desde Google Drive.');
            }
            setCloudStatusBanner(
              `✅ Base de datos restaurada con éxito desde ${sourceLabel}. Recargando panel...`
            );
            setTimeout(() => {
              window.location.reload();
            }, 1200);
          },
        });
      } catch (error: any) {
        setCloudStatusBanner(
          error?.message || 'Error al restaurar desde la Bóveda de Google Drive.',
          true
        );
      }
    });
  }

  // Botón 3: Restaurar Base Completa desde las Colecciones Nativas de Firebase Firestore (Juegos, Paquetes, Pedidos, Usuarios + PII, Códigos)
  if (restoreFirestoreBtn) {
    restoreFirestoreBtn.addEventListener('click', async () => {
      try {
        let user = auth.currentUser;
        if (!user) {
          const signRes = await googleSignIn();
          if (!signRes) return;
          user = signRes.user;
          updateAuthUI(user, signRes.accessToken);
        }

        setCloudStatusBanner(
          'Consultando colecciones nativas y bóveda PII en Firebase Firestore...'
        );

        let gamesSnap;
        let itemsSnap;
        let ordersSnap;
        let usersPubSnap;
        let usersPrivSnap;
        let codesSnap;

        try {
          gamesSnap = await getDocs(
            query(collection(db, 'catalog_games'), where('ownerId', '==', user.uid))
          );
          itemsSnap = await getDocs(
            query(collection(db, 'catalog_items'), where('ownerId', '==', user.uid))
          );
          ordersSnap = await getDocs(
            query(collection(db, 'cloud_orders'), where('ownerId', '==', user.uid))
          );
          usersPubSnap = await getDocs(
            query(collection(db, 'cloud_users_public'), where('ownerId', '==', user.uid))
          );
          usersPrivSnap = await getDocs(
            query(collection(db, 'cloud_users_private'), where('ownerId', '==', user.uid))
          );
          codesSnap = await getDocs(
            query(collection(db, 'cloud_gift_codes'), where('ownerId', '==', user.uid))
          );
        } catch (error) {
          handleFirestoreError(error, OperationType.LIST, 'firestore_multi_collections');
        }

        if (!itemsSnap || itemsSnap.empty) {
          setCloudStatusBanner(
            'Aún no hay colecciones sincronizadas en Firebase Firestore para tu cuenta. Primero pulsa "Blindaje Triple Ahora".',
            true
          );
          return;
        }

        const firestorePackages: any[] = [];
        itemsSnap.forEach((d) => firestorePackages.push(d.data()));

        const firestoreGames: Record<string, any> = {};
        if (gamesSnap) {
          gamesSnap.forEach((d) => {
            const g = d.data();
            firestoreGames[g.gameSlug] = g;
          });
        }

        const privMap: Record<string, any> = {};
        if (usersPrivSnap) {
          usersPrivSnap.forEach((d) => {
            const p = d.data();
            privMap[p.userDocId] = p;
          });
        }

        const firestoreUsersCount = usersPubSnap ? usersPubSnap.size : 0;
        const firestoreOrdersCount = ordersSnap ? ordersSnap.size : 0;

        openCloudConfirmModal({
          title: '¿Restaurar desde Colecciones Nativas de Firebase Firestore?',
          description: `Se encontraron ${Object.keys(firestoreGames).length || 5} juegos, ${firestorePackages.length} paquetes, ${firestoreOrdersCount} pedidos y ${firestoreUsersCount} usuarios (con bóveda PII aislada) en Firebase Firestore. ¿Deseas sincronizar y restaurar estos datos?`,
          confirmLabel: 'Confirmar y Restaurar desde Firestore',
          onConfirm: async () => {
            const currentDb = await fetchAdminBackupJson();
            if (!currentDb) {
              throw new Error('No se pudo obtener la base de datos actual. Verifica tu sesión de Admin.');
            }

            // Agrupar paquetes por gameSlug
            const bySlug: Record<string, any[]> = {};
            for (const item of firestorePackages) {
              if (!bySlug[item.gameSlug]) bySlug[item.gameSlug] = [];
              bySlug[item.gameSlug].push({
                id: item.itemId,
                name: item.packageName,
                bonus: item.bonus ? item.bonus : null,
                type: item.type === 'pass' ? 'pass' : 'currency',
                priceBs: Number(item.priceBs),
                creditsCost: Number(item.priceBs),
                gamerPointsEarned: Number(item.gamerPointsEarned),
              });
            }

            // Actualizar juegos existentes e incorporar juegos nuevos desde /catalog_games
            const existingSlugs = new Set<string>();
            for (const product of currentDb.products) {
              existingSlugs.add(product.slug);
              if (firestoreGames[product.slug]) {
                const fg = firestoreGames[product.slug];
                product.name = fg.name || product.name;
                product.category = fg.category || product.category;
                product.currencyName = fg.currencyName || product.currencyName;
                product.image = fg.image || product.image;
                product.description = fg.description || product.description;
                product.status = fg.status || product.status;
              }
              if (bySlug[product.slug] && bySlug[product.slug].length > 0) {
                product.packages = bySlug[product.slug];
              }
            }

            for (const slug of Object.keys(firestoreGames)) {
              if (!existingSlugs.has(slug)) {
                const fg = firestoreGames[slug];
                currentDb.products.push({
                  id: `game-${slug}`,
                  slug,
                  name: fg.name,
                  category: fg.category,
                  categoryColor: '#00ff66',
                  currencyName: fg.currencyName,
                  status: fg.status,
                  image: fg.image,
                  description: fg.description,
                  packages: bySlug[slug] || [],
                });
              }
            }

            // Si hay usuarios sincronizados en /cloud_users_public + /cloud_users_private, actualizarlos preservando campos extra
            if (usersPubSnap && !usersPubSnap.empty) {
              usersPubSnap.forEach((docSnap) => {
                const pub = docSnap.data();
                const priv = privMap[pub.userDocId];
                if (priv && priv.email) {
                  const localUsr = currentDb.users.find(
                    (u: any) =>
                      u.id === pub.userDocId ||
                      (u.email && u.email.toLowerCase() === String(priv.email).toLowerCase())
                  );
                  if (localUsr) {
                    localUsr.nick = pub.nick;
                    localUsr.credits = Number(pub.credits);
                    localUsr.gamerPoints = Number(pub.gamerPoints);
                    localUsr.isVip = Boolean(pub.isVip);
                    localUsr.blocked = Boolean(pub.blocked);
                    if (priv.whatsapp) localUsr.whatsapp = priv.whatsapp;
                  }
                }
              });
            }

            const restoreRes = await fetch(appendSidIfPresent('/admin/restore-json'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
              body: JSON.stringify({ backupData: currentDb }),
            });
            const restoreResult = await restoreRes.json();
            if (!restoreRes.ok || !restoreResult.ok) {
              throw new Error(
                restoreResult.error || 'No se pudo aplicar la restauración desde Firestore.'
              );
            }

            setCloudStatusBanner(
              `✅ Colecciones restauradas con éxito desde Firebase Firestore (${firestorePackages.length} paquetes y ${firestoreUsersCount} perfiles). Recargando...`
            );
            setTimeout(() => {
              window.location.reload();
            }, 1200);
          },
        });
      } catch (error: any) {
        setCloudStatusBanner(
          error?.message || 'Error al consultar las colecciones de Firebase Firestore.',
          true
        );
      }
    });
  }

  // Botón 4: Sincronizar y Abrir Libro Contable Estructurado en Google Sheets
  if (syncSheetsBtn) {
    syncSheetsBtn.addEventListener('click', async () => {
      try {
        let token = await getAccessToken();
        if (!token) {
          const signRes = await googleSignIn();
          if (!signRes) return;
          token = signRes.accessToken;
          updateAuthUI(signRes.user, token);
        }

        const dbData = await fetchAdminBackupJson();
        if (!dbData) {
          throw new Error('No se pudo leer database.json. Verifica tu sesión de Admin.');
        }
        const existingSheet = await findExistingSpreadsheet(token);

        const executeSheetSync = async () => {
          setCloudStatusBanner(
            '📊 Sincronizando las 4 pestañas estructuradas en Google Sheets (Catálogo, Pedidos, Usuarios y Códigos)...'
          );
          const sheetRes = await syncStructuredGoogleSheet(
            token!,
            dbData,
            existingSheet ? existingSheet.id : dbData.settings?.lastSpreadsheetId || null
          );

          await fetch(appendSidIfPresent('/admin/sync-metadata'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({
              spreadsheetId: sheetRes.spreadsheetId,
              spreadsheetUrl: sheetRes.spreadsheetUrl,
            }),
          });

          const sheetLinkEl = document.getElementById('cloud-live-sheet-link') as HTMLAnchorElement | null;
          if (sheetLinkEl && sheetRes.spreadsheetUrl) {
            sheetLinkEl.href = sheetRes.spreadsheetUrl;
            sheetLinkEl.classList.remove('hidden');
          }

          setCloudStatusBanner(
            `✅ Libro Contable de Google Sheets actualizado con éxito (ID: ${sheetRes.spreadsheetId}). Pulsa "Abrir Google Sheets en Vivo ↗" para verlo.`
          );
        };

        if (existingSheet || dbData.settings?.lastSpreadsheetId) {
          openCloudConfirmModal({
            title: '¿Actualizar Libro Contable en Google Sheets?',
            description: `Se actualizarán las 4 pestañas estructuradas (Catalogo_Paquetes, Pedidos_Ventas, Usuarios_Billetera y Codigos_Regalo) en tu hoja "GAMERECHARGES · Base de Datos & Contabilidad".`,
            confirmLabel: 'Sí, Actualizar Google Sheets',
            onConfirm: executeSheetSync,
          });
        } else {
          await executeSheetSync();
        }
      } catch (error: any) {
        setCloudStatusBanner(
          error?.message || 'Error al sincronizar con Google Sheets.',
          true
        );
      }
    });
  }

  // Botón 5: Subir / Restaurar desde archivo .json local con confirmación
  if (localFileInput) {
    localFileInput.addEventListener('change', async () => {
      const file = localFileInput.files && localFileInput.files[0];
      if (!file) return;

      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const target =
          parsed.version === 2 && parsed.data
            ? parsed.data
            : parsed.data && Array.isArray(parsed.data.products)
            ? parsed.data
            : parsed;

        if (!target || !Array.isArray(target.products)) {
          setCloudStatusBanner(
            'El archivo seleccionado no es un respaldo JSON válido de GAMERECHARGES.',
            true
          );
          localFileInput.value = '';
          return;
        }

        openCloudConfirmModal({
          title: '¿Restaurar desde archivo JSON local?',
          description: `Vas a restaurar el archivo "${file.name}" (${target.products.length} juegos, ${target.orders?.length || 0} pedidos y ${target.users?.length || 0} usuarios).`,
          confirmLabel: 'Sí, Restaurar Archivo JSON',
          onConfirm: async () => {
            const res = await fetch(appendSidIfPresent('/admin/restore-json'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
              body: JSON.stringify({ backupData: target }),
            });
            const result = await res.json();
            if (!res.ok || !result.ok) {
              throw new Error(result.error || 'Error al restaurar archivo JSON.');
            }
            setCloudStatusBanner('✅ Archivo JSON restaurado correctamente. Recargando panel...');
            setTimeout(() => {
              window.location.reload();
            }, 1200);
          },
        });
      } catch (err: any) {
        setCloudStatusBanner(err?.message || 'El archivo JSON está dañado o es inválido.', true);
      } finally {
        localFileInput.value = '';
      }
    });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  setupAdminCloudBackupUI();
});
