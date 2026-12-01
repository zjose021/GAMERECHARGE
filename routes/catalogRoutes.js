/**
 * Rutas de Catálogo, Detalle de Producto, Compra Dual, GamerWheel (/ruleta), Canje y Rastreador
 * (/routes/catalogRoutes.js)
 */

const express = require('express');
const catalogController = require('../controllers/catalogController');
const gamerWheelController = require('../controllers/gamerWheelController');
const aiSupportController = require('../controllers/aiSupportController');

const router = express.Router();

// Portada principal (Centro de Acceso Rápido sin scroll excesivo)
router.get('/', catalogController.renderHome);

// Cada Catálogo en su propia página (/catalogo/juegos, /catalogo/streaming, /catalogo/giftcards, /catalogo/recargas-cuenta, /catalogo/software, /catalogo/paginas-web)
router.get('/catalogo', catalogController.renderCatalogSectionPage);
router.get('/catalogo/:seccion', catalogController.renderCatalogSectionPage);
router.get('/paginas-web', (req, res) => res.redirect('/catalogo/paginas-web'));

// Cada Producto en una página diferente (/juego/:slug)
router.get('/juego/:slug', catalogController.renderProductDetail);

// Vista y controlador dedicado de la Ruleta Diaria (GamerWheel)
router.get('/ruleta', gamerWheelController.renderWheelPage);
router.post('/ruleta/girar', gamerWheelController.spinWheel);
router.post('/api/wheel/spin', gamerWheelController.spinWheel);

// Página aparte: Recarga de Saldo / Comprar Créditos (Saldo en Bs: 1 Crédito = 1 Bs)
router.get('/creditos', catalogController.renderBuyCreditsPage);
router.post('/creditos/comprar', catalogController.createCreditTopupOrder);

// Página aparte: Rangos VIP & Membresías Mensuales (Gold Rank: 20 Bs / Diamond Rank: 35 Bs)
router.get('/rangos', catalogController.renderRanksPage);
router.post('/membresia/comprar', catalogController.purchaseMembership);
router.post('/comprar-rango', catalogController.purchaseMembership);
router.post('/aplicar-referido', catalogController.applyReferralCode);

// Sistema Manual de Compra (Todas las ventas pasan a revisión/entrega manual por el Admin)
router.post('/orden/crear', catalogController.createOrder);

// Página aparte: Canjear Código de Créditos de 8 letras ("🎟️ Canjear Código")
router.get('/canjear', catalogController.renderRedeemCodePage);
router.post('/canjear-codigo', catalogController.redeemGiftCode);

// Página aparte: Calculadora de Presupuesto & GamerPoints
router.get('/calculadora', catalogController.renderCalculatorPage);

// Página aparte: Proofs de Compras Reales Verificadas (100% Reales de Base de Datos)
router.get('/proofs', catalogController.renderProofsPage);

// Página aparte: Ranking Top (Datos 100% Reales de Base de Datos)
router.get('/ranking', catalogController.renderRankingPage);

// Página aparte: Opiniones Reales (Buzón de Feedback de Base de Datos)
router.get('/opiniones', catalogController.renderOpinionsPage);
router.post('/feedback', catalogController.submitFeedback);

// Página aparte: Valoraciones y Reseñas de 1 a 5 Estrellas (100% Reales de Base de Datos)
router.get('/resenas', catalogController.renderReviewsPage);
router.get('/valoraciones', catalogController.renderReviewsPage);
router.post('/resenas/crear', catalogController.submitReview);
router.post('/resena', catalogController.submitReview);

// Página aparte: Carrito de Compras Multi-Producto
router.get('/carrito', catalogController.renderCartPage);
router.post('/carrito/checkout', catalogController.checkoutCart);

// Verificador Automático de Nick por ID de Jugador
router.get('/api/verify-player-id', catalogController.verifyPlayerIdApi);

// Validador de Cupones de Descuento Promocionales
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
router.post('/perfil/actualizar-pin', catalogController.updateCustomerPin);

// API de Verificación de Comprobantes QR con IA (Fecha de Hoy + Destinatario Hector Zelada Vera)
router.post('/api/verify-receipt-ai', catalogController.verifyReceiptAiApi);

// Asistente IA de Soporte con derivación a WhatsApp Oficial
router.post('/api/support-ai', aiSupportController.askSupportAi);

// Página aparte: Servidores de Juegos y Estado de Recargas en Vivo
router.get('/estado', catalogController.renderStatusPage);

// Página aparte: Agendar Cita para Cotizar un Producto o Servicio Más Tarde
router.get('/citas', catalogController.renderQuoteAppointmentsPage);
router.post('/citas/agendar', catalogController.createQuoteAppointment);

// Bloque A (Ideas 1, 2, 3, 4, 7, 9, 10, 11, 15): Página Exclusiva de Revendedores Oficiales y Recibo Marca Blanca
router.get('/revendedores', catalogController.renderResellersPage);
router.get('/revendedores/exportar-csv', catalogController.exportResellerHistoryCsv);
router.get('/recibo-marca-blanca/:code', catalogController.renderWhiteLabelReceiptPage);

// Bloque C (Ideas 31, 32, 44): Verificador Público de Cuenta Oficial de Jhoel, Muro de Preguntas y Encuesta Post-Compra
router.get('/api/verificar-oficial', catalogController.verifyOfficialJhoelApi);
router.post('/preguntas-caja', catalogController.submitCustomerQuestion);
router.post('/perfil/encuesta-pedido', catalogController.submitQuickOrderSurvey);

// Bloque F (Idea 81): Carrito Persistente sincronizado entre Celular y Cuenta
router.get('/api/cart-sync', catalogController.syncUserCartApi);
router.post('/api/cart-sync', catalogController.syncUserCartApi);

// #6: Buscador rápido de pedidos por número de WhatsApp, Correo o Código #GR
router.get('/api/pedidos/consultar', catalogController.searchOrdersQuickApi);

// #20: Estado de entrega en vivo sin recargar la página
router.get('/api/pedidos/estado-vivo', catalogController.pollLiveOrderStatusApi);

// Registro real de vistas y favoritos en database.json
router.post('/api/store/track-interaction', catalogController.trackStoreInteractionApi);

// Generador de Factura / Ticket Oficial con IA (@google/genai)
router.post('/api/ai/generate-invoice', catalogController.generateInvoiceAiApi);

// Verificador Oficial de Facturas (FAC-YYYY-XXXXXX / VER-...)
router.get('/verificar-factura', catalogController.renderVerifyInvoicePage);
router.get('/api/facturas/verificar', catalogController.verifyInvoiceApi);

// 2.1 Racha de Compras con recompensa de saldo gratis (Bs) + 2.2 Centro de Garantía y Soporte en 1 clic
router.post('/perfil/reclamar-racha', catalogController.claimPurchaseStreakBonus);
router.post('/garantia/reportar', catalogController.submitWarrantySupportTicket);

// #14 Lista de Favoritos persistente + #18 Calificación rápida verificada desde el recibo
router.post('/api/favoritos/toggle', catalogController.toggleUserFavoriteApi);
router.post('/orden/recibo/:code/calificar', catalogController.submitVerifiedReceiptRating);

// Asesor IA de Presupuesto y Catálogo (@google/genai gemini-4-hydrogen)
router.post('/api/ia/recomendar', catalogController.recommendProductsAiApi);

// Comercial #5: Alerta de Stock / Precio por WhatsApp (Lista de espera)
router.post('/api/alertas-stock', catalogController.subscribeStockAlertApi);

module.exports = router;





