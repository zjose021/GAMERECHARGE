/**
 * Controlador de Panel de Administrador Avanzado (/controllers/adminController.js) - FASE 1 + FASE 2
 * - Acceso exclusivo para usuarios con role === 'admin'.
 * - Controles: 🟢 Admin En Línea / 🔴 Fuera de Servicio y Modo Mantenimiento.
 * - Dashboard Financiero: Ingresos Totales (Bs), Costos de Proveedor, Ganancia Neta Limpia y Exportar a Excel / CSV.
 * - Gestor de Pedidos: Búsqueda por Nick, WhatsApp o #GR-XXXX.
 * - Acciones: [Acreditar Saldo/Créditos], [Copiar ID Jugador], [Adjuntar QR], [Enviar QR por WhatsApp],
 *   [Notificar Entrega por WhatsApp], [Aprobar Pago y Generar Código], [Bloquear Cliente].
 * - Filtro Anti-Fraude: Ventas > 1,000 Bs requieren Revisión Manual Obligatoria + Visor de comprobantes con zoom/lupa.
 */

const { readDB, writeDB, updateDB, updateDBImmediate, createBackup } = require('../models/db');
const {
  buildUnifiedCoreAuditPayload,
  auditVaultSlotsAndStatuses,
  buildBoliviaRenewalRadarAlerts,
  pickNextDynamicVideoThemeAndLayout,
  AUTO_SAVE_INTERVAL_MINUTES,
  TARGET_DB_FILENAME,
} = require('../models/coreOrchestrator');
const { calculateVaultIncidentsSummary } = require('../models/invoiceGenerator');
const {
  buildAccountingClosureReport,
  checkDuplicateReceiptReference,
  buildStreamingRenewalRadar,
  buildAdminVisualAnalytics,
  getDefaultWhatsappQuickTemplates,
  buildOrderWaitQueueInfo,
  buildCustomerCrmProfiles,
  normalizeStoreAvailabilitySettings,
  buildPersonalizedRenewalReminder,
  buildDailySalesGoalProgress,
} = require('../models/storeUpgrades');
const {
  draftWhatsappMessageWithAI,
  analyzeDailyOperationsWithAI,
} = require('../models/aiStoreAssist');
const {
  generateStorePromoVideo,
  sendGeneratedVideoToDiscord,
  sendGeneratedVideoByEmail,
  checkAndRunDailyAutoVideo,
  buildDailyVideoPromptState,
  getVideoGenerationProgress,
} = require('../models/aiVideoStudio');
const { verifySavedReceiptFileWithGemini } = require('../models/receiptVerifier');
const {
  formatBs,
  generateGiftCode,
  calculateGamerPoints,
  calculateRechargeStreakPoints,
  REFERRAL_REWARD_REFERRER_GP,
  VIP_GOAL_GP,
  getExpiringOrdersForRenewalReminder,
  buildAdminQuickWhatsappTemplates,
  detectDuplicateReceiptsInOrders,
  buildDailyCashierCloseSummary,
  normalizeCouponCategory,
  COUPON_CATEGORY_LABELS,
} = require('../models/economy');
const {
  DEFAULT_SUBADMIN_PERMISSIONS,
  isSuperAdminUser,
  canAdminPerform,
  createAuditLogEntry,
  calculateCashierShiftAndCommissionSummary,
  createStreamingVaultAccount,
  getAvailableVaultProfiles,
  createManualRenewalEntry,
  enrichManualRenewalItem,
  cancelAndFreeManualRenewalItem,
  reassignManualRenewalItem,
  resolveRenewalCycle,
  parseExpirationDateInput,
  createManualCommissionEntry,
  enrichManualCommissionItem,
  calculateVaultAccountFinancials,
  appendVaultAccountHistoryLog,
  upgradeManualRenewalToAnnual,
  quickExtendManualRenewal,
  formatWeeklyRenewalsPlainText,
  calculateMonthlyFinancialBreakdown,
  calculateVaultGlobalProfitSummary,
  registerQuickWhatsAppVaultSale,
  executeVaultWarrantyReplacement,
  markVaultAccountBannedWarranty,
  replaceBannedVaultCredentialsFromProvider,
  updateSoldVaultSlotPrices,
  updateSoldOrderPrices,
  buildFrequentClientsAgenda,
  upsertFrequentClient,
  buildQuickWhatsappDailyCatalogText,
  syncPublicProductsStockWithVault,
  detectDuplicateVaultAccounts,
  buildResellerCurrentAccountsSummary,
  searchAdminGlobalEverything,
  calculateProviderEuroToBsQuote,
  recordProviderPurchaseBatch,
  bulkUpdateServiceDefaultPrices,
  buildDailyOperationsDiscordSummary,
  CUSTOMER_PAYMENT_METHOD_MAP,
  normalizeCustomerPaymentMethod,
  getSalesStaffRoster,
  addSalesStaffMember,
  removeSalesStaffMember,
  auditAndSyncStreamingVaultPrices,
} = require('../models/operationsHub');
const {
  executeTicketVaultSwap,
  buildVaultAndStockHealthRadar,
} = require('../models/commercialHub');
const {
  generateNeonBentoPromoPoster,
  draftQuickWhatsappReplyWithGemini,
  buildWeekendStockForecast,
  generateWeekendForecastAiAdvice,
  buildMonthlyRenewalsCalendar,
  executeCounterQuickOrder,
} = require('../models/adminAiSuite');
const {
  sendDiscordOrderEmbed,
  sendDiscordProofEmbed,
  sendDiscordChatReferenceProofEmbed,
  sendDiscordExpirationAlertEmbed,
  syncDiscordWebhooksProfileBranding,
  DEFAULT_DISCORD_WEBHOOK_URL,
  DEFAULT_DISCORD_PROOF_WEBHOOK_URL,
  DEFAULT_DISCORD_STOCK_WEBHOOK_URL,
} = require('../models/discord');
const { saveDatabaseToCloud, getCloudPersistenceStatus } = require('../models/cloudPersistence');
const {
  getResellMeBalance,
  getResellMeProducts,
  createResellMeOrder,
  DEFAULT_API_KEY,
  DEFAULT_EURO_RATE_BS,
  DEFAULT_CARD_FEE_EUR,
  WATCHED_NETFLIX_URL,
  WATCHED_NETFLIX_PLAN_ID,
  DEFAULT_FAVORITE_RESELLME_PLAN_KEYS,
  toggleResellMeFavoritePlanKey,
  calculateProviderCardCostBs,
  inspectResellMeExpensivePlans,
  runAiResellMeStockMonitor,
  formatResellMeStockDiscordMessages,
  sendFullResellMeStockToDiscordWebhook,
} = require('../models/resellme');

/**
 * Middleware de protección de ruta Admin (Soporta SuperAdmin y Admin Secundario `subadmin` con permisos)
 */
async function requireAdmin(req, res, next) {
  const wantsJson =
    req.query.raw === '1' ||
    (req.headers.accept && req.headers.accept.includes('application/json'));

  if (!req.session || !req.session.user) {
    if (wantsJson) {
      return res.status(401).json({ ok: false, error: 'Debes iniciar sesión como Administrador.' });
    }
    return res.redirect('/login?error=Debes+iniciar+sesi%C3%B3n+como+Administrador');
  }

  const db = await readDB().catch(() => ({ settings: {}, users: [] }));
  const freshUser =
    (db.users || []).find(
      (u) => u.id === req.session.user.id || u.email === req.session.user.email
    ) || req.session.user;

  const isSuper = isSuperAdminUser(freshUser);
  const isSub =
    freshUser.role === 'subadmin' || (freshUser.role === 'admin' && freshUser.isSubadmin === true);

  if (!isSuper && !isSub) {
    if (wantsJson) {
      return res.status(403).json({ ok: false, error: 'Acceso exclusivo para Administrador.' });
    }
    return res.redirect('/');
  }

  // Idea 24: Si el SuperAdmin activó el Botón de Pánico, bloquear acceso a sub-admins
  if (!isSuper && db.settings && db.settings.subadminsLocked) {
    if (wantsJson) {
      return res.status(403).json({ ok: false, error: 'Acceso de Admins Secundarios pausado temporalmente por Jhoel.' });
    }
    return res.redirect('/?error=Acceso+de+Admins+Secundarios+pausado+por+SuperAdmin');
  }

  const perms = isSuper
    ? {
        isSuperAdmin: true,
        canApproveOrders: true,
        canEditStock: true,
        canViewFinancials: true,
        canEditPrices: true,
        canManageWallets: true,
      }
    : {
        isSuperAdmin: false,
        ...DEFAULT_SUBADMIN_PERMISSIONS,
        ...(freshUser.adminPermissions || {}),
      };

  req.adminAccess = perms;
  res.locals.adminAccess = perms;
  return next();
}

/**
 * Renderiza el Panel de Control Admin (GET /admin)
 */
async function renderDashboard(req, res) {
  try {
    const db = await readDB();

    // Sincronizar sesión del admin
    const adminRecord = db.users.find(
      (u) => u.id === req.session.user.id || u.email === req.session.user.email
    );
    if (adminRecord) {
      req.session.user.credits = Number(adminRecord.credits || 0);
      req.session.user.gamerPoints = Number(adminRecord.gamerPoints || 0);
    }

    const usdRate = Number((db.settings && db.settings.usdExchangeRate) || 12.3);

    // Mapa de costo de proveedor por paquete para órdenes históricas
    const pkgCostLookup = new Map();
    for (const p of db.products || []) {
      for (const pk of p.packages || []) {
        if (pk.providerCostBs) {
          pkgCostLookup.set(`${p.slug}:${pk.id}`, Number(pk.providerCostBs));
          pkgCostLookup.set(`${p.slug}:${pk.name}`, Number(pk.providerCostBs));
        }
      }
    }

    const resolveOrderCostBs = (o) => {
      if (o.providerCostBs && Number(o.providerCostBs) > 0) return Number(o.providerCostBs);
      const fromPkg =
        pkgCostLookup.get(`${o.gameSlug}:${o.packageId}`) ||
        pkgCostLookup.get(`${o.gameSlug}:${o.packageName}`);
      if (fromPkg) return fromPkg;
      return Number((Number(o.amountBs || 0) * 0.80).toFixed(2));
    };

    const calcPeriodSummary = (list) => {
      const revenueBs = list.reduce((acc, o) => acc + Number(o.amountBs || 0), 0);
      const costBs = list.reduce((acc, o) => acc + resolveOrderCostBs(o), 0);
      const profitBs = revenueBs - costBs;
      const marginPct = revenueBs > 0 ? Number(((profitBs / revenueBs) * 100).toFixed(1)) : 0;
      return {
        ordersCount: list.length,
        revenueBs: Number(revenueBs.toFixed(2)),
        revenueUsd: Number((revenueBs / usdRate).toFixed(2)),
        costBs: Number(costBs.toFixed(2)),
        costUsd: Number((costBs / usdRate).toFixed(2)),
        profitBs: Number(profitBs.toFixed(2)),
        profitUsd: Number((profitBs / usdRate).toFixed(2)),
        marginPct,
      };
    };

    // Calcular métricas financieras reales desde database.json (Hoy, 7 Días, 30 Días, Total)
    const deliveredOrders = db.orders.filter((o) => o.status === 'entregado' && !o.isTestNotification);
    const nowMs = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayMs = startOfToday.getTime();
    const sevenDaysAgoMs = nowMs - 7 * 24 * 60 * 60 * 1000;
    const thirtyDaysAgoMs = nowMs - 30 * 24 * 60 * 60 * 1000;

    const getOrderTimestamp = (o) => {
      const ts = new Date(o.deliveredAt || o.createdAt || Date.now()).getTime();
      return Number.isFinite(ts) ? ts : nowMs;
    };

    const todayOrders = deliveredOrders.filter((o) => getOrderTimestamp(o) >= todayMs);
    const weekOrders = deliveredOrders.filter((o) => getOrderTimestamp(o) >= sevenDaysAgoMs);
    const monthOrders = deliveredOrders.filter((o) => getOrderTimestamp(o) >= thirtyDaysAgoMs);

    const allTimeSummary = calcPeriodSummary(deliveredOrders);
    const financialPeriods = {
      today: calcPeriodSummary(todayOrders),
      week: calcPeriodSummary(weekOrders),
      month: calcPeriodSummary(monthOrders),
      allTime: allTimeSummary,
      usdRate,
    };

    const totalRevenueBs = allTimeSummary.revenueBs;
    const totalProviderCostBs = allTimeSummary.costBs;
    const netProfitBs = allTimeSummary.profitBs;

    // BLOQUE D (#3): Detector automático de comprobantes duplicados (Hash SHA-256 de imagen o N° de Referencia)
    const duplicateAlertsByCode = detectDuplicateReceiptsInOrders(db.orders || []);
    const duplicateCount = Object.values(duplicateAlertsByCode).filter((a) => a && a.isDuplicate).length;

    // BLOQUE D (#4): Cierre de Caja Diario en 1 Clic para el WhatsApp personal de Jhoel
    const dailyCashierClose = buildDailyCashierCloseSummary(
      financialPeriods,
      usdRate,
      (db.settings && db.settings.whatsappNumber) || '59174652185',
      (db.settings && db.settings.cashierName) || 'Jhoel'
    );

    // BLOQUE C (#4): Lista de cuentas entregadas con recordatorio de vencimiento / renovación por WhatsApp
    const expiringRenewalReminders = getExpiringOrdersForRenewalReminder(db.orders || [], nowMs);

    // Filtro de búsqueda por Nick, WhatsApp, #GR-XXXX o Correo/Perfil entregado
    const searchQuery = req.query.q ? String(req.query.q).trim().toLowerCase() : '';
    const rawFilteredOrders = searchQuery
      ? db.orders.filter((o) => {
          const code = String(o.code || '').toLowerCase();
          const nick = String(o.userNick || '').toLowerCase();
          const email = String(o.userEmail || '').toLowerCase();
          const wa = String(o.whatsapp || '').toLowerCase();
          const pid = String(o.playerId || '').toLowerCase();
          const creds = String(o.deliveredCredentials || '').toLowerCase();
          const ref = String(o.receiptReference || '').toLowerCase();
          return (
            code.includes(searchQuery) ||
            nick.includes(searchQuery) ||
            email.includes(searchQuery) ||
            wa.includes(searchQuery) ||
            pid.includes(searchQuery) ||
            creds.includes(searchQuery) ||
            ref.includes(searchQuery)
          );
        })
      : db.orders;

    // Enriquecer cada orden con plantillas rápidas de 1 clic (Bloque D #2) y alerta de duplicado (Bloque D #3)
    const filteredOrders = rawFilteredOrders.map((o) => ({
      ...o,
      quickWaTemplates: buildAdminQuickWhatsappTemplates(o),
      duplicateAlert: duplicateAlertsByCode[o.code] || { isDuplicate: false, matchedCodes: [], reason: '' },
    }));

    // Filtro Anti-Fraude: Ventas > 1,000 Bs
    const highValueOrders = db.orders.filter(
      (o) => (Number(o.amountBs || 0) > 1000 || o.fraudReview) && o.status !== 'entregado'
    );

    // Idea 10: Top Ventas de la Semana en Bolivia (Cálculo Real basado en órdenes en db.orders)
    const salesCountBySlug = new Map();
    const salesRevenueBySlug = new Map();

    for (const o of deliveredOrders) {
      const ts = getOrderTimestamp(o);
      if (ts >= sevenDaysAgoMs || deliveredOrders.length <= 15) {
        const slug = o.gameSlug;
        if (slug && slug !== 'creditos' && slug !== 'membresia-vip') {
          salesCountBySlug.set(slug, (salesCountBySlug.get(slug) || 0) + 1);
          salesRevenueBySlug.set(slug, (salesRevenueBySlug.get(slug) || 0) + Number(o.amountBs || 0));
        }
      }
    }

    const topWeeklySellers = Array.from(salesCountBySlug.entries())
      .map(([slug, count]) => {
        const p = (db.products || []).find((prod) => prod.slug === slug);
        return {
          slug,
          name: p ? p.name : slug,
          category: p ? p.category : 'General',
          count,
          totalBs: Number((salesRevenueBySlug.get(slug) || 0).toFixed(2)),
          image: p ? p.image : null,
        };
      })
      .sort((a, b) => b.count - a.count || b.totalBs - a.totalBs);

    // Idea 6: Alertas de Vencimiento Automáticas para Clientes de Streaming y Software
    const expiringSubscriptions = [];
    const host = req.headers && req.headers.host ? req.headers.host : 'gamerecharges.bo';
    for (const o of deliveredOrders) {
      const prod = (db.products || []).find((p) => p.slug === o.gameSlug);
      const isStreamingOrSoftware =
        (prod && (prod.section === 'streaming' || prod.section === 'software')) ||
        (o.gameSlug && (
          o.gameSlug.includes('netflix') ||
          o.gameSlug.includes('disney') ||
          o.gameSlug.includes('spotify') ||
          o.gameSlug.includes('crunchyroll') ||
          o.gameSlug.includes('max') ||
          o.gameSlug.includes('magis') ||
          o.gameSlug.includes('flujo') ||
          o.gameSlug.includes('prime') ||
          o.gameSlug.includes('autodesk') ||
          o.gameSlug.includes('s10') ||
          o.gameSlug.includes('office') ||
          o.gameSlug.includes('canva') ||
          o.gameSlug.includes('capcut') ||
          o.gameSlug.includes('eset') ||
          o.gameSlug.includes('win')
        ));

      if (isStreamingOrSoftware) {
        const pkgName = String(o.packageName || '').toLowerCase();
        let durationDays = 30; // default mensual
        if (pkgName.includes('6 meses') || pkgName.includes('6m') || pkgName.includes('180 d')) {
          durationDays = 180;
        } else if (pkgName.includes('1 año') || pkgName.includes('anual') || pkgName.includes('12 meses') || pkgName.includes('365 d')) {
          durationDays = 365;
        } else if (pkgName.includes('permanente') || pkgName.includes('vitalicia')) {
          durationDays = 9999;
        }

        if (durationDays < 9999) {
          const orderDateMs = getOrderTimestamp(o);
          const expiresAtMs = orderDateMs + durationDays * 24 * 60 * 60 * 1000;
          const daysLeft = Math.ceil((expiresAtMs - nowMs) / (24 * 60 * 60 * 1000));
          const expiresAtDisplay = new Date(expiresAtMs).toLocaleDateString('es-BO', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
          });

          const renewWaText = `¡Hola ${o.userNick || 'Cliente'}! Te recordamos desde GAMERECHARGES que tu suscripción de ${o.gameName} (${o.packageName}) vence el ${expiresAtDisplay} (${daysLeft > 0 ? `le quedan ${daysLeft} días` : 'ya venció'}). Para renovar tu cuenta sin corte de servicio y mantener tus datos, puedes realizar el pago QR aquí: https://${host}/juego/${o.gameSlug}. ¡Gracias por preferirnos!`;

          expiringSubscriptions.push({
            orderCode: o.code,
            userNick: o.userNick || 'Cliente',
            userEmail: o.userEmail,
            whatsapp: o.whatsapp || '59174652185',
            gameName: o.gameName,
            gameSlug: o.gameSlug,
            packageName: o.packageName,
            deliveredAt: o.deliveredAt || o.createdAt,
            expiresAtDisplay,
            daysLeft,
            durationDays,
            isUrgent: daysLeft <= 5 && daysLeft >= 0,
            isExpired: daysLeft < 0,
            whatsappRenewalUrl: `https://wa.me/${String(o.whatsapp || '59174652185').replace(/\D/g, '')}?text=${encodeURIComponent(renewWaText)}`,
          });
        }
      }
    }
    expiringSubscriptions.sort((a, b) => a.daysLeft - b.daysLeft);

    // Consulta al Proveedor #1: ResellMe (resellme.xyz) con caché en RAM para que /admin cargue al instante (~15ms)
    if (!global.__RESELLME_CACHE__) {
      global.__RESELLME_CACHE__ = {
        updatedAt: 0,
        fetching: false,
        data: {
          connected: false,
          balanceEur: 0,
          email: 'zjosejhoel@gmail.com',
          currency: 'EUR',
          tier: { percent: 0, sales_this_month: 0, next_tier_at: 100, next_tier_percent: 12 },
          tiers: [],
          productsCount: 0,
          products: [],
          error: null,
        },
      };
    }

    const rmCache = global.__RESELLME_CACHE__;
    const forceResellmeRefresh = req.query && req.query.refreshResellme === '1';
    const isStale = nowMs - rmCache.updatedAt > 3 * 60 * 1000;

    const refreshResellmeCache = async () => {
      if (rmCache.fetching) return;
      rmCache.fetching = true;
      try {
        const apiKey = (db.settings && db.settings.resellmeApiKey) || DEFAULT_API_KEY;
        const [balResult, prodResult] = await Promise.all([
          getResellMeBalance(apiKey),
          getResellMeProducts(apiKey),
        ]);
        if (balResult && balResult.connected) {
          rmCache.data = {
            connected: true,
            balanceEur: balResult.balanceEur || 0,
            email: balResult.email || 'zjosejhoel@gmail.com',
            currency: balResult.currency || 'EUR',
            tier: balResult.tier || {},
            tiers: balResult.tiers || [],
            productsCount: prodResult && prodResult.products ? prodResult.products.length : 0,
            products: prodResult && prodResult.products ? prodResult.products : [],
            error: null,
          };
          rmCache.updatedAt = Date.now();
        } else {
          rmCache.data.error = (balResult && balResult.error) || 'No se pudo conectar con ResellMe';
        }
      } catch (e) {
        rmCache.data.error = e.message;
      } finally {
        rmCache.fetching = false;
      }
    };

    if (forceResellmeRefresh) {
      await refreshResellmeCache();
    } else if (isStale) {
      refreshResellmeCache().catch(() => {});
    }

    const resellmeData = rmCache.data;

    // BLOQUE B (Ideas 22, 23, 30): Resumen de Turno por Cajero y Comisión por Pedido Despachado
    const commissionPerOrderBs = Number(
      (db.settings && db.settings.subadminCommissionPerOrderBs) || 2.0
    );
    const shiftAndCommissionSummary = calculateCashierShiftAndCommissionSummary(
      db.orders || [],
      commissionPerOrderBs,
      nowMs
    );

    // BLOQUE D (Ideas 46, 47): Bóveda de Cuentas Madre Streaming y Perfiles Libres para 1 clic
    const streamingVault = Array.isArray(db.streamingVault) ? db.streamingVault : [];
    const availableVaultProfiles = getAvailableVaultProfiles(streamingVault);

    // BLOQUE F: Gestor Manual de Vencimientos (Ventas por WhatsApp / Externas) + Alerta 4 días antes al Webhook
    const rawManualRenewals = Array.isArray(db.manualRenewals) ? db.manualRenewals : [];
    const manualRenewals = rawManualRenewals
      .map((item) => enrichManualRenewalItem(item, nowMs))
      .sort((a, b) => {
        if (a.isFreeForOtherUser !== b.isFreeForOtherUser) {
          return a.isFreeForOtherUser ? 1 : -1;
        }
        return a.daysLeft - b.daysLeft;
      });

    // Disparar en segundo plano el aviso automático al Webhook de Pedidos 4 días antes del vencimiento
    const dueForAutoAlert = manualRenewals.filter((r) => r.shouldSendAutoDiscordAlert);
    if (dueForAutoAlert.length > 0) {
      Promise.resolve().then(async () => {
        for (const item of dueForAutoAlert) {
          const sent = await sendDiscordExpirationAlertEmbed(item, db.settings);
          if (sent) {
            await updateDB((data) => {
              const target = (data.manualRenewals || []).find((m) => m.id === item.id);
              if (target) {
                target.lastDiscordAlertExpiry = target.expiresAt;
                target.lastDiscordAlertSentAt = new Date().toISOString();
              }
              return data;
            });
          }
        }
      }).catch((err) => console.error('[AUTO DISCORD EXPIRATION ALERT ERROR]:', err));
    }

    // Comisiones manuales adeudadas a Cajeros o Revendedores (de WhatsApp no registrados o de la web)
    const rawManualCommissions = Array.isArray(db.manualCommissions) ? db.manualCommissions : [];
    const manualCommissions = rawManualCommissions
      .map((item) => enrichManualCommissionItem(item))
      .sort((a, b) => {
        if (a.isPaid !== b.isPaid) return a.isPaid ? 1 : -1;
        return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
      });

    // #1 Agenda de Clientes Frecuentes de WhatsApp (Autocompletar)
    const frequentClientsAgenda = buildFrequentClientsAgenda(db);

    // #4 Copiador de "Catálogo Rápido del Día" para WhatsApp (Netflix 144 Bs 1 Perfil Anual y Spotify 50 Bs Mensual)
    const quickDailyCatalog = buildQuickWhatsappDailyCatalogText(
      db.products || [],
      streamingVault,
      db.settings || {}
    );

    // Monitor Automático con IA de Stock y Costos con Tarjeta en ResellMe (1 € = 13.6 Bs + 0.99 € comisión tarjeta)
    const euroRateBs = Number((db.settings && db.settings.euroExchangeRateBs) || DEFAULT_EURO_RATE_BS);
    const cardFeeEur =
      db.settings && db.settings.providerCardFeeEur !== undefined
        ? Number(db.settings.providerCardFeeEur)
        : DEFAULT_CARD_FEE_EUR;

    if (!global.__RESELLME_AI_MONITOR__) {
      global.__RESELLME_AI_MONITOR__ = {
        updatedAt: 0,
        fetching: false,
        result: null,
      };
    }
    const aiMonCache = global.__RESELLME_AI_MONITOR__;
    const aiMonStale = nowMs - aiMonCache.updatedAt > 3 * 60 * 1000;
    if (forceResellmeRefresh || (!aiMonCache.result && !aiMonCache.fetching) || aiMonStale) {
      const apiKey = (db.settings && db.settings.resellmeApiKey) || DEFAULT_API_KEY;
      if (forceResellmeRefresh) {
        aiMonCache.fetching = true;
        try {
          aiMonCache.result = await runAiResellMeStockMonitor(apiKey, db.settings || {});
          aiMonCache.updatedAt = Date.now();
        } catch (err) {
          // ignore
        } finally {
          aiMonCache.fetching = false;
        }
      } else if (!aiMonCache.fetching) {
        aiMonCache.fetching = true;
        runAiResellMeStockMonitor(apiKey, db.settings || {})
          .then((resMon) => {
            aiMonCache.result = resMon;
            aiMonCache.updatedAt = Date.now();
          })
          .catch(() => {})
          .finally(() => {
            aiMonCache.fetching = false;
          });
      }
    }

    const favoritePlanKeys = Array.isArray(db.settings && db.settings.favoriteResellmePlanKeys)
      ? db.settings.favoriteResellmePlanKeys
      : DEFAULT_FAVORITE_RESELLME_PLAN_KEYS;

    const inspectedExpensive = inspectResellMeExpensivePlans(resellmeData.products || [], {
      euroRateBs,
      cardFeeEur,
      favoritePlanKeys,
    });
    const baseMonitor = aiMonCache.result || {
      ok: Boolean(resellmeData.connected),
      checkedAt: new Date().toISOString(),
      catalogUrl: 'https://resellme.xyz/products',
      watchedUrl: WATCHED_NETFLIX_URL,
      watchedPlanId: WATCHED_NETFLIX_PLAN_ID,
      euroRateBs,
      cardFeeEur,
      watchedNetflixPlan: inspectedExpensive.watchedNetflixPlan,
      allPlans: inspectedExpensive.allPlans,
      expensivePlans: inspectedExpensive.expensivePlans,
      favoritePlans: inspectedExpensive.favoritePlans,
      favoriteAlerts: inspectedExpensive.favoriteAlerts,
      favoritePlanKeys,
      totalProductsCount: inspectedExpensive.totalProductsCount,
      totalPlansCount: inspectedExpensive.totalPlansCount,
      inStockCount: inspectedExpensive.inStockPlansCount,
      inStockPlansCount: inspectedExpensive.inStockPlansCount,
      outOfStockPlansCount: inspectedExpensive.outOfStockPlansCount,
      totalUnitsInStock: inspectedExpensive.totalUnitsInStock,
      aiSummary: inspectedExpensive.watchedNetflixPlan
        ? `📦 Revisados los ${inspectedExpensive.totalProductsCount} productos (${inspectedExpensive.totalPlansCount} planes) de https://resellme.xyz/products: hay ${inspectedExpensive.inStockPlansCount} planes con stock activo (${inspectedExpensive.totalUnitsInStock} cuentas disponibles) y ${inspectedExpensive.outOfStockPlansCount} agotados. En Netflix 4K Private Slot (${inspectedExpensive.watchedNetflixPlan.baseEur.toFixed(2)}€ + ${cardFeeEur.toFixed(2)}€ tarjeta = ${inspectedExpensive.watchedNetflixPlan.totalCostBs.toFixed(2)} Bs) quedan ${inspectedExpensive.watchedNetflixPlan.stock} unidades para vender a 144 Bs anual (+${inspectedExpensive.watchedNetflixPlan.estimatedProfitBs.toFixed(2)} Bs).`
        : 'Haz clic en "Revisar Todo el Catálogo con IA" para consultar en vivo https://resellme.xyz/products.',
    };
    const favSetForSync = new Set(favoritePlanKeys.map((k) => String(k || '').trim()));
    const syncedAllPlans = (
      Array.isArray(baseMonitor.allPlans) && baseMonitor.allPlans.length > 0
        ? baseMonitor.allPlans
        : inspectedExpensive.allPlans
    ).map((p) => ({
      ...p,
      isFavorite: Boolean(
        favSetForSync.has(p.planKey) ||
          (p.variantId && favSetForSync.has(String(p.variantId))) ||
          p.isWatchedNetflix
      ),
    }));
    const resellmeMonitor = {
      ...baseMonitor,
      allPlans: syncedAllPlans,
      favoritePlans: syncedAllPlans.filter((p) => p.isFavorite),
      favoritePlanKeys,
      expensivePlans:
        Array.isArray(baseMonitor.expensivePlans) && baseMonitor.expensivePlans.length > 0
          ? baseMonitor.expensivePlans
          : inspectedExpensive.expensivePlans,
      totalProductsCount: baseMonitor.totalProductsCount || inspectedExpensive.totalProductsCount,
      totalPlansCount: baseMonitor.totalPlansCount || inspectedExpensive.totalPlansCount,
      inStockPlansCount:
        baseMonitor.inStockPlansCount !== undefined
          ? baseMonitor.inStockPlansCount
          : inspectedExpensive.inStockPlansCount,
      outOfStockPlansCount:
        baseMonitor.outOfStockPlansCount !== undefined
          ? baseMonitor.outOfStockPlansCount
          : inspectedExpensive.outOfStockPlansCount,
      totalUnitsInStock:
        baseMonitor.totalUnitsInStock !== undefined
          ? baseMonitor.totalUnitsInStock
          : inspectedExpensive.totalUnitsInStock,
    };

    const syncedProducts = syncPublicProductsStockWithVault(db.products || [], streamingVault);
    const vaultProfitSummary = calculateVaultGlobalProfitSummary(streamingVault, db.manualCommissions || []);
    const netProfitAfterResellerCommissionsBs = Number(
      (netProfitBs - vaultProfitSummary.totalResellerCommissionsBs).toFixed(2)
    );
    const vaultIncidents = Array.isArray(db.vaultIncidents) ? db.vaultIncidents : [];
    const vaultIncidentsSummary = calculateVaultIncidentsSummary(
      vaultIncidents,
      netProfitAfterResellerCommissionsBs,
      usdRate
    );
    const expiringSoonRenewals = manualRenewals.filter(
      (r) => r.status !== 'libre' && typeof r.daysLeft === 'number' && r.daysLeft <= 3
    );
    const aiInvoices = Array.isArray(db.invoices) ? db.invoices.slice(0, 25) : [];
    const weeklyRenewalsReport = formatWeeklyRenewalsPlainText(rawManualRenewals, nowMs);
    const monthlyFinancialBreakdown = calculateMonthlyFinancialBreakdown(
      db.orders || [],
      streamingVault,
      rawManualRenewals,
      db.manualCommissions || [],
      db.products || [],
      nowMs
    );

    // #32: Detector de cuentas duplicadas en Bóveda
    const duplicateVaultReport = detectDuplicateVaultAccounts(streamingVault);

    // #29: Cuenta corriente por Revendedor (Historial de Kennet y otros)
    const resellerCurrentAccounts = buildResellerCurrentAccountsSummary(
      db.manualCommissions || [],
      rawManualRenewals,
      streamingVault
    );

    // #38: Calculadora rápida Euro / Dólar / Bolivianos (+0.99€ comisión tarjeta × 13.6 Bs/€)
    const providerEuroQuoteDefault = calculateProviderEuroToBsQuote({
      baseEur: 4,
      cardFeeEur,
      euroRateBs,
      usdRateBs: usdRate,
      profilesCount: 5,
      salePricePerProfileBs: 144,
    });

    // #39: Historial de lotes comprados a ResellMe
    const providerPurchaseBatches = Array.isArray(db.providerPurchaseBatches)
      ? db.providerPurchaseBatches
      : [];

    // #42: Precios base por servicio para nuevas ventas
    const serviceDefaultPrices = (db.settings && db.settings.serviceDefaultPrices) || {
      netflixAnnual1PBs: 144,
      netflixAnnual5PBs: 600,
      netflixMonthly1PBs: 35,
      spotifyMonthlyBs: 50,
      youtubeAnnualBs: 150,
      disneyMonthlyBs: 45,
    };

    // Vista previa del resumen diario automático para Discord
    const dailySummaryPreview = buildDailyOperationsDiscordSummary(db, nowMs);

    // Plantilla de personal y revendedores para "¿Quién vendió este producto?"
    const salesStaffRoster = getSalesStaffRoster(db);

    // Bot Auditor Automático de Precios de Venta y Costo de la Bóveda
    const vaultBotPriceAudit = auditAndSyncStreamingVaultPrices(
      streamingVault,
      db.settings || {},
      resellmeMonitor
    );

    // 3.1 Radar de Renovaciones de Streaming (próximos 3-7 días con botón de WhatsApp listo)
    const streamingRenewalRadar = buildStreamingRenewalRadar(db, { nowMs, daysThreshold: 7 });

    // 3.2 Gráficas Visuales de Ventas, Rentabilidad por Categoría y Horas Pico
    const visualAnalytics = buildAdminVisualAnalytics(db, { nowDate: new Date(nowMs) });

    // 2.2 Centro de Tickets de Garantía y Soporte reportados en 1 clic por clientes
    const warrantyTickets = Array.isArray(db.warrantyTickets) ? db.warrantyTickets : [];
    const openWarrantyTicketsCount = warrantyTickets.filter((t) => t && t.status !== 'resuelto').length;

    // #20 Plantillas WhatsApp editables (1 clic), #21 Cola prioritaria (>5 min), #23 Mini-CRM, #24 Modo Reservas/Mantenimiento
    const whatsappQuickTemplates =
      db.settings && Array.isArray(db.settings.whatsappQuickTemplates) && db.settings.whatsappQuickTemplates.length > 0
        ? db.settings.whatsappQuickTemplates
        : getDefaultWhatsappQuickTemplates();
    const orderWaitQueue = buildOrderWaitQueueInfo(db.orders || [], nowMs, 5);
    const customerCrmProfiles = buildCustomerCrmProfiles(db);
    const storeAvailability = normalizeStoreAvailabilitySettings(db.settings);

    const vaultStockHealthRadar = buildVaultAndStockHealthRadar(
      { ...db, products: syncedProducts },
      nowMs
    );

    return res.render('admin/dashboard', {
      title: 'Panel de Control Admin · GAMERECHARGES',
      user: req.session.user,
      adminAccess: req.adminAccess || {
        isSuperAdmin: true,
        canApproveOrders: true,
        canEditStock: true,
        canViewFinancials: true,
        canEditPrices: true,
        canManageWallets: true,
      },
      settings: db.settings,
      storeAvailability,
      whatsappQuickTemplates,
      orderWaitQueue,
      customerCrmProfiles,
      dailySalesGoal: buildDailySalesGoalProgress(db.orders || [], db.settings || {}),
      buildPersonalizedRenewalReminder,
      couponCategoryLabels: COUPON_CATEGORY_LABELS,
      financialPeriods,
      monthlyFinancialBreakdown,
      dailyCashierClose,
      duplicateAlertsByCode,
      duplicateCount,
      expiringRenewalReminders,
      streamingRenewalRadar,
      visualAnalytics,
      warrantyTickets,
      openWarrantyTicketsCount,
      manualRenewals,
      weeklyRenewalsReport,
      manualCommissions,
      frequentClientsAgenda,
      quickDailyCatalog,
      resellmeMonitor,
      cloudPersistenceStatus: getCloudPersistenceStatus(),
      shiftAndCommissionSummary,
      streamingVault,
      availableVaultProfiles,
      vaultStockHealthRadar,
      vaultProfitSummary,
      vaultIncidents,
      vaultIncidentsSummary,
      expiringSoonRenewals,
      aiInvoices,
      aiVideos: Array.isArray(db.aiVideos) ? db.aiVideos.slice(0, 15) : [],
      dailyVideoPromptState: buildDailyVideoPromptState(db),
      coreAuditSummary: (() => {
        const vaultSlotAudit = auditVaultSlotsAndStatuses(db.streamingVault || []);
        const boliviaRadarAlerts = buildBoliviaRenewalRadarAlerts(db, new Date());
        const nextDynamicVideoDesign = pickNextDynamicVideoThemeAndLayout(
          db.settings && db.settings.lastVideoTheme,
          db.settings && db.settings.lastVideoLayout
        );
        return {
          autoSaveMinutes: AUTO_SAVE_INTERVAL_MINUTES,
          targetDbFilename: TARGET_DB_FILENAME,
          vaultTotalAccounts: vaultSlotAudit.totalAccounts,
          vaultFullAccounts: vaultSlotAudit.fullAccounts,
          vaultFreeSlots: vaultSlotAudit.totalFreeSlots,
          radarExpired: boliviaRadarAlerts.filter((a) => a.estado_alerta === 'VENCIDO').length,
          radarToday: boliviaRadarAlerts.filter((a) => a.estado_alerta === 'VENCE_HOY').length,
          radarUrgent: boliviaRadarAlerts.filter((a) => a.estado_alerta === 'POR_VENCER_URGENTE').length,
          radarActive: boliviaRadarAlerts.filter((a) => a.estado_alerta === 'ACTIVO').length,
          lastVideoTheme: (db.settings && db.settings.lastVideoTheme) || 'CYAN_CYBER',
          lastVideoLayout: (db.settings && db.settings.lastVideoLayout) || 'BENTO_CLASICO_VERTICAL',
          nextDynamicVideoDesign,
        };
      })(),
      calculateVaultAccountFinancials,
      duplicateVaultReport,
      resellerCurrentAccounts,
      providerEuroQuoteDefault,
      providerPurchaseBatches,
      serviceDefaultPrices,
      dailySummaryPreview,
      salesStaffRoster,
      vaultBotPriceAudit,
      customerPaymentMethodMap: CUSTOMER_PAYMENT_METHOD_MAP,
      adminAuditLogs: (db.adminAuditLogs || []).slice(0, 40),
      customerQuestions: db.customerQuestions || [],
      topWeeklySellers,
      expiringSubscriptions,
      resellmeData,
      metrics: {
        totalRevenueBs,
        totalProviderCostBs,
        netProfitBs,
        totalResellerCommissionsBs: vaultProfitSummary.totalResellerCommissionsBs,
        netProfitAfterResellerCommissionsBs,
        totalIncidentLossBs: vaultIncidentsSummary.totalLossBs,
        netProfitAfterIncidentsBs: vaultIncidentsSummary.netProfitAfterIncidentsBs,
        totalOrders: db.orders.length,
        pendingOrders: db.orders.filter((o) => o.status !== 'entregado').length,
        totalUsers: db.users.length,
        highValueCount: highValueOrders.length,
        duplicateCount,
        usdRate,
      },
      searchQuery: req.query.q || '',
      adminNotice: req.query.notice || null,
      adminError: req.query.error || null,
      products: syncedProducts,
      orders: filteredOrders,
      users: db.users,
      giftCodes: db.giftCodes,
      coupons: db.coupons || [],
      chatReferences: db.chatReferences || [],
      quoteAppointments: db.quoteAppointments || [],
      feedback: db.feedback,
      news: db.news,
      aiPosters: (db.aiPosters || []).slice(0, 12),
      weekendStockForecast: buildWeekendStockForecast({
        orders: db.orders || [],
        manualRenewals: db.manualRenewals || [],
        streamingVault: db.streamingVault || [],
        products: syncedProducts,
        nowDate: new Date(),
      }),
      monthlyRenewalsCalendar: buildMonthlyRenewalsCalendar({
        manualRenewals: db.manualRenewals || [],
        streamingVault: db.streamingVault || [],
        year: req.query.calYear ? Number(req.query.calYear) : null,
        month: req.query.calMonth ? Number(req.query.calMonth) : null,
        nowDate: new Date(),
        settings: db.settings || {},
      }),
      formatBs,
      VIP_GOAL_GP,
    });
  } catch (error) {
    console.error('[ADMIN renderDashboard ERROR]:', error);
    return res.redirect('/');
  }
}

/**
 * Exporta el Cierre de Caja y Contabilidad a Excel / CSV (GET /admin/export-csv?period=hoy|mes|todo)
 */
async function exportFinancialCsv(req, res) {
  try {
    const db = await readDB();
    const rawPeriod = req.query && req.query.period ? String(req.query.period).trim().toLowerCase() : 'todo';
    const report = buildAccountingClosureReport(db, { period: rawPeriod });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${report.filename}"`
    );
    return res.status(200).send(report.csvContent);
  } catch (error) {
    console.error('[ADMIN exportFinancialCsv ERROR]:', error);
    return res.redirect('/admin?error=Error+al+exportar+CSV');
  }
}

/**
 * Conmuta el estado del Admin: 🟢 Admin En Línea / 🔴 Fuera de Servicio (POST /admin/toggle-status)
 */
async function toggleAdminStatus(req, res) {
  try {
    let nextState = false;
    await updateDB((data) => {
      if (!data.settings) data.settings = {};
      data.settings.adminOnline = !data.settings.adminOnline;
      nextState = Boolean(data.settings.adminOnline);
      data.settings.storeShiftStatus = nextState ? 'open' : 'closed';
      return data;
    });
    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        nextState
          ? '🟢 Caja activada En Línea'
          : '🌙 Caja puesta en Modo Descanso / Fuera de Servicio'
      )}`
    );
  } catch (error) {
    console.error('[ADMIN toggleAdminStatus ERROR]:', error);
    return res.redirect('/admin');
  }
}

/**
 * Conmuta el Modo Mantenimiento Global (POST /admin/toggle-maintenance)
 */
async function toggleMaintenance(req, res) {
  try {
    await updateDB((data) => {
      data.settings.maintenanceMode = !data.settings.maintenanceMode;
      return data;
    });
    return res.redirect('/admin?notice=Modo+Mantenimiento+actualizado');
  } catch (error) {
    console.error('[ADMIN toggleMaintenance ERROR]:', error);
    return res.redirect('/admin');
  }
}

/**
 * Conmuta el estado de servidor de un juego (🟢 Operativo / 🟡 Mantenimiento) (POST /admin/toggle-game-status)
 */
async function toggleGameStatus(req, res) {
  try {
    const slug = req.body && req.body.slug ? String(req.body.slug) : '';
    if (!slug) {
      return res.redirect('/admin');
    }
    await updateDB((data) => {
      const game = data.products.find((p) => p.slug === slug);
      if (game) {
        game.status = game.status === 'operativo' ? 'mantenimiento' : 'operativo';
      }
      return data;
    });
    return res.redirect('/admin?notice=Estado+de+servidor+actualizado');
  } catch (error) {
    console.error('[ADMIN toggleGameStatus ERROR]:', error);
    return res.redirect('/admin');
  }
}

/**
 * Conmuta o configura el Evento Doble GP / Happy Hour (POST /admin/toggle-double-gp)
 */
async function toggleDoubleGpEvent(req, res) {
  try {
    const action = req.body && req.body.action === 'stop' ? 'stop' : 'start';
    const durationMinutes = Math.max(5, Number(req.body && req.body.durationMinutes ? req.body.durationMinutes : 60));
    const label = String(req.body && req.body.label ? req.body.label : 'Evento Happy Hour 2x GP').trim();

    await updateDB((data) => {
      if (!data.settings) data.settings = {};
      if (action === 'stop') {
        data.settings.doubleGpEvent = {
          active: false,
          expiresAt: null,
          durationMinutes,
          startedAt: null,
          label,
        };
      } else {
        const now = Date.now();
        const expiresAt = new Date(now + durationMinutes * 60 * 1000).toISOString();
        data.settings.doubleGpEvent = {
          active: true,
          expiresAt,
          durationMinutes,
          startedAt: new Date(now).toISOString(),
          label,
        };
      }
      return data;
    });

    const msg = action === 'stop'
      ? 'Evento Doble GP desactivado.'
      : `¡Evento Doble GP activado por ${durationMinutes} minutos! Todas las compras recibirán x2 GamerPoints.`;

    return res.redirect(`/admin?notice=${encodeURIComponent(msg)}#evento-doble-gp`);
  } catch (error) {
    console.error('[ADMIN toggleDoubleGpEvent ERROR]:', error);
    return res.redirect('/admin?error=Error+al+modificar+evento+Doble+GP');
  }
}

/**
 * Acción [Aprobar Pago y Generar Código] / [Aprobar Entrega] (POST /admin/aprobar-pedido)
 * - Si es Modalidad B (gift): genera código único de 8 letras (Ej: GMRXFTPL), lo registra en giftCodes y acredita GP al comprador.
 * - Si es Modalidad A (account): marca el pedido como Entregado 🟢 y acredita GP al comprador (si no fueron acreditados antes).
 */
async function approveOrder(req, res) {
  try {
    const orderId = req.body && req.body.orderId ? String(req.body.orderId).trim() : '';
    if (!orderId) {
      return res.redirect('/admin');
    }

    const rawDeliveredCredentials =
      req.body && req.body.deliveredCredentials ? String(req.body.deliveredCredentials).trim() : '';
    const rawDeliveryProofImage =
      req.body && req.body.deliveryProofImage ? String(req.body.deliveryProofImage).trim() : '';
    const rawAdminDispatchNote =
      req.body && req.body.adminDispatchNote ? String(req.body.adminDispatchNote).trim() : '';

    let approvedOrder = null;
    let generatedCode = null;

    await updateDB((data) => {
      if (data.settings) {
        data.settings.lastAdminSeenAt = new Date().toISOString();
      }
      const order = data.orders.find((o) => o.id === orderId || o.code === orderId);
      if (!order) return data;

      const prod = (data.products || []).find((p) => p.slug === order.gameSlug);
      const isGameRecharge =
        (prod && (prod.section === 'games' || prod.section === 'account_recharge')) ||
        order.modality === 'wallet_topup';

      if (rawDeliveredCredentials && !isGameRecharge) {
        order.deliveredCredentials = rawDeliveredCredentials;
      }

      // Idea 47: Si el admin seleccionó un perfil libre de la Bóveda en 1 clic (`vaultSlotKey`), asignarlo automáticamente
      const vaultSlotKey = req.body && req.body.vaultSlotKey ? String(req.body.vaultSlotKey).trim() : '';
      if (vaultSlotKey && Array.isArray(data.streamingVault)) {
        const [vId, slotStr] = vaultSlotKey.split(':');
        const slotNum = parseInt(slotStr, 10);
        const vaultAcc = data.streamingVault.find((v) => v.id === vId);
        if (vaultAcc && Array.isArray(vaultAcc.profiles)) {
          const prof = vaultAcc.profiles.find((p) => p.slotNumber === slotNum);
          if (prof) {
            prof.status = 'ocupado';
            prof.assignedOrderCode = order.code;
            prof.assignedUserNick = order.userNick || 'Cliente';
            prof.assignedWhatsapp = order.whatsapp || '';
            prof.assignedAt = new Date().toISOString();
            if (!order.deliveredCredentials) {
              order.deliveredCredentials = `Correo: ${vaultAcc.email} | Clave: ${vaultAcc.password} | ${prof.profileName} | PIN: ${prof.pin || 'Sin PIN'}`;
            }
          }
        }
      }

      if (rawDeliveryProofImage) {
        order.deliveryProofImage = rawDeliveryProofImage;
      }
      const approverName =
        (req.session && req.session.user && req.session.user.nick) ||
        (data.settings && data.settings.cashierName) ||
        'Jhoel';
      order.adminDispatchNote =
        rawAdminDispatchNote ||
        `Despachado y verificado personalmente en Caja por ${approverName}. ¡Gracias por tu compra bro!`;
      order.dispatchedByCashier = approverName;
      order.approvedBy = approverName;
      order.approvedByEmail = (req.session && req.session.user && req.session.user.email) || '';

      if (!Array.isArray(data.adminAuditLogs)) data.adminAuditLogs = [];
      data.adminAuditLogs.unshift(
        createAuditLogEntry(
          req.session ? req.session.user : null,
          'APROBAR_PEDIDO',
          `Aprobó y entregó pedido ${order.code} (${order.gameName} - ${order.packageName}) por ${formatBs(order.amountBs)} Bs`
        )
      );

      const buyer = data.users.find(
        (u) => u.id === order.userId || u.email === order.userEmail
      );

      // Si es una compra de Créditos para la billetera (modality === 'wallet_topup'), acreditar los Créditos (Bs) al aprobar
      if (buyer && order.modality === 'wallet_topup' && !order.creditsAwarded) {
        const creditsToAdd = Number(order.creditsToAward || order.amountBs || 0);
        buyer.credits = Number((Number(buyer.credits || 0) + creditsToAdd).toFixed(2));
        order.creditsAwarded = true;
      }

      // Si los GP aún no habían sido acreditados al comprador, acreditarlos ahora
      if (buyer && !order.gpAwarded) {
        const nextStreak = (Number(buyer.rechargeStreak) || 0) + 1;
        buyer.rechargeStreak = nextStreak;
        const gpToCredit = Number(order.gpEarnedTotal || order.gpEarnedBase || 0);
        buyer.gamerPoints = Number(buyer.gamerPoints || 0) + gpToCredit;
        buyer.isVip = buyer.gamerPoints >= VIP_GOAL_GP;
        order.gpAwarded = true;

        // Si el comprador fue referido y es su primera compra completada, acreditar +1,500 GP a su padrino
        if (!buyer.referralRewardClaimed && (buyer.referredByUserId || buyer.referredBy)) {
          const referrer = data.users.find(
            (u) =>
              (buyer.referredByUserId && u.id === buyer.referredByUserId) ||
              (buyer.referredBy &&
                u.referralCode &&
                String(u.referralCode).toUpperCase() === String(buyer.referredBy).toUpperCase())
          );
          if (referrer && referrer.id !== buyer.id) {
            referrer.gamerPoints =
              Number(referrer.gamerPoints || 0) + REFERRAL_REWARD_REFERRER_GP;
            referrer.referralsCount = Number(referrer.referralsCount || 0) + 1;
            referrer.referralGpEarned =
              Number(referrer.referralGpEarned || 0) + REFERRAL_REWARD_REFERRER_GP;
            referrer.isVip = referrer.gamerPoints >= VIP_GOAL_GP;
          }
          buyer.referralRewardClaimed = true;
        }
      }

      // Si es Modalidad B [ 🎁 Generar Código de 8 letras de Créditos de la página ] y aún no tiene código
      if (order.modality === 'gift' && !order.giftCodeGenerated) {
        let candidate = generateGiftCode();
        while (data.giftCodes.some((g) => g.code === candidate)) {
          candidate = generateGiftCode();
        }
        generatedCode = candidate;
        order.giftCodeGenerated = candidate;
        order.playerId = `CÓDIGO CRÉDITOS: ${candidate}`;

        data.giftCodes.unshift({
          id: `gc-${Date.now()}`,
          code: candidate,
          orderId: order.id,
          orderCode: order.code,
          gameName: order.gameName,
          packageName: order.packageName,
          amountBs: Number(order.originalPriceBs || order.amountBs || 0),
          buyerId: order.userId,
          buyerEmail: order.userEmail,
          buyerNick: order.userNick,
          recipientName: order.recipientName || 'Para mí / Amigo',
          status: 'activo', // Listo para canjear en "🎟️ Canjear Código" (Solo Créditos de la página)
          redeemedBy: null,
          redeemedAt: null,
          createdAt: new Date().toISOString(),
        });
      }

      const nowIso = new Date().toISOString();
      order.status = 'entregado';
      order.fraudReview = false;
      order.deliveredAt = nowIso;
      order.proofSentAt = nowIso;
      approvedOrder = { ...order };
      return data;
    });

    if (!approvedOrder) {
      return res.redirect('/admin?error=Pedido+no+encontrado');
    }

    const db = await readDB();
    sendDiscordOrderEmbed(approvedOrder, db.settings).catch(() => {});
    // Enviar automáticamente el PROOF DE COMPRA COMPLETADA al Webhook de Discord
    sendDiscordProofEmbed(approvedOrder, db.settings).catch(() => {});

    const noticeMsg = generatedCode
      ? `Pedido ${approvedOrder.code} aprobado y Proof enviado a Discord. Código de 8 letras de Créditos generado: ${generatedCode} (GP acreditados al comprador).`
      : approvedOrder.modality === 'wallet_topup'
      ? `Recarga de Billetera ${approvedOrder.code} aprobada 🟢 y Proof enviado a Discord: Se acreditaron +${formatBs(approvedOrder.amountBs)} Créditos (Bs) y +${approvedOrder.gpEarnedTotal} GP al cliente.`
      : `Pedido ${approvedOrder.code} marcado como Entregado 🟢, Proof publicado en tienda/Discord y GamerPoints acreditados.`;

    return res.redirect(`/admin?notice=${encodeURIComponent(noticeMsg)}`);
  } catch (error) {
    console.error('[ADMIN approveOrder ERROR]:', error);
    return res.redirect('/admin?error=Error+al+aprobar+el+pedido');
  }
}

/**
 * Acción [Acreditar / Descontar Saldo y GP] (POST /admin/acreditar-creditos)
 * Permite al Admin SUMAR o QUITAR Créditos (Bs) o GamerPoints (GP) directamente a un usuario.
 */
async function creditUserBalance(req, res) {
  try {
    const targetEmail = req.body && req.body.email ? String(req.body.email).trim().toLowerCase() : '';
    const operation = req.body && req.body.operation === 'subtract' ? 'subtract' : 'add';
    const amountCredits = Math.abs(Number(req.body && req.body.creditsBs ? req.body.creditsBs : 0));
    const amountGamerPoints = Math.abs(Number(req.body && req.body.gamerPoints ? req.body.gamerPoints : 0));

    if (!targetEmail || (amountCredits === 0 && amountGamerPoints === 0)) {
      return res.redirect('/admin?error=Selecciona+un+usuario+e+ingresa+el+monto+a+modificar');
    }

    let found = false;
    let finalCredits = 0;
    let finalGp = 0;

    await updateDB((data) => {
      const u = data.users.find((usr) => usr.email && usr.email.toLowerCase() === targetEmail);
      if (!u) return data;
      found = true;

      const currentCredits = Number(u.credits || 0);
      const currentGp = Number(u.gamerPoints || 0);

      if (operation === 'subtract') {
        u.credits = Math.max(0, Number((currentCredits - amountCredits).toFixed(2)));
        u.gamerPoints = Math.max(0, Math.floor(currentGp - amountGamerPoints));
      } else {
        u.credits = Math.max(0, Number((currentCredits + amountCredits).toFixed(2)));
        u.gamerPoints = Math.max(0, Math.floor(currentGp + amountGamerPoints));
      }

      u.isVip = u.gamerPoints >= VIP_GOAL_GP;
      finalCredits = u.credits;
      finalGp = u.gamerPoints;
      return data;
    });

    if (!found) {
      return res.redirect('/admin?error=No+se+encontr%C3%B3+el+usuario+indicado');
    }

    const sign = operation === 'subtract' ? '-' : '+';
    const actionLabel = operation === 'subtract' ? 'descontado' : 'acreditado';

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `Saldo ${actionLabel} para ${targetEmail}: ${sign}${formatBs(amountCredits)} Créditos Bs / ${sign}${amountGamerPoints} GP (Nuevo saldo: ${formatBs(finalCredits)} Bs | ${finalGp} GP).`
      )}`
    );
  } catch (error) {
    console.error('[ADMIN creditUserBalance ERROR]:', error);
    return res.redirect('/admin?error=Error+al+modificar+saldo+del+usuario');
  }
}

/**
 * Reenvía manualmente la notificación Embed de un pedido al Webhook de Pedidos de Discord (POST /admin/resend-discord)
 */
async function resendDiscordOrder(req, res) {
  try {
    const orderId = req.body && req.body.orderId ? String(req.body.orderId).trim() : '';
    const db = await readDB();
    const order = orderId
      ? (db.orders || []).find((o) => o.id === orderId || o.code === orderId)
      : (db.orders || [])[0];
    if (!order) {
      return res.redirect('/admin?error=No+hay+pedidos+registrados+para+enviar+a+Discord#gestor-pedidos');
    }
    const sent = await sendDiscordOrderEmbed(order, db.settings);
    if (!sent) {
      return res.redirect(
        `/admin?error=No+se+pudo+enviar+el+pedido+${encodeURIComponent(order.code)}+al+Webhook+de+Pedidos#gestor-pedidos`
      );
    }
    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `📢 ¡Pedido ${order.code} (${order.gameName}) enviado con éxito al Webhook de Pedidos de Discord!`
      )}#gestor-pedidos`
    );
  } catch (error) {
    console.error('[ADMIN resendDiscordOrder ERROR]:', error);
    return res.redirect('/admin?error=Error+al+enviar+pedido+a+Discord#gestor-pedidos');
  }
}

/**
 * Envía o reenvía un Proof Guardado (Pedido entregado #GR-XXXX o Captura de Chat #referencias-chat)
 * al Webhook de Compras / Proofs de Discord (POST /admin/resend-discord-proof)
 */
async function resendDiscordProof(req, res) {
  try {
    const orderId = req.body && req.body.orderId ? String(req.body.orderId).trim() : '';
    const refId = req.body && req.body.refId ? String(req.body.refId).trim() : '';
    const renewalId = req.body && req.body.renewalId ? String(req.body.renewalId).trim() : '';
    const returnTo = req.body && req.body.returnTo ? String(req.body.returnTo).trim() : '';

    const db = await readDB();

    // Caso 1: Enviar una Captura de Chat guardada específica (#referencias-chat)
    if (refId) {
      const chatRef = (db.chatReferences || []).find((r) => r.id === refId);
      if (!chatRef) {
        const errUrl = returnTo === '/proofs'
          ? '/proofs?error=Referencia+de+chat+no+encontrada#referencias-chat'
          : '/admin?error=Referencia+de+chat+no+encontrada#referencias-chat';
        return res.redirect(errUrl);
      }
      const sentRef = await sendDiscordChatReferenceProofEmbed(chatRef, db.settings);
      if (!sentRef) {
        return res.redirect(
          '/admin?error=No+se+pudo+enviar+la+referencia+al+Webhook+de+Compras/Proofs#referencias-chat'
        );
      }
      const okUrl = returnTo === '/proofs'
        ? `/proofs?notice=${encodeURIComponent(`✅ Proof de ${chatRef.productName} (${chatRef.clientNick}) enviado a Discord Compras`)}#referencias-chat`
        : `/admin?notice=${encodeURIComponent(`✅ Proof guardado de "${chatRef.productName}" (${chatRef.clientNick}) enviado con ficha completa al Webhook de Compras de Discord.`)}#referencias-chat`;
      return res.redirect(okUrl);
    }

    // Caso 2: Enviar Proof desde un producto registrado en Control de Vencimientos WhatsApp (#control-renovaciones)
    if (renewalId) {
      const ren = (db.manualRenewals || []).find((m) => m.id === renewalId);
      if (!ren) {
        return res.redirect('/admin?error=Registro+de+vencimiento+no+encontrado#control-renovaciones');
      }
      const matchingChatRef = (db.chatReferences || []).find(
        (r) =>
          String(r.productName || '').toLowerCase() === String(ren.productName || '').toLowerCase()
      );
      const sentRenProof = await sendDiscordChatReferenceProofEmbed(
        {
          id: ren.id,
          clientNick: ren.customerName || 'Cliente Verificado',
          productName: ren.productName || 'Suscripción Streaming',
          planModalidad: `👑 Cuenta / Perfil · ${ren.billingCycleLabel || 'Mensual (1 Mes)'}`,
          channel: 'WhatsApp',
          caption: `Cuenta ${ren.productName} (${ren.billingCycleLabel || 'Mensual'}) activada y entregada con Garantía Oficial.`,
          imageUrl: matchingChatRef ? matchingChatRef.imageUrl : null,
          createdAt: ren.createdAt || new Date().toISOString(),
        },
        db.settings
      );
      if (!sentRenProof) {
        return res.redirect(
          '/admin?error=No+se+pudo+enviar+el+Proof+al+Webhook+de+Compras#control-renovaciones'
        );
      }
      return res.redirect(
        `/admin?notice=${encodeURIComponent(
          `🏆 ¡Proof de "${ren.productName}" (${ren.customerName}) enviado con ficha completa al Webhook de Compras en Discord!`
        )}#control-renovaciones`
      );
    }

    // Caso 3: Si no se pasó orderId específico y hay una captura en #referencias-chat, enviarla también
    if (!orderId && Array.isArray(db.chatReferences) && db.chatReferences.length > 0) {
      const latestChatRef = db.chatReferences[0];
      const sentRef = await sendDiscordChatReferenceProofEmbed(latestChatRef, db.settings);
      if (sentRef) {
        return res.redirect(
          `/admin?notice=${encodeURIComponent(
            `🏆 ¡Proof guardado de "${latestChatRef.productName}" (${latestChatRef.clientNick}) enviado con ficha completa al Webhook de Compras en Discord!`
          )}#gestor-pedidos`
        );
      }
    }

    // Caso 4: Enviar un Pedido / Proof Guardado (por ID/código o el último entregado/registrado)
    const targetOrder = orderId
      ? (db.orders || []).find((o) => o.id === orderId || o.code === orderId)
      : (db.orders || []).find((o) => o.status === 'entregado') || (db.orders || [])[0];

    if (!targetOrder) {
      return res.redirect('/admin?error=No+se+encontr%C3%B3+el+Proof+guardado+para+enviar#gestor-pedidos');
    }

    const sent = await sendDiscordProofEmbed(targetOrder, db.settings);
    if (!sent) {
      return res.redirect(
        `/admin?error=No+se+pudo+enviar+el+Proof+${encodeURIComponent(targetOrder.code)}+al+Webhook+de+Compras#gestor-pedidos`
      );
    }

    if (returnTo === '/proofs') {
      return res.redirect(
        `/proofs?notice=${encodeURIComponent(
          `✅ Proof guardado ${targetOrder.code} enviado al canal de Compras en Discord.`
        )}`
      );
    }

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `✅ ¡Proof guardado ${targetOrder.code} (${targetOrder.gameName} - ${targetOrder.packageName}) enviado con ficha completa al Webhook de Compras de Discord!`
      )}#gestor-pedidos`
    );
  } catch (error) {
    console.error('[ADMIN resendDiscordProof ERROR]:', error);
    return res.redirect('/admin?error=Error+al+enviar+Proof+guardado+a+Discord#gestor-pedidos');
  }
}

/**
 * Acción [Adjuntar QR] para un pedido específico (POST /admin/adjuntar-qr)
 */
async function attachOrderQr(req, res) {
  try {
    const orderId = req.body && req.body.orderId ? String(req.body.orderId).trim() : '';
    const adminQrUrl = req.body && req.body.adminQrUrl ? String(req.body.adminQrUrl).trim() : '';

    if (!orderId || !adminQrUrl) {
      return res.redirect('/admin?error=Ingresa+la+URL+o+imagen+del+QR+para+adjuntar');
    }

    await updateDB((data) => {
      const order = data.orders.find((o) => o.id === orderId || o.code === orderId);
      if (order) {
        order.adminQrUrl = adminQrUrl;
      }
      return data;
    });

    return res.redirect('/admin?notice=C%C3%B3digo+QR+adjuntado+al+pedido+correctamente');
  } catch (error) {
    console.error('[ADMIN attachOrderQr ERROR]:', error);
    return res.redirect('/admin?error=Error+al+adjuntar+QR');
  }
}

/**
 * Acción [Bloquear Cliente] / Desbloquear Cliente (POST /admin/bloquear-cliente)
 */
async function toggleBlockUser(req, res) {
  try {
    const targetEmail = req.body && req.body.email ? String(req.body.email).trim().toLowerCase() : '';
    if (!targetEmail || targetEmail === 'zjosejhoel@gmail.com') {
      return res.redirect('/admin?error=No+se+puede+bloquear+la+cuenta+Principal+Admin');
    }

    let finalState = false;
    await updateDB((data) => {
      const u = data.users.find((usr) => usr.email && usr.email.toLowerCase() === targetEmail);
      if (u) {
        u.blocked = !u.blocked;
        finalState = u.blocked;
      }
      return data;
    });

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `Usuario ${targetEmail} ${finalState ? 'BLOQUEADO' : 'DESBLOQUEADO'} correctamente.`
      )}`
    );
  } catch (error) {
    console.error('[ADMIN toggleBlockUser ERROR]:', error);
    return res.redirect('/admin');
  }
}

/**
 * Configura Discord Webhook (Pedidos + Proofs de Compras Reales) y WhatsApp de Soporte (POST /admin/config)
 */
async function updateAdminConfig(req, res) {
  try {
    const whatsappNumber =
      req.body && req.body.whatsappNumber ? String(req.body.whatsappNumber).trim() : '';
    const discordWebhookUrl =
      req.body && req.body.discordWebhookUrl ? String(req.body.discordWebhookUrl).trim() : '';
    const discordProofWebhookUrl =
      req.body && req.body.discordProofWebhookUrl
        ? String(req.body.discordProofWebhookUrl).trim()
        : '';

    let savedSettingsSnapshot = null;
    await updateDB((data) => {
      if (whatsappNumber) {
        data.settings.whatsappNumber = whatsappNumber.replace(/\s+/g, '');
      }
      data.settings.discordWebhookUrl = discordWebhookUrl || DEFAULT_DISCORD_WEBHOOK_URL;
      data.settings.discordProofWebhookUrl =
        discordProofWebhookUrl || DEFAULT_DISCORD_PROOF_WEBHOOK_URL;
      if (req.body.discordStockWebhookUrl !== undefined) {
        const cleanStockUrl = String(req.body.discordStockWebhookUrl || '').trim();
        data.settings.discordStockWebhookUrl = cleanStockUrl || DEFAULT_DISCORD_STOCK_WEBHOOK_URL;
      } else if (!data.settings.discordStockWebhookUrl) {
        data.settings.discordStockWebhookUrl = DEFAULT_DISCORD_STOCK_WEBHOOK_URL;
      }
      if (req.body.binancePayId !== undefined) {
        data.settings.binancePayId = String(req.body.binancePayId).trim();
      }
      if (req.body.binanceAccountName !== undefined) {
        data.settings.binanceAccountName = String(req.body.binanceAccountName).trim();
      }
      if (req.body.binanceUsdtNetwork !== undefined) {
        data.settings.binanceUsdtNetwork = String(req.body.binanceUsdtNetwork).trim();
      }
      if (req.body.usdExchangeRate !== undefined) {
        const parsedRate = Number(req.body.usdExchangeRate);
        if (Number.isFinite(parsedRate) && parsedRate > 1) {
          data.settings.usdExchangeRate = Number(parsedRate.toFixed(2));
        }
      }
      if (req.body.cashierName !== undefined) {
        data.settings.cashierName = String(req.body.cashierName).trim() || 'Jhoel';
      }
      if (req.body.cashierSchedule !== undefined) {
        data.settings.cashierSchedule = String(req.body.cashierSchedule).trim() || '09:00 a 23:30 BOT';
      }
      if (req.body.cashierAvgTime !== undefined) {
        data.settings.cashierAvgTime = String(req.body.cashierAvgTime).trim() || '4 min';
      }
      savedSettingsSnapshot = { ...data.settings };
      return data;
    });

    if (savedSettingsSnapshot) {
      syncDiscordWebhooksProfileBranding(savedSettingsSnapshot).catch(() => {});
    }

    return res.redirect(
      '/admin?notice=Configuraci%C3%B3n+de+Turno+de+Caja%2C+Discord+Webhooks+con+Nombre+e+Imagen%2C+Tipo+de+Cambio+USD+y+WhatsApp+guardada#config-webhooks'
    );
  } catch (error) {
    console.error('[ADMIN updateAdminConfig ERROR]:', error);
    return res.redirect('/admin');
  }
}

/**
 * Envía un Embed de Pedido de Prueba CON IMAGEN ADJUNTA al Webhook de Pedidos de Discord (POST /admin/test-discord)
 */
async function testDiscordWebhook(req, res) {
  try {
    const customUrl =
      req.body && req.body.discordWebhookUrl ? String(req.body.discordWebhookUrl).trim() : '';
    const createRealOrder = req.body && String(req.body.createRealOrder) === '1';

    if (customUrl && customUrl.startsWith('http')) {
      await updateDB((data) => {
        if (!data.settings) data.settings = {};
        data.settings.discordWebhookUrl = customUrl;
        return data;
      });
    }

    const db = await readDB();
    const activeSettings = {
      ...(db.settings || {}),
      discordWebhookUrl:
        (customUrl && customUrl.startsWith('http') ? customUrl : null) ||
        (db.settings && db.settings.discordWebhookUrl) ||
        DEFAULT_DISCORD_WEBHOOK_URL,
    };

    const nowDisplay = new Date().toLocaleDateString('es-BO');
    const randNum = Math.floor(1000 + Math.random() * 9000);
    const sampleOrder = {
      id: `ord-test-${Date.now()}`,
      code: createRealOrder ? `#GR-${randNum}` : '#GR-TEST-IMG',
      gameSlug: 'free-fire',
      gameName: 'Free Fire',
      packageName: '310 Diamantes (+31 bono)',
      modality: 'account',
      playerId: '1948291042',
      paymentMethod: 'qr',
      originalPriceBs: 29.5,
      discountBs: 0,
      gpUsed: 0,
      amountBs: 29.5,
      providerCostBs: 23.6,
      gpEarnedTotal: 1110,
      userNick: req.session.user ? req.session.user.nick : 'JoseJhoelAdmin',
      userEmail: req.session.user ? req.session.user.email : 'zjosejhoel@gmail.com',
      whatsapp:
        req.session.user && req.session.user.whatsapp ? req.session.user.whatsapp : '59174652185',
      receiptReference: 'YAPE-TEST-884920 (Hector Zelada Vera)',
      receiptImage: '/assets/aistudio/qr_1792969528225_455af176.png',
      aiVerification: {
        isValid: true,
        aiModel: 'Gemini Argon (gemini-4-argon)',
        detectedDateRaw: nowDisplay,
        expectedDateDisplay: nowDisplay,
        detectedRecipient: 'Hector Zelada Vera',
        detectedAmountBs: 29.5,
        detectedReference: 'YAPE-TEST-884920',
        detectedBankOrApp: 'Yape Bolivia',
        detectedTime: new Date().toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit' }),
      },
      status: 'pendiente',
      fraudReview: false,
      isTestNotification: true,
      createdAt: new Date().toISOString(),
    };

    if (createRealOrder) {
      await updateDB((data) => {
        if (!Array.isArray(data.orders)) data.orders = [];
        data.orders.unshift(sampleOrder);
        return data;
      });
    }

    const sent = await sendDiscordOrderEmbed(sampleOrder, activeSettings);
    if (!sent) {
      return res.redirect(
        '/admin?error=No+se+pudo+enviar+el+Pedido+de+Prueba+a+Discord.+Verifica+la+URL+del+Webhook+de+Pedidos#gestor-pedidos'
      );
    }

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        createRealOrder
          ? `🧪 ¡Pedido de Prueba ${sampleOrder.code} creado en Caja y enviado CON IMAGEN al Webhook de Pedidos en Discord!`
          : '🧪 ¡Pedido de Prueba enviado CON IMAGEN ADJUNTA al Webhook de Pedidos en Discord!'
      )}#gestor-pedidos`
    );
  } catch (error) {
    console.error('[ADMIN testDiscordWebhook ERROR]:', error);
    return res.redirect('/admin?error=Error+al+probar+el+Webhook+de+Pedidos#gestor-pedidos');
  }
}

/**
 * Envía un Proof de Compra Completada de prueba al Webhook de Compras/Proofs de Discord (POST /admin/test-discord-proof)
 */
async function testDiscordProofWebhook(req, res) {
  try {
    const customProofUrl =
      req.body && req.body.discordProofWebhookUrl
        ? String(req.body.discordProofWebhookUrl).trim()
        : '';

    if (customProofUrl && customProofUrl.startsWith('http')) {
      await updateDB((data) => {
        if (!data.settings) data.settings = {};
        data.settings.discordProofWebhookUrl = customProofUrl;
        return data;
      });
    }

    const db = await readDB();
    const activeSettings = {
      ...(db.settings || {}),
      discordProofWebhookUrl:
        (customProofUrl && customProofUrl.startsWith('http') ? customProofUrl : null) ||
        (db.settings && db.settings.discordProofWebhookUrl) ||
        DEFAULT_DISCORD_PROOF_WEBHOOK_URL,
    };

    const sent = await sendDiscordProofEmbed(
      {
        code: '#GR-PROOF',
        status: 'entregado',
        gameName: 'Free Fire',
        packageName: '310 Diamantes (+31 bono)',
        modality: 'account',
        playerId: '1948291042',
        amountBs: 29.5,
        gpEarnedTotal: 1110,
        userNick: req.session.user ? req.session.user.nick : 'JoseJhoelAdmin',
        deliveredAt: new Date().toISOString(),
        isTestProof: true,
      },
      activeSettings
    );

    if (!sent) {
      return res.redirect(
        '/admin?error=No+se+pudo+enviar+el+Proof+de+prueba+a+Discord.+Verifica+la+URL+del+Webhook+de+Compras#gestor-pedidos'
      );
    }

    return res.redirect(
      '/admin?notice=%E2%9C%85+Proof+de+Prueba+enviado+con+%C3%A9xito+al+Webhook+de+Compras+%28Proofs%29+en+Discord#gestor-pedidos'
    );
  } catch (error) {
    console.error('[ADMIN testDiscordProofWebhook ERROR]:', error);
    return res.redirect('/admin?error=Error+al+probar+el+Webhook+de+Proofs#gestor-pedidos');
  }
}

/**
 * Publica una noticia en el Blog de Noticias por Juego (POST /admin/publicar-noticia)
 */
async function publishNews(req, res) {
  try {
    const game = req.body && req.body.game ? String(req.body.game).trim() : 'Free Fire';
    const title = req.body && req.body.title ? String(req.body.title).trim() : '';
    const summary = req.body && req.body.summary ? String(req.body.summary).trim() : '';

    if (!title || !summary) {
      return res.redirect('/admin?error=Completa+el+t%C3%ADtulo+y+resumen+de+la+noticia');
    }

    await updateDB((data) => {
      data.news.unshift({
        id: `news-${Date.now()}`,
        game,
        title,
        summary,
        createdAt: new Date().toISOString(),
      });
      return data;
    });

    return res.redirect('/admin?notice=Noticia+publicada+en+la+portada');
  } catch (error) {
    console.error('[ADMIN publishNews ERROR]:', error);
    return res.redirect('/admin');
  }
}

/**
 * Añade un nuevo paquete de recarga o pase a un juego del catálogo (POST /admin/catalogo/agregar-paquete)
 */
async function addPackage(req, res) {
  try {
    const slug = req.body && req.body.slug ? String(req.body.slug).trim() : '';
    const name = req.body && req.body.name ? String(req.body.name).trim() : '';
    const bonusRaw = req.body && req.body.bonus ? String(req.body.bonus).trim() : '';
    const type = req.body && req.body.type === 'pass' ? 'pass' : 'currency';
    const priceBs = Number(req.body && req.body.priceBs ? req.body.priceBs : 0);
    const providerCostInput = req.body && req.body.providerCostBs !== undefined && req.body.providerCostBs !== ''
      ? Number(req.body.providerCostBs)
      : null;
    const flashDiscountPct = Math.min(
      90,
      Math.max(0, Number(req.body && req.body.flashDiscountPct ? req.body.flashDiscountPct : 0))
    );

    if (!slug || !name || !Number.isFinite(priceBs) || priceBs <= 0) {
      return res.redirect(
        '/admin?error=Completa+el+juego%2C+nombre%2Fcantidad+del+paquete+y+un+precio+v%C3%A1lido+en+Bs#gestor-catalogo'
      );
    }

    const cleanPriceBs = Number(priceBs.toFixed(2));
    const cleanCostBs =
      providerCostInput !== null && Number.isFinite(providerCostInput) && providerCostInput >= 0
        ? Number(providerCostInput.toFixed(2))
        : Number((cleanPriceBs * 0.80).toFixed(2));
    const gamerPointsEarned = calculateGamerPoints(cleanPriceBs);
    let targetGameName = '';

    await updateDB((data) => {
      const rate = Number((data.settings && data.settings.usdExchangeRate) || 12.11);
      const product = data.products.find((p) => p.slug === slug);
      if (product) {
        targetGameName = product.name;
        if (!Array.isArray(product.packages)) {
          product.packages = [];
        }
        product.packages.push({
          id: `${slug}-pkg-${Date.now()}`,
          name,
          bonus: bonusRaw ? bonusRaw : null,
          type,
          priceBs: cleanPriceBs,
          usdPrice: Number((cleanPriceBs / rate).toFixed(2)),
          providerCostBs: cleanCostBs,
          providerCostUsd: Number((cleanCostBs / rate).toFixed(2)),
          flashDiscountPct,
          creditsCost: cleanPriceBs,
          gamerPointsEarned,
        });
      }
      return data;
    });

    if (!targetGameName) {
      return res.redirect('/admin?error=Juego+no+encontrado+en+el+cat%C3%A1logo#gestor-catalogo');
    }

    const netGain = Number((cleanPriceBs - cleanCostBs).toFixed(2));
    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `Nuevo paquete "${name}" (${formatBs(cleanPriceBs)} Bs | Ganancia neta: +${formatBs(netGain)} Bs | +${gamerPointsEarned} GP) añadido a ${targetGameName}`
      )}#catalogo-${slug}`
    );
  } catch (error) {
    console.error('[ADMIN addPackage ERROR]:', error);
    return res.redirect('/admin?error=Error+al+agregar+el+paquete#gestor-catalogo');
  }
}

/**
 * Edita un paquete existente (nombre/cantidad, bono, tipo, precio en Bs, costo proveedor, descuento Flash y recalcula Créditos + GP) (POST /admin/catalogo/editar-paquete)
 */
async function updatePackage(req, res) {
  try {
    const slug = req.body && req.body.slug ? String(req.body.slug).trim() : '';
    const packageId = req.body && req.body.packageId ? String(req.body.packageId).trim() : '';
    const name = req.body && req.body.name ? String(req.body.name).trim() : '';
    const bonusRaw = req.body && req.body.bonus !== undefined ? String(req.body.bonus).trim() : '';
    const type = req.body && req.body.type === 'pass' ? 'pass' : 'currency';
    const priceBs = Number(req.body && req.body.priceBs ? req.body.priceBs : 0);
    const providerCostInput =
      req.body && req.body.providerCostBs !== undefined && req.body.providerCostBs !== ''
        ? Number(req.body.providerCostBs)
        : null;
    const flashDiscountPct = Math.min(
      90,
      Math.max(0, Number(req.body && req.body.flashDiscountPct ? req.body.flashDiscountPct : 0))
    );

    if (!slug || !packageId || !name || !Number.isFinite(priceBs) || priceBs <= 0) {
      return res.redirect(
        '/admin?error=Datos+inv%C3%A1lidos+para+actualizar+el+paquete.+Verifica+el+nombre+y+el+precio+en+Bs#gestor-catalogo'
      );
    }

    const cleanPriceBs = Number(priceBs.toFixed(2));
    const gamerPointsEarned = calculateGamerPoints(cleanPriceBs);
    let updated = false;
    let gameName = '';
    let finalCostBs = 0;

    await updateDB((data) => {
      const rate = Number((data.settings && data.settings.usdExchangeRate) || 12.11);
      const product = data.products.find((p) => p.slug === slug);
      if (product && Array.isArray(product.packages)) {
        const pkg = product.packages.find((item) => item.id === packageId);
        if (pkg) {
          const oldPriceBs = Number(pkg.priceBs || 0);
          // Idea 40: Historial Público de Cambios de Precio ("Bajó de X Bs a Y Bs esta semana")
          if (oldPriceBs > 0 && cleanPriceBs < oldPriceBs) {
            pkg.previousPriceBs = oldPriceBs;
            pkg.priceDropDate = new Date().toISOString();
          } else if (cleanPriceBs > oldPriceBs) {
            pkg.previousPriceBs = null;
          }
          pkg.name = name;
          pkg.bonus = bonusRaw ? bonusRaw : null;
          pkg.type = type;
          pkg.priceBs = cleanPriceBs;
          pkg.usdPrice = Number((cleanPriceBs / rate).toFixed(2));
          if (req.body && req.body.resellerPriceBs !== undefined && req.body.resellerPriceBs !== '') {
            pkg.resellerPriceBs = Math.max(0, Number(Number(req.body.resellerPriceBs).toFixed(2)));
          }
          if (req.body && req.body.stockCount !== undefined && req.body.stockCount !== '') {
            pkg.stockCount = Math.max(0, parseInt(req.body.stockCount, 10) || 0);
          }
          finalCostBs =
            providerCostInput !== null && Number.isFinite(providerCostInput) && providerCostInput >= 0
              ? Number(providerCostInput.toFixed(2))
              : pkg.providerCostBs
              ? Number(pkg.providerCostBs)
              : Number((cleanPriceBs * 0.80).toFixed(2));
          pkg.providerCostBs = finalCostBs;
          pkg.providerCostUsd = Number((finalCostBs / rate).toFixed(2));
          pkg.flashDiscountPct = flashDiscountPct;
          pkg.creditsCost = cleanPriceBs;
          pkg.gamerPointsEarned = gamerPointsEarned;
          product.stockUpdatedAt = new Date().toISOString();
          updated = true;
          gameName = product.name;
          if (!Array.isArray(data.adminAuditLogs)) data.adminAuditLogs = [];
          data.adminAuditLogs.unshift(
            createAuditLogEntry(
              req.session ? req.session.user : null,
              'EDITAR_PAQUETE',
              `Actualizó paquete "${name}" de ${product.name} (${oldPriceBs} Bs → ${cleanPriceBs} Bs)`
            )
          );
        }
      }
      return data;
    });

    if (!updated) {
      return res.redirect('/admin?error=No+se+encontr%C3%B3+el+paquete+para+actualizar#gestor-catalogo');
    }

    const netGain = Number((cleanPriceBs - finalCostBs).toFixed(2));
    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `Paquete "${name}" de ${gameName} actualizado a ${formatBs(cleanPriceBs)} Bs (Costo prov.: ${formatBs(finalCostBs)} Bs | Ganancia neta: +${formatBs(netGain)} Bs)`
      )}#catalogo-${slug}`
    );
  } catch (error) {
    console.error('[ADMIN updatePackage ERROR]:', error);
    return res.redirect('/admin?error=Error+al+actualizar+el+paquete#gestor-catalogo');
  }
}

/**
 * Elimina un paquete de un juego del catálogo (POST /admin/catalogo/eliminar-paquete)
 */
async function deletePackage(req, res) {
  try {
    const slug = req.body && req.body.slug ? String(req.body.slug).trim() : '';
    const packageId = req.body && req.body.packageId ? String(req.body.packageId).trim() : '';

    if (!slug || !packageId) {
      return res.redirect('/admin?error=Faltan+datos+para+eliminar+el+paquete#gestor-catalogo');
    }

    let removedName = '';
    let gameName = '';

    await updateDB((data) => {
      const product = data.products.find((p) => p.slug === slug);
      if (product && Array.isArray(product.packages)) {
        const idx = product.packages.findIndex((item) => item.id === packageId);
        if (idx !== -1) {
          removedName = product.packages[idx].name;
          gameName = product.name;
          product.packages.splice(idx, 1);
        }
      }
      return data;
    });

    if (!removedName) {
      return res.redirect('/admin?error=No+se+encontr%C3%B3+el+paquete+a+eliminar#gestor-catalogo');
    }

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `Paquete "${removedName}" eliminado de ${gameName}`
      )}#catalogo-${slug}`
    );
  } catch (error) {
    console.error('[ADMIN deletePackage ERROR]:', error);
    return res.redirect('/admin?error=Error+al+eliminar+el+paquete#gestor-catalogo');
  }
}

/**
 * Edita los datos principales de un juego (nombre, moneda, categoría, imagen, descripción) (POST /admin/catalogo/editar-juego)
 */
async function updateGameInfo(req, res) {
  try {
    const slug = req.body && req.body.slug ? String(req.body.slug).trim() : '';
    const name = req.body && req.body.name ? String(req.body.name).trim() : '';
    const currencyName = req.body && req.body.currencyName ? String(req.body.currencyName).trim() : '';
    const category = req.body && req.body.category ? String(req.body.category).trim() : '';
    const image = req.body && req.body.image ? String(req.body.image).trim() : '';
    const description = req.body && req.body.description ? String(req.body.description).trim() : '';

    if (!slug || !name) {
      return res.redirect('/admin?error=El+nombre+del+juego+es+obligatorio#gestor-catalogo');
    }

    let updated = false;
    await updateDB((data) => {
      const product = data.products.find((p) => p.slug === slug);
      if (product) {
        product.name = name;
        if (currencyName) product.currencyName = currencyName;
        if (category) product.category = category;
        if (image) product.image = image;
        if (description) product.description = description;
        updated = true;
      }
      return data;
    });

    if (!updated) {
      return res.redirect('/admin?error=Juego+no+encontrado#gestor-catalogo');
    }

    return res.redirect(
      `/admin?notice=${encodeURIComponent(`Datos del juego "${name}" actualizados correctamente`)}#catalogo-${slug}`
    );
  } catch (error) {
    console.error('[ADMIN updateGameInfo ERROR]:', error);
    return res.redirect('/admin?error=Error+al+actualizar+el+juego#gestor-catalogo');
  }
}

/**
 * Agrega un nuevo juego al catálogo con su primer paquete opcional (POST /admin/catalogo/agregar-juego)
 */
async function addGame(req, res) {
  try {
    const name = req.body && req.body.name ? String(req.body.name).trim() : '';
    const currencyName =
      req.body && req.body.currencyName ? String(req.body.currencyName).trim() : 'Créditos / Monedas';
    const category = req.body && req.body.category ? String(req.body.category).trim() : 'Recarga Directa';
    const image =
      req.body && req.body.image && String(req.body.image).trim()
        ? String(req.body.image).trim()
        : 'https://images.unsplash.com/photo-1542751371-adc38448a05e?auto=format&fit=crop&w=900&q=80';
    const description =
      req.body && req.body.description && String(req.body.description).trim()
        ? String(req.body.description).trim()
        : `Recarga oficial de ${name} en Bolivia con entrega inmediata y acumulación de GamerPoints.`;

    const firstPkgName = req.body && req.body.firstPkgName ? String(req.body.firstPkgName).trim() : '';
    const firstPkgBonus = req.body && req.body.firstPkgBonus ? String(req.body.firstPkgBonus).trim() : '';
    const firstPkgType = req.body && req.body.firstPkgType === 'pass' ? 'pass' : 'currency';
    const firstPkgPriceBs = Number(req.body && req.body.firstPkgPriceBs ? req.body.firstPkgPriceBs : 0);

    if (!name) {
      return res.redirect('/admin?error=Ingresa+el+nombre+del+nuevo+juego#gestor-catalogo');
    }

    const baseSlug = name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');

    const slug = baseSlug || `juego-${Date.now()}`;
    let finalSlug = slug;

    await updateDB((data) => {
      if (data.products.some((p) => p.slug === finalSlug)) {
        finalSlug = `${slug}-${Date.now().toString().slice(-4)}`;
      }

      const initialPackages = [];
      if (firstPkgName && Number.isFinite(firstPkgPriceBs) && firstPkgPriceBs > 0) {
        const cleanPrice = Number(firstPkgPriceBs.toFixed(2));
        initialPackages.push({
          id: `${finalSlug}-pkg-${Date.now()}`,
          name: firstPkgName,
          bonus: firstPkgBonus ? firstPkgBonus : null,
          type: firstPkgType,
          priceBs: cleanPrice,
          creditsCost: cleanPrice,
          gamerPointsEarned: calculateGamerPoints(cleanPrice),
        });
      }

      data.products.push({
        id: `game-${finalSlug}`,
        slug: finalSlug,
        name,
        category,
        categoryColor: '#00ff66',
        currencyName,
        status: 'operativo',
        image,
        description,
        packages: initialPackages,
      });

      return data;
    });

    return res.redirect(
      `/admin?notice=${encodeURIComponent(`Nuevo juego "${name}" añadido al catálogo`)}#catalogo-${finalSlug}`
    );
  } catch (error) {
    console.error('[ADMIN addGame ERROR]:', error);
    return res.redirect('/admin?error=Error+al+crear+el+nuevo+juego#gestor-catalogo');
  }
}

/**
 * Descarga o devuelve el snapshot completo de database.json para respaldo en Google Drive / Firestore / Archivo local (GET /admin/backup-json)
 */
async function downloadJsonBackup(req, res) {
  try {
    if (req.query && req.query.raw === '1') {
      const db = await readDB();
      return res.status(200).json({
        ok: true,
        timestamp: new Date().toISOString(),
        data: db,
      });
    }

    await createBackup();
    const db = await readDB();
    const dateStamp = new Date().toISOString().slice(0, 10);

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="gamerecharges-backup-${dateStamp}.json"`
    );
    return res.status(200).send(JSON.stringify(db, null, 2));
  } catch (error) {
    console.error('[ADMIN downloadJsonBackup ERROR]:', error);
    return res.status(500).json({ ok: false, error: 'Error al generar el respaldo JSON.' });
  }
}

/**
 * Restaura database.json desde un respaldo de Google Drive, Firestore o archivo JSON (POST /admin/restore-json)
 */
async function restoreJsonBackup(req, res) {
  try {
    const rawPayload = req.body && req.body.backupData ? req.body.backupData : req.body;
    let parsed = rawPayload;

    if (typeof rawPayload === 'string') {
      parsed = JSON.parse(rawPayload);
    }

    // Si viene envuelto en { data: { ... } }
    if (parsed && parsed.data && Array.isArray(parsed.data.products)) {
      parsed = parsed.data;
    }

    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.products)) {
      if (req.headers.accept && req.headers.accept.includes('application/json')) {
        return res.status(400).json({
          ok: false,
          error: 'El archivo o respaldo no contiene una estructura válida de GAMERECHARGES.',
        });
      }
      return res.redirect('/admin?error=Archivo+de+respaldo+inv%C3%A1lido#centro-respaldo');
    }

    const currentDb = await readDB();
    await createBackup();

    const restoredDb = {
      settings: {
        ...currentDb.settings,
        ...(parsed.settings || {}),
        lastBackupAt: new Date().toISOString(),
      },
      users: Array.isArray(parsed.users) && parsed.users.length > 0 ? parsed.users : currentDb.users,
      products: Array.isArray(parsed.products) ? parsed.products : currentDb.products,
      orders: Array.isArray(parsed.orders) ? parsed.orders : currentDb.orders,
      giftCodes: Array.isArray(parsed.giftCodes) ? parsed.giftCodes : currentDb.giftCodes,
      feedback: Array.isArray(parsed.feedback) ? parsed.feedback : currentDb.feedback,
      news: Array.isArray(parsed.news) ? parsed.news : currentDb.news,
    };

    await writeDB(restoredDb);

    if (req.headers.accept && req.headers.accept.includes('application/json')) {
      return res.status(200).json({
        ok: true,
        message: 'Base de datos restaurada correctamente.',
        stats: {
          users: restoredDb.users.length,
          products: restoredDb.products.length,
          orders: restoredDb.orders.length,
        },
      });
    }

    return res.redirect(
      '/admin?notice=Base+de+datos+restaurada+exitosamente+desde+el+respaldo#centro-respaldo'
    );
  } catch (error) {
    console.error('[ADMIN restoreJsonBackup ERROR]:', error);
    if (req.headers.accept && req.headers.accept.includes('application/json')) {
      return res.status(500).json({
        ok: false,
        error: 'Error al procesar y restaurar el respaldo JSON.',
      });
    }
    return res.redirect('/admin?error=Error+al+restaurar+el+respaldo#centro-respaldo');
  }
}

/**
 * Registra metadatos del último respaldo en Firebase Firestore y Google Drive (POST /admin/sync-metadata)
 */
async function updateCloudSyncMetadata(req, res) {
  try {
    const driveFileId = req.body && req.body.driveFileId ? String(req.body.driveFileId).trim() : '';
    const driveFileName =
      req.body && req.body.driveFileName ? String(req.body.driveFileName).trim() : '';
    const appDataFileId =
      req.body && req.body.appDataFileId ? String(req.body.appDataFileId).trim() : '';
    const spreadsheetId =
      req.body && req.body.spreadsheetId ? String(req.body.spreadsheetId).trim() : '';
    const spreadsheetUrl =
      req.body && req.body.spreadsheetUrl ? String(req.body.spreadsheetUrl).trim() : '';
    const integrityHash =
      req.body && req.body.integrityHash ? String(req.body.integrityHash).trim() : '';
    const firestoreBackupId =
      req.body && req.body.firestoreBackupId ? String(req.body.firestoreBackupId).trim() : '';
    const hasAutoCloudSync = req.body && typeof req.body.autoCloudSync === 'boolean';

    const syncedAt = new Date().toISOString();

    await updateDB((data) => {
      if (hasAutoCloudSync) {
        data.settings.autoCloudSync = req.body.autoCloudSync;
      }
      if (driveFileId || appDataFileId || spreadsheetId || integrityHash || firestoreBackupId) {
        data.settings.lastBackupAt = syncedAt;
        data.settings.lastCloudSyncAt = syncedAt;
      }
      if (driveFileId) data.settings.lastDriveFileId = driveFileId;
      if (driveFileName) data.settings.lastDriveFileName = driveFileName;
      if (appDataFileId) data.settings.lastAppDataFileId = appDataFileId;
      if (spreadsheetId) data.settings.lastSpreadsheetId = spreadsheetId;
      if (spreadsheetUrl) data.settings.lastSpreadsheetUrl = spreadsheetUrl;
      if (integrityHash) data.settings.lastIntegrityHash = integrityHash;
      if (firestoreBackupId) data.settings.lastFirestoreBackupId = firestoreBackupId;
      return data;
    });

    return res.status(200).json({
      ok: true,
      lastCloudSyncAt: syncedAt,
    });
  } catch (error) {
    console.error('[ADMIN updateCloudSyncMetadata ERROR]:', error);
    return res.status(500).json({ ok: false, error: 'Error al guardar metadatos de sincronización.' });
  }
}

/**
 * Crea un cupón promocional de descuento (POST /admin/cupones/crear)
 */
async function createCoupon(req, res) {
  try {
    const rawCode = req.body && req.body.code ? String(req.body.code).trim().toUpperCase() : '';
    const discountType = req.body && req.body.discountType === 'percentage' ? 'percentage' : 'fixed_bs';
    const discountValue = Math.max(0.5, Number(req.body && req.body.discountValue ? req.body.discountValue : 5));
    const minPurchaseBs = Math.max(0, Number(req.body && req.body.minPurchaseBs ? req.body.minPurchaseBs : 0));
    const maxUses = Math.max(0, Number(req.body && req.body.maxUses ? req.body.maxUses : 0));
    const durationHours = Math.max(0, Number(req.body && req.body.durationHours ? req.body.durationHours : 0));
    const rawExpiresAt = req.body && req.body.expiresAt ? String(req.body.expiresAt).trim() : '';
    const isFlash = Boolean(
      req.body &&
        (req.body.isFlash === 'on' || req.body.isFlash === 'true' || req.body.isFlash === true || durationHours > 0)
    );
    const flashBannerText =
      req.body && req.body.flashBannerText
        ? String(req.body.flashBannerText).trim().slice(0, 120)
        : '';
    const allowedCategory = normalizeCouponCategory(
      req.body && req.body.allowedCategory ? req.body.allowedCategory : 'all'
    );
    const firstOrderOnly = Boolean(
      req.body &&
        (req.body.firstOrderOnly === 'on' ||
          req.body.firstOrderOnly === 'true' ||
          req.body.firstOrderOnly === true)
    );

    let expiresAt = null;
    if (rawExpiresAt) {
      const parsed = new Date(rawExpiresAt);
      if (!Number.isNaN(parsed.getTime())) {
        expiresAt = parsed.toISOString();
      }
    } else if (durationHours > 0) {
      expiresAt = new Date(Date.now() + durationHours * 60 * 60 * 1000).toISOString();
    }

    if (!rawCode || rawCode.length < 3) {
      return res.redirect('/admin?error=El+c%C3%B3digo+del+cup%C3%B3n+debe+tener+al+menos+3+caracteres#cupones');
    }

    let created = false;
    await updateDB((data) => {
      if (!Array.isArray(data.coupons)) data.coupons = [];
      const exists = data.coupons.some((c) => c.code === rawCode);
      if (exists) return data;

      data.coupons.unshift({
        id: `cpn-${Date.now()}`,
        code: rawCode,
        discountType,
        discountValue,
        minPurchaseBs,
        maxUses,
        usedCount: 0,
        active: true,
        isFlash,
        expiresAt,
        flashBannerText,
        allowedCategory,
        firstOrderOnly,
        createdAt: new Date().toISOString(),
      });
      created = true;
      return data;
    });

    if (!created) {
      return res.redirect(`/admin?error=El+cup%C3%B3n+${encodeURIComponent(rawCode)}+ya+existe#cupones`);
    }

    const msg = isFlash
      ? `⚡ Cupón Relámpago ${rawCode} activado en portada con cuenta regresiva.`
      : `Cupón ${rawCode} creado exitosamente`;
    return res.redirect(`/admin?notice=${encodeURIComponent(msg)}#cupones`);
  } catch (error) {
    console.error('[ADMIN createCoupon ERROR]:', error);
    return res.redirect('/admin?error=Error+al+crear+cup%C3%B3n#cupones');
  }
}

/**
 * Activa o pausa un cupón (POST /admin/cupones/toggle)
 */
async function toggleCoupon(req, res) {
  try {
    const couponId = req.body && req.body.id ? String(req.body.id).trim() : '';
    const couponCode =
      req.body && req.body.code ? String(req.body.code).trim().toUpperCase() : '';
    await updateDB((data) => {
      if (!Array.isArray(data.coupons)) data.coupons = [];
      const c = data.coupons.find(
        (cp) =>
          (couponId && String(cp.id || '') === couponId) ||
          (couponCode && String(cp.code || '').trim().toUpperCase() === couponCode)
      );
      if (c) {
        c.active = !c.active;
      }
      return data;
    });
    return res.redirect('/admin?notice=Estado+del+cup%C3%B3n+actualizado#cupones');
  } catch (error) {
    console.error('[ADMIN toggleCoupon ERROR]:', error);
    return res.redirect('/admin?error=Error+al+actualizar+cup%C3%B3n#cupones');
  }
}

/**
 * Elimina un cupón (POST /admin/cupones/eliminar)
 */
async function deleteCoupon(req, res) {
  try {
    const couponId = req.body && req.body.id ? String(req.body.id).trim() : '';
    const couponCode =
      req.body && req.body.code ? String(req.body.code).trim().toUpperCase() : '';
    await updateDB((data) => {
      if (!Array.isArray(data.coupons)) data.coupons = [];
      data.coupons = data.coupons.filter((c) => {
        if (couponId && String(c.id || '') === couponId) return false;
        if (couponCode && String(c.code || '').trim().toUpperCase() === couponCode) return false;
        return true;
      });
      return data;
    });
    return res.redirect('/admin?notice=Cup%C3%B3n+eliminado+correctamente#cupones');
  } catch (error) {
    console.error('[ADMIN deleteCoupon ERROR]:', error);
    return res.redirect('/admin?error=Error+al+eliminar+cup%C3%B3n#cupones');
  }
}

/**
 * Fuerza la subida y sincronización inmediata a Firebase Firestore (POST /admin/cloud-sync-now)
 */
async function forceCloudSyncNow(req, res) {
  try {
    const db = await readDB();
    const saved = await writeDB(db);
    await saveDatabaseToCloud(saved, 'manual_admin_sync');
    return res.redirect(
      '/admin?notice=Todos+los+datos+fueron+guardados+en+database.json+y+en+Firestore+(listo+para+hibernaci%C3%B3n+de+Render)#respaldos'
    );
  } catch (error) {
    console.error('[ADMIN forceCloudSyncNow ERROR]:', error);
    return res.redirect('/admin?error=Error+al+sincronizar+con+Firestore#respaldos');
  }
}

/**
 * IDEA 3: Generador de Catálogo y Flyer Descargable para Estados de WhatsApp en 9:16 (GET /admin/flyer-estados)
 */
async function renderFlyerEstados(req, res) {
  try {
    const db = await readDB();
    const usdRate = Number((db.settings && db.settings.usdExchangeRate) || 12.11);
    const products = db.products || [];
    return res.render('admin/flyer', {
      title: 'Generador de Flyer para Estados de WhatsApp (9:16) · GAMERECHARGES',
      user: req.session.user,
      settings: db.settings,
      products,
      usdRate,
      formatBs,
    });
  } catch (error) {
    console.error('[ADMIN renderFlyerEstados ERROR]:', error);
    return res.redirect('/admin');
  }
}

/**
 * IDEA 7: Actualiza el stock de un producto o software (POST /admin/catalogo/actualizar-stock)
 */
async function updateProductStock(req, res) {
  try {
    const slug = req.body && req.body.slug ? String(req.body.slug).trim() : '';
    const stockCount = Math.max(0, parseInt(req.body && req.body.stockCount, 10) || 0);

    if (!slug) {
      return res.redirect('/admin#gestor-catalogo');
    }

    let prodName = '';
    await updateDB((data) => {
      const p = data.products.find((item) => item.slug === slug);
      if (p) {
        p.stockCount = stockCount;
        prodName = p.name;
      }
      return data;
    });

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `Stock de "${prodName}" actualizado a ${stockCount} unidades disponibles.`
      )}#catalogo-${slug}`
    );
  } catch (error) {
    console.error('[ADMIN updateProductStock ERROR]:', error);
    return res.redirect('/admin');
  }
}

/**
 * Consulta en tiempo real el saldo de ResellMe (GET /admin/resellme/balance)
 */
async function getResellMeLiveBalance(req, res) {
  try {
    const db = await readDB();
    const apiKey = (db.settings && db.settings.resellmeApiKey) || DEFAULT_API_KEY;
    const balance = await getResellMeBalance(apiKey);
    return res.json({ ok: true, balance });
  } catch (error) {
    return res.status(500).json({ ok: false, error: error.message });
  }
}

/**
 * Consulta el catálogo de productos de ResellMe (GET /admin/resellme/products)
 */
async function getResellMeLiveProducts(req, res) {
  try {
    const db = await readDB();
    const apiKey = (db.settings && db.settings.resellmeApiKey) || DEFAULT_API_KEY;
    const productsData = await getResellMeProducts(apiKey);
    return res.json({ ok: true, data: productsData });
  } catch (error) {
    return res.status(500).json({ ok: false, error: error.message });
  }
}

/**
 * Guarda o rota la API Key de ResellMe (POST /admin/resellme/save-key)
 */
async function saveResellMeKey(req, res) {
  try {
    const newKey = String(req.body.resellmeApiKey || '').trim();
    if (!newKey) {
      return res.redirect('/admin?error=La+API+Key+no+puede+estar+vacia#proveedor-resellme');
    }
    await updateDB((data) => {
      if (!data.settings) data.settings = {};
      data.settings.resellmeApiKey = newKey;
      return data;
    });
    return res.redirect('/admin?notice=API+Key+de+ResellMe+guardada+correctamente#proveedor-resellme');
  } catch (error) {
    console.error('[ADMIN saveResellMeKey ERROR]:', error);
    return res.redirect('/admin?error=Error+al+guardar+la+clave+API#proveedor-resellme');
  }
}

/**
 * Importa o añade un producto de ResellMe al catálogo de GAMERECHARGES (POST /admin/resellme/import-product)
 */
async function importResellMeProduct(req, res) {
  try {
    const {
      name,
      variantName,
      section,
      category,
      costEur,
      priceBs,
      priceUsd,
      stock,
      deliveryType,
      resellmeProductId,
      resellmeVariantId,
    } = req.body;

    if (!name) {
      return res.redirect('/admin?error=Nombre+de+producto+requerido#proveedor-resellme');
    }

    const db = await readDB();
    const usdRate = Number((db.settings && db.settings.usdExchangeRate) || 12.11);
    const parsedCostEur = Number(costEur || 0);
    const parsedCostBs = Number((parsedCostEur * 1.08 * usdRate).toFixed(2));
    const parsedPriceBs = Number(priceBs || (parsedCostBs * 1.4).toFixed(2));
    const parsedPriceUsd = Number(priceUsd || (parsedPriceBs / usdRate).toFixed(2));
    const parsedStock = stock !== undefined && stock !== '' && !isNaN(Number(stock)) ? Number(stock) : 50;

    const baseSlug = String(name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)+/g, '');

    const finalSlug = `rm-${baseSlug}`;

    let image = '/images/games/streaming-crunchyroll.jpg';
    const lowerName = name.toLowerCase();
    if (lowerName.includes('disney')) image = '/images/games/streaming-disney.jpg';
    else if (lowerName.includes('netflix')) image = '/images/games/streaming-netflix.jpg';
    else if (lowerName.includes('prime')) image = '/images/games/streaming-prime.jpg';
    else if (lowerName.includes('spotify')) image = '/images/games/streaming-spotify.jpg';
    else if (lowerName.includes('youtube')) image = '/images/games/streaming-youtube.jpg';
    else if (lowerName.includes('canva') || lowerName.includes('capcut')) image = '/images/games/streaming-magis.jpg';
    else if (lowerName.includes('chatgpt') || lowerName.includes('claude') || lowerName.includes('ai')) image = '/images/games/streaming-flujo.jpg';
    else if (lowerName.includes('steam')) image = '/images/games/giftcard-steam.jpg';

    await updateDB((data) => {
      let existing = data.products.find((p) => p.slug === finalSlug);
      const pkgId = `pkg-${Date.now()}`;
      const packageName = variantName ? `${name} - ${variantName}` : name;
      const gpEarned = Math.max(10, Math.floor((parsedPriceBs / 4) * 10));

      const newPackage = {
        id: pkgId,
        name: packageName,
        priceBs: parsedPriceBs,
        usdPrice: parsedPriceUsd,
        effectivePriceBs: parsedPriceBs,
        providerCostBs: parsedCostBs,
        gamerPointsEarned: gpEarned,
        stockCount: parsedStock,
        type: 'subscription',
        resellmeProductId: resellmeProductId || null,
        resellmeVariantId: resellmeVariantId || null,
        resellmeDeliveryType: deliveryType || 'keys',
      };

      if (existing) {
        if (!existing.packages) existing.packages = [];
        existing.packages.push(newPackage);
        existing.stockCount = (existing.stockCount || 0) + parsedStock;
      } else {
        data.products.push({
          id: `prod-${Date.now()}`,
          name,
          slug: finalSlug,
          category: category || 'Streaming & Software',
          categoryColor: 'amber',
          section: section || 'streaming',
          currencyName: 'Licencia / Perfil',
          status: 'operativo',
          image,
          description: `${name} provisto con entrega automática de credenciales oficiales a través de nuestro Proveedor #1 ResellMe.`,
          providerLabel: 'RESELLME OFICIAL',
          providerCostBs: parsedCostBs,
          stockCount: parsedStock,
          packages: [newPackage],
        });
      }

      return data;
    });

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `¡Producto "${name}" importado exitosamente desde ResellMe con precio ${parsedPriceBs} Bs ($${parsedPriceUsd} USD)!`
      )}#proveedor-resellme`
    );
  } catch (error) {
    console.error('[ADMIN importResellMeProduct ERROR]:', error);
    return res.redirect('/admin?error=Error+al+importar+producto+de+ResellMe#proveedor-resellme');
  }
}

/**
 * Despacha una orden con ResellMe API (POST /admin/resellme/dispatch-order)
 */
async function dispatchOrderWithResellMe(req, res) {
  try {
    const { orderCode, resellmeProductId, resellmeVariantId } = req.body;
    const db = await readDB();
    const order = (db.orders || []).find((o) => o.code === orderCode);
    if (!order) {
      return res.redirect('/admin?error=Pedido+no+encontrado#gestor-pedidos');
    }

    const apiKey = (db.settings && db.settings.resellmeApiKey) || DEFAULT_API_KEY;
    const items = [
      {
        product_id: resellmeProductId,
        variant_id: resellmeVariantId || undefined,
        quantity: 1,
      },
    ];

    const apiRes = await createResellMeOrder(items, apiKey);
    if (!apiRes.ok) {
      return res.redirect(
        `/admin?error=${encodeURIComponent(
          `Error en ResellMe: ${apiRes.error || 'Saldo insuficiente (402) o sin stock (409) en ResellMe'}`
        )}#gestor-pedidos`
      );
    }

    let deliveredKeys = [];
    if (apiRes.data && apiRes.data.items) {
      for (const it of apiRes.data.items) {
        if (Array.isArray(it.keys)) deliveredKeys.push(...it.keys);
      }
    }

    await updateDB((data) => {
      const o = data.orders.find((item) => item.code === orderCode);
      if (o) {
        o.status = 'entregado';
        o.resellmeOrderId = apiRes.data.order_id || null;
        o.resellmeKeys = deliveredKeys;
        o.deliveredAt = new Date().toISOString();
        if (deliveredKeys.length > 0) {
          o.receiptReference = `Entregado por ResellMe: ${deliveredKeys.join(' | ')}`;
        }
      }
      return data;
    });

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `¡Pedido ${orderCode} despachado exitosamente con ResellMe! Credenciales: ${deliveredKeys.join(', ') || 'Orden procesada'}`
      )}#gestor-pedidos`
    );
  } catch (error) {
    console.error('[ADMIN dispatchOrderWithResellMe ERROR]:', error);
    return res.redirect('/admin?error=Error+al+despachar+orden+con+ResellMe#gestor-pedidos');
  }
}

/**
 * Endpoint en vivo para alerta sonora de nuevos pedidos manuales en /admin (Idea 10)
 * GET /admin/api/pending-orders-check
 */
async function checkPendingOrders(req, res) {
  try {
    const db = await readDB();
    const pending = (db.orders || []).filter((o) => o.status !== 'entregado' && !o.isTestNotification);
    const latest = pending[0] || null;
    return res.json({
      ok: true,
      pendingCount: pending.length,
      latestOrder: latest
        ? {
            id: latest.id,
            code: latest.code,
            userNick: latest.userNick || 'Cliente',
            gameName: latest.gameName || 'Producto',
            packageName: latest.packageName || 'Paquete',
            amountBs: Number(latest.amountBs || 0),
            paymentMethod: latest.paymentMethod || 'qr',
            createdAt: latest.createdAt,
          }
        : null,
    });
  } catch (error) {
    return res.status(500).json({ ok: false, pendingCount: 0 });
  }
}

/**
 * Agrega una captura real de WhatsApp / Discord a Referencias de Clientes (Idea 3)
 * POST /admin/referencias-chat/agregar
 */
async function addChatReference(req, res) {
  try {
    const clientNick = req.body && req.body.clientNick ? String(req.body.clientNick).trim() : '';
    const productName = req.body && req.body.productName ? String(req.body.productName).trim() : '';
    const planModalidad = req.body && req.body.planModalidad ? String(req.body.planModalidad).trim() : '';
    const amountBsRaw = req.body && req.body.amountBs ? Number(req.body.amountBs) : 0;
    const paymentMethodLabel =
      req.body && req.body.paymentMethodLabel ? String(req.body.paymentMethodLabel).trim() : '';
    const deliverySpeedLabel =
      req.body && req.body.deliverySpeedLabel ? String(req.body.deliverySpeedLabel).trim() : '';
    const warrantyLabel = req.body && req.body.warrantyLabel ? String(req.body.warrantyLabel).trim() : '';
    const channel = req.body && req.body.channel ? String(req.body.channel).trim() : 'WhatsApp';
    const caption = req.body && req.body.caption ? String(req.body.caption).trim() : '';
    const imageUrl = req.body && req.body.imageUrl ? String(req.body.imageUrl).trim() : '';

    if (!imageUrl || !productName) {
      return res.redirect(
        '/admin?error=Sube+o+pega+la+captura+real+de+chat+y+escribe+el+producto+entregado#referencias-chat'
      );
    }

    let createdRef = null;
    let currentSettings = {};

    await updateDB((data) => {
      if (!Array.isArray(data.chatReferences)) {
        data.chatReferences = [];
      }
      currentSettings = data.settings || {};
      const randCode = Math.floor(1000 + Math.random() * 9000);
      createdRef = {
        id: `chatref-${Date.now()}`,
        ticketCode: `#PRF-${randCode}`,
        clientNick: clientNick || 'Cliente Verificado',
        productName,
        planModalidad: planModalidad || null,
        amountBs: Number.isFinite(amountBsRaw) && amountBsRaw > 0 ? Number(amountBsRaw.toFixed(2)) : null,
        paymentMethodLabel: paymentMethodLabel || '📱 Pago por QR Simple Bolivia / Yape',
        deliverySpeedLabel: deliverySpeedLabel || '⚡ Entrega Inmediata (< 3 min)',
        warrantyLabel: warrantyLabel || '🛡️ Garantía Total Activa · Soporte 24/7',
        channel: channel === 'Discord' ? 'Discord' : 'WhatsApp',
        caption: caption || `Entrega confirmada por ${channel}`,
        imageUrl,
        createdAt: new Date().toISOString(),
      };
      data.chatReferences.unshift(createdRef);
      return data;
    });

    if (createdRef) {
      sendDiscordChatReferenceProofEmbed(createdRef, currentSettings).catch(() => {});
    }

    return res.redirect(
      '/admin?notice=Captura+real+de+chat+publicada+en+%2Fproofs+y+enviada+con+ficha+completa+al+Webhook+de+Compras+en+Discord#referencias-chat'
    );
  } catch (error) {
    console.error('[ADMIN addChatReference ERROR]:', error);
    return res.redirect('/admin?error=Error+al+guardar+la+referencia+de+chat#referencias-chat');
  }
}

/**
 * Elimina una captura de chat de Referencias de Clientes (POST /admin/referencias-chat/eliminar)
 */
async function deleteChatReference(req, res) {
  try {
    const refId = req.body && req.body.refId ? String(req.body.refId).trim() : '';
    if (!refId) return res.redirect('/admin#referencias-chat');

    await updateDB((data) => {
      if (Array.isArray(data.chatReferences)) {
        data.chatReferences = data.chatReferences.filter((r) => r.id !== refId);
      }
      return data;
    });

    return res.redirect('/admin?notice=Captura+de+chat+eliminada#referencias-chat');
  } catch (error) {
    console.error('[ADMIN deleteChatReference ERROR]:', error);
    return res.redirect('/admin#referencias-chat');
  }
}

/**
 * Marca una cita de cotización como atendida (POST /admin/citas/atender)
 */
async function completeQuoteAppointment(req, res) {
  try {
    const quoteId =
      req.body && (req.body.quoteId || req.body.appointmentId)
        ? String(req.body.quoteId || req.body.appointmentId).trim()
        : '';
    if (!quoteId) return res.redirect('/admin#citas-cotizacion');

    await updateDB((data) => {
      if (data.settings) data.settings.lastAdminSeenAt = new Date().toISOString();
      if (Array.isArray(data.quoteAppointments)) {
        const q = data.quoteAppointments.find((item) => item.id === quoteId);
        if (q) {
          q.status = q.status === 'atendida' ? 'pendiente' : 'atendida';
          q.attendedAt = new Date().toISOString();
        }
      }
      return data;
    });

    return res.redirect('/admin?notice=Estado+de+cita+de+cotizaci%C3%B3n+actualizado#citas-cotizacion');
  } catch (error) {
    console.error('[ADMIN completeQuoteAppointment ERROR]:', error);
    return res.redirect('/admin#citas-cotizacion');
  }
}

/**
 * Elimina una cita de cotización (POST /admin/citas/eliminar)
 */
async function deleteQuoteAppointment(req, res) {
  try {
    const quoteId =
      req.body && (req.body.quoteId || req.body.appointmentId)
        ? String(req.body.quoteId || req.body.appointmentId).trim()
        : '';
    if (!quoteId) return res.redirect('/admin#citas-cotizacion');

    await updateDB((data) => {
      if (Array.isArray(data.quoteAppointments)) {
        data.quoteAppointments = data.quoteAppointments.filter((item) => item.id !== quoteId);
      }
      return data;
    });

    return res.redirect('/admin?notice=Cita+de+cotizaci%C3%B3n+eliminada#citas-cotizacion');
  } catch (error) {
    console.error('[ADMIN deleteQuoteAppointment ERROR]:', error);
    return res.redirect('/admin#citas-cotizacion');
  }
}

/**
 * Idea 3 & Idea 8: Actualiza desde el Admin el Aviso de Estado de Bancos Hoy en Bolivia y la Bitácora de Reposiciones del Día (POST /admin/actualizar-bitacora-bancos)
 */
async function updateBankAndRestockLog(req, res) {
  try {
    const bankStatusNotice =
      req.body && req.body.bankStatusNotice !== undefined
        ? String(req.body.bankStatusNotice).trim()
        : '';
    const bankStatusLevel =
      req.body && req.body.bankStatusLevel === 'warning' ? 'warning' : 'normal';
    const dailyRestockLog =
      req.body && req.body.dailyRestockLog !== undefined
        ? String(req.body.dailyRestockLog).trim()
        : '';

    await updateDB((data) => {
      if (!data.settings) data.settings = {};
      data.settings.lastAdminSeenAt = new Date().toISOString();
      if (bankStatusNotice) {
        data.settings.bankStatusNotice = bankStatusNotice;
      }
      data.settings.bankStatusLevel = bankStatusLevel;
      if (dailyRestockLog) {
        data.settings.dailyRestockLog = dailyRestockLog;
        data.settings.dailyRestockUpdatedAt = new Date().toISOString();
      }
      if (req.body && req.body.resellerStockNotice !== undefined) {
        data.settings.resellerStockNotice = String(req.body.resellerStockNotice).trim();
      }
      if (req.body && req.body.specialEventNotice !== undefined) {
        data.settings.specialEventNotice = String(req.body.specialEventNotice).trim();
      }
      return data;
    });

    return res.redirect(
      '/admin?notice=Aviso+de+Bancos%2C+Lote+Mayorista+y+Bit%C3%A1cora+de+Reposiciones+actualizados+correctamente#bitacora-bancos'
    );
  } catch (error) {
    console.error('[ADMIN updateBankAndRestockLog ERROR]:', error);
    return res.redirect('/admin#bitacora-bancos');
  }
}

/**
 * BLOQUE A (#1) & BLOQUE B (#16, #17): Convierte a un usuario en Revendedor Oficial (`reseller`),
 * Admin Secundario (`subadmin`) con permisos por checkboxes, o Usuario normal (`POST /admin/cambiar-rol-usuario`).
 */
async function updateUserRoleAndPermissions(req, res) {
  try {
    if (!req.adminAccess || !req.adminAccess.isSuperAdmin) {
      return res.redirect('/admin?error=Solo+el+SuperAdmin+Jhoel+puede+modificar+roles+y+permisos#gestor-roles');
    }

    const targetEmail = req.body && req.body.email ? String(req.body.email).trim().toLowerCase() : '';
    const newRole = req.body && req.body.role ? String(req.body.role).trim() : 'user';
    if (!targetEmail) {
      return res.redirect('/admin?error=Selecciona+un+usuario#gestor-roles');
    }

    // Idea 96: Respaldo automático local antes de cambio crítico de roles
    await createBackup().catch(() => {});

    let updatedNick = '';
    await updateDB((data) => {
      const u = (data.users || []).find(
        (usr) => usr.email && usr.email.toLowerCase() === targetEmail
      );
      if (!u) return data;

      updatedNick = u.nick || u.email;
      if (newRole === 'reseller') {
        u.role = 'reseller';
        u.isReseller = true;
        u.isSubadmin = false;
      } else if (newRole === 'subadmin') {
        u.role = 'subadmin';
        u.isSubadmin = true;
        u.isReseller = false;
        u.adminPermissions = {
          canApproveOrders: req.body.canApproveOrders === 'on' || req.body.canApproveOrders === 'true',
          canEditStock: req.body.canEditStock === 'on' || req.body.canEditStock === 'true',
          canViewFinancials: req.body.canViewFinancials === 'on' || req.body.canViewFinancials === 'true',
          canEditPrices: req.body.canEditPrices === 'on' || req.body.canEditPrices === 'true',
          canManageWallets: req.body.canManageWallets === 'on' || req.body.canManageWallets === 'true',
        };
      } else if (newRole === 'admin') {
        u.role = 'admin';
        u.isSubadmin = false;
      } else {
        u.role = 'user';
        u.isReseller = false;
        u.isSubadmin = false;
      }

      if (!Array.isArray(data.adminAuditLogs)) data.adminAuditLogs = [];
      data.adminAuditLogs.unshift(
        createAuditLogEntry(
          req.session ? req.session.user : null,
          'CAMBIO_ROL_PERMISOS',
          `Asignó rol "${newRole.toUpperCase()}" al usuario ${updatedNick} (${targetEmail})`
        )
      );
      return data;
    });

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `Rol y permisos de ${updatedNick || targetEmail} actualizados a "${newRole.toUpperCase()}".`
      )}#gestor-roles`
    );
  } catch (error) {
    console.error('[ADMIN updateUserRoleAndPermissions ERROR]:', error);
    return res.redirect('/admin#gestor-roles');
  }
}

/**
 * BLOQUE B (#24): Botón de Pánico "Bloquear Admins Secundarios" (`POST /admin/toggle-bloqueo-subadmins`)
 */
async function toggleLockSubadmins(req, res) {
  try {
    if (!req.adminAccess || !req.adminAccess.isSuperAdmin) {
      return res.redirect('/admin?error=Acci%C3%B3n+exclusiva+de+SuperAdmin#gestor-roles');
    }

    let lockedState = false;
    await updateDB((data) => {
      if (!data.settings) data.settings = {};
      data.settings.subadminsLocked = !data.settings.subadminsLocked;
      lockedState = data.settings.subadminsLocked;
      if (!Array.isArray(data.adminAuditLogs)) data.adminAuditLogs = [];
      data.adminAuditLogs.unshift(
        createAuditLogEntry(
          req.session ? req.session.user : null,
          'BOTON_PANICO_SUBADMINS',
          lockedState
            ? 'Activó bloqueo inmediato de todos los Admins Secundarios'
            : 'Desbloqueó el acceso de Admins Secundarios'
        )
      );
      return data;
    });

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        lockedState
          ? '🚨 BOTÓN DE PÁNICO ACTIVADO: Todos los Admins Secundarios han sido pausados al instante.'
          : '🟢 Acceso de Admins Secundarios reactivado.'
      )}#gestor-roles`
    );
  } catch (error) {
    console.error('[ADMIN toggleLockSubadmins ERROR]:', error);
    return res.redirect('/admin#gestor-roles');
  }
}

/**
 * BLOQUE B (#20): Selector en 1 clic de "Quién está en Caja ahora mismo" (`POST /admin/cambiar-turno-rapido`)
 */
async function quickSwitchCashierShift(req, res) {
  try {
    const rawInput =
      req.body && (req.body.shiftPreset || req.body.shiftOption)
        ? String(req.body.shiftPreset || req.body.shiftOption).trim()
        : 'jhoel';
    const normalized = rawInput.toLowerCase();
    const isClosed =
      normalized === 'cerrado' ||
      normalized === 'closed' ||
      normalized === 'descanso' ||
      normalized === 'off';

    let targetCashier = 'Jhoel';
    let targetAvgTime = '4 min';
    if (!isClosed) {
      if (normalized.includes('shirley')) {
        targetCashier = 'Shirley';
        targetAvgTime = '5 min';
      } else if (normalized === 'jhoel') {
        targetCashier = 'Jhoel';
        targetAvgTime = '4 min';
      } else {
        targetCashier = rawInput;
      }
    }

    await updateDB((data) => {
      if (!data.settings) data.settings = {};
      data.settings.lastAdminSeenAt = new Date().toISOString();
      if (isClosed) {
        data.settings.adminOnline = false;
        data.settings.storeShiftStatus = 'closed';
      } else {
        data.settings.adminOnline = true;
        data.settings.storeShiftStatus = 'open';
        data.settings.cashierName = targetCashier;
        data.settings.cashierAvgTime = targetAvgTime;
      }
      if (!Array.isArray(data.adminAuditLogs)) data.adminAuditLogs = [];
      data.adminAuditLogs.unshift(
        createAuditLogEntry(
          req.session ? req.session.user : null,
          'CAMBIO_TURNO_CAJA',
          isClosed
            ? 'Marcó Caja Cerrada / En Descanso'
            : `Activó Turno en Caja: ${targetCashier} (${targetAvgTime})`
        )
      );
      return data;
    });

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        isClosed
          ? '🌙 Caja marcada en Descanso / Cerrada temporalmente.'
          : `🟢 Turno en Caja cambiado a: ${targetCashier} (${targetAvgTime})`
      )}`
    );
  } catch (error) {
    console.error('[ADMIN quickSwitchCashierShift ERROR]:', error);
    return res.redirect('/admin');
  }
}

/**
 * BLOQUE B (#25) + BLOQUE F (#83): Asignación de Pedido ("🙋‍♂️ Yo lo atiendo")
 * y cambio a estado intermedio `verificando` (`🔵 Verificando tu QR en Caja`) (`POST /admin/tomar-pedido`)
 */
async function takeOrderInQueue(req, res) {
  try {
    const orderId = req.body && req.body.orderId ? String(req.body.orderId).trim() : '';
    if (!orderId) return res.redirect('/admin#gestor-pedidos');

    const adminNick = (req.session && req.session.user && req.session.user.nick) || 'Jhoel';
    let orderCode = '';

    await updateDB((data) => {
      const order = (data.orders || []).find((o) => o.id === orderId || o.code === orderId);
      if (order && order.status !== 'entregado') {
        order.takenBy = adminNick;
        order.takenAt = new Date().toISOString();
        order.status = 'verificando'; // Idea 83: Estado en tiempo real "Verificando QR en Caja"
        orderCode = order.code;
        if (!Array.isArray(data.adminAuditLogs)) data.adminAuditLogs = [];
        data.adminAuditLogs.unshift(
          createAuditLogEntry(
            req.session ? req.session.user : null,
            'TOMAR_PEDIDO',
            `Tomó el pedido ${order.code} (Estado: 🔵 Verificando QR en Caja)`
          )
        );
      }
      return data;
    });

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `🙋‍♂️ Pedido ${orderCode} asignado a ${adminNick} y marcado como "🔵 Verificando tu QR en Caja".`
      )}#gestor-pedidos`
    );
  } catch (error) {
    console.error('[ADMIN takeOrderInQueue ERROR]:', error);
    return res.redirect('/admin#gestor-pedidos');
  }
}

/**
 * BLOQUE B (#26): Notas Internas entre Admins en cada Pedido (`POST /admin/nota-interna-pedido`)
 */
async function saveInternalOrderNote(req, res) {
  try {
    const orderId = req.body && req.body.orderId ? String(req.body.orderId).trim() : '';
    const internalAdminNote =
      req.body && req.body.internalAdminNote !== undefined
        ? String(req.body.internalAdminNote).trim()
        : '';
    if (!orderId) return res.redirect('/admin#gestor-pedidos');

    const adminNick = (req.session && req.session.user && req.session.user.nick) || 'Jhoel';
    await updateDB((data) => {
      const order = (data.orders || []).find((o) => o.id === orderId || o.code === orderId);
      if (order) {
        order.internalAdminNote = internalAdminNote;
        order.internalAdminNoteBy = adminNick;
        order.internalAdminNoteAt = new Date().toISOString();
      }
      return data;
    });

    return res.redirect('/admin?notice=Nota+interna+de+Caja+guardada+en+el+pedido#gestor-pedidos');
  } catch (error) {
    console.error('[ADMIN saveInternalOrderNote ERROR]:', error);
    return res.redirect('/admin#gestor-pedidos');
  }
}

/**
 * BLOQUE D (#51): Historial de Reemplazos por Garantía en el pedido (`POST /admin/registrar-reemplazo-garantia`)
 */
async function registerWarrantyReplacement(req, res) {
  try {
    const orderId = req.body && req.body.orderId ? String(req.body.orderId).trim() : '';
    const newCredentials =
      req.body && req.body.newCredentials ? String(req.body.newCredentials).trim() : '';
    const replacementReason =
      req.body && req.body.replacementReason ? String(req.body.replacementReason).trim() : 'Reemplazo por garantía';
    if (!orderId || !newCredentials) {
      return res.redirect('/admin?error=Ingresa+las+nuevas+credenciales+de+reemplazo#gestor-pedidos');
    }

    const adminNick = (req.session && req.session.user && req.session.user.nick) || 'Jhoel';
    let targetCode = '';

    await updateDB((data) => {
      const order = (data.orders || []).find((o) => o.id === orderId || o.code === orderId);
      if (order) {
        if (!Array.isArray(order.warrantyReplacements)) {
          order.warrantyReplacements = [];
        }
        order.warrantyReplacements.unshift({
          id: `rep-${Date.now()}`,
          replacedAt: new Date().toISOString(),
          replacedBy: adminNick,
          previousCredentials: order.deliveredCredentials || '',
          newCredentials,
          reason: replacementReason,
        });
        order.deliveredCredentials = newCredentials;
        targetCode = order.code;
        if (!Array.isArray(data.adminAuditLogs)) data.adminAuditLogs = [];
        data.adminAuditLogs.unshift(
          createAuditLogEntry(
            req.session ? req.session.user : null,
            'REEMPLAZO_GARANTIA',
            `Registró reemplazo de garantía en orden ${order.code}: ${replacementReason}`
          )
        );
      }
      return data;
    });

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `🛡️ Reemplazo por garantía registrado en ${targetCode} y credenciales actualizadas para el cliente.`
      )}#gestor-pedidos`
    );
  } catch (error) {
    console.error('[ADMIN registerWarrantyReplacement ERROR]:', error);
    return res.redirect('/admin#gestor-pedidos');
  }
}

/**
 * BLOQUE D (#46): Agrega una Cuenta Madre o Cuenta Completa / Perfil a la Bóveda de Streaming (`POST /admin/boveda/agregar-cuenta`)
 */
async function addStreamingVaultAccount(req, res) {
  try {
    const {
      platform,
      serviceName,
      customPlatform,
      accountAlias,
      specificProfileNumber,
      adminOtpPortalUrl,
      costBs,
      salePriceBs,
      email,
      password,
      providerName,
      totalProfiles,
      accountMode,
      durationDays,
      providerWarrantyDays,
      expiresAt,
      assignedUserNick,
      pin,
    } = req.body || {};

    if (!email || !password) {
      return res.redirect('/admin?error=Ingresa+el+correo+y+la+clave+de+la+cuenta#boveda-streaming');
    }

    const newVaultAcc = createStreamingVaultAccount({
      platform: platform || serviceName,
      serviceName: serviceName || platform,
      customPlatform,
      accountAlias,
      specificProfileNumber,
      adminOtpPortalUrl,
      costBs,
      salePriceBs,
      email,
      password,
      providerName,
      providerWarrantyDays,
      totalProfiles: totalProfiles || accountMode,
      accountMode,
      durationDays,
      expiresAt,
      assignedUserNick,
      pin,
    });

    await updateDB((data) => {
      if (!Array.isArray(data.streamingVault)) data.streamingVault = [];
      data.streamingVault.unshift(newVaultAcc);

      // #39: Registrar lote en el historial de precios de compra de proveedores (conservando costo histórico fijo)
      recordProviderPurchaseBatch(data, {
        platform: newVaultAcc.platform,
        serviceName: newVaultAcc.platform,
        accountAlias: newVaultAcc.accountAlias || '',
        planName: newVaultAcc.accountModeLabel,
        providerName: newVaultAcc.providerName || 'Nuevo Proveedor (TokoPro)',
        baseEur: req.body && req.body.baseEur !== undefined ? req.body.baseEur : 0,
        cardFeeEur:
          data.settings && data.settings.providerCardFeeEur !== undefined
            ? data.settings.providerCardFeeEur
            : 0.99,
        euroRateBs: (data.settings && data.settings.euroExchangeRateBs) || 13.6,
        costBs: newVaultAcc.costBs,
        totalCostBs: newVaultAcc.costBs,
        unitsBought: 1,
        email: newVaultAcc.email,
        accountEmail: newVaultAcc.email,
        note: newVaultAcc.accountAlias || '',
      });

      if (!Array.isArray(data.adminAuditLogs)) data.adminAuditLogs = [];
      data.adminAuditLogs.unshift(
        createAuditLogEntry(
          req.session ? req.session.user : null,
          'BOVEDA_AGREGAR_CUENTA',
          `Agregó en Bóveda: ${newVaultAcc.platform}${newVaultAcc.accountAlias ? ` (${newVaultAcc.accountAlias})` : ''} (${newVaultAcc.email}) · ${newVaultAcc.accountModeLabel}`
        )
      );
      return data;
    });

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `🔐 Cuenta ${newVaultAcc.platform}${newVaultAcc.accountAlias ? ` (${newVaultAcc.accountAlias})` : ''} (${newVaultAcc.email}) guardada en Bóveda como ${newVaultAcc.accountModeLabel}.`
      )}#boveda-streaming`
    );
  } catch (error) {
    console.error('[ADMIN addStreamingVaultAccount ERROR]:', error);
    return res.redirect('/admin#boveda-streaming');
  }
}

/**
 * Actualiza los datos o modalidad (Cuenta Completa / 1 Perfil / 2-5 Perfiles) de una cuenta en la Bóveda (`POST /admin/boveda/actualizar-cuenta`)
 */
async function updateStreamingVaultAccount(req, res) {
  try {
    const {
      vaultId,
      platform,
      customPlatform,
      accountAlias,
      providerName,
      providerWarrantyDays,
      specificProfileNumber,
      adminOtpPortalUrl,
      costBs,
      salePriceBs,
      email,
      password,
      historyNote,
      expiresAt,
      totalProfiles,
    } = req.body || {};
    if (!vaultId) {
      return res.redirect('/admin#boveda-streaming');
    }

    await updateDB((data) => {
      if (!Array.isArray(data.streamingVault)) data.streamingVault = [];
      const idx = data.streamingVault.findIndex((v) => v.id === vaultId);
      if (idx === -1) return data;

      const current = data.streamingVault[idx];
      const prevEmail = current.email || '';
      const prevPassword = current.password || '';
      const nextPlatformRaw =
        platform === 'otra' && customPlatform
          ? customPlatform
          : platform || current.platform || current.serviceName || 'Spotify Premium';
      const nextPlatform = String(nextPlatformRaw).trim() || 'Spotify Premium';

      current.platform = nextPlatform;
      current.serviceName = nextPlatform;
      if (accountAlias !== undefined) current.accountAlias = String(accountAlias || '').trim();
      if (providerName !== undefined && String(providerName).trim() !== '') {
        current.providerName = String(providerName).trim();
      }
      if (providerWarrantyDays !== undefined && String(providerWarrantyDays).trim() !== '') {
        const wDays = parseInt(providerWarrantyDays, 10);
        if (Number.isFinite(wDays) && wDays > 0) {
          current.providerWarrantyDays = wDays;
        }
      }
      if (costBs !== undefined && String(costBs).trim() !== '') {
        const parsedCost = Number(String(costBs).replace(',', '.'));
        if (Number.isFinite(parsedCost) && parsedCost >= 0) current.costBs = Number(parsedCost.toFixed(2));
      }
      if (salePriceBs !== undefined && String(salePriceBs).trim() !== '') {
        const parsedSale = Number(String(salePriceBs).replace(',', '.'));
        if (Number.isFinite(parsedSale) && parsedSale > 0) current.defaultSalePriceBs = Number(parsedSale.toFixed(2));
      }
      if (specificProfileNumber !== undefined) {
        const pNum = parseInt(specificProfileNumber, 10);
        current.specificProfileNumber = pNum >= 1 && pNum <= 5 ? pNum : null;
      }
      if (adminOtpPortalUrl !== undefined) {
        current.adminOtpPortalUrl = String(adminOtpPortalUrl || '').trim();
      } else if (/netflix/i.test(nextPlatform) && !current.adminOtpPortalUrl) {
        current.adminOtpPortalUrl = 'https://taikhoan24h.vn';
      }
      if (email && String(email).trim()) current.email = String(email).trim();
      if (password && String(password).trim()) current.password = String(password).trim();

      // #4: Registrar cambio de contraseña / correo o nota en el historial interno de la cuenta
      const passwordChanged = prevPassword && current.password && prevPassword !== current.password;
      const emailChanged = prevEmail && current.email && prevEmail !== current.email;
      const cleanNote = String(historyNote || '').trim();
      if (passwordChanged || emailChanged || cleanNote) {
        const autoNoteParts = [];
        if (passwordChanged) autoNoteParts.push(`Clave cambiada (${prevPassword} → ${current.password})`);
        if (emailChanged) autoNoteParts.push(`Correo cambiado (${prevEmail} → ${current.email})`);
        if (cleanNote) autoNoteParts.push(cleanNote);
        appendVaultAccountHistoryLog(current, {
          type: passwordChanged || emailChanged ? 'cambio_clave' : 'nota',
          previousPassword: passwordChanged ? prevPassword : null,
          newPassword: passwordChanged ? current.password : null,
          note: autoNoteParts.join(' · '),
        });
      }

      // Sincronizar automáticamente Correo y Contraseña con Control de Vencimientos si cambiaron
      if ((passwordChanged || emailChanged) && Array.isArray(data.manualRenewals)) {
        for (const r of data.manualRenewals) {
          if (!r) continue;
          const matchesVault = r.vaultId === current.id;
          const matchesPrevEmail =
            prevEmail && String(r.accountDetails || '').toLowerCase().includes(prevEmail.toLowerCase());
          if (matchesVault || matchesPrevEmail) {
            const isFull =
              Boolean(r.isFullAccount) ||
              /spotify|youtube|canva|capcut|chatgpt|office|autodesk/i.test(String(r.productName || current.platform || ''));
            const modalityLabel = isFull
              ? `Cuenta Completa (${r.productName || current.platform || 'Streaming'})`
              : `Perfil ${r.slotNumber || 1}`;
            r.accountDetails = `Correo: ${current.email} | Contraseña: ${current.password} | Modalidad: ${modalityLabel}`;
          }
        }
      }

      if (expiresAt && String(expiresAt).trim()) {
        const parsedExp = new Date(String(expiresAt).trim());
        if (!Number.isNaN(parsedExp.getTime())) {
          current.expiresAt = parsedExp.toISOString();
        }
      }

      if (totalProfiles) {
        const rebuilt = createStreamingVaultAccount({
          platform: current.platform,
          accountAlias: current.accountAlias,
          specificProfileNumber: current.specificProfileNumber,
          adminOtpPortalUrl: current.adminOtpPortalUrl,
          costBs: current.costBs,
          salePriceBs: current.defaultSalePriceBs,
          email: current.email,
          password: current.password,
          providerName: current.providerName,
          totalProfiles,
          expiresAt: current.expiresAt,
        });
        current.accountMode = rebuilt.accountMode;
        current.accountModeLabel = rebuilt.accountModeLabel;
        current.totalProfiles = rebuilt.totalProfiles;

        const oldProfiles = Array.isArray(current.profiles) ? current.profiles : [];
        current.profiles = rebuilt.profiles.map((newSlot, i) => {
          const prev = oldProfiles[i];
          if (prev && prev.status === 'ocupado') {
            return {
              ...newSlot,
              status: 'ocupado',
              assignedOrderCode: prev.assignedOrderCode || null,
              assignedUserNick: prev.assignedUserNick || prev.clientNick || 'Ocupado',
              assignedWhatsapp: prev.assignedWhatsapp || null,
              assignedAt: prev.assignedAt || new Date().toISOString(),
            };
          }
          return newSlot;
        });
      }

      return data;
    });

    return res.redirect('/admin?notice=Cuenta+de+B%C3%B3veda+actualizada+y+guardada#boveda-streaming');
  } catch (error) {
    console.error('[ADMIN updateStreamingVaultAccount ERROR]:', error);
    return res.redirect('/admin#boveda-streaming');
  }
}

/**
 * BLOQUE D (#46): Libera o asigna un perfil / cuenta completa en la Bóveda (`POST /admin/boveda/liberar-perfil`)
 */
async function toggleVaultProfileStatus(req, res) {
  try {
    const { vaultId, slotNumber, assignedUserNick, pin } = req.body || {};
    const slotNum = parseInt(slotNumber, 10) || 1;
    await updateDB((data) => {
      const acc = (data.streamingVault || []).find((v) => v.id === vaultId);
      if (acc && Array.isArray(acc.profiles)) {
        const prof = acc.profiles.find((p) => p.slotNumber === slotNum);
        if (prof) {
          if (pin !== undefined && String(pin).trim()) {
            prof.pin = String(pin).trim();
          }
          if (prof.status === 'ocupado') {
            prof.status = 'libre';
            prof.assignedOrderCode = null;
            prof.assignedUserNick = null;
            prof.clientNick = null;
            prof.assignedWhatsapp = null;
          } else {
            prof.status = 'ocupado';
            const nick = String(assignedUserNick || '').trim() || 'Asignado en Caja';
            prof.assignedUserNick = nick;
            prof.clientNick = nick;
            prof.assignedAt = new Date().toISOString();
          }
        }
      }
      return data;
    });
    return res.redirect('/admin?notice=Estado+de+la+cuenta/perfil+en+B%C3%B3veda+actualizado#boveda-streaming');
  } catch (error) {
    console.error('[ADMIN toggleVaultProfileStatus ERROR]:', error);
    return res.redirect('/admin#boveda-streaming');
  }
}

/**
 * BLOQUE D (#46): Elimina una Cuenta Madre de la Bóveda (`POST /admin/boveda/eliminar-cuenta`)
 */
async function deleteStreamingVaultAccount(req, res) {
  try {
    const vaultId = req.body && req.body.vaultId ? String(req.body.vaultId).trim() : '';
    await updateDB((data) => {
      if (Array.isArray(data.streamingVault)) {
        data.streamingVault = data.streamingVault.filter((v) => v.id !== vaultId);
      }
      return data;
    });
    return res.redirect('/admin?notice=Cuenta+madre+eliminada+de+la+B%C3%B3veda#boveda-streaming');
  } catch (error) {
    console.error('[ADMIN deleteStreamingVaultAccount ERROR]:', error);
    return res.redirect('/admin#boveda-streaming');
  }
}

/**
 * BLOQUE C (#32): Responde a una pregunta real de cliente desde `/admin` con la firma de Jhoel (`POST /admin/responder-pregunta`)
 */
async function answerCustomerQuestion(req, res) {
  try {
    const questionId = req.body && req.body.questionId ? String(req.body.questionId).trim() : '';
    const answerText = req.body && req.body.answerText ? String(req.body.answerText).trim() : '';
    if (!questionId || !answerText) {
      return res.redirect('/admin?error=Escribe+la+respuesta+para+el+cliente#preguntas-clientes');
    }

    const adminNick = (req.session && req.session.user && req.session.user.nick) || 'Jhoel';
    await updateDB((data) => {
      if (!Array.isArray(data.customerQuestions)) data.customerQuestions = [];
      const q = data.customerQuestions.find((item) => item.id === questionId);
      if (q) {
        q.answerText = answerText;
        q.answeredBy = adminNick;
        q.answeredAt = new Date().toISOString();
        q.status = 'respondida';
      }
      return data;
    });

    return res.redirect('/admin?notice=Respuesta+publicada+con+tu+firma+de+Caja#preguntas-clientes');
  } catch (error) {
    console.error('[ADMIN answerCustomerQuestion ERROR]:', error);
    return res.redirect('/admin#preguntas-clientes');
  }
}

/**
 * BLOQUE F: Agrega manualmente un producto vendido por WhatsApp / Externo al Gestor de Vencimientos (`POST /admin/vencimientos/agregar`)
 * - Permite elegir si el producto se da Mensual (30d), Anual (365d) o Por 2 Años (730d).
 * - Permite elegir si "Ya se hizo el pago" (`pagado`) o "Aún falta pagar" (`pendiente`).
 * - Si faltan <= 4 días para vencer (o si se marca enviar aviso ahora), manda alerta automática al Webhook de Pedidos de Discord.
 */
async function addManualRenewal(req, res) {
  try {
    const {
      customerName,
      whatsapp,
      productName,
      accountDetails,
      vaultSelection,
      billingCycle,
      paymentStatus,
      customerPaymentMethod,
      soldByType,
      resellerName,
      resellerCommissionBs,
      resellerCommissionPaymentMethod,
      resellerCommissionStatus,
      expiresAtDate,
      profilesCount,
      salePriceBs,
      costBs,
      sendWebhookNow,
    } = req.body || {};

    if (!customerName || !productName) {
      return res.redirect(
        '/admin?error=Ingresa+el+nombre+de+la+persona+y+el+producto+para+agregar+a+vencimientos#control-renovaciones'
      );
    }

    let finalAccountDetails = String(accountDetails || '').trim();
    let parsedVaultId = null;
    let parsedSlotNumber = null;

    if (vaultSelection && String(vaultSelection).includes('::')) {
      const [vId, sNum] = String(vaultSelection).split('::');
      parsedVaultId = vId;
      parsedSlotNumber = parseInt(sNum, 10);
    }

    let createdEntry = null;
    let currentSettings = {};

    await updateDB((data) => {
      if (!Array.isArray(data.manualRenewals)) data.manualRenewals = [];
      if (!Array.isArray(data.manualCommissions)) data.manualCommissions = [];
      currentSettings = data.settings || {};

      if (parsedVaultId && parsedSlotNumber && Array.isArray(data.streamingVault)) {
        const vaultAcc = data.streamingVault.find((v) => v.id === parsedVaultId);
        if (vaultAcc && Array.isArray(vaultAcc.profiles)) {
          const prof = vaultAcc.profiles.find((p) => p.slotNumber === parsedSlotNumber);
          if (prof) {
            prof.status = 'ocupado';
            prof.assignedOrderCode = 'WHATSAPP';
            prof.assignedUserNick = String(customerName).trim();
            prof.assignedWhatsapp = String(whatsapp || '').trim();
            prof.assignedAt = new Date().toISOString();
            if (!finalAccountDetails) {
              finalAccountDetails = `Correo: ${vaultAcc.email} | Clave: ${vaultAcc.password} | ${prof.profileName} | PIN: ${prof.pin || 'Sin PIN'}`;
            }
          }
        }
      }

      const {
        accountModality,
        commissionBs,
        commissionPaymentMethod,
      } = req.body || {};

      createdEntry = createManualRenewalEntry(
        {
          customerName,
          whatsapp,
          productName,
          accountModality,
          accountDetails: finalAccountDetails,
          vaultId: parsedVaultId,
          slotNumber: parsedSlotNumber,
          billingCycle,
          paymentStatus,
          customerPaymentMethod,
          soldByType,
          resellerName,
          resellerCommissionBs: resellerCommissionBs ?? commissionBs,
          expiresAtDate,
          profilesCount,
          salePriceBs,
          costBs,
        },
        Date.now()
      );

      data.manualRenewals.unshift(createdEntry);

      // Si la venta la hizo un miembro del Personal o un Revendedor con comisión, registrarla automáticamente
      if (
        createdEntry.soldByType !== 'directo' &&
        createdEntry.resellerName &&
        createdEntry.resellerCommissionBs > 0
      ) {
        const autoComm = createManualCommissionEntry(
          {
            recipientName: createdEntry.resellerName,
            recipientType: createdEntry.soldByType === 'personal' ? 'cajero' : 'revendedor',
            whatsapp: '',
            amountBs: createdEntry.resellerCommissionBs,
            paymentMethod:
              resellerCommissionPaymentMethod || commissionPaymentMethod || 'efectivo',
            status: resellerCommissionStatus || 'pendiente',
            concept: `Comisión por venta a ${createdEntry.customerName} (${createdEntry.productName} · ${createdEntry.salePriceBs} Bs)`,
          },
          Date.now()
        );
        data.manualCommissions.unshift(autoComm);
      }

      if (createdEntry.soldByType !== 'directo' && createdEntry.resellerName) {
        addSalesStaffMember(data, {
          name: createdEntry.resellerName,
          role: createdEntry.soldByType,
          defaultCommissionBs: createdEntry.resellerCommissionBs || 10,
          paymentMethod:
            resellerCommissionPaymentMethod || commissionPaymentMethod || 'efectivo',
        });
      }

      if (!Array.isArray(data.adminAuditLogs)) data.adminAuditLogs = [];
      data.adminAuditLogs.unshift(
        createAuditLogEntry(
          req.session ? req.session.user : null,
          'VENCIMIENTO_AGREGAR',
          `Agregó a vencimientos: ${createdEntry.customerName} -> ${createdEntry.productName} (${createdEntry.billingCycleLabel}, ${createdEntry.paymentStatus === 'pagado' ? 'Ya pagó' : 'Aún falta pagar'} · ${createdEntry.customerPaymentMethodLabel})`
        )
      );

      return data;
    });

    if (createdEntry) {
      const enriched = enrichManualRenewalItem(createdEntry, Date.now());
      if (enriched.shouldSendAutoDiscordAlert || String(sendWebhookNow) === '1') {
        const sent = await sendDiscordExpirationAlertEmbed(enriched, currentSettings);
        if (sent) {
          await updateDB((data) => {
            const target = (data.manualRenewals || []).find((m) => m.id === createdEntry.id);
            if (target) {
              target.lastDiscordAlertExpiry = target.expiresAt;
              target.lastDiscordAlertSentAt = new Date().toISOString();
            }
            return data;
          });
        }
      }
    }

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `⏰ Producto "${productName}" de ${customerName} registrado en Control de Vencimientos.`
      )}#control-renovaciones`
    );
  } catch (error) {
    console.error('[ADMIN addManualRenewal ERROR]:', error);
    return res.redirect('/admin?error=Error+al+agregar+vencimiento#control-renovaciones');
  }
}

/**
 * BLOQUE F: Actualiza el estado de pago (Ya se hizo el pago / Aún falta pagar), el ciclo (Mensual / Anual / 2 Años)
 * o la fecha de vencimiento de un producto (`POST /admin/vencimientos/actualizar`)
 */
async function updateManualRenewal(req, res) {
  try {
    const {
      renewalId,
      paymentStatus,
      customerPaymentMethod,
      billingCycle,
      expiresAtDate,
      extendFromToday,
      salePriceBs,
      costBs,
    } = req.body || {};
    if (!renewalId) {
      return res.redirect('/admin#control-renovaciones');
    }

    let updatedItem = null;
    let currentSettings = {};

    await updateDB((data) => {
      if (!Array.isArray(data.manualRenewals)) data.manualRenewals = [];
      currentSettings = data.settings || {};
      const item = data.manualRenewals.find((m) => m.id === renewalId);
      if (item) {
        if (paymentStatus) {
          item.paymentStatus = paymentStatus === 'pendiente' ? 'pendiente' : 'pagado';
        }
        if (customerPaymentMethod) {
          const pm = normalizeCustomerPaymentMethod(customerPaymentMethod);
          item.customerPaymentMethod = pm.key;
          item.customerPaymentMethodLabel = pm.label;
        }
        if (salePriceBs !== undefined && String(salePriceBs).trim() !== '') {
          const parsedSale = Number(String(salePriceBs).replace(',', '.'));
          if (Number.isFinite(parsedSale) && parsedSale >= 0) {
            item.salePriceBs = Number(parsedSale.toFixed(2));
          }
        }
        if (costBs !== undefined && String(costBs).trim() !== '') {
          const parsedCost = Number(String(costBs).replace(',', '.'));
          if (Number.isFinite(parsedCost) && parsedCost >= 0) {
            item.costBs = Number(parsedCost.toFixed(2));
          }
        }
        // Sincronizar precio de venta y costo de compra con la Bóveda si está vinculado
        if (item.vaultId && Array.isArray(data.streamingVault)) {
          const vAcc = data.streamingVault.find((v) => v && v.id === item.vaultId);
          if (vAcc) {
            if (item.costBs !== undefined) vAcc.costBs = item.costBs;
            const slot = (vAcc.profiles || []).find(
              (p) => Number(p.slotNumber) === Number(item.slotNumber || 1)
            ) || (vAcc.profiles || [])[0];
            if (slot && item.salePriceBs !== undefined) {
              slot.salePriceBs = item.salePriceBs;
              slot.costBs = item.costBs;
            }
          }
        }
        if (billingCycle) {
          const cycle = resolveRenewalCycle(billingCycle);
          item.billingCycle = cycle.key;
          item.billingCycleLabel = cycle.label;
          item.durationDays = cycle.days;
          if (String(extendFromToday) === '1') {
            item.expiresAt = new Date(Date.now() + cycle.days * 24 * 60 * 60 * 1000).toISOString();
            item.lastDiscordAlertExpiry = null;
          }
        }
        if (expiresAtDate && String(expiresAtDate).trim()) {
          const cycle = resolveRenewalCycle(item.billingCycle);
          item.expiresAt = parseExpirationDateInput(expiresAtDate, Date.now(), cycle.days);
          item.lastDiscordAlertExpiry = null;
        }
        item.status = 'activo';
        updatedItem = { ...item };
      }
      return data;
    });

    if (updatedItem) {
      const enriched = enrichManualRenewalItem(updatedItem, Date.now());
      if (enriched.shouldSendAutoDiscordAlert) {
        const sent = await sendDiscordExpirationAlertEmbed(enriched, currentSettings);
        if (sent) {
          await updateDB((data) => {
            const target = (data.manualRenewals || []).find((m) => m.id === updatedItem.id);
            if (target) {
              target.lastDiscordAlertExpiry = target.expiresAt;
              target.lastDiscordAlertSentAt = new Date().toISOString();
            }
            return data;
          });
        }
      }
    }

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        '✅ Precios (Venta/Compra), estado de pago y fecha del vencimiento actualizados.'
      )}#control-renovaciones`
    );
  } catch (error) {
    console.error('[ADMIN updateManualRenewal ERROR]:', error);
    return res.redirect('/admin#control-renovaciones');
  }
}

/**
 * BLOQUE F: Si el cliente NO va a renovar, cancela su suscripción y pasa el producto a LIBRE para otro usuario (`POST /admin/vencimientos/cancelar-liberar`)
 */
async function cancelAndFreeManualRenewal(req, res) {
  try {
    const renewalId = req.body && req.body.renewalId ? String(req.body.renewalId).trim() : '';
    if (!renewalId) {
      return res.redirect('/admin#control-renovaciones');
    }

    let freedProductName = 'Producto';
    let prevCustomer = '';

    await updateDB((data) => {
      if (!Array.isArray(data.manualRenewals)) data.manualRenewals = [];
      const idx = data.manualRenewals.findIndex((m) => m.id === renewalId);
      if (idx !== -1) {
        const current = data.manualRenewals[idx];
        freedProductName = current.productName || 'Producto';
        prevCustomer = current.customerName || 'Cliente';

        // Si estaba vinculado a un perfil de la Bóveda de Streaming, liberarlo automáticamente
        if (current.vaultId && current.slotNumber && Array.isArray(data.streamingVault)) {
          const vaultAcc = data.streamingVault.find((v) => v.id === current.vaultId);
          if (vaultAcc && Array.isArray(vaultAcc.profiles)) {
            const prof = vaultAcc.profiles.find((p) => p.slotNumber === Number(current.slotNumber));
            if (prof) {
              prof.status = 'libre';
              prof.assignedOrderCode = null;
              prof.assignedUserNick = null;
              prof.assignedWhatsapp = null;
            }
          }
        }

        data.manualRenewals[idx] = cancelAndFreeManualRenewalItem(current, Date.now());

        if (!Array.isArray(data.adminAuditLogs)) data.adminAuditLogs = [];
        data.adminAuditLogs.unshift(
          createAuditLogEntry(
            req.session ? req.session.user : null,
            'VENCIMIENTO_CANCELAR_LIBERAR',
            `Canceló renovación de ${prevCustomer} en ${freedProductName} y pasó el producto a LIBRE para otro usuario`
          )
        );
      }
      return data;
    });

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `🟢 "${freedProductName}" (antes de ${prevCustomer}) fue cancelado y ahora está LIBRE PARA OTRO USUARIO.`
      )}#control-renovaciones`
    );
  } catch (error) {
    console.error('[ADMIN cancelAndFreeManualRenewal ERROR]:', error);
    return res.redirect('/admin#control-renovaciones');
  }
}

/**
 * BLOQUE F: Reasigna un producto que estaba en estado LIBRE a un nuevo usuario (`POST /admin/vencimientos/reasignar`)
 */
async function reassignFreeManualRenewal(req, res) {
  try {
    const { renewalId, customerName, whatsapp, billingCycle, paymentStatus, expiresAtDate, accountDetails } =
      req.body || {};
    if (!renewalId || !customerName) {
      return res.redirect(
        '/admin?error=Ingresa+el+nombre+del+nuevo+cliente+para+asignar+el+producto+libre#control-renovaciones'
      );
    }

    let reassignedProduct = '';
    await updateDB((data) => {
      if (!Array.isArray(data.manualRenewals)) data.manualRenewals = [];
      const idx = data.manualRenewals.findIndex((m) => m.id === renewalId);
      if (idx !== -1) {
        const current = data.manualRenewals[idx];
        reassignedProduct = current.productName || 'Producto';

        if (current.vaultId && current.slotNumber && Array.isArray(data.streamingVault)) {
          const vaultAcc = data.streamingVault.find((v) => v.id === current.vaultId);
          if (vaultAcc && Array.isArray(vaultAcc.profiles)) {
            const prof = vaultAcc.profiles.find((p) => p.slotNumber === Number(current.slotNumber));
            if (prof) {
              prof.status = 'ocupado';
              prof.assignedOrderCode = 'WHATSAPP';
              prof.assignedUserNick = String(customerName).trim();
              prof.assignedWhatsapp = String(whatsapp || '').trim();
              prof.assignedAt = new Date().toISOString();
            }
          }
        }

        data.manualRenewals[idx] = reassignManualRenewalItem(
          current,
          { customerName, whatsapp, billingCycle, paymentStatus, expiresAtDate, accountDetails },
          Date.now()
        );
      }
      return data;
    });

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `🔄 Producto "${reassignedProduct}" asignado exitosamente a ${customerName}.`
      )}#control-renovaciones`
    );
  } catch (error) {
    console.error('[ADMIN reassignFreeManualRenewal ERROR]:', error);
    return res.redirect('/admin#control-renovaciones');
  }
}

/**
 * BLOQUE F: Envía inmediatamente al Webhook de Pedidos de Discord el aviso de vencimiento (`POST /admin/vencimientos/notificar-discord`)
 */
async function sendManualRenewalDiscordAlert(req, res) {
  try {
    const renewalId = req.body && req.body.renewalId ? String(req.body.renewalId).trim() : '';
    const db = await readDB();
    const rawItem = (db.manualRenewals || []).find((m) => m.id === renewalId);
    if (!rawItem) {
      return res.redirect('/admin?error=No+se+encontr%C3%B3+el+registro+de+vencimiento#control-renovaciones');
    }

    const enriched = enrichManualRenewalItem(rawItem, Date.now());
    const sent = await sendDiscordExpirationAlertEmbed(enriched, db.settings || {});

    if (sent) {
      await updateDB((data) => {
        const target = (data.manualRenewals || []).find((m) => m.id === renewalId);
        if (target) {
          target.lastDiscordAlertExpiry = target.expiresAt;
          target.lastDiscordAlertSentAt = new Date().toISOString();
        }
        return data;
      });
      return res.redirect(
        `/admin?notice=${encodeURIComponent(
          `🔔 Aviso enviado al Webhook de Pedidos en Discord: A ${enriched.customerName} se le vence ${enriched.productName} el ${enriched.expiresAtDisplay}.`
        )}#control-renovaciones`
      );
    }

    return res.redirect(
      '/admin?error=No+se+pudo+enviar+el+aviso+al+Webhook+de+Discord.+Verifica+la+URL+del+webhook#control-renovaciones'
    );
  } catch (error) {
    console.error('[ADMIN sendManualRenewalDiscordAlert ERROR]:', error);
    return res.redirect('/admin#control-renovaciones');
  }
}

/**
 * BLOQUE F: Elimina definitivamente un registro manual de vencimiento (`POST /admin/vencimientos/eliminar`)
 */
async function deleteManualRenewal(req, res) {
  try {
    const renewalId = req.body && req.body.renewalId ? String(req.body.renewalId).trim() : '';
    await updateDB((data) => {
      if (Array.isArray(data.manualRenewals)) {
        data.manualRenewals = data.manualRenewals.filter((m) => m.id !== renewalId);
      }
      return data;
    });
    return res.redirect('/admin?notice=Registro+de+vencimiento+eliminado#control-renovaciones');
  } catch (error) {
    console.error('[ADMIN deleteManualRenewal ERROR]:', error);
    return res.redirect('/admin#control-renovaciones');
  }
}

/**
 * Agrega manualmente una deuda de comisión en Bs para un Cajero o Revendedor (de WhatsApp no registrado o web)
 * (`POST /admin/comisiones-manuales/agregar`)
 */
async function addManualCommission(req, res) {
  try {
    const { recipientName, recipientType, whatsapp, amountBs, paymentMethod, status, concept } =
      req.body || {};
    if (!recipientName || !amountBs) {
      return res.redirect(
        '/admin?error=Ingresa+el+nombre+del+Cajero+o+Revendedor+y+el+monto+en+Bs#gestor-roles'
      );
    }

    const entry = createManualCommissionEntry(
      { recipientName, recipientType, whatsapp, amountBs, paymentMethod, status, concept },
      Date.now()
    );

    await updateDB((data) => {
      if (!Array.isArray(data.manualCommissions)) data.manualCommissions = [];
      data.manualCommissions.unshift(entry);
      if (!Array.isArray(data.adminAuditLogs)) data.adminAuditLogs = [];
      data.adminAuditLogs.unshift(
        createAuditLogEntry(
          req.session ? req.session.user : null,
          'COMISION_MANUAL_AGREGADA',
          `Registró comisión de ${entry.amountBs.toFixed(2)} Bs (${entry.paymentMethodLabel}) a ${entry.recipientName}`
        )
      );
      return data;
    });

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `💸 Comisión registrada: ${entry.amountBs.toFixed(2)} Bs (${entry.paymentMethodLabel}) para ${entry.recipientName}.`
      )}#gestor-roles`
    );
  } catch (error) {
    console.error('[ADMIN addManualCommission ERROR]:', error);
    return res.redirect('/admin#gestor-roles');
  }
}

/**
 * Actualiza el monto en Bs, método de pago, WhatsApp o concepto de una comisión manual (`POST /admin/comisiones-manuales/actualizar`)
 */
async function updateManualCommission(req, res) {
  try {
    const { commissionId, amountBs, paymentMethod, whatsapp, concept } = req.body || {};
    if (!commissionId) return res.redirect('/admin#gestor-roles');

    let targetName = '';
    let newAmount = 0;
    await updateDB((data) => {
      if (!Array.isArray(data.manualCommissions)) data.manualCommissions = [];
      const item = data.manualCommissions.find((c) => c.id === commissionId);
      if (item) {
        if (amountBs !== undefined && String(amountBs).trim() !== '') {
          const parsed = Number(String(amountBs).replace(',', '.'));
          if (Number.isFinite(parsed) && parsed > 0) {
            item.amountBs = Number(parsed.toFixed(2));
          }
        }
        if (paymentMethod !== undefined && String(paymentMethod).trim() !== '') {
          const cleanM = String(paymentMethod).trim().toLowerCase();
          item.paymentMethod =
            cleanM === 'efectivo' || cleanM === 'binance_usdt' || cleanM === 'saldo_web'
              ? cleanM
              : 'qr_yape';
          item.paymentMethodLabel =
            item.paymentMethod === 'efectivo'
              ? '💵 En Efectivo'
              : item.paymentMethod === 'binance_usdt'
              ? '🪙 Binance / USDT'
              : item.paymentMethod === 'saldo_web'
              ? '💳 Saldo Billetera Web'
              : '📱 QR / Yape Bolivia';
        }
        if (whatsapp !== undefined) {
          item.whatsapp = String(whatsapp || '').replace(/[^\d+]/g, '').trim();
        }
        if (concept !== undefined && String(concept).trim() !== '') {
          item.concept = String(concept).trim();
        }
        targetName = item.recipientName;
        newAmount = item.amountBs;
      }
      return data;
    });

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `✅ Comisión de ${targetName || 'Cajero/Revendedor'} actualizada a ${Number(newAmount || 0).toFixed(2)} Bs.`
      )}#gestor-roles`
    );
  } catch (error) {
    console.error('[ADMIN updateManualCommission ERROR]:', error);
    return res.redirect('/admin#gestor-roles');
  }
}

/**
 * Marca una comisión manual como Pagada o Pendiente (`POST /admin/comisiones-manuales/toggle-pago`)
 */
async function toggleManualCommissionPaid(req, res) {
  try {
    const commissionId = req.body && req.body.commissionId ? String(req.body.commissionId).trim() : '';
    if (!commissionId) return res.redirect('/admin#gestor-roles');

    let recipient = '';
    let nowPaid = false;
    await updateDB((data) => {
      if (!Array.isArray(data.manualCommissions)) data.manualCommissions = [];
      const item = data.manualCommissions.find((c) => c.id === commissionId);
      if (item) {
        item.status = item.status === 'pagado' ? 'pendiente' : 'pagado';
        item.paidAt = item.status === 'pagado' ? new Date().toISOString() : null;
        recipient = item.recipientName;
        nowPaid = item.status === 'pagado';
      }
      return data;
    });

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        nowPaid
          ? `✅ Comisión de ${recipient} marcada como PAGADA.`
          : `⏳ Comisión de ${recipient} marcada como PENDIENTE DE PAGO.`
      )}#gestor-roles`
    );
  } catch (error) {
    console.error('[ADMIN toggleManualCommissionPaid ERROR]:', error);
    return res.redirect('/admin#gestor-roles');
  }
}

/**
 * Elimina un registro de comisión manual (`POST /admin/comisiones-manuales/eliminar`)
 */
async function deleteManualCommission(req, res) {
  try {
    const commissionId = req.body && req.body.commissionId ? String(req.body.commissionId).trim() : '';
    await updateDB((data) => {
      if (Array.isArray(data.manualCommissions)) {
        data.manualCommissions = data.manualCommissions.filter((c) => c.id !== commissionId);
      }
      return data;
    });
    return res.redirect('/admin?notice=Registro+de+comisi%C3%B3n+eliminado#gestor-roles');
  } catch (error) {
    console.error('[ADMIN deleteManualCommission ERROR]:', error);
    return res.redirect('/admin#gestor-roles');
  }
}

/**
 * Venta Rápida de WhatsApp en 1 Solo Paso desde la Bóveda (`POST /admin/boveda/venta-rapida`):
 * 1) Marca la cuenta/perfil como ocupado y guarda el precio de venta en Bs,
 * 2) Registra al cliente en Control de Vencimientos (30 días o anual),
 * 3) Si se marcó enviar Proof a Discord, lo publica en el canal de Compras.
 */
async function quickSaleVaultAccount(req, res) {
  try {
    const {
      vaultId,
      slotNumber,
      profilesCount,
      selectedSlots,
      customerName,
      whatsapp,
      salePriceBs,
      billingCycle = 'mensual',
      customerPaymentMethod,
      soldByType,
      resellerName,
      resellerCommissionBs,
      resellerCommissionPaymentMethod,
      resellerCommissionStatus,
      sendDiscordProofNow,
    } = req.body || {};

    let saleResult = null;
    let settingsSnapshot = null;

    await updateDB((data) => {
      if (!Array.isArray(data.streamingVault)) data.streamingVault = [];
      if (!Array.isArray(data.manualRenewals)) data.manualRenewals = [];
      if (!Array.isArray(data.manualCommissions)) data.manualCommissions = [];
      settingsSnapshot = data.settings || {};

      saleResult = registerQuickWhatsAppVaultSale(
        data.streamingVault,
        data.manualRenewals,
        {
          vaultId,
          slotNumber,
          profilesCount,
          selectedSlots,
          customerName,
          whatsapp,
          salePriceBs,
          billingCycle,
          customerPaymentMethod,
          soldByType,
          resellerName,
          resellerCommissionBs,
          resellerCommissionPaymentMethod,
          resellerCommissionStatus,
        },
        Date.now(),
        data.manualCommissions
      );

      if (saleResult && saleResult.ok) {
        if (!Array.isArray(data.adminAuditLogs)) data.adminAuditLogs = [];
        data.adminAuditLogs.unshift(
          createAuditLogEntry(
            req.session ? req.session.user : null,
            'BOVEDA_VENTA_RAPIDA',
            `Venta rápida: ${saleResult.account.platform} (${saleResult.profLabel}) a ${customerName} por ${saleResult.finalPriceBs} Bs (${saleResult.soldByLabel})`
          )
        );
      }
      return data;
    });

    if (!saleResult || !saleResult.ok) {
      return res.redirect(
        `/admin?error=${encodeURIComponent(
          (saleResult && saleResult.error) || 'No se pudo registrar la venta rápida.'
        )}#boveda-streaming`
      );
    }

    let proofSent = false;
    if (sendDiscordProofNow === '1' || sendDiscordProofNow === 'on') {
      const maskedClient =
        String(customerName || 'Cliente').length > 3
          ? `${String(customerName).slice(0, 2)}*${String(customerName).slice(-2)}`
          : `${customerName}*`;
      proofSent = await sendDiscordChatReferenceProofEmbed(
        {
          id: saleResult.renewalEntry.id,
          ticketCode: `#PRF-${String(saleResult.renewalEntry.id).replace(/\D/g, '').slice(-4).padStart(4, '5')}`,
          clientNick: maskedClient,
          productName: saleResult.account.platform || 'Streaming',
          planModalidad: `${saleResult.profLabel} (${saleResult.renewalEntry.billingCycleLabel || '30 Días'})`,
          amountBs: saleResult.finalPriceBs,
          paymentMethodLabel: 'QR Bolivia / Yape',
          warrantyLabel: '30 días con soporte',
          channel: 'WhatsApp',
          caption: `Cuenta ${saleResult.account.platform} (${saleResult.profLabel}) entregada y activa.`,
          cashierName: (settingsSnapshot && settingsSnapshot.cashierName) || 'Jhoel',
          createdAt: new Date().toISOString(),
        },
        settingsSnapshot
      );
    }

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `✅ Venta rápida registrada: ${saleResult.account.platform} (${saleResult.profLabel}) asignada a ${customerName} (${saleResult.finalPriceBs.toFixed(2)} Bs) + agregada a Vencimientos${proofSent ? ' + Proof publicado en Discord' : ''}.`
      )}#boveda-streaming`
    );
  } catch (error) {
    console.error('[ADMIN quickSaleVaultAccount ERROR]:', error);
    return res.redirect('/admin#boveda-streaming');
  }
}

/**
 * Reemplazo por Garantía en 1 Clic (`POST /admin/boveda/reemplazar-garantia`):
 * Marca la cuenta caída, mueve al cliente a la nueva cuenta libre y conserva su fecha de vencimiento.
 */
async function replaceVaultWarranty(req, res) {
  try {
    const { oldVaultId, oldSlotNumber, newVaultSelection } = req.body || {};
    let repResult = null;

    await updateDB((data) => {
      if (!Array.isArray(data.streamingVault)) data.streamingVault = [];
      if (!Array.isArray(data.manualRenewals)) data.manualRenewals = [];

      repResult = executeVaultWarrantyReplacement(data.streamingVault, data.manualRenewals, {
        oldVaultId,
        oldSlotNumber,
        newVaultSelection,
      });

      if (repResult && repResult.ok) {
        if (!Array.isArray(data.adminAuditLogs)) data.adminAuditLogs = [];
        data.adminAuditLogs.unshift(
          createAuditLogEntry(
            req.session ? req.session.user : null,
            'BOVEDA_REEMPLAZO_GARANTIA',
            `Reemplazó cuenta caída (${repResult.oldEmail}) de ${repResult.clientName} por ${repResult.newEmail} (${repResult.newProfLabel})`
          )
        );
      }
      return data;
    });

    if (!repResult || !repResult.ok) {
      return res.redirect(
        `/admin?error=${encodeURIComponent(
          (repResult && repResult.error) || 'Selecciona una cuenta libre para el reemplazo por garantía.'
        )}#boveda-streaming`
      );
    }

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `🔄 Reemplazo por garantía listo para ${repResult.clientName}: Nueva cuenta ${repResult.newEmail} (${repResult.newProfLabel}) asignada manteniendo su fecha de vencimiento.`
      )}#boveda-streaming`
    );
  } catch (error) {
    console.error('[ADMIN replaceVaultWarranty ERROR]:', error);
    return res.redirect('/admin#boveda-streaming');
  }
}

/**
 * Permite editar el Precio de Venta (Bs) y el Costo de Compra (Bs) de una cuenta/perfil YA VENDIDO en la Bóveda
 * (`POST /admin/boveda/editar-precios-vendido`)
 */
async function updateSoldVaultPrices(req, res) {
  try {
    const { vaultId, slotNumber, salePriceBs, costBs, assignedUserNick, assignedWhatsapp } = req.body || {};
    let result = null;

    await updateDB((data) => {
      if (!Array.isArray(data.streamingVault)) data.streamingVault = [];
      if (!Array.isArray(data.manualRenewals)) data.manualRenewals = [];

      result = updateSoldVaultSlotPrices(data.streamingVault, data.manualRenewals, {
        vaultId,
        slotNumber,
        salePriceBs,
        costBs,
        assignedUserNick,
        assignedWhatsapp,
      });

      if (result && result.ok) {
        if (!Array.isArray(data.adminAuditLogs)) data.adminAuditLogs = [];
        data.adminAuditLogs.unshift(
          createAuditLogEntry(
            req.session ? req.session.user : null,
            'EDITAR_PRECIOS_BOVEDA',
            `Actualizó precios de ${result.account.platform} (${result.account.email}): Venta ${Number(result.slot.salePriceBs || 0).toFixed(2)} Bs | Costo Compra ${Number(result.account.costBs || 0).toFixed(2)} Bs`
          )
        );
      }
      return data;
    });

    if (!result || !result.ok) {
      return res.redirect(
        `/admin?error=${encodeURIComponent(
          (result && result.error) || 'No se pudo actualizar los precios de la cuenta.'
        )}#boveda-streaming`
      );
    }

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `💰 Precios actualizados en ${result.account.platform} (${result.account.accountAlias || result.account.email}): Venta ${Number(result.slot.salePriceBs || 0).toFixed(2)} Bs · Costo Compra ${Number(result.account.costBs || 0).toFixed(2)} Bs · Ganancia Neta ${result.financials.netProfitBs >= 0 ? '+' : ''}${result.financials.netProfitBs.toFixed(2)} Bs.`
      )}#boveda-streaming`
    );
  } catch (error) {
    console.error('[ADMIN updateSoldVaultPrices ERROR]:', error);
    return res.redirect('/admin#boveda-streaming');
  }
}

/**
 * Permite editar el Precio de Venta (`amountBs`) y el Costo de Compra (`providerCostBs`) de un pedido ya vendido
 * (`POST /admin/pedidos/editar-precios`)
 */
async function updateOrderPrices(req, res) {
  try {
    const { orderId, amountBs, providerCostBs } = req.body || {};
    let result = null;

    await updateDB((data) => {
      if (!Array.isArray(data.orders)) data.orders = [];
      result = updateSoldOrderPrices(data.orders, { orderId, amountBs, providerCostBs });
      if (result && result.ok) {
        if (!Array.isArray(data.adminAuditLogs)) data.adminAuditLogs = [];
        data.adminAuditLogs.unshift(
          createAuditLogEntry(
            req.session ? req.session.user : null,
            'EDITAR_PRECIOS_PEDIDO',
            `Actualizó precios del pedido ${result.order.code}: Venta ${Number(result.order.amountBs || 0).toFixed(2)} Bs | Costo Compra ${Number(result.order.providerCostBs || 0).toFixed(2)} Bs`
          )
        );
      }
      return data;
    });

    if (!result || !result.ok) {
      return res.redirect(
        `/admin?error=${encodeURIComponent(
          (result && result.error) || 'No se pudo actualizar los precios del pedido.'
        )}#gestor-pedidos`
      );
    }

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `💰 Pedido ${result.order.code} actualizado: Precio Venta ${Number(result.order.amountBs || 0).toFixed(2)} Bs · Costo Compra ${Number(result.order.providerCostBs || 0).toFixed(2)} Bs · Ganancia Neta ${result.netProfitBs >= 0 ? '+' : ''}${result.netProfitBs.toFixed(2)} Bs.`
      )}#gestor-pedidos`
    );
  } catch (error) {
    console.error('[ADMIN updateOrderPrices ERROR]:', error);
    return res.redirect('/admin#gestor-pedidos');
  }
}

/**
 * #1 Agenda de Clientes Frecuentes de WhatsApp: Guarda o actualiza un cliente (`POST /admin/clientes-frecuentes/guardar`)
 */
async function saveFrequentClient(req, res) {
  try {
    const { name, whatsapp, lastProduct, note } = req.body || {};
    let saveRes = null;
    await updateDB((data) => {
      if (!Array.isArray(data.frequentClients)) data.frequentClients = [];
      saveRes = upsertFrequentClient(data.frequentClients, { name, whatsapp, lastProduct, note });
      return data;
    });

    if (!saveRes || !saveRes.ok) {
      return res.redirect(
        `/admin?error=${encodeURIComponent((saveRes && saveRes.error) || 'Datos incompletos.')}#boveda-streaming`
      );
    }

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `📇 Cliente frecuente "${saveRes.client.name}" (+${saveRes.client.whatsapp}) guardado en la Agenda de WhatsApp.`
      )}#boveda-streaming`
    );
  } catch (error) {
    console.error('[ADMIN saveFrequentClient ERROR]:', error);
    return res.redirect('/admin#boveda-streaming');
  }
}

/**
 * #1 Agenda de Clientes Frecuentes de WhatsApp: Elimina un cliente (`POST /admin/clientes-frecuentes/eliminar`)
 */
async function deleteFrequentClient(req, res) {
  try {
    const { clientId, clientName } = req.body || {};
    await updateDB((data) => {
      if (Array.isArray(data.frequentClients)) {
        data.frequentClients = data.frequentClients.filter(
          (c) =>
            c &&
            c.id !== clientId &&
            String(c.name || '').toLowerCase() !== String(clientName || '').toLowerCase()
        );
      }
      return data;
    });
    return res.redirect('/admin?notice=Cliente+eliminado+de+la+agenda#boveda-streaming');
  } catch (error) {
    console.error('[ADMIN deleteFrequentClient ERROR]:', error);
    return res.redirect('/admin#boveda-streaming');
  }
}

/**
 * Monitor Automático con IA de Stock y Costos con Tarjeta en ResellMe (`POST /admin/resellme/check-ai-stock` y `GET /admin/resellme/check-ai-stock`)
 * Revisa https://resellme.xyz/product/netflix?plan=pv_aeccff8225e0a3c4a113 y los planes caros aplicando:
 * (Precio € + 0.99 € comisión tarjeta) × 13.6 Bs/€
 */
async function checkResellMeAiStockNow(req, res) {
  try {
    const rawEuroRate = req.body && req.body.euroExchangeRateBs !== undefined
      ? Number(String(req.body.euroExchangeRateBs).replace(',', '.'))
      : null;
    const rawCardFee = req.body && req.body.providerCardFeeEur !== undefined
      ? Number(String(req.body.providerCardFeeEur).replace(',', '.'))
      : null;

    let currentSettings = {};
    await updateDB((data) => {
      if (!data.settings) data.settings = {};
      if (rawEuroRate && Number.isFinite(rawEuroRate) && rawEuroRate > 0) {
        data.settings.euroExchangeRateBs = Number(rawEuroRate.toFixed(2));
      } else if (!data.settings.euroExchangeRateBs) {
        data.settings.euroExchangeRateBs = DEFAULT_EURO_RATE_BS;
      }
      if (rawCardFee !== null && Number.isFinite(rawCardFee) && rawCardFee >= 0) {
        data.settings.providerCardFeeEur = Number(rawCardFee.toFixed(2));
      } else if (data.settings.providerCardFeeEur === undefined) {
        data.settings.providerCardFeeEur = DEFAULT_CARD_FEE_EUR;
      }
      currentSettings = { ...data.settings };
      return data;
    });

    const apiKey = currentSettings.resellmeApiKey || DEFAULT_API_KEY;
    const monitorResult = await runAiResellMeStockMonitor(apiKey, currentSettings);

    global.__RESELLME_AI_MONITOR__ = {
      updatedAt: Date.now(),
      fetching: false,
      result: monitorResult,
    };

    if (req.query && req.query.raw === '1') {
      return res.status(200).json(monitorResult);
    }

    const nf = monitorResult.watchedNetflixPlan;
    const nfMsg = nf
      ? `Netflix 4K Private Slot (${nf.baseEur.toFixed(2)}€ + ${nf.cardFeeEur.toFixed(2)}€ tarjeta = ${nf.totalCostBs.toFixed(2)} Bs): ${nf.stock} en stock`
      : 'Catálogo ResellMe verificado';

    return res.redirect(
      `/admin?notice=${encodeURIComponent(`🤖 Revisión con IA completada: ${nfMsg}.`)}#monitor-resellme-ia`
    );
  } catch (error) {
    console.error('[ADMIN checkResellMeAiStockNow ERROR]:', error);
    return res.redirect('/admin#monitor-resellme-ia');
  }
}

/**
 * #5: Pasa un registro de Vencimientos de 1 Mes (mensual) a 1 Año (anual · 144 Bs) en 1 clic
 * (`POST /admin/vencimientos/pasar-anual`)
 */
async function upgradeManualRenewalToAnnualAction(req, res) {
  try {
    const { renewalId, newSalePriceBs } = req.body || {};
    let upgResult = null;

    await updateDB((data) => {
      if (!Array.isArray(data.manualRenewals)) data.manualRenewals = [];
      if (!Array.isArray(data.streamingVault)) data.streamingVault = [];

      upgResult = upgradeManualRenewalToAnnual(data.manualRenewals, data.streamingVault, {
        renewalId,
        newSalePriceBs,
      });

      if (upgResult && upgResult.ok) {
        if (!Array.isArray(data.adminAuditLogs)) data.adminAuditLogs = [];
        data.adminAuditLogs.unshift(
          createAuditLogEntry(
            req.session ? req.session.user : null,
            'VENCIMIENTO_PASAR_ANUAL',
            `Pasó a Plan Anual (1 Año · ${upgResult.finalSaleBs} Bs) la cuenta de ${upgResult.item.customerName} (${upgResult.item.productName})`
          )
        );
      }
      return data;
    });

    if (!upgResult || !upgResult.ok) {
      return res.redirect(
        `/admin?error=${encodeURIComponent(
          (upgResult && upgResult.error) || 'No se pudo pasar a Plan Anual.'
        )}#control-renovaciones`
      );
    }

    const enriched = enrichManualRenewalItem(upgResult.item, Date.now());
    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `⬆️ ${enriched.customerName} (${enriched.productName}) ahora está en Plan Anual (1 Año · ${upgResult.finalSaleBs.toFixed(2)} Bs) con vencimiento el ${enriched.expiresAtDisplay}.`
      )}#control-renovaciones`
    );
  } catch (error) {
    console.error('[ADMIN upgradeManualRenewalToAnnualAction ERROR]:', error);
    return res.redirect('/admin#control-renovaciones');
  }
}

/**
 * #18: Envía TODO el Stock y Precios en Bs y Euros (+0.99€ comisión tarjeta) de todos los productos de ResellMe
 * al Webhook de Discord (`POST /admin/resellme/send-stock-webhook`).
 * Por defecto usa `settings.discordStockWebhookUrl` y si está vacío lo manda al Webhook de Pedidos (`settings.discordWebhookUrl`).
 */
async function sendResellMeStockWebhookAction(req, res) {
  try {
    const customWebhookInput =
      req.body && req.body.discordStockWebhookUrl !== undefined
        ? String(req.body.discordStockWebhookUrl || '').trim()
        : null;

    let currentSettings = {};
    await updateDB((data) => {
      if (!data.settings) data.settings = {};
      if (customWebhookInput !== null && customWebhookInput.startsWith('http')) {
        data.settings.discordStockWebhookUrl = customWebhookInput;
      }
      currentSettings = { ...data.settings };
      return data;
    });

    const apiKey = currentSettings.resellmeApiKey || DEFAULT_API_KEY;
    const monitorResult = await runAiResellMeStockMonitor(apiKey, currentSettings);

    global.__RESELLME_AI_MONITOR__ = {
      updatedAt: Date.now(),
      fetching: false,
      result: monitorResult,
    };

    const targetWebhookUrl =
      (currentSettings.discordStockWebhookUrl && currentSettings.discordStockWebhookUrl.startsWith('http')
        ? currentSettings.discordStockWebhookUrl
        : null) ||
      DEFAULT_DISCORD_STOCK_WEBHOOK_URL ||
      currentSettings.discordWebhookUrl ||
      DEFAULT_DISCORD_WEBHOOK_URL;

    const onlyFavorites = Boolean(req.body && String(req.body.onlyFavorites) === '1');
    const sendRes = await sendFullResellMeStockToDiscordWebhook(targetWebhookUrl, monitorResult, {
      onlyFavorites,
    });

    if (req.query && req.query.raw === '1') {
      return res.status(200).json({
        ok: Boolean(sendRes && sendRes.ok),
        onlyFavorites,
        sentMessages: sendRes ? sendRes.sentCount : 0,
        totalPlansSent: sendRes ? sendRes.totalPlansSent : 0,
        targetChannel: '📦 Monitor de Stock · GAMERECHARGES',
        monitorResult,
      });
    }

    if (!sendRes || !sendRes.ok) {
      return res.redirect(
        `/admin?error=${encodeURIComponent(
          (sendRes && sendRes.error) || 'No se pudo enviar el stock de ResellMe a Discord.'
        )}#monitor-resellme-ia`
      );
    }

    const channelLabel = onlyFavorites
      ? '⭐ Vigilante de Stock · GAMERECHARGES'
      : '📦 Monitor de Stock · GAMERECHARGES';

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        onlyFavorites
          ? `⭐ ¡Tus ${sendRes.totalPlansSent} productos favoritos vigilados de ResellMe fueron enviados al canal de ${channelLabel} en Discord!`
          : `📢 ¡Stock completo de ResellMe enviado a ${channelLabel} en Discord! Se enviaron los ${sendRes.totalPlansSent} planes (${monitorResult.totalProductsCount} productos) con cantidad, precio en Euros, +0.99€ comisión y total en Bs.`
      )}#monitor-resellme-ia`
    );
  } catch (error) {
    console.error('[ADMIN sendResellMeStockWebhookAction ERROR]:', error);
    return res.redirect('/admin#monitor-resellme-ia');
  }
}

/**
 * #3: Renovar +1 Mes (+30d) o +1 Año (+365d) en 1 clic desde Vencimientos (`POST /admin/vencimientos/extender-rapido`)
 */
async function quickExtendManualRenewalAction(req, res) {
  try {
    const { renewalId, extendType } = req.body || {};
    let extResult = null;

    await updateDB((data) => {
      if (!Array.isArray(data.manualRenewals)) data.manualRenewals = [];
      if (!Array.isArray(data.streamingVault)) data.streamingVault = [];

      extResult = quickExtendManualRenewal(data.manualRenewals, data.streamingVault, {
        renewalId,
        extendType,
      });

      if (extResult && extResult.ok) {
        if (!Array.isArray(data.adminAuditLogs)) data.adminAuditLogs = [];
        data.adminAuditLogs.unshift(
          createAuditLogEntry(
            req.session ? req.session.user : null,
            'VENCIMIENTO_EXTENDER_RAPIDO',
            `Extendió +${extResult.daysAdded} días la cuenta de ${extResult.item.customerName} (${extResult.item.productName}) hasta el ${extResult.newExpiresAtDisplay}`
          )
        );
      }
      return data;
    });

    if (!extResult || !extResult.ok) {
      return res.redirect(
        `/admin?error=${encodeURIComponent(
          (extResult && extResult.error) || 'No se pudo extender el vencimiento.'
        )}#control-renovaciones`
      );
    }

    const labelAdded = extResult.daysAdded >= 360 ? '+1 Año (+365 días)' : '+1 Mes (+30 días)';
    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `🔄 ${extResult.item.customerName} (${extResult.item.productName}) renovado ${labelAdded}. Nuevo vencimiento: ${extResult.newExpiresAtDisplay}.`
      )}#control-renovaciones`
    );
  } catch (error) {
    console.error('[ADMIN quickExtendManualRenewalAction ERROR]:', error);
    return res.redirect('/admin#control-renovaciones');
  }
}

/**
 * #7: Marca o desmarca con estrellita ⭐ un producto/variante de ResellMe (`POST /admin/resellme/toggle-favorito`)
 */
async function toggleResellMeFavoritePlanAction(req, res) {
  try {
    const { planKey, productName } = req.body || {};
    let toggleRes = null;

    await updateDB((data) => {
      if (!data.settings) data.settings = {};
      toggleRes = toggleResellMeFavoritePlanKey(data.settings.favoriteResellmePlanKeys, planKey);
      if (toggleRes && toggleRes.ok) {
        data.settings.favoriteResellmePlanKeys = toggleRes.favoriteKeys;
      }
      return data;
    });

    if (req.query && req.query.raw === '1') {
      return res.status(200).json(toggleRes || { ok: false });
    }

    const label = String(productName || planKey || 'Producto').trim();
    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        toggleRes && toggleRes.added
          ? `⭐ "${label}" agregado a tus Productos Vigilados de ResellMe.`
          : `☆ "${label}" quitado de tus Productos Vigilados.`
      )}#monitor-resellme-ia`
    );
  } catch (error) {
    console.error('[ADMIN toggleResellMeFavoritePlanAction ERROR]:', error);
    return res.redirect('/admin#monitor-resellme-ia');
  }
}

/**
 * #27: API de Buscador Global Instantáneo en todo el Panel Admin (`GET /admin/api/global-search`)
 */
async function adminGlobalSearchApi(req, res) {
  try {
    const q = req.query && req.query.q ? String(req.query.q).trim() : '';
    const db = await readDB();
    const result = searchAdminGlobalEverything(db, q);
    return res.status(200).json(result);
  } catch (error) {
    console.error('[ADMIN adminGlobalSearchApi ERROR]:', error);
    return res.status(500).json({ ok: false, error: 'Error al buscar en el Panel Admin.' });
  }
}

/**
 * #42: Cambio masivo de precios por servicio para nuevas ventas (`POST /admin/catalogo/precios-rapidos`)
 * Actualiza los precios del catálogo público sin alterar las cuentas ni pedidos ya vendidos.
 */
async function updateServiceDefaultPrices(req, res) {
  try {
    const {
      netflixAnnual1PBs,
      netflixAnnual5PBs,
      netflixMonthly1PBs,
      spotifyMonthlyBs,
      youtubeAnnualBs,
      disneyMonthlyBs,
    } = req.body || {};

    let result = null;
    await updateDB((data) => {
      result = bulkUpdateServiceDefaultPrices(data, {
        netflixAnnual1PBs,
        netflixAnnual5PBs,
        netflixMonthly1PBs,
        spotifyMonthlyBs,
        youtubeAnnualBs,
        disneyMonthlyBs,
      });
      if (result && result.ok) {
        if (!Array.isArray(data.adminAuditLogs)) data.adminAuditLogs = [];
        data.adminAuditLogs.unshift(
          createAuditLogEntry(
            req.session ? req.session.user : null,
            'CAMBIO_MASIVO_PRECIOS_SERVICIOS',
            `Actualizó precios para nuevas ventas: Netflix 1P Anual=${result.serviceDefaultPrices.netflixAnnual1PBs} Bs, 5P=${result.serviceDefaultPrices.netflixAnnual5PBs} Bs, Spotify=${result.serviceDefaultPrices.spotifyMonthlyBs} Bs (${result.updatedPackagesCount} paquetes actualizados)`
          )
        );
      }
      return data;
    });

    if (req.query && req.query.raw === '1') {
      return res.status(200).json(result || { ok: false });
    }

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `🏷️ Precios base actualizados para nuevas ventas (${result ? result.updatedPackagesCount : 0} planes sincronizados). Las cuentas ya vendidas mantienen su precio histórico.`
      )}#herramientas-rapidas-admin`
    );
  } catch (error) {
    console.error('[ADMIN updateServiceDefaultPrices ERROR]:', error);
    return res.redirect('/admin#herramientas-rapidas-admin');
  }
}

/**
 * #50: Envía el resumen diario de operaciones al Webhook de Discord (`POST /admin/discord/resumen-diario`)
 */
async function sendDailyDiscordSummaryNow(req, res) {
  try {
    const db = await readDB();
    const summary = buildDailyOperationsDiscordSummary(db, Date.now());
    const webhookUrl =
      (db.settings && db.settings.discordWebhookUrl) || DEFAULT_DISCORD_WEBHOOK_URL;

    let sentOk = false;
    if (webhookUrl && webhookUrl.startsWith('http')) {
      const resp = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: '📊 Resumen Diario · GAMERECHARGES',
          embeds: [summary.discordEmbed],
        }),
      });
      sentOk = resp.ok;
    }

    if (sentOk) {
      await updateDB((data) => {
        if (!data.settings) data.settings = {};
        data.settings.lastDailySummarySentAt = new Date().toISOString();
        return data;
      });
    }

    if (req.query && req.query.raw === '1') {
      return res.status(200).json({ ok: sentOk, summary });
    }

    if (!sentOk) {
      return res.redirect(
        '/admin?error=No+se+pudo+enviar+el+resumen+diario+a+Discord.+Verifica+el+webhook.#herramientas-rapidas-admin'
      );
    }

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `📊 ¡Resumen Diario (${summary.dateDisplay}) enviado a tu canal de Discord! Ventas hoy: ${summary.todaySalesBs.toFixed(2)} Bs · Ganancia: +${summary.todayProfitBs.toFixed(2)} Bs.`
      )}#herramientas-rapidas-admin`
    );
  } catch (error) {
    console.error('[ADMIN sendDailyDiscordSummaryNow ERROR]:', error);
    return res.redirect('/admin#herramientas-rapidas-admin');
  }
}

module.exports = {
  requireAdmin,
  renderDashboard,
  renderFlyerEstados,
  updateProductStock,
  exportFinancialCsv,
  toggleAdminStatus,
  toggleMaintenance,
  toggleGameStatus,
  approveOrder,
  creditUserBalance,
  resendDiscordOrder,
  resendDiscordProof,
  attachOrderQr,
  toggleBlockUser,
  updateAdminConfig,
  testDiscordWebhook,
  testDiscordProofWebhook,
  publishNews,
  addPackage,
  updatePackage,
  deletePackage,
  updateGameInfo,
  addGame,
  downloadJsonBackup,
  restoreJsonBackup,
  updateCloudSyncMetadata,
  createCoupon,
  toggleCoupon,
  deleteCoupon,
  forceCloudSyncNow,
  toggleDoubleGpEvent,
  getResellMeLiveBalance,
  getResellMeLiveProducts,
  saveResellMeKey,
  importResellMeProduct,
  dispatchOrderWithResellMe,
  checkPendingOrders,
  addChatReference,
  deleteChatReference,
  completeQuoteAppointment,
  deleteQuoteAppointment,
  updateBankAndRestockLog,
  updateUserRoleAndPermissions,
  toggleLockSubadmins,
  quickSwitchCashierShift,
  takeOrderInQueue,
  saveInternalOrderNote,
  registerWarrantyReplacement,
  addStreamingVaultAccount,
  updateStreamingVaultAccount,
  toggleVaultProfileStatus,
  deleteStreamingVaultAccount,
  quickSaleVaultAccount,
  replaceVaultWarranty,
  updateSoldVaultPrices,
  updateOrderPrices,
  saveFrequentClient,
  deleteFrequentClient,
  checkResellMeAiStockNow,
  sendResellMeStockWebhookAction,
  toggleResellMeFavoritePlanAction,
  answerCustomerQuestion,
  addManualRenewal,
  updateManualRenewal,
  upgradeManualRenewalToAnnualAction,
  quickExtendManualRenewalAction,
  cancelAndFreeManualRenewal,
  reassignFreeManualRenewal,
  sendManualRenewalDiscordAlert,
  deleteManualRenewal,
  addManualCommission,
  updateManualCommission,
  toggleManualCommissionPaid,
  deleteManualCommission,
  adminGlobalSearchApi,
  updateServiceDefaultPrices,
  sendDailyDiscordSummaryNow,
  addSalesStaffMemberAction,
  deleteSalesStaffMemberAction,
  auditVaultPricesNowAction,
  markVaultBannedWarrantyAction,
  replaceProviderWarrantyCredentialsAction,
  addVaultIncidentAction,
  deleteVaultIncidentAction,
  verifyOrderReceiptAiAdminAction,
  updateWarrantyTicketStatusAction,
  manageWhatsappQuickTemplatesAction,
  saveCustomerCrmNoteAction,
  updateStoreAvailabilityModeAction,
  updateDailySalesGoalAction,
  draftAdminWhatsappAiApi,
  analyzeDailyOperationsAiApi,
  createAdminPromoVideoAiApi,
  runDailyAutoVideoNowApi,
  handleDailyAutoVideoDecisionApi,
  getAiVideoGenerationProgressApi,
  resendAdminPromoVideoApi,
  saveVideoEmailConfigAction,
  swapVaultFromWarrantyTicketAction,
  toggleProductOnDemandStockAction,
  resolveStockAlertAction,
  createNeonBentoPosterApi,
  quickWhatsappDeliveryAssistantApi,
  getWeekendStockForecastAiApi,
  getMonthlyRenewalsCalendarApi,
  executeCounterQuickOrderAction,
  getNucleoOperativoAuditApi,
  forceNucleoOperativoSaveNowApi,
};

/**
 * Añade o actualiza un miembro del Personal de Ventas / Revendedor desde Vencimientos
 */
async function addSalesStaffMemberAction(req, res) {
  try {
    const { name, role, defaultCommissionBs, paymentMethod, whatsapp } = req.body || {};
    if (!name || !String(name).trim()) {
      return res.redirect(
        '/admin?error=Ingresa+el+nombre+del+personal+o+revendedor#control-renovaciones'
      );
    }

    let addedMember = null;
    await updateDB((data) => {
      const result = addSalesStaffMember(data, {
        name,
        role,
        defaultCommissionBs,
        paymentMethod,
        whatsapp,
      });
      addedMember = result.member;
      return data;
    });

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `✅ Personal/Vendedor "${addedMember ? addedMember.name : name}" añadido al selector de Vencimientos.`
      )}#control-renovaciones`
    );
  } catch (error) {
    console.error('[ADMIN addSalesStaffMemberAction ERROR]:', error);
    return res.redirect('/admin?error=Error+al+agregar+personal+de+ventas#control-renovaciones');
  }
}

/**
 * Elimina un miembro del Personal de Ventas / Revendedor desde Vencimientos
 */
async function deleteSalesStaffMemberAction(req, res) {
  try {
    const { staffId } = req.body || {};
    await updateDB((data) => {
      removeSalesStaffMember(data, staffId);
      return data;
    });
    return res.redirect(
      '/admin?notice=Personal+o+vendedor+eliminado+de+la+lista#control-renovaciones'
    );
  } catch (error) {
    console.error('[ADMIN deleteSalesStaffMemberAction ERROR]:', error);
    return res.redirect('/admin?error=Error+al+eliminar+personal#control-renovaciones');
  }
}

/**
 * Bot Auditor de Precios de Venta y Costo de la Bóveda bajo demanda
 */
async function auditVaultPricesNowAction(req, res) {
  try {
    let summary = null;
    await updateDB((data) => {
      if (!data.settings) data.settings = {};
      summary = auditAndSyncStreamingVaultPrices(
        data.streamingVault || [],
        data.settings,
        global.__RESELLME_AI_MONITOR__ ? global.__RESELLME_AI_MONITOR__.result : null
      );
      data.settings.lastVaultPriceAuditAt = summary.checkedAt;
      return data;
    });
    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `🤖 Bot revisó y sincronizó los precios de venta y costo de ${summary ? summary.totalAccountsAudited : 0} cuenta(s) en Bóveda.`
      )}#boveda-streaming`
    );
  } catch (error) {
    console.error('[ADMIN auditVaultPricesNowAction ERROR]:', error);
    return res.redirect('/admin?error=Error+al+revisar+precios+de+boveda#boveda-streaming');
  }
}

/**
 * Marca una cuenta en Bóveda / Control de Vencimientos como Baneada / En Garantía con el Proveedor o la reactiva
 */
async function markVaultBannedWarrantyAction(req, res) {
  try {
    const { vaultId, renewalId, status, note, returnAnchor } = req.body || {};
    const anchor = returnAnchor === 'control-renovaciones' ? '#control-renovaciones' : '#boveda-streaming';
    await updateDB((data) => {
      markVaultAccountBannedWarranty(
        data.streamingVault || [],
        data.manualRenewals || [],
        { vaultId, renewalId, status, note }
      );
      return data;
    });
    const msg =
      status === 'activa'
        ? '✅ Cuenta marcada como activa nuevamente.'
        : '🚨 Cuenta marcada como Baneada / En Garantía con el Proveedor (sin sumar costo extra).';
    return res.redirect(`/admin?notice=${encodeURIComponent(msg)}${anchor}`);
  } catch (error) {
    console.error('[ADMIN markVaultBannedWarrantyAction ERROR]:', error);
    return res.redirect('/admin?error=Error+al+actualizar+estado+de+garantia#boveda-streaming');
  }
}

/**
 * Registra el nuevo Correo y Contraseña entregados por el proveedor en garantía (sin duplicar costo)
 * y actualiza automáticamente tanto Bóveda como Control de Vencimientos
 */
async function replaceProviderWarrantyCredentialsAction(req, res) {
  try {
    const { vaultId, renewalId, newEmail, newPassword, note, returnAnchor } = req.body || {};
    const anchor = returnAnchor === 'control-renovaciones' ? '#control-renovaciones' : '#boveda-streaming';
    let result = null;
    await updateDB((data) => {
      result = replaceBannedVaultCredentialsFromProvider(
        data.streamingVault || [],
        data.manualRenewals || [],
        { vaultId, renewalId, newEmail, newPassword, note }
      );
      return data;
    });

    if (!result || !result.ok) {
      return res.redirect(
        `/admin?error=${encodeURIComponent((result && result.error) || 'No se pudo actualizar el reemplazo')}${anchor}`
      );
    }

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `🔄 Reemplazo por garantía guardado (${result.oldEmail || 'anterior'} → ${result.newEmail}) en Bóveda y Vencimientos sin costo extra.`
      )}${anchor}`
    );
  } catch (error) {
    console.error('[ADMIN replaceProviderWarrantyCredentialsAction ERROR]:', error);
    return res.redirect('/admin?error=Error+al+guardar+reemplazo+de+garantia#boveda-streaming');
  }
}

/**
 * Registra una incidencia / caída / baneo por proveedor en Bóveda y descuenta el costo de las ganancias netas
 * POST /admin/boveda/incidencias/agregar
 */
async function addVaultIncidentAction(req, res) {
  try {
    const { provider, service, affectedCount, costBs, reason } = req.body || {};
    const cleanProvider = String(provider || '').trim() || 'ResellMe';
    const cleanService = String(service || '').trim() || 'Streaming';
    const parsedCostBs = Math.max(0, Number(costBs || 0));
    const parsedAffected = Math.max(1, Number(affectedCount || 1));
    const cleanReason = String(reason || '').trim() || 'Caída / baneo de cuenta proveedor';

    await updateDB((data) => {
      if (!Array.isArray(data.vaultIncidents)) data.vaultIncidents = [];
      const usdRate = Number((data.settings && data.settings.usdExchangeRate) || 12.3);
      data.vaultIncidents.unshift({
        id: `inc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        provider: cleanProvider,
        service: cleanService,
        affectedCount: parsedAffected,
        costBs: Number(parsedCostBs.toFixed(2)),
        costUsd: Number((parsedCostBs / usdRate).toFixed(2)),
        reason: cleanReason,
        recordedBy: (req.session && req.session.user && req.session.user.nick) || 'Admin',
        createdAt: new Date().toISOString(),
      });
      return data;
    });

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `📉 Incidencia registrada (${cleanProvider} · ${cleanService} · -${parsedCostBs.toFixed(2)} Bs) y descontada de ganancias netas.`
      )}#boveda-incidencias`
    );
  } catch (error) {
    console.error('[ADMIN addVaultIncidentAction ERROR]:', error);
    return res.redirect('/admin?error=Error+al+registrar+incidencia#boveda-incidencias');
  }
}

/**
 * Elimina un registro de incidencia en Bóveda
 * POST /admin/boveda/incidencias/eliminar
 */
async function deleteVaultIncidentAction(req, res) {
  try {
    const { incidentId } = req.body || {};
    if (incidentId) {
      await updateDB((data) => {
        if (Array.isArray(data.vaultIncidents)) {
          data.vaultIncidents = data.vaultIncidents.filter((i) => i.id !== incidentId);
        }
        return data;
      });
    }
    return res.redirect(
      '/admin?notice=' + encodeURIComponent('🗑️ Incidencia eliminada y balance neto actualizado.') + '#boveda-incidencias'
    );
  } catch (error) {
    console.error('[ADMIN deleteVaultIncidentAction ERROR]:', error);
    return res.redirect('/admin?error=Error+al+eliminar+incidencia#boveda-incidencias');
  }
}

/**
 * Verificación IA de comprobante QR/Yape desde el Panel Admin (POST /admin/pedidos/verificar-comprobante-ia)
 */
async function verifyOrderReceiptAiAdminAction(req, res) {
  try {
    const orderId = req.body && req.body.orderId ? String(req.body.orderId).trim() : '';
    const orderCode = req.body && req.body.orderCode ? String(req.body.orderCode).trim().toUpperCase() : '';

    if (!orderId && !orderCode) {
      return res.status(400).json({ ok: false, error: 'Falta identificar el pedido a verificar.' });
    }

    const db = await readDB();
    const order = (db.orders || []).find(
      (o) =>
        (orderId && String(o.id || '') === orderId) ||
        (orderCode && String(o.code || '').toUpperCase() === orderCode)
    );

    if (!order) {
      return res.status(404).json({ ok: false, error: 'Pedido no encontrado.' });
    }

    if (!order.receiptImage) {
      return res.status(400).json({
        ok: false,
        error: 'Este pedido no tiene una imagen de comprobante QR/Yape adjunta.',
      });
    }

    const expectedAmountBs = Number(order.amountBs || 0);
    const verification = await verifySavedReceiptFileWithGemini(order.receiptImage, {
      expectedAmountBs,
      referenceDate: order.createdAt ? new Date(order.createdAt) : new Date(),
    });

    if (verification && verification.detectedReference) {
      const dup = checkDuplicateReceiptReference(
        db.orders || [],
        verification.detectedReference,
        order.id
      );
      if (dup.isDuplicate) {
        verification.isDuplicateReference = true;
        verification.duplicateOrderCode = dup.matchedOrderCode;
        verification.isValid = false;
        if (!Array.isArray(verification.rejectionReasons)) {
          verification.rejectionReasons = [];
        }
        const dupMsg = `Referencia duplicada: "${verification.detectedReference}" ya se usó en ${dup.matchedOrderCode}.`;
        if (!verification.rejectionReasons.includes(dupMsg)) {
          verification.rejectionReasons.push(dupMsg);
        }
        verification.summaryMessage = `⚠️ ALERTA DUPLICADO: ${dupMsg}`;
      }
    }

    verification.verifiedByAdminAt = new Date().toISOString();

    await updateDB((data) => {
      const target = (data.orders || []).find((o) => String(o.id || '') === String(order.id || ''));
      if (target) {
        target.aiVerification = verification;
        if (verification.detectedReference && !target.receiptReference) {
          target.receiptReference = verification.detectedReference;
        }
      }
      return data;
    });

    return res.status(200).json({
      ok: true,
      orderId: order.id,
      orderCode: order.code,
      expectedAmountBs,
      verification,
    });
  } catch (error) {
    console.error('[ADMIN verifyOrderReceiptAiAdminAction ERROR]:', error);
    return res.status(500).json({
      ok: false,
      error: 'Error al analizar el comprobante con IA. Intenta de nuevo.',
    });
  }
}

/**
 * 2.2 — Actualiza el estado de un Ticket de Garantía reportado por cliente (POST /admin/garantias/resolver)
 */
async function updateWarrantyTicketStatusAction(req, res) {
  try {
    const ticketId = req.body && req.body.ticketId ? String(req.body.ticketId).trim() : '';
    const nextStatusRaw = req.body && req.body.status ? String(req.body.status).trim() : 'resuelto';
    const allowedStatuses = ['abierto', 'en_revision', 'resuelto'];
    const nextStatus = allowedStatuses.includes(nextStatusRaw) ? nextStatusRaw : 'resuelto';
    const resolutionNote =
      req.body && req.body.resolutionNote ? String(req.body.resolutionNote).trim().slice(0, 320) : '';

    if (!ticketId) {
      return res.redirect('/admin?error=Ticket+de+garant%C3%ADa+inv%C3%A1lido#tickets-garantia-admin');
    }

    let updatedCode = ticketId;
    await updateDB((data) => {
      if (!Array.isArray(data.warrantyTickets)) return data;
      const t = data.warrantyTickets.find((item) => item.id === ticketId || item.ticketCode === ticketId);
      if (t) {
        t.status = nextStatus;
        if (resolutionNote) {
          t.adminResolutionNote = resolutionNote;
        }
        t.handledBy = (req.session && req.session.user && req.session.user.nick) || 'Jhoel';
        t.updatedAt = new Date().toISOString();
        if (nextStatus === 'resuelto') {
          t.resolvedAt = new Date().toISOString();
        }
        updatedCode = t.ticketCode || t.orderCode || ticketId;

        if (!Array.isArray(data.adminAuditLogs)) data.adminAuditLogs = [];
        data.adminAuditLogs.unshift(
          createAuditLogEntry(
            req.session ? req.session.user : null,
            'GARANTIA_TICKET',
            `Actualizó ticket de garantía ${updatedCode} (${t.orderCode}) a "${nextStatus}"${resolutionNote ? ' · ' + resolutionNote : ''}`
          )
        );
      }
      return data;
    });

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `Ticket de Garantía ${updatedCode} actualizado a estado: ${nextStatus.toUpperCase()}.`
      )}#tickets-garantia-admin`
    );
  } catch (error) {
    console.error('[ADMIN updateWarrantyTicketStatusAction ERROR]:', error);
    return res.redirect('/admin?error=Error+al+actualizar+ticket+de+garant%C3%ADa#tickets-garantia-admin');
  }
}

/**
 * #20 — Agregar o eliminar plantillas rápidas de WhatsApp (POST /admin/plantillas-whatsapp)
 */
async function manageWhatsappQuickTemplatesAction(req, res) {
  try {
    const action = String((req.body && req.body.action) || 'add').trim().toLowerCase();
    const templateId = String((req.body && req.body.templateId) || '').trim();
    const title = String((req.body && req.body.title) || '').trim().slice(0, 60);
    const category = String((req.body && req.body.category) || 'General').trim().slice(0, 28);
    const body = String((req.body && req.body.body) || '').trim().slice(0, 420);

    await updateDB((data) => {
      if (!data.settings) data.settings = {};
      if (!Array.isArray(data.settings.whatsappQuickTemplates) || data.settings.whatsappQuickTemplates.length === 0) {
        data.settings.whatsappQuickTemplates = getDefaultWhatsappQuickTemplates();
      }
      if (action === 'delete' && templateId) {
        data.settings.whatsappQuickTemplates = data.settings.whatsappQuickTemplates.filter(
          (t) => t && t.id !== templateId
        );
      } else if (title && body) {
        data.settings.whatsappQuickTemplates.unshift({
          id: `tpl_${Date.now()}`,
          title,
          category: category || 'General',
          body,
        });
        if (data.settings.whatsappQuickTemplates.length > 25) {
          data.settings.whatsappQuickTemplates = data.settings.whatsappQuickTemplates.slice(0, 25);
        }
      }
      return data;
    });

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        action === 'delete' ? 'Plantilla de WhatsApp eliminada.' : `Plantilla "${title}" guardada.`
      )}#plantillas-whatsapp-admin`
    );
  } catch (error) {
    console.error('[ADMIN manageWhatsappQuickTemplatesAction ERROR]:', error);
    return res.redirect('/admin?error=No+se+pudo+actualizar+la+plantilla+de+WhatsApp#plantillas-whatsapp-admin');
  }
}

/**
 * #23 — Guardar nota interna del equipo en la Ficha de Cliente / Mini-CRM (POST /admin/clientes/nota)
 */
async function saveCustomerCrmNoteAction(req, res) {
  try {
    const customerKey = String((req.body && req.body.customerKey) || '').trim().toLowerCase().slice(0, 120);
    const internalNote = String((req.body && req.body.internalNote) || '').trim().slice(0, 320);

    if (!customerKey) {
      return res.redirect('/admin?error=Cliente+inv%C3%A1lido#mini-crm-clientes');
    }

    await updateDB((data) => {
      if (!data.customerCrmNotes || typeof data.customerCrmNotes !== 'object') {
        data.customerCrmNotes = {};
      }
      if (internalNote) {
        data.customerCrmNotes[customerKey] = internalNote;
      } else {
        delete data.customerCrmNotes[customerKey];
      }
      if (!Array.isArray(data.adminAuditLogs)) data.adminAuditLogs = [];
      data.adminAuditLogs.unshift(
        createAuditLogEntry(
          req.session ? req.session.user : null,
          'CRM_NOTA',
          `Actualizó nota interna del cliente ${customerKey}`
        )
      );
      return data;
    });

    return res.redirect(
      `/admin?notice=${encodeURIComponent('Nota interna guardada en la ficha del cliente.')}#mini-crm-clientes`
    );
  } catch (error) {
    console.error('[ADMIN saveCustomerCrmNoteAction ERROR]:', error);
    return res.redirect('/admin?error=Error+al+guardar+nota+del+cliente#mini-crm-clientes');
  }
}

/**
 * #24 — Modo "Solo Reservas / Mantenimiento" (POST /admin/modo-reservas)
 */
async function updateStoreAvailabilityModeAction(req, res) {
  try {
    const rawMode = String((req.body && req.body.mode) || 'open').trim().toLowerCase();
    const mode = ['open', 'reservations', 'maintenance'].includes(rawMode) ? rawMode : 'open';
    const bannerMessage = String((req.body && req.body.bannerMessage) || '').trim().slice(0, 220);
    const etaText = String((req.body && req.body.etaText) || '').trim().slice(0, 80);

    await updateDB((data) => {
      if (!data.settings) data.settings = {};
      data.settings.storeAvailability = {
        mode,
        bannerMessage,
        etaText,
        updatedAt: new Date().toISOString(),
      };
      data.settings.maintenanceMode = mode === 'maintenance';
      if (mode === 'open') {
        data.settings.adminOnline = true;
      }
      if (!Array.isArray(data.adminAuditLogs)) data.adminAuditLogs = [];
      data.adminAuditLogs.unshift(
        createAuditLogEntry(
          req.session ? req.session.user : null,
          'MODO_TIENDA',
          `Cambió disponibilidad de tienda a "${mode}"${etaText ? ' (Regreso: ' + etaText + ')' : ''}`
        )
      );
      return data;
    });

    const modeLabels = {
      open: 'Tienda Abierta (entrega normal)',
      reservations: 'Modo Solo Reservas activado',
      maintenance: 'Modo Mantenimiento activado',
    };

    return res.redirect(
      `/admin?notice=${encodeURIComponent(modeLabels[mode] || 'Modo actualizado.')}#modo-reservas-admin`
    );
  } catch (error) {
    console.error('[ADMIN updateStoreAvailabilityModeAction ERROR]:', error);
    return res.redirect('/admin?error=Error+al+cambiar+el+modo+de+la+tienda#modo-reservas-admin');
  }
}

/**
 * #7 — Actualizar meta diaria de ventas en Bs (POST /admin/meta-diaria)
 */
async function updateDailySalesGoalAction(req, res) {
  try {
    const rawGoal = Number((req.body && req.body.dailySalesGoalBs) || 500);
    const cleanGoal = Number.isFinite(rawGoal) ? Math.min(100000, Math.max(50, Math.round(rawGoal))) : 500;

    await updateDB((data) => {
      if (!data.settings) data.settings = {};
      data.settings.dailySalesGoalBs = cleanGoal;
      if (!Array.isArray(data.adminAuditLogs)) data.adminAuditLogs = [];
      data.adminAuditLogs.unshift(
        createAuditLogEntry(
          req.session ? req.session.user : null,
          'META_DIARIA',
          `Actualizó meta de ventas del día a ${cleanGoal} Bs`
        )
      );
      return data;
    });

    return res.redirect(
      `/admin?notice=${encodeURIComponent(`Meta de ventas del día fijada en ${cleanGoal} Bs.`)}`
    );
  } catch (error) {
    console.error('[ADMIN updateDailySalesGoalAction ERROR]:', error);
    return res.redirect('/admin?error=No+se+pudo+actualizar+la+meta+diaria');
  }
}

/**
 * IA #2 — Redactor IA de Mensajes WhatsApp en Admin (POST /admin/ia/redactar-whatsapp)
 */
async function draftAdminWhatsappAiApi(req, res) {
  try {
    const db = await readDB();
    const cashierName = (db.settings && db.settings.cashierName) || 'Jhoel';
    const body = req.body || {};
    const result = await draftWhatsappMessageWithAI({
      purpose: String(body.purpose || 'renovacion').trim().toLowerCase(),
      clientName: String(body.clientName || '').trim().slice(0, 80),
      serviceName: String(body.serviceName || '').trim().slice(0, 80),
      packageName: String(body.packageName || '').trim().slice(0, 80),
      expiresDate: String(body.expiresDate || '').trim().slice(0, 40),
      amountBs: String(body.amountBs || '').trim().slice(0, 20),
      customContext: String(body.customContext || '').trim().slice(0, 240),
      cashierName,
    });
    if (!result.ok) {
      return res.status(result.status || 502).json({
        ok: false,
        error: result.error || 'No se pudo redactar el mensaje con IA.',
      });
    }
    return res.status(200).json(result);
  } catch (error) {
    console.error('[ADMIN draftAdminWhatsappAiApi ERROR]:', error);
    return res.status(500).json({ ok: false, error: 'Error interno al redactar con IA.' });
  }
}

/**
 * IA #3 — Analista IA del Día en Admin (POST /admin/ia/resumen-dia)
 */
async function analyzeDailyOperationsAiApi(req, res) {
  try {
    const db = await readDB();
    const goalProgress = buildDailySalesGoalProgress(db.orders || [], db.settings || {});
    const waitQueue = buildOrderWaitQueueInfo(db.orders || [], Date.now(), 5);
    const radar = buildStreamingRenewalRadar(db, { daysThreshold: 7 });
    const syncedProducts = syncPublicProductsStockWithVault(db.products || [], db.streamingVault || []);
    const lowStockProducts = syncedProducts
      .filter((p) => typeof p.stockCount === 'number' && p.stockCount <= 3)
      .map((p) => `${p.name} (stock: ${p.stockCount})`);

    const counts = {};
    (db.orders || []).forEach((o) => {
      if (o && !o.isTestNotification && o.status === 'entregado' && o.gameName) {
        counts[o.gameName] = (counts[o.gameName] || 0) + 1;
      }
    });
    const topProducts = Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, qty]) => `${name} (${qty})`);

    const result = await analyzeDailyOperationsWithAI({
      goalProgress,
      waitQueue,
      radarSummary: radar.summary,
      lowStockProducts,
      topProducts,
    });

    if (!result.ok) {
      return res.status(result.status || 502).json({
        ok: false,
        error: result.error || 'No se pudo analizar el día con IA.',
      });
    }
    return res.status(200).json(result);
  } catch (error) {
    console.error('[ADMIN analyzeDailyOperationsAiApi ERROR]:', error);
    return res.status(500).json({ ok: false, error: 'Error interno al analizar operaciones con IA.' });
  }
}

/**
 * Estudio de Videos IA — Crear video vertical (9:16, <=40s, Voz IA + Texto + Precios + QR/Yape/Binance + Teléfono)
 * POST /admin/ia/crear-video
 */
async function createAdminPromoVideoAiApi(req, res) {
  try {
    const db = await readDB();
    const body = req.body || {};
    const ideaPrompt = String(body.ideaPrompt || '').trim().slice(0, 320);
    const productSlug = String(body.productSlug || '').trim().slice(0, 80);
    const voiceName = String(body.voiceName || 'Roger').trim();
    const sendNotifications = body.sendNotifications !== false && body.sendNotifications !== 'false';

    if (!ideaPrompt && !productSlug) {
      return res.status(400).json({
        ok: false,
        error: 'Escribe una idea para el video o selecciona un producto del catálogo.',
      });
    }

    const syncedProducts = syncPublicProductsStockWithVault(db.products || [], db.streamingVault || []);
    const isFlashMode = body.isFlashSale === true || body.isFlashSale === 'true' || body.mode === 'flash';
    const flashSale = isFlashMode
      ? {
          flashBadge: String(body.flashBadge || 'Solo por hoy fin de semana').trim().slice(0, 60),
          originalPriceBs: Number(body.originalPriceBs || 0),
          offerPriceBs: Number(body.offerPriceBs || 0),
          offerHeadline: String(body.offerHeadline || ideaPrompt || '').trim().slice(0, 140),
        }
      : null;

    const videoRecord = await generateStorePromoVideo({
      ideaPrompt,
      productSlug,
      voiceName,
      triggerType: isFlashMode ? 'flash-sale-admin' : 'manual-admin',
      sendNotifications,
      flashSale,
      db: { ...db, products: syncedProducts },
    });

    await updateDB((data) => {
      if (!data.settings) data.settings = {};
      if (!Array.isArray(data.aiVideos)) data.aiVideos = [];
      data.aiVideos.unshift(videoRecord);
      if (data.aiVideos.length > 25) {
        data.aiVideos = data.aiVideos.slice(0, 25);
      }
      const basePromptState = buildDailyVideoPromptState(data);
      if (videoRecord.colorThemeKey) {
        data.settings.lastVideoTheme = videoRecord.colorThemeKey;
      }
      if (videoRecord.bentoLayoutKey) {
        data.settings.lastVideoLayout = videoRecord.bentoLayoutKey;
      }
      data.settings.dailyVideoPromptState = {
        ...basePromptState,
        status: 'prompt_created',
        automatico_diario_cancelado: true,
        decidedAt: new Date().toISOString(),
        createdVideoId: videoRecord.id,
      };
      if (!Array.isArray(data.adminAuditLogs)) data.adminAuditLogs = [];
      data.adminAuditLogs.unshift(
        createAuditLogEntry(
          req.session ? req.session.user : null,
          'VIDEO_IA',
          `Creó video TikTok/Reels de ${videoRecord.productName} (${videoRecord.durationSeconds}s · ${videoRecord.colorThemeKey || 'DINÁMICO'})`
        )
      );
      return data;
    });

    return res.status(200).json({
      ok: true,
      video: videoRecord,
    });
  } catch (error) {
    console.error('[ADMIN createAdminPromoVideoAiApi ERROR]:', error);
    return res.status(500).json({
      ok: false,
      error: 'No se pudo generar el video con IA en este momento. Intenta nuevamente.',
    });
  }
}

/**
 * Estudio de Videos IA — Ejecutar la creación automática después de que el admin confirma
 * "Crear un video automáticamente" (elige producto de la página, lee precios, duración y perfil/cuenta completa)
 * POST /admin/ia/ejecutar-video-diario
 */
async function runDailyAutoVideoNowApi(req, res) {
  try {
    const preferredProductSlug = String((req.body && req.body.productSlug) || '').trim();
    const result = await checkAndRunDailyAutoVideo({
      readDB,
      updateDB,
      forceRun: true,
      executeAutoCreation: true,
      preferredProductSlug,
    });
    if (!result || !result.video) {
      return res.status(500).json({
        ok: false,
        error: (result && (result.error || result.reason)) || 'No se pudo generar el video automático.',
      });
    }
    return res.status(200).json({
      ok: true,
      video: result.video,
      promptState: result.promptState,
    });
  } catch (error) {
    console.error('[ADMIN runDailyAutoVideoNowApi ERROR]:', error);
    return res.status(500).json({
      ok: false,
      error: 'Error al ejecutar la generación automática de video.',
    });
  }
}

/**
 * Estudio de Videos IA — Procesar la respuesta del Admin a la consulta diaria:
 * "¿Quieres crear un video automáticamente o deseas crearlo tú con un prompt?"
 * POST /admin/ia/decision-video-diario
 * body.decision:
 *  - 'prompt': Cancela la creación automática de hoy y espera que el admin ingrese su prompt en la página.
 *  - 'auto': Elige automáticamente un producto de la tienda, lee precios/duración/perfil o cuenta completa y crea el video.
 *  - 'ask': Envía el mensaje de consulta diaria a Discord y correo sin crear el video todavía.
 */
async function handleDailyAutoVideoDecisionApi(req, res) {
  try {
    const decision = String((req.body && req.body.decision) || 'prompt').trim().toLowerCase();
    const preferredProductSlug = String((req.body && req.body.productSlug) || '').trim();

    if (decision === 'prompt' || decision === 'cancel') {
      let updatedPromptState = null;
      await updateDB((data) => {
        if (!data.settings) data.settings = {};
        const base = buildDailyVideoPromptState(data);
        updatedPromptState = {
          ...base,
          status: 'cancelled_waiting_prompt',
          decidedAt: new Date().toISOString(),
        };
        data.settings.dailyVideoPromptState = updatedPromptState;
        return data;
      });

      return res.status(200).json({
        ok: true,
        mode: 'cancelled_waiting_prompt',
        promptState: updatedPromptState,
        message:
          'Creación automática cancelada. El sistema queda esperando tu prompt personalizado en esta página.',
      });
    }

    if (decision === 'auto') {
      const result = await checkAndRunDailyAutoVideo({
        readDB,
        updateDB,
        forceRun: true,
        executeAutoCreation: true,
        preferredProductSlug,
      });
      if (!result || !result.video) {
        return res.status(500).json({
          ok: false,
          error: (result && (result.error || result.reason)) || 'No se pudo crear el video automático.',
        });
      }
      return res.status(200).json({
        ok: true,
        mode: 'auto_video_created',
        video: result.video,
        promptState: result.promptState,
      });
    }

    // decision === 'ask': enviar mensaje de consulta ("¿Quieres crear un video automáticamente o deseas crearlo tú con un prompt?")
    const askResult = await checkAndRunDailyAutoVideo({
      readDB,
      updateDB,
      forceRun: true,
      executeAutoCreation: false,
    });
    return res.status(200).json({
      ok: true,
      mode: 'question_sent',
      promptState: askResult.promptState,
      message:
        'Consulta enviada a Discord y correo: "¿Quieres crear un video automáticamente o deseas crearlo tú con un prompt?"',
    });
  } catch (error) {
    console.error('[ADMIN handleDailyAutoVideoDecisionApi ERROR]:', error);
    return res.status(500).json({
      ok: false,
      error: 'Error al procesar la decisión del video diario.',
    });
  }
}

/**
 * Estudio de Videos IA — Reenviar un video ya generado a Discord y al correo zjosejhoel@gmail.com
 * POST /admin/ia/reenviar-video
 */
async function resendAdminPromoVideoApi(req, res) {
  try {
    const videoId = String((req.body && req.body.videoId) || '').trim();
    const db = await readDB();
    const videos = Array.isArray(db.aiVideos) ? db.aiVideos : [];
    const target = videos.find((v) => v && v.id === videoId) || videos[0];

    if (!target) {
      return res.status(404).json({ ok: false, error: 'No se encontró el video solicitado.' });
    }

    const [discordRes, emailRes] = await Promise.all([
      sendGeneratedVideoToDiscord(target, db.settings || {}),
      sendGeneratedVideoByEmail(target, db.settings || {}),
    ]);

    await updateDB((data) => {
      const found = (data.aiVideos || []).find((v) => v && v.id === target.id);
      if (found) {
        found.discordSent = Boolean(discordRes && discordRes.sent);
        found.emailSent = Boolean(emailRes && emailRes.sent);
        found.emailStatusNote =
          (emailRes && emailRes.reason) || (emailRes && emailRes.sent ? `Enviado a ${emailRes.recipient}` : '');
      }
      return data;
    });

    return res.status(200).json({
      ok: true,
      discordSent: Boolean(discordRes && discordRes.sent),
      emailSent: Boolean(emailRes && emailRes.sent),
      emailStatusNote:
        (emailRes && emailRes.reason) || (emailRes && emailRes.sent ? `Enviado a ${emailRes.recipient}` : ''),
    });
  } catch (error) {
    console.error('[ADMIN resendAdminPromoVideoApi ERROR]:', error);
    return res.status(500).json({ ok: false, error: 'No se pudo reenviar el video.' });
  }
}

/**
 * Estudio de Videos IA — Guardar correo destino, clave SMTP Gmail y clave opcional de ElevenLabs
 * POST /admin/ia/config-correo-video
 */
async function saveVideoEmailConfigAction(req, res) {
  try {
    const body = req.body || {};
    const videoNotificationEmail = String(body.videoNotificationEmail || 'zjosejhoel@gmail.com').trim().slice(0, 120);
    const smtpUser = String(body.smtpUser || 'zjosejhoel@gmail.com').trim().slice(0, 120);
    const smtpPass = String(body.smtpPass || '').trim().slice(0, 120);
    const elevenLabsApiKey = String(body.elevenLabsApiKey || '').trim().slice(0, 160);

    await updateDB((data) => {
      if (!data.settings) data.settings = {};
      data.settings.videoNotificationEmail = videoNotificationEmail || 'zjosejhoel@gmail.com';
      data.settings.smtpUser = smtpUser || 'zjosejhoel@gmail.com';
      if (smtpPass) {
        data.settings.smtpPass = smtpPass;
      }
      if (elevenLabsApiKey) {
        data.settings.elevenLabsApiKey = elevenLabsApiKey;
      }
      return data;
    });

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `Configuración de voz IA y envío automático de videos actualizada (${videoNotificationEmail}).`
      )}#estudio-videos-ia`
    );
  } catch (error) {
    console.error('[ADMIN saveVideoEmailConfigAction ERROR]:', error);
    return res.redirect('/admin?error=No+se+pudo+guardar+la+configuraci%C3%B3n+de+correo#estudio-videos-ia');
  }
}

/**
 * Estudio de Videos IA — Devuelve el progreso en vivo (1/100% a 100/100%) y tiempo de espera aproximado
 * GET /admin/ia/progreso-video
 */
function getAiVideoGenerationProgressApi(_req, res) {
  try {
    const progress = getVideoGenerationProgress();
    return res.status(200).json({
      ok: true,
      progress,
    });
  } catch (error) {
    return res.status(200).json({
      ok: true,
      progress: {
        active: false,
        percent: 0,
        fractionText: '0/100%',
        stageLabel: 'En espera',
        etaSeconds: 0,
        etaText: 'Tiempo de espera: 0 segundos',
      },
    });
  }
}

/**
 * Admin & Bóveda #1 — Swap de Bóveda en 1 Clic desde un Ticket de Garantía
 * POST /admin/garantias/swap-boveda
 */
async function swapVaultFromWarrantyTicketAction(req, res) {
  const wantsJson =
    (req.headers && req.headers.accept && req.headers.accept.includes('application/json')) ||
    (req.headers && req.headers['content-type'] && req.headers['content-type'].includes('application/json'));

  try {
    const ticketId = String((req.body && req.body.ticketId) || '').trim();
    const vaultSelection = String((req.body && req.body.vaultSelection) || '').trim();
    const adminNick = (req.session && req.session.user && req.session.user.nick) || 'Jhoel';

    let swapResult = null;
    await updateDB((data) => {
      if (!Array.isArray(data.streamingVault)) data.streamingVault = [];
      if (!Array.isArray(data.orders)) data.orders = [];
      if (!Array.isArray(data.warrantyTickets)) data.warrantyTickets = [];

      swapResult = executeTicketVaultSwap(
        data.streamingVault,
        data.orders,
        data.warrantyTickets,
        { ticketId, vaultSelection, adminNick, nowDate: new Date() }
      );

      if (swapResult && swapResult.ok) {
        if (!Array.isArray(data.adminAuditLogs)) data.adminAuditLogs = [];
        data.adminAuditLogs.unshift(
          createAuditLogEntry(
            req.session ? req.session.user : null,
            'GARANTIA_SWAP_BOVEDA',
            `Swap 1-Clic en ticket ${swapResult.ticketCode} (${swapResult.orderCode || 'N/A'}) -> asignó ${swapResult.newEmail} (${swapResult.newProfileLabel})${swapResult.markedOldAccountEmail ? ' y marcó caída ' + swapResult.markedOldAccountEmail : ''}`
          )
        );
      }
      return data;
    });

    if (!swapResult || !swapResult.ok) {
      const errMsg = (swapResult && swapResult.error) || 'No se pudo completar el reemplazo desde la Bóveda.';
      if (wantsJson) return res.status(400).json({ ok: false, error: errMsg });
      return res.redirect(`/admin?error=${encodeURIComponent(errMsg)}#tickets-garantia-admin`);
    }

    // Enviar también notificación automática a Discord del Swap de Bóveda en 1 clic
    try {
      const freshDb = await readDB();
      const webhookUrl =
        (freshDb.settings && freshDb.settings.discordWebhookUrl) || DEFAULT_DISCORD_WEBHOOK_URL;
      if (webhookUrl && typeof fetch === 'function') {
        fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: 'GAMERECHARGES · Garantía 1-Clic',
            embeds: [
              {
                title: `🔄 Swap de Bóveda Ejecutado · ${swapResult.ticketCode}`,
                color: 0x10b981,
                description: `Se asignó automáticamente un nuevo perfil libre de la Bóveda para el pedido **${swapResult.orderCode || 'N/A'}**.`,
                fields: [
                  { name: 'Nuevo Acceso', value: `\`${swapResult.newEmail}\` (${swapResult.newProfileLabel})`, inline: true },
                  { name: 'Atendido por', value: adminNick, inline: true },
                  { name: 'Cuenta anterior', value: swapResult.markedOldAccountEmail || 'Sin vínculo previo', inline: false },
                ],
                timestamp: new Date().toISOString(),
              },
            ],
          }),
        }).catch(() => {});
      }
    } catch {}

    if (wantsJson) {
      return res.status(200).json({ ok: true, swap: swapResult });
    }
    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `Swap completado para ${swapResult.ticketCode}: asignado ${swapResult.newEmail} (${swapResult.newProfileLabel}). Notificado a Discord y listo para enviar por WhatsApp.`
      )}#tickets-garantia-admin`
    );
  } catch (error) {
    console.error('[ADMIN swapVaultFromWarrantyTicketAction ERROR]:', error);
    if (wantsJson) {
      return res.status(500).json({ ok: false, error: 'Error interno al ejecutar el Swap de Bóveda.' });
    }
    return res.redirect('/admin?error=Error+al+ejecutar+el+Swap+de+B%C3%B3veda#tickets-garantia-admin');
  }
}

/**
 * Admin & Bóveda #2 — Toggle rápido entre "A pedido (0)" y "En stock (+5)"
 * POST /admin/catalogo/toggle-a-pedido
 */
async function toggleProductOnDemandStockAction(req, res) {
  try {
    const slug = String((req.body && req.body.slug) || '').trim().toLowerCase();
    const mode = String((req.body && req.body.mode) || 'a_pedido').trim().toLowerCase();
    const customStock = req.body && req.body.stockCount !== undefined ? parseInt(req.body.stockCount, 10) : NaN;

    if (!slug) {
      return res.redirect('/admin?error=Producto+inv%C3%A1lido#radar-salud-boveda');
    }

    let updatedName = slug;
    let nextStockValue = 0;

    await updateDB((data) => {
      const prod = (data.products || []).find((p) => String(p.slug || '').toLowerCase() === slug);
      if (!prod) return data;

      updatedName = prod.name;
      if (mode === 'a_pedido') {
        prod.stockCount = 0;
        prod.inStock = false;
        prod.forceOnDemand = true;
        nextStockValue = 0;
      } else {
        const restockQty = Number.isFinite(customStock) && customStock > 0 ? customStock : 5;
        prod.stockCount = restockQty;
        prod.inStock = true;
        prod.forceOnDemand = false;
        nextStockValue = restockQty;
      }

      if (!Array.isArray(data.adminAuditLogs)) data.adminAuditLogs = [];
      data.adminAuditLogs.unshift(
        createAuditLogEntry(
          req.session ? req.session.user : null,
          'RADAR_STOCK_PEDIDO',
          nextStockValue === 0
            ? `Puso "${prod.name}" en modo A PEDIDO (0 stock, pedido directo por WhatsApp).`
            : `Repuso "${prod.name}" a stock inmediato (${nextStockValue} disp.).`
        )
      );
      return data;
    });

    const msg =
      nextStockValue === 0
        ? `"${updatedName}" ahora figura como A PEDIDO (botón directo a WhatsApp con QR).`
        : `"${updatedName}" repuesto a stock inmediato (${nextStockValue} disponibles).`;

    return res.redirect(`/admin?notice=${encodeURIComponent(msg)}#radar-salud-boveda`);
  } catch (error) {
    console.error('[ADMIN toggleProductOnDemandStockAction ERROR]:', error);
    return res.redirect('/admin?error=Error+al+cambiar+estado+de+stock#radar-salud-boveda');
  }
}

/**
 * Admin & Bóveda #2 — Resolver o eliminar una alerta de la Lista de Espera ("Avísame por WhatsApp")
 * POST /admin/alertas-stock/resolver
 */
async function resolveStockAlertAction(req, res) {
  try {
    const alertId = String((req.body && req.body.alertId) || '').trim();
    const action = String((req.body && req.body.action) || 'avisado').trim().toLowerCase();
    if (!alertId) {
      return res.redirect('/admin?error=Alerta+inv%C3%A1lida#radar-salud-boveda');
    }

    await updateDB((data) => {
      if (!Array.isArray(data.stockAlerts)) return data;
      if (action === 'delete') {
        data.stockAlerts = data.stockAlerts.filter((a) => a && a.id !== alertId);
      } else {
        const found = data.stockAlerts.find((a) => a && a.id === alertId);
        if (found) {
          found.status = 'avisado';
          found.notifiedAt = new Date().toISOString();
        }
      }
      return data;
    });

    const noticeMsg =
      action === 'delete'
        ? 'Alerta eliminada de la lista de espera.'
        : 'Alerta marcada como avisada por WhatsApp.';

    return res.redirect(`/admin?notice=${encodeURIComponent(noticeMsg)}#radar-salud-boveda`);
  } catch (error) {
    console.error('[ADMIN resolveStockAlertAction ERROR]:', error);
    return res.redirect('/admin?error=Error+al+actualizar+la+alerta+de+stock#radar-salud-boveda');
  }
}

/**
 * IA Comercial #1 — Generador IA de Pósters e Imágenes Promocionales 1080x1350 (PNG + JPG)
 * POST /admin/ia/crear-poster
 */
async function createNeonBentoPosterApi(req, res) {
  try {
    const db = await readDB();
    const body = req.body || {};
    const productSlug = String(body.productSlug || '').trim();
    const ideaPrompt = String(body.ideaPrompt || '').trim().slice(0, 260);
    const comboSlugs = Array.isArray(body.comboSlugs)
      ? body.comboSlugs.map((s) => String(s || '').trim()).filter(Boolean)
      : String(body.comboSlugs || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
    const isFlashSale = body.isFlashSale === true || body.isFlashSale === 'true';
    const flashSale = isFlashSale
      ? {
          flashBadge: String(body.flashBadge || 'OFERTA RELÁMPAGO HOY').trim(),
          originalPriceBs: Number(body.originalPriceBs || 0),
          offerPriceBs: Number(body.offerPriceBs || 0),
          offerSubtitle: String(body.offerSubtitle || '').trim(),
        }
      : null;

    const syncedProducts = syncPublicProductsStockWithVault(db.products || [], db.streamingVault || []);
    const poster = generateNeonBentoPromoPoster({
      productSlug,
      comboSlugs,
      ideaPrompt,
      flashSale,
      customHeadline: String(body.customHeadline || '').trim(),
      customBadge: String(body.customBadge || '').trim(),
      products: syncedProducts,
      settings: db.settings || {},
    });

    await updateDB((data) => {
      if (!Array.isArray(data.aiPosters)) data.aiPosters = [];
      data.aiPosters.unshift(poster);
      if (data.aiPosters.length > 20) data.aiPosters = data.aiPosters.slice(0, 20);
      return data;
    });

    return res.status(200).json({ ok: true, poster });
  } catch (error) {
    console.error('[ADMIN createNeonBentoPosterApi ERROR]:', error);
    return res.status(500).json({ ok: false, error: 'No se pudo renderizar el póster 1080x1350.' });
  }
}

/**
 * IA Comercial #4 — Asistente IA de Respuestas Rápidas para WhatsApp en el Panel Admin
 * POST /admin/ia/respuesta-rapida-whatsapp
 */
async function quickWhatsappDeliveryAssistantApi(req, res) {
  try {
    const db = await readDB();
    const body = req.body || {};
    const orderId = String(body.orderId || '').trim();
    const ticketId = String(body.ticketId || '').trim();
    const mode = String(body.mode || 'delivery').trim();
    const extraInstruction = String(body.extraInstruction || '').trim().slice(0, 200);

    let order = orderId
      ? (db.orders || []).find((o) => o && (o.id === orderId || o.code === orderId)) || null
      : null;
    const ticket = ticketId
      ? (db.warrantyTickets || []).find((t) => t && (t.id === ticketId || t.code === ticketId)) || null
      : null;

    if (!order && ticket && ticket.orderCode) {
      order = (db.orders || []).find((o) => o && o.code === ticket.orderCode) || null;
    }

    // Buscar credenciales vinculadas en la Bóveda Streaming por teléfono, correo o servicio
    let vaultMatch = null;
    const targetPhoneDigits = String((order && order.whatsapp) || (ticket && ticket.whatsapp) || '').replace(/\D/g, '');
    const targetLast8 = targetPhoneDigits.slice(-8);
    const targetService = String((order && order.gameName) || (ticket && ticket.gameName) || '').toLowerCase();

    if (Array.isArray(db.streamingVault)) {
      for (const acc of db.streamingVault) {
        if (!acc || !Array.isArray(acc.profiles)) continue;
        const prof = acc.profiles.find((p) => {
          if (!p) return false;
          const pDigits = String(p.clientPhone || '').replace(/\D/g, '');
          if (targetLast8 && pDigits && pDigits.slice(-8) === targetLast8) return true;
          if (order && order.deliveredEmail && acc.email === order.deliveredEmail) return true;
          return false;
        });
        if (prof) {
          vaultMatch = {
            serviceName: acc.serviceName || acc.service || targetService,
            email: acc.email || '',
            password: acc.password || '',
            profileLabel: prof.label || `Perfil ${prof.profileIndex || 1}`,
            pin: prof.pin || '',
            expiresAt: prof.expiresAt || acc.expiresAt || '',
          };
          break;
        }
      }
    }

    const result = await draftQuickWhatsappReplyWithGemini({
      order,
      ticket,
      vaultMatch,
      settings: db.settings || {},
      mode: ticket ? 'warranty_swap' : mode,
      extraInstruction,
    });

    return res.status(200).json({ ok: true, ...result });
  } catch (error) {
    console.error('[ADMIN quickWhatsappDeliveryAssistantApi ERROR]:', error);
    return res.status(500).json({ ok: false, error: 'No se pudo redactar la respuesta rápida.' });
  }
}

/**
 * IA Comercial #5 — Pronóstico IA de Stock para Fin de Semana + Envío opcional a Discord
 * POST /admin/ia/pronostico-fin-de-semana
 */
async function getWeekendStockForecastAiApi(req, res) {
  try {
    const db = await readDB();
    const syncedProducts = syncPublicProductsStockWithVault(db.products || [], db.streamingVault || []);
    const forecast = buildWeekendStockForecast({
      orders: db.orders || [],
      manualRenewals: db.manualRenewals || [],
      streamingVault: db.streamingVault || [],
      products: syncedProducts,
      nowDate: new Date(),
    });

    const aiExtra = await generateWeekendForecastAiAdvice(forecast);
    const sendDiscord = req.body && (req.body.sendDiscord === true || req.body.sendDiscord === 'true');
    let discordSent = false;

    if (sendDiscord) {
      const webhookUrl =
        (db.settings && db.settings.discordWebhookUrl) || DEFAULT_DISCORD_WEBHOOK_URL;
      if (webhookUrl && typeof fetch === 'function') {
        try {
          const r = await fetch(webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              username: 'GAMERECHARGES · Pronóstico IA Stock',
              embeds: [
                {
                  title: '📈 Pronóstico IA de Stock para Fin de Semana',
                  color: 0xf59e0b,
                  description: `**${forecast.headline}**${aiExtra.advice ? `\n\n💡 ${aiExtra.advice}` : ''}`,
                  fields: (forecast.items || []).slice(0, 5).map((it) => ({
                    name: it.label,
                    value: `Lun-Jue: **${it.monThuSales}** · Finde est.: **${it.projectedWeekendNeed}** · Libres: **${it.availableStock}** · Faltan: **${it.deficitToBuy} ${it.unit}**`,
                    inline: false,
                  })),
                  timestamp: new Date().toISOString(),
                },
              ],
            }),
          });
          discordSent = Boolean(r && r.ok);
        } catch {}
      }
    }

    return res.status(200).json({
      ok: true,
      forecast,
      aiAdvice: aiExtra.advice,
      discordSent,
    });
  } catch (error) {
    console.error('[ADMIN getWeekendStockForecastAiApi ERROR]:', error);
    return res.status(500).json({ ok: false, error: 'Error al calcular pronóstico de fin de semana.' });
  }
}

/**
 * Admin & Bóveda #7 — Calendario Visual de Vencimientos del Mes (JSON para cambio rápido de mes)
 * GET /admin/api/calendario-vencimientos?year=2026&month=11
 */
async function getMonthlyRenewalsCalendarApi(req, res) {
  try {
    const db = await readDB();
    const year = req.query && req.query.year ? Number(req.query.year) : null;
    const month = req.query && req.query.month ? Number(req.query.month) : null;
    const calendar = buildMonthlyRenewalsCalendar({
      manualRenewals: db.manualRenewals || [],
      streamingVault: db.streamingVault || [],
      year,
      month,
      nowDate: new Date(),
      settings: db.settings || {},
    });
    return res.status(200).json({ ok: true, calendar });
  } catch (error) {
    console.error('[ADMIN getMonthlyRenewalsCalendarApi ERROR]:', error);
    return res.status(500).json({ ok: false, error: 'Error al cargar el calendario mensual.' });
  }
}

/**
 * Admin & Bóveda #8 — Modo "Pedido Rápido de Mostrador / WhatsApp" en 10 Segundos (+ GamerPoints)
 * POST /admin/pedido-rapido-mostrador
 */
async function executeCounterQuickOrderAction(req, res) {
  const wantsJson =
    (req.headers && req.headers.accept && req.headers.accept.includes('application/json')) ||
    (req.headers && req.headers['content-type'] && req.headers['content-type'].includes('application/json'));

  try {
    const body = req.body || {};
    const adminNick = (req.session && req.session.user && req.session.user.nick) || 'Jhoel';
    let quickResult = null;

    await updateDB((data) => {
      quickResult = executeCounterQuickOrder(data, {
        productSlug: body.productSlug,
        packageId: body.packageId,
        customerPhone: body.customerPhone,
        customerName: body.customerName,
        paymentMethod: body.paymentMethod || 'qr',
        adminNick,
        nowDate: new Date(),
      });

      if (quickResult && quickResult.ok) {
        if (!Array.isArray(data.adminAuditLogs)) data.adminAuditLogs = [];
        data.adminAuditLogs.unshift(
          createAuditLogEntry(
            req.session ? req.session.user : null,
            'PEDIDO_RAPIDO_MOSTRADOR',
            `Despacho 10s ${quickResult.order.code}: ${quickResult.order.gameName} (${quickResult.order.packageName}) · ${quickResult.order.amountBs} Bs · Cel: ${quickResult.order.whatsapp}${quickResult.claimedVault ? ' · Bóveda: ' + quickResult.claimedVault.email : ''}${quickResult.gpAwardedToUser ? ' · +' + quickResult.gpReward + ' GP' : ''}`
          )
        );
      }
      return data;
    });

    if (!quickResult || !quickResult.ok) {
      const msg = (quickResult && quickResult.error) || 'No se pudo crear el pedido rápido.';
      if (wantsJson) return res.status(400).json({ ok: false, error: msg });
      return res.redirect(`/admin?error=${encodeURIComponent(msg)}#pedido-rapido-mostrador`);
    }

    if (wantsJson) {
      return res.status(200).json(quickResult);
    }
    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `⚡ Pedido rápido ${quickResult.order.code} despachado (${quickResult.order.gameName} · ${quickResult.order.amountBs} Bs). Factura ${quickResult.invoice.invoiceNumber} lista.`
      )}#pedido-rapido-mostrador`
    );
  } catch (error) {
    console.error('[ADMIN executeCounterQuickOrderAction ERROR]:', error);
    if (wantsJson) return res.status(500).json({ ok: false, error: 'Error interno al crear el pedido rápido.' });
    return res.redirect('/admin?error=Error+al+procesar+el+pedido+r%C3%A1pido#pedido-rapido-mostrador');
  }
}

/**
 * Núcleo Operativo Unificado — Auditoría JSON pura de Usuarios, Catálogo, Bóveda (LLENA), Radar Bolivia y Persistencia 5m
 * GET /admin/api/nucleo-operativo/auditoria
 */
async function getNucleoOperativoAuditApi(_req, res) {
  try {
    const db = await readDB();
    const payload = buildUnifiedCoreAuditPayload(db, {
      accion_ejecutada: 'AUDITORIA_RADAR_DIARIA',
      modo_video: 'NO_APLICA',
      automatico_diario_cancelado: Boolean(
        db.settings &&
          db.settings.dailyVideoPromptState &&
          db.settings.dailyVideoPromptState.automatico_diario_cancelado
      ),
      nowDate: new Date(),
    });
    return res.status(200).json(payload);
  } catch (error) {
    console.error('[ADMIN getNucleoOperativoAuditApi ERROR]:', error);
    return res.status(500).json({ ok: false, error: 'Error al generar la auditoría del Núcleo Operativo.' });
  }
}

/**
 * Núcleo Operativo Unificado — Guardado Atómico Inmediato (db_temp.json -> gamerecharges_db.json + Firestore Cloud Sync)
 * POST /admin/api/nucleo-operativo/guardar-ahora
 */
async function forceNucleoOperativoSaveNowApi(req, res) {
  try {
    await updateDBImmediate((data) => {
      auditVaultSlotsAndStatuses(data.streamingVault || []);
      if (!data.settings) data.settings = {};
      data.settings.lastCoreAuditSaveAt = new Date().toISOString();
      if (!Array.isArray(data.adminAuditLogs)) data.adminAuditLogs = [];
      data.adminAuditLogs.unshift(
        createAuditLogEntry(
          req.session ? req.session.user : null,
          'PERSISTENCIA_ATOMICA',
          'Ejecutó guardado atómico inmediato (gamerecharges_db.json + Firestore Cloud Sync)'
        )
      );
      return data;
    }, 'manual_core_immediate_save');

    await createBackup().catch(() => {});
    const freshDb = await readDB();
    const payload = buildUnifiedCoreAuditPayload(freshDb, {
      accion_ejecutada: 'PERSISTENCIA_ATOMICA_INMEDIATA',
      modo_video: 'NO_APLICA',
      automatico_diario_cancelado: Boolean(
        freshDb.settings &&
          freshDb.settings.dailyVideoPromptState &&
          freshDb.settings.dailyVideoPromptState.automatico_diario_cancelado
      ),
      nowDate: new Date(),
    });
    return res.status(200).json(payload);
  } catch (error) {
    console.error('[ADMIN forceNucleoOperativoSaveNowApi ERROR]:', error);
    return res.status(500).json({ ok: false, error: 'Error al ejecutar el guardado atómico inmediato.' });
  }
}






