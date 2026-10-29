/**
 * Rutas del Panel de Control Administrador Avanzado (/routes/adminRoutes.js) - FASE 1 + FASE 2
 * - Protegidas estrictamente con requireAdmin (role === 'admin').
 */

const express = require('express');
const adminController = require('../controllers/adminController');

const router = express.Router();

router.use(adminController.requireAdmin);

router.get('/', adminController.renderDashboard);
router.get('/export-csv', adminController.exportFinancialCsv);

router.post('/toggle-status', adminController.toggleAdminStatus);
router.post('/toggle-maintenance', adminController.toggleMaintenance);
router.post('/toggle-game-status', adminController.toggleGameStatus);

// Gestor de Pedidos y Clientes (Fase 2)
router.post('/aprobar-pedido', adminController.approveOrder);
router.post('/acreditar-creditos', adminController.creditUserBalance);
router.post('/resend-discord', adminController.resendDiscordOrder);
router.post('/adjuntar-qr', adminController.attachOrderQr);
router.post('/bloquear-cliente', adminController.toggleBlockUser);
router.post('/config', adminController.updateAdminConfig);
router.post('/test-discord', adminController.testDiscordWebhook);
router.post('/test-discord-proof', adminController.testDiscordProofWebhook);
router.post('/publicar-noticia', adminController.publishNews);

// Gestor de Catálogos, Juegos y Paquetes (Precios, Cantidades, Bonos, Pases)
router.post('/catalogo/agregar-paquete', adminController.addPackage);
router.post('/catalogo/editar-paquete', adminController.updatePackage);
router.post('/catalogo/eliminar-paquete', adminController.deletePackage);
router.post('/catalogo/editar-juego', adminController.updateGameInfo);
router.post('/catalogo/agregar-juego', adminController.addGame);

// Centro de Doble Respaldo: Firebase Firestore (Opción B) + Google Drive & JSON (Opción A)
router.get('/backup-json', adminController.downloadJsonBackup);
router.post('/restore-json', adminController.restoreJsonBackup);
router.post('/sync-metadata', adminController.updateCloudSyncMetadata);

module.exports = router;
