/**
 * Rutas de Autenticación (/routes/authRoutes.js)
 * - Incluye express-rate-limit para bloquear temporalmente tras 3 intentos fallidos de login.
 */

const express = require('express');
const rateLimit = require('express-rate-limit');
const authController = require('../controllers/authController');
const { readDB } = require('../models/db');

const router = express.Router();

// Protección Anti-Fuerza Bruta: Bloqueo temporal tras 3 intentos fallidos de inicio de sesión
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // Ventana de bloqueo de 15 minutos
  max: 3, // Máximo 3 intentos fallidos
  skipSuccessfulRequests: true, // No penalizar inicios de sesión correctos
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  handler: async (req, res) => {
    try {
      const db = await readDB();
      return res.status(429).render('login', {
        title: 'Iniciar Sesión · GAMERECHARGES',
        user: req.session ? req.session.user || null : null,
        settings: db.settings,
        error:
          'Has superado el límite de 3 intentos fallidos de inicio de sesión. Por seguridad, tu acceso ha sido bloqueado temporalmente por 15 minutos.',
        success: null,
      });
    } catch {
      return res.status(429).render('login', {
        title: 'Iniciar Sesión · GAMERECHARGES',
        user: null,
        settings: { adminOnline: false, maintenanceMode: false },
        error:
          'Demasiados intentos fallidos (máximo 3). Por favor espera 15 minutos antes de volver a intentarlo.',
        success: null,
      });
    }
  },
});

router.get('/login', authController.renderLogin);
router.post('/login', loginLimiter, authController.login);

router.get('/registro', authController.renderRegister);
router.post('/registro', authController.register);

router.get('/logout', authController.logout);

module.exports = router;
