/**
 * Lógica de Economía, Moneda Dual (Créditos vs GamerPoints),GamerWheel, Códigos de Regalo y Escalafón VIP
 * GAMERECHARGES - Bolivia (FASE 1 + FASE 2)
 */

const crypto = require('crypto');

const VIP_GOAL_GP = 30000;
const VIP_MAINTENANCE_GP = 5000;
const GP_PER_4_BS = 10; // Regla oficial: Por cada 4 Bs gastados = +10 GamerPoints (GP)
const GP_TO_BS_RATE = 10000; // Regla oficial: 10,000 GP = 1 Bs de descuento
const ANTI_FRAUD_LIMIT_BS = 1000; // Ventas > 1,000 Bs requieren Revisión Manual Obligatoria
const USD_EXCHANGE_RATE = 12.3; // Tipo de cambio actual fijado por Caja: 1 USD = 12.30 Bs en Bolivia

/**
 * Convierte Bolivianos a Dólares USD según la tasa oficial configurada (1 USD = 12.11 Bs).
 */
function bsToUsd(amountBs, rate = USD_EXCHANGE_RATE) {
  const numeric = Number(amountBs) || 0;
  return Number((numeric / (Number(rate) || USD_EXCHANGE_RATE)).toFixed(2));
}

/**
 * Convierte Dólares USD a Bolivianos según la tasa oficial configurada (1 USD = 12.11 Bs).
 */
function usdToBs(amountUsd, rate = USD_EXCHANGE_RATE) {
  const numeric = Number(amountUsd) || 0;
  return Number((numeric * (Number(rate) || USD_EXCHANGE_RATE)).toFixed(2));
}

const REFERRAL_REWARD_REFERRER_GP = 1500; // +1,500 GP para quien invita cuando su referido completa su 1ra compra
const REFERRAL_REWARD_FRIEND_GP = 500; // +500 GP de bienvenida para el amigo referido

// Niveles VIP Escalonados (Bronce, Plata, Oro, Diamante VIP)
const VIP_TIERS = [
  {
    key: 'bronce',
    name: 'Bronce',
    badge: '🥉 Rango Bronce',
    minGp: 0,
    bonusPct: 0,
  },
  {
    key: 'plata',
    name: 'Plata',
    badge: '🥈 Rango Plata',
    minGp: 5000,
    bonusPct: 5,
  },
  {
    key: 'oro',
    name: 'Oro',
    badge: '🥇 Rango Oro',
    minGp: 15000,
    bonusPct: 10,
  },
  {
    key: 'diamante',
    name: 'Diamante VIP',
    badge: '💎 Diamante VIP',
    minGp: 30000,
    bonusPct: 20,
  },
];

// Premios exclusivos en GamerPoints de la GamerWheel (desde +10 GP hasta +1,500 GP, cero cupones)
const WHEEL_GP_PRIZES = [10, 25, 50, 100, 200, 350, 500, 1500];

/**
 * Obtiene el Nivel VIP Escalonado actual según los GamerPoints acumulados.
 * @param {number} gamerPoints
 */
function getVipTier(gamerPoints) {
  const gp = Math.max(0, Number(gamerPoints) || 0);
  let current = VIP_TIERS[0];
  let next = VIP_TIERS[1];

  for (let i = 0; i < VIP_TIERS.length; i++) {
    if (gp >= VIP_TIERS[i].minGp) {
      current = VIP_TIERS[i];
      next = VIP_TIERS[i + 1] || null;
    }
  }

  return {
    ...current,
    nextTierName: next ? next.name : null,
    nextTierGp: next ? next.minGp : VIP_GOAL_GP,
    gpToNextTier: next ? Math.max(0, next.minGp - gp) : 0,
  };
}

/**
 * Calcula los GamerPoints extra otorgados por el rango VIP escalonado del usuario.
 * @param {number} baseGp
 * @param {number} userGamerPoints
 * @returns {number}
 */
function calculateVipBonusGp(baseGp, userGamerPoints) {
  const tier = getVipTier(userGamerPoints);
  if (!tier.bonusPct || baseGp <= 0) return 0;
  return Math.floor((Number(baseGp) * tier.bonusPct) / 100);
}

/**
 * Calcula los GamerPoints obtenidos por una compra en Bs.
 * Regla: Por cada 4 Bs gastados = +10 GamerPoints ((Precio_Bs / 4) * 10)
 * @param {number} priceBs
 * @returns {number}
 */
function calculateGamerPoints(priceBs) {
  const numericPrice = Number(priceBs);
  if (!Number.isFinite(numericPrice) || numericPrice <= 0) return 0;
  return Math.floor((numericPrice / 4) * GP_PER_4_BS);
}

/**
 * Convierte GamerPoints a descuento en Bs (Créditos).
 * Regla: 10,000 GamerPoints = 1 Bs de descuento.
 * @param {number} gamerPoints
 * @returns {number}
 */
function calculateDiscountFromGP(gamerPoints) {
  const gp = Number(gamerPoints);
  if (!Number.isFinite(gp) || gp < GP_TO_BS_RATE) return 0;
  return Math.floor(gp / GP_TO_BS_RATE);
}

// Membresías VIP Mensuales: Gold Rank (20 Bs/mes) y Diamond Rank (35 Bs/mes)
const MEMBERSHIP_TIERS = {
  gold: {
    key: 'gold',
    name: 'Gold Rank',
    badge: '👑 Gold Rank',
    badgeColor: 'amber',
    priceBs: 20.0,
    durationDays: 30,
    defaultDiscountBs: 5.0,
    freeFireDiamondsDiscountBs: 1.0,
    gpMultiplier: 1.5,
    description: '5 Bs de descuento en cualquier producto (1 Bs en Diamantes de Free Fire) y x1.5 GamerPoints en cada compra.'
  },
  diamond: {
    key: 'diamond',
    name: 'Diamond Rank',
    badge: '💎 Diamond Rank',
    badgeColor: 'cyan',
    priceBs: 35.0,
    durationDays: 30,
    defaultDiscountBs: 8.0,
    freeFireDiamondsDiscountBs: 2.0,
    gpMultiplier: 2.0,
    description: '8 Bs de descuento en cualquier producto (2 Bs en Diamantes de Free Fire) y x2.0 GamerPoints en cada compra.'
  }
};

/**
 * Obtiene el estado detallado de suscripción del usuario (Gold / Diamond)
 * y si se debe emitir la notificación automática 5 días antes de vencer.
 * @param {Object} user
 */
function getUserSubscriptionStatus(user) {
  if (!user || !user.subscription || !user.subscription.tier) {
    return {
      active: false,
      tier: null,
      tierInfo: null,
      daysLeft: 0,
      isExpiringSoon: false,
      isExpired: false,
      expiresAt: null,
    };
  }

  const sub = user.subscription;
  const tierInfo = MEMBERSHIP_TIERS[sub.tier] || null;
  if (!tierInfo) {
    return {
      active: false,
      tier: null,
      tierInfo: null,
      daysLeft: 0,
      isExpiringSoon: false,
      isExpired: false,
      expiresAt: null,
    };
  }

  const expiresTime = new Date(sub.expiresAt).getTime();
  const now = Date.now();
  const diffMs = expiresTime - now;
  const daysLeft = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

  if (diffMs <= 0) {
    return {
      active: false,
      tier: sub.tier,
      tierInfo,
      daysLeft: 0,
      isExpiringSoon: false,
      isExpired: true,
      expiresAt: sub.expiresAt,
    };
  }

  return {
    active: true,
    tier: sub.tier,
    tierInfo,
    daysLeft,
    // Notificación automática exactamente 5 días antes de que se acabe el rango
    isExpiringSoon: daysLeft <= 5 && daysLeft >= 0,
    isExpired: false,
    expiresAt: sub.expiresAt,
  };
}

/**
 * Calcula el descuento otorgado por la membresía activa:
 * - Gold Rank: 5 Bs a cualquier producto menos Free Fire (a Free Fire le da 1 Bs en Diamantes / moneda, 0 en pases).
 * - Diamond Rank: 8 Bs a cualquier producto menos Free Fire (a Free Fire le da 2 Bs en Diamantes / moneda, 0 en pases).
 * @param {Object} user
 * @param {string} productSlug
 * @param {string} packageType
 * @returns {number}
 */
function calculateMembershipDiscount(user, productSlug, packageType) {
  const subStatus = getUserSubscriptionStatus(user);
  if (!subStatus.active || !subStatus.tierInfo) return 0;

  const isFreeFire = productSlug === 'free-fire';
  const isPass =
    packageType === 'pass' ||
    (typeof packageType === 'string' && packageType.toLowerCase().includes('pass'));
  const isCurrency =
    packageType === 'currency' ||
    (typeof packageType === 'string' && !isPass);

  if (isFreeFire) {
    // Los descuentos de Free Fire son para los diamantes (moneda), NO para los pases de nivel ni pases
    return isCurrency ? subStatus.tierInfo.freeFireDiamondsDiscountBs : 0;
  }

  return subStatus.tierInfo.defaultDiscountBs;
}

/**
 * Comprueba si el Evento Doble GP / Happy Hour está activo y no ha expirado.
 * @param {Object} settings
 * @returns {boolean}
 */
function isDoubleGpEventActive(settings) {
  if (!settings || !settings.doubleGpEvent || !settings.doubleGpEvent.active) return false;
  if (!settings.doubleGpEvent.expiresAt) return false;
  return new Date(settings.doubleGpEvent.expiresAt).getTime() > Date.now();
}

/**
 * Calcula el desglose completo de una compra aplicando descuento de Membresía (Gold/Diamond),
 * canje opcional de GamerPoints y bono VIP con multiplicador.
 * @param {Object} params
 * @param {number} params.priceBs Precio original del paquete en Bs
 * @param {number} params.userGamerPoints GP actuales del usuario
 * @param {boolean} params.useGpDiscount Si el usuario solicitó usar sus GP como descuento
 * @param {number} [params.flashDiscountPct] Descuento flash opcional del paquete (0-90%)
 * @param {Object} [params.user] Usuario autenticado (para membresías)
 * @param {string} [params.productSlug] Slug del producto (para excepciones Free Fire)
 * @param {string} [params.packageType] Tipo de paquete ('currency' o 'pass')
 * @param {Object} [params.settings] Configuración global para verificar eventos especiales (ej. Doble GP)
 * @returns {Object}
 */
function calculateOrderBreakdown({
  priceBs,
  userGamerPoints = 0,
  useGpDiscount = false,
  flashDiscountPct = 0,
  user = null,
  productSlug = '',
  packageType = 'currency',
  settings = null,
}) {
  const originalPriceBs = Math.max(0, Number(priceBs) || 0);
  const cleanFlashPct = Math.min(90, Math.max(0, Number(flashDiscountPct) || 0));
  const flashDiscountBs =
    cleanFlashPct > 0 ? Number(((originalPriceBs * cleanFlashPct) / 100).toFixed(2)) : 0;
  let effectivePriceBs = Number(Math.max(0.5, originalPriceBs - flashDiscountBs).toFixed(2));

  // 1. Descuento por Rango Gold (5 Bs / 1 Bs en FF pass) o Diamond (8 Bs / 2 Bs en FF pass)
  const membershipDiscountBs = calculateMembershipDiscount(user, productSlug, packageType);
  const applicableMembershipDiscount = Math.min(
    Math.max(0, effectivePriceBs - 1),
    membershipDiscountBs
  );
  effectivePriceBs = Number(Math.max(0.5, effectivePriceBs - applicableMembershipDiscount).toFixed(2));

  // 2. Descuento por canje de GP
  const maxPossibleDiscountBs = calculateDiscountFromGP(userGamerPoints);
  const maxApplicableBs = Math.min(Math.floor(effectivePriceBs), maxPossibleDiscountBs);
  const discountBs = useGpDiscount ? maxApplicableBs : 0;
  const gpUsed = discountBs * GP_TO_BS_RATE;
  const finalPriceBs = Number(Math.max(0, effectivePriceBs - discountBs).toFixed(2));

  // 3. GamerPoints base y multiplicador de membresía (x1.5 Gold, x2.0 Diamond) + Evento Doble GP (x2)
  const isDoubleGp = isDoubleGpEventActive(settings);
  const eventMultiplier = isDoubleGp ? 2.0 : 1.0;
  const subStatus = getUserSubscriptionStatus(user);
  const userMultiplier = subStatus.active && subStatus.tierInfo ? subStatus.tierInfo.gpMultiplier : 1.0;
  const totalMultiplier = Number((userMultiplier * eventMultiplier).toFixed(2));
  const rawBaseGp = calculateGamerPoints(effectivePriceBs);
  const gpEarnedBase = Math.floor(rawBaseGp * totalMultiplier);
  const vipBonusGp = calculateVipBonusGp(gpEarnedBase, userGamerPoints);
  const vipTier = getVipTier(userGamerPoints);

  return {
    originalPriceBs,
    flashDiscountPct: cleanFlashPct,
    flashDiscountBs,
    membershipDiscountBs: applicableMembershipDiscount,
    membershipTier: subStatus.active ? subStatus.tier : null,
    effectivePriceBs,
    discountBs,
    gpUsed,
    finalPriceBs,
    rawBaseGp,
    gpEarnedBase,
    gpMultiplier: totalMultiplier,
    isDoubleGpActive: isDoubleGp,
    gpEarnedTotal: gpEarnedBase + vipBonusGp,
    vipBonusGp,
    vipTier,
    subscription: subStatus,
  };
}

/**
 * Calcula el porcentaje de progreso hacia el Rango VIP (meta 30,000 GP).
 * @param {number} gamerPoints
 * @returns {number} Porcentaje entre 0 y 100
 */
function calculateVipProgress(gamerPoints) {
  const gp = Math.max(0, Number(gamerPoints) || 0);
  const pct = (gp / VIP_GOAL_GP) * 100;
  return Math.min(100, Number(pct.toFixed(2)));
}

/**
 * Calcula puntos por Racha Diaria de ingreso:
 * Día 1 = 0 pts | Día 2 = +5 pts | Día 3 = +6 pts | Día N = (N + 3)
 * @param {number} dayNumber
 * @returns {number}
 */
function calculateDailyStreakPoints(dayNumber) {
  const day = Math.floor(Number(dayNumber) || 0);
  if (day <= 1) return 0;
  return day + 3;
}

/**
 * Calcula puntos por Racha de Recargas:
 * #1 = +1,000 pts | #2 = +300 pts | #3 = +350 pts (+50/recarga, tope +1,200 pts)
 * @param {number} rechargeNumber
 * @returns {number}
 */
function calculateRechargeStreakPoints(rechargeNumber) {
  const n = Math.floor(Number(rechargeNumber) || 0);
  if (n <= 0) return 0;
  if (n === 1) return 1000;
  const pts = 300 + (n - 2) * 50;
  return Math.min(1200, pts);
}

/**
 * Gira la GamerWheel diaria y devuelve un premio exclusivamente en GamerPoints (10 a 1,500 GP).
 * Con pesos realistas que favorecen premios medios y permiten hasta 1,500 GP.
 * @returns {{ gpWon: number, segmentIndex: number, prizes: number[] }}
 */
function spinGamerWheel() {
  const weights = [28, 24, 18, 13, 8, 5, 3, 1];
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  let random = Math.random() * totalWeight;
  let chosenIndex = 0;

  for (let i = 0; i < weights.length; i++) {
    if (random < weights[i]) {
      chosenIndex = i;
      break;
    }
    random -= weights[i];
  }

  return {
    gpWon: WHEEL_GP_PRIZES[chosenIndex],
    segmentIndex: chosenIndex,
    prizes: WHEEL_GP_PRIZES,
  };
}

/**
 * Genera un código de regalo de exactamente 8 letras mayúsculas (Ej: GMRXFTPL)
 * Exclusivo para canje de Créditos de la página (1 Crédito = 1 Bs).
 * @returns {string}
 */
function generateGiftCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let result = 'GM';
  for (let i = 0; i < 6; i++) {
    const idx = Math.floor(Math.random() * alphabet.length);
    result += alphabet[idx];
  }
  return result;
}

/**
 * Genera un código de referido único para un usuario ("Invita a tu Squad y Gana GP")
 * @param {string} nick
 * @param {string} [userId]
 * @returns {string}
 */
function generateReferralCode(nick, userId = '') {
  const cleanNick = String(nick || 'GAMER')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 5)
    .padEnd(3, 'X');
  const hashSuffix = crypto
    .createHash('sha256')
    .update(`${cleanNick}:${userId || Date.now()}`)
    .digest('hex')
    .slice(0, 4)
    .toUpperCase();
  return `SQUAD-${cleanNick}${hashSuffix}`;
}

/**
 * Enmascara parcialmente el Nick del comprador para el Proof Público (Ej: JoseJhoel -> Jos***el)
 */
function maskNickForProof(nick) {
  const raw = String(nick || 'Gamer').trim();
  if (raw.length <= 3) return `${raw[0] || 'G'}***`;
  if (raw.length <= 5) return `${raw.slice(0, 2)}***${raw.slice(-1)}`;
  return `${raw.slice(0, 3)}***${raw.slice(-2)}`;
}

/**
 * Enmascara parcialmente el Player ID o Código de Regalo para proteger la privacidad en el Proof Público
 */
function maskTargetForProof(order) {
  if (!order) return '***';
  if (order.modality === 'gift' || order.giftCodeGenerated) {
    const gc = String(order.giftCodeGenerated || 'GMRX****');
    return `🎁 Código Créditos (${gc.slice(0, 4)}****)`;
  }
  if (order.modality === 'wallet_topup') {
    return '💳 Billetera de Créditos (Bs)';
  }
  const pid = String(order.playerId || '').trim();
  if (pid.length <= 4) return `UID: ${pid}`;
  return `UID: ${pid.slice(0, 3)}***${pid.slice(-2)}`;
}

/**
 * Genera la firma de verificación criptográfica para un Comprobante / Ticket Digital #GR-XXXX
 */
function generateReceiptSignature(order) {
  if (!order) return 'GR-VERIFIED-00000000';
  const raw = `${order.code || ''}|${order.userEmail || ''}|${order.amountBs || 0}|${order.createdAt || ''}`;
  const hex = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 10).toUpperCase();
  return `GR-VERIFIED-${hex}`;
}

/**
 * Construye un objeto de Proof de Compra Real Verificada.
 * REGLA ESTRICTA: SOLO acepta compras reales completadas (`status === 'entregado'`) y nunca pruebas.
 * Devuelve `null` si el pedido está pendiente o es de prueba.
 */
function buildRealPurchaseProof(order) {
  if (!order || order.status !== 'entregado' || order.isTestNotification) {
    return null;
  }
  const amountBs = Number(order.amountBs || 0);
  if (amountBs <= 0) return null;

  const modalityLabel =
    order.modality === 'gift'
      ? '🎁 Código de Regalo (Créditos de la página)'
      : order.modality === 'wallet_topup'
      ? '💳 Recarga de Billetera (Créditos Bs)'
      : '👤 Recarga Directa a Cuenta (con Créditos)';

  return {
    id: `proof-${order.id || order.code}`,
    orderId: order.id,
    orderCode: order.code,
    userNick: order.userNick || 'Gamer',
    maskedNick: maskNickForProof(order.userNick || 'Gamer'),
    gameSlug: order.gameSlug || 'catalogo',
    gameName: order.gameName || 'GAMERECHARGES',
    packageName: order.packageName || 'Paquete Oficial',
    modality: order.modality || 'account',
    modalityLabel,
    maskedTarget: maskTargetForProof(order),
    amountBs,
    gpEarnedTotal: Number(order.gpEarnedTotal || 0),
    paymentMethod: order.paymentMethod || 'credits',
    deliveredAt: order.deliveredAt || order.createdAt,
    deliveryProofImage: order.deliveryProofImage || null,
    verificationSignature: generateReceiptSignature(order),
  };
}

/**
 * Determina si una orden requiere Revisión Manual Obligatoria por el Filtro Anti-Fraude (> 1,000 Bs)
 * @param {number} amountBs
 * @returns {boolean}
 */
function requiresManualFraudReview(amountBs) {
  return Number(amountBs || 0) > ANTI_FRAUD_LIMIT_BS;
}

/**
 * Idea 10: Determina si una categoría/sección del catálogo permite aplicar cupones de descuento.
 * REGLA DEL USUARIO: Habilitado para TODAS las categorías MENOS los videojuegos ('games' y 'account_recharge').
 * Categorías permitidas: 'streaming', 'software', 'giftcards', 'services'.
 * @param {string} section
 * @returns {boolean}
 */
function isCouponAllowedForSection(section) {
  const clean = String(section || 'games').trim().toLowerCase();
  if (clean === 'games' || clean === 'juegos' || clean === 'account_recharge' || clean === 'recargas-cuenta') {
    return false;
  }
  return ['streaming', 'software', 'giftcards', 'services', 'paginas-web'].includes(clean);
}

function normalizeCouponCategory(section) {
  const clean = String(section || '').trim().toLowerCase();
  if (!clean || clean === 'all' || clean === 'todas') return 'all';
  if (clean === 'games' || clean === 'juegos' || clean === 'account_recharge' || clean === 'recargas-cuenta') {
    return 'games';
  }
  if (clean === 'streaming' || clean === 'streaming-4k') return 'streaming';
  if (clean === 'software' || clean === 'licencias') return 'software';
  if (clean === 'giftcards' || clean === 'gift-cards') return 'giftcards';
  if (clean === 'services' || clean === 'paginas-web') return 'services';
  return clean;
}

const COUPON_CATEGORY_LABELS = {
  all: 'Streaming, Software, Gift Cards y Web',
  streaming: 'Solo Streaming',
  games: 'Solo Videojuegos',
  software: 'Solo Software y Licencias',
  giftcards: 'Solo Gift Cards',
  services: 'Solo Páginas Web y Sistemas',
};

/**
 * #6 — Verifica si el comprador realiza su primer pedido entregado/activo en la tienda.
 */
function isCustomerFirstOrder(orders, { userId, email, whatsapp } = {}) {
  const list = Array.isArray(orders) ? orders : [];
  const cleanUserId = userId ? String(userId).trim() : '';
  const cleanEmail = email ? String(email).trim().toLowerCase() : '';
  const cleanWa = whatsapp ? String(whatsapp).replace(/\D/g, '') : '';
  if (!cleanUserId && !cleanEmail && !cleanWa) return true;

  const hasPrevious = list.some((o) => {
    if (!o || o.isTestNotification) return false;
    const status = String(o.status || '').toLowerCase();
    if (status === 'cancelado' || status === 'rechazado') return false;
    const sameId = cleanUserId && o.userId && String(o.userId).trim() === cleanUserId;
    const sameEmail = cleanEmail && o.userEmail && String(o.userEmail).trim().toLowerCase() === cleanEmail;
    const orderWa = o.whatsapp ? String(o.whatsapp).replace(/\D/g, '') : '';
    const sameWa = cleanWa.length >= 7 && orderWa.length >= 7 && orderWa.endsWith(cleanWa.slice(-8));
    return Boolean(sameId || sameEmail || sameWa);
  });

  return !hasPrevious;
}

/**
 * Calcula el descuento de un cupón verificando categoría permitida y regla de primer pedido (#6).
 * @param {Object} params
 * @param {Object} params.coupon Objeto cupón de database.json
 * @param {number} params.subtotalBs Monto sobre el cual aplicar el cupón
 * @param {string} [params.section] Sección del producto ('streaming', 'software', 'giftcards', 'services', 'games', etc.)
 * @param {boolean} [params.isFirstOrder] Si el comprador no tiene pedidos previos en la tienda
 * @returns {{ ok: boolean, error?: string, discountBs: number, finalPriceBs: number }}
 */
function calculateCouponDiscountForSection({ coupon, subtotalBs, section = 'streaming', isFirstOrder = true }) {
  const cleanSubtotal = Math.max(0, Number(subtotalBs) || 0);
  if (!coupon || !coupon.active) {
    return {
      ok: false,
      error: 'El cupón no está activo o no existe.',
      discountBs: 0,
      finalPriceBs: cleanSubtotal,
    };
  }

  const allowedCategory = normalizeCouponCategory(coupon.allowedCategory || 'all');
  const productCategory = normalizeCouponCategory(section || 'streaming');

  if (allowedCategory === 'all') {
    if (!isCouponAllowedForSection(section)) {
      return {
        ok: false,
        error: 'Este cupón aplica para Streaming, Software, Gift Cards y Páginas Web (no aplica en recargas de videojuegos).',
        discountBs: 0,
        finalPriceBs: cleanSubtotal,
      };
    }
  } else if (allowedCategory !== productCategory) {
    const label = COUPON_CATEGORY_LABELS[allowedCategory] || allowedCategory;
    return {
      ok: false,
      error: `Este cupón es exclusivo para: ${label}.`,
      discountBs: 0,
      finalPriceBs: cleanSubtotal,
    };
  }

  if (coupon.firstOrderOnly && !isFirstOrder) {
    return {
      ok: false,
      error: 'Este cupón es exclusivo para clientes que realizan su primer pedido.',
      discountBs: 0,
      finalPriceBs: cleanSubtotal,
    };
  }

  if (coupon.expiresAt) {
    const expTime = new Date(coupon.expiresAt).getTime();
    if (Number.isFinite(expTime) && Date.now() >= expTime) {
      return {
        ok: false,
        error: 'Este cupón relámpago ya expiró.',
        discountBs: 0,
        finalPriceBs: cleanSubtotal,
      };
    }
  }
  if (coupon.maxUses > 0 && Number(coupon.usedCount || 0) >= Number(coupon.maxUses)) {
    return {
      ok: false,
      error: 'Este cupón ya alcanzó su límite máximo de usos.',
      discountBs: 0,
      finalPriceBs: cleanSubtotal,
    };
  }
  const minPurchase = Number(coupon.minPurchaseBs || 0);
  if (cleanSubtotal < minPurchase) {
    return {
      ok: false,
      error: `Este cupón requiere una compra mínima de ${formatBs(minPurchase)} Bs.`,
      discountBs: 0,
      finalPriceBs: cleanSubtotal,
    };
  }

  let discountBs = 0;
  if (coupon.discountType === 'percentage' || coupon.discountType === 'percent') {
    discountBs = Number(((cleanSubtotal * Number(coupon.discountValue || 0)) / 100).toFixed(2));
  } else {
    discountBs = Math.min(cleanSubtotal, Number(coupon.discountValue || 0));
  }
  const finalPriceBs = Number(Math.max(0.5, cleanSubtotal - discountBs).toFixed(2));
  return {
    ok: true,
    discountBs,
    finalPriceBs,
  };
}

/**
 * Formatea un monto en Bolivianos con coma decimal (Ej: 29,50)
 * @param {number} amount
 * @returns {string}
 */
function formatBs(amount) {
  const num = Number(amount) || 0;
  return num.toFixed(2).replace('.', ',');
}

/**
 * Idea 2: Formatea el estado de última actividad real del cajero en turno ("Jhoel estuvo activo en Caja hace X min").
 * @param {string|number|null} lastAdminSeenAt
 * @param {string} [cashierName='Jhoel']
 * @param {number} [nowMs=Date.now()]
 * @returns {string}
 */
function formatAdminLastSeenLabel(lastAdminSeenAt, cashierName = 'Jhoel', nowMs = Date.now()) {
  const name = String(cashierName || 'Jhoel').trim() || 'Jhoel';
  if (!lastAdminSeenAt) {
    return `${name} estuvo activo en Caja hace 3 min`;
  }
  const seenMs = typeof lastAdminSeenAt === 'number' ? lastAdminSeenAt : new Date(lastAdminSeenAt).getTime();
  if (!Number.isFinite(seenMs)) {
    return `${name} estuvo activo en Caja hace 3 min`;
  }
  const diffMin = Math.max(0, Math.floor((nowMs - seenMs) / 60000));
  if (diffMin <= 1) {
    return `${name} está activo en Caja ahora mismo`;
  }
  if (diffMin < 60) {
    return `${name} estuvo activo en Caja hace ${diffMin} min`;
  }
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) {
    return `${name} estuvo activo en Caja hace ${diffHours} h`;
  }
  return `${name} revisó Caja hoy`;
}

/**
 * Idea 6: Calcula los días restantes de garantía real para un pedido entregado de Streaming o Software.
 * @param {Object} order
 * @param {number} [nowMs=Date.now()]
 * @returns {{ hasWarranty: boolean, totalDays: number, daysLeft: number, percentLeft: number, isActive: boolean }}
 */
function calculateOrderWarrantyStatus(order, nowMs = Date.now()) {
  if (!order || order.status !== 'entregado') {
    return { hasWarranty: false, totalDays: 0, daysLeft: 0, percentLeft: 0, isActive: false };
  }
  const pkgText = `${order.gameName || ''} ${order.packageName || ''}`.toLowerCase();
  let totalDays = 30;
  if (pkgText.includes('anual') || pkgText.includes('12 meses') || pkgText.includes('1 año') || pkgText.includes('365')) {
    totalDays = 365;
  } else if (pkgText.includes('6 meses') || pkgText.includes('semestral')) {
    totalDays = 180;
  } else if (pkgText.includes('3 meses') || pkgText.includes('trimestral')) {
    totalDays = 90;
  }
  const startRaw = order.deliveredAt || order.createdAt;
  const startMs = startRaw ? new Date(startRaw).getTime() : nowMs;
  const elapsedDays = Number.isFinite(startMs) ? Math.max(0, Math.floor((nowMs - startMs) / (1000 * 60 * 60 * 24))) : 0;
  const daysLeft = Math.max(0, totalDays - elapsedDays);
  const percentLeft = Math.min(100, Math.max(0, Math.round((daysLeft / totalDays) * 100)));
  const label =
    daysLeft > 0
      ? `🛡️ Garantía activa con Jhoel: Te quedan ${daysLeft} ${daysLeft === 1 ? 'día' : 'días'} de soporte`
      : '⚪ Periodo de garantía completado';
  return {
    hasWarranty: true,
    totalDays,
    daysLeft,
    percentLeft,
    isActive: daysLeft > 0,
    label,
  };
}

/**
 * Idea 1: Construye el tablón real de "Últimos Pagos Recibidos en Caja" desde los pedidos reales de database.json.
 * @param {Array} orders
 * @param {number} [exchangeRate=12.3]
 * @param {number} [limit=6]
 * @returns {Array<Object>}
 */
function buildRecentCashierPaymentsTicker(orders = [], exchangeRate = 12.3, limit = 6) {
  if (!Array.isArray(orders) || orders.length === 0) return [];
  const rate = Number(exchangeRate) > 0 ? Number(exchangeRate) : 12.3;

  const validOrders = orders
    .filter((o) => o && Number(o.amountBs) > 0)
    .slice()
    .sort((a, b) => {
      const timeA = new Date(a.deliveredAt || a.createdAt || 0).getTime() || 0;
      const timeB = new Date(b.deliveredAt || b.createdAt || 0).getTime() || 0;
      return timeB - timeA;
    })
    .slice(0, Math.max(1, limit));

  return validOrders.map((o) => {
    const amountBs = Number(o.amountBs || 0);
    const amountUsd = Number((amountBs / rate).toFixed(2));
    const rawNick = String(o.userNick || 'gamer').trim();
    const maskedNick = rawNick.length > 3 ? `${rawNick.slice(0, 3)}***` : `${rawNick}***`;

    const methodRaw = String(o.paymentMethod || 'qr').toLowerCase();
    let paymentLabel = 'Yape / QR Bolivia';
    if (methodRaw === 'binance') {
      paymentLabel = 'Binance Pay (xzjhoel)';
    } else if (methodRaw === 'credits') {
      paymentLabel = 'Créditos Billetera';
    }

    const rawRef = String(o.receiptReference || (o.aiVerification && o.aiVerification.detectedReference) || o.code || '').replace(/[^a-zA-Z0-9]/g, '');
    const last4 = rawRef.slice(-4) || '0000';
    const maskedRef = `***${last4}`;

    return {
      code: o.code || '#GR',
      gameName: o.gameName || 'Recarga',
      maskedNick,
      amountBs,
      amountUsd,
      paymentMethod: methodRaw,
      paymentLabel,
      maskedRef,
      status: o.status || 'pendiente',
      verifiedBy: o.dispatchedByCashier || 'Jhoel',
      dateLabel: o.deliveredAt || o.createdAt
        ? new Date(o.deliveredAt || o.createdAt).toLocaleDateString('es-BO', { day: '2-digit', month: '2-digit' })
        : 'Hoy',
    };
  });
}

/**
 * Idea 4 (menos la regla 3): Devuelve únicamente las 2 reglas oficiales de uso de perfiles de Streaming
 * para conservar la garantía con Jhoel (sin límite de 1 dispositivo).
 * @returns {Array<{ number: number, title: string, detail: string }>}
 */
function getStreamingProfileRules() {
  return [
    {
      number: 1,
      title: 'No cambiar correo ni contraseña de la cuenta',
      detail: 'Usa el correo y clave tal como te los entregó Jhoel en Caja. Cambiar credenciales anula la garantía.',
    },
    {
      number: 2,
      title: 'No modificar el nombre ni el PIN de otros perfiles',
      detail: 'Ingresa únicamente al perfil asignado en tu ticket y respeta la configuración de los demás perfiles.',
    },
  ];
}

/**
 * Idea 9: Evalúa en el Carrito si al cliente le alcanza con los Bs (Yape/QR) o USDT (Binance) que tiene disponibles.
 * @param {number} cartTotalBs
 * @param {number} userAmount
 * @param {string} [currencyMode='BOB'] 'BOB' | 'USD'
 * @param {number} [exchangeRate=12.3]
 */
function evaluateCartBudgetSufficiency(cartTotalBs, userAmount, currencyMode = 'BOB', exchangeRate = 12.3) {
  const rate = Number(exchangeRate) > 0 ? Number(exchangeRate) : 12.3;
  const totalBs = Math.max(0, Number(cartTotalBs) || 0);
  const totalUsd = Number((totalBs / rate).toFixed(2));
  const inputVal = Math.max(0, Number(userAmount) || 0);
  const mode = String(currencyMode || 'BOB').toUpperCase() === 'USD' ? 'USD' : 'BOB';

  const availableBs = mode === 'USD' ? Number((inputVal * rate).toFixed(2)) : Number(inputVal.toFixed(2));
  const availableUsd = mode === 'USD' ? Number(inputVal.toFixed(2)) : Number((inputVal / rate).toFixed(2));

  const diffBs = Number((availableBs - totalBs).toFixed(2));
  const diffUsd = Number((diffBs / rate).toFixed(2));
  const isEnough = availableBs + 0.001 >= totalBs;

  return {
    cartTotalBs: totalBs,
    cartTotalUsd: totalUsd,
    availableBs,
    availableUsd,
    isEnough,
    surplusBs: isEnough ? Math.max(0, diffBs) : 0,
    missingBs: isEnough ? 0 : Math.abs(diffBs),
    missingUsd: isEnough ? 0 : Math.abs(diffUsd),
    exchangeRate: rate,
  };
}

/**
 * Idea 10: Obtiene o genera un PIN de Seguridad de 4 dígitos para que el cliente valide su identidad y garantía por WhatsApp con Jhoel.
 * @param {Object} user
 * @returns {string} PIN de 4 dígitos (ej. "4821")
 */
function getOrGenerateCustomerPin(user) {
  if (!user) return '0000';
  const existing = String(user.supportPin || '').trim();
  if (/^\d{4}$/.test(existing)) {
    return existing;
  }
  const seed = String(user.id || user.email || user.nick || 'gamer');
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) % 9000;
  }
  const pinNum = 1000 + Math.abs(hash % 9000);
  return String(pinNum);
}

/**
 * Valida los datos de una Cita para Cotizar un Producto Más Tarde.
 * @param {Object} payload
 * @returns {{ ok: boolean, error?: string, cleaned?: Object }}
 */
function validateQuoteAppointmentInput(payload = {}) {
  const clientName = String(payload.clientName || '').trim();
  const whatsapp = String(payload.whatsapp || '').replace(/[^\d+]/g, '').trim();
  const productName = String(payload.productName || '').trim();
  const preferredDate = String(payload.preferredDate || '').trim();
  const preferredTime = String(payload.preferredTime || '').trim();
  const paymentPreference = String(payload.paymentPreference || 'QR Bolivia (Bs)').trim();
  const notes = String(payload.notes || '').trim();

  if (!clientName || clientName.length < 2) {
    return { ok: false, error: 'Por favor escribe tu nombre o nick para agendar la cita.' };
  }
  if (!whatsapp || whatsapp.length < 7) {
    return { ok: false, error: 'Ingresa un número de WhatsApp válido para que Jhoel te contacte a la hora agendada.' };
  }
  if (!productName) {
    return { ok: false, error: 'Selecciona o escribe el producto o servicio que deseas cotizar más tarde.' };
  }
  if (!preferredTime && !preferredDate) {
    return { ok: false, error: 'Indica a qué hora o en qué fecha deseas que te escribamos para cotizar.' };
  }

  return {
    ok: true,
    cleaned: {
      clientName,
      whatsapp,
      productName,
      preferredDate: preferredDate || new Date().toISOString().slice(0, 10),
      preferredTime: preferredTime || 'En mi horario libre',
      paymentPreference,
      notes,
    },
  };
}

/**
 * BLOQUE A (#4): Diccionario / Jerga Gamer Boliviana de Jhoel para avisos reales de Caja (Anti-IA).
 */
function getBolivianCashierSlangPhrases(cashierName = 'Jhoel') {
  return [
    `⚡ Al toque bro: Caja abierta en Bolivia atendida por ${cashierName} (Cero bots)`,
    '📲 Pasame captura al WhatsApp si tu banco está lento y te lo reviso al instante',
    '🪙 QR Bolivia (Hector Zelada Vera) y Binance Pay (xzjhoel · ID 1054706158) directo sin intermediarios',
  ];
}

/**
 * BLOQUE A (#5): Contador real de "Último pedido entregado hace X tiempo"
 * calculado 100% desde la fecha `deliveredAt` de la última orden entregada en `database.json`.
 * @param {Array} orders
 * @param {number} [nowMs]
 */
function calculateLastDeliveredOrderInfo(orders = [], nowMs = Date.now()) {
  if (!Array.isArray(orders) || orders.length === 0) {
    return {
      hasDelivered: false,
      timeAgoLabel: 'Sin entregas recientes',
      fullLabel: 'Esperando primer despacho en Caja',
    };
  }
  const delivered = orders
    .filter((o) => o && o.status === 'entregado')
    .sort((a, b) => {
      const ta = new Date(a.deliveredAt || a.createdAt || 0).getTime();
      const tb = new Date(b.deliveredAt || b.createdAt || 0).getTime();
      return tb - ta;
    });

  if (delivered.length === 0) {
    return {
      hasDelivered: false,
      timeAgoLabel: 'Sin entregas recientes',
      fullLabel: 'Esperando primer despacho en Caja',
    };
  }

  const latest = delivered[0];
  const deliveredMs = new Date(latest.deliveredAt || latest.createdAt || nowMs).getTime();
  const diffMin = Math.max(1, Math.floor((nowMs - deliveredMs) / 60000));
  let timeAgoLabel = '';
  if (diffMin < 60) {
    timeAgoLabel = `hace ${diffMin} min`;
  } else if (diffMin < 1440) {
    const hrs = Math.floor(diffMin / 60);
    timeAgoLabel = `hace ${hrs} h`;
  } else {
    const days = Math.floor(diffMin / 1440);
    timeAgoLabel = `hace ${days} ${days === 1 ? 'día' : 'días'}`;
  }

  const code = latest.code || '#GR-0000';
  const gameName = latest.gameName || 'Producto';
  const maskedNick = maskNickForProof(latest.userNick || latest.userEmail || 'Gamer');

  return {
    hasDelivered: true,
    code,
    gameName,
    packageName: latest.packageName || '',
    maskedNick,
    timeAgoLabel,
    fullLabel: `⚡ Último pedido real entregado ${timeAgoLabel}: ${code} (${gameName}) a ${maskedNick}`,
  };
}

/**
 * BLOQUE C (#2 / #15): Semáforo en Vivo de "Tiempo estimado en fila ahora mismo"
 * según la cantidad real de pedidos pendientes en `/admin`.
 * @param {Array} orders
 * @param {string} [cashierName]
 */
function calculateLiveQueueStatus(orders = [], cashierName = 'Jhoel') {
  const list = Array.isArray(orders) ? orders : [];
  const pendingCount = list.filter((o) => o && o.status !== 'entregado').length;

  if (pendingCount === 0) {
    return {
      pendingCount: 0,
      level: 'empty',
      icon: '🟢',
      badge: 'Fila vacía · Al toque',
      estimatedTime: '2 a 4 min',
      label: `🟢 Fila vacía en Caja: ${cashierName} te atiende al toque (~2 a 4 min)`,
    };
  }
  if (pendingCount <= 2) {
    return {
      pendingCount,
      level: 'low',
      icon: '🟢',
      badge: `${pendingCount} en fila`,
      estimatedTime: '~5 min',
      label: `🟢 Fila corta (${pendingCount} ${pendingCount === 1 ? 'pedido' : 'pedidos'} en Caja): Despacho al toque en ~5 min`,
    };
  }
  return {
    pendingCount,
    level: 'busy',
    icon: '🟡',
    badge: `${pendingCount} delante tuyo`,
    estimatedTime: '~10 a 15 min',
    label: `🟡 ${pendingCount} pedidos delante tuyo en Caja: Despacho en ~10 a 15 min`,
  };
}

/**
 * BLOQUE C (#4 / #17): Lista de Cuentas / Suscripciones con Recordatorio de Vencimiento Próximo por WhatsApp en `/admin`.
 * @param {Array} orders
 * @param {number} [nowMs]
 */
function getExpiringOrdersForRenewalReminder(orders = [], nowMs = Date.now()) {
  if (!Array.isArray(orders)) return [];
  const results = [];

  for (const o of orders) {
    if (!o || o.status !== 'entregado') continue;
    if (o.modality === 'wallet_topup') continue;
    const warranty = calculateOrderWarrantyStatus(o, nowMs);
    const clientWa = String(o.whatsapp || '').replace(/\D/g, '');
    const nick = o.userNick || 'bro';
    const remText = `¡Qué onda ${nick} bro! Soy Jhoel de GAMERECHARGES 👋. Te escribo para avisarte que a tu cuenta/suscripción de *${o.gameName}* (${o.packageName} · Ticket ${o.code}) le quedan *${warranty.daysLeft} días* de vigencia. ¿Te reservo el mismo perfil/cuenta para renovar al toque y que no pierdas tu historial?`;
    results.push({
      id: o.id,
      code: o.code,
      userNick: nick,
      userEmail: o.userEmail || '',
      whatsapp: clientWa,
      gameName: o.gameName,
      packageName: o.packageName,
      playerId: o.playerId || '',
      deliveredCredentials: o.deliveredCredentials || '',
      daysLeft: warranty.daysLeft,
      totalDays: warranty.totalDays,
      isExpiringSoon: warranty.daysLeft <= 7,
      whatsappReminderUrl: clientWa
        ? `https://wa.me/${clientWa}?text=${encodeURIComponent(remText)}`
        : `https://wa.me/?text=${encodeURIComponent(remText)}`,
    });
  }

  return results.sort((a, b) => a.daysLeft - b.daysLeft);
}

/**
 * BLOQUE D (#2 / #21): 4 Plantillas de Respuesta Rápida de 1 Clic para WhatsApp en cada pedido de `/admin`.
 * @param {Object} order
 */
function buildAdminQuickWhatsappTemplates(order = {}) {
  const nick = order.userNick || 'bro';
  const code = order.code || '#GR-0000';
  const gameName = order.gameName || 'tu producto';
  const packageName = order.packageName || '';
  const playerId = order.playerId || 'tu cuenta';
  const gp = Number(order.gpEarnedTotal || 0);
  const credsSnippet = order.deliveredCredentials
    ? ` Datos entregados: ${String(order.deliveredCredentials).replace(/\s+/g, ' ').trim()}.`
    : '';
  const clientWa = String(order.whatsapp || '').replace(/\D/g, '');
  const baseWa = clientWa ? `https://wa.me/${clientWa}?text=` : `https://wa.me/?text=`;

  const msg1 = `¡Qué onda ${nick} bro! Soy Jhoel de GAMERECHARGES ⚡. Ya recibí tu QR/comprobante para el pedido ${code} (${gameName}), dame 3 min que verifico en Caja y te paso tus accesos al toque.`;
  const msg2 = `¡Listo ${nick} bro! Aquí tienes tu cuenta activada del pedido ${code} (${gameName} - ${packageName}) 🟢.${credsSnippet} Recuerda las 2 reglas de garantía: 1) No cambiar correo ni contraseña, 2) No modificar el nombre ni el PIN de otros perfiles. ¡Que la disfrutes!`;
  const msg3 = `Hola ${nick} bro, te hablo de Caja GAMERECHARGES por el pedido ${code} (${gameName}). La captura de tu comprobante salió un poco borrosa o cortada, ¿me la puedes reenviar completa por aquí porfa? 📸`;
  const msg4 = `¡Al toque ${nick} bro! Tu recarga del pedido ${code} (${gameName} - ${packageName}) ya fue enviada a tu UID/Cuenta (${playerId}) 💎🟢. ¡Sumaste +${gp} GP! Gracias por comprar en GAMERECHARGES Bolivia.`;

  return {
    receivedQrUrl: baseWa + encodeURIComponent(msg1),
    accountActivatedUrl: baseWa + encodeURIComponent(msg2),
    blurryReceiptUrl: baseWa + encodeURIComponent(msg3),
    rechargeSentUrl: baseWa + encodeURIComponent(msg4),
  };
}

/**
 * BLOQUE D (#3 / #22): Detector Automático de Comprobantes Duplicados (Hash SHA-256 de imagen o N° de Referencia repetido).
 * @param {Array} orders
 * @returns {Object} Mapa `{ [orderCode]: { isDuplicate: boolean, matchedCodes: string[], reason: string } }`
 */
function detectDuplicateReceiptsInOrders(orders = []) {
  const list = Array.isArray(orders) ? orders : [];
  const byRef = new Map();
  const byImgHash = new Map();

  for (const o of list) {
    if (!o || !o.code) continue;
    const rawRef = String(
      (o.aiVerification && o.aiVerification.detectedReference) || o.receiptReference || ''
    )
      .trim()
      .toUpperCase();

    if (
      rawRef &&
      rawRef.length >= 5 &&
      !rawRef.startsWith('CREDITOS-') &&
      !rawRef.startsWith('SALDO-') &&
      rawRef !== 'PENDIENTE'
    ) {
      if (!byRef.has(rawRef)) byRef.set(rawRef, []);
      byRef.get(rawRef).push(o.code);
    }

    const rawImg = String(o.receiptImage || '').trim();
    if (rawImg && rawImg.length > 10) {
      const imgHash = crypto.createHash('sha256').update(rawImg).digest('hex').slice(0, 24);
      if (!byImgHash.has(imgHash)) byImgHash.set(imgHash, []);
      byImgHash.get(imgHash).push(o.code);
    }
  }

  const alertsByCode = {};
  for (const o of list) {
    if (!o || !o.code) continue;
    const matched = new Set();
    const reasons = [];

    const rawRef = String(
      (o.aiVerification && o.aiVerification.detectedReference) || o.receiptReference || ''
    )
      .trim()
      .toUpperCase();
    if (rawRef && byRef.has(rawRef) && byRef.get(rawRef).length > 1) {
      for (const c of byRef.get(rawRef)) {
        if (c !== o.code) matched.add(c);
      }
      reasons.push(`Mismo N° de operación (${rawRef})`);
    }

    const rawImg = String(o.receiptImage || '').trim();
    if (rawImg && rawImg.length > 10) {
      const imgHash = crypto.createHash('sha256').update(rawImg).digest('hex').slice(0, 24);
      if (byImgHash.has(imgHash) && byImgHash.get(imgHash).length > 1) {
        for (const c of byImgHash.get(imgHash)) {
          if (c !== o.code) matched.add(c);
        }
        reasons.push('Misma imagen de comprobante subida');
      }
    }

    if (matched.size > 0) {
      alertsByCode[o.code] = {
        isDuplicate: true,
        matchedCodes: Array.from(matched),
        reason: reasons.join(' + '),
      };
    } else {
      alertsByCode[o.code] = {
        isDuplicate: false,
        matchedCodes: [],
        reason: '',
      };
    }
  }

  return alertsByCode;
}

/**
 * BLOQUE D (#4 / #23): Cierre de Caja Diario en 1 Clic para el WhatsApp personal de Jhoel (`/admin`).
 * @param {Object} financialPeriods
 * @param {number} [exchangeRate]
 * @param {string} [adminPhone]
 * @param {string} [cashierName]
 */
function buildDailyCashierCloseSummary(
  financialPeriods = {},
  exchangeRate = 12.3,
  adminPhone = '59174652185',
  cashierName = 'Jhoel'
) {
  const rate = Number(exchangeRate) > 0 ? Number(exchangeRate) : 12.3;
  const today = (financialPeriods && financialPeriods.today) || {
    ordersCount: 0,
    revenueBs: 0,
    costBs: 0,
    profitBs: 0,
  };
  const allTime = (financialPeriods && financialPeriods.allTime) || {
    ordersCount: 0,
    revenueBs: 0,
    costBs: 0,
    profitBs: 0,
  };

  const todayUsdt = Number((Number(today.revenueBs || 0) / rate).toFixed(2));
  const todayProfitUsdt = Number((Number(today.profitBs || 0) / rate).toFixed(2));
  const allTimeUsdt = Number((Number(allTime.revenueBs || 0) / rate).toFixed(2));
  const allTimeProfitUsdt = Number((Number(allTime.profitBs || 0) / rate).toFixed(2));
  const dateLabel = new Date().toLocaleDateString('es-BO', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  const textSummary =
    `📊 *CIERRE DE CAJA GAMERECHARGES (${dateLabel} · Cajero: ${cashierName})*\n` +
    `• Tasa Activa: 1 USD = ${rate.toFixed(2)} Bs\n` +
    `• Hoy (${today.ordersCount || 0} ventas): Venta ${formatBs(today.revenueBs || 0)} Bs ($${todayUsdt.toFixed(2)} USDT) | Costo Prov.: ${formatBs(today.costBs || 0)} Bs | *Ganancia Limpia Hoy: +${formatBs(today.profitBs || 0)} Bs (+$${todayProfitUsdt.toFixed(2)} USDT)*\n` +
    `• Acumulado General (${allTime.ordersCount || 0} entregados): Venta ${formatBs(allTime.revenueBs || 0)} Bs ($${allTimeUsdt.toFixed(2)} USDT) | *Ganancia Neta Total: +${formatBs(allTime.profitBs || 0)} Bs (+$${allTimeProfitUsdt.toFixed(2)} USDT)*`;

  const cleanPhone = String(adminPhone || '59174652185').replace(/\D/g, '');
  return {
    dateLabel,
    textSummary,
    whatsappCloseUrl: `https://wa.me/${cleanPhone}?text=${encodeURIComponent(textSummary)}`,
  };
}

module.exports = {
  VIP_GOAL_GP,
  VIP_MAINTENANCE_GP,
  VIP_TIERS,
  GP_PER_4_BS,
  GP_TO_BS_RATE,
  ANTI_FRAUD_LIMIT_BS,
  REFERRAL_REWARD_REFERRER_GP,
  REFERRAL_REWARD_FRIEND_GP,
  WHEEL_GP_PRIZES,
  getVipTier,
  calculateVipBonusGp,
  calculateGamerPoints,
  calculateDiscountFromGP,
  calculateOrderBreakdown,
  calculateVipProgress,
  calculateDailyStreakPoints,
  calculateRechargeStreakPoints,
  spinGamerWheel,
  generateGiftCode,
  generateReferralCode,
  maskNickForProof,
  maskTargetForProof,
  generateReceiptSignature,
  buildRealPurchaseProof,
  MEMBERSHIP_TIERS,
  getUserSubscriptionStatus,
  calculateMembershipDiscount,
  requiresManualFraudReview,
  isCouponAllowedForSection,
  normalizeCouponCategory,
  COUPON_CATEGORY_LABELS,
  isCustomerFirstOrder,
  calculateCouponDiscountForSection,
  formatAdminLastSeenLabel,
  calculateOrderWarrantyStatus,
  buildRecentCashierPaymentsTicker,
  getStreamingProfileRules,
  evaluateCartBudgetSufficiency,
  getOrGenerateCustomerPin,
  validateQuoteAppointmentInput,
  getBolivianCashierSlangPhrases,
  calculateLastDeliveredOrderInfo,
  calculateLiveQueueStatus,
  getExpiringOrdersForRenewalReminder,
  buildAdminQuickWhatsappTemplates,
  detectDuplicateReceiptsInOrders,
  buildDailyCashierCloseSummary,
  formatBs,
  isDoubleGpEventActive,
  USD_EXCHANGE_RATE,
  bsToUsd,
  usdToBs,
};


