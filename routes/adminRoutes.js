/**
 * Rutas del Panel de Control Administrador Avanzado (/routes/adminRoutes.js) - FASE 1 + FASE 2
 * - Protegidas estrictamente con requireAdmin (role === 'admin').
 */

const express = require('express');
const adminController = require('../controllers/adminController');

const router = express.Router();

router.use(adminController.requireAdmin);

router.get('/', adminController.renderDashboard);
router.get('/api/pending-orders-check', adminController.checkPendingOrders);
router.get('/export-csv', adminController.exportFinancialCsv);
router.get('/cierre-caja-csv', adminController.exportFinancialCsv);
router.get('/flyer-estados', adminController.renderFlyerEstados);

router.post('/toggle-status', adminController.toggleAdminStatus);
router.post('/toggle-maintenance', adminController.toggleMaintenance);
router.post('/toggle-game-status', adminController.toggleGameStatus);
router.post('/toggle-double-gp', adminController.toggleDoubleGpEvent);

// Gestor de Pedidos y Clientes (Fase 2)
router.post('/aprobar-pedido', adminController.approveOrder);
router.post('/acreditar-creditos', adminController.creditUserBalance);
router.post('/resend-discord', adminController.resendDiscordOrder);
router.post('/resend-discord-proof', adminController.resendDiscordProof);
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
router.post('/catalogo/actualizar-stock', adminController.updateProductStock);

// Gestor de Cupones Promocionales (Feature 5)
router.post('/cupones/crear', adminController.createCoupon);
router.post('/cupones/toggle', adminController.toggleCoupon);
router.post('/cupones/eliminar', adminController.deleteCoupon);

// Centro de Doble Respaldo: Firebase Firestore (Opción B) + Google Drive & JSON (Opción A)
router.get('/backup-json', adminController.downloadJsonBackup);
router.post('/restore-json', adminController.restoreJsonBackup);
router.post('/sync-metadata', adminController.updateCloudSyncMetadata);
router.post('/cloud-sync-now', adminController.forceCloudSyncNow);

// Proveedor #1 ResellMe API (resellme.xyz)
router.get('/resellme/balance', adminController.getResellMeLiveBalance);
router.get('/resellme/products', adminController.getResellMeLiveProducts);
router.post('/resellme/import-product', adminController.importResellMeProduct);
router.post('/resellme/save-key', adminController.saveResellMeKey);
router.post('/resellme/dispatch-order', adminController.dispatchOrderWithResellMe);

// Referencias de Chat Reales WhatsApp / Discord (Idea 3)
router.post('/referencias-chat/agregar', adminController.addChatReference);
router.post('/referencias-chat/enviar-discord', adminController.resendDiscordProof);
router.post('/referencias-chat/eliminar', adminController.deleteChatReference);

// Citas Agendadas para Cotizar Productos Más Tarde
router.post('/citas/atender', adminController.completeQuoteAppointment);
router.post('/citas/eliminar', adminController.deleteQuoteAppointment);

// Idea 3 & Idea 8: Aviso de Bancos Hoy en Bolivia + Bitácora de Reposiciones del Día
router.post('/actualizar-bitacora-bancos', adminController.updateBankAndRestockLog);

// Bloque A & B: Gestión de Revendedores Oficiales, Admins Secundarios, Permisos, Turnos y Botón de Pánico
router.post('/cambiar-rol-usuario', adminController.updateUserRoleAndPermissions);
router.post('/toggle-bloqueo-subadmins', adminController.toggleLockSubadmins);
router.post('/cambiar-turno-rapido', adminController.quickSwitchCashierShift);
router.post('/tomar-pedido', adminController.takeOrderInQueue);
router.post('/nota-interna-pedido', adminController.saveInternalOrderNote);
router.post('/registrar-reemplazo-garantia', adminController.registerWarrantyReplacement);

// Bloque D: Bóveda / Inventario de Cuentas Madre Streaming (Gestor de Perfiles y Cuentas Completas)
router.post('/boveda/agregar-cuenta', adminController.addStreamingVaultAccount);
router.post('/boveda/actualizar-cuenta', adminController.updateStreamingVaultAccount);
router.post('/boveda/liberar-perfil', adminController.toggleVaultProfileStatus);
router.post('/boveda/venta-rapida', adminController.quickSaleVaultAccount);
router.post('/boveda/reemplazar-garantia', adminController.replaceVaultWarranty);
router.post('/boveda/marcar-baneo-garantia', adminController.markVaultBannedWarrantyAction);
router.post('/boveda/reemplazar-credenciales-proveedor', adminController.replaceProviderWarrantyCredentialsAction);
router.post('/boveda/editar-precios-vendido', adminController.updateSoldVaultPrices);
router.post('/boveda/eliminar-cuenta', adminController.deleteStreamingVaultAccount);
router.post('/boveda/incidencias/agregar', adminController.addVaultIncidentAction);
router.post('/boveda/incidencias/eliminar', adminController.deleteVaultIncidentAction);

// Editar precios de venta y compra en pedidos ya vendidos (#gestor-pedidos)
router.post('/pedidos/editar-precios', adminController.updateOrderPrices);
router.post('/pedidos/verificar-comprobante-ia', adminController.verifyOrderReceiptAiAdminAction);

// #1 Agenda de Clientes Frecuentes de WhatsApp (Autocompletar)
router.post('/clientes-frecuentes/guardar', adminController.saveFrequentClient);
router.post('/clientes-frecuentes/eliminar', adminController.deleteFrequentClient);

// Monitor Automático con IA de Stock y Costos con Tarjeta en ResellMe (13.6 Bs/EUR + 0.99 EUR)
router.post('/resellme/check-ai-stock', adminController.checkResellMeAiStockNow);
router.get('/resellme/check-ai-stock', adminController.checkResellMeAiStockNow);
router.post('/resellme/send-stock-webhook', adminController.sendResellMeStockWebhookAction);
router.post('/resellme/toggle-favorito', adminController.toggleResellMeFavoritePlanAction);

// Bloque C (#32): Responder Preguntas Reales de Visitantes desde Caja
router.post('/responder-pregunta', adminController.answerCustomerQuestion);

// Bloque F: Gestor Manual de Vencimientos para Ventas por WhatsApp / Externas (Mensual / Anual / 2 Años, Pago, Webhook 4 días antes, Pasar a Libre)
router.post('/vencimientos/agregar', adminController.addManualRenewal);
router.post('/vencimientos/actualizar', adminController.updateManualRenewal);
router.post('/vencimientos/pasar-anual', adminController.upgradeManualRenewalToAnnualAction);
router.post('/vencimientos/extender-rapido', adminController.quickExtendManualRenewalAction);
router.post('/vencimientos/cancelar-liberar', adminController.cancelAndFreeManualRenewal);
router.post('/vencimientos/reasignar', adminController.reassignFreeManualRenewal);
router.post('/vencimientos/notificar-discord', adminController.sendManualRenewalDiscordAlert);
router.post('/vencimientos/eliminar', adminController.deleteManualRenewal);
router.post('/vencimientos/personal/agregar', adminController.addSalesStaffMemberAction);
router.post('/vencimientos/personal/eliminar', adminController.deleteSalesStaffMemberAction);
router.post('/boveda-streaming/revisar-precios-bot', adminController.auditVaultPricesNowAction);

// Gestor Manual de Comisiones por Pagar a Cajeros y Revendedores (WhatsApp o Web) + Pedir QR por WhatsApp
router.post('/comisiones-manuales/agregar', adminController.addManualCommission);
router.post('/comisiones-manuales/actualizar', adminController.updateManualCommission);
router.post('/comisiones-manuales/toggle-pago', adminController.toggleManualCommissionPaid);
router.post('/comisiones-manuales/eliminar', adminController.deleteManualCommission);

// Buscador global instantáneo en todo el Panel Admin
router.get('/api/global-search', adminController.adminGlobalSearchApi);

// Cambio masivo de precios por servicio para nuevas ventas (sin alterar cuentas ya vendidas)
router.post('/catalogo/precios-rapidos', adminController.updateServiceDefaultPrices);

// Resumen diario automático/manual al Discord de Jhoel
router.post('/discord/resumen-diario', adminController.sendDailyDiscordSummaryNow);

// 2.2 Centro de Garantía y Soporte en 1 Clic (Gestión de tickets reportados por clientes + Swap de Bóveda en 1 Clic)
router.post('/garantias/resolver', adminController.updateWarrantyTicketStatusAction);
router.post('/garantias/swap-boveda', adminController.swapVaultFromWarrantyTicketAction);

// Admin, Bóveda y Control #2: Toggle rápido A pedido (0) / Reponer Stock + Resolver alertas de clientes
router.post('/catalogo/toggle-a-pedido', adminController.toggleProductOnDemandStockAction);
router.post('/alertas-stock/resolver', adminController.resolveStockAlertAction);

// #20 Plantillas WhatsApp 1 clic, #23 Notas Mini-CRM de Clientes, #24 Modo Solo Reservas / Mantenimiento
router.post('/plantillas-whatsapp', adminController.manageWhatsappQuickTemplatesAction);
router.post('/clientes/nota', adminController.saveCustomerCrmNoteAction);
router.post('/modo-reservas', adminController.updateStoreAvailabilityModeAction);

// #7 Meta de ventas del día + Asistentes IA de Admin (@google/genai gemini-4-hydrogen)
router.post('/meta-diaria', adminController.updateDailySalesGoalAction);
router.post('/ia/redactar-whatsapp', adminController.draftAdminWhatsappAiApi);
router.post('/ia/resumen-dia', adminController.analyzeDailyOperationsAiApi);

// Estudio de Videos IA para TikTok e Instagram (9:16, <=40s, Voz IA + Texto + Precios + QR/Yape/Binance + Teléfono + Auto Diario)
router.get('/ia/progreso-video', adminController.getAiVideoGenerationProgressApi);
router.post('/ia/crear-video', adminController.createAdminPromoVideoAiApi);
router.post('/ia/ejecutar-video-diario', adminController.runDailyAutoVideoNowApi);
router.post('/ia/decision-video-diario', adminController.handleDailyAutoVideoDecisionApi);
router.post('/ia/reenviar-video', adminController.resendAdminPromoVideoApi);
router.post('/ia/config-correo-video', adminController.saveVideoEmailConfigAction);

// Suite Comercial IA, Bóveda y Control Financiero (Pósters 1080x1350, Respuesta WA 1-Clic, Pronóstico Finde, Calendario Mensual, Pedido Mostrador 10s)
router.post('/ia/crear-poster', adminController.createNeonBentoPosterApi);
router.post('/ia/respuesta-rapida-whatsapp', adminController.quickWhatsappDeliveryAssistantApi);
router.post('/ia/pronostico-fin-de-semana', adminController.getWeekendStockForecastAiApi);
router.get('/api/calendario-vencimientos', adminController.getMonthlyRenewalsCalendarApi);
router.post('/pedido-rapido-mostrador', adminController.executeCounterQuickOrderAction);

// Núcleo Operativo Unificado (Auditoría JSON completa + Guardado Atómico Inmediato)
router.get('/api/nucleo-operativo/auditoria', adminController.getNucleoOperativoAuditApi);
router.post('/api/nucleo-operativo/guardar-ahora', adminController.forceNucleoOperativoSaveNowApi);

module.exports = router;





