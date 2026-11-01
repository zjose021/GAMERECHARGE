/**
 * Rutas de Catálogo, Detalle de Producto, Compra Dual, GamerWheel (/ruleta), Canje y Rastreador
 * (/routes/catalogRoutes.js)
 */

const express = require('express');
const catalogController = require('../controllers/catalogController');
const gamerWheelController = require('../controllers/gamerWheelController');
const aiSupportController = require('../controllers/aiSupportController');

const router = express.Router();

// Portada principal
router.get('/', catalogController.renderHome);

// Vista de detalle del juego al pulsar "RECARGAR"
router.get('/juego/:slug', catalogController.renderProductDetail);

// Vista y controlador dedicado de la Ruleta Diaria (GamerWheel)
router.get('/ruleta', gamerWheelController.renderWheelPage);
router.post('/ruleta/girar', gamerWheelController.spinWheel);
router.post('/api/wheel/spin', gamerWheelController.spinWheel);

// Apartado para Comprar Créditos (Saldo en Bs: 1 Crédito = 1 Bs)
router.get('/creditos', catalogController.renderBuyCreditsPage);
router.post('/creditos/comprar', catalogController.createCreditTopupOrder);

// Membresías VIP Mensuales (Gold Rank: 20 Bs / Diamond Rank: 35 Bs)
router.post('/membresia/comprar', catalogController.purchaseMembership);

// Sistema Dual de Compra (Modalidad A: Recargar a mi cuenta | Modalidad B: Generar Código para un amigo)
router.post('/orden/crear', catalogController.createOrder);

// Canje de Código de Regalo de 8 letras ("🎟️ Canjear Código")
router.post('/canjear-codigo', catalogController.redeemGiftCode);

// Carrito de Compras Multi-Producto (Feature 7)
router.get('/carrito', catalogController.renderCartPage);
router.post('/carrito/checkout', catalogController.checkoutCart);

// Verificador Automático de Nick por ID de Jugador (Feature 1)
router.get('/api/verify-player-id', catalogController.verifyPlayerIdApi);

// Validador de Cupones de Descuento Promocionales (Feature 5)
router.post('/api/coupons/validate', catalogController.validateCouponApi);

// API pública del Rastreador Exprés de Pedidos (#GR-XXXX)
router.get('/api/track/:code', catalogController.trackOrderApi);
router.get('/api/track', catalogController.trackOrderApi);

// API pública de Proofs de Compras Reales Verificadas (SOLO pedidos entregados reales)
router.get('/api/proofs/recent', catalogController.getRecentProofsApi);

// Comprobante / Ticket Digital Gamer Verificado (#GR-XXXX)
router.get('/orden/recibo/:code', catalogController.renderOrderReceipt);

// Centro de Perfil Gamer: Agenda de IDs Guardados, Referidos Squad, Misiones GP y Mis Compras
router.get('/perfil', catalogController.renderProfilePage);
router.post('/perfil/guardar-id', catalogController.savePlayerIdToProfile);
router.post('/perfil/eliminar-id', catalogController.deleteSavedPlayerId);
router.post('/perfil/aplicar-referido', catalogController.applyReferralCode);
router.post('/perfil/reclamar-mision', catalogController.claimGamerMission);

// API de Verificación Automática de Comprobantes QR con IA (Fecha de Hoy + Destinatario Hector Zelada Vera)
router.post('/api/verify-receipt-ai', catalogController.verifyReceiptAiApi);

// Asistente IA de Soporte con derivación automática a WhatsApp Oficial
router.post('/api/support-ai', aiSupportController.askSupportAi);

// Buzón de Feedback
router.post('/feedback', catalogController.submitFeedback);

// Idea 3: Estado de Servidores en Vivo
router.get('/estado', catalogController.renderStatusPage);

// Idea 4: Reseñas y Calificaciones con Estrellas
router.post('/resenas/crear', catalogController.submitReview);

module.exports = router;


