/**
 * Lógica de Economía, Moneda Dual (Créditos vs GamerPoints),GamerWheel, Códigos de Regalo y Escalafón VIP
 * GAMERECHARGES - Bolivia (FASE 1 + FASE 2)
 */

const crypto = require('crypto');

const VIP_GOAL_GP = 30000;
const VIP_MAINTENANCE_GP = 5000;
const GP_PER_4_BS = 10; // Regla oficial: Por cada 4 Bs gastados = +10 GamerPoints (GP)
const GP_TO_BS_RATE = 1000; // 1,000 GP = 1 Bs de descuento
const ANTI_FRAUD_LIMIT_BS = 1000; // Ventas > 1,000 Bs requieren Revisión Manual Obligatoria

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
 * Regla: 1,000 GamerPoints = 1 Bs de descuento.
 * @param {number} gamerPoints
 * @returns {number}
 */
function calculateDiscountFromGP(gamerPoints) {
  const gp = Number(gamerPoints);
  if (!Number.isFinite(gp) || gp < GP_TO_BS_RATE) return 0;
  return Math.floor(gp / GP_TO_BS_RATE);
}

/**
 * Calcula el desglose completo de una compra aplicando canje opcional de GamerPoints y bono VIP.
 * @param {Object} params
 * @param {number} params.priceBs Precio original del paquete en Bs
 * @param {number} params.userGamerPoints GP actuales del usuario
 * @param {boolean} params.useGpDiscount Si el usuario solicitó usar sus GP como descuento
 * @param {number} [params.flashDiscountPct] Descuento flash opcional del paquete (0-90%)
 * @returns {{ originalPriceBs: number, flashDiscountBs: number, effectivePriceBs: number, discountBs: number, gpUsed: number, finalPriceBs: number, gpEarnedBase: number, vipBonusGp: number, vipTier: Object }}
 */
function calculateOrderBreakdown({
  priceBs,
  userGamerPoints = 0,
  useGpDiscount = false,
  flashDiscountPct = 0,
}) {
  const originalPriceBs = Math.max(0, Number(priceBs) || 0);
  const cleanFlashPct = Math.min(90, Math.max(0, Number(flashDiscountPct) || 0));
  const flashDiscountBs =
    cleanFlashPct > 0 ? Number(((originalPriceBs * cleanFlashPct) / 100).toFixed(2)) : 0;
  const effectivePriceBs = Number(Math.max(0.5, originalPriceBs - flashDiscountBs).toFixed(2));

  const maxPossibleDiscountBs = calculateDiscountFromGP(userGamerPoints);
  // El descuento por GP no puede superar el precio entero del paquete
  const maxApplicableBs = Math.min(Math.floor(effectivePriceBs), maxPossibleDiscountBs);
  const discountBs = useGpDiscount ? maxApplicableBs : 0;
  const gpUsed = discountBs * GP_TO_BS_RATE;
  const finalPriceBs = Number(Math.max(0, effectivePriceBs - discountBs).toFixed(2));
  const gpEarnedBase = calculateGamerPoints(effectivePriceBs);
  const vipBonusGp = calculateVipBonusGp(gpEarnedBase, userGamerPoints);
  const vipTier = getVipTier(userGamerPoints);

  return {
    originalPriceBs,
    flashDiscountPct: cleanFlashPct,
    flashDiscountBs,
    effectivePriceBs,
    discountBs,
    gpUsed,
    finalPriceBs,
    gpEarnedBase,
    vipBonusGp,
    vipTier,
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
 * Formatea un monto en Bolivianos con coma decimal (Ej: 29,50)
 * @param {number} amount
 * @returns {string}
 */
function formatBs(amount) {
  const num = Number(amount) || 0;
  return num.toFixed(2).replace('.', ',');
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
  requiresManualFraudReview,
  formatBs,
};

