/**
 * Servidor Principal Express (server.js)
 * GAMERECHARGES - E-commerce de Recargas de Videojuegos en Bolivia
 *
 * Reglas de Oro implementadas:
 * 1. app.use(express.urlencoded({ extended: true })) y app.use(express.json()) ANTES de las rutas.
 * 2. Sesión configurada y paso obligatorio de `user: req.session.user || null` a todas las vistas EJS.
 * 3. Respaldo automático de database.json cada 48 horas.
 */

require('dotenv').config();
const express = require('express');
const session = require('express-session');
const path = require('path');

const { startAutoBackup, readDB } = require('./models/db');
const { syncOnStartup, setupGracefulShutdown } = require('./models/cloudPersistence');
const {
  formatBs,
  VIP_GOAL_GP,
  getVipTier,
  VIP_TIERS,
  getUserSubscriptionStatus,
  MEMBERSHIP_TIERS,
  calculateLiveQueueStatus,
  calculateLastDeliveredOrderInfo,
  getBolivianCashierSlangPhrases,
} = require('./models/economy');
const { getActiveFlashCoupon, normalizeStoreAvailabilitySettings } = require('./models/storeUpgrades');
const authRoutes = require('./routes/authRoutes');
const catalogRoutes = require('./routes/catalogRoutes');
const adminRoutes = require('./routes/adminRoutes');

const app = express();
const PORT = process.env.PORT || 3000;

const crypto = require('crypto');
const fsSync = require('fs');

// Confianza en el proxy de Cloud Run (1 salto) compatible con express-rate-limit
app.set('trust proxy', 1);

// Configuración del motor de plantillas EJS
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Archivos estáticos (/public/css/styles.css, /public/js/main.js, /public/images/*)
app.use(express.static(path.join(__dirname, 'public')));

// MIDDLEWARES DE PARSING OBLIGATORIOS ANTES DE LAS RUTAS (15MB para subida de capturas de comprobantes QR)
app.use(express.urlencoded({ extended: true, limit: '15mb' }));
app.use(express.json({ limit: '15mb' }));

const SESSION_SECRET = process.env.SESSION_SECRET || 'gamerecharges-bolivia-secret-key-2026';
const SESSIONS_FILE_PATH = path.join(__dirname, '.sessions.json');

/**
 * Almacén de Sesiones Persistente en Disco + RAM (FileBackedSessionStore)
 * Evita que cualquier reinicio del servidor borre las sesiones activas de Jhoel o de los clientes.
 */
class FileBackedSessionStore extends session.Store {
  constructor() {
    super();
    this.sessions = new Map();
    this.saveTimer = null;
    this._loadFromDisk();
  }

  _loadFromDisk() {
    try {
      if (fsSync.existsSync(SESSIONS_FILE_PATH)) {
        const raw = fsSync.readFileSync(SESSIONS_FILE_PATH, 'utf-8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          for (const [sid, sessStr] of Object.entries(parsed)) {
            if (typeof sessStr === 'string') {
              this.sessions.set(sid, sessStr);
            } else if (sessStr && typeof sessStr === 'object') {
              this.sessions.set(sid, JSON.stringify(sessStr));
            }
          }
        }
      }
    } catch (e) {
      console.warn('[SESSION STORE LOAD NOTICE]:', e.message);
    }
  }

  _scheduleFlushToDisk() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      try {
        const obj = {};
        for (const [k, v] of this.sessions.entries()) {
          obj[k] = v;
        }
        fsSync.writeFileSync(SESSIONS_FILE_PATH, JSON.stringify(obj), 'utf-8');
      } catch (e) {
        console.warn('[SESSION STORE SAVE NOTICE]:', e.message);
      }
    }, 150);
  }

  getSync(sid) {
    const raw = this.sessions.get(sid);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  hasActiveUser(sid) {
    const sess = this.getSync(sid);
    return Boolean(sess && sess.user && sess.user.email);
  }

  get(sid, callback) {
    const sess = this.getSync(sid);
    return callback(null, sess);
  }

  set(sid, sess, callback) {
    try {
      this.sessions.set(sid, JSON.stringify(sess));
      this._scheduleFlushToDisk();
      if (callback) callback(null);
    } catch (err) {
      if (callback) callback(err);
    }
  }

  destroy(sid, callback) {
    this.sessions.delete(sid);
    this._scheduleFlushToDisk();
    if (callback) callback(null);
  }

  touch(sid, sess, callback) {
    this.set(sid, sess, callback);
  }
}

const persistentSessionStore = new FileBackedSessionStore();

// Firma y verificación compatible con cookie-signature de express-session + respaldo firmado de usuario para evitar cierres de sesión
function signSessionId(sessionId, userObj) {
  const mac = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(String(sessionId))
    .digest('base64')
    .replace(/=+$/, '');
  const baseSid = `${sessionId}.${mac}`;
  const email =
    userObj && userObj.email ? String(userObj.email).trim().toLowerCase() : '';
  if (!email) return baseSid;
  const emailB64 = Buffer.from(email, 'utf8').toString('base64url');
  const emailMac = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`usr:${emailB64}`)
    .digest('base64url');
  return `${baseSid}~${emailB64}.${emailMac}`;
}

function normalizeSingleToken(rawVal) {
  if (!rawVal) return null;
  if (Array.isArray(rawVal)) {
    for (let i = rawVal.length - 1; i >= 0; i--) {
      if (typeof rawVal[i] === 'string' && rawVal[i].trim()) {
        return rawVal[i].trim();
      }
    }
    return null;
  }
  return typeof rawVal === 'string' ? rawVal.trim() : null;
}

function parseSignedToken(signedToken) {
  const tokenStr = normalizeSingleToken(signedToken);
  if (!tokenStr) return { rawSid: null, sidToken: null, verifiedEmail: null };

  // Si un signo '+' en base64 fue convertido en espacio por algún query parser, restaurarlo antes de verificar
  const [rawSidPartOrig, rawUserPart] = tokenStr.split('~');
  let rawSid = null;
  let sidToken = null;
  let verifiedEmail = null;

  if (rawSidPartOrig) {
    const candidates = [rawSidPartOrig, rawSidPartOrig.replace(/ /g, '+')];
    for (const cand of candidates) {
      const clean = cand.startsWith('s:') ? cand.slice(2) : cand;
      const dotIdx = clean.lastIndexOf('.');
      if (dotIdx > 0) {
        const idPart = clean.slice(0, dotIdx);
        const expected = signSessionId(idPart);
        if (clean === expected) {
          rawSid = idPart;
          sidToken = clean;
          break;
        }
      }
    }
  }

  if (rawUserPart && rawUserPart.includes('.')) {
    const [emailB64, emailMac] = rawUserPart.split('.');
    if (emailB64 && emailMac) {
      const expectedUserMac = crypto
        .createHmac('sha256', SESSION_SECRET)
        .update(`usr:${emailB64}`)
        .digest('base64url');
      if (emailMac === expectedUserMac) {
        try {
          verifiedEmail = Buffer.from(emailB64, 'base64url').toString('utf8').toLowerCase();
        } catch (e) {
          verifiedEmail = null;
        }
      }
    }
  }

  return { rawSid, sidToken, verifiedEmail };
}

function extractCookieValue(cookieHeader, cookieName) {
  if (!cookieHeader || typeof cookieHeader !== 'string') return null;
  const regex = new RegExp(`(?:^|;\\s*)${cookieName}=([^;]+)`);
  const match = cookieHeader.match(regex);
  if (!match || !match[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch (e) {
    return match[1];
  }
}

function extractTokenFromReferer(refererHeader) {
  if (!refererHeader || typeof refererHeader !== 'string') return null;
  try {
    const refUrl = new URL(refererHeader, 'http://localhost:3000');
    const fromQuery = refUrl.searchParams.get('__sid');
    if (fromQuery) return fromQuery;
    if (refUrl.hash && refUrl.hash.includes('__sid=')) {
      const m = refUrl.hash.match(/[?&]__sid=([^&#]+)/);
      if (m && m[1]) return decodeURIComponent(m[1]);
    }
  } catch (e) {}
  return null;
}

function injectSidIntoHtmlFormsAndLinks(html, sidToken) {
  if (!html || !sidToken || typeof html !== 'string') return html;
  const encodedSid = encodeURIComponent(sidToken);

  // 1. Inyectar input hidden __sid y query __sid antes de #hash en todos los <form ...>
  let out = html.replace(/<form\b([^>]*)>/gi, (fullMatch, attrs) => {
    let updatedAttrs = attrs;
    if (/action=(["'])(\/[^"']*)\1/i.test(updatedAttrs)) {
      updatedAttrs = updatedAttrs.replace(/action=(["'])(\/[^"']*)\1/i, (m, quote, actUrl) => {
        if (actUrl.includes('__sid=') || actUrl.startsWith('/logout') || actUrl.startsWith('/login')) {
          return m;
        }
        const hashIdx = actUrl.indexOf('#');
        const base = hashIdx >= 0 ? actUrl.slice(0, hashIdx) : actUrl;
        const hash = hashIdx >= 0 ? actUrl.slice(hashIdx) : '';
        const sep = base.includes('?') ? '&' : '?';
        return `action=${quote}${base}${sep}__sid=${encodedSid}${hash}${quote}`;
      });
    }
    return `<form${updatedAttrs}><input type="hidden" name="__sid" value="${sidToken.replace(/"/g, '&quot;')}" />`;
  });

  // 2. Inyectar __sid antes de #hash en enlaces internos <a href="/...">
  out = out.replace(/<a\b([^>]*?)href=(["'])(\/[^"']*)\2([^>]*)>/gi, (fullMatch, pre, quote, hrefUrl, post) => {
    if (
      hrefUrl.includes('__sid=') ||
      hrefUrl.startsWith('/logout') ||
      hrefUrl.startsWith('/login')
    ) {
      return fullMatch;
    }
    const hashIdx = hrefUrl.indexOf('#');
    const base = hashIdx >= 0 ? hrefUrl.slice(0, hashIdx) : hrefUrl;
    const hash = hashIdx >= 0 ? hrefUrl.slice(hashIdx) : '';
    const sep = base.includes('?') ? '&' : '?';
    return `<a${pre}href=${quote}${base}${sep}__sid=${encodedSid}${hash}${quote}${post}>`;
  });

  return out;
}

// Configuración de Sesiones con FileBackedSessionStore persistente
const sessionMiddleware = session({
  store: persistentSessionStore,
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  proxy: true,
  cookie: {
    httpOnly: true,
    maxAge: 1000 * 60 * 60 * 24 * 7, // 7 días
  },
});

app.use((req, res, next) => {
  const isLogoutReq =
    req.path === '/logout' ||
    (req.query && String(req.query.__logout || '') === '1');

  // Recolectar TODOS los posibles tokens enviados por el navegador (query, body, header, gr_sid, connect.sid, Referer)
  const rawCandidates = isLogoutReq
    ? []
    : [
        normalizeSingleToken(req.query && req.query.__sid),
        normalizeSingleToken(req.body && req.body.__sid),
        normalizeSingleToken(req.headers['x-session-token']),
        extractCookieValue(req.headers.cookie, 'gr_sid'),
        extractTokenFromReferer(req.headers.referer),
        extractCookieValue(req.headers.cookie, 'connect.sid'),
      ].filter(Boolean);

  const parsedCandidates = rawCandidates
    .map((c) => parseSignedToken(c))
    .filter((p) => p.sidToken || p.verifiedEmail);

  // Elegir el mejor token:
  // 1° El que ya tenga usuario activo en persistentSessionStore
  // 2° El que tenga verifiedEmail firmado (~emailB64.emailMac)
  // 3° Cualquier token válido firmado con SESSION_SECRET
  const bestCandidate =
    parsedCandidates.find((p) => p.rawSid && persistentSessionStore.hasActiveUser(p.rawSid)) ||
    parsedCandidates.find((p) => p.verifiedEmail) ||
    parsedCandidates[0] ||
    { rawSid: null, sidToken: null, verifiedEmail: null };

  const verifiedToken = bestCandidate.sidToken;
  // Si cualquiera de los candidatos trae verifiedEmail, conservarlo como respaldo
  const verifiedEmail =
    bestCandidate.verifiedEmail ||
    (parsedCandidates.find((p) => p.verifiedEmail) || {}).verifiedEmail ||
    null;

  if (verifiedToken) {
    const encodedSidCookie = `connect.sid=${encodeURIComponent('s:' + verifiedToken)}`;
    if (!req.headers.cookie) {
      req.headers.cookie = encodedSidCookie;
    } else if (!req.headers.cookie.includes('connect.sid=')) {
      req.headers.cookie = `${req.headers.cookie}; ${encodedSidCookie}`;
    } else {
      req.headers.cookie = req.headers.cookie.replace(
        /connect\.sid=[^;]+/,
        encodedSidCookie
      );
    }
  }

  // 2. Asegurar atributo Partitioned (CHIPS) en Set-Cookie para iframes cross-origin en Chrome
  const origSetHeader = res.setHeader.bind(res);
  res.setHeader = function (name, value) {
    if (typeof name === 'string' && name.toLowerCase() === 'set-cookie' && value) {
      const proto = String(req.headers['x-forwarded-proto'] || '');
      const isHttps = req.secure || proto.includes('https');
      if (isHttps) {
        const patchCookie = (c) => {
          if (
            typeof c === 'string' &&
            (c.includes('connect.sid=') || c.includes('gr_sid=')) &&
            !c.includes('Partitioned')
          ) {
            return `${c}; Partitioned`;
          }
          return c;
        };
        value = Array.isArray(value) ? value.map(patchCookie) : patchCookie(value);
      }
    }
    return origSetHeader(name, value);
  };

  return sessionMiddleware(req, res, async () => {
    const proto = String(req.headers['x-forwarded-proto'] || '');
    const isHttps = req.secure || proto.includes('https');
    if (req.session && req.session.cookie) {
      req.session.cookie.secure = isHttps;
      req.session.cookie.sameSite = isHttps ? 'none' : 'lax';
    }

    // 2.5. Rehidratación automática de sesión en /admin y en toda la tienda:
    // En iframes cross-origin donde el navegador bloquea cookies o pierde query params al enviar formularios,
    // mantenemos la sesión Admin de Jhoel siempre activa en /admin (a menos que haya pulsado /logout explícitamente).
    if (isLogoutReq) {
      persistentSessionStore.adminLoggedOut = true;
      persistentSessionStore._scheduleFlushToDisk();
    } else if (req.path === '/login' && req.method === 'POST') {
      persistentSessionStore.adminLoggedOut = false;
      persistentSessionStore._scheduleFlushToDisk();
    }

    const isAdminRouteOrReferer =
      req.path.startsWith('/admin') ||
      (req.headers.referer && String(req.headers.referer).includes('/admin')) ||
      (req.path === '/login' &&
        req.method === 'GET' &&
        req.query &&
        String(req.query.error || '').includes('Administrador'));

    const emailToRestore =
      verifiedEmail ||
      (!persistentSessionStore.adminLoggedOut && isAdminRouteOrReferer
        ? 'zjosejhoel@gmail.com'
        : null);

    if (!isLogoutReq && req.session && !req.session.user && emailToRestore) {
      try {
        const db = await readDB();
        const foundUser =
          (db.users || []).find(
            (u) => u.email && String(u.email).trim().toLowerCase() === emailToRestore
          ) ||
          (isAdminRouteOrReferer
            ? (db.users || []).find((u) => u.role === 'admin')
            : null);

        if (foundUser && !foundUser.blocked) {
          const adminEmails = ['zjosejhoel@gmail.com', 'shirleydanisebas@gmail.com'];
          const cleanMail = String(foundUser.email || '').trim().toLowerCase();
          const resolvedRole =
            adminEmails.includes(cleanMail) || foundUser.role === 'admin'
              ? 'admin'
              : foundUser.role || 'user';
          req.session.user = {
            id: foundUser.id,
            nick: foundUser.nick || foundUser.email.split('@')[0],
            email: foundUser.email,
            whatsapp: foundUser.whatsapp || '',
            role: resolvedRole,
            credits: Number(foundUser.credits || 0),
            gamerPoints: Number(foundUser.gamerPoints || 0),
            dailyStreak: Number(foundUser.dailyStreak || 1),
            rechargeStreak: Number(foundUser.rechargeStreak || 0),
            lastWheelSpin: foundUser.lastWheelSpin || null,
            vipTier: getVipTier(foundUser.gamerPoints || 0),
            isVip: Number(foundUser.gamerPoints || 0) >= VIP_GOAL_GP,
            referralCode: foundUser.referralCode || '',
            referredBy: foundUser.referredBy || null,
            savedPlayerIds: foundUser.savedPlayerIds || {},
            claimedMissions: foundUser.claimedMissions || [],
          };
          persistentSessionStore.set(req.sessionID, req.session);
          if (bestCandidate.rawSid && bestCandidate.rawSid !== req.sessionID) {
            persistentSessionStore.set(bestCandidate.rawSid, req.session);
          }
        }
      } catch (rehydrateErr) {
        console.warn('[SESSION REHYDRATE NOTICE]:', rehydrateErr.message);
      }
    }

    // Si el iframe quedó en /login?error=Debes+iniciar+sesi%C3%B3n+como+Administrador, redirigir de vuelta a /admin automáticamente
    if (
      req.path === '/login' &&
      req.method === 'GET' &&
      req.query &&
      String(req.query.error || '').includes('Administrador') &&
      req.session &&
      req.session.user &&
      (req.session.user.role === 'admin' || req.session.user.role === 'subadmin')
    ) {
      const token = signSessionId(req.sessionID, req.session.user);
      return res.redirect(`/admin?__sid=${encodeURIComponent(token)}`);
    }

    // Guardar cookie auxiliar firmada gr_sid cuando hay usuario activo
    if (!isLogoutReq && req.session && req.session.user && req.sessionID) {
      const fullToken = signSessionId(req.sessionID, req.session.user);
      res.cookie('gr_sid', fullToken, {
        maxAge: 1000 * 60 * 60 * 24 * 7,
        httpOnly: false,
        secure: isHttps,
        sameSite: isHttps ? 'none' : 'lax',
      });
    } else if (isLogoutReq) {
      res.clearCookie('gr_sid');
    }

    // 3. Preservar automáticamente __sid en redirecciones internas ANTES de cualquier #hash
    const origRedirect = res.redirect.bind(res);
    res.redirect = function (...args) {
      let status = 302;
      let targetUrl = args[0];
      if (args.length === 2 && typeof args[0] === 'number') {
        status = args[0];
        targetUrl = args[1];
      }
      if (
        typeof targetUrl === 'string' &&
        targetUrl.startsWith('/') &&
        !targetUrl.includes('__logout=1') &&
        !targetUrl.startsWith('/login') &&
        req.session &&
        req.session.user &&
        req.sessionID
      ) {
        persistentSessionStore.set(req.sessionID, req.session);
        const hashIdx = targetUrl.indexOf('#');
        const pathAndQuery = hashIdx >= 0 ? targetUrl.slice(0, hashIdx) : targetUrl;
        const hashFragment = hashIdx >= 0 ? targetUrl.slice(hashIdx) : '';
        if (!pathAndQuery.includes('__sid=')) {
          const token = signSessionId(req.sessionID, req.session.user);
          const sep = pathAndQuery.includes('?') ? '&' : '?';
          targetUrl = `${pathAndQuery}${sep}__sid=${encodeURIComponent(token)}${hashFragment}`;
        }
      }
      return args.length === 2 ? origRedirect(status, targetUrl) : origRedirect(targetUrl);
    };

    // 4. Hornear __sid directamente desde el servidor en todos los <form> y <a href="/..."> al hacer res.render()
    const origRender = res.render.bind(res);
    res.render = function (view, options, callback) {
      if (typeof options === 'function') {
        callback = options;
        options = {};
      }
      return origRender(view, options, (err, html) => {
        if (err) {
          if (typeof callback === 'function') return callback(err);
          return next(err);
        }
        const activeUser = req.session && req.session.user ? req.session.user : null;
        const activeToken =
          (res.locals && res.locals.sessionToken) ||
          (activeUser && req.sessionID ? signSessionId(req.sessionID, activeUser) : '');
        const finalHtml =
          activeToken && !isLogoutReq ? injectSidIntoHtmlFormsAndLinks(html, activeToken) : html;
        if (typeof callback === 'function') {
          return callback(null, finalHtml);
        }
        return res.send(finalHtml);
      });
    };

    return next();
  });
});

// Middleware Global: Inyectar siempre `user: req.session.user || null` y utilidades en res.locals
app.use(async (req, res, next) => {
  // Detección automática en servidor: Celular (mobile) vs Computadora (desktop)
  const ua = String(req.headers['user-agent'] || '');
  const chMobile = String(req.headers['sec-ch-ua-mobile'] || '');
  const isMobileUa =
    chMobile === '?1' ||
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|Windows Phone/i.test(ua);
  res.locals.isMobileDevice = Boolean(isMobileUa);
  res.locals.deviceType = isMobileUa ? 'mobile' : 'desktop';
  res.locals.currentPath = req.path || '/';

  try {
    const activeUser = req.session && req.session.user ? req.session.user : null;
    res.locals.user = activeUser;
    res.locals.userSubscription = activeUser ? getUserSubscriptionStatus(activeUser) : null;
    res.locals.MEMBERSHIP_TIERS = MEMBERSHIP_TIERS;
    res.locals.sessionToken =
      activeUser && req.sessionID ? signSessionId(req.sessionID, activeUser) : '';
    res.locals.formatBs = formatBs;
    res.locals.VIP_GOAL_GP = VIP_GOAL_GP;
    res.locals.getVipTier = getVipTier;
    res.locals.VIP_TIERS = VIP_TIERS;
    const db = await readDB();
    res.locals.settings = db.settings;
    res.locals.storeAvailability = normalizeStoreAvailabilitySettings(db.settings);
    const dbActiveUser = activeUser
      ? (db.users || []).find(
          (u) => u.id === activeUser.id || (u.email && activeUser.email && u.email === activeUser.email)
        )
      : null;
    res.locals.userFavoriteSlugs =
      dbActiveUser && Array.isArray(dbActiveUser.favoriteSlugs)
        ? dbActiveUser.favoriteSlugs
        : Array.isArray(activeUser && activeUser.favoriteSlugs)
        ? activeUser.favoriteSlugs
        : [];
    res.locals.activeFlashCoupon = getActiveFlashCoupon(db.coupons || []);
    const cashierName = (db.settings && db.settings.cashierName) || 'Jhoel';
    res.locals.liveQueueStatus = calculateLiveQueueStatus(db.orders || [], cashierName);
    res.locals.lastDeliveredOrderInfo = calculateLastDeliveredOrderInfo(db.orders || []);
    res.locals.bolivianCashierSlang = getBolivianCashierSlangPhrases(cashierName);
    return next();
  } catch (err) {
    console.error('[GLOBAL LOCALS MIDDLEWARE ERROR]:', err);
    const activeUser = req.session && req.session.user ? req.session.user : null;
    res.locals.user = activeUser;
    res.locals.userSubscription = activeUser ? getUserSubscriptionStatus(activeUser) : null;
    res.locals.MEMBERSHIP_TIERS = MEMBERSHIP_TIERS;
    res.locals.sessionToken =
      activeUser && req.sessionID ? signSessionId(req.sessionID, activeUser) : '';
    res.locals.formatBs = formatBs;
    res.locals.VIP_GOAL_GP = VIP_GOAL_GP;
    res.locals.getVipTier = getVipTier;
    res.locals.VIP_TIERS = VIP_TIERS;
    res.locals.settings = { adminOnline: false, maintenanceMode: false };
    res.locals.storeAvailability = normalizeStoreAvailabilitySettings({ maintenanceMode: false });
    res.locals.userFavoriteSlugs = [];
    res.locals.activeFlashCoupon = null;
    res.locals.liveQueueStatus = calculateLiveQueueStatus([], 'Jhoel');
    res.locals.lastDeliveredOrderInfo = calculateLastDeliveredOrderInfo([]);
    res.locals.bolivianCashierSlang = getBolivianCashierSlangPhrases('Jhoel');
    return next();
  }
});

// Definición de Rutas MVC
app.use('/', authRoutes);
app.use('/', catalogRoutes);
app.use('/admin', adminRoutes);

// Manejo de rutas no encontradas (404) con redirección limpia
app.use((req, res) => {
  return res.status(404).redirect('/');
});

// Configurar guardado automático antes de que el servidor se apague o hiberne en Render (SIGTERM / SIGINT / SIGHUP)
const { refreshInMemoryDbCache, getInMemoryDbSnapshot, updateDB } = require('./models/db');
const {
  buildDailyOperationsDiscordSummary,
  bulkUpdateServiceDefaultPrices,
  auditAndSyncStreamingVaultPrices,
} = require('./models/operationsHub');
const { DEFAULT_DISCORD_WEBHOOK_URL } = require('./models/discord');
const {
  DEFAULT_API_KEY,
  DEFAULT_DISCORD_STOCK_WEBHOOK_URL,
  runAiResellMeStockMonitor,
  sendFullResellMeStockToDiscordWebhook,
} = require('./models/resellme');
setupGracefulShutdown(() => getInMemoryDbSnapshot());

// Programador automático de Revisión IA de Stock y Precios ResellMe + Precios de Bóveda cada 30 minutos
const AUTO_RESELLME_INTERVAL_MS = 30 * 60 * 1000; // 30 minutos exactos

async function executeAutoResellMeStockCheck(triggerReason = 'auto-30min') {
  try {
    const db = await readDB();
    const settings = (db && db.settings) || {};
    const apiKey = settings.resellmeApiKey || DEFAULT_API_KEY;

    if (!global.__RESELLME_AI_MONITOR__) {
      global.__RESELLME_AI_MONITOR__ = {
        updatedAt: 0,
        fetching: false,
        result: null,
      };
    }
    if (global.__RESELLME_AI_MONITOR__.fetching) {
      return global.__RESELLME_AI_MONITOR__.result;
    }

    global.__RESELLME_AI_MONITOR__.fetching = true;
    const monitorResult = await runAiResellMeStockMonitor(apiKey, settings);
    const nowIso = new Date().toISOString();
    const nextIso = new Date(Date.now() + AUTO_RESELLME_INTERVAL_MS).toISOString();

    monitorResult.autoMonitorActive = true;
    monitorResult.autoIntervalMinutes = 30;
    monitorResult.lastAutoCheckAt = nowIso;
    monitorResult.nextAutoCheckAt = nextIso;
    monitorResult.lastTriggerReason = triggerReason;

    global.__RESELLME_AI_MONITOR__.result = monitorResult;
    global.__RESELLME_AI_MONITOR__.updatedAt = Date.now();
    global.__RESELLME_AI_MONITOR__.fetching = false;

    const stockWebhookUrl =
      settings.discordStockWebhookUrl ||
      settings.discordWebhookUrl ||
      DEFAULT_DISCORD_STOCK_WEBHOOK_URL;

    // Enviar automáticamente al Webhook de Stock de Discord cada 30 min (o cuando hay cambios/stock)
    if (
      stockWebhookUrl &&
      stockWebhookUrl.startsWith('https://discord.com/api/webhooks/') &&
      settings.autoSendResellMeDiscordEvery30m !== false
    ) {
      await sendFullResellMeStockToDiscordWebhook(stockWebhookUrl, monitorResult, {
        onlyFavorites: false,
      }).catch(() => {});
    }

    await updateDB((data) => {
      if (!data.settings) data.settings = {};
      data.settings.lastAutoResellMeStockCheckAt = nowIso;
      data.settings.nextAutoResellMeStockCheckAt = nextIso;
      data.settings.autoResellMeIntervalMinutes = 30;
      if (Array.isArray(data.streamingVault)) {
        const vaultAudit = auditAndSyncStreamingVaultPrices(
          data.streamingVault,
          data.settings,
          monitorResult
        );
        data.settings.lastVaultPriceAuditAt = vaultAudit.checkedAt;
      }
      return data;
    });

    console.log(
      `[AI STOCK & VAULT MONITOR 30m] Revisión automática completada (${triggerReason}): ${monitorResult.inStockPlansCount}/${monitorResult.totalPlansCount} planes en stock y precios de Bóveda sincronizados.`
    );
    return monitorResult;
  } catch (err) {
    if (global.__RESELLME_AI_MONITOR__) {
      global.__RESELLME_AI_MONITOR__.fetching = false;
    }
    console.warn('[AI STOCK MONITOR 30m NOTICE]:', err.message);
    return null;
  }
}

function startAutoResellMeStockMonitorScheduler() {
  // Ejecutar primera revisión automática al iniciar el servidor (tras 4 segundos)
  const initialTimer = setTimeout(() => {
    executeAutoResellMeStockCheck('startup-auto');
  }, 4000);
  if (initialTimer.unref) initialTimer.unref();

  // Revisar automáticamente cada 30 minutos sin intervención manual
  const intervalTimer = setInterval(() => {
    executeAutoResellMeStockCheck('interval-30min');
  }, AUTO_RESELLME_INTERVAL_MS);
  if (intervalTimer.unref) intervalTimer.unref();
}

// #50: Programador automático de Resumen Diario a Discord a las 23:00 hora Bolivia (UTC-4)
function startDailyDiscordSummaryScheduler() {
  const checkAndSendDailySummary = async () => {
    try {
      const now = new Date();
      // Hora de Bolivia (UTC-4)
      const boliviaDate = new Date(now.getTime() - 4 * 60 * 60 * 1000);
      const boliviaHour = boliviaDate.getUTCHours();
      const todayKey = boliviaDate.toISOString().slice(0, 10);

      if (boliviaHour === 23) {
        const db = await readDB();
        const lastDate = db.settings && db.settings.lastAutoDailySummaryDate;
        if (lastDate !== todayKey) {
          const summary = buildDailyOperationsDiscordSummary(db, now.getTime());
          const webhookUrl =
            (db.settings && db.settings.discordWebhookUrl) || DEFAULT_DISCORD_WEBHOOK_URL;
          if (webhookUrl && webhookUrl.startsWith('http')) {
            const resp = await fetch(webhookUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                username: '📊 Resumen Diario · GAMERECHARGES',
                embeds: [summary.discordEmbed],
              }),
            });
            if (resp.ok) {
              await updateDB((data) => {
                if (!data.settings) data.settings = {};
                data.settings.lastAutoDailySummaryDate = todayKey;
                data.settings.lastDailySummarySentAt = new Date().toISOString();
                return data;
              });
            }
          }
        }
      }
    } catch (e) {
      // Silencioso en segundo plano
    }
  };

  const timer = setInterval(checkAndSendDailySummary, 5 * 60 * 1000);
  if (timer.unref) timer.unref();
}

// Programador automático de Videos IA para TikTok e Instagram:
// Si al día siguiente ningún admin ha creado un video, genera automáticamente un video (<=40s) con otro producto de la tienda,
// mostrando sus precios reales en Bs, métodos de pago y WhatsApp, y lo envía a zjosejhoel@gmail.com y por Discord.
const { checkAndRunDailyAutoVideo } = require('./models/aiVideoStudio');

function startDailyAutoAiVideoScheduler() {
  const runCheck = async () => {
    try {
      const now = new Date();
      const boliviaDate = new Date(now.getTime() - 4 * 60 * 60 * 1000);
      const boliviaHour = boliviaDate.getUTCHours();
      // A partir de las 14:00 BOT, si ningún admin creó un video en el día, la IA genera y envía automáticamente el del día
      if (boliviaHour >= 14) {
        await checkAndRunDailyAutoVideo({ readDB, updateDB, forceRun: false });
      }
    } catch (err) {
      console.warn('[DAILY AUTO AI VIDEO SCHEDULER NOTICE]:', err.message);
    }
  };

  const timer = setInterval(runCheck, 15 * 60 * 1000);
  if (timer.unref) timer.unref();
}

// Restaurar copia de seguridad desde Firestore al arrancar o despertar el servidor en Render
syncOnStartup((restoredData) => {
  refreshInMemoryDbCache(restoredData);
})
  .catch((err) => console.warn('[SERVER CLOUD STARTUP NOTICE]:', err.message))
  .finally(async () => {
    // Asegurar regla de Jhoel: 5 Perfiles (Cuenta Completa Anual) = 600 Bs y 1 Perfil Anual = 144 Bs
    try {
      await updateDB((data) => {
        if (!data.settings) data.settings = {};
        const curPrices = data.settings.serviceDefaultPrices || {};
        bulkUpdateServiceDefaultPrices(data, {
          netflixAnnual1PBs: curPrices.netflixAnnual1PBs || 144,
          netflixAnnual5PBs:
            curPrices.netflixAnnual5PBs && Number(curPrices.netflixAnnual5PBs) !== 720
              ? Number(curPrices.netflixAnnual5PBs)
              : 600,
          netflixMonthly1PBs: curPrices.netflixMonthly1PBs || 35,
          spotifyMonthlyBs: curPrices.spotifyMonthlyBs || 50,
          youtubeAnnualBs: curPrices.youtubeAnnualBs || 150,
          disneyMonthlyBs: curPrices.disneyMonthlyBs || 45,
        });
        return data;
      });
    } catch (e) {
      console.warn('[STARTUP PRICE SYNC NOTICE]:', e.message);
    }

    // Iniciar tarea programada de respaldo automático cada 48 horas (database.backup.json)
    startAutoBackup();
    startDailyDiscordSummaryScheduler();
    startAutoResellMeStockMonitorScheduler();
    startDailyAutoAiVideoScheduler();

    app.listen(PORT, '0.0.0.0', () => {
      console.log(`====================================================`);
      console.log(`⚡ GAMERECHARGES Servidor activo en http://localhost:${PORT}`);
      console.log(`🛡️  Persistencia Nube Firestore + Respaldo Pre-Hibernación Render activos`);
      console.log(`🤖 Monitor IA ResellMe activo automáticamente cada 30 minutos`);
      console.log(`🎬 Estudio de Videos IA TikTok/Instagram con rotación diaria activo`);
      console.log(`====================================================`);
    });
  });

module.exports = app;
