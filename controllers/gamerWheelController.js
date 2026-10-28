/**
 * Controlador de la GamerWheel - Ruleta Diaria (/controllers/gamerWheelController.js)
 * - Gestiona el contador de uso diario en la sesión del usuario (dailyWheelCount / lastWheelSpin).
 * - Asigna únicamente GamerPoints entre 10 y 1,500 GP por giro.
 * - Registra el resultado de cada giro de forma segura en database.json (usando la cola Lock).
 */

const { readDB, updateDB } = require('../models/db');
const {
  spinGamerWheel,
  calculateVipProgress,
  WHEEL_GP_PRIZES,
  VIP_GOAL_GP,
  formatBs,
} = require('../models/economy');

function getTodayDateString() {
  return new Date().toISOString().slice(0, 10); // YYYY-MM-DD
}

/**
 * Sincroniza el contador de uso diario en req.session.user y verifica si ya giró hoy
 */
function syncWheelSessionState(req, userRecord) {
  const todayStr = getTodayDateString();
  const lastSpinDate = userRecord.lastWheelSpin || null;
  const usedToday = lastSpinDate === todayStr ? Number(userRecord.dailyWheelCount || 1) : 0;

  if (req.session) {
    req.session.wheelDate = todayStr;
    req.session.dailyWheelCount = usedToday;

    req.session.user = {
      ...(req.session.user || {}),
      id: userRecord.id,
      nick: userRecord.nick || userRecord.email.split('@')[0],
      email: userRecord.email,
      whatsapp: userRecord.whatsapp || '',
      role: userRecord.role || 'user',
      credits: Number(userRecord.credits || 0),
      gamerPoints: Number(userRecord.gamerPoints || 0),
      lastWheelSpin: lastSpinDate,
      dailyWheelCount: usedToday,
      canSpinWheelToday: usedToday < 1,
      vipProgress: calculateVipProgress(userRecord.gamerPoints || 0),
      isVip: Number(userRecord.gamerPoints || 0) >= VIP_GOAL_GP,
    };
  }

  return {
    todayStr,
    usedToday,
    canSpin: usedToday < 1,
  };
}

/**
 * Renderiza la vista dedicada de la Ruleta Diaria (GET /ruleta)
 */
async function renderWheelPage(req, res) {
  try {
    const db = await readDB();
    let wheelState = {
      todayStr: getTodayDateString(),
      usedToday: 0,
      canSpin: false,
    };
    let userHistory = [];

    if (req.session && req.session.user) {
      const userRecord = db.users.find(
        (u) => u.id === req.session.user.id || u.email === req.session.user.email
      );
      if (userRecord) {
        wheelState = syncWheelSessionState(req, userRecord);
        userHistory = Array.isArray(userRecord.wheelHistory)
          ? userRecord.wheelHistory.slice(0, 10)
          : [];
      }
    }

    return res.render('ruleta', {
      title: 'GamerWheel · Ruleta Diaria de GamerPoints · GAMERECHARGES',
      user: req.session ? req.session.user || null : null,
      settings: db.settings,
      wheelPrizes: WHEEL_GP_PRIZES,
      dailyWheelCount: wheelState.usedToday,
      maxDailySpins: 1,
      canSpin: wheelState.canSpin,
      userHistory,
      spinResultGp: req.query.gp ? Number(req.query.gp) : null,
      spinError: req.query.error || null,
      formatBs,
      VIP_GOAL_GP,
    });
  } catch (error) {
    console.error('[GAMERWHEEL renderWheelPage ERROR]:', error);
    return res.redirect('/');
  }
}

/**
 * Procesa el giro de la Ruleta Diaria (POST /ruleta/girar y POST /api/wheel/spin)
 * - Verifica que el usuario esté autenticado y que su contador diario en sesión y DB sea < 1.
 * - Otorga entre 10 y 1,500 GP, incrementa el contador diario en sesión y registra en database.json.
 */
async function spinWheel(req, res) {
  const wantsJson =
    req.xhr ||
    (req.headers.accept && req.headers.accept.includes('application/json')) ||
    (req.headers['content-type'] && req.headers['content-type'].includes('application/json')) ||
    req.originalUrl.startsWith('/api/');

  try {
    const sessionUser = req.session && req.session.user ? req.session.user : null;
    const fallbackUserId = req.body && req.body.userId ? String(req.body.userId).trim() : '';

    if (!sessionUser && !fallbackUserId) {
      if (wantsJson) {
        return res.status(401).json({
          ok: false,
          authRequired: true,
          message: 'Debes iniciar sesión para girar la GamerWheel diaria.',
        });
      }
      return res.redirect('/login?error=Inicia+sesi%C3%B3n+para+girar+la+GamerWheel+diaria');
    }

    const todayStr = getTodayDateString();

    let spinData = null;
    let alreadyUsedInDb = false;
    let updatedUser = null;

    await updateDB((data) => {
      const userRecord = data.users.find((u) => {
        if (sessionUser) {
          return u.id === sessionUser.id || u.email === sessionUser.email;
        }
        return u.id === fallbackUserId;
      });

      if (!userRecord) return data;

      const usedInDb =
        userRecord.lastWheelSpin === todayStr ? Number(userRecord.dailyWheelCount || 1) : 0;

      if (usedInDb >= 1) {
        alreadyUsedInDb = true;
        updatedUser = { ...userRecord };
        return data;
      }

      // Calcular premio aleatorio ponderado entre 10 y 1,500 GP
      spinData = spinGamerWheel();

      userRecord.gamerPoints = Number(userRecord.gamerPoints || 0) + spinData.gpWon;
      userRecord.lastWheelSpin = todayStr;
      userRecord.dailyWheelCount = usedInDb + 1;
      userRecord.isVip = userRecord.gamerPoints >= VIP_GOAL_GP;

      // Registrar historial del giro en el usuario y en database.json
      if (!Array.isArray(userRecord.wheelHistory)) {
        userRecord.wheelHistory = [];
      }
      const spinEntry = {
        id: `spin-${Date.now()}`,
        userId: userRecord.id,
        userNick: userRecord.nick,
        gpWon: spinData.gpWon,
        segmentIndex: spinData.segmentIndex,
        totalGpAfter: userRecord.gamerPoints,
        date: todayStr,
        createdAt: new Date().toISOString(),
      };
      userRecord.wheelHistory.unshift(spinEntry);

      if (!Array.isArray(data.wheelSpins)) {
        data.wheelSpins = [];
      }
      data.wheelSpins.unshift(spinEntry);

      updatedUser = { ...userRecord };
      return data;
    });

    if (alreadyUsedInDb) {
      if (updatedUser) syncWheelSessionState(req, updatedUser);
      const msg = 'Ya utilizaste tu tiro gratis de hoy (1/1). ¡Vuelve mañana para girar nuevamente!';
      if (wantsJson) {
        return res.status(400).json({
          ok: false,
          alreadySpun: true,
          dailyWheelCount: 1,
          maxDailySpins: 1,
          message: msg,
        });
      }
      return res.redirect(`/ruleta?error=${encodeURIComponent(msg)}`);
    }

    if (!spinData || !updatedUser) {
      if (wantsJson) {
        return res.status(401).json({
          ok: false,
          authRequired: true,
          message: 'Tu sesión expiró. Por favor inicia sesión nuevamente para girar la ruleta.',
        });
      }
      return res.redirect('/login');
    }

    // Actualizar el contador diario en la sesión del usuario
    const synced = syncWheelSessionState(req, updatedUser);

    return req.session.save(() => {
      if (wantsJson) {
        return res.status(200).json({
          ok: true,
          gpWon: spinData.gpWon,
          segmentIndex: spinData.segmentIndex,
          prizes: spinData.prizes,
          dailyWheelCount: synced.usedToday,
          maxDailySpins: 1,
          totalGp: updatedUser.gamerPoints,
          vipProgress: calculateVipProgress(updatedUser.gamerPoints),
          message: `¡Felicidades! Ganaste +${spinData.gpWon.toLocaleString('es-BO')} GamerPoints (GP) en la GamerWheel.`,
        });
      }
      return res.redirect(`/ruleta?gp=${spinData.gpWon}`);
    });
  } catch (error) {
    console.error('[GAMERWHEEL spinWheel ERROR]:', error);
    if (wantsJson) {
      return res.status(500).json({
        ok: false,
        message: 'Error interno al procesar el giro de la ruleta.',
      });
    }
    return res.redirect('/ruleta?error=Error+interno+al+girar+la+ruleta');
  }
}

module.exports = {
  renderWheelPage,
  spinWheel,
};
