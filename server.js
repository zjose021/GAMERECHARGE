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
const authRoutes = require('./routes/authRoutes');
const catalogRoutes = require('./routes/catalogRoutes');
const adminRoutes = require('./routes/adminRoutes');

const app = express();
const PORT = process.env.PORT || 3000;

const crypto = require('crypto');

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

// Firma y verificación compatible con cookie-signature de express-session para iframes que bloquean cookies de 3ros
function signSessionId(sessionId) {
  const mac = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(String(sessionId))
    .digest('base64')
    .replace(/=+$/, '');
  return `${sessionId}.${mac}`;
}

function verifySignedToken(signedToken) {
  if (!signedToken || typeof signedToken !== 'string') return null;
  const clean = signedToken.startsWith('s:') ? signedToken.slice(2) : signedToken;
  const dotIdx = clean.lastIndexOf('.');
  if (dotIdx <= 0) return null;
  const rawSid = clean.slice(0, dotIdx);
  const expected = signSessionId(rawSid);
  if (clean === expected) {
    return clean;
  }
  return null;
}

// Configuración de Sesiones con MemoryStore único compartido
const sessionMiddleware = session({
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
  // 1. Si el navegador en el iframe del Preview bloquea cookies de terceros, recuperar __sid firmado
  const candidateToken =
    (req.query && req.query.__sid) ||
    (req.body && req.body.__sid) ||
    req.headers['x-session-token'] ||
    null;

  const verifiedToken = verifySignedToken(candidateToken);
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
          if (typeof c === 'string' && c.includes('connect.sid=') && !c.includes('Partitioned')) {
            return `${c}; Partitioned`;
          }
          return c;
        };
        value = Array.isArray(value) ? value.map(patchCookie) : patchCookie(value);
      }
    }
    return origSetHeader(name, value);
  };

  return sessionMiddleware(req, res, () => {
    if (req.session && req.session.cookie) {
      const proto = String(req.headers['x-forwarded-proto'] || '');
      const isHttps = req.secure || proto.includes('https');
      req.session.cookie.secure = isHttps;
      req.session.cookie.sameSite = isHttps ? 'none' : 'lax';
    }

    // 3. Preservar automáticamente __sid en redirecciones internas cuando el usuario tiene sesión activa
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
        req.session &&
        req.session.user &&
        req.sessionID &&
        !targetUrl.includes('__sid=')
      ) {
        const token = signSessionId(req.sessionID);
        const sep = targetUrl.includes('?') ? '&' : '?';
        targetUrl = `${targetUrl}${sep}__sid=${encodeURIComponent(token)}`;
      }
      return args.length === 2 ? origRedirect(status, targetUrl) : origRedirect(targetUrl);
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
    res.locals.sessionToken = activeUser && req.sessionID ? signSessionId(req.sessionID) : '';
    res.locals.formatBs = formatBs;
    res.locals.VIP_GOAL_GP = VIP_GOAL_GP;
    res.locals.getVipTier = getVipTier;
    res.locals.VIP_TIERS = VIP_TIERS;
    const db = await readDB();
    res.locals.settings = db.settings;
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
    res.locals.sessionToken = '';
    res.locals.formatBs = formatBs;
    res.locals.VIP_GOAL_GP = VIP_GOAL_GP;
    res.locals.getVipTier = getVipTier;
    res.locals.VIP_TIERS = VIP_TIERS;
    res.locals.settings = { adminOnline: false, maintenanceMode: false };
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

// Configurar guardado automático antes de que el servidor se apague (SIGTERM / SIGINT de Render)
setupGracefulShutdown();

// Restaurar copia de seguridad desde Firestore al arrancar el servidor
syncOnStartup()
  .catch((err) => console.warn('[SERVER CLOUD STARTUP NOTICE]:', err.message))
  .finally(() => {
    // Iniciar tarea programada de respaldo automático cada 48 horas (database.backup.json)
    startAutoBackup();

    app.listen(PORT, '0.0.0.0', () => {
      console.log(`====================================================`);
      console.log(`⚡ GAMERECHARGES Servidor activo en http://localhost:${PORT}`);
      console.log(`🛡️  Persistencia Nube Firestore + Respaldo de Apagado/Encendido activos`);
      console.log(`====================================================`);
    });
  });

module.exports = app;
