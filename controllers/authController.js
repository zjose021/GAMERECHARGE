/**
 * Controlador de Autenticación (/controllers/authController.js)
 * - Cero bugs de login y formularios: Todos los caminos finalizan con res.render o res.redirect.
 * - Reconocimiento estricto del rol 'admin' para zjosejhoel@gmail.com.
 * - Incluye cálculo automático de Racha Diaria de Ingreso:
 *   Día 1 = 0 pts | Día 2 = +5 pts | Día 3 = +6 pts | Día N = (N + 3) GP.
 */

const bcrypt = require('bcryptjs');
const { readDB, updateDBImmediate } = require('../models/db');
const {
  findExistingUserByEmailOrWhatsapp,
  syncUserPurchaseHistoryFromOrders,
} = require('../models/coreOrchestrator');
const {
  calculateVipProgress,
  calculateDailyStreakPoints,
  generateReferralCode,
  getVipTier,
  REFERRAL_REWARD_FRIEND_GP,
  VIP_GOAL_GP,
} = require('../models/economy');

const ADMIN_EMAILS = ['zjosejhoel@gmail.com', 'shirleydanisebas@gmail.com'];
function isAdminEmail(email) {
  return ADMIN_EMAILS.includes(String(email || '').trim().toLowerCase());
}

function getTodayDateString() {
  return new Date().toISOString().slice(0, 10); // YYYY-MM-DD
}

function getDayDifference(prevDateStr, currDateStr) {
  if (!prevDateStr) return null;
  const d1 = new Date(`${prevDateStr}T00:00:00Z`);
  const d2 = new Date(`${currDateStr}T00:00:00Z`);
  return Math.round((d2.getTime() - d1.getTime()) / (1000 * 60 * 60 * 24));
}

/**
 * Renderiza la vista de inicio de sesión (GET /login)
 */
async function renderLogin(req, res) {
  try {
    if (req.session && req.session.user) {
      if (req.session.user.role === 'admin') {
        return res.redirect('/admin');
      }
      return res.redirect('/');
    }
    const db = await readDB();
    return res.render('login', {
      title: 'Iniciar Sesión · GAMERECHARGES',
      user: null,
      settings: db.settings,
      error: req.query.error || null,
      success: req.query.success || null,
    });
  } catch (error) {
    console.error('[AUTH renderLogin ERROR]:', error);
    return res.status(500).render('login', {
      title: 'Iniciar Sesión · GAMERECHARGES',
      user: null,
      settings: { adminOnline: false, maintenanceMode: false },
      error: 'Ocurrió un error al cargar el formulario de ingreso.',
      success: null,
    });
  }
}

/**
 * Procesa el inicio de sesión (POST /login)
 * Inputs requeridos: name="email" y name="password"
 */
async function login(req, res) {
  try {
    const rawEmail = req.body && req.body.email ? String(req.body.email).trim().toLowerCase() : '';
    const rawPassword = req.body && req.body.password ? String(req.body.password) : '';

    const db = await readDB();

    if (!rawEmail || !rawPassword) {
      return res.status(400).render('login', {
        title: 'Iniciar Sesión · GAMERECHARGES',
        user: req.session.user || null,
        settings: db.settings,
        error: 'Por favor ingresa tu correo electrónico y contraseña.',
        success: null,
      });
    }

    const foundUser = db.users.find(
      (u) => u.email && u.email.toLowerCase() === rawEmail
    );

    if (!foundUser) {
      return res.status(401).render('login', {
        title: 'Iniciar Sesión · GAMERECHARGES',
        user: req.session.user || null,
        settings: db.settings,
        error: 'Credenciales incorrectas. Verifica tu correo y contraseña.',
        success: null,
      });
    }

    if (foundUser.blocked) {
      return res.status(403).render('login', {
        title: 'Iniciar Sesión · GAMERECHARGES',
        user: null,
        settings: db.settings,
        error: 'Esta cuenta se encuentra suspendida por el Administrador.',
        success: null,
      });
    }

    const passwordMatches = await bcrypt.compare(rawPassword, foundUser.password);
    if (!passwordMatches) {
      return res.status(401).render('login', {
        title: 'Iniciar Sesión · GAMERECHARGES',
        user: req.session.user || null,
        settings: db.settings,
        error: 'Credenciales incorrectas. Verifica tu correo y contraseña.',
        success: null,
      });
    }

    // Actualizar Racha Diaria de Ingreso en database.json de forma segura
    const todayStr = getTodayDateString();
    let updatedUserRecord = foundUser;

    await updateDBImmediate((data) => {
      const target = data.users.find((u) => u.id === foundUser.id || u.email.toLowerCase() === rawEmail);
      if (target) {
        const diff = getDayDifference(target.lastLoginDate, todayStr);
        if (diff === 1) {
          target.dailyStreak = (Number(target.dailyStreak) || 1) + 1;
          const streakBonus = calculateDailyStreakPoints(target.dailyStreak);
          target.gamerPoints = (Number(target.gamerPoints) || 0) + streakBonus;
        } else if (diff === null || diff > 1) {
          target.dailyStreak = 1;
        }
        target.lastLoginDate = todayStr;
        target.isVip = Number(target.gamerPoints || 0) >= VIP_GOAL_GP;
        if (!target.referralCode) {
          target.referralCode = generateReferralCode(target.nick || target.email, target.id);
        }
        if (!target.savedPlayerIds || typeof target.savedPlayerIds !== 'object') {
          target.savedPlayerIds = {};
        }
        if (!Array.isArray(target.claimedMissions)) {
          target.claimedMissions = [];
        }
        if (!Array.isArray(target.purchaseHistory)) {
          target.purchaseHistory = [];
        }
        syncUserPurchaseHistoryFromOrders(target, data.orders || []);
        if (isAdminEmail(target.email) || target.role === 'admin') {
          target.role = 'admin';
        }
        updatedUserRecord = { ...target };
      }
      return data;
    }, 'user_login');

    const resolvedRole =
      isAdminEmail(updatedUserRecord.email) || updatedUserRecord.role === 'admin'
        ? 'admin'
        : updatedUserRecord.role || 'user';

    if (req.rateLimit && typeof req.rateLimit.resetKey === 'function') {
      req.rateLimit.resetKey(req.ip);
    }

    req.session.user = {
      id: updatedUserRecord.id,
      nick: updatedUserRecord.nick || updatedUserRecord.email.split('@')[0],
      email: updatedUserRecord.email,
      whatsapp: updatedUserRecord.whatsapp || '',
      role: resolvedRole,
      credits: Number(updatedUserRecord.credits || 0),
      gamerPoints: Number(updatedUserRecord.gamerPoints || 0),
      dailyStreak: Number(updatedUserRecord.dailyStreak || 1),
      rechargeStreak: Number(updatedUserRecord.rechargeStreak || 0),
      lastWheelSpin: updatedUserRecord.lastWheelSpin || null,
      vipProgress: calculateVipProgress(updatedUserRecord.gamerPoints || 0),
      vipTier: getVipTier(updatedUserRecord.gamerPoints || 0),
      isVip: Number(updatedUserRecord.gamerPoints || 0) >= VIP_GOAL_GP,
      referralCode: updatedUserRecord.referralCode,
      referredBy: updatedUserRecord.referredBy || null,
      savedPlayerIds: updatedUserRecord.savedPlayerIds || {},
      claimedMissions: updatedUserRecord.claimedMissions || [],
    };

    return req.session.save((err) => {
      if (err) {
        console.error('[SESSION SAVE ERROR]:', err);
        return res.status(500).render('login', {
          title: 'Iniciar Sesión · GAMERECHARGES',
          user: null,
          settings: db.settings,
          error: 'No se pudo iniciar la sesión. Intenta nuevamente.',
          success: null,
        });
      }
      if (resolvedRole === 'admin' || resolvedRole === 'subadmin') {
        return res.redirect('/admin');
      }
      return res.redirect('/');
    });
  } catch (error) {
    console.error('[AUTH login ERROR]:', error);
    return res.status(500).render('login', {
      title: 'Iniciar Sesión · GAMERECHARGES',
      user: req.session ? req.session.user || null : null,
      settings: { adminOnline: false, maintenanceMode: false },
      error: 'Error interno al procesar el inicio de sesión.',
      success: null,
    });
  }
}

/**
 * Renderiza la vista de registro (GET /registro)
 */
async function renderRegister(req, res) {
  try {
    if (req.session && req.session.user) {
      return res.redirect('/');
    }
    const db = await readDB();
    return res.render('registro', {
      title: 'Crear Cuenta · GAMERECHARGES',
      user: null,
      settings: db.settings,
      refQuery: req.query && req.query.ref ? String(req.query.ref).trim().toUpperCase() : '',
      error: null,
    });
  } catch (error) {
    console.error('[AUTH renderRegister ERROR]:', error);
    return res.status(500).render('registro', {
      title: 'Crear Cuenta · GAMERECHARGES',
      user: null,
      settings: { adminOnline: false, maintenanceMode: false },
      refQuery: '',
      error: 'Error al cargar el formulario de registro.',
    });
  }
}

/**
 * Procesa el registro de un nuevo usuario (POST /registro)
 */
async function register(req, res) {
  try {
    const nick = req.body && req.body.nick ? String(req.body.nick).trim() : '';
    const email = req.body && req.body.email ? String(req.body.email).trim().toLowerCase() : '';
    const whatsapp = req.body && req.body.whatsapp ? String(req.body.whatsapp).trim() : '';
    const password = req.body && req.body.password ? String(req.body.password) : '';
    const rawRefCode =
      req.body && req.body.referralCode
        ? String(req.body.referralCode).trim().toUpperCase()
        : '';

    const db = await readDB();

    if (!nick || !email || !password) {
      return res.status(400).render('registro', {
        title: 'Crear Cuenta · GAMERECHARGES',
        user: req.session.user || null,
        settings: db.settings,
        refQuery: rawRefCode,
        error: 'Completa todos los campos obligatorios (Nick, Email y Contraseña).',
      });
    }

    if (password.length < 6) {
      return res.status(400).render('registro', {
        title: 'Crear Cuenta · GAMERECHARGES',
        user: req.session.user || null,
        settings: db.settings,
        refQuery: rawRefCode,
        error: 'La contraseña debe tener al menos 6 caracteres.',
      });
    }

    const duplicateMatch = findExistingUserByEmailOrWhatsapp(db.users || [], {
      email,
      whatsapp,
    });
    if (duplicateMatch) {
      const dupError =
        duplicateMatch.matchedBy === 'whatsapp'
          ? 'Este número de WhatsApp ya pertenece a una cuenta registrada. Inicia sesión para conservar tu historial y saldo.'
          : 'Este correo electrónico ya está registrado. Inicia sesión para conservar tu historial y saldo.';
      return res.status(409).render('registro', {
        title: 'Crear Cuenta · GAMERECHARGES',
        user: req.session.user || null,
        settings: db.settings,
        refQuery: rawRefCode,
        error: dupError,
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const assignedRole = isAdminEmail(email) ? 'admin' : 'user';
    const todayStr = getTodayDateString();
    const newId = `usr-${Date.now()}`;
    const generatedRefCode = generateReferralCode(nick, newId);

    // Verificar si ingresó el código de referido de otro jugador
    let matchedReferrer = null;
    if (rawRefCode) {
      matchedReferrer = db.users.find(
        (u) =>
          (u.referralCode && String(u.referralCode).toUpperCase() === rawRefCode) ||
          generateReferralCode(u.nick || u.email, u.id).toUpperCase() === rawRefCode
      );
    }

    const initialGp = matchedReferrer ? REFERRAL_REWARD_FRIEND_GP : 0;

    const newUser = {
      id: newId,
      nick,
      email,
      whatsapp,
      password: hashedPassword,
      role: assignedRole,
      credits: 0, // Saldo en Bs (1 Crédito = 1 Bs)
      gamerPoints: initialGp, // GamerPoints acumulables (Meta VIP: 30,000 GP)
      isVip: false,
      dailyStreak: 1,
      lastLoginDate: todayStr,
      rechargeStreak: 0,
      lastWheelSpin: null,
      referralCode: generatedRefCode,
      referredBy: matchedReferrer ? matchedReferrer.referralCode || rawRefCode : null,
      referredByUserId: matchedReferrer ? matchedReferrer.id : null,
      referralRewardClaimed: false, // Se marca true cuando este usuario completa su 1ra recarga real y le da +1,500 GP a su padrino
      referralsCount: 0,
      referralGpEarned: 0,
      savedPlayerIds: {},
      claimedMissions: [],
      purchaseHistory: [],
      blocked: false,
      createdAt: new Date().toISOString(),
    };

    await updateDBImmediate((data) => {
      if (!Array.isArray(data.users)) data.users = [];
      const raceMatch = findExistingUserByEmailOrWhatsapp(data.users, { email, whatsapp });
      if (!raceMatch) {
        syncUserPurchaseHistoryFromOrders(newUser, data.orders || []);
        data.users.push(newUser);
      }
      return data;
    }, 'user_register');

    req.session.user = {
      id: newUser.id,
      nick: newUser.nick,
      email: newUser.email,
      whatsapp: newUser.whatsapp,
      role: newUser.role,
      credits: 0,
      gamerPoints: initialGp,
      dailyStreak: 1,
      rechargeStreak: 0,
      lastWheelSpin: null,
      vipProgress: calculateVipProgress(initialGp),
      vipTier: getVipTier(initialGp),
      isVip: false,
      referralCode: newUser.referralCode,
      referredBy: newUser.referredBy,
      savedPlayerIds: {},
      claimedMissions: [],
    };

    return req.session.save((err) => {
      if (err) {
        console.error('[REGISTER SESSION ERROR]:', err);
        return res.redirect('/login');
      }
      return res.redirect('/');
    });
  } catch (error) {
    console.error('[AUTH register ERROR]:', error);
    return res.status(500).render('registro', {
      title: 'Crear Cuenta · GAMERECHARGES',
      user: req.session ? req.session.user || null : null,
      settings: { adminOnline: false, maintenanceMode: false },
      error: 'Ocurrió un error al registrar tu cuenta. Intenta nuevamente.',
    });
  }
}

/**
 * Cierra la sesión actual (GET /logout)
 */
function logout(req, res) {
  try {
    if (!req.session) {
      return res.redirect('/login?__logout=1');
    }
    return req.session.destroy(() => {
      res.clearCookie('connect.sid');
      return res.redirect('/?__logout=1');
    });
  } catch (error) {
    console.error('[AUTH logout ERROR]:', error);
    return res.redirect('/?__logout=1');
  }
}

module.exports = {
  renderLogin,
  login,
  renderRegister,
  register,
  logout,
};
