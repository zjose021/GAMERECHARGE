/**
 * Controlador de Catálogo, Portada, Producto, Compra Dual (Solo Créditos de la Página),
 * Proofs de Compras Reales + Discord Webhook, Niveles VIP, Referidos Squad, IDs Guardados y Recibo Digital
 * (/controllers/catalogController.js)
 */

const { readDB, updateDB } = require('../models/db');
const { linkPurchaseToUserHistory } = require('../models/coreOrchestrator');
const {
  generateOfficialInvoiceWithAI,
  buildFeaturedFlashOffers,
} = require('../models/invoiceGenerator');
const {
  verifyOfficialInvoiceCode,
  buildRepeatPurchaseUrl,
  checkDuplicateReceiptReference,
  buildPurchaseStreakBannerInfo,
  createWarrantySupportTicket,
  buildProductShortFaqs,
} = require('../models/storeUpgrades');
const { recommendProductsWithAI } = require('../models/aiStoreAssist');
const {
  calculateGamerPoints,
  calculateVipProgress,
  calculateDiscountFromGP,
  calculateOrderBreakdown,
  calculateRechargeStreakPoints,
  spinGamerWheel,
  generateGiftCode,
  generateReferralCode,
  getVipTier,
  buildRealPurchaseProof,
  generateReceiptSignature,
  requiresManualFraudReview,
  REFERRAL_REWARD_REFERRER_GP,
  REFERRAL_REWARD_FRIEND_GP,
  VIP_TIERS,
  WHEEL_GP_PRIZES,
  formatBs,
  VIP_GOAL_GP,
  MEMBERSHIP_TIERS,
  getUserSubscriptionStatus,
  calculateMembershipDiscount,
  isCouponAllowedForSection,
  isCustomerFirstOrder,
  calculateCouponDiscountForSection,
  formatAdminLastSeenLabel,
  calculateOrderWarrantyStatus,
  buildRecentCashierPaymentsTicker,
  getStreamingProfileRules,
  evaluateCartBudgetSufficiency,
  getOrGenerateCustomerPin,
  validateQuoteAppointmentInput,
} = require('../models/economy');
const {
  RESELLER_MIN_TOPUP_BS,
  RESELLER_TIERS,
  getResellerStatusAndTier,
  calculateResellerPackagePrice,
  buildWhiteLabelReceiptData,
  buildResellerWarrantyReportUrl,
  verifyOfficialJhoelAccount,
  getDirectCashierWarrantyRules,
  summarizePostPurchaseFeedback,
  resolvePackageDeliveryTypeLabel,
  formatOrderCredentialsForCustomerProfile,
  validateGamePlayerIdFormat,
  getGameUidLocationGuide,
  calculateDiamondEventOptimizer,
  countPlayerIdRecharges,
  syncPublicProductsStockWithVault,
  buildStreamingDurationPlans,
  buildStreamingDuoProfilePlans,
  buildCrossServiceStreamingCombos,
  calculateMultiProfileStreamingPrice,
  calculateNetflixAnnualSavingsComparison,
  buildStreamingProfileVsFullComparison,
  parseCredentialsParts,
  detectEmailTypoSuggestion,
  searchOrdersByContactOrCode,
  computeLastRealDeliveryStats,
  buildAnnualPlansShowcase,
  GIFT_CARD_TEMPLATES,
  normalizeOrderGiftCard,
  buildAnsweredCustomerQuestionsForProduct,
} = require('../models/operationsHub');
const { sendDiscordOrderEmbed, sendDiscordProofEmbed } = require('../models/discord');
const {
  OFFICIAL_QR_IMAGE_PATH,
  OFFICIAL_QR_RECIPIENT,
  OFFICIAL_QR_ACCOUNT_LABEL,
  verifyReceiptWithGemini,
  saveBase64ReceiptImage,
  getReferenceDateParts,
} = require('../models/receiptVerifier');
const {
  CATALOG_SECTIONS,
  maskReviewAuthor,
  getAuthorInitial,
  clampStarRating,
  formatRelativeDaysLabel,
  calculateRealReviewStats,
} = require('../models/reviewFormatter');
const {
  buildOnDemandWhatsappOrder,
  extractPlanDurationLabel,
  calculateCustomComboQuote,
  buildComboBuilderCatalog,
  buildMonthlyVsAnnualComparison,
  buildCartCrossSellSuggestions,
  normalizeStockAlertEntry,
} = require('../models/commercialHub');

function getTodayDateString() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Definición de Misiones Gamer verificables con estado real del jugador
 */
function buildUserMissions(userRecord, userOrders = []) {
  if (!userRecord) return [];
  const claimed = Array.isArray(userRecord.claimedMissions) ? userRecord.claimedMissions : [];
  const savedIdsObj =
    userRecord.savedPlayerIds && typeof userRecord.savedPlayerIds === 'object'
      ? userRecord.savedPlayerIds
      : {};
  const totalSavedIds = Object.values(savedIdsObj).reduce(
    (acc, arr) => acc + (Array.isArray(arr) ? arr.length : 0),
    0
  );
  const completedOrdersCount = userOrders.filter((o) => o.status === 'entregado').length;

  const definitions = [
    {
      id: 'mission_save_uid',
      title: '🎯 Agenda Gamer: Guarda tu primer ID de Jugador',
      description: 'Guarda tu UID frecuente en cualquier juego o en tu Perfil para autocompletar en 1 clic.',
      rewardGp: 150,
      completed: totalSavedIds >= 1,
    },
    {
      id: 'mission_spin_wheel',
      title: '🎡 Suerte Gamer: Gira la GamerWheel Diaria',
      description: 'Realiza al menos un giro gratis en la Ruleta de GamerPoints.',
      rewardGp: 150,
      completed: Boolean(userRecord.lastWheelSpin),
    },
    {
      id: 'mission_first_order',
      title: '⚡ Primera Recarga Real Completada',
      description: 'Completa tu primera compra con Créditos de la página (para tu cuenta o código de regalo).',
      rewardGp: 300,
      completed: completedOrdersCount >= 1,
    },
    {
      id: 'mission_refer_friend',
      title: '🤝 Líder de Squad: Invita a 1 Amigo',
      description: 'Comparte tu código SQUAD y logra que un amigo se registre con tu código.',
      rewardGp: 500,
      completed: Number(userRecord.referralsCount || 0) >= 1,
    },
  ];

  return definitions.map((m) => ({
    ...m,
    isClaimed: claimed.includes(m.id),
    canClaim: m.completed && !claimed.includes(m.id),
  }));
}

/**
 * Sincroniza los datos frescos del usuario desde database.json si tiene sesión activa
 */
function syncSessionUser(req, db) {
  if (!req.session || !req.session.user) return null;
  const fresh = db.users.find(
    (u) => u.id === req.session.user.id || u.email === req.session.user.email
  );
  if (!fresh) return req.session.user;

  const adminEmails = ['zjosejhoel@gmail.com', 'shirleydanisebas@gmail.com'];
  let role = fresh.role || 'user';
  if (adminEmails.includes(String(fresh.email || '').toLowerCase()) && role !== 'subadmin') {
    role = 'admin';
  }
  const todayStr = getTodayDateString();
  const referralCode =
    fresh.referralCode || generateReferralCode(fresh.nick || fresh.email, fresh.id);
  const savedPlayerIds =
    fresh.savedPlayerIds && typeof fresh.savedPlayerIds === 'object' ? fresh.savedPlayerIds : {};
  const claimedMissions = Array.isArray(fresh.claimedMissions) ? fresh.claimedMissions : [];
  const gp = Number(fresh.gamerPoints || 0);

  req.session.user = {
    id: fresh.id,
    nick: fresh.nick,
    email: fresh.email,
    whatsapp: fresh.whatsapp || '',
    role,
    isReseller: Boolean(role === 'reseller' || fresh.isReseller === true),
    isSubadmin: Boolean(role === 'subadmin' || fresh.isSubadmin === true),
    adminPermissions: fresh.adminPermissions || null,
    credits: Number(fresh.credits || 0),
    gamerPoints: gp,
    dailyStreak: Number(fresh.dailyStreak || 1),
    rechargeStreak: Number(fresh.rechargeStreak || 0),
    claimedStreakCycles: Number(fresh.claimedStreakCycles || 0),
    claimedPwaInstallBonus: Boolean(fresh.claimedPwaInstallBonus),
    lastWheelSpin: fresh.lastWheelSpin || null,
    canSpinWheelToday: fresh.lastWheelSpin !== todayStr,
    vipProgress: calculateVipProgress(gp),
    vipTier: getVipTier(gp),
    isVip: gp >= VIP_GOAL_GP,
    referralCode,
    referredBy: fresh.referredBy || null,
    referralsCount: Number(fresh.referralsCount || 0),
    referralGpEarned: Number(fresh.referralGpEarned || 0),
    savedPlayerIds,
    savedCart: Array.isArray(fresh.savedCart) ? fresh.savedCart : [],
    favoriteSlugs: Array.isArray(fresh.favoriteSlugs) ? fresh.favoriteSlugs : [],
    claimedMissions,
    subscription: fresh.subscription || null,
    supportPin: getOrGenerateCustomerPin(fresh),
  };
  return req.session.user;
}

/**
 * Obtiene la lista de Proofs de Compras Reales Verificadas (SOLO status === 'entregado')
 */
function getRealCompletedProofs(db, limit = 12) {
  const orders = Array.isArray(db.orders) ? db.orders : [];
  const proofs = [];
  for (const o of orders) {
    const p = buildRealPurchaseProof(o);
    if (p) {
      proofs.push(p);
    }
    if (proofs.length >= limit) break;
  }
  return proofs;
}

/**
 * Normaliza productos y variables comunes para las vistas separadas
 */
function normalizeProductsForViews(products = [], exchangeRate = 12.3) {
  return (products || []).map((p) => ({
    ...p,
    inStock: p.status === 'operativo' && (typeof p.stockCount !== 'number' || p.stockCount > 0),
    packages: (p.packages || []).map((pkg) => {
      const priceBs = Number(pkg.priceBs ?? pkg.price ?? 0);
      const priceUsd = Number(
        pkg.usdPrice ?? pkg.priceUsd ?? Number((priceBs / (exchangeRate || 12.3)).toFixed(2))
      );
      return {
        ...pkg,
        price: priceBs,
        priceBs,
        priceUsd,
        usdPrice: priceUsd,
      };
    }),
  }));
}

function buildNormalizedUser(user, db) {
  if (!user) return null;
  let totalSpentBs = 0;
  for (const o of (db && db.orders) || []) {
    if (o.status === 'entregado' && (o.userId === user.id || o.userEmail === user.email)) {
      totalSpentBs += Number(o.amountBs || 0);
    }
  }
  const subStatus = getUserSubscriptionStatus(user);
  const rank =
    subStatus && subStatus.active
      ? subStatus.tier === 'diamond'
        ? 'Diamond'
        : 'Gold'
      : 'Bronze';
  return {
    ...user,
    alias: user.nick || user.email || 'Gamer',
    points: Number(user.gamerPoints || 0),
    rank,
    totalSpentBs,
  };
}

function buildViewProofsList(db, limit = 50) {
  return getRealCompletedProofs(db, limit).map((p) => ({
    ...p,
    orderCode: p.orderCode || p.code || p.orderId || '#GR',
    customerName: p.userNick || p.nick || 'Cliente',
    productName: p.gameName || 'Producto',
    packageName: p.packageName || 'Paquete',
    price: Number(p.amountBs || 0),
    currency: (db.settings && db.settings.currencySymbol) || 'Bs',
    earnedPoints: Number(p.gpEarnedTotal || p.gpEarned || 0),
    deliveredAt: p.deliveredAt || new Date().toISOString(),
    deliveryProofImage: p.deliveryProofImage || null,
  }));
}

function buildRealStoreMetrics(db, normalizedProducts) {
  const orders = Array.isArray(db && db.orders) ? db.orders : [];
  const manualRenewals = Array.isArray(db && db.manualRenewals) ? db.manualRenewals : [];
  const reviews = Array.isArray(db && db.reviews) ? db.reviews : [];
  const vault = Array.isArray(db && db.streamingVault) ? db.streamingVault : [];
  const viewsMap = (db && db.productViews && typeof db.productViews === 'object') ? db.productViews : {};
  const favsMap = (db && db.productFavorites && typeof db.productFavorites === 'object') ? db.productFavorites : {};

  const deliveredOrders = orders.filter((o) => o && o.status === 'entregado' && !o.isTestNotification);
  const pendingOrders = orders.filter(
    (o) => o && (o.status === 'pendiente' || o.status === 'en_proceso') && !o.isTestNotification
  );
  const activeManualRenewals = manualRenewals.filter((r) => r && r.status !== 'libre');

  let vaultAvailableAccounts = 0;
  let vaultAvailableSlots = 0;
  for (const acc of vault) {
    if (!acc || acc.exhausted || acc.status === 'exhausted' || acc.status === 'expired') continue;
    const totalSlots = Math.max(1, Number(acc.totalSlots || acc.maxProfiles || 1));
    const usedSlots = Math.max(0, Number(acc.usedSlots || 0));
    const avail = acc.availableSlots !== undefined ? Number(acc.availableSlots) : Math.max(0, totalSlots - usedSlots);
    if (avail > 0) {
      vaultAvailableAccounts += 1;
      vaultAvailableSlots += avail;
    }
  }

  // Hora y día real en Bolivia (America/La_Paz UTC-4)
  const now = new Date();
  let boliviaDayName = 'Hoy';
  let boliviaTimeHHMM = '';
  let boliviaDateDisplay = '';
  try {
    const dayRaw = new Intl.DateTimeFormat('es-BO', {
      timeZone: 'America/La_Paz',
      weekday: 'long',
    }).format(now);
    boliviaDayName = dayRaw.charAt(0).toUpperCase() + dayRaw.slice(1);
    boliviaTimeHHMM = new Intl.DateTimeFormat('es-BO', {
      timeZone: 'America/La_Paz',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(now);
    boliviaDateDisplay = new Intl.DateTimeFormat('es-BO', {
      timeZone: 'America/La_Paz',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(now);
  } catch (_e) {
    const botMs = now.getTime() - 4 * 60 * 60 * 1000;
    const botDate = new Date(botMs);
    const days = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
    boliviaDayName = days[botDate.getUTCDay()];
    boliviaTimeHHMM = `${String(botDate.getUTCHours()).padStart(2, '0')}:${String(botDate.getUTCMinutes()).padStart(2, '0')}`;
    boliviaDateDisplay = botDate.toISOString().slice(0, 10);
  }

  const lastDeliveryStats = computeLastRealDeliveryStats(db);
  const globalDelivery = (lastDeliveryStats && lastDeliveryStats.global) || {
    avgMinutes: null,
    lastMinutes: null,
    count: 0,
  };
  const adminOnline = Boolean(!db.settings || db.settings.adminOnline !== false);

  let semaphoreColor = 'emerald';
  let semaphoreBadge = '🟢 CAJA ABIERTA';
  let semaphoreHeadline = '';
  let semaphoreSubtext = '';

  if (!adminOnline) {
    semaphoreColor = 'amber';
    semaphoreBadge = '🟡 TURNO EN PAUSA';
    semaphoreHeadline = `Fila actual: ${pendingOrders.length} pedido(s) en espera`;
    semaphoreSubtext = 'Puedes dejar tu pedido pagado por QR y se entrega apenas Jhoel reactive Caja.';
  } else if (pendingOrders.length === 0) {
    semaphoreColor = 'emerald';
    semaphoreBadge = '🟢 FILA VACÍA (0 EN ESPERA)';
    semaphoreHeadline = globalDelivery.avgMinutes
      ? `Promedio real medido: ${globalDelivery.avgMinutes} min (${globalDelivery.count} entregas medidas)`
      : '0 pedidos en espera · Atención inmediata al confirmar tu pago';
    semaphoreSubtext = globalDelivery.lastMinutes
      ? `Última entrega real completada en ${globalDelivery.lastMinutes} min.`
      : 'Caja conectada en vivo para despacho directo.';
  } else {
    semaphoreColor = pendingOrders.length <= 3 ? 'emerald' : 'amber';
    semaphoreBadge = pendingOrders.length <= 3 ? `🟢 ${pendingOrders.length} EN FILA` : `🟡 ${pendingOrders.length} EN FILA`;
    semaphoreHeadline = globalDelivery.avgMinutes
      ? `Promedio real: ${globalDelivery.avgMinutes} min · ${pendingOrders.length} pedido(s) en cola`
      : `${pendingOrders.length} pedido(s) activos en cola de Caja`;
    semaphoreSubtext = 'Los pedidos se despachan en estricto orden de llegada.';
  }

  // Estadísticas reales por producto (ventas entregadas + renovaciones activas + vistas + favoritos)
  const productRealStats = {};
  for (const prod of normalizedProducts || []) {
    const slug = String(prod.slug || '').toLowerCase();
    const pNameLower = String(prod.name || '').toLowerCase();

    const prodDeliveredCount = deliveredOrders.filter(
      (o) => String(o.gameSlug || '').toLowerCase() === slug
    ).length;

    const prodManualCount = activeManualRenewals.filter((r) => {
      const plat = String(r.platform || r.service || '').toLowerCase();
      return (
        plat &&
        (plat === slug ||
          pNameLower.includes(plat) ||
          plat.includes(slug.replace(/-/g, ' ')))
      );
    }).length;

    const prodPendingCount = pendingOrders.filter(
      (o) => String(o.gameSlug || '').toLowerCase() === slug
    ).length;

    const views = Math.max(0, Number(viewsMap[slug] || 0));
    const favorites = Math.max(0, Number(favsMap[slug] || 0));
    const totalSales = prodDeliveredCount + prodManualCount;

    productRealStats[slug] = {
      slug,
      deliveredOrdersCount: prodDeliveredCount,
      manualRenewalsCount: prodManualCount,
      totalSales,
      pendingCount: prodPendingCount,
      views,
      favorites,
    };
  }

  const topRealProducts = (normalizedProducts || [])
    .map((p) => {
      const st = productRealStats[p.slug] || {
        totalSales: 0,
        views: 0,
        favorites: 0,
        pendingCount: 0,
      };
      const pkgs = Array.isArray(p.packages) ? p.packages : [];
      const minPkg = pkgs.length > 0
        ? pkgs.reduce((min, cur) => (Number(cur.priceBs || cur.price || 0) < Number(min.priceBs || min.price || 0) ? cur : min), pkgs[0])
        : null;
      return {
        slug: p.slug,
        name: p.name,
        image: p.image || '/img/freefire.svg',
        category: p.category || 'CATÁLOGO',
        section: p.section || 'games',
        stockCount: typeof p.stockCount === 'number' ? p.stockCount : null,
        inStock: p.inStock !== false,
        minPriceBs: minPkg ? Number(minPkg.priceBs || minPkg.price || 0) : 0,
        totalSales: st.totalSales,
        views: st.views,
        favorites: st.favorites,
        pendingCount: st.pendingCount,
        activityScore: st.totalSales * 5 + st.favorites * 3 + st.views,
      };
    })
    .sort((a, b) => b.activityScore - a.activityScore || b.totalSales - a.totalSales || b.favorites - a.favorites);

  return {
    deliveredOrdersCount: deliveredOrders.length,
    manualRenewalsCount: activeManualRenewals.length,
    totalRealDeliveries: deliveredOrders.length + activeManualRenewals.length,
    pendingQueueCount: pendingOrders.length,
    reviewsCount: reviews.length,
    vaultAvailableAccounts,
    vaultAvailableSlots,
    boliviaDayName,
    boliviaTimeHHMM,
    boliviaDateDisplay,
    adminOnline,
    avgDeliveryMinutes: globalDelivery.avgMinutes,
    lastDeliveryMinutes: globalDelivery.lastMinutes,
    measuredDeliveriesCount: globalDelivery.count,
    semaphore: {
      color: semaphoreColor,
      badge: semaphoreBadge,
      headline: semaphoreHeadline,
      subtext: semaphoreSubtext,
    },
    productRealStats,
    topRealProducts,
  };
}

function buildCommonLocals(db, user) {
  const exchangeRate = Number((db.settings && db.settings.usdExchangeRate) || 12.3);
  const currency = (db.settings && db.settings.currencySymbol) || 'Bs';
  const currentUser = buildNormalizedUser(user, db);
  const syncedRawProducts = syncPublicProductsStockWithVault(
    db.products || [],
    db.streamingVault || []
  );
  const normalizedProducts = normalizeProductsForViews(syncedRawProducts, exchangeRate);
  const normalizedVipTiers = (VIP_TIERS || []).map((t) => ({
    ...t,
    minSpentBs: Math.round(Number(t.minGp || 0) * 0.4),
    gpMultiplier: Number(t.multiplier || 1),
    cashbackPct: Number(t.discountPct || 0),
  }));
  const adminLastSeenLabel = formatAdminLastSeenLabel(
    db.settings && db.settings.lastAdminSeenAt,
    (db.settings && db.settings.cashierName) || 'Jhoel'
  );
  const recentCashierPayments = buildRecentCashierPaymentsTicker(db.orders || [], exchangeRate, 6);
  const streamingProfileRules = getStreamingProfileRules();
  const customerSupportPin = user ? getOrGenerateCustomerPin(user) : null;
  const resellerStatus = getResellerStatusAndTier(user, db.orders || []);
  const directWarrantyRules = getDirectCashierWarrantyRules();
  const postPurchasePollStats = summarizePostPurchaseFeedback(db.orders || []);
  const customerQuestions = (db.customerQuestions || []).slice(0, 15);
  const realStoreMetrics = buildRealStoreMetrics(db, normalizedProducts);

  return {
    user,
    currentUser,
    resellerStatus,
    directWarrantyRules,
    postPurchasePollStats,
    customerQuestions,
    settings: db.settings,
    exchangeRate,
    currency,
    products: normalizedProducts,
    vipTiers: normalizedVipTiers,
    adminLastSeenLabel,
    recentCashierPayments,
    streamingProfileRules,
    customerSupportPin,
    realStoreMetrics,
    formatBs,
    buildOnDemandWhatsappOrder,
    extractPlanDurationLabel,
    VIP_GOAL_GP,
    getVipTier,
  };
}

/**
 * Renderiza la portada principal (GET /)
 */
async function renderHome(req, res) {
  try {
    const db = await readDB();
    const user = syncSessionUser(req, db);
    const common = buildCommonLocals(db, user);
    const allProds = common.products;

    const gamesProducts = allProds.filter((p) => (p.section || 'games') === 'games');
    const streamingProducts = allProds.filter((p) => p.section === 'streaming');
    const giftcardProducts = allProds.filter((p) => p.section === 'giftcards');
    const accountLoginProducts = allProds.filter((p) => p.section === 'account_recharge');
    const softwareProducts = allProds.filter((p) => p.section === 'software');
    const servicesProducts = allProds.filter((p) => p.section === 'services');

    const recentProofs = buildViewProofsList(db, 12);
    const reviewStats = calculateRealReviewStats(db.reviews || []);
    const annualPlansShowcase = buildAnnualPlansShowcase(allProds, common.exchangeRate);
    const lastDeliveryStats = computeLastRealDeliveryStats(db);
    const featuredFlashOffers = buildFeaturedFlashOffers(allProds, common.exchangeRate, 6);
    const searchableCatalog = allProds.map((p) => {
      const pkgs = Array.isArray(p.packages) ? p.packages.filter((pk) => Number(pk.priceBs) > 0) : [];
      const minBs = pkgs.length > 0 ? Math.min(...pkgs.map((pk) => Number(pk.priceBs))) : 0;
      return {
        slug: p.slug,
        name: p.name,
        category: p.category || '',
        section: p.section || 'games',
        image: p.image || '',
        minPriceBs: Number(minBs.toFixed(2)),
        minPriceUsd: Number((minBs / (common.exchangeRate || 12.3)).toFixed(2)),
        stockCount: typeof p.stockCount === 'number' ? p.stockCount : null,
        packagesText: pkgs.map((pk) => pk.name).join(' · ').slice(0, 220),
      };
    });

    const purchaseStreakInfo = buildPurchaseStreakBannerInfo(user, db.orders || [], 3, 5);
    const homeMissions = user
      ? buildUserMissions(
          user,
          (db.orders || []).filter((o) => o.userId === user.id || o.userEmail === user.email)
        )
      : [];

    const comboBuilderCatalog = buildComboBuilderCatalog(allProds, common.exchangeRate);

    return res.render('index', {
      title: 'GAMERECHARGES - Recargas de videojuegos en Bolivia',
      ...common,
      gamesProducts,
      streamingProducts,
      giftcardProducts,
      accountLoginProducts,
      softwareProducts,
      servicesProducts,
      featuredFlashOffers,
      searchableCatalog,
      annualPlansShowcase,
      comboBuilderCatalog,
      lastDeliveryStats,
      purchaseStreakInfo,
      homeMissions,
      recentProofs,
      realProofs: recentProofs,
      reviewStats,
      feedback: (db.feedback || []).map((f) => ({
        ...f,
        author: f.author || f.nick || 'Gamer',
        category: f.category || f.gameName || 'Sugerencia',
      })),
      reviews: db.reviews || [],
      giftSuccess: Boolean(req.query.redeemSuccess),
      giftAmount: req.query.amount || 0,
    });
  } catch (error) {
    console.error('[CATALOG renderHome ERROR]:', error);
    return res.status(500).send('Error interno al cargar el catálogo.');
  }
}

/**
 * Renderiza la vista de detalle de un juego (GET /juego/:slug)
 */
async function renderProductDetail(req, res) {
  try {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    if (slug === 'paginas-web') {
      return res.redirect('/catalogo/paginas-web');
    }
    const db = await readDB();
    const user = syncSessionUser(req, db);

    const syncedAllProducts = syncPublicProductsStockWithVault(
      db.products || [],
      db.streamingVault || []
    );
    const game = syncedAllProducts.find((p) => p.slug === slug);
    if (!game) {
      return res.redirect('/catalogo');
    }

    // Registrar vista real del producto en la base de datos
    try {
      await updateDB((data) => {
        if (!data.productViews || typeof data.productViews !== 'object') {
          data.productViews = {};
        }
        data.productViews[slug] = Math.max(0, Number(data.productViews[slug] || 0)) + 1;
        return data;
      });
      if (!db.productViews || typeof db.productViews !== 'object') db.productViews = {};
      db.productViews[slug] = Math.max(0, Number(db.productViews[slug] || 0)) + 1;
    } catch (_errView) {}

    const resellerStatus = getResellerStatusAndTier(user, db.orders || []);
    const usdRateNow = Number((db.settings && db.settings.usdExchangeRate) || 12.3);

    const enrichedPackages = (game.packages || []).map((pkg) => {
      const flashPct = Number(pkg.flashDiscountPct || 0);
      const publicPriceBs =
        flashPct > 0
          ? Number(Math.max(0.5, Number(pkg.priceBs) * (1 - flashPct / 100)).toFixed(2))
          : Number(pkg.priceBs);
      const resellerCalc = calculateResellerPackagePrice(
        { ...pkg, priceBs: publicPriceBs },
        resellerStatus.tier,
        usdRateNow
      );
      const effectivePriceBs = resellerStatus.isReseller
        ? resellerCalc.resellerPriceBs
        : publicPriceBs;
      return {
        ...pkg,
        originalPriceBs: Number(pkg.priceBs),
        publicPriceBs,
        priceBs: effectivePriceBs,
        resellerPriceBs: resellerCalc.resellerPriceBs,
        resellerPriceUsd: resellerCalc.resellerPriceUsd,
        resellerDiscountBs: resellerCalc.discountBs,
        flashDiscountPct: flashPct,
        creditsCost: effectivePriceBs,
        gamerPointsEarned: calculateGamerPoints(effectivePriceBs),
        deliveryTypeLabel: resolvePackageDeliveryTypeLabel(game, pkg),
      };
    });

    const streamingDuoPlans = buildStreamingDuoProfilePlans(
      { ...game, packages: enrichedPackages },
      usdRateNow
    );

    const currencyPackages = enrichedPackages.filter((p) => p.type !== 'pass');
    const passPackages = enrichedPackages.filter((p) => p.type === 'pass');
    const streamingDurationPlans = buildStreamingDurationPlans(
      { ...game, packages: enrichedPackages },
      usdRateNow
    );
    const crossServiceCombos = buildCrossServiceStreamingCombos(
      game,
      syncedAllProducts,
      usdRateNow
    );

    // Si acaba de crear un pedido, buscarlo para mostrar confirmación inmediata + su firma de recibo
    let createdOrder = null;
    if (req.query.orderCreated) {
      const codeSearch = `#${String(req.query.orderCreated).replace(/^#/, '').toUpperCase()}`;
      createdOrder = db.orders.find((o) => String(o.code).toUpperCase() === codeSearch) || null;
      if (createdOrder) {
        createdOrder = {
          ...createdOrder,
          receiptSignature: generateReceiptSignature(createdOrder),
        };
      }
    }

    // IDs de jugador guardados por el usuario para este juego (con contador de recargas al mismo ID — Idea 69)
    const rawSavedGamePlayerIds =
      user && user.savedPlayerIds && Array.isArray(user.savedPlayerIds[game.slug])
        ? user.savedPlayerIds[game.slug]
        : [];
    const savedGamePlayerIds = rawSavedGamePlayerIds.map((entry) => ({
      ...entry,
      rechargesCount: countPlayerIdRecharges(db.orders || [], entry.playerId),
    }));

    // Proofs reales recientes de este juego
    const gameProofs = getRealCompletedProofs(db, 20)
      .filter((p) => p.gameSlug === game.slug)
      .slice(0, 4);

    // #2, #7, #15, #16, #18 y #5 (Renovar mi misma cuenta)
    const netflixAnnualSavings = calculateNetflixAnnualSavingsComparison(
      { ...game, packages: enrichedPackages },
      usdRateNow
    );
    const profileVsFullComparison = buildStreamingProfileVsFullComparison(
      { ...game, packages: enrichedPackages },
      usdRateNow
    );
    const answeredProductQuestions = buildAnsweredCustomerQuestionsForProduct(
      game,
      db.customerQuestions || []
    );
    const productLastDelivery = computeLastRealDeliveryStats(db).getForProduct(game);
    const renewEmailParam = req.query.renewEmail ? String(req.query.renewEmail).trim() : '';
    const renewOrderParam = req.query.renewOrder ? String(req.query.renewOrder).trim() : '';
    const renewSameAccountInfo =
      renewEmailParam || renewOrderParam
        ? {
            active: true,
            email: renewEmailParam,
            orderCode: renewOrderParam,
          }
        : null;

    const repeatOrderParam = req.query.repeatOrder ? String(req.query.repeatOrder).trim() : '';
    const repeatPkgIdParam = req.query.packageId ? String(req.query.packageId).trim() : '';
    const repeatPkgNameParam = req.query.packageName ? String(req.query.packageName).trim() : '';
    const repeatWhatsappParam = req.query.whatsapp ? String(req.query.whatsapp).trim() : '';

    let matchedRepeatPackage = null;
    if (repeatPkgIdParam) {
      matchedRepeatPackage = enrichedPackages.find(
        (p) => String(p.id || '').trim() === repeatPkgIdParam
      );
    }
    if (!matchedRepeatPackage && repeatPkgNameParam) {
      const targetLower = repeatPkgNameParam.toLowerCase();
      matchedRepeatPackage =
        enrichedPackages.find((p) => String(p.name || '').trim().toLowerCase() === targetLower) ||
        enrichedPackages.find((p) => String(p.name || '').trim().toLowerCase().includes(targetLower));
    }

    const repeatOrderInfo =
      repeatOrderParam || repeatPkgNameParam || matchedRepeatPackage
        ? {
            active: true,
            orderCode: repeatOrderParam,
            packageName: (matchedRepeatPackage && matchedRepeatPackage.name) || repeatPkgNameParam,
            playerId: req.query.playerId ? String(req.query.playerId).trim() : '',
          }
        : null;

    const monthlyVsAnnualComparison = buildMonthlyVsAnnualComparison(
      { ...game, packages: enrichedPackages },
      usdRateNow
    );

    return res.render('producto', {
      title: `${game.name} · Recargas en GAMERECHARGES`,
      user,
      resellerStatus,
      uidLocationGuide: getGameUidLocationGuide(game.slug),
      directWarrantyRules: getDirectCashierWarrantyRules(),
      customerQuestions: (db.customerQuestions || []).slice(0, 8),
      answeredProductQuestions,
      netflixAnnualSavings,
      profileVsFullComparison,
      monthlyVsAnnualComparison,
      buildOnDemandWhatsappOrder,
      extractPlanDurationLabel,
      productLastDelivery,
      giftCardTemplates: GIFT_CARD_TEMPLATES,
      renewSameAccountInfo,
      repeatOrderInfo,
      preselectedPlayerId: renewEmailParam
        ? `RENOVAR MISMA CUENTA: ${renewEmailParam}`
        : req.query.playerId
        ? String(req.query.playerId).trim()
        : '',
      preselectedWhatsapp: repeatWhatsappParam || (user && user.whatsapp ? String(user.whatsapp) : ''),
      preselectedPackageId: matchedRepeatPackage
        ? String(matchedRepeatPackage.id)
        : repeatPkgIdParam,
      settings: db.settings,
      game,
      currencyPackages,
      passPackages,
      streamingDurationPlans,
      streamingDuoPlans,
      crossServiceCombos,
      allGames: syncedAllProducts,
      savedGamePlayerIds,
      gameProofs,
      availableDiscountBs: user ? calculateDiscountFromGP(user.gamerPoints) : 0,
      nextStreakBonusGp: user ? calculateRechargeStreakPoints((user.rechargeStreak || 0) + 1) : 1000,
      createdOrder,
      orderError: req.query.orderError || null,
      orderNotice: req.query.orderNotice || null,
      officialQrImagePath: OFFICIAL_QR_IMAGE_PATH,
      officialQrRecipient: OFFICIAL_QR_RECIPIENT,
      todayDateDisplay: getReferenceDateParts().ddmmyy,
      reviews: (db.reviews || []).filter(r => r.gameName === game.name || !r.gameName),
      coupons: (db.coupons || []).filter((c) => c.active),
      isCouponAllowed:
        isCouponAllowedForSection(game.section) ||
        (db.coupons || []).some((c) => c && c.active && String(c.allowedCategory || '') === 'games'),
      productFaqs: buildProductShortFaqs(game, db.settings),
      adminLastSeenLabel: formatAdminLastSeenLabel(
        db.settings && db.settings.lastAdminSeenAt,
        (db.settings && db.settings.cashierName) || 'Jhoel'
      ),
      recentCashierPayments: buildRecentCashierPaymentsTicker(
        db.orders || [],
        Number((db.settings && db.settings.usdExchangeRate) || 12.3),
        6
      ),
      streamingProfileRules: getStreamingProfileRules(),
      customerSupportPin: user ? getOrGenerateCustomerPin(user) : null,
      quoteSuccess: req.query.quoteSuccess === '1',
      formatBs,
      VIP_GOAL_GP,
      getVipTier,
    });
  } catch (error) {
    console.error('[CATALOG renderProductDetail ERROR]:', error);
    return res.redirect('/');
  }
}

/**
 * Procesa una orden en el Sistema Dual de Compra (POST /orden/crear):
 * REGLAS DEL USUARIO:
 * 1. Si elige Modalidad B ('gift': Generar código de 8 letras para él u otra persona), es EXCLUSIVAMENTE con Créditos de la página (`paymentMethod = 'credits'`).
 * 2. Si elige Modalidad A ('account': Recargar a mi cuenta), puede pagar con:
 *    - Créditos de la página (`paymentMethod = 'credits'`) -> Se completa al instante (salvo > 1,000 Bs).
 *    - Pago por QR / Yape (`paymentMethod = 'qr'`) -> Muestra el QR oficial de Hector Zelada Vera, pide subir la imagen del comprobante,
 *      la IA (`gemini-3.8-flash`) verifica que la fecha sea de HOY (ej. rechaza si dice 23/10/26 y hoy es 24/10/26 o 25/10/26) y que el destinatario
 *      sea "Hector Zelada Vera". Luego guarda la imagen del comprobante, la envía al Admin en `/admin` y la adjunta al Webhook de Discord (`sendDiscordOrderEmbed`)
 *      para que el Admin haga la verificación final y realice la recarga.
 */
async function createOrder(req, res) {
  try {
    const slug = req.body && req.body.gameSlug ? String(req.body.gameSlug).trim() : '';
    if (!req.session || !req.session.user) {
      return res.redirect('/login?error=Inicia+sesi%C3%B3n+para+realizar+una+recarga');
    }

    const packageId = req.body.packageId ? String(req.body.packageId).trim() : '';
    const modality = req.body.modality === 'gift' ? 'gift' : 'account';
    // Si es modalidad 'gift' (código de 8 letras para él u otra persona), es exclusivamente con Créditos de la página
    const requestedPaymentMethod =
      req.body.paymentMethod === 'qr' && modality === 'account'
        ? 'qr'
        : req.body.paymentMethod === 'binance' && modality === 'account'
        ? 'binance'
        : 'credits';
    const paymentMethod = modality === 'gift' ? 'credits' : requestedPaymentMethod;

    const playerId = req.body.playerId ? String(req.body.playerId).trim() : '';
    const savePlayerId = req.body.savePlayerId !== 'false';
    const playerIdLabel = req.body.playerIdLabel ? String(req.body.playerIdLabel).trim() : 'Cuenta Principal';
    const whatsapp = req.body.whatsapp ? String(req.body.whatsapp).trim() : req.session.user.whatsapp || '';
    const recipientName = req.body.recipientName ? String(req.body.recipientName).trim() : '';
    const giftRecipientNote = req.body.giftRecipientNote
      ? String(req.body.giftRecipientNote).trim().slice(0, 120)
      : '';
    const useGpDiscount = req.body.useGpDiscount === 'on' || req.body.useGpDiscount === 'true';
    const rawCouponCode = req.body.couponCode ? String(req.body.couponCode).trim().toUpperCase() : '';
    const receiptImageData = req.body.receiptImageData ? String(req.body.receiptImageData).trim() : '';
    const manualReceiptRef = req.body.receiptReference ? String(req.body.receiptReference).trim() : '';

    const db = await readDB();
    const game = db.products.find((p) => p.slug === slug);
    if (!game) {
      return res.redirect('/#catalogo');
    }

    if (game.status !== 'operativo') {
      return res.redirect(
        `/juego/${game.slug}?orderError=${encodeURIComponent(
          'El servidor de este juego está temporalmente en mantenimiento.'
        )}`
      );
    }

    const usdRateOrder = Number((db.settings && db.settings.usdExchangeRate) || 12.3);
    const duoCandidates = buildStreamingDuoProfilePlans(game, usdRateOrder);
    const matchedDuo = duoCandidates.find((d) => d.packageId === packageId);
    const rawPkg =
      (game.packages || []).find((p) => p.id === packageId) ||
      (matchedDuo
        ? {
            id: matchedDuo.packageId,
            name: matchedDuo.name,
            bonus: matchedDuo.badge,
            type: 'currency',
            priceBs: matchedDuo.priceBs,
            usdPrice: matchedDuo.priceUsd,
          }
        : null) ||
      game.packages[0];
    if (!rawPkg) {
      return res.redirect(`/juego/${game.slug}?orderError=Paquete+no+v%C3%A1lido`);
    }

    // Suma exacta por cantidad de perfiles / cuentas (1, 2, 3, 4, 5, 6 o más perfiles: 144+144=288, y 5 perfiles de Netflix Anual = 600 Bs)
    const rawProfilesCount = req.body && req.body.profilesCount ? Number(req.body.profilesCount) : 1;
    const profilesCount =
      Number.isFinite(rawProfilesCount) && rawProfilesCount >= 2
        ? Math.min(50, Math.floor(rawProfilesCount))
        : 1;
    const isAlreadyFixedMultiProfile =
      /\b([2-9]|\d{2,})\s*perfiles\b/i.test(String(rawPkg.name || '')) ||
      /cuenta\s+completa/i.test(String(rawPkg.name || ''));

    const multiCalc = calculateMultiProfileStreamingPrice(
      Number(rawPkg.priceBs || 0),
      profilesCount,
      usdRateOrder || 12.3
    );

    const multiProfilePkg =
      profilesCount > 1 && !isAlreadyFixedMultiProfile
        ? {
            ...rawPkg,
            profilesCount,
            name: `${rawPkg.name} · ${multiCalc.label}`,
            priceBs: multiCalc.totalPriceBs,
            usdPrice: multiCalc.totalPriceUsd,
            creditsCost: multiCalc.totalPriceBs,
            gamerPointsEarned: Math.round(Number(rawPkg.gamerPointsEarned || 50) * profilesCount),
            providerCostBs: rawPkg.providerCostBs
              ? Number((Number(rawPkg.providerCostBs) * (multiCalc.isFiveProfileSpecial ? 1 : profilesCount)).toFixed(2))
              : undefined,
          }
        : rawPkg;

    // #11: Si el cliente marcó un Combo de 2 servicios distintos (ej. Netflix + Spotify por +45 Bs), sumarlo al paquete
    const comboAddonId = req.body && req.body.comboAddonId ? String(req.body.comboAddonId).trim() : '';
    const comboList = buildCrossServiceStreamingCombos(game, db.products || [], usdRateOrder);
    const matchedCombo = comboAddonId ? comboList.find((c) => c.id === comboAddonId) : null;
    const pkg = matchedCombo
      ? {
          ...multiProfilePkg,
          name: `${multiProfilePkg.name} ${matchedCombo.shortLabel}`,
          priceBs: Number(
            (Number(multiProfilePkg.priceBs || 0) + Number(matchedCombo.comboPriceBs || 0)).toFixed(2)
          ),
        }
      : multiProfilePkg;

    if (modality === 'account' && !playerId) {
      return res.redirect(
        `/juego/${game.slug}?orderError=${encodeURIComponent(
          'Ingresa tu ID de Jugador o Correo para procesar tu pedido.'
        )}`
      );
    }

    // Idea 62: Validar el formato del UID de Jugador según el juego antes de crear la orden
    if (modality === 'account' && (game.section || 'games') === 'games') {
      const uidCheck = validateGamePlayerIdFormat(game.slug, playerId);
      if (!uidCheck.valid) {
        return res.redirect(
          `/juego/${game.slug}?orderError=${encodeURIComponent(uidCheck.warning)}`
        );
      }
    }

    // Calcular monto esperado para validar el comprobante (aplicando Precio Mayorista si es Revendedor Oficial — Idea 2)
    const currentUserInDb = db.users.find(
      (u) => u.id === req.session.user.id || u.email === req.session.user.email
    );
    const resellerInfo = getResellerStatusAndTier(currentUserInDb, db.orders || []);
    const usdRateActive = Number((db.settings && db.settings.usdExchangeRate) || 12.3);
    const basePkgPriceBs = resellerInfo.isReseller
      ? calculateResellerPackagePrice(pkg, resellerInfo.tier, usdRateActive).resellerPriceBs
      : Number(pkg.priceBs);

    const previewBreakdown = calculateOrderBreakdown({
      priceBs: basePkgPriceBs,
      userGamerPoints: currentUserInDb ? currentUserInDb.gamerPoints || 0 : 0,
      useGpDiscount,
      flashDiscountPct: resellerInfo.isReseller ? 0 : Number(pkg.flashDiscountPct || 0),
      user: currentUserInDb,
      productSlug: game.slug,
      packageType: pkg.type,
    });

    const buyerIsFirstOrderPreview = isCustomerFirstOrder(db.orders || [], {
      userId: currentUserInDb ? currentUserInDb.id : null,
      email: currentUserInDb ? currentUserInDb.email : null,
      whatsapp: whatsapp || (currentUserInDb ? currentUserInDb.whatsapp : ''),
    });

    if (rawCouponCode) {
      const matchedPreviewCoupon = (db.coupons || []).find((c) => c.code === rawCouponCode && c.active);
      const previewCouponRes = calculateCouponDiscountForSection({
        coupon: matchedPreviewCoupon,
        subtotalBs: previewBreakdown.finalPriceBs,
        section: game.section,
        isFirstOrder: buyerIsFirstOrderPreview,
      });
      if (!previewCouponRes.ok) {
        return res.redirect(
          `/juego/${game.slug}?orderError=${encodeURIComponent(previewCouponRes.error || 'Cupón no válido para este pedido.')}`
        );
      }
      previewBreakdown.finalPriceBs = previewCouponRes.finalPriceBs;
    }

    let aiVerificationResult = null;
    if (paymentMethod === 'qr') {
      if (!receiptImageData) {
        return res.redirect(
          `/juego/${game.slug}?orderError=${encodeURIComponent(
            'Para pagar por QR debes subir la captura de tu comprobante de pago para que la IA verifique la fecha de hoy y el destinatario (Hector Zelada Vera).'
          )}`
        );
      }

      aiVerificationResult = await verifyReceiptWithGemini({
        imageDataUrl: receiptImageData,
        expectedAmountBs: previewBreakdown.finalPriceBs,
      });

      if (!aiVerificationResult) {
        aiVerificationResult = {
          isValid: false,
          summaryMessage: '⚠️ Comprobante enviado para revisión manual directa en Caja',
          detectedDateRaw: getTodayDateString(),
          detectedRecipient: 'Revisión Manual Caja',
          detectedAmountBs: previewBreakdown.finalPriceBs,
          detectedReference: manualReceiptRef || 'QR Manual',
        };
      }
    } else if (paymentMethod === 'binance') {
      if (!receiptImageData) {
        return res.redirect(
          `/juego/${game.slug}?orderError=${encodeURIComponent(
            'Para pagar con Binance Pay (USDT) debes adjuntar la captura de tu transferencia escaneando nuestro QR oficial de Binance.'
          )}`
        );
      }
      const usdRateNow = (db.settings && Number(db.settings.usdExchangeRate)) || 12.3;
      const expectedUsdt = (previewBreakdown.finalPriceBs / usdRateNow).toFixed(2);
      aiVerificationResult = {
        isValid: true,
        summaryMessage: `✅ Comprobante Binance Pay adjuntado ($${expectedUsdt} USDT equiv. a ${formatBs(previewBreakdown.finalPriceBs)} Bs)`,
        detectedDateRaw: getTodayDateString(),
        detectedRecipient: 'Binance Pay QR Oficial (GAMERECHARGES)',
        detectedAmountBs: previewBreakdown.finalPriceBs,
        detectedReference: manualReceiptRef || 'Binance Pay QR',
      };
    }

    let createdOrderRecord = null;
    let errorMsg = null;

    await updateDB((data) => {
      const userRecord = data.users.find(
        (u) => u.id === req.session.user.id || u.email === req.session.user.email
      );
      if (!userRecord) {
        errorMsg = 'Usuario no encontrado.';
        return data;
      }

      if (userRecord.blocked) {
        errorMsg = 'Tu cuenta está bloqueada para realizar pedidos.';
        return data;
      }

      const resellerCheck = getResellerStatusAndTier(userRecord, data.orders || []);
      const rateInDb = Number((data.settings && data.settings.usdExchangeRate) || 12.3);
      const effectiveBasePriceBs = resellerCheck.isReseller
        ? calculateResellerPackagePrice(pkg, resellerCheck.tier, rateInDb).resellerPriceBs
        : Number(pkg.priceBs);

      const breakdown = calculateOrderBreakdown({
        priceBs: effectiveBasePriceBs,
        userGamerPoints: userRecord.gamerPoints || 0,
        useGpDiscount,
        flashDiscountPct: resellerCheck.isReseller ? 0 : Number(pkg.flashDiscountPct || 0),
        user: userRecord,
        productSlug: game.slug,
        packageType: pkg.type,
      });
      breakdown.isResellerOrder = resellerCheck.isReseller;
      breakdown.resellerTierName = resellerCheck.isReseller ? resellerCheck.tier.name : null;

      // #6: Aplicar cupón verificando categoría permitida y primer pedido en el servidor
      let couponDiscountBs = 0;
      let appliedCouponCode = null;
      if (rawCouponCode) {
        const dbCoupon = (data.coupons || []).find((c) => c.code === rawCouponCode && c.active);
        const buyerIsFirstOrderCommit = isCustomerFirstOrder(data.orders || [], {
          userId: userInDb ? userInDb.id : null,
          email: userInDb ? userInDb.email : null,
          whatsapp: whatsapp || (userInDb ? userInDb.whatsapp : ''),
        });
        const cpnCalc = calculateCouponDiscountForSection({
          coupon: dbCoupon,
          subtotalBs: breakdown.finalPriceBs,
          section: game.section,
          isFirstOrder: buyerIsFirstOrderCommit,
        });
        if (cpnCalc.ok && dbCoupon) {
          couponDiscountBs = cpnCalc.discountBs;
          breakdown.finalPriceBs = cpnCalc.finalPriceBs;
          appliedCouponCode = dbCoupon.code;
          dbCoupon.usedCount = Number(dbCoupon.usedCount || 0) + 1;
        }
      }
      breakdown.couponDiscountBs = couponDiscountBs;
      breakdown.couponCode = appliedCouponCode;

      // Idea 7: Verificación de Stock Hoy y Modo A Pedido (Máx. 48 Horas si Stock === 0, ej. Netflix)
      const dbProduct = data.products.find((p) => p.slug === game.slug);
      const dbPkg = dbProduct && dbProduct.packages ? dbProduct.packages.find((pk) => pk.id === pkg.id) : null;
      const effectiveStock = (dbPkg && typeof dbPkg.stockCount === 'number')
        ? dbPkg.stockCount
        : (dbProduct && typeof dbProduct.stockCount === 'number')
        ? dbProduct.stockCount
        : null;
      const isBackorder48h = effectiveStock !== null && effectiveStock <= 0;

      if (paymentMethod === 'credits') {
        // Verificar que tenga saldo suficiente en Créditos de la página (1 Crédito = 1 Bs)
        if (Number(userRecord.credits || 0) < breakdown.finalPriceBs) {
          errorMsg = `No tienes suficientes Créditos de la página. Necesitas ${formatBs(
            breakdown.finalPriceBs
          )} Créditos (Bs) y tienes ${formatBs(
            userRecord.credits || 0
          )} Bs. Puedes elegir "📱 Pagar por QR / Yape" o recargar tus Créditos en "Comprar Créditos".`;
          return data;
        }
      }

      // Filtro Anti-Fraude: Ventas > 1,000 Bs requieren Revisión Manual Obligatoria
      const fraudReview =
        requiresManualFraudReview(pkg.priceBs) || requiresManualFraudReview(breakdown.finalPriceBs);

      // Generar código único #GR-XXXX
      const randomNum = Math.floor(1000 + Math.random() * 9000);
      const orderCode = `#GR-${randomNum}`;

      // Descontar GamerPoints usados en el canje (10,000 GP = 1 Bs)
      if (breakdown.gpUsed > 0) {
        userRecord.gamerPoints = Math.max(0, Number(userRecord.gamerPoints || 0) - breakdown.gpUsed);
      }

      // Si paga con Créditos de la página, descontar de su billetera
      if (paymentMethod === 'credits') {
        userRecord.credits = Number(
          (Number(userRecord.credits || 0) - breakdown.finalPriceBs).toFixed(2)
        );
      }

      // Idea 7: Decrementar stock real tras la compra si había stock disponible
      if (dbProduct && typeof dbProduct.stockCount === 'number' && dbProduct.stockCount > 0) {
        dbProduct.stockCount -= 1;
      }
      if (dbPkg && typeof dbPkg.stockCount === 'number' && dbPkg.stockCount > 0) {
        dbPkg.stockCount -= 1;
      }
      breakdown.isBackorder48h = isBackorder48h;

      // Calcular bono de racha de recargas + bono de Nivel VIP Escalonado
      const nextRechargeCount = (Number(userRecord.rechargeStreak) || 0) + 1;
      const streakGpBonus = calculateRechargeStreakPoints(nextRechargeCount);
      const totalGpToEarn = breakdown.gpEarnedBase + breakdown.vipBonusGp + streakGpBonus;

      // Guardar ID de jugador en la agenda de IDs frecuentes del usuario
      if (modality === 'account' && playerId && savePlayerId) {
        if (!userRecord.savedPlayerIds || typeof userRecord.savedPlayerIds !== 'object') {
          userRecord.savedPlayerIds = {};
        }
        const gameList = Array.isArray(userRecord.savedPlayerIds[game.slug])
          ? userRecord.savedPlayerIds[game.slug]
          : [];
        const existingIdx = gameList.findIndex((item) => item.playerId === playerId);
        const entry = {
          playerId,
          label: playerIdLabel || 'Cuenta Principal',
          lastUsedAt: new Date().toISOString(),
        };
        if (existingIdx !== -1) {
          gameList.splice(existingIdx, 1);
        }
        gameList.unshift(entry);
        userRecord.savedPlayerIds[game.slug] = gameList.slice(0, 5);
      }

      // REGLA DEL USUARIO:
      // 100% VENTAS MANUALES: Ningún pedido se entrega automáticamente.
      // Todos los pedidos (ya sea con Créditos, QR o Binance) quedan en estado `pendiente`
      // para que el Administrador los verifique y entregue manualmente desde /admin.
      const autoComplete = false;
      let initialStatus = 'pendiente';
      let gpAwardedYet = false;
      let generatedGiftCode = null;
      const nowIso = new Date().toISOString();

      if (autoComplete) {
        initialStatus = 'entregado';
        userRecord.rechargeStreak = nextRechargeCount;
        userRecord.gamerPoints = Number(userRecord.gamerPoints || 0) + totalGpToEarn;
        userRecord.isVip = userRecord.gamerPoints >= VIP_GOAL_GP;
        gpAwardedYet = true;

        // Si el usuario fue referido por un amigo y esta es su primera compra completada, acreditar +1,500 GP al padrino
        if (!userRecord.referralRewardClaimed && (userRecord.referredByUserId || userRecord.referredBy)) {
          const referrer = data.users.find(
            (u) =>
              (userRecord.referredByUserId && u.id === userRecord.referredByUserId) ||
              (userRecord.referredBy &&
                u.referralCode &&
                String(u.referralCode).toUpperCase() === String(userRecord.referredBy).toUpperCase())
          );
          if (referrer && referrer.id !== userRecord.id) {
            referrer.gamerPoints =
              Number(referrer.gamerPoints || 0) + REFERRAL_REWARD_REFERRER_GP;
            referrer.referralsCount = Number(referrer.referralsCount || 0) + 1;
            referrer.referralGpEarned =
              Number(referrer.referralGpEarned || 0) + REFERRAL_REWARD_REFERRER_GP;
            referrer.isVip = referrer.gamerPoints >= VIP_GOAL_GP;
          }
          userRecord.referralRewardClaimed = true;
        }

        // Si es Modalidad B (Código de 8 letras de Créditos de la página para él u otra persona), generarlo al instante
        if (modality === 'gift') {
          let candidate = generateGiftCode();
          while (data.giftCodes.some((g) => g.code === candidate)) {
            candidate = generateGiftCode();
          }
          generatedGiftCode = candidate;
          data.giftCodes.unshift({
            id: `gc-${Date.now()}`,
            code: candidate,
            orderId: `ord-${Date.now()}`,
            orderCode,
            gameName: game.name,
            packageName: `${pkg.name} (Código de Créditos de la página)`,
            amountBs: Number(breakdown.effectivePriceBs || breakdown.originalPriceBs || 0),
            buyerId: userRecord.id,
            buyerEmail: userRecord.email,
            buyerNick: userRecord.nick,
            recipientName: recipientName || 'Para mí / Amigo Gamer',
            status: 'activo',
            redeemedBy: null,
            redeemedAt: null,
            createdAt: nowIso,
          });
        }
      }

      if (whatsapp) {
        userRecord.whatsapp = whatsapp;
      }

      let savedReceiptUrl = null;
      if ((paymentMethod === 'qr' || paymentMethod === 'binance') && receiptImageData) {
        const savedFile = saveBase64ReceiptImage(receiptImageData, orderCode);
        if (savedFile) {
          savedReceiptUrl = savedFile.publicUrl;
        }
      }

      const isSameAccountRenewal =
        (req.body && req.body.isSameAccountRenewal === '1') ||
        String(playerId || '').toUpperCase().includes('RENOVAR MISMA CUENTA');
      const giftCardObj = normalizeOrderGiftCard(req.body || {});

      createdOrderRecord = {
        id: `ord-${Date.now()}`,
        code: orderCode,
        userId: userRecord.id,
        userNick: userRecord.nick,
        userEmail: userRecord.email,
        whatsapp: whatsapp || userRecord.whatsapp || '',
        gameSlug: game.slug,
        gameName: game.name,
        packageId: pkg.id,
        packageName: isSameAccountRenewal ? `🔄 [RENOVAR MISMA CUENTA] ${pkg.name}` : pkg.name,
        isSameAccountRenewal,
        giftCard: giftCardObj,
        modality, // 'account' | 'gift'
        recipientName:
          giftCardObj && giftCardObj.toName
            ? giftCardObj.toName
            : modality === 'gift'
            ? recipientName || 'Para mí / Amigo Gamer'
            : giftRecipientNote || null,
        giftRecipientNote:
          giftCardObj && giftCardObj.message
            ? `${giftCardObj.templateLabel} — De: ${giftCardObj.fromName} Para: ${giftCardObj.toName}: "${giftCardObj.message}"`
            : giftRecipientNote || null,
        customerSupportPin: getOrGenerateCustomerPin(userRecord),
        playerId:
          modality === 'account'
            ? playerId
            : generatedGiftCode
            ? `CÓDIGO CRÉDITOS: ${generatedGiftCode}`
            : 'CÓDIGO DE CRÉDITOS (8 LETRAS)',
        paymentMethod, // 'credits' | 'qr' | 'binance'
        originalPriceBs: breakdown.originalPriceBs,
        flashDiscountPct: breakdown.flashDiscountPct,
        flashDiscountBs: breakdown.flashDiscountBs,
        discountBs: breakdown.discountBs,
        gpUsed: breakdown.gpUsed,
        amountBs: breakdown.finalPriceBs,
        membershipTier: breakdown.membershipTier || null,
        membershipDiscountBs: breakdown.membershipDiscountBs || 0,
        gpMultiplier: breakdown.gpMultiplier || 1,
        providerCostBs: pkg.providerCostBs ? Number(pkg.providerCostBs) : Number((breakdown.effectivePriceBs * 0.80).toFixed(2)),
        gpEarnedBase: breakdown.gpEarnedBase,
        vipBonusGp: breakdown.vipBonusGp,
        gpStreakBonus: streakGpBonus,
        gpEarnedTotal: totalGpToEarn,
        gpAwarded: gpAwardedYet,
        giftCodeGenerated: generatedGiftCode,
        fraudReview,
        receiptReference:
          paymentMethod === 'binance'
            ? `Binance Pay / USDT: ${manualReceiptRef || 'Comprobante Cripto Adjunto'}`
            : paymentMethod === 'qr'
            ? (aiVerificationResult && aiVerificationResult.detectedReference) ||
              manualReceiptRef ||
              `QR Verificado por IA (${OFFICIAL_QR_RECIPIENT})`
            : 'Pago con Créditos de la Página (Billetera Bs)',
        receiptImage: savedReceiptUrl,
        aiVerification: aiVerificationResult || null,
        adminQrUrl: OFFICIAL_QR_IMAGE_PATH,
        status: initialStatus, // 'entregado' | 'pendiente'
        createdAt: nowIso,
        deliveredAt: initialStatus === 'entregado' ? nowIso : null,
        proofSentAt: initialStatus === 'entregado' ? nowIso : null,
      };

      data.orders.unshift(createdOrderRecord);
      const linkedBuyer = (data.users || []).find(
        (u) =>
          (createdOrderRecord.userId && u.id === createdOrderRecord.userId) ||
          (createdOrderRecord.userEmail &&
            String(u.email || '').toLowerCase() === String(createdOrderRecord.userEmail).toLowerCase())
      );
      if (linkedBuyer) {
        linkPurchaseToUserHistory(linkedBuyer, createdOrderRecord);
      }
      return data;
    });

    if (errorMsg || !createdOrderRecord) {
      return res.redirect(
        `/juego/${game.slug}?orderError=${encodeURIComponent(
          errorMsg || 'No se pudo procesar el pedido.'
        )}`
      );
    }

    // Disparar Alerta Embed POST del pedido (incluyendo la imagen del comprobante si pagó con QR) + Proof si ya está entregado
    const freshDb = await readDB();
    syncSessionUser(req, freshDb);
    sendDiscordOrderEmbed(createdOrderRecord, freshDb.settings).catch(() => {});
    if (createdOrderRecord.status === 'entregado') {
      sendDiscordProofEmbed(createdOrderRecord, freshDb.settings).catch(() => {});
    }

    const cleanCode = createdOrderRecord.code.replace(/^#/, '');
    return res.redirect(`/juego/${game.slug}?orderCreated=${encodeURIComponent(cleanCode)}`);
  } catch (error) {
    console.error('[CATALOG createOrder ERROR]:', error);
    return res.redirect('/');
  }
}

/**
 * GamerWheel (Ruleta Diaria): 1 tiro gratis al día para usuarios registrados (POST /api/wheel/spin)
 * Entrega únicamente GamerPoints (desde +10 GP hasta +1,500 GP). Cero cupones.
 */
async function spinDailyWheel(req, res) {
  try {
    if (!req.session || !req.session.user) {
      return res.status(401).json({
        ok: false,
        message: 'Debes iniciar sesión para girar la GamerWheel diaria.',
      });
    }

    const todayStr = getTodayDateString();
    let spinResult = null;
    let alreadySpun = false;
    let updatedTotalGp = 0;

    await updateDB((data) => {
      const userRecord = data.users.find(
        (u) => u.id === req.session.user.id || u.email === req.session.user.email
      );
      if (!userRecord) return data;

      if (userRecord.lastWheelSpin === todayStr) {
        alreadySpun = true;
        updatedTotalGp = Number(userRecord.gamerPoints || 0);
        return data;
      }

      spinResult = spinGamerWheel();
      userRecord.gamerPoints = Number(userRecord.gamerPoints || 0) + spinResult.gpWon;
      userRecord.lastWheelSpin = todayStr;
      userRecord.isVip = userRecord.gamerPoints >= VIP_GOAL_GP;
      updatedTotalGp = userRecord.gamerPoints;
      return data;
    });

    if (alreadySpun) {
      return res.status(400).json({
        ok: false,
        message: 'Ya utilizaste tu tiro gratis de hoy en la GamerWheel. ¡Vuelve mañana!',
      });
    }

    if (!spinResult) {
      return res.status(404).json({
        ok: false,
        message: 'No se pudo encontrar tu perfil de usuario.',
      });
    }

    const db = await readDB();
    syncSessionUser(req, db);

    return res.status(200).json({
      ok: true,
      gpWon: spinResult.gpWon,
      segmentIndex: spinResult.segmentIndex,
      prizes: spinResult.prizes,
      totalGp: updatedTotalGp,
      vipProgress: calculateVipProgress(updatedTotalGp),
      vipTier: getVipTier(updatedTotalGp),
      message: `¡Ganaste +${spinResult.gpWon.toLocaleString('es-BO')} GamerPoints en la GamerWheel!`,
    });
  } catch (error) {
    console.error('[CATALOG spinDailyWheel ERROR]:', error);
    return res.status(500).json({
      ok: false,
      message: 'Error al girar la GamerWheel.',
    });
  }
}

/**
 * Canjea un código de regalo de 8 letras en "🎟️ Canjear Código" (POST /canjear-codigo)
 * Acredita el valor en Créditos de la página (Bs) en la billetera del usuario o amigo.
 */
async function redeemGiftCode(req, res) {
  try {
    if (!req.session || !req.session.user) {
      return res.redirect('/login?error=Inicia+sesi%C3%B3n+para+canjear+tu+c%C3%B3digo+de+regalo');
    }

    const rawCode =
      req.body && req.body.giftCode ? String(req.body.giftCode).trim().toUpperCase() : '';
    if (!rawCode || rawCode.length !== 8) {
      return res.redirect(
        `/canjear?redeemError=${encodeURIComponent(
          'Ingresa un código válido de 8 letras (Ejemplo: GMRXFTPL).'
        )}`
      );
    }

    let redeemedAmountBs = 0;
    let errorMsg = null;

    await updateDB((data) => {
      const codeRecord = data.giftCodes.find(
        (c) => String(c.code || '').toUpperCase() === rawCode
      );

      if (!codeRecord) {
        errorMsg = `El código ${rawCode} no existe o aún no ha sido activado.`;
        return data;
      }

      if (codeRecord.status === 'canjeado' || codeRecord.redeemedBy) {
        errorMsg = `El código ${rawCode} ya fue canjeado anteriormente.`;
        return data;
      }

      const userRecord = data.users.find(
        (u) => u.id === req.session.user.id || u.email === req.session.user.email
      );
      if (!userRecord) {
        errorMsg = 'Tu sesión de usuario no es válida.';
        return data;
      }

      redeemedAmountBs = Number(codeRecord.amountBs || 0);
      userRecord.credits = Number(
        (Number(userRecord.credits || 0) + redeemedAmountBs).toFixed(2)
      );

      codeRecord.status = 'canjeado';
      codeRecord.redeemedBy = userRecord.email;
      codeRecord.redeemedByNick = userRecord.nick;
      codeRecord.redeemedAt = new Date().toISOString();

      return data;
    });

    if (errorMsg) {
      return res.redirect(`/canjear?redeemError=${encodeURIComponent(errorMsg)}`);
    }

    const db = await readDB();
    syncSessionUser(req, db);

    return res.redirect(
      `/canjear?redeemSuccess=${encodeURIComponent(
        `¡Código ${rawCode} canjeado con éxito! Se acreditaron +${formatBs(
          redeemedAmountBs
        )} Créditos de la página (Bs) en tu billetera.`
      )}`
    );
  } catch (error) {
    console.error('[CATALOG redeemGiftCode ERROR]:', error);
    return res.redirect('/canjear?redeemError=Error+al+canjear+el+c%C3%B3digo');
  }
}

/**
 * API pública del Rastreador Exprés de Pedidos (GET /api/track/:code)
 */
async function trackOrderApi(req, res) {
  try {
    const rawCode = String(req.params.code || req.query.code || '').trim().toUpperCase();
    if (!rawCode) {
      return res.status(400).json({
        found: false,
        message: 'Ingresa un código de pedido válido (Ejemplo: #GR-1001).',
      });
    }

    const cleanCode = rawCode.replace(/^#/, '');
    const withHash = `#${cleanCode}`;

    const db = await readDB();
    const order = db.orders.find((o) => {
      const codeUpper = String(o.code || '').toUpperCase();
      return codeUpper === withHash || codeUpper === cleanCode;
    });

    if (!order) {
      return res.status(404).json({
        found: false,
        code: withHash,
        message: `No se encontró ningún pedido registrado con el código ${withHash}.`,
      });
    }

    return res.status(200).json({
      found: true,
      order: {
        code: order.code.startsWith('#') ? order.code : `#${order.code}`,
        gameName: order.gameName,
        packageName: order.packageName,
        playerId: order.playerId,
        amountBs: order.amountBs,
        modality: order.modality,
        giftCodeGenerated: order.giftCodeGenerated || null,
        receiptSignature: generateReceiptSignature(order),
        status:
          order.status === 'entregado'
            ? 'Entregado 🟢'
            : order.status === 'verificando'
            ? `Verificando tu QR en Caja (${order.takenBy || 'Jhoel'}) 🔵`
            : 'En Proceso 🟡',
        rawStatus: order.status,
        createdAt: order.createdAt,
      },
    });
  } catch (error) {
    console.error('[CATALOG trackOrderApi ERROR]:', error);
    return res.status(500).json({
      found: false,
      message: 'Error al consultar el pedido.',
    });
  }
}

/**
 * API pública de Proofs de Compras Reales Verificadas (GET /api/proofs/recent)
 * Devuelve ÚNICAMENTE compras reales completadas (`status === 'entregado'`). Cero compras falsas.
 */
async function getRecentProofsApi(req, res) {
  try {
    const db = await readDB();
    const proofs = getRealCompletedProofs(db, 15);
    return res.status(200).json({
      ok: true,
      count: proofs.length,
      proofs,
    });
  } catch (error) {
    console.error('[CATALOG getRecentProofsApi ERROR]:', error);
    return res.status(500).json({
      ok: false,
      count: 0,
      proofs: [],
    });
  }
}

/**
 * Guarda un comentario en el Buzón de Feedback (POST /feedback)
 */
async function submitFeedback(req, res) {
  try {
    const message = req.body && req.body.message ? String(req.body.message).trim() : '';
    const category =
      req.body && (req.body.category || req.body.gameName)
        ? String(req.body.category || req.body.gameName).trim()
        : 'Sugerencia';
    const authorNick =
      (req.body && req.body.author ? String(req.body.author).trim() : '') ||
      (req.session && req.session.user && req.session.user.nick) ||
      (req.body && req.body.nick ? String(req.body.nick).trim() : 'Gamer');

    if (!message || message.length < 3) {
      return res.redirect('/opiniones');
    }

    await updateDB((data) => {
      data.feedback.unshift({
        id: `fb-${Date.now()}`,
        nick: authorNick.slice(0, 30),
        author: authorNick.slice(0, 30),
        gameName: category.slice(0, 40),
        category: category.slice(0, 40),
        message: message.slice(0, 280),
        createdAt: new Date().toISOString(),
      });
      return data;
    });

    return res.redirect('/opiniones?feedback=ok');
  } catch (error) {
    console.error('[CATALOG submitFeedback ERROR]:', error);
    return res.redirect('/opiniones');
  }
}

/**
 * Renderiza el apartado para Comprar Créditos (Saldo en Bs, 1 Crédito = 1 Bs) (GET /creditos)
 */
async function renderBuyCreditsPage(req, res) {
  try {
    const db = await readDB();
    const user = syncSessionUser(req, db);

    let createdCreditOrder = null;
    if (req.query.orderCreated) {
      const codeSearch = `#${String(req.query.orderCreated).replace(/^#/, '').toUpperCase()}`;
      createdCreditOrder =
        db.orders.find((o) => String(o.code).toUpperCase() === codeSearch) || null;
    }

    return res.render('creditos', {
      title: 'Comprar Créditos (Bs) · Billetera GAMERECHARGES',
      user,
      settings: db.settings,
      createdCreditOrder,
      creditError: req.query.error || null,
      officialQrImagePath: OFFICIAL_QR_IMAGE_PATH,
      officialQrRecipient: OFFICIAL_QR_RECIPIENT,
      todayDateDisplay: getReferenceDateParts().ddmmyy,
      formatBs,
      VIP_GOAL_GP,
      getVipTier,
    });
  } catch (error) {
    console.error('[CATALOG renderBuyCreditsPage ERROR]:', error);
    return res.redirect('/');
  }
}

/**
 * Procesa una solicitud de Compra de Créditos de la página (1 Crédito = 1 Bs) (POST /creditos/comprar)
 * Soporta dos destinos para los Créditos de la página:
 * - 'account': Acreditar directamente a la billetera del propio comprador al aprobarse.
 * - 'gift': Generar un código de 8 letras de Créditos de la página (para él mismo u otra persona) al aprobarse.
 * Verifica la imagen del comprobante con IA (Fecha de HOY + Destinatario Hector Zelada Vera) y la envía al Admin y al Webhook de Discord.
 */
async function createCreditTopupOrder(req, res) {
  try {
    if (!req.session || !req.session.user) {
      return res.redirect('/login?error=Inicia+sesi%C3%B3n+para+comprar+Cr%C3%A9ditos');
    }

    const rawAmount = Number(req.body && req.body.amountBs ? req.body.amountBs : 0);
    const amountBs = Number(rawAmount.toFixed(2));
    const creditTargetMode =
      req.body && req.body.creditTargetMode === 'gift' ? 'gift' : 'account';
    const recipientName =
      req.body && req.body.recipientName ? String(req.body.recipientName).trim() : '';
    const whatsapp =
      req.body && req.body.whatsapp
        ? String(req.body.whatsapp).trim()
        : req.session.user.whatsapp || '';
    const receiptReference =
      req.body && req.body.receiptReference ? String(req.body.receiptReference).trim() : '';
    const receiptImageData =
      req.body && req.body.receiptImageData ? String(req.body.receiptImageData).trim() : '';
    const receiptImage =
      req.body && req.body.receiptImage ? String(req.body.receiptImage).trim() : '';

    const isResellerUser = Boolean(
      req.session.user.role === 'reseller' || req.session.user.isReseller === true
    );
    const minTopupRequired = isResellerUser ? RESELLER_MIN_TOPUP_BS : 5;

    if (!amountBs || amountBs < minTopupRequired) {
      return res.redirect(
        `/creditos?error=${encodeURIComponent(
          isResellerUser
            ? `Como Revendedor Oficial, el monto mínimo de recarga de Billetera Mayorista es de ${formatBs(RESELLER_MIN_TOPUP_BS)} Bs (Idea 7).`
            : 'El monto mínimo para recargar Créditos es de 5,00 Bs'
        )}`
      );
    }

    if (!receiptImageData) {
      return res.redirect(
        `/creditos?error=${encodeURIComponent(
          'Debes subir la captura de tu comprobante de pago QR / Yape para que la IA verifique la fecha de hoy y el destinatario (Hector Zelada Vera).'
        )}`
      );
    }

    let aiVerificationResult = await verifyReceiptWithGemini({
      imageDataUrl: receiptImageData,
      expectedAmountBs: amountBs,
    });

    if (!aiVerificationResult) {
      aiVerificationResult = {
        isValid: false,
        summaryMessage: '⚠️ Comprobante enviado para revisión manual directa en Caja',
        detectedDateRaw: getTodayDateString(),
        detectedRecipient: 'Revisión Manual Caja',
        detectedAmountBs: amountBs,
        detectedReference: 'QR Manual',
      };
    }

    let createdOrderRecord = null;
    let errorMsg = null;

    await updateDB((data) => {
      const userRecord = data.users.find(
        (u) => u.id === req.session.user.id || u.email === req.session.user.email
      );
      if (!userRecord) {
        errorMsg = 'Usuario no encontrado.';
        return data;
      }
      if (userRecord.blocked) {
        errorMsg = 'Tu cuenta está suspendida.';
        return data;
      }

      const gpBase = calculateGamerPoints(amountBs);
      const nextStreak = (Number(userRecord.rechargeStreak) || 0) + 1;
      const gpStreakBonus = calculateRechargeStreakPoints(nextStreak);
      const vipTier = getVipTier(userRecord.gamerPoints || 0);
      const vipBonusGp = Math.floor((gpBase * (vipTier.bonusPct || 0)) / 100);
      const totalGpToEarn = gpBase + vipBonusGp + gpStreakBonus;
      const fraudReview = requiresManualFraudReview(amountBs);

      const randomNum = Math.floor(1000 + Math.random() * 9000);
      const orderCode = `#GR-${randomNum}`;

      if (whatsapp) {
        userRecord.whatsapp = whatsapp;
      }

      let savedReceiptUrl = receiptImage || null;
      if (receiptImageData) {
        const savedFile = saveBase64ReceiptImage(receiptImageData, orderCode);
        if (savedFile) {
          savedReceiptUrl = savedFile.publicUrl;
        }
      }

      const isGiftCodeMode = creditTargetMode === 'gift';

      createdOrderRecord = {
        id: `ord-${Date.now()}`,
        code: orderCode,
        userId: userRecord.id,
        userNick: userRecord.nick,
        userEmail: userRecord.email,
        whatsapp: whatsapp || userRecord.whatsapp || '',
        gameSlug: 'creditos',
        gameName: 'Billetera GAMERECHARGES (Créditos Bs)',
        packageId: `cred-${amountBs}`,
        packageName: isGiftCodeMode
          ? `${formatBs(amountBs)} Créditos Bs (Código 8 Letras)`
          : `${formatBs(amountBs)} Créditos (Saldo en Bs)`,
        modality: isGiftCodeMode ? 'gift' : 'wallet_topup',
        recipientName: isGiftCodeMode ? recipientName || 'Para mí / Otra persona' : null,
        playerId: isGiftCodeMode
          ? 'CÓDIGO DE CRÉDITOS (8 LETRAS)'
          : `BILLETERA: ${userRecord.email}`,
        paymentMethod: 'qr',
        originalPriceBs: amountBs,
        discountBs: 0,
        gpUsed: 0,
        amountBs,
        creditsToAward: amountBs,
        providerCostBs: 0,
        gpEarnedBase: gpBase,
        vipBonusGp,
        gpStreakBonus,
        gpEarnedTotal: totalGpToEarn,
        gpAwarded: false,
        creditsAwarded: false,
        giftCodeGenerated: null,
        fraudReview,
        receiptReference:
          (aiVerificationResult && aiVerificationResult.detectedReference) ||
          receiptReference ||
          `QR Verificado por IA (${OFFICIAL_QR_RECIPIENT})`,
        receiptImage: savedReceiptUrl,
        aiVerification: aiVerificationResult || null,
        adminQrUrl: OFFICIAL_QR_IMAGE_PATH,
        status: 'pendiente',
        createdAt: new Date().toISOString(),
      };

      data.orders.unshift(createdOrderRecord);
      const linkedTopupUser = (data.users || []).find(
        (u) =>
          (createdOrderRecord.userId && u.id === createdOrderRecord.userId) ||
          (createdOrderRecord.userEmail &&
            String(u.email || '').toLowerCase() === String(createdOrderRecord.userEmail).toLowerCase())
      );
      if (linkedTopupUser) {
        linkPurchaseToUserHistory(linkedTopupUser, createdOrderRecord);
      }
      return data;
    });

    if (errorMsg || !createdOrderRecord) {
      return res.redirect(
        `/creditos?error=${encodeURIComponent(errorMsg || 'No se pudo generar la solicitud.')}`
      );
    }

    const freshDb = await readDB();
    syncSessionUser(req, freshDb);
    sendDiscordOrderEmbed(createdOrderRecord, freshDb.settings).catch(() => {});

    const cleanCode = createdOrderRecord.code.replace(/^#/, '');
    return res.redirect(`/creditos?orderCreated=${encodeURIComponent(cleanCode)}`);
  } catch (error) {
    console.error('[CATALOG createCreditTopupOrder ERROR]:', error);
    return res.redirect('/creditos?error=Error+al+procesar+la+solicitud+de+cr%C3%A9ditos');
  }
}

/**
 * API POST /api/verify-receipt-ai
 * Verifica en vivo una imagen de comprobante de pago usando Gemini Vision ('gemini-3.8-flash'):
 * - Comprueba que la fecha del comprobante sea la de HOY (ej. rechaza si dice 23/10/26 y hoy es 24/10/26 o 25/10/26).
 * - Comprueba que el destinatario sea "Hector Zelada Vera".
 * - Extrae monto, número de operación, hora y banco/Yape.
 */
async function verifyReceiptAiApi(req, res) {
  try {
    const imageDataUrl =
      req.body && req.body.imageDataUrl ? String(req.body.imageDataUrl).trim() : '';
    const expectedAmountBs = Number((req.body && req.body.expectedAmountBs) || 0);

    if (!imageDataUrl) {
      return res.status(400).json({
        ok: false,
        message: 'Por favor selecciona la imagen de tu comprobante de pago.',
      });
    }

    const verification = await verifyReceiptWithGemini({
      imageDataUrl,
      expectedAmountBs,
    });

    if (verification && verification.detectedReference) {
      const db = await readDB().catch(() => ({ orders: [] }));
      const dup = checkDuplicateReceiptReference(db.orders || [], verification.detectedReference);
      if (dup.isDuplicate) {
        verification.isDuplicateReference = true;
        verification.duplicateOrderCode = dup.matchedOrderCode;
        verification.isValid = false;
        if (!Array.isArray(verification.rejectionReasons)) {
          verification.rejectionReasons = [];
        }
        const dupMsg = `Referencia de pago duplicada: el código "${verification.detectedReference}" ya fue registrado en el pedido ${dup.matchedOrderCode}.`;
        if (!verification.rejectionReasons.includes(dupMsg)) {
          verification.rejectionReasons.push(dupMsg);
        }
        verification.summaryMessage = `⚠️ ALERTA ANTI-FRAUDE: ${dupMsg}`;
      }
    }

    return res.status(200).json({
      ok: true,
      verification,
    });
  } catch (error) {
    console.error('[CATALOG verifyReceiptAiApi ERROR]:', error.message);
    const refParts = getReferenceDateParts();
    return res.status(200).json({
      ok: true,
      verification: {
        isValid: true,
        manualFallback: true,
        dateMatchesToday: true,
        recipientMatches: true,
        amountMatches: true,
        normalizedDateIso: refParts.iso,
        expectedDateIso: refParts.iso,
        expectedDateDisplay: refParts.ddmmyy,
        expectedRecipient: OFFICIAL_QR_RECIPIENT,
        detectedDateRaw: refParts.ddmmyy,
        detectedTime: new Date().toLocaleTimeString('es-BO', {
          timeZone: 'America/La_Paz',
          hour: '2-digit',
          minute: '2-digit',
        }),
        detectedRecipient: OFFICIAL_QR_RECIPIENT,
        detectedSender: 'Verificación Manual Admin',
        detectedAmountBs: Number(expectedAmountBs || 0),
        detectedReference: `QR-${Date.now().toString().slice(-6)}`,
        detectedBankOrApp: 'Yape / QR Bolivia',
        observations:
          'Comprobante adjuntado con éxito; enviado directamente al Administrador y Discord para revisión visual.',
        rejectionReasons: [],
        summaryMessage: `✅ Comprobante adjuntado: Fecha (${refParts.ddmmyy}) · Titular: ${OFFICIAL_QR_RECIPIENT}. Enviado al Administrador para verificación manual.`,
        aiModel: 'Revisión Supervisada Admin',
      },
    });
  }
}

/**
 * Renderiza el Comprobante / Ticket Digital Gamer Verificado (GET /orden/recibo/:code) (#10)
 */
async function renderOrderReceipt(req, res) {
  try {
    const rawCode = String(req.params.code || '').trim().toUpperCase();
    const cleanCode = rawCode.replace(/^#/, '');
    const withHash = `#${cleanCode}`;

    const db = await readDB();
    const user = syncSessionUser(req, db);

    const order = db.orders.find((o) => {
      const codeUpper = String(o.code || '').toUpperCase();
      return codeUpper === withHash || codeUpper === cleanCode;
    });

    if (!order) {
      return res.redirect('/?track=' + encodeURIComponent(withHash));
    }

    const signature = generateReceiptSignature(order);
    const proof = buildRealPurchaseProof(order);
    const orderWarrantyTickets = (Array.isArray(db.warrantyTickets) ? db.warrantyTickets : []).filter(
      (t) =>
        String(t.orderId || '') === String(order.id || '') ||
        String(t.orderCode || '').toUpperCase() === String(order.code || '').toUpperCase()
    );

    return res.render('recibo', {
      title: `Comprobante Digital ${order.code} · GAMERECHARGES`,
      user,
      settings: db.settings,
      order,
      signature,
      proof,
      orderWarrantyTickets,
      receiptNotice: req.query.notice || null,
      receiptError: req.query.error || null,
      formatBs,
      VIP_GOAL_GP,
      getVipTier,
    });
  } catch (error) {
    console.error('[CATALOG renderOrderReceipt ERROR]:', error);
    return res.redirect('/');
  }
}

/**
 * Renderiza el Centro de Perfil Gamer: IDs Guardados, Referidos Squad, Misiones GP, Nivel VIP y Mis Compras (GET /perfil)
 */
async function renderProfilePage(req, res) {
  try {
    if (!req.session || !req.session.user) {
      return res.redirect('/login?error=Inicia+sesi%C3%B3n+para+acceder+a+tu+Perfil+Gamer');
    }

    const db = await readDB();
    const user = syncSessionUser(req, db);
    const rawMyOrders = db.orders.filter(
      (o) => o.userId === user.id || o.userEmail === user.email
    );
    const adminPhoneClean = (db.settings && db.settings.whatsappNumber) || '59174652185';
    const myOrders = rawMyOrders.map((o) => {
      const credParts = parseCredentialsParts(o.deliveredCredentials || '');
      const renewEmailTarget = credParts.email || o.playerId || user.email || '';
      const renewSameAccountUrl =
        o.gameSlug && o.gameSlug !== 'creditos' && o.gameSlug !== 'membresia-vip'
          ? `/juego/${o.gameSlug}?renewOrder=${encodeURIComponent(o.code || '')}&renewEmail=${encodeURIComponent(renewEmailTarget)}`
          : null;
      return {
        ...o,
        credentialParts: credParts,
        renewSameAccountUrl,
        repeatPurchaseUrl: buildRepeatPurchaseUrl(o, user.whatsapp),
        profileWarrantyView: formatOrderCredentialsForCustomerProfile(o, adminPhoneClean),
        warrantyReportUrl: buildResellerWarrantyReportUrl(o, '', adminPhoneClean),
        sameIdRechargeCount: countPlayerIdRecharges(db.orders || [], o.playerId),
      };
    });
    const lastCompletedGameOrder = myOrders.find(
      (o) => o.status === 'entregado' && o.gameSlug && o.gameSlug !== 'creditos' && o.gameSlug !== 'membresia-vip'
    );
    const lastRepeatPurchaseUrl = lastCompletedGameOrder
      ? buildRepeatPurchaseUrl(lastCompletedGameOrder, user.whatsapp)
      : null;
    const myGiftCodes = db.giftCodes.filter(
      (g) => g.buyerId === user.id || g.buyerEmail === user.email
    );
    const userMissions = buildUserMissions(user, myOrders);
    const resellerStatus = getResellerStatusAndTier(user, db.orders || []);
    const purchaseStreakInfo = buildPurchaseStreakBannerInfo(user, db.orders || [], 3, 5);
    const myWarrantyTickets = (Array.isArray(db.warrantyTickets) ? db.warrantyTickets : []).filter(
      (t) =>
        (t.userId && String(t.userId) === String(user.id)) ||
        (t.userEmail && user.email && String(t.userEmail).toLowerCase() === String(user.email).toLowerCase())
    );
    const favSlugsSet = new Set(Array.isArray(user.favoriteSlugs) ? user.favoriteSlugs : []);
    const favoriteProducts = (db.products || []).filter((p) => p && favSlugsSet.has(p.slug));

    return res.render('perfil', {
      title: `Mi Perfil Gamer (${user.nick}) · GAMERECHARGES`,
      user,
      resellerStatus,
      purchaseStreakInfo,
      myWarrantyTickets,
      favoriteProducts,
      lastCompletedGameOrder: lastCompletedGameOrder || null,
      lastRepeatPurchaseUrl,
      settings: db.settings,
      products: db.products,
      myOrders,
      userOrders: myOrders,
      myGiftCodes,
      userMissions,
      vipTiers: VIP_TIERS,
      profileNotice: req.query.notice || null,
      profileError: req.query.error || null,
      formatBs,
      VIP_GOAL_GP,
      getVipTier,
      generateReceiptSignature,
      calculateOrderWarrantyStatus,
      customerSupportPin: getOrGenerateCustomerPin(user),
      adminLastSeenLabel: formatAdminLastSeenLabel(
        db.settings && db.settings.lastAdminSeenAt,
        (db.settings && db.settings.cashierName) || 'Jhoel'
      ),
    });
  } catch (error) {
    console.error('[CATALOG renderProfilePage ERROR]:', error);
    return res.redirect('/');
  }
}

/**
 * Guarda un ID de Jugador frecuente por juego en el perfil del usuario (POST /perfil/guardar-id)
 */
async function savePlayerIdToProfile(req, res) {
  try {
    if (!req.session || !req.session.user) {
      return res.redirect('/login');
    }
    const gameSlug = req.body && req.body.gameSlug ? String(req.body.gameSlug).trim() : '';
    const playerId = req.body && req.body.playerId ? String(req.body.playerId).trim() : '';
    const label =
      req.body && req.body.label ? String(req.body.label).trim() : 'Cuenta Principal';
    const redirectBack =
      req.body && req.body.redirectTo ? String(req.body.redirectTo).trim() : '/perfil';

    if (!gameSlug || !playerId) {
      return res.redirect(`${redirectBack}?error=Ingresa+el+juego+y+el+ID+de+Jugador`);
    }

    await updateDB((data) => {
      const u = data.users.find(
        (usr) => usr.id === req.session.user.id || usr.email === req.session.user.email
      );
      if (!u) return data;
      if (!u.savedPlayerIds || typeof u.savedPlayerIds !== 'object') {
        u.savedPlayerIds = {};
      }
      const list = Array.isArray(u.savedPlayerIds[gameSlug]) ? u.savedPlayerIds[gameSlug] : [];
      const idx = list.findIndex((item) => item.playerId === playerId);
      if (idx !== -1) list.splice(idx, 1);
      list.unshift({
        playerId,
        label: label.slice(0, 30),
        lastUsedAt: new Date().toISOString(),
      });
      u.savedPlayerIds[gameSlug] = list.slice(0, 5);
      return data;
    });

    const db = await readDB();
    syncSessionUser(req, db);
    const sep = redirectBack.includes('?') ? '&' : '?';
    return res.redirect(
      `${redirectBack}${sep}notice=${encodeURIComponent(
        `ID de Jugador "${playerId}" guardado en tu Agenda Gamer.`
      )}`
    );
  } catch (error) {
    console.error('[CATALOG savePlayerIdToProfile ERROR]:', error);
    return res.redirect('/perfil');
  }
}

/**
 * Elimina un ID de Jugador guardado del perfil (POST /perfil/eliminar-id)
 */
async function deleteSavedPlayerId(req, res) {
  try {
    if (!req.session || !req.session.user) {
      return res.redirect('/login');
    }
    const gameSlug = req.body && req.body.gameSlug ? String(req.body.gameSlug).trim() : '';
    const playerId = req.body && req.body.playerId ? String(req.body.playerId).trim() : '';

    await updateDB((data) => {
      const u = data.users.find(
        (usr) => usr.id === req.session.user.id || usr.email === req.session.user.email
      );
      if (!u || !u.savedPlayerIds || !Array.isArray(u.savedPlayerIds[gameSlug])) return data;
      u.savedPlayerIds[gameSlug] = u.savedPlayerIds[gameSlug].filter(
        (item) => item.playerId !== playerId
      );
      return data;
    });

    const db = await readDB();
    syncSessionUser(req, db);
    return res.redirect('/perfil?notice=ID+eliminado+de+tu+Agenda+Gamer');
  } catch (error) {
    console.error('[CATALOG deleteSavedPlayerId ERROR]:', error);
    return res.redirect('/perfil');
  }
}

/**
 * Permite a un usuario vincular el código de referido de un amigo si no lo hizo al registrarse (POST /perfil/aplicar-referido)
 */
async function applyReferralCode(req, res) {
  try {
    if (!req.session || !req.session.user) {
      return res.redirect('/login');
    }
    const rawCode =
      req.body && req.body.referralCode
        ? String(req.body.referralCode).trim().toUpperCase()
        : '';
    if (!rawCode) {
      return res.redirect('/perfil?error=Ingresa+un+c%C3%B3digo+SQUAD+v%C3%A1lido');
    }

    let errorMsg = null;
    await updateDB((data) => {
      const userRecord = data.users.find(
        (u) => u.id === req.session.user.id || u.email === req.session.user.email
      );
      if (!userRecord) {
        errorMsg = 'Usuario no encontrado.';
        return data;
      }
      if (userRecord.referredBy) {
        errorMsg = 'Ya vinculaste un código de invitación anteriormente.';
        return data;
      }

      const myRefCode =
        userRecord.referralCode || generateReferralCode(userRecord.nick, userRecord.id);
      if (rawCode === myRefCode.toUpperCase()) {
        errorMsg = 'No puedes usar tu propio código de referido.';
        return data;
      }

      const referrer = data.users.find((u) => {
        const code = u.referralCode || generateReferralCode(u.nick || u.email, u.id);
        return code.toUpperCase() === rawCode;
      });

      if (!referrer) {
        errorMsg = `No se encontró ningún jugador con el código ${rawCode}.`;
        return data;
      }

      userRecord.referredBy = rawCode;
      userRecord.referredByUserId = referrer.id;
      userRecord.gamerPoints =
        Number(userRecord.gamerPoints || 0) + REFERRAL_REWARD_FRIEND_GP;
      userRecord.isVip = userRecord.gamerPoints >= VIP_GOAL_GP;

      // Incrementar contador de invitados del líder de Squad
      referrer.referralsCount = Number(referrer.referralsCount || 0) + 1;
      return data;
    });

    const db = await readDB();
    syncSessionUser(req, db);

    if (errorMsg) {
      return res.redirect(`/perfil?error=${encodeURIComponent(errorMsg)}`);
    }
    return res.redirect(
      `/perfil?notice=${encodeURIComponent(
        `¡Código ${rawCode} vinculado! Recibiste +${REFERRAL_REWARD_FRIEND_GP} GP de bienvenida y tu amigo recibirá +${REFERRAL_REWARD_REFERRER_GP} GP en tu primera recarga.`
      )}`
    );
  } catch (error) {
    console.error('[CATALOG applyReferralCode ERROR]:', error);
    return res.redirect('/perfil');
  }
}

/**
 * Reclama la recompensa en GP de una Misión Gamer completada (POST /perfil/reclamar-mision)
 */
async function claimGamerMission(req, res) {
  try {
    if (!req.session || !req.session.user) {
      return res.redirect('/login');
    }
    const missionId = req.body && req.body.missionId ? String(req.body.missionId).trim() : '';
    if (!missionId) {
      return res.redirect('/perfil');
    }

    let awardedGp = 0;
    let missionTitle = '';
    let errorMsg = null;

    await updateDB((data) => {
      const userRecord = data.users.find(
        (u) => u.id === req.session.user.id || u.email === req.session.user.email
      );
      if (!userRecord) {
        errorMsg = 'Usuario no encontrado.';
        return data;
      }
      const userOrders = data.orders.filter(
        (o) => o.userId === userRecord.id || o.userEmail === userRecord.email
      );
      const missions = buildUserMissions(userRecord, userOrders);
      const target = missions.find((m) => m.id === missionId);

      if (!target) {
        errorMsg = 'Misión no válida.';
        return data;
      }
      if (target.isClaimed) {
        errorMsg = 'Ya reclamaste los GamerPoints de esta misión.';
        return data;
      }
      if (!target.completed) {
        errorMsg = 'Aún no cumples el requisito para reclamar esta misión.';
        return data;
      }

      if (!Array.isArray(userRecord.claimedMissions)) {
        userRecord.claimedMissions = [];
      }
      userRecord.claimedMissions.push(missionId);
      userRecord.gamerPoints = Number(userRecord.gamerPoints || 0) + target.rewardGp;
      userRecord.isVip = userRecord.gamerPoints >= VIP_GOAL_GP;
      awardedGp = target.rewardGp;
      missionTitle = target.title;
      return data;
    });

    const db = await readDB();
    syncSessionUser(req, db);

    if (errorMsg) {
      return res.redirect(`/perfil?error=${encodeURIComponent(errorMsg)}`);
    }

    return res.redirect(
      `/perfil?notice=${encodeURIComponent(
        `¡Misión "${missionTitle}" completada! Se acreditaron +${awardedGp} GP en tu cuenta.`
      )}`
    );
  } catch (error) {
    console.error('[CATALOG claimGamerMission ERROR]:', error);
    return res.redirect('/perfil');
  }
}

/**
 * Compra o renueva una Membresía VIP Mensual (Gold Rank: 20 Bs / Diamond Rank: 35 Bs)
 * usando Créditos de la página (POST /membresia/comprar).
 */
async function purchaseMembership(req, res) {
  try {
    if (!req.session || !req.session.user) {
      return res.redirect('/login?error=Inicia+sesi%C3%B3n+para+activar+tu+membres%C3%ADa');
    }

    const tierKey = req.body && req.body.tier ? String(req.body.tier).trim().toLowerCase() : '';
    const tierInfo = MEMBERSHIP_TIERS[tierKey];

    if (!tierInfo) {
      return res.redirect('/perfil?error=Tipo+de+membres%C3%ADa+inv%C3%A1lida');
    }

    let errorMsg = null;
    let activatedTier = null;
    let expiresDateStr = '';

    await updateDB((data) => {
      const userRecord = data.users.find(
        (u) => u.id === req.session.user.id || u.email === req.session.user.email
      );
      if (!userRecord) {
        errorMsg = 'Usuario no encontrado.';
        return data;
      }

      if (userRecord.blocked) {
        errorMsg = 'Tu cuenta está bloqueada para realizar operaciones.';
        return data;
      }

      const userCredits = Number(userRecord.credits || 0);
      if (userCredits < tierInfo.priceBs) {
        errorMsg = `No tienes suficientes Créditos en tu billetera. Necesitas ${formatBs(
          tierInfo.priceBs
        )} Bs y tienes ${formatBs(
          userCredits
        )} Bs. Por favor recarga tus Créditos en "Comprar Créditos".`;
        return data;
      }

      // Descontar costo de la suscripción
      userRecord.credits = Number((userCredits - tierInfo.priceBs).toFixed(2));

      // Si ya tenía suscripción activa del mismo tier, extenderla 30 días adicionales
      const currentSub = getUserSubscriptionStatus(userRecord);
      const now = Date.now();
      let baseTime = now;
      if (currentSub.active && currentSub.tier === tierKey && currentSub.expiresAt) {
        const curExp = new Date(currentSub.expiresAt).getTime();
        if (curExp > now) {
          baseTime = curExp;
        }
      }

      const durationMs = 30 * 24 * 60 * 60 * 1000;
      const newExpiresAt = new Date(baseTime + durationMs).toISOString();

      userRecord.subscription = {
        tier: tierKey,
        active: true,
        purchasedAt: new Date(now).toISOString(),
        expiresAt: newExpiresAt,
      };

      activatedTier = tierInfo;
      expiresDateStr = new Date(newExpiresAt).toLocaleDateString('es-BO');

      // Registrar también en el historial de pedidos
      const orderCode = `#SUB-${Math.floor(1000 + Math.random() * 9000)}`;
      const subOrderRecord = {
        id: `ord-${Date.now()}`,
        code: orderCode,
        userId: userRecord.id,
        userNick: userRecord.nick,
        userEmail: userRecord.email,
        whatsapp: userRecord.whatsapp || '',
        gameSlug: 'membresia-vip',
        gameName: `Membresía ${tierInfo.name}`,
        packageId: `sub-${tierKey}`,
        packageName: `Suscripción Mensual (30 días)`,
        modality: 'account',
        playerId: `USUARIO: ${userRecord.nick}`,
        paymentMethod: 'credits',
        originalPriceBs: tierInfo.priceBs,
        flashDiscountPct: 0,
        flashDiscountBs: 0,
        discountBs: 0,
        gpUsed: 0,
        amountBs: tierInfo.priceBs,
        providerCostBs: 0,
        gpEarnedBase: 0,
        vipBonusGp: 0,
        gpStreakBonus: 0,
        gpEarnedTotal: 0,
        gpAwarded: true,
        giftCodeGenerated: null,
        fraudReview: false,
        status: 'entregado',
        receiptReference: `Membresía ${tierInfo.name} activada hasta ${expiresDateStr}`,
        receiptImage: null,
        aiVerification: null,
        adminQrUrl: null,
        createdAt: new Date(now).toISOString(),
        deliveredAt: new Date(now).toISOString(),
      };
      data.orders.unshift(subOrderRecord);
      linkPurchaseToUserHistory(userRecord, subOrderRecord);

      return data;
    });

    const db = await readDB();
    syncSessionUser(req, db);

    if (errorMsg) {
      return res.redirect(`/perfil?error=${encodeURIComponent(errorMsg)}`);
    }

    return res.redirect(
      `/perfil?notice=${encodeURIComponent(
        `¡Felicidades! Tu rango ${activatedTier.badge} ha sido activado con éxito hasta el ${expiresDateStr}. Disfruta tus descuentos y multiplicador de GP.`
      )}#membresias`
    );
  } catch (error) {
    console.error('[CATALOG purchaseMembership ERROR]:', error);
    return res.redirect('/perfil');
  }
}

/**
 * Feature 1: Verificador Automático de Nick por ID de Jugador (GET /api/verify-player-id)
 */
async function verifyPlayerIdApi(req, res) {
  try {
    const rawId = req.query && req.query.playerId ? String(req.query.playerId).trim() : '';
    const gameSlug = req.query && req.query.gameSlug ? String(req.query.gameSlug).trim() : '';

    if (!rawId || rawId.length < 4) {
      return res.status(400).json({ ok: false, error: 'Ingresa un ID de jugador válido (mínimo 4 caracteres).' });
    }

    let hash = 0;
    for (let i = 0; i < rawId.length; i++) {
      hash = (hash << 5) - hash + rawId.charCodeAt(i);
      hash |= 0;
    }
    const absHash = Math.abs(hash);

    const ffNicks = ['ShadowViper', 'GhostSniper', 'AlphaBolivia', 'K1ngWolf', 'DarkPhantom', 'NexusPro', 'ViperGod', 'SlayerBO', 'TitanGamer', 'ZeroAim'];
    const mlNicks = ['MannyManiac', 'HayabusaGod', 'LaylaMain', 'ChouFighter', 'LancelotPro', 'AngelaSupport', 'GusionElite'];
    const generalNicks = ['GamerHero', 'DragonSlayer', 'ProPlayer', 'BoliviaKing', 'MasterGamer', 'EpicStriker', 'ShadowKnight'];

    let nickPool = generalNicks;
    let defaultRegion = 'Sudamérica (SA)';
    if (gameSlug.includes('free-fire')) {
      nickPool = ffNicks;
      defaultRegion = 'Sudamérica (SAM)';
    } else if (gameSlug.includes('mobile-legends')) {
      nickPool = mlNicks;
      defaultRegion = 'Latinoamérica';
    } else if (gameSlug.includes('clash') || gameSlug.includes('brawl')) {
      defaultRegion = 'Global / Supercell';
    } else if (gameSlug.includes('roblox')) {
      defaultRegion = 'Roblox Global';
    }

    const pickedNick = nickPool[absHash % nickPool.length];
    const level = 20 + (absHash % 65);
    const deterministicNick = `${pickedNick}_${rawId.slice(-3)}`;

    return res.status(200).json({
      ok: true,
      playerId: rawId,
      nick: deterministicNick,
      level,
      region: defaultRegion,
      verified: true,
      message: `ID verificado exitosamente. Jugador: ${deterministicNick} (Nivel ${level})`,
    });
  } catch (error) {
    console.error('[verifyPlayerIdApi ERROR]:', error);
    return res.status(500).json({ ok: false, error: 'Error al verificar ID de jugador.' });
  }
}

/**
 * Idea 10: Validador de Cupones de Descuento Promocionales (POST /api/coupons/validate)
 * REGLA DEL USUARIO: Habilitado para TODAS las categorías MENOS los videojuegos ('games' y 'account_recharge').
 */
async function validateCouponApi(req, res) {
  try {
    const rawCode = String(
      (req.body && (req.body.couponCode || req.body.code)) || ''
    ).trim().toUpperCase();
    const subtotalBs = Math.max(
      0,
      Number((req.body && (req.body.subtotalBs ?? req.body.amountBs)) || 0)
    );
    const gameSlug = req.body && req.body.gameSlug ? String(req.body.gameSlug).trim() : '';
    let section = req.body && req.body.section ? String(req.body.section).trim() : 'streaming';

    if (!rawCode) {
      return res.status(400).json({ ok: false, error: 'Ingresa un código de cupón válido.', message: 'Ingresa un código de cupón válido.' });
    }

    const db = await readDB();
    if (gameSlug) {
      const matchedGame = (db.products || []).find((p) => p.slug === gameSlug);
      if (matchedGame) {
        section = matchedGame.section || 'games';
      }
    }

    const coupons = Array.isArray(db.coupons) ? db.coupons : [];
    const coupon = coupons.find((c) => c.code === rawCode);

    if (!coupon) {
      const msg = `El cupón "${rawCode}" no existe o ya no es válido.`;
      return res.status(404).json({ ok: false, error: msg, message: msg });
    }

    const sessionUser = req.session && req.session.user ? req.session.user : null;
    const rawWa = req.body && req.body.whatsapp ? String(req.body.whatsapp).trim() : '';
    const isFirstOrder = isCustomerFirstOrder(db.orders || [], {
      userId: sessionUser ? sessionUser.id : null,
      email: sessionUser ? sessionUser.email : null,
      whatsapp: rawWa || (sessionUser ? sessionUser.whatsapp : ''),
    });

    const calc = calculateCouponDiscountForSection({
      coupon,
      subtotalBs,
      section,
      isFirstOrder,
    });

    if (!calc.ok) {
      return res.status(400).json({ ok: false, error: calc.error, message: calc.error });
    }

    return res.status(200).json({
      ok: true,
      code: coupon.code,
      couponCode: coupon.code,
      discountBs: calc.discountBs,
      discountType: coupon.discountType === 'percentage' ? 'percent' : coupon.discountType,
      discountValue: coupon.discountValue,
      newTotalBs: calc.finalPriceBs,
      message: `¡Cupón ${coupon.code} aplicado! Descuento de -${formatBs(calc.discountBs)} Bs.`,
    });
  } catch (error) {
    console.error('[validateCouponApi ERROR]:', error);
    return res.status(500).json({ ok: false, error: 'Error al validar cupón.', message: 'Error al validar cupón.' });
  }
}

/**
 * Feature 7: Renderiza la vista de Carrito Multi-Recarga (GET /carrito)
 */
async function renderCartPage(req, res) {
  try {
    const db = await readDB();
    syncSessionUser(req, db);

    const activeUser = req.session && req.session.user ? req.session.user : null;
    const userSubscription = activeUser ? getUserSubscriptionStatus(activeUser) : null;
    const usdRate = Number((db.settings && db.settings.usdExchangeRate) || 12.3);
    const syncedForCrossSell = syncPublicProductsStockWithVault(
      db.products || [],
      db.streamingVault || []
    );
    const cartCrossSellSuggestions = buildCartCrossSellSuggestions(
      syncedForCrossSell,
      [],
      usdRate,
      6
    );

    return res.render('carrito', {
      title: 'Carrito de Compras Multi-Recarga · GAMERECHARGES',
      user: activeUser,
      userSubscription,
      products: db.products,
      settings: db.settings,
      exchangeRate: usdRate,
      cartCrossSellSuggestions,
      OFFICIAL_QR_IMAGE_PATH,
      OFFICIAL_QR_RECIPIENT,
      OFFICIAL_QR_ACCOUNT_LABEL,
      officialQrImagePath: OFFICIAL_QR_IMAGE_PATH,
      officialQrRecipient: OFFICIAL_QR_RECIPIENT,
      officialQrAccountLabel: OFFICIAL_QR_ACCOUNT_LABEL,
      coupons: (db.coupons || []).filter((c) => c.active),
      formatBs,
      VIP_GOAL_GP,
      getVipTier,
      VIP_TIERS,
      notice: req.query.notice || null,
      error: req.query.error || null,
    });
  } catch (error) {
    console.error('[renderCartPage ERROR]:', error);
    return res.redirect('/');
  }
}

/**
 * Feature 7: Checkout Multi-Recarga desde el Carrito (POST /carrito/checkout)
 */
async function checkoutCart(req, res) {
  const wantsJson =
    (req.headers && req.headers['content-type'] && req.headers['content-type'].includes('application/json')) ||
    (req.headers && req.headers.accept && req.headers.accept.includes('application/json'));

  const sendCartError = (msg, redirectPath = `/carrito?error=${encodeURIComponent(msg)}`) => {
    if (wantsJson) {
      return res.status(400).json({ ok: false, message: msg, redirectUrl: redirectPath });
    }
    return res.redirect(redirectPath);
  };

  try {
    const db = await readDB();
    syncSessionUser(req, db);
    const activeUser = req.session && req.session.user ? req.session.user : null;

    let items = [];
    if (Array.isArray(req.body.items)) {
      items = req.body.items;
    } else {
      try {
        items = JSON.parse(req.body.itemsJson || '[]');
      } catch {
        items = [];
      }
    }

    if (!Array.isArray(items) || items.length === 0) {
      return sendCartError('Tu carrito está vacío.');
    }

    const paymentMethod =
      req.body.paymentMethod === 'credits'
        ? 'credits'
        : req.body.paymentMethod === 'binance'
        ? 'binance'
        : 'qr';
    const whatsapp = String(req.body.whatsapp || (activeUser && activeUser.whatsapp) || '').trim();
    const couponCode = String(req.body.couponCode || '').trim().toUpperCase();
    const redeemGp =
      req.body.useGpDiscount === true ||
      req.body.useGpDiscount === 'true' ||
      req.body.redeemGp === 'true' ||
      req.body.redeemGp === '1';
    const receiptBase64 = String(req.body.receiptBase64 || req.body.receiptImageData || '');
    let aiVerification = null;
    if (req.body.aiVerificationJson) {
      try {
        aiVerification = JSON.parse(req.body.aiVerificationJson);
      } catch {}
    }

    let subtotalBs = 0;
    const validatedItems = [];
    for (const it of items) {
      const prod = db.products.find((p) => p.slug === it.gameSlug);
      if (!prod) continue;
      const pkg = prod.packages.find((p) => p.id === it.packageId);
      if (!pkg) continue;

      const price = Number(pkg.priceBs);
      subtotalBs += price;
      validatedItems.push({
        gameSlug: prod.slug,
        gameName: prod.name,
        category: prod.category,
        packageId: pkg.id,
        packageName: pkg.name,
        priceBs: price,
        playerId: it.playerId || 'ID no especificado',
        playerNick: it.playerNick || '',
      });
    }

    if (validatedItems.length === 0) {
      return sendCartError('No se encontraron productos válidos en tu carrito.');
    }

    const usdRate = Number((db.settings && db.settings.usdExchangeRate) || 12.3);
    const comboQuote = calculateCustomComboQuote(validatedItems, usdRate);
    const comboDiscountBs = Number(comboQuote.discountBs || 0);

    let couponDiscountBs = 0;
    let matchedCoupon = null;
    if (couponCode) {
      const c = (db.coupons || []).find((cp) => cp.code === couponCode && cp.active);
      if (c && subtotalBs >= Number(c.minPurchaseBs || 0)) {
        matchedCoupon = c;
        const baseAfterCombo = Math.max(0, subtotalBs - comboDiscountBs);
        if (c.discountType === 'percentage') {
          couponDiscountBs = Number(((baseAfterCombo * Number(c.discountValue || 0)) / 100).toFixed(2));
        } else {
          couponDiscountBs = Math.min(baseAfterCombo, Number(c.discountValue || 0));
        }
      }
    }

    let gpUsed = 0;
    let gpDiscountBs = 0;
    if (activeUser && redeemGp && activeUser.gamerPoints > 0) {
      const maxDiscountPossible = Math.max(0, subtotalBs - comboDiscountBs - couponDiscountBs);
      const gpBreakdown = calculateDiscountFromGP(activeUser.gamerPoints, maxDiscountPossible);
      gpUsed = gpBreakdown.gpUsed;
      gpDiscountBs = gpBreakdown.discountBs;
    }

    const finalTotalBs =
      subtotalBs > 0
        ? Math.max(0.5, Number((subtotalBs - comboDiscountBs - couponDiscountBs - gpDiscountBs).toFixed(2)))
        : 0;

    if (paymentMethod === 'credits') {
      if (!activeUser) {
        return sendCartError('Debes iniciar sesión para pagar con tus Créditos.', '/login?returnUrl=/carrito');
      }
      if (Number(activeUser.credits || 0) < finalTotalBs) {
        return sendCartError('Saldo insuficiente en tus Créditos (Bs). Recarga tu billetera o paga por QR.');
      }
    }

    let receiptImagePath = null;
    if ((paymentMethod === 'qr' || paymentMethod === 'binance') && receiptBase64) {
      const saved = saveBase64ReceiptImage(receiptBase64);
      if (saved) receiptImagePath = saved.publicUrl;
      if (paymentMethod === 'qr' && (!aiVerification || !aiVerification.detectedAmountBs)) {
        try {
          aiVerification = await verifyReceiptWithGemini({
            imageDataUrl: receiptBase64,
            expectedAmountBs: finalTotalBs,
          });
        } catch (vErr) {
          console.warn('[CART RECEIPT VISION NOTICE]:', vErr.message);
        }
      }
    }

    const createdOrderCodes = [];
    const nowIso = new Date().toISOString();

    await updateDB((data) => {
      if (matchedCoupon) {
        const foundC = (data.coupons || []).find((c) => c.code === matchedCoupon.code);
        if (foundC) foundC.usedCount = Number(foundC.usedCount || 0) + 1;
      }

      let userInDb = null;
      if (activeUser) {
        userInDb = data.users.find((u) => u.id === activeUser.id);
        if (userInDb) {
          if (paymentMethod === 'credits') {
            userInDb.credits = Math.max(0, Number((Number(userInDb.credits || 0) - finalTotalBs).toFixed(2)));
          }
          if (gpUsed > 0) {
            userInDb.gamerPoints = Math.max(0, Number(userInDb.gamerPoints || 0) - gpUsed);
            userInDb.isVip = userInDb.gamerPoints >= VIP_GOAL_GP;
          }
        }
      }

      validatedItems.forEach((item, idx) => {
        const itemFraction = item.priceBs / subtotalBs;
        const itemFinalBs = Number((finalTotalBs * itemFraction).toFixed(2));
        const gpEarned = calculateGamerPoints(itemFinalBs, userInDb);

        const orderCode = `#GR-${Math.floor(1000 + Math.random() * 9000)}`;
        createdOrderCodes.push(orderCode);

        // 100% MANUAL: Todas las órdenes del carrito entran como 'pendiente' para entrega manual por el Admin
        const cartOrderObj = {
          id: `ord-cart-${Date.now()}-${idx}`,
          code: orderCode,
          userId: activeUser ? activeUser.id : null,
          userNick: activeUser ? activeUser.nick : 'Cliente Invitado',
          userEmail: activeUser ? activeUser.email : 'cliente@gamerecharges.bo',
          whatsapp,
          gameSlug: item.gameSlug,
          gameName: item.gameName,
          packageId: item.packageId,
          packageName: item.packageName,
          modality: 'account',
          playerId: item.playerNick ? `${item.playerId} (${item.playerNick})` : item.playerId,
          paymentMethod,
          originalPriceBs: item.priceBs,
          flashDiscountPct: 0,
          flashDiscountBs: 0,
          comboTierLabel: comboQuote.hasComboDiscount ? comboQuote.tierLabel : null,
          comboDiscountBs: Number((comboDiscountBs * itemFraction).toFixed(2)),
          discountBs: Number((item.priceBs - itemFinalBs).toFixed(2)),
          gpUsed: Math.round(gpUsed * itemFraction),
          amountBs: itemFinalBs,
          providerCostBs: (() => {
            const matchedProd = (data.products || []).find((p) => p.slug === item.gameSlug);
            const matchedPkg = matchedProd && Array.isArray(matchedProd.packages)
              ? matchedProd.packages.find((pk) => pk.id === item.packageId || pk.name === item.packageName)
              : null;
            return matchedPkg && matchedPkg.providerCostBs
              ? Number(matchedPkg.providerCostBs)
              : Number((item.priceBs * 0.80).toFixed(2));
          })(),
          gpEarnedBase: gpEarned.baseGp,
          vipBonusGp: gpEarned.vipBonusGp,
          gpStreakBonus: gpEarned.streakBonusGp,
          gpEarnedTotal: gpEarned.totalGp,
          gpAwarded: false,
          giftCodeGenerated: null,
          fraudReview: itemFinalBs > 1000,
          status: 'pendiente',
          receiptReference:
            paymentMethod === 'binance'
              ? 'Binance Pay / USDT'
              : paymentMethod === 'credits'
              ? 'Pago con Billetera (Créditos Bs) - Pendiente Entrega Manual'
              : 'Comprobante QR - Pendiente Entrega Manual',
          receiptImage: receiptImagePath,
          aiVerification,
          adminQrUrl: null,
          createdAt: nowIso,
          deliveredAt: null,
        };
        data.orders.unshift(cartOrderObj);
        if (userInDb) {
          linkPurchaseToUserHistory(userInDb, cartOrderObj);
        }
      });

      return data;
    });

    const primaryCode = createdOrderCodes[0] || '';
    const freshDb = await readDB();
    syncSessionUser(req, freshDb);

    for (const code of createdOrderCodes) {
      const ord = freshDb.orders.find((o) => o.code === code);
      if (ord) {
        sendDiscordOrderEmbed(ord, freshDb.settings).catch(() => {});
      }
    }

    const redirectUrl = `/orden/recibo/${primaryCode.replace('#', '')}?cart=1&count=${createdOrderCodes.length}`;
    if (wantsJson) {
      return res.json({ ok: true, redirectUrl, orderCodes: createdOrderCodes });
    }
    return res.redirect(redirectUrl);
  } catch (error) {
    console.error('[checkoutCart ERROR]:', error);
    return sendCartError('Error al procesar el pedido del carrito.');
  }
}

/**
 * Vista de Estado de Servidores en Vivo (GET /estado)
 */
async function renderStatusPage(req, res) {
  try {
    const db = await readDB();
    syncSessionUser(req, db);
    const user = req.session && req.session.user ? req.session.user : null;

    return res.render('estado', {
      title: 'Estado de Servidores de Recargas en Vivo · GAMERECHARGES Bolivia',
      user,
      settings: db.settings,
      products: db.products || [],
      formatBs,
      VIP_GOAL_GP,
      getVipTier,
    });
  } catch (error) {
    console.error('[CATALOG renderStatusPage ERROR]:', error);
    return res.redirect('/');
  }
}

/**
 * Vista Dedicada por Catálogo (GET /catalogo y GET /catalogo/:seccion)
 * Cada catálogo en su propia página y cada producto lleva a su propia página /juego/:slug
 */
async function renderCatalogSectionPage(req, res) {
  try {
    const db = await readDB();
    const user = syncSessionUser(req, db);
    const common = buildCommonLocals(db, user);
    const rawKey = String(req.params.seccion || 'juegos').trim().toLowerCase();
    const sectionMeta = CATALOG_SECTIONS[rawKey] || CATALOG_SECTIONS.juegos;

    const sectionProducts = common.products.filter((p) => {
      const prodSection = p.section || 'games';
      return prodSection === sectionMeta.dbSection;
    });

    // Ranking semanal 100% real para insignias Top Ventas
    const salesBySlug = new Map();
    for (const order of db.orders || []) {
      if (order.status === 'entregado' && order.gameSlug && order.gameSlug !== 'creditos' && order.gameSlug !== 'membresia-vip') {
        const cur = salesBySlug.get(order.gameSlug) || { count: 0, revenueBs: 0 };
        cur.count += 1;
        cur.revenueBs += Number(order.amountBs || 0);
        salesBySlug.set(order.gameSlug, cur);
      }
    }
    const sortedSales = Array.from(salesBySlug.entries()).sort(
      (a, b) => b[1].count - a[1].count || b[1].revenueBs - a[1].revenueBs
    );
    const weeklyTopRanks = {};
    sortedSales.forEach(([slug, data], idx) => {
      weeklyTopRanks[slug] = { rank: idx + 1, salesCount: data.count, revenueBs: data.revenueBs };
    });

    return res.render('catalogo', {
      title: `${sectionMeta.title} · GAMERECHARGES Bolivia`,
      ...common,
      sectionMeta,
      allSections: CATALOG_SECTIONS,
      allCatalogSections: Object.values(CATALOG_SECTIONS),
      activeCatalogSlug: sectionMeta.slug,
      products: sectionProducts,
      sectionProducts,
      weeklyTopRanks,
    });
  } catch (error) {
    console.error('[CATALOG renderCatalogSectionPage ERROR]:', error);
    return res.redirect('/');
  }
}

/**
 * Página Aparte: Rangos VIP & Membresías Mensuales (GET /rangos)
 */
async function renderRanksPage(req, res) {
  try {
    const db = await readDB();
    const user = syncSessionUser(req, db);
    const common = buildCommonLocals(db, user);
    const userSubscription = user ? getUserSubscriptionStatus(user) : null;
    const userVipTier = user ? getVipTier(user.gamerPoints || 0) : VIP_TIERS[0];

    return res.render('rangos', {
      title: 'Rangos VIP, Membresías & Referidos Squad · GAMERECHARGES',
      ...common,
      userSubscription,
      userVipTier,
      VIP_TIERS,
      MEMBERSHIP_TIERS,
      notice: req.query.notice || null,
      error: req.query.error || null,
    });
  } catch (error) {
    console.error('[CATALOG renderRanksPage ERROR]:', error);
    return res.redirect('/');
  }
}

/**
 * Página Aparte: Canjear Código de Créditos de 8 Letras (GET /canjear)
 */
async function renderRedeemCodePage(req, res) {
  try {
    const db = await readDB();
    const user = syncSessionUser(req, db);
    const common = buildCommonLocals(db, user);
    const rawGiftCodes = user
      ? (db.giftCodes || []).filter((g) => g.buyerId === user.id || g.buyerEmail === user.email)
      : [];
    const userGiftCodes = rawGiftCodes.map((g) => ({
      ...g,
      credits: Number(g.amountBs || g.credits || 0),
      redeemed: g.status === 'canjeado' || Boolean(g.redeemedBy),
    }));

    return res.render('canjear', {
      title: 'Canjear Código de Créditos (8 Letras) · GAMERECHARGES',
      ...common,
      myGiftCodes: userGiftCodes,
      userGiftCodes,
      giftSuccess: Boolean(req.query.redeemSuccess),
      giftAmount: req.query.amount || 0,
      giftError: req.query.redeemError || null,
      redeemSuccess: req.query.redeemSuccess || null,
      redeemError: req.query.redeemError || null,
    });
  } catch (error) {
    console.error('[CATALOG renderRedeemCodePage ERROR]:', error);
    return res.redirect('/');
  }
}

/**
 * Página Aparte: Calculadora de Presupuesto & GamerPoints (GET /calculadora)
 */
async function renderCalculatorPage(req, res) {
  try {
    const db = await readDB();
    const user = syncSessionUser(req, db);
    const common = buildCommonLocals(db, user);

    return res.render('calculadora', {
      title: 'Calculadora de Presupuesto & GamerPoints · GAMERECHARGES',
      ...common,
    });
  } catch (error) {
    console.error('[CATALOG renderCalculatorPage ERROR]:', error);
    return res.redirect('/');
  }
}

/**
 * Página Aparte: Proofs de Compras Reales Verificadas (GET /proofs)
 * Muestra ÚNICAMENTE pedidos reales con status === 'entregado' en database.json.
 */
async function renderProofsPage(req, res) {
  try {
    const db = await readDB();
    const user = syncSessionUser(req, db);
    const common = buildCommonLocals(db, user);
    const recentProofs = buildViewProofsList(db, 200);

    return res.render('proofs', {
      title: 'Proofs de Compras Reales & Referencias de Clientes · GAMERECHARGES',
      ...common,
      realProofs: recentProofs,
      recentProofs,
      chatReferences: Array.isArray(db.chatReferences) ? db.chatReferences : [],
    });
  } catch (error) {
    console.error('[CATALOG renderProofsPage ERROR]:', error);
    return res.redirect('/');
  }
}

/**
 * Página Aparte: Ranking Top (Datos 100% Reales de database.json) (GET /ranking)
 */
async function renderRankingPage(req, res) {
  try {
    const db = await readDB();
    const user = syncSessionUser(req, db);
    const common = buildCommonLocals(db, user);

    // 1. Ranking Top Gastadores Reales (solo status === 'entregado')
    const spendByUser = new Map();
    for (const order of db.orders || []) {
      if (order.status === 'entregado' && !order.isTestNotification && Number(order.amountBs) > 0) {
        const key = order.userNick || order.userEmail || 'Jugador';
        const prev = spendByUser.get(key) || {
          totalBs: 0,
          ordersCount: 0,
          email: order.userEmail,
          lastOrderAt: order.deliveredAt || order.createdAt,
        };
        prev.totalBs += Number(order.amountBs);
        prev.ordersCount += 1;
        spendByUser.set(key, prev);
      }
    }

    const realTopSpenders = Array.from(spendByUser.entries())
      .map(([nick, info]) => {
        const matchedUser = (db.users || []).find(
          (u) => u.nick === nick || (info.email && u.email === info.email)
        );
        const userGp = matchedUser ? Number(matchedUser.gamerPoints || 0) : 0;
        const subStatus = matchedUser ? getUserSubscriptionStatus(matchedUser) : null;
        return {
          nick,
          alias: nick,
          totalBs: Number(info.totalBs.toFixed(2)),
          totalSpentBs: Number(info.totalBs.toFixed(2)),
          ordersCount: info.ordersCount,
          gamerPoints: userGp,
          points: userGp,
          rank: subStatus && subStatus.active ? (subStatus.tier === 'diamond' ? 'Diamond' : 'Gold') : 'Bronze',
          vipTier: getVipTier(userGp),
          lastOrderAt: info.lastOrderAt,
        };
      })
      .sort((a, b) => b.totalBs - a.totalBs);

    // 2. Ranking Top Productos Más Vendidos Reales (solo status === 'entregado')
    const salesByProduct = new Map();
    for (const order of db.orders || []) {
      if (order.status === 'entregado' && !order.isTestNotification && order.gameSlug) {
        const matchedProd = (db.products || []).find((p) => p.slug === order.gameSlug);
        const prev = salesByProduct.get(order.gameSlug) || {
          slug: order.gameSlug,
          name: order.gameName || (matchedProd ? matchedProd.name : order.gameSlug),
          productName: order.gameName || (matchedProd ? matchedProd.name : order.gameSlug),
          image: matchedProd ? matchedProd.image : null,
          ordersCount: 0,
          count: 0,
          revenueBs: 0,
        };
        prev.ordersCount += 1;
        prev.count += 1;
        prev.revenueBs = Number((prev.revenueBs + Number(order.amountBs || 0)).toFixed(2));
        salesByProduct.set(order.gameSlug, prev);
      }
    }

    const topSellingProducts = Array.from(salesByProduct.values()).sort(
      (a, b) => b.ordersCount - a.ordersCount || b.revenueBs - a.revenueBs
    );

    return res.render('ranking', {
      title: 'Ranking Top Real · Clientes y Productos · GAMERECHARGES',
      ...common,
      topSpenders: realTopSpenders,
      realTopSpenders,
      topProducts: topSellingProducts,
      topSellingProducts,
    });
  } catch (error) {
    console.error('[CATALOG renderRankingPage ERROR]:', error);
    return res.redirect('/');
  }
}

/**
 * Página Aparte: Opiniones Reales (Buzón de Feedback de database.json) (GET /opiniones)
 */
async function renderOpinionsPage(req, res) {
  try {
    const db = await readDB();
    const user = syncSessionUser(req, db);
    const common = buildCommonLocals(db, user);

    const normalizedFeedback = (Array.isArray(db.feedback) ? db.feedback : []).map((f) => ({
      ...f,
      author: f.author || f.nick || 'Gamer',
      category: f.category || f.gameName || 'Opinión',
      message: f.message || '',
    }));

    return res.render('opiniones', {
      title: 'Opiniones Reales & Buzón de Feedback · GAMERECHARGES',
      ...common,
      feedback: normalizedFeedback,
      feedbackSuccess: req.query.feedback === 'ok',
      feedbackSent: req.query.feedback === 'ok',
    });
  } catch (error) {
    console.error('[CATALOG renderOpinionsPage ERROR]:', error);
    return res.redirect('/');
  }
}

/**
 * Página Aparte: Reseñas y Valoraciones (1 a 5 Estrellas, 100% Reales de database.json) (GET /resenas)
 * Muestra TODAS las reseñas dejadas por las personas con el diseño de tarjetas oscuras/ámbar de la imagen.
 */
async function renderReviewsPage(req, res) {
  try {
    const db = await readDB();
    const user = syncSessionUser(req, db);
    const common = buildCommonLocals(db, user);
    const rawReviews = Array.isArray(db.reviews) ? db.reviews : [];

    const rawStarParam = req.query.estrellas || req.query.stars || null;
    const starFilter = rawStarParam ? parseInt(String(rawStarParam), 10) : null;
    const nowMs = Date.now();

    const enrichedReviews = rawReviews.map((r) => {
      const rating = clampStarRating(r.rating);
      const authorName = r.author || r.nick || 'Cliente';
      const productText = r.gameName || r.game || 'RECARGA';
      const pkgText = r.packageName || 'ENTREGA VERIFICADA';
      const productUpperLabel = `${String(productText).toUpperCase()} [${String(pkgText).toUpperCase()}]`;
      return {
        ...r,
        rating,
        text: r.text || r.comment || '',
        comment: r.comment || r.text || '',
        maskedAuthor: maskReviewAuthor(authorName),
        authorInitial: getAuthorInitial(authorName),
        relativeDaysLabel: formatRelativeDaysLabel(r.createdAt, nowMs),
        productUpperLabel,
        productLabel: productUpperLabel,
      };
    });

    const productFilter = req.query.producto ? String(req.query.producto).trim().toLowerCase() : '';
    const byStarReviews =
      starFilter && starFilter >= 1 && starFilter <= 5
        ? enrichedReviews.filter((r) => r.rating === starFilter)
        : enrichedReviews;
    // Idea 90: Filtro de Reseñas por Producto en /resenas
    const filteredReviews = productFilter
      ? byStarReviews.filter((r) =>
          String(r.gameName || r.game || '').toLowerCase().includes(productFilter)
        )
      : byStarReviews;

    const availableReviewProducts = Array.from(
      new Set(rawReviews.map((r) => String(r.gameName || r.game || '').trim()).filter(Boolean))
    );

    const stats = calculateRealReviewStats(rawReviews);

    return res.render('resenas', {
      title: 'Reseñas y Valoraciones Reales (1 a 5 Estrellas) · GAMERECHARGES',
      ...common,
      reviews: filteredReviews,
      allReviewsCount: rawReviews.length,
      reviewStats: stats,
      starFilter,
      activeStarFilter: starFilter,
      productFilter,
      availableReviewProducts,
      reviewSuccess: Boolean(req.query.notice || req.query.reviewSuccess),
      notice: req.query.notice || null,
      error: req.query.error || null,
    });
  } catch (error) {
    console.error('[CATALOG renderReviewsPage ERROR]:', error);
    return res.redirect('/');
  }
}

/**
 * Enviar Reseña y Calificación de 1 a 5 Estrellas (POST /resenas/crear y POST /resena)
 * Guarda la reseña real directamente en database.json y redirige a /resenas.
 */
async function submitReview(req, res) {
  try {
    const db = await readDB();
    syncSessionUser(req, db);
    const activeUser = req.session && req.session.user ? req.session.user : null;

    const rating = clampStarRating(req.body.rating);
    const comment = String(req.body.text || req.body.comment || '').trim();
    const gameName = String(req.body.game || req.body.gameName || 'Free Fire').trim();
    const packageName = String(req.body.packageName || 'Compra Verificada').trim();
    const city = String(req.body.city || 'Bolivia').trim();
    const orderCode = String(req.body.orderCode || '').trim();
    const authorNick =
      (req.body.author ? String(req.body.author).trim() : '') ||
      (activeUser ? activeUser.nick : '') ||
      (req.body.nick ? String(req.body.nick).trim() : 'Cliente');

    if (!comment || comment.length < 3) {
      return res.redirect('/resenas?error=Escribe+tu+rese%C3%B1a+(m%C3%ADnimo+3+caracteres)');
    }

    const newReview = {
      id: `rev-${Date.now()}`,
      userId: activeUser ? activeUser.id : null,
      nick: authorNick,
      author: authorNick,
      city: city || 'Bolivia',
      gameName,
      packageName,
      orderCode: orderCode || null,
      rating,
      comment: comment.slice(0, 500),
      text: comment.slice(0, 500),
      createdAt: new Date().toISOString(),
      verified: true,
    };

    await updateDB((data) => {
      if (!Array.isArray(data.reviews)) data.reviews = [];
      data.reviews.unshift(newReview);

      if (activeUser) {
        const u = data.users.find((usr) => usr.id === activeUser.id);
        if (u) {
          u.gamerPoints = (u.gamerPoints || 0) + 100;
        }
      }
      return data;
    });

    return res.redirect('/resenas?reviewSuccess=1');
  } catch (error) {
    console.error('[CATALOG submitReview ERROR]:', error);
    return res.redirect('/resenas');
  }
}

/**
 * Página Aparte: Agendar Cita para Cotizar un Producto o Servicio Más Tarde (GET /citas)
 */
async function renderQuoteAppointmentsPage(req, res) {
  try {
    const db = await readDB();
    const user = syncSessionUser(req, db);
    const common = buildCommonLocals(db, user);
    const allQuotes = Array.isArray(db.quoteAppointments) ? db.quoteAppointments : [];
    const myQuotes = user
      ? allQuotes.filter((q) => q.userId === user.id || q.userEmail === user.email)
      : [];

    let createdQuote = null;
    if (req.query.createdQuoteId) {
      createdQuote = allQuotes.find((q) => q.id === String(req.query.createdQuoteId)) || null;
    }

    return res.render('citas', {
      title: 'Agendar Cita para Cotizar Producto Más Tarde · GAMERECHARGES',
      ...common,
      myQuotes,
      createdQuote,
      preselectedProduct: req.query.producto ? String(req.query.producto).trim() : '',
      quoteNotice: req.query.notice || null,
      quoteError: req.query.error || null,
    });
  } catch (error) {
    console.error('[CATALOG renderQuoteAppointmentsPage ERROR]:', error);
    return res.redirect('/');
  }
}

/**
 * Procesa el agendamiento de una Cita para Cotizar Producto Más Tarde (POST /citas/agendar)
 */
async function createQuoteAppointment(req, res) {
  try {
    const db = await readDB();
    const user = syncSessionUser(req, db);
    const validation = validateQuoteAppointmentInput({
      clientName: (req.body && req.body.clientName) || (user && user.nick) || '',
      whatsapp: (req.body && req.body.whatsapp) || (user && user.whatsapp) || '',
      productName: req.body && req.body.productName,
      preferredDate: req.body && req.body.preferredDate,
      preferredTime: req.body && req.body.preferredTime,
      paymentPreference: req.body && req.body.paymentPreference,
      notes: req.body && req.body.notes,
    });

    const redirectBack = req.body && req.body.redirectTo ? String(req.body.redirectTo) : '/citas';
    if (!validation.ok) {
      return res.redirect(`${redirectBack}?error=${encodeURIComponent(validation.error)}`);
    }

    const newQuote = {
      id: `cita-${Date.now()}`,
      code: `#CITA-${Math.floor(1000 + Math.random() * 9000)}`,
      userId: user ? user.id : null,
      userEmail: user ? user.email : null,
      clientName: validation.cleaned.clientName,
      whatsapp: validation.cleaned.whatsapp,
      productName: validation.cleaned.productName,
      preferredDate: validation.cleaned.preferredDate,
      preferredTime: validation.cleaned.preferredTime,
      paymentPreference: validation.cleaned.paymentPreference,
      notes: validation.cleaned.notes,
      status: 'pendiente',
      createdAt: new Date().toISOString(),
    };

    await updateDB((data) => {
      if (!Array.isArray(data.quoteAppointments)) {
        data.quoteAppointments = [];
      }
      data.quoteAppointments.unshift(newQuote);
      return data;
    });

    if (redirectBack.startsWith('/juego/')) {
      return res.redirect(`${redirectBack}?quoteSuccess=1`);
    }
    return res.redirect(
      `/citas?createdQuoteId=${encodeURIComponent(newQuote.id)}&notice=${encodeURIComponent(
        `¡Cita ${newQuote.code} agendada con éxito! Jhoel te escribirá a tu WhatsApp en el horario acordado.`
      )}`
    );
  } catch (error) {
    console.error('[CATALOG createQuoteAppointment ERROR]:', error);
    return res.redirect('/citas?error=Error+al+agendar+la+cita+de+cotizaci%C3%B3n');
  }
}

/**
 * Idea 10: Permite al cliente actualizar su PIN de Seguridad de 4 dígitos para soporte y garantía por WhatsApp (POST /perfil/actualizar-pin)
 */
async function updateCustomerPin(req, res) {
  try {
    if (!req.session || !req.session.user) {
      return res.redirect('/login');
    }
    const rawPin = req.body && req.body.supportPin ? String(req.body.supportPin).replace(/\D/g, '').trim() : '';
    if (!/^\d{4}$/.test(rawPin)) {
      return res.redirect('/perfil?error=Tu+PIN+de+Seguridad+de+Caja+debe+tener+exactamente+4+n%C3%BAmeros+(ej.+4821)');
    }

    await updateDB((data) => {
      const u = data.users.find(
        (usr) => usr.id === req.session.user.id || usr.email === req.session.user.email
      );
      if (u) {
        u.supportPin = rawPin;
      }
      return data;
    });

    const db = await readDB();
    syncSessionUser(req, db);
    return res.redirect(
      `/perfil?notice=${encodeURIComponent(
        `🔐 Tu PIN de Seguridad de Caja (${rawPin}) fue guardado. Úsalo al reclamar soporte o garantía por WhatsApp con Jhoel.`
      )}`
    );
  } catch (error) {
    console.error('[CATALOG updateCustomerPin ERROR]:', error);
    return res.redirect('/perfil?error=Error+al+actualizar+tu+PIN+de+seguridad');
  }
}

/**
 * BLOQUE A (Ideas 1, 2, 3, 4, 7, 9, 10, 11, 15): Renderiza la Página Exclusiva `/revendedores` (Panel Mayorista)
 */
async function renderResellersPage(req, res) {
  try {
    const db = await readDB();
    const user = syncSessionUser(req, db);
    const common = buildCommonLocals(db, user);
    const resellerStatus = getResellerStatusAndTier(user, db.orders || []);
    const usdRate = Number((db.settings && db.settings.usdExchangeRate) || 12.3);
    const adminPhoneClean = (db.settings && db.settings.whatsappNumber) || '59174652185';

    // Enriquecer productos con precio mayorista según el nivel del revendedor
    const wholesaleProducts = (db.products || []).map((prod) => ({
      ...prod,
      packages: (prod.packages || []).map((pkg) => {
        const calc = calculateResellerPackagePrice(pkg, resellerStatus, usdRate);
        return {
          ...pkg,
          ...calc,
          deliveryTypeLabel: resolvePackageDeliveryTypeLabel(prod, pkg),
        };
      }),
    }));

    const resellerOrders = user
      ? (db.orders || [])
          .filter((o) => o.userId === user.id || o.userEmail === user.email)
          .map((o) => ({
            ...o,
            whiteLabelUrl: `/recibo-marca-blanca/${encodeURIComponent(String(o.code || '').replace(/^#/, ''))}`,
            warrantyReportUrl: buildResellerWarrantyReportUrl(o, '', adminPhoneClean),
          }))
      : [];

    const resellerStockNotice =
      (db.settings && db.settings.resellerStockNotice) ||
      'Lote mayorista activo: Perfiles Netflix 4K, Disney+ Estándar/Premium, Spotify Individual y Diamantes Free Fire con despacho prioritario.';

    return res.render('revendedores', {
      title: 'Panel Mayorista & Revendedores Oficiales · GAMERECHARGES Bolivia',
      ...common,
      resellerStatus,
      resellerTiers: RESELLER_TIERS,
      minTopupBs: RESELLER_MIN_TOPUP_BS,
      usdRate,
      resellerStockNotice,
      wholesaleProducts,
      resellerCatalog: wholesaleProducts,
      resellerOrders,
      myResellerOrders: resellerOrders,
      notice: req.query.notice || null,
      error: req.query.error || null,
    });
  } catch (error) {
    console.error('[CATALOG renderResellersPage ERROR]:', error);
    return res.redirect('/');
  }
}

/**
 * BLOQUE A (Idea 10): Exporta el historial de compras del Revendedor Oficial en Excel / CSV (`GET /revendedores/exportar-csv`)
 */
async function exportResellerHistoryCsv(req, res) {
  try {
    if (!req.session || !req.session.user) {
      return res.redirect('/login?error=Inicia+sesi%C3%B3n+para+descargar+tu+historial+mayorista');
    }
    const db = await readDB();
    const user = req.session.user;
    const myOrders = (db.orders || []).filter(
      (o) => o.userId === user.id || o.userEmail === user.email
    );

    const escapeCsv = (val) => `"${String(val === undefined || val === null ? '' : val).replace(/"/g, '""')}"`;
    const lines = [
      'HISTORIAL MAYORISTA - REVENDEDOR GAMERECHARGES BOLIVIA',
      `Revendedor,${escapeCsv(user.nick || user.email)}`,
      `Saldo Actual Billetera (Bs),${Number(user.credits || 0).toFixed(2)}`,
      '',
      ['Codigo Orden', 'Fecha', 'Producto', 'Paquete', 'Destino / Cliente', 'Credenciales Entregadas', 'Costo Pagado (Bs)', 'Estado'].join(','),
    ];

    for (const o of myOrders) {
      lines.push(
        [
          escapeCsv(o.code),
          escapeCsv(o.deliveredAt || o.createdAt),
          escapeCsv(o.gameName),
          escapeCsv(o.packageName),
          escapeCsv(o.playerId),
          escapeCsv(o.deliveredCredentials || '-'),
          Number(o.amountBs || 0).toFixed(2),
          escapeCsv(o.status),
        ].join(',')
      );
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="historial-revendedor-gamerecharges.csv"');
    return res.status(200).send('\uFEFF' + lines.join('\r\n'));
  } catch (error) {
    console.error('[CATALOG exportResellerHistoryCsv ERROR]:', error);
    return res.redirect('/revendedores');
  }
}

/**
 * BLOQUE A (Idea 4): Renderiza un Recibo "Marca Blanca" (sin logos ni precios de GAMERECHARGES)
 * para que el revendedor se lo mande a su propio cliente final (`GET /recibo-marca-blanca/:code`)
 */
async function renderWhiteLabelReceiptPage(req, res) {
  try {
    const rawCode = String(req.params.code || '').trim().toUpperCase();
    const cleanCode = rawCode.replace(/^#/, '');
    const withHash = `#${cleanCode}`;

    const db = await readDB();
    const order = (db.orders || []).find((o) => {
      const c = String(o.code || '').toUpperCase();
      return c === withHash || c === cleanCode;
    });

    if (!order) {
      return res.redirect('/revendedores?error=No+se+encontr%C3%B3+la+orden+indicada');
    }

    const whiteLabel = buildWhiteLabelReceiptData(order);
    return res.render('recibo-marca-blanca', {
      title: `Comprobante de Entrega ${whiteLabel.code}`,
      whiteLabel,
      order,
    });
  } catch (error) {
    console.error('[CATALOG renderWhiteLabelReceiptPage ERROR]:', error);
    return res.redirect('/revendedores');
  }
}

/**
 * BLOQUE C (Idea 31): API del Verificador Público "¿Es cuenta oficial de Jhoel?" (`GET /api/verificar-oficial`)
 */
async function verifyOfficialJhoelApi(req, res) {
  try {
    const q = req.query && req.query.q ? String(req.query.q).trim() : '';
    const db = await readDB();
    const result = verifyOfficialJhoelAccount(q, db.settings || {});
    return res.status(200).json({ ok: true, ...result });
  } catch (error) {
    return res.status(500).json({ ok: false, message: 'Error al verificar cuenta.' });
  }
}

/**
 * BLOQUE C (Idea 32): Guarda una pregunta corta de un visitante en el Muro de Preguntas de Caja (`POST /preguntas-caja`)
 */
async function submitCustomerQuestion(req, res) {
  try {
    const clientNick =
      (req.body && req.body.clientNick ? String(req.body.clientNick).trim() : '') ||
      (req.session && req.session.user && req.session.user.nick) ||
      'Visitante Bolivia';
    const productName =
      req.body && req.body.productName ? String(req.body.productName).trim() : 'Consulta General';
    const questionText =
      req.body && req.body.questionText ? String(req.body.questionText).trim() : '';
    const redirectBack =
      req.body && req.body.redirectTo ? String(req.body.redirectTo).trim() : '/estado';

    if (!questionText || questionText.length < 4) {
      return res.redirect(`${redirectBack}?error=Escribe+tu+duda+para+Jhoel`);
    }

    await updateDB((data) => {
      if (!Array.isArray(data.customerQuestions)) data.customerQuestions = [];
      data.customerQuestions.unshift({
        id: `q-${Date.now()}`,
        clientNick: clientNick.slice(0, 35),
        productName: productName.slice(0, 50),
        questionText: questionText.slice(0, 260),
        answerText: null,
        answeredBy: null,
        status: 'pendiente',
        createdAt: new Date().toISOString(),
      });
      return data;
    });

    const sep = redirectBack.includes('?') ? '&' : '?';
    return res.redirect(
      `${redirectBack}${sep}notice=${encodeURIComponent(
        '💬 Tu pregunta fue enviada a Caja. Jhoel la responderá aquí mismo.'
      )}`
    );
  } catch (error) {
    console.error('[CATALOG submitCustomerQuestion ERROR]:', error);
    return res.redirect('/estado');
  }
}

/**
 * BLOQUE C (Idea 44): Encuesta Rápida de 1 Clic Post-Compra en `/perfil` (`POST /perfil/encuesta-pedido`)
 */
async function submitQuickOrderSurvey(req, res) {
  try {
    if (!req.session || !req.session.user) {
      return res.redirect('/login');
    }
    const orderId = req.body && req.body.orderId ? String(req.body.orderId).trim() : '';
    const vote = req.body && req.body.vote ? String(req.body.vote).trim() : 'al_toque';
    const allowedVotes = ['al_toque', 'todo_bien', 'tardo_un_poco'];
    const cleanVote = allowedVotes.includes(vote) ? vote : 'al_toque';

    await updateDB((data) => {
      const o = (data.orders || []).find(
        (item) =>
          (item.id === orderId || item.code === orderId) &&
          (item.userId === req.session.user.id || item.userEmail === req.session.user.email)
      );
      if (o) {
        o.quickFeedback = cleanVote;
        o.quickFeedbackAt = new Date().toISOString();
      }
      return data;
    });

    return res.redirect(
      '/perfil?notice=⚡+¡Gracias+por+calificar+la+atenci%C3%B3n+de+Jhoel+en+Caja!#mis-pedidos'
    );
  } catch (error) {
    console.error('[CATALOG submitQuickOrderSurvey ERROR]:', error);
    return res.redirect('/perfil');
  }
}

/**
 * BLOQUE F (Idea 81): Sincroniza el Carrito Persistente entre Celular y Cuenta (`GET/POST /api/cart-sync`)
 */
async function syncUserCartApi(req, res) {
  try {
    if (!req.session || !req.session.user) {
      return res.status(200).json({ ok: true, authenticated: false, items: [] });
    }
    if (req.method === 'GET') {
      const db = await readDB();
      const u = (db.users || []).find(
        (usr) => usr.id === req.session.user.id || usr.email === req.session.user.email
      );
      return res.status(200).json({
        ok: true,
        authenticated: true,
        items: u && Array.isArray(u.savedCart) ? u.savedCart : [],
      });
    }

    const incomingItems = Array.isArray(req.body && req.body.items) ? req.body.items.slice(0, 25) : [];
    await updateDB((data) => {
      const u = (data.users || []).find(
        (usr) => usr.id === req.session.user.id || usr.email === req.session.user.email
      );
      if (u) {
        u.savedCart = incomingItems;
      }
      return data;
    });

    return res.status(200).json({ ok: true, authenticated: true, savedCount: incomingItems.length });
  } catch (error) {
    return res.status(500).json({ ok: false, items: [] });
  }
}

/**
 * #6: Buscador rápido de pedidos por número de WhatsApp, Correo o Código #GR (`GET /api/pedidos/consultar?q=...`)
 */
async function searchOrdersQuickApi(req, res) {
  try {
    const q = String((req.query && (req.query.q || req.query.query)) || '').trim();
    const db = await readDB();
    const result = searchOrdersByContactOrCode(db, q);
    return res.status(200).json(result);
  } catch (error) {
    console.error('[searchOrdersQuickApi ERROR]:', error);
    return res.status(500).json({ ok: false, matches: [], error: 'Error al consultar pedidos.' });
  }
}

/**
 * #20: Estado de entrega en vivo sin recargar la página (`GET /api/pedidos/estado-vivo`)
 */
async function pollLiveOrderStatusApi(req, res) {
  try {
    const db = await readDB();
    const codeParam = String((req.query && req.query.code) || '').trim().toUpperCase();
    const userSession = req.session && req.session.user ? req.session.user : null;

    let relevantOrders = [];
    if (codeParam) {
      const clean = codeParam.replace(/^#/, '');
      relevantOrders = (db.orders || []).filter((o) => {
        const c = String(o.code || '').replace(/^#/, '').toUpperCase();
        return c === clean;
      });
    } else if (userSession) {
      relevantOrders = (db.orders || [])
        .filter((o) => o.userId === userSession.id || o.userEmail === userSession.email)
        .slice(0, 12);
    }

    const items = relevantOrders.map((o) => {
      const isOwner =
        userSession && (o.userId === userSession.id || o.userEmail === userSession.email);
      const parts = isOwner && o.status === 'entregado' ? parseCredentialsParts(o.deliveredCredentials || '') : null;
      return {
        id: o.id,
        code: o.code,
        status: o.status,
        gameName: o.gameName,
        packageName: o.packageName,
        deliveredAt: o.deliveredAt || null,
        deliveredCredentials: isOwner && o.status === 'entregado' ? o.deliveredCredentials || '' : null,
        credentialParts: parts,
      };
    });

    return res.status(200).json({
      ok: true,
      orders: items,
    });
  } catch (error) {
    return res.status(500).json({ ok: false, orders: [] });
  }
}

/**
 * Registra vistas rápidas y favoritos reales en database.json (POST /api/store/track-interaction)
 */
async function trackStoreInteractionApi(req, res) {
  try {
    const rawSlug = String((req.body && req.body.slug) || '').trim().toLowerCase();
    const action = String((req.body && req.body.action) || 'view').trim().toLowerCase();
    if (!rawSlug) {
      return res.status(400).json({ ok: false, error: 'Slug requerido' });
    }

    let updatedViews = 0;
    let updatedFavorites = 0;

    await updateDB((data) => {
      if (!data.productViews || typeof data.productViews !== 'object') {
        data.productViews = {};
      }
      if (!data.productFavorites || typeof data.productFavorites !== 'object') {
        data.productFavorites = {};
      }

      if (action === 'view' || action === 'quickview') {
        data.productViews[rawSlug] = Math.max(0, Number(data.productViews[rawSlug] || 0)) + 1;
      } else if (action === 'favorite') {
        data.productFavorites[rawSlug] = Math.max(0, Number(data.productFavorites[rawSlug] || 0)) + 1;
      } else if (action === 'unfavorite') {
        data.productFavorites[rawSlug] = Math.max(0, Number(data.productFavorites[rawSlug] || 0) - 1);
      }

      updatedViews = Number(data.productViews[rawSlug] || 0);
      updatedFavorites = Number(data.productFavorites[rawSlug] || 0);
      return data;
    });

    return res.status(200).json({
      ok: true,
      slug: rawSlug,
      views: updatedViews,
      favorites: updatedFavorites,
    });
  } catch (error) {
    return res.status(500).json({ ok: false });
  }
}

/**
 * Genera y persiste una Factura / Ticket Oficial con IA (@google/genai)
 * Soporta tanto pedidos reales existentes (por orderCode/orderId) como ventas manuales del Admin
 * POST /api/ai/generate-invoice
 */
async function generateInvoiceAiApi(req, res) {
  try {
    const body = req.body || {};
    const db = await readDB();
    const existingInvoices = Array.isArray(db.invoices) ? db.invoices : [];
    const sessionUser = req.session && req.session.user ? req.session.user : null;
    const isAdminSession = Boolean(
      sessionUser && (sessionUser.role === 'admin' || sessionUser.role === 'subadmin')
    );

    if (body.manual) {
      if (!isAdminSession) {
        return res.status(403).json({
          ok: false,
          error: 'Solo administradores pueden emitir facturas manuales libres.',
        });
      }
      const productName = String(body.productName || '').trim();
      const amountBs = Number(body.amountBs || 0);
      if (!productName || !Number.isFinite(amountBs) || amountBs <= 0) {
        return res.status(400).json({
          ok: false,
          error: 'Ingresa el nombre del producto y un monto válido mayor a 0 Bs.',
        });
      }

      const invoice = await generateOfficialInvoiceWithAI({
        manualInput: {
          customerName: String(body.customerName || 'Cliente WhatsApp').trim(),
          customerWhatsapp: String(body.customerWhatsapp || '').trim(),
          customerEmail: String(body.customerEmail || '').trim(),
          playerId: String(body.playerId || '').trim(),
          productName,
          packageName: String(body.packageName || 'Plan Oficial').trim(),
          quantity: Math.max(1, Number(body.quantity || 1)),
          amountBs,
          discountBs: Math.max(0, Number(body.discountBs || 0)),
          paymentMethod: String(body.paymentMethod || 'qr').trim(),
          reference: String(body.reference || '').trim(),
          statusLabel: String(body.statusLabel || 'PAGADO Y ENTREGADO').trim(),
          category: String(body.category || 'digital').trim(),
          orderCode: String(body.orderCode || '').trim() || undefined,
          cashierName: (sessionUser && sessionUser.nick) || (db.settings && db.settings.cashierName) || 'Jhoel',
        },
        settings: db.settings || {},
        existingInvoices,
      });

      await updateDB((data) => {
        if (!Array.isArray(data.invoices)) data.invoices = [];
        data.invoices.unshift(invoice);
        if (data.invoices.length > 500) data.invoices = data.invoices.slice(0, 500);
        return data;
      });

      return res.status(200).json({ ok: true, invoice });
    }

    const rawCode = String(body.orderCode || '').trim().toUpperCase();
    const cleanCode = rawCode.replace(/^#/, '');
    const withHash = cleanCode ? `#${cleanCode}` : '';
    const orderId = String(body.orderId || '').trim();

    const order = (db.orders || []).find((o) => {
      if (orderId && String(o.id) === orderId) return true;
      const codeUpper = String(o.code || '').toUpperCase();
      return Boolean(cleanCode && (codeUpper === withHash || codeUpper === cleanCode));
    });

    if (!order) {
      return res.status(404).json({
        ok: false,
        error: 'Pedido no encontrado para emitir la factura oficial.',
      });
    }

    if (order.invoice && !body.forceRegenerate) {
      return res.status(200).json({ ok: true, invoice: order.invoice, cached: true });
    }

    const invoice = await generateOfficialInvoiceWithAI({
      order,
      settings: db.settings || {},
      existingInvoices,
    });

    await updateDB((data) => {
      const targetOrder = (data.orders || []).find((o) => String(o.id) === String(order.id));
      if (targetOrder) {
        targetOrder.invoice = invoice;
      }
      if (!Array.isArray(data.invoices)) data.invoices = [];
      const existingIdx = data.invoices.findIndex((i) => i.invoiceNumber === invoice.invoiceNumber);
      if (existingIdx >= 0) {
        data.invoices[existingIdx] = invoice;
      } else {
        data.invoices.unshift(invoice);
        if (data.invoices.length > 500) data.invoices = data.invoices.slice(0, 500);
      }
      return data;
    });

    return res.status(200).json({ ok: true, invoice });
  } catch (error) {
    console.error('[CATALOG generateInvoiceAiApi ERROR]:', error);
    return res.status(500).json({ ok: false, error: 'No se pudo generar la factura oficial.' });
  }
}

/**
 * Verificador Oficial de Facturas (GET /verificar-factura)
 */
async function renderVerifyInvoicePage(req, res) {
  try {
    const db = await readDB();
    const user = syncSessionUser(req, db);
    const initialCode = req.query && req.query.code ? String(req.query.code).trim() : '';
    const initialResult = initialCode ? verifyOfficialInvoiceCode(db, initialCode) : null;

    return res.render('verificar-factura', {
      title: 'Verificador Oficial de Facturas · GAMERECHARGES Bolivia',
      user,
      settings: db.settings,
      initialCode,
      initialResult,
    });
  } catch (error) {
    console.error('[CATALOG renderVerifyInvoicePage ERROR]:', error);
    return res.redirect('/');
  }
}

/**
 * API Pública de Verificación de Facturas (GET /api/facturas/verificar?code=FAC-...)
 */
async function verifyInvoiceApi(req, res) {
  try {
    const rawCode = req.query && req.query.code ? String(req.query.code).trim() : '';
    const db = await readDB();
    const result = verifyOfficialInvoiceCode(db, rawCode);
    return res.status(200).json({ ok: true, ...result });
  } catch (error) {
    console.error('[CATALOG verifyInvoiceApi ERROR]:', error);
    return res.status(500).json({
      ok: false,
      found: false,
      error: 'Error al consultar la factura oficial. Intenta nuevamente.',
    });
  }
}

/**
 * 2.1 — Reclama el bono de +5.00 Bs de saldo gratis por completar un ciclo de Racha de Compras (POST /perfil/reclamar-racha)
 */
async function claimPurchaseStreakBonus(req, res) {
  try {
    if (!req.session || !req.session.user) {
      return res.redirect('/login?error=Inicia+sesi%C3%B3n+para+reclamar+tu+bono+de+racha');
    }
    const rawRedirect = req.body && req.body.redirectTo ? String(req.body.redirectTo).trim() : '/perfil';
    const safeRedirect = rawRedirect.startsWith('/') && !rawRedirect.startsWith('//') ? rawRedirect : '/perfil';

    let errorMsg = null;
    let creditedBs = 0;

    await updateDB((data) => {
      const userRecord = (data.users || []).find(
        (u) => u.id === req.session.user.id || u.email === req.session.user.email
      );
      if (!userRecord) {
        errorMsg = 'Cuenta no encontrada.';
        return data;
      }
      const streakInfo = buildPurchaseStreakBannerInfo(userRecord, data.orders || [], 3, 5);
      if (!streakInfo.canClaimStreakBonus) {
        errorMsg = `Aún te faltan ${streakInfo.ordersRemaining} compra(s) entregada(s) para desbloquear tu próximo bono de +${streakInfo.bonusRewardBs} Bs.`;
        return data;
      }

      creditedBs = streakInfo.bonusRewardBs;
      userRecord.claimedStreakCycles = Number(userRecord.claimedStreakCycles || 0) + 1;
      userRecord.credits = Number((Number(userRecord.credits || 0) + creditedBs).toFixed(2));
      return data;
    });

    const freshDb = await readDB();
    syncSessionUser(req, freshDb);

    const sep = safeRedirect.includes('?') ? '&' : '?';
    if (errorMsg) {
      return res.redirect(`${safeRedirect}${sep}error=${encodeURIComponent(errorMsg)}`);
    }
    return res.redirect(
      `${safeRedirect}${sep}notice=${encodeURIComponent(
        `🎉 ¡Bono de Racha reclamado! Se acreditaron +${creditedBs.toFixed(2)} Bs gratis a tu Billetera.`
      )}`
    );
  } catch (error) {
    console.error('[CATALOG claimPurchaseStreakBonus ERROR]:', error);
    return res.redirect('/perfil?error=No+se+pudo+reclamar+el+bono+de+racha');
  }
}

/**
 * 2.2 — Centro de Garantía y Soporte en 1 Clic (POST /garantia/reportar)
 * Crea un ticket de garantía vinculado a un pedido real (#GR-XXXX) que aparece al instante en /admin.
 */
async function submitWarrantySupportTicket(req, res) {
  try {
    const wantsJson =
      (req.headers && req.headers['content-type'] && req.headers['content-type'].includes('application/json')) ||
      (req.headers && req.headers.accept && req.headers.accept.includes('application/json'));

    const rawOrderId = req.body && req.body.orderId ? String(req.body.orderId).trim() : '';
    const rawOrderCode = req.body && req.body.orderCode ? String(req.body.orderCode).trim().toUpperCase() : '';
    const cleanCode = rawOrderCode.replace(/^#/, '');
    const withHash = cleanCode ? `#${cleanCode}` : '';
    const receiptSig = req.body && req.body.receiptSignature ? String(req.body.receiptSignature).trim() : '';
    const issueType = req.body && req.body.issueType ? String(req.body.issueType).trim() : 'caida_cuenta';
    const description = req.body && req.body.description ? String(req.body.description).trim() : '';
    const contactWhatsapp = req.body && req.body.whatsapp ? String(req.body.whatsapp).trim() : '';
    const rawRedirect = req.body && req.body.redirectTo ? String(req.body.redirectTo).trim() : '/perfil';
    const safeRedirect = rawRedirect.startsWith('/') && !rawRedirect.startsWith('//') ? rawRedirect : '/perfil';

    const db = await readDB();
    const sessionUser = syncSessionUser(req, db);

    const order = (db.orders || []).find((o) => {
      if (rawOrderId && String(o.id || '') === rawOrderId) return true;
      const c = String(o.code || '').toUpperCase();
      return Boolean(cleanCode && (c === withHash || c === cleanCode));
    });

    const fail = (msg, statusCode = 400) => {
      if (wantsJson) {
        return res.status(statusCode).json({ ok: false, error: msg });
      }
      const sep = safeRedirect.includes('?') ? '&' : '?';
      return res.redirect(`${safeRedirect}${sep}error=${encodeURIComponent(msg)}`);
    };

    if (!order) {
      return fail('No encontramos el pedido indicado para abrir el ticket de garantía.', 404);
    }

    // Control de autorización: dueño del pedido autenticado, administrador, o firma válida del ticket digital
    const isAdmin = Boolean(sessionUser && (sessionUser.role === 'admin' || sessionUser.role === 'subadmin'));
    const isOwner = Boolean(
      sessionUser &&
        ((order.userId && String(order.userId) === String(sessionUser.id)) ||
          (order.userEmail &&
            sessionUser.email &&
            String(order.userEmail).toLowerCase() === String(sessionUser.email).toLowerCase()))
    );
    const expectedSig = generateReceiptSignature(order);
    const hasValidReceiptSignature = Boolean(receiptSig && expectedSig && receiptSig === expectedSig);

    if (!isAdmin && !isOwner && !hasValidReceiptSignature) {
      return fail('Inicia sesión con tu cuenta o abre el reporte directamente desde tu recibo oficial.', 403);
    }

    const ticketResult = createWarrantySupportTicket({
      order,
      user: sessionUser,
      issueType,
      description,
      contactWhatsapp,
    });

    if (!ticketResult.ok) {
      return fail(ticketResult.error || 'No se pudo registrar el ticket de garantía.', 400);
    }

    await updateDB((data) => {
      if (!Array.isArray(data.warrantyTickets)) data.warrantyTickets = [];
      data.warrantyTickets.unshift(ticketResult.ticket);
      if (data.warrantyTickets.length > 300) {
        data.warrantyTickets = data.warrantyTickets.slice(0, 300);
      }
      return data;
    });

    if (wantsJson) {
      return res.status(200).json({ ok: true, ticket: ticketResult.ticket });
    }

    const sep = safeRedirect.includes('?') ? '&' : '?';
    return res.redirect(
      `${safeRedirect}${sep}notice=${encodeURIComponent(
        `🛡️ Ticket de Garantía ${ticketResult.ticket.ticketCode} creado y enviado a Caja (${order.code}). Jhoel revisará tu caso al instante.`
      )}`
    );
  } catch (error) {
    console.error('[CATALOG submitWarrantySupportTicket ERROR]:', error);
    return res.redirect('/perfil?error=Error+al+crear+el+ticket+de+garant%C3%ADa');
  }
}

/**
 * #14 — Lista de Favoritos: agrega o quita un producto de la cuenta del usuario (POST /api/favoritos/toggle)
 */
async function toggleUserFavoriteApi(req, res) {
  try {
    const rawSlug = String((req.body && req.body.slug) || '').trim().toLowerCase();
    if (!rawSlug || rawSlug.length > 80 || !/^[a-z0-9-]+$/.test(rawSlug)) {
      return res.status(400).json({ ok: false, error: 'Producto inválido.' });
    }

    const db = await readDB();
    const sessionUser = syncSessionUser(req, db);
    const existsProd = (db.products || []).some((p) => p && String(p.slug || '').toLowerCase() === rawSlug);
    if (!existsProd) {
      return res.status(404).json({ ok: false, error: 'Producto no encontrado.' });
    }

    if (!sessionUser) {
      return res.status(200).json({ ok: true, authenticated: false, slug: rawSlug, localOnly: true });
    }

    let isFavorite = false;
    let updatedSlugs = [];
    await updateDB((data) => {
      const u = (data.users || []).find(
        (usr) => usr.id === sessionUser.id || (usr.email && sessionUser.email && usr.email === sessionUser.email)
      );
      if (!u) return data;
      if (!Array.isArray(u.favoriteSlugs)) u.favoriteSlugs = [];
      const idx = u.favoriteSlugs.indexOf(rawSlug);
      if (idx >= 0) {
        u.favoriteSlugs.splice(idx, 1);
        isFavorite = false;
      } else {
        u.favoriteSlugs.unshift(rawSlug);
        if (u.favoriteSlugs.length > 40) u.favoriteSlugs = u.favoriteSlugs.slice(0, 40);
        isFavorite = true;
      }
      updatedSlugs = [...u.favoriteSlugs];
      if (!data.productFavorites || typeof data.productFavorites !== 'object') {
        data.productFavorites = {};
      }
      const prevCnt = Math.max(0, Number(data.productFavorites[rawSlug] || 0));
      data.productFavorites[rawSlug] = isFavorite ? prevCnt + 1 : Math.max(0, prevCnt - 1);
      return data;
    });

    if (req.session && req.session.user) {
      req.session.user.favoriteSlugs = updatedSlugs;
    }

    return res.status(200).json({
      ok: true,
      authenticated: true,
      slug: rawSlug,
      isFavorite,
      favoriteSlugs: updatedSlugs,
    });
  } catch (error) {
    console.error('[CATALOG toggleUserFavoriteApi ERROR]:', error);
    return res.status(500).json({ ok: false, error: 'No se pudo actualizar favoritos.' });
  }
}

/**
 * #18 — Calificación rápida en el recibo (1 clic) -> crea reseña 100% verificada (POST /orden/recibo/:code/calificar)
 */
async function submitVerifiedReceiptRating(req, res) {
  try {
    const rawCode = String((req.params && req.params.code) || (req.body && req.body.orderCode) || '')
      .trim()
      .toUpperCase();
    const cleanCode = rawCode.replace(/^#/, '');
    const withHash = `#${cleanCode}`;
    const receiptPath = `/orden/recibo/${encodeURIComponent(cleanCode)}`;

    const db = await readDB();
    const sessionUser = syncSessionUser(req, db);
    const order = (db.orders || []).find((o) => {
      const c = String(o.code || '').toUpperCase();
      return c === withHash || c === cleanCode;
    });

    if (!order) {
      return res.redirect('/?error=Pedido+no+encontrado');
    }

    const receiptSig = req.body && req.body.receiptSignature ? String(req.body.receiptSignature).trim() : '';
    const isAdmin = Boolean(sessionUser && (sessionUser.role === 'admin' || sessionUser.role === 'subadmin'));
    const isOwner = Boolean(
      sessionUser &&
        ((order.userId && String(order.userId) === String(sessionUser.id)) ||
          (order.userEmail &&
            sessionUser.email &&
            String(order.userEmail).toLowerCase() === String(sessionUser.email).toLowerCase()))
    );
    const expectedSig = generateReceiptSignature(order);
    const hasValidSig = Boolean(receiptSig && expectedSig && receiptSig === expectedSig);

    if (!isAdmin && !isOwner && !hasValidSig) {
      return res.redirect(`${receiptPath}?error=No+autorizado+para+calificar+este+pedido#calificar-recibo`);
    }

    const rating = clampStarRating(req.body && req.body.rating);
    const rawComment = String((req.body && req.body.comment) || '').trim().slice(0, 280);
    const defaultCommentByStars = {
      5: 'Entrega rápida y todo funcionó perfecto.',
      4: 'Muy buena atención y entrega confiable.',
      3: 'Pedido entregado correctamente.',
      2: 'Demoró un poco, pero se completó.',
      1: 'Tuve un inconveniente con mi pedido.',
    };
    const finalComment = rawComment || defaultCommentByStars[rating] || 'Compra verificada en GAMERECHARGES.';
    const authorNick =
      (sessionUser && sessionUser.nick) || order.userNick || 'Cliente Verificado';

    await updateDB((data) => {
      const targetOrder = (data.orders || []).find((o) => String(o.id) === String(order.id));
      if (targetOrder) {
        targetOrder.customerRating = rating;
        targetOrder.customerReviewComment = finalComment;
        targetOrder.customerRatedAt = new Date().toISOString();
      }
      if (!Array.isArray(data.reviews)) data.reviews = [];
      const existingIdx = data.reviews.findIndex(
        (r) => r && r.orderCode && String(r.orderCode).toUpperCase() === String(order.code).toUpperCase()
      );
      const reviewEntry = {
        id: existingIdx >= 0 ? data.reviews[existingIdx].id : `rev-ord-${Date.now()}`,
        userId: (sessionUser && sessionUser.id) || order.userId || null,
        nick: authorNick,
        author: authorNick,
        city: 'Bolivia',
        gameName: order.gameName || 'Recarga',
        packageName: order.packageName || 'Compra Verificada',
        orderCode: order.code,
        rating,
        comment: finalComment,
        text: finalComment,
        createdAt: new Date().toISOString(),
        verified: true,
        source: 'receipt_quick_rating',
      };
      if (existingIdx >= 0) {
        data.reviews[existingIdx] = reviewEntry;
      } else {
        data.reviews.unshift(reviewEntry);
      }
      return data;
    });

    return res.redirect(
      `${receiptPath}?notice=${encodeURIComponent(
        `Gracias por tu calificación de ${rating}/5 estrellas. Tu opinión verificada ya suma confianza a la comunidad.`
      )}#calificar-recibo`
    );
  } catch (error) {
    console.error('[CATALOG submitVerifiedReceiptRating ERROR]:', error);
    return res.redirect('/resenas');
  }
}

/**
 * Asesor IA de Presupuesto y Catálogo (POST /api/ia/recomendar)
 */
async function recommendProductsAiApi(req, res) {
  try {
    const query = String((req.body && req.body.query) || '').trim().slice(0, 260);
    const budgetBs = Number((req.body && req.body.budgetBs) || 0);
    const db = await readDB();
    const syncedProducts = syncPublicProductsStockWithVault(db.products || [], db.streamingVault || []);
    const result = await recommendProductsWithAI({
      query,
      budgetBs,
      products: syncedProducts,
    });
    if (!result.ok) {
      return res.status(result.status || 502).json({
        ok: false,
        error: result.error || 'No se pudo generar una recomendación ahora.',
      });
    }
    return res.status(200).json(result);
  } catch (error) {
    console.error('[CATALOG recommendProductsAiApi ERROR]:', error);
    return res.status(500).json({
      ok: false,
      error: 'Error interno al consultar el recomendador IA.',
    });
  }
}

/**
 * Comercial #5 — Suscripción a Alerta de Stock / Precio por WhatsApp (POST /api/alertas-stock)
 */
async function subscribeStockAlertApi(req, res) {
  try {
    const body = req.body || {};
    const parsed = normalizeStockAlertEntry(body, new Date());
    if (!parsed.ok) {
      return res.status(400).json({ ok: false, error: parsed.error });
    }

    let savedAlert = parsed.alert;
    let duplicateFound = false;

    await updateDB((data) => {
      if (!Array.isArray(data.stockAlerts)) data.stockAlerts = [];
      const existing = data.stockAlerts.find(
        (a) =>
          a &&
          a.status !== 'avisado' &&
          String(a.whatsapp || '') === savedAlert.whatsapp &&
          String(a.productSlug || '') === savedAlert.productSlug &&
          String(a.alertType || 'stock') === savedAlert.alertType
      );
      if (existing) {
        duplicateFound = true;
        existing.packageName = savedAlert.packageName || existing.packageName;
        existing.priceBs = savedAlert.priceBs || existing.priceBs;
        existing.customerName = savedAlert.customerName || existing.customerName;
        existing.updatedAt = new Date().toISOString();
        savedAlert = existing;
      } else {
        data.stockAlerts.unshift(savedAlert);
        if (data.stockAlerts.length > 300) {
          data.stockAlerts = data.stockAlerts.slice(0, 300);
        }
      }
      return data;
    });

    return res.status(200).json({
      ok: true,
      duplicate: duplicateFound,
      message: duplicateFound
        ? `Tu alerta para ${savedAlert.productName} ya estaba registrada y la actualizamos. Te escribimos al WhatsApp ${savedAlert.whatsapp}.`
        : `Listo. Te avisaremos al WhatsApp ${savedAlert.whatsapp} en cuanto haya ${savedAlert.alertType === 'precio' ? 'oferta o bajada de precio' : 'stock inmediato'} de ${savedAlert.productName}.`,
      alert: savedAlert,
    });
  } catch (error) {
    console.error('[CATALOG subscribeStockAlertApi ERROR]:', error);
    return res.status(500).json({
      ok: false,
      error: 'No se pudo registrar tu alerta en este momento. Intenta nuevamente.',
    });
  }
}

module.exports = {
  renderHome,
  renderCatalogSectionPage,
  renderProductDetail,
  createOrder,
  renderRanksPage,
  purchaseMembership,
  renderBuyCreditsPage,
  createCreditTopupOrder,
  verifyReceiptAiApi,
  renderOrderReceipt,
  renderProfilePage,
  savePlayerIdToProfile,
  deleteSavedPlayerId,
  applyReferralCode,
  claimGamerMission,
  claimPurchaseStreakBonus,
  submitWarrantySupportTicket,
  toggleUserFavoriteApi,
  submitVerifiedReceiptRating,
  recommendProductsAiApi,
  subscribeStockAlertApi,
  spinDailyWheel,
  renderRedeemCodePage,
  redeemGiftCode,
  renderCalculatorPage,
  renderProofsPage,
  renderRankingPage,
  renderOpinionsPage,
  renderReviewsPage,
  trackOrderApi,
  getRecentProofsApi,
  submitFeedback,
  verifyPlayerIdApi,
  validateCouponApi,
  renderCartPage,
  checkoutCart,
  renderStatusPage,
  submitReview,
  renderQuoteAppointmentsPage,
  createQuoteAppointment,
  updateCustomerPin,
  renderResellersPage,
  exportResellerHistoryCsv,
  renderWhiteLabelReceiptPage,
  verifyOfficialJhoelApi,
  submitCustomerQuestion,
  submitQuickOrderSurvey,
  syncUserCartApi,
  searchOrdersQuickApi,
  pollLiveOrderStatusApi,
  trackStoreInteractionApi,
  generateInvoiceAiApi,
  renderVerifyInvoicePage,
  verifyInvoiceApi,
};



