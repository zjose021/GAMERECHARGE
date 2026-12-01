/**
 * Centro de Operaciones GAMERECHARGES Bolivia (/models/operationsHub.js)
 * Implementa la lógica pura y determinista de las 49 mejoras seleccionadas por Jhoel:
 * - Bloque A (Revendedores Oficiales): Ideas 1, 2, 3, 4, 7, 9, 10, 11, 15
 * - Bloque B (Admins Secundarios, Cajeros por Turno y Permisos): Ideas 16, 17, 19, 20, 22, 23, 24, 25, 26, 27, 30
 * - Bloque C (Detalles Humanos Anti-IA Bolivia): Ideas 31, 32, 38, 40, 41, 43, 44
 * - Bloque D (Bóveda Streaming, Perfiles, PINs y Garantías): Ideas 46, 47, 48, 50, 51, 53, 54, 56, 59, 60
 * - Bloque E (Recargas de Juegos, UIDs y Optimizador de Diamantes): Ideas 61, 62, 64, 66, 67, 69, 70
 * - Bloques F, G, H (Carrito Persistente, Estado Verificando, Filtro Reseñas, Respaldos y Sonido): Ideas 81, 83, 90, 96, 98
 */

const { formatBs, calculateOrderWarrantyStatus } = require('./economy');

// ============================================================================
// BLOQUE A: REVENDEDORES OFICIALES (MAYORISTAS DE JHOEL) - IDEAS 1, 2, 3, 4, 7, 9, 10, 11, 15
// ============================================================================

const RESELLER_MIN_TOPUP_BS = 100.0; // Idea 7: Monto mínimo de recarga de billetera para revendedores

const RESELLER_TIERS = [
  {
    key: 'bronce_mayorista',
    name: 'Bronce Mayorista',
    badge: '🥉 Bronce Mayorista',
    minMonthlyOrders: 0,
    discountPct: 8,
  },
  {
    key: 'plata_mayorista',
    name: 'Plata Mayorista',
    badge: '🥈 Plata Mayorista',
    minMonthlyOrders: 5,
    discountPct: 12,
  },
  {
    key: 'oro_mayorista',
    name: 'Oro Mayorista',
    badge: '🥇 Oro Mayorista',
    minMonthlyOrders: 15,
    discountPct: 16,
  },
];

/**
 * Ideas 1 y 9: Evalúa si el usuario tiene rango Revendedor Oficial y calcula su nivel mayorista
 * según sus compras reales entregadas en los últimos 30 días en database.json.
 */
function getResellerStatusAndTier(user, orders = [], nowMs = Date.now()) {
  if (!user) {
    return {
      isReseller: false,
      tier: RESELLER_TIERS[0],
      tierKey: RESELLER_TIERS[0].id,
      badge: `${RESELLER_TIERS[0].badge} ${RESELLER_TIERS[0].name}`,
      discountPct: RESELLER_TIERS[0].discountPct,
      monthlyOrdersCount: 0,
      monthlySpentBs: 0,
      allTimeOrdersCount: 0,
      allTimeSpentBs: 0,
      nextTier: RESELLER_TIERS[1],
      nextTierName: RESELLER_TIERS[1] ? RESELLER_TIERS[1].name : null,
      ordersToNextTier: 5,
      minTopupBs: RESELLER_MIN_TOPUP_BS,
    };
  }

  const isReseller = Boolean(user.role === 'reseller' || user.isReseller === true);
  const thirtyDaysAgoMs = nowMs - 30 * 24 * 60 * 60 * 1000;

  let monthlyOrdersCount = 0;
  let monthlySpentBs = 0;
  let allTimeOrdersCount = 0;
  let allTimeSpentBs = 0;

  for (const o of orders || []) {
    if (!o || o.status !== 'entregado') continue;
    if (o.modality === 'wallet_topup') continue;
    const belongsToUser =
      (user.id && o.userId === user.id) ||
      (user.email && String(o.userEmail || '').toLowerCase() === String(user.email).toLowerCase());
    if (!belongsToUser) continue;

    const amt = Number(o.amountBs || 0);
    allTimeOrdersCount += 1;
    allTimeSpentBs += amt;

    const ts = new Date(o.deliveredAt || o.createdAt || nowMs).getTime();
    if (Number.isFinite(ts) && ts >= thirtyDaysAgoMs) {
      monthlyOrdersCount += 1;
      monthlySpentBs += amt;
    }
  }

  let currentTier = RESELLER_TIERS[0];
  let nextTier = RESELLER_TIERS[1];

  for (let i = 0; i < RESELLER_TIERS.length; i += 1) {
    if (monthlyOrdersCount >= RESELLER_TIERS[i].minMonthlyOrders) {
      currentTier = RESELLER_TIERS[i];
      nextTier = RESELLER_TIERS[i + 1] || null;
    }
  }

  const customDiscount = Number(user.resellerDiscountPct || 0);
  const activeDiscountPct = customDiscount > 0 ? customDiscount : currentTier.discountPct;

  return {
    isReseller,
    tier: { ...currentTier, discountPct: activeDiscountPct },
    tierKey: currentTier.id,
    badge: `${currentTier.badge} ${currentTier.name}`,
    discountPct: activeDiscountPct,
    monthlyOrdersCount,
    monthlySpentBs: Number(monthlySpentBs.toFixed(2)),
    allTimeOrdersCount,
    allTimeSpentBs: Number(allTimeSpentBs.toFixed(2)),
    nextTier,
    nextTierName: nextTier ? nextTier.name : null,
    ordersToNextTier: nextTier ? Math.max(0, nextTier.minMonthlyOrders - monthlyOrdersCount) : 0,
    minTopupBs: RESELLER_MIN_TOPUP_BS,
  };
}

/**
 * Idea 2: Calcula el precio mayorista oculto de un paquete para un Revendedor Oficial,
 * garantizando siempre que no baje del costo de proveedor + margen mínimo de Jhoel.
 */
function calculateResellerPackagePrice(pkg = {}, resellerTierOrStatus = RESELLER_TIERS[0], exchangeRate = 12.3) {
  const rate = Number(exchangeRate) > 0 ? Number(exchangeRate) : 12.3;
  const publicPriceBs = Number(pkg.priceBs ?? pkg.price ?? 0);
  if (publicPriceBs <= 0) {
    return {
      publicPriceBs: 0,
      resellerPriceBs: 0,
      resellerPriceUsd: 0,
      wholesalePriceBs: 0,
      wholesalePriceUsd: 0,
      discountBs: 0,
      discountPct: 0,
      suggestedClientPriceBs: 0,
      estimatedResellerProfitBs: 0,
      suggestedProfitBs: 0,
    };
  }

  const tierObj =
    resellerTierOrStatus && resellerTierOrStatus.tier
      ? resellerTierOrStatus.tier
      : resellerTierOrStatus;

  // Si el paquete tiene un precio mayorista explícito configurado por Jhoel, usarlo como base
  const discountPct = Number(
    (resellerTierOrStatus && resellerTierOrStatus.discountPct) ||
      (tierObj && tierObj.discountPct) ||
      8
  );
  const rawDiscountedBs = Number((publicPriceBs * (1 - discountPct / 100)).toFixed(2));
  const providerCostBs = Number(pkg.providerCostBs || publicPriceBs * 0.78);
  const minFloorBs = Number((providerCostBs * 1.04).toFixed(2));

  const explicitResellerBs = Number(pkg.resellerPriceBs || 0);
  const resellerPriceBs =
    explicitResellerBs > 0
      ? explicitResellerBs
      : Math.min(publicPriceBs, Math.max(minFloorBs, rawDiscountedBs));

  const resellerPriceUsd = Number((resellerPriceBs / rate).toFixed(2));
  const discountBs = Number(Math.max(0, publicPriceBs - resellerPriceBs).toFixed(2));

  return {
    publicPriceBs,
    resellerPriceBs,
    resellerPriceUsd,
    wholesalePriceBs: resellerPriceBs,
    wholesalePriceUsd: resellerPriceUsd,
    discountBs,
    discountPct,
    suggestedClientPriceBs: publicPriceBs,
    estimatedResellerProfitBs: discountBs,
    suggestedProfitBs: discountBs,
  };
}

/**
 * Idea 4: Genera los datos de un Recibo "Marca Blanca" (sin el logo ni precios de GAMERECHARGES)
 * para que el revendedor se lo entregue a su propio cliente final.
 */
function buildWhiteLabelReceiptData(order = {}) {
  const warranty = calculateOrderWarrantyStatus(order);
  const deliveredIso = order.deliveredAt || order.createdAt || new Date().toISOString();
  return {
    code: order.code || '#ORD-0000',
    productName: order.gameName || 'Servicio Digital',
    packageName: order.packageName || 'Plan Activo',
    targetAccount: order.playerId || 'Entrega Directa',
    deliveredCredentials: order.deliveredCredentials || 'Activado directamente en la cuenta indicada',
    deliveryProofImage: order.deliveryProofImage || '',
    deliveredAt: deliveredIso,
    statusLabel:
      order.status === 'entregado'
        ? 'ENTREGADO Y ACTIVO 🟢'
        : order.status === 'verificando'
        ? 'VERIFICANDO PAGO EN CAJA 🔵'
        : 'EN PROCESO 🟡',
    deliveredAtDisplay: new Date(deliveredIso).toLocaleString(
      'es-BO',
      { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }
    ),
    warrantyDaysLeft: warranty.daysLeft,
    warrantyTotalDays: warranty.totalDays,
    warrantyNotice:
      '1. No cambiar el correo ni la contraseña de la cuenta entregada. 2. Usar únicamente el perfil y PIN asignados para conservar tu garantía durante todo el periodo contratado.',
    rules: [
      '1. No cambiar el correo ni la contraseña de la cuenta entregada.',
      '2. No modificar el nombre ni el PIN de otros perfiles.',
    ],
  };
}

/**
 * Idea 15: Construye el enlace de WhatsApp para que el revendedor o cliente reporte una garantía
 * (ej. código hogar, PIN o caída de perfil) directamente a Jhoel.
 */
function buildResellerWarrantyReportUrl(order = {}, issueNote = '', adminPhone = '59174652185') {
  const cleanPhone = String(adminPhone || '59174652185').replace(/\D/g, '');
  const code = order.code || '#GR-0000';
  const prod = order.gameName || 'Streaming';
  const pkg = order.packageName || '';
  const creds = order.deliveredCredentials ? ` (${order.deliveredCredentials})` : '';
  const detail = issueNote || 'Solicito revisión de garantía / código temporal de TV para mi cliente final';
  const msg = `🛠️ *REPORTE DE GARANTÍA / SOPORTE CAJA*\n• Orden: *${code}*\n• Servicio: *${prod} - ${pkg}*${creds}\n• Cliente/Revendedor: *${order.userNick || 'Cliente'}*\n• Detalle: ${detail}`;
  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`;
}

// ============================================================================
// BLOQUE B: ADMINS SECUNDARIOS, CAJEROS POR TURNO Y PERMISOS - IDEAS 16, 17, 19, 20, 22, 23, 24, 25, 26, 27, 30
// ============================================================================

const DEFAULT_SUBADMIN_PERMISSIONS = {
  canApproveOrders: true,
  canEditStock: true,
  canViewFinancials: false,
  canEditPrices: false,
  canManageWallets: false,
};

/**
 * Idea 16: Determina si un usuario es el SuperAdmin principal (Jhoel) con acceso irrestricto.
 */
function isSuperAdminUser(user) {
  if (!user) return false;
  const email = String(user.email || '').toLowerCase();
  if (email === 'zjosejhoel@gmail.com') return true;
  if (user.role === 'admin' && !user.isSubadmin) return true;
  return false;
}

/**
 * Ideas 16, 17, 24: Verifica si un usuario (SuperAdmin o Admin Secundario `subadmin`)
 * puede acceder al panel o ejecutar un permiso específico, respetando el Botón de Pánico (`subadminsLocked`).
 */
function canAdminPerform(user, permissionKey = 'accessPanel', settings = {}) {
  if (!user) return false;
  if (isSuperAdminUser(user)) return true;

  const isSubadmin = user.role === 'subadmin' || (user.role === 'admin' && user.isSubadmin === true);
  if (!isSubadmin) return false;

  // Idea 24: Si Jhoel activó el Botón de Pánico "Bloquear Admins Secundarios", ningún subadmin puede operar
  if (settings && settings.subadminsLocked) {
    return false;
  }

  if (permissionKey === 'accessPanel') return true;

  const perms = {
    ...DEFAULT_SUBADMIN_PERMISSIONS,
    ...((user && user.adminPermissions) || {}),
  };

  return Boolean(perms[permissionKey]);
}

/**
 * Idea 19: Crea una entrada en el Registro de Auditoría (Bitácora de Quién Hizo Qué en `/admin`).
 */
function createAuditLogEntry(actorUser, action, detail = '') {
  const nick = (actorUser && (actorUser.nick || actorUser.email)) || 'Admin';
  const email = (actorUser && actorUser.email) || '';
  const roleLabel = isSuperAdminUser(actorUser) ? 'SuperAdmin' : 'Admin Secundario';
  return {
    id: `audit-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    timestamp: new Date().toISOString(),
    actorNick: nick,
    actorEmail: email,
    roleLabel,
    action: String(action || '').trim(),
    detail: String(detail || '').trim(),
  };
}

/**
 * Ideas 22, 23 y 30: Calcula la comisión por pedido despachado para cada Cajero/Admin
 * y el Resumen de Turno Mañana (06:00 a 15:59) vs Turno Tarde/Noche (16:00 a 05:59).
 */
function calculateCashierShiftAndCommissionSummary(orders = [], commissionPerOrderBs = 2.0, nowMs = Date.now()) {
  const commRate = Math.max(0, Number(commissionPerOrderBs) || 2.0);
  const startOfToday = new Date(nowMs);
  startOfToday.setHours(0, 0, 0, 0);
  const todayMs = startOfToday.getTime();

  const byCashier = new Map();
  const shifts = {
    morning: { label: '🌅 Turno Mañana (06:00 – 15:59)', ordersCount: 0, revenueBs: 0 },
    night: { label: '🌙 Turno Tarde/Noche (16:00 – 05:59)', ordersCount: 0, revenueBs: 0 },
  };

  for (const o of orders || []) {
    if (!o || o.status !== 'entregado' || o.isTestNotification) continue;
    const cashier = String(o.approvedBy || o.dispatchedByCashier || 'Jhoel').trim();
    const ts = new Date(o.deliveredAt || o.createdAt || nowMs).getTime();
    const isToday = Number.isFinite(ts) && ts >= todayMs;
    const amountBs = Number(o.amountBs || 0);

    if (!byCashier.has(cashier)) {
      byCashier.set(cashier, {
        cashierName: cashier,
        todayCount: 0,
        todayRevenueBs: 0,
        todayCommissionBs: 0,
        totalCount: 0,
        totalRevenueBs: 0,
        totalCommissionBs: 0,
      });
    }
    const entry = byCashier.get(cashier);
    entry.totalCount += 1;
    entry.totalRevenueBs = Number((entry.totalRevenueBs + amountBs).toFixed(2));
    entry.totalCommissionBs = Number((entry.totalCount * commRate).toFixed(2));

    if (isToday) {
      entry.todayCount += 1;
      entry.todayRevenueBs = Number((entry.todayRevenueBs + amountBs).toFixed(2));
      entry.todayCommissionBs = Number((entry.todayCount * commRate).toFixed(2));
    }

    const hour = new Date(Number.isFinite(ts) ? ts : nowMs).getHours();
    if (hour >= 6 && hour < 16) {
      shifts.morning.ordersCount += 1;
      shifts.morning.revenueBs = Number((shifts.morning.revenueBs + amountBs).toFixed(2));
    } else {
      shifts.night.ordersCount += 1;
      shifts.night.revenueBs = Number((shifts.night.revenueBs + amountBs).toFixed(2));
    }
  }

  return {
    commissionPerOrderBs: commRate,
    cashiers: Array.from(byCashier.values()).sort((a, b) => b.totalCount - a.totalCount),
    shifts,
  };
}

// ============================================================================
// BLOQUE C: DETALLES HUMANOS ANTI-IA (TIENDA REAL BOLIVIA) - IDEAS 31, 32, 38, 40, 41, 43, 44
// ============================================================================

/**
 * Idea 31: Verificador Público "¿Es cuenta oficial de Jhoel?" para evitar estafas o cuentas clonadas.
 */
function verifyOfficialJhoelAccount(queryInput = '', settings = {}) {
  const raw = String(queryInput || '').trim();
  if (!raw) {
    return {
      checked: false,
      isOfficial: false,
      message: 'Escribe un número de WhatsApp, alias/ID de Binance, titular QR o enlace de Discord para verificar.',
    };
  }

  const normalized = raw.toLowerCase().replace(/\s+/g, '');
  const digitsOnly = raw.replace(/\D/g, '');
  const officialWa = String((settings && settings.whatsappNumber) || '59174652185').replace(/\D/g, '');
  const officialWaShort = officialWa.slice(-8);

  const isOfficialPhone =
    digitsOnly.length >= 8 &&
    (digitsOnly === officialWa || digitsOnly === officialWaShort || digitsOnly === '59174652185' || digitsOnly === '74652185');
  const isOfficialBinance =
    normalized === 'xzjhoel' ||
    normalized === 'alias:xzjhoel' ||
    digitsOnly === '1054706158';
  const isOfficialQrHolder =
    raw.toLowerCase().includes('hector zelada') ||
    raw.toLowerCase().includes('zelada vera') ||
    normalized === 'jhoel';
  const isOfficialDiscord =
    raw.toLowerCase().includes('ujcudhkppb') ||
    raw.toLowerCase().includes('discord.gg/ujcudhkppb');
  const isOfficialEmail =
    normalized === 'zjosejhoel@gmail.com' ||
    normalized === 'shirleydanisebas@gmail.com';

  if (isOfficialPhone || isOfficialBinance || isOfficialQrHolder || isOfficialDiscord || isOfficialEmail) {
    return {
      checked: true,
      isOfficial: true,
      query: raw,
      message: `✅ 100% OFICIAL VERIFICADO: "${raw}" pertenece oficialmente a Caja GAMERECHARGES Bolivia (Jhoel / Hector Zelada Vera · Binance xzjhoel ID 1054706158). Puedes transferir con total seguridad.`,
    };
  }

  return {
    checked: true,
    isOfficial: false,
    query: raw,
    message: `🚨 ALERTA DE IMPOSTOR: "${raw}" NO pertenece a GAMERECHARGES ni a Jhoel. Nuestros únicos medios de cobro son QR a nombre de Hector Zelada Vera, Binance Alias xzjhoel (ID 1054706158) y WhatsApp +591 74652185.`,
  };
}

/**
 * Idea 41: Reglas de Garantía en Lenguaje Directo de Caja (como habla Jhoel por WhatsApp).
 */
function getDirectCashierWarrantyRules() {
  return [
    '💬 Trato directo conmigo (Jhoel): Si un perfil te pide código o tiene cualquier detalle, me mandas captura al WhatsApp con tu PIN de 4 dígitos y te lo soluciono personalmente.',
    '🔐 En Streaming solo te pido 2 cosas para cuidarte la garantía: 1) No cambies el correo ni la clave, y 2) Entra solo a tu perfil asignado sin tocar el PIN de los demás.',
    '⏱️ Si pagas un producto que dice "Sin Stock Hoy (ej. Netflix)", tengo máximo 48 horas para entregarte; si el proveedor se atrasa más de 48h, te devuelvo el 100% de tu plata por QR o Binance sin vueltas.',
  ];
}

/**
 * Idea 44: Resumen real de la Encuesta Rápida de 1 Clic Post-Compra guardada en database.json.
 */
function summarizePostPurchaseFeedback(orders = []) {
  let fastCount = 0; // 'al_toque'
  let goodCount = 0; // 'todo_bien'
  let slowCount = 0; // 'tardo_un_poco'

  for (const o of orders || []) {
    if (!o || !o.quickFeedback) continue;
    if (o.quickFeedback === 'al_toque') fastCount += 1;
    else if (o.quickFeedback === 'todo_bien') goodCount += 1;
    else if (o.quickFeedback === 'tardo_un_poco') slowCount += 1;
  }

  const totalVotes = fastCount + goodCount + slowCount;
  return {
    totalVotes,
    fastCount,
    goodCount,
    slowCount,
  };
}

// ============================================================================
// BLOQUE D: BÓVEDA STREAMING, PERFILES, PINS Y GARANTÍAS - IDEAS 46, 47, 48, 50, 51, 53, 54, 56, 59, 60
// ============================================================================

/**
 * Idea 46: Normaliza o crea una Cuenta Madre en la Bóveda de Streaming (`db.streamingVault`).
 * Soporta separado:
 * - 'cuenta_completa' (1 Cuenta Completa entera, ej. Spotify, YouTube, Netflix completo)
 * - '1_perfil' (1 Perfil individual aparte de cuenta completa)
 * - '2' a '7' perfiles (Pantallas / Miembros)
 */
function createStreamingVaultAccount(payload = {}) {
  const rawPlatformInput =
    payload.platform === 'otra' && payload.customPlatform
      ? payload.customPlatform
      : payload.platform || payload.serviceName || 'Spotify Premium';
  const platform = String(rawPlatformInput).trim() || 'Spotify Premium';
  const accountAlias = payload.accountAlias ? String(payload.accountAlias).trim() : '';
  const email = String(payload.email || '').trim();
  const password = String(payload.password || '').trim();
  const providerName = String(payload.providerName || 'Caja / Proveedor Oficial').trim();
  const durationDays = Math.max(1, parseInt(payload.durationDays, 10) || 30);
  const nowIso = new Date().toISOString();
  const expiresIso =
    payload.expiresAt && String(payload.expiresAt).trim()
      ? new Date(String(payload.expiresAt).trim()).toISOString()
      : new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString();

  const isNetflixPlatform = /netflix/i.test(platform);
  const adminOtpPortalUrl = payload.adminOtpPortalUrl
    ? String(payload.adminOtpPortalUrl).trim()
    : isNetflixPlatform
    ? 'https://taikhoan24h.vn'
    : '';

  const specificProfileNumber = payload.specificProfileNumber
    ? Math.min(5, Math.max(1, parseInt(payload.specificProfileNumber, 10) || 1))
    : null;

  const rawMode = String(payload.totalProfiles ?? payload.accountMode ?? '5')
    .trim()
    .toLowerCase();

  let accountMode = 'perfiles';
  let accountModeLabel = '👥 5 Perfiles';
  let totalProfiles = 5;

  if (
    rawMode === 'cuenta_completa' ||
    rawMode === 'completa' ||
    String(payload.accountMode || '').toLowerCase() === 'cuenta_completa'
  ) {
    accountMode = 'cuenta_completa';
    accountModeLabel = '👑 Cuenta Completa';
    totalProfiles = 1;
  } else if (rawMode === '1_perfil' || rawMode === '1') {
    accountMode = '1_perfil';
    const profNumTag = specificProfileNumber ? `Perfil #${specificProfileNumber}` : '1 Perfil';
    accountModeLabel = `👤 ${profNumTag} (Aparte)`;
    totalProfiles = 1;
  } else {
    totalProfiles = Math.min(5, Math.max(1, parseInt(rawMode, 10) || 5));
    if (totalProfiles === 1) {
      accountMode = '1_perfil';
      const profNumTag = specificProfileNumber ? `Perfil #${specificProfileNumber}` : '1 Perfil';
      accountModeLabel = `👤 ${profNumTag} (Aparte)`;
    } else {
      accountMode = 'perfiles';
      accountModeLabel = specificProfileNumber
        ? `👥 ${totalProfiles} Perfiles (Principal: Perfil #${specificProfileNumber})`
        : `👥 ${totalProfiles} Perfiles`;
    }
  }

  const initialAssignedNick = payload.assignedUserNick ? String(payload.assignedUserNick).trim() : null;
  const initialStatus = initialAssignedNick || payload.initialStatus === 'ocupado' ? 'ocupado' : 'libre';

  const profiles = [];
  if (accountMode === 'cuenta_completa') {
    profiles.push({
      slotNumber: 1,
      profileName: 'Cuenta Completa',
      pin: payload.pin ? String(payload.pin).trim() : 'Sin PIN',
      isFullAccount: true,
      status: initialStatus,
      assignedOrderCode: payload.assignedOrderCode || null,
      assignedUserNick: initialAssignedNick,
      assignedWhatsapp: payload.assignedWhatsapp ? String(payload.assignedWhatsapp).trim() : null,
      assignedAt: initialStatus === 'ocupado' ? nowIso : null,
    });
  } else if (accountMode === '1_perfil') {
    const slotNum = specificProfileNumber || 1;
    profiles.push({
      slotNumber: slotNum,
      profileName: `Perfil ${slotNum}`,
      pin: payload.pin ? String(payload.pin).trim() : 'Sin PIN',
      isFullAccount: false,
      status: initialStatus,
      assignedOrderCode: payload.assignedOrderCode || null,
      assignedUserNick: initialAssignedNick,
      assignedWhatsapp: payload.assignedWhatsapp ? String(payload.assignedWhatsapp).trim() : null,
      assignedAt: initialStatus === 'ocupado' ? nowIso : null,
    });
  } else {
    for (let i = 1; i <= totalProfiles; i += 1) {
      const targetSlot = specificProfileNumber || 1;
      const slotOccupied = i === targetSlot && initialStatus === 'ocupado';
      profiles.push({
        slotNumber: i,
        profileName: `Perfil ${i}`,
        pin: payload.pin && totalProfiles === 1 ? String(payload.pin).trim() : 'Sin PIN',
        isFullAccount: false,
        status: slotOccupied ? 'ocupado' : 'libre',
        assignedOrderCode: slotOccupied ? payload.assignedOrderCode || null : null,
        assignedUserNick: slotOccupied ? initialAssignedNick : null,
        assignedWhatsapp: slotOccupied && payload.assignedWhatsapp ? String(payload.assignedWhatsapp).trim() : null,
        assignedAt: slotOccupied ? nowIso : null,
      });
    }
  }

  const parsedCost =
    payload.costBs !== undefined && payload.costBs !== null && String(payload.costBs).trim() !== ''
      ? Number(String(payload.costBs).replace(',', '.'))
      : /spotify/i.test(platform)
      ? 47.46
      : /netflix/i.test(platform)
      ? 67.86
      : /youtube/i.test(platform)
      ? 24.6
      : 35.0;
  const costBs = Number(Math.max(0, Number.isFinite(parsedCost) ? parsedCost : 0).toFixed(2));

  const parsedSale =
    payload.salePriceBs !== undefined && payload.salePriceBs !== null && String(payload.salePriceBs).trim() !== ''
      ? Number(String(payload.salePriceBs).replace(',', '.'))
      : /spotify/i.test(platform)
      ? 50.0
      : /netflix/i.test(platform)
      ? 144.0
      : /youtube/i.test(platform)
      ? 150.0
      : 45.0;
  const defaultSalePriceBs = Number(Math.max(0, Number.isFinite(parsedSale) ? parsedSale : 50.0).toFixed(2));

  for (const p of profiles) {
    if (p) {
      if (!p.salePriceBs) {
        p.salePriceBs = defaultSalePriceBs;
      }
      if (p.costBs === undefined || p.costBs === null) {
        p.costBs = costBs;
      }
    }
  }

  const rawProviderWarrantyDays = parseInt(payload.providerWarrantyDays, 10);
  const providerWarrantyDays =
    Number.isFinite(rawProviderWarrantyDays) && rawProviderWarrantyDays > 0
      ? rawProviderWarrantyDays
      : durationDays >= 300
      ? 365
      : 30;
  const purchasedFromProviderAt = payload.purchasedFromProviderAt || payload.createdAt || nowIso;

  return {
    id: payload.id || `vault-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    platform,
    serviceName: platform,
    accountAlias,
    specificProfileNumber,
    adminOtpPortalUrl,
    costBs,
    defaultSalePriceBs,
    salePriceBs: defaultSalePriceBs,
    email,
    password,
    providerName,
    providerWarrantyDays,
    purchasedFromProviderAt,
    accountMode,
    accountModeLabel,
    totalProfiles,
    durationDays,
    createdAt: payload.createdAt || nowIso,
    expiresAt: expiresIso,
    profiles,
    slots: profiles,
  };
}

/**
 * Idea 47: Devuelve todos los perfiles o cuentas completas libres en la Bóveda de Streaming listos para asignar en 1 clic.
 * IMPORTANTE: Jamás incluye `adminOtpPortalUrl` en `formattedCredentials` porque ese portal es exclusivo para Admins.
 */
function getAvailableVaultProfiles(streamingVault = []) {
  const available = [];
  for (const acc of streamingVault || []) {
    if (!acc || !Array.isArray(acc.profiles)) continue;
    const platName = acc.platform || acc.serviceName || 'Streaming';
    const isSpotifyPlat = /spotify|youtube|canva|capcut|chatgpt|office|autodesk/i.test(platName);
    const isNetflixPlat = /netflix/i.test(platName);
    const aliasTag = acc.accountAlias ? ` (${acc.accountAlias})` : '';
    const accCostBs = Number(
      (acc.costBs !== undefined && Number(acc.costBs) > 0
        ? Number(acc.costBs)
        : isSpotifyPlat
        ? 47.46
        : isNetflixPlat
        ? 67.86
        : 35.0
      ).toFixed(2)
    );
    const accDefaultSaleBs = Number(
      (acc.defaultSalePriceBs !== undefined && Number(acc.defaultSalePriceBs) > 0
        ? Number(acc.defaultSalePriceBs)
        : isSpotifyPlat
        ? 50.0
        : isNetflixPlat
        ? 144.0
        : 45.0
      ).toFixed(2)
    );

    for (const prof of acc.profiles) {
      if (prof && prof.status === 'libre') {
        const isFull =
          isSpotifyPlat ||
          acc.accountMode === 'cuenta_completa' ||
          prof.isFullAccount ||
          prof.profileName === 'Cuenta Completa';
        const modeTag = isFull
          ? '👑 Cuenta Completa'
          : acc.accountMode === '1_perfil' || acc.totalProfiles === 1
          ? `👤 ${prof.profileName || `Perfil ${prof.slotNumber}`}`
          : `👥 ${prof.profileName || `Perfil ${prof.slotNumber}`}`;
        const hasPin = !isFull && prof.pin && prof.pin !== 'Sin PIN';
        const formattedCredentials = isFull
          ? `Correo: ${acc.email} | Contraseña: ${acc.password} | Modalidad: Cuenta Completa (${platName})`
          : `Correo: ${acc.email} | Contraseña: ${acc.password} | Perfil: ${prof.profileName || `Perfil ${prof.slotNumber}`}${hasPin ? ` | PIN: ${prof.pin}` : ''}`;

        const slotSalePriceBs = Number(
          (prof.salePriceBs && Number(prof.salePriceBs) > 0
            ? Number(prof.salePriceBs)
            : isFull && isNetflixPlat && Number(acc.totalProfiles) >= 5
            ? 600.0
            : accDefaultSaleBs
          ).toFixed(2)
        );
        const totalSlots = Math.max(1, Number(acc.totalProfiles || acc.profiles.length || 1));
        const slotCostBs = Number(
          (isFull || totalSlots === 1 ? accCostBs : accCostBs / totalSlots).toFixed(2)
        );

        available.push({
          vaultId: acc.id,
          platform: platName,
          accountAlias: acc.accountAlias || '',
          email: acc.email,
          password: acc.password,
          providerName: acc.providerName,
          accountMode: isFull ? 'cuenta_completa' : acc.accountMode || 'perfiles',
          isFullAccount: isFull,
          modalityLabel: isFull ? 'Cuenta Completa' : prof.profileName || `Perfil ${prof.slotNumber}`,
          slotNumber: prof.slotNumber,
          profileName: isFull ? 'Cuenta Completa' : prof.profileName,
          pin: prof.pin,
          salePriceBs: slotSalePriceBs,
          costBs: slotCostBs,
          accountTotalCostBs: accCostBs,
          formattedCredentials,
          label: `${platName}${aliasTag} · ${acc.email} → ${modeTag}${hasPin ? ` (PIN ${prof.pin})` : ''} [Venta: ${slotSalePriceBs} Bs | Costo: ${slotCostBs} Bs]`,
        });
      }
    }
  }
  return available;
}

/**
 * Idea 60: Buscador Rápido "¿De quién es este correo?" en la Bóveda y en los Pedidos.
 */
function searchVaultAndOrdersByEmail(streamingVault = [], orders = [], query = '') {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return { vaultMatches: [], orderMatches: [] };

  const vaultMatches = (streamingVault || []).filter((acc) => {
    const em = String(acc.email || '').toLowerCase();
    const plat = String(acc.platform || '').toLowerCase();
    const hasAssignedClient = (acc.profiles || []).some(
      (p) =>
        String(p.assignedUserNick || '').toLowerCase().includes(q) ||
        String(p.assignedOrderCode || '').toLowerCase().includes(q)
    );
    return em.includes(q) || plat.includes(q) || hasAssignedClient;
  });

  const orderMatches = (orders || []).filter((o) => {
    const creds = String(o.deliveredCredentials || '').toLowerCase();
    const em = String(o.userEmail || '').toLowerCase();
    const nick = String(o.userNick || '').toLowerCase();
    return creds.includes(q) || em.includes(q) || nick.includes(q);
  });

  return { vaultMatches, orderMatches };
}

/**
 * Idea 56: Determina la etiqueta clara de "Tipo de Entrega" para cada paquete.
 */
function resolvePackageDeliveryTypeLabel(product = {}, pkg = {}) {
  if (pkg && pkg.deliveryTypeLabel) return pkg.deliveryTypeLabel;
  const section = String(product.section || 'games').toLowerCase();
  const pkgName = String(pkg.name || '').toLowerCase();

  if (section === 'streaming') {
    if (pkgName.includes('completa') || pkgName.includes('5 perfiles') || pkgName.includes('4 perfiles')) {
      return '👑 Cuenta Completa (Todos los Perfiles)';
    }
    if (pkgName.includes('tu correo') || pkgName.includes('propio correo') || pkgName.includes('renovación')) {
      return '📧 Activación en tu Propio Correo';
    }
    return '🔐 1 Perfil Privado con PIN Propio';
  }
  if (section === 'software') {
    if (pkgName.includes('correo') || pkgName.includes('invitación')) {
      return '📧 Activación directa en tu Correo';
    }
    return '🔑 Licencia / Credencial Original Verificada';
  }
  if (section === 'giftcards') {
    return '🎟️ Código PIN Digital Original (Raspa y Revela)';
  }
  if (section === 'account_recharge') {
    return '🛡️ Recarga por Acceso Seguro (Con cierre de sesión)';
  }
  if (section === 'services') {
    return '🌐 Proyecto Web a Medida con Jhoel';
  }
  return '⚡ Recarga Directa por ID de Jugador (Sin pedir clave)';
}

/**
 * Ideas 48, 50 y 54: Calcula el semáforo de vigencia para el Perfil del Cliente (`/perfil`),
 * bloquea la visibilidad de la clave si la suscripción ya venció (Idea 54) y genera el link para renovar el mismo perfil (Idea 50).
 */
function formatOrderCredentialsForCustomerProfile(order = {}, adminPhone = '59174652185', nowMs = Date.now()) {
  const warranty = calculateOrderWarrantyStatus(order, nowMs);
  const elapsedDays = Math.max(0, warranty.totalDays - warranty.daysLeft);
  const isExpired = warranty.hasWarranty && warranty.daysLeft <= 0;
  const cleanPhone = String(adminPhone || '59174652185').replace(/\D/g, '');
  const renewMsg = `¡Hola Jhoel bro! Quiero *renovar mi mismo perfil/cuenta* del pedido *${order.code || '#GR'}* (${order.gameName || ''} - ${order.packageName || ''}) para mantener mi historial y mi PIN. ¿Te paso el pago por QR o Binance?`;

  return {
    hasWarranty: warranty.hasWarranty,
    totalDays: warranty.totalDays,
    daysLeft: warranty.daysLeft,
    elapsedDays,
    percentElapsed: warranty.totalDays > 0 ? Math.min(100, Math.round((elapsedDays / warranty.totalDays) * 100)) : 0,
    percentLeft: warranty.percentLeft,
    isExpired,
    progressLabel: `Día ${elapsedDays} de ${warranty.totalDays} (Te quedan ${warranty.daysLeft} días de garantía activa)`,
    // Idea 54: Si la cuenta ya venció, ocultar las credenciales y pedir renovación
    visibleCredentials: isExpired
      ? '🔒 Suscripción vencida — Renueva tu mismo perfil con Jhoel para reactivar tu clave sin perder tu historial.'
      : order.deliveredCredentials || '',
    renewSameProfileWhatsappUrl: `https://wa.me/${cleanPhone}?text=${encodeURIComponent(renewMsg)}`,
  };
}

// ============================================================================
// BLOQUE E: RECARGAS DE JUEGOS, VALIDACIÓN DE UID Y OPTIMIZADOR DE DIAMANTES - IDEAS 61, 62, 64, 66, 67, 69, 70
// ============================================================================

/**
 * Idea 62: Valida el formato del UID de jugador según el juego antes de pagar.
 */
function validateGamePlayerIdFormat(gameSlug = '', playerIdInput = '') {
  const slug = String(gameSlug || '').toLowerCase();
  const raw = String(playerIdInput || '').trim();
  if (!raw) {
    return { valid: false, warning: 'Ingresa tu ID de Jugador o cuenta de destino.' };
  }

  const numericOnlyGames = ['free-fire', 'mobile-legends', 'pubg-mobile', 'honor-of-kings', 'genshin-impact', 'blood-strike'];
  const isNumericGame = numericOnlyGames.some((g) => slug.includes(g));

  if (isNumericGame && raw.includes('@')) {
    return {
      valid: false,
      warning: '⚠️ Pusiste un correo electrónico, pero este juego se recarga únicamente con tu ID numérico de Jugador (UID de números).',
    };
  }

  if (slug.includes('free-fire')) {
    const digits = raw.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 13) {
      return {
        valid: false,
        warning: '⚠️ El ID de Free Fire debe contener entre 8 y 12 números (Ejemplo: 1948291042).',
      };
    }
  }

  if ((slug.includes('clash') || slug.includes('brawl')) && !raw.startsWith('#') && raw.length < 5) {
    return {
      valid: false,
      warning: '⚠️ Tu etiqueta de jugador de Supercell empieza con # (Ejemplo: #2PP89J0L).',
    };
  }

  return {
    valid: true,
    warning: null,
  };
}

/**
 * Idea 67: Guía "¿Dónde encuentro mi ID de Jugador?" según el juego.
 */
function getGameUidLocationGuide(gameSlug = '') {
  const slug = String(gameSlug || '').toLowerCase();
  if (slug.includes('free-fire')) {
    return '📍 En Free Fire: Toca tu avatar arriba a la izquierda → Tu UID numérico de 8 a 12 dígitos aparece debajo de tu Nick (puedes copiarlo con el ícono de doble hoja).';
  }
  if (slug.includes('mobile-legends')) {
    return '📍 En Mobile Legends: Toca tu avatar arriba a la izquierda → Copia tu ID de Jugador y el Zone ID entre paréntesis, ej: 12345678 (1234).';
  }
  if (slug.includes('clash') || slug.includes('brawl')) {
    return '📍 En Clash Royale / Brawl Stars: Toca tu nombre de perfil arriba a la izquierda → Copia tu Player Tag que empieza con # (ej. #8QUV92L).';
  }
  if (slug.includes('roblox')) {
    return '📍 En Roblox: Ingresa tu nombre de usuario exacto (Username con el que inicias sesión, no el apodo visible) o elige un PIN de Gift Card.';
  }
  if (slug.includes('pubg') || slug.includes('honor') || slug.includes('genshin')) {
    return '📍 Abre tu perfil dentro del juego y copia tu UID numérico que aparece en la esquina de tu tarjeta de jugador.';
  }
  return '📍 Ingresa tu correo, número de WhatsApp o ID de cuenta donde Jhoel te entregará el producto.';
}

/**
 * Idea 64: Calculadora de "¿Cuántos Diamantes necesito para este evento?"
 * Encuentra la combinación de paquetes reales más económica en Bs para alcanzar una meta de diamantes/monedas.
 */
function calculateDiamondEventOptimizer(packages = [], targetUnits = 1000, exchangeRate = 12.3) {
  const target = Math.max(1, parseInt(targetUnits, 10) || 0);
  const rate = Number(exchangeRate) > 0 ? Number(exchangeRate) : 12.3;

  // Extraer la cantidad numérica del nombre del paquete (ej. "1,060 Diamantes (+106 bono)" -> 1060)
  const parsedPkgs = [];
  for (const pk of packages || []) {
    if (!pk || pk.type === 'pass') continue;
    const rawName = String(pk.name || '').replace(/\./g, '').replace(/,/g, '');
    const match = rawName.match(/(\d+)/);
    const units = match ? parseInt(match[1], 10) : 0;
    const priceBs = Number(pk.priceBs || pk.price || 0);
    if (units > 0 && priceBs > 0) {
      parsedPkgs.push({
        id: pk.id,
        name: pk.name,
        units,
        priceBs,
      });
    }
  }

  if (parsedPkgs.length === 0) {
    return {
      found: false,
      targetUnits: target,
      totalUnits: 0,
      totalPriceBs: 0,
      totalPriceUsd: 0,
      items: [],
    };
  }

  // Ordenar de mayor a menor cantidad de unidades
  parsedPkgs.sort((a, b) => b.units - a.units);

  // Evaluar combinación voraz + ajuste con el paquete más pequeño para no pasarse de más
  let bestCombo = null;

  // Opción 1: Un solo paquete que cubra la meta si existe
  for (const pk of parsedPkgs) {
    if (pk.units >= target) {
      if (!bestCombo || pk.priceBs < bestCombo.totalPriceBs) {
        bestCombo = {
          totalUnits: pk.units,
          totalPriceBs: pk.priceBs,
          items: [{ ...pk, count: 1, subtotalBs: pk.priceBs }],
        };
      }
    }
  }

  // Opción 2: Combinación constructiva de paquetes grandes + pequeños
  let rem = target;
  const comboMap = new Map();
  let accUnits = 0;
  let accBs = 0;

  for (let i = 0; i < parsedPkgs.length; i += 1) {
    const pk = parsedPkgs[i];
    const isSmallest = i === parsedPkgs.length - 1;
    if (rem <= 0) break;

    const count = isSmallest ? Math.ceil(rem / pk.units) : Math.floor(rem / pk.units);
    if (count > 0) {
      comboMap.set(pk.id, {
        ...pk,
        count,
        subtotalBs: Number((count * pk.priceBs).toFixed(2)),
      });
      accUnits += count * pk.units;
      accBs = Number((accBs + count * pk.priceBs).toFixed(2));
      rem -= count * pk.units;
    }
  }

  if (accUnits >= target && (!bestCombo || accBs <= bestCombo.totalPriceBs)) {
    bestCombo = {
      totalUnits: accUnits,
      totalPriceBs: accBs,
      items: Array.from(comboMap.values()),
    };
  }

  if (!bestCombo) {
    return {
      found: false,
      targetUnits: target,
      totalUnits: 0,
      totalPriceBs: 0,
      totalPriceUsd: 0,
      items: [],
    };
  }

  return {
    found: true,
    targetUnits: target,
    totalUnits: bestCombo.totalUnits,
    extraUnits: Math.max(0, bestCombo.totalUnits - target),
    totalPriceBs: Number(bestCombo.totalPriceBs.toFixed(2)),
    totalPriceUsd: Number((bestCombo.totalPriceBs / rate).toFixed(2)),
    items: bestCombo.items,
  };
}

/**
 * Idea 69: Cuenta cuántas recargas reales se han entregado a un mismo ID de jugador.
 */
function countPlayerIdRecharges(orders = [], playerId = '') {
  const clean = String(playerId || '').trim().toLowerCase();
  if (!clean) return 0;
  return (orders || []).filter(
    (o) =>
      o &&
      o.status === 'entregado' &&
      String(o.playerId || '').trim().toLowerCase().includes(clean)
  ).length;
}

// ============================================================================
// BLOQUE F: GESTOR MANUAL DE VENCIMIENTOS (VENTAS POR WHATSAPP / EXTERNAS)
// - Ciclos: Mensual (30d), Anual (365d), Por 2 Años (730d)
// - Estado de pago: 'pagado' (Ya se hizo el pago) | 'pendiente' (Aún falta pagar)
// - Aviso 4 días antes al Webhook de Pedidos de Discord
// - Si no va a renovar: Cancelar y pasar a 'libre' para otro usuario
// ============================================================================

const RENEWAL_CYCLE_MAP = {
  mensual: { key: 'mensual', days: 30, label: 'Mensual (1 Mes)' },
  trimestral: { key: 'trimestral', days: 90, label: 'Trimestral (3 Meses)' },
  semestral: { key: 'semestral', days: 180, label: 'Semestral (6 Meses)' },
  anual: { key: 'anual', days: 365, label: 'Anual (1 Año)' },
  dos_anos: { key: 'dos_anos', days: 730, label: 'Por 2 Años (24 Meses)' },
};

function resolveRenewalCycle(cycleInput = 'mensual') {
  const clean = String(cycleInput || 'mensual').trim().toLowerCase();
  if (clean === 'trimestral' || clean === '3_meses' || clean === '3m') {
    return RENEWAL_CYCLE_MAP.trimestral;
  }
  if (clean === 'semestral' || clean === '6_meses' || clean === '6m') {
    return RENEWAL_CYCLE_MAP.semestral;
  }
  if (clean === 'anual' || clean === '1_ano' || clean === 'anual_1' || clean === '12_meses') {
    return RENEWAL_CYCLE_MAP.anual;
  }
  if (clean === 'dos_anos' || clean === '2_anos' || clean === 'bianual') {
    return RENEWAL_CYCLE_MAP.dos_anos;
  }
  return RENEWAL_CYCLE_MAP.mensual;
}

/**
 * Formatea una fecha a D/M/YYYY (ej. 4/12/2026) usando UTC mediodía para evitar desfases de zona horaria.
 */
function formatDateDmy(dateOrIso) {
  if (!dateOrIso) return '';
  const str = String(dateOrIso).trim();
  const ymdMatch = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (ymdMatch) {
    const year = parseInt(ymdMatch[1], 10);
    const month = parseInt(ymdMatch[2], 10);
    const day = parseInt(ymdMatch[3], 10);
    return `${day}/${month}/${year}`;
  }
  const dmyMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (dmyMatch) {
    const day = parseInt(dmyMatch[1], 10);
    const month = parseInt(dmyMatch[2], 10);
    const year = parseInt(dmyMatch[3], 10);
    return `${day}/${month}/${year}`;
  }
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return str;
  return `${d.getUTCDate()}/${d.getUTCMonth() + 1}/${d.getUTCFullYear()}`;
}

/**
 * Convierte cualquier entrada de fecha ('2026-12-04', '4/12/2026' o ISO) a ISO string (UTC 12:00:00).
 */
function parseExpirationDateInput(dateInput, fallbackNowMs = Date.now(), cycleDays = 30) {
  const raw = String(dateInput || '').trim();
  if (raw) {
    const ymdMatch = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (ymdMatch) {
      const y = parseInt(ymdMatch[1], 10);
      const m = parseInt(ymdMatch[2], 10) - 1;
      const d = parseInt(ymdMatch[3], 10);
      const dt = new Date(Date.UTC(y, m, d, 12, 0, 0));
      if (!Number.isNaN(dt.getTime())) return dt.toISOString();
    }
    const dmyMatch = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (dmyMatch) {
      const d = parseInt(dmyMatch[1], 10);
      const m = parseInt(dmyMatch[2], 10) - 1;
      const y = parseInt(dmyMatch[3], 10);
      const dt = new Date(Date.UTC(y, m, d, 12, 0, 0));
      if (!Number.isNaN(dt.getTime())) return dt.toISOString();
    }
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  return new Date(fallbackNowMs + cycleDays * 24 * 60 * 60 * 1000).toISOString();
}

/**
 * Crea un registro manual de vencimiento (para ventas por WhatsApp o externas),
 * incluyendo precio de venta (`salePriceBs`) y costo de compra (`costBs`).
 */
function createManualRenewalEntry(payload = {}, nowMs = Date.now()) {
  const cycle = resolveRenewalCycle(payload.billingCycle);
  const customerName = String(payload.customerName || 'Cliente WhatsApp').trim() || 'Cliente WhatsApp';
  const whatsapp = String(payload.whatsapp || '').replace(/[^\d+]/g, '').trim();
  const productName = String(payload.productName || 'Spotify Premium').trim() || 'Spotify Premium';
  const accountDetails = String(payload.accountDetails || '').trim();
  const paymentStatus = String(payload.paymentStatus || 'pagado').trim().toLowerCase() === 'pendiente'
    ? 'pendiente'
    : 'pagado';
  const expiresAt = parseExpirationDateInput(payload.expiresAtDate || payload.expiresAt, nowMs, cycle.days);
  const vaultId = payload.vaultId ? String(payload.vaultId).trim() : null;
  const slotNumber = payload.slotNumber ? Number(payload.slotNumber) : null;
  const profilesCount = Math.max(
    1,
    Math.floor(Number(payload.profilesCount || payload.profilesSold || 1) || 1)
  );

  // Método de cobro del cliente (QR/Yape, Efectivo, Binance USDT o Saldo Web)
  const customerPay = resolveCommissionPaymentMethod(payload.customerPaymentMethod || payload.paymentMethod || 'qr_yape');

  // Registro de quién vendió esta cuenta (Venta directa Jhoel vs Personal de Caja vs Revendedor)
  const rawSoldBy = String(payload.soldByType || '').trim().toLowerCase();
  const resellerName = String(payload.resellerName || payload.staffName || '').trim();
  const soldByType =
    rawSoldBy === 'personal'
      ? 'personal'
      : rawSoldBy === 'revendedor' || (Boolean(resellerName) && !/jhoel/i.test(resellerName))
      ? 'revendedor'
      : 'directo';
  const parsedResellerComm = Number(
    String(payload.resellerCommissionBs ?? payload.commissionBs ?? '0').replace(',', '.')
  );
  const resellerCommissionBs =
    soldByType !== 'directo' && Number.isFinite(parsedResellerComm) && parsedResellerComm > 0
      ? Number(parsedResellerComm.toFixed(2))
      : 0;

  const isNetflix = /netflix/i.test(productName);
  const isSpotify = /spotify/i.test(productName);
  const isFullAccountService =
    /spotify|youtube|canva|capcut|chatgpt|office|autodesk/i.test(productName) ||
    /cuenta[_\s-]*completa/i.test(String(payload.accountModality || ''));
  const rawModality = String(payload.accountModality || '').trim();
  const normalizedRawModality =
    /cuenta[_\s-]*completa/i.test(rawModality) ? 'Cuenta Completa' : rawModality;
  const accountModality =
    normalizedRawModality && normalizedRawModality.toLowerCase() !== 'perfiles'
      ? normalizedRawModality
      : isFullAccountService
      ? 'Cuenta Completa'
      : `${profilesCount} Perfil(es)`;

  const defaultUnitSale = isNetflix ? 144.0 : isSpotify ? 50.0 : 45.0;
  const defaultUnitCost = isNetflix ? 67.86 : isSpotify ? 47.46 : 35.0;

  // Regla de Jhoel: en Netflix Anual (144 Bs), 5 perfiles (Cuenta Completa) se da a 600 Bs
  const calcDefaultMultiSale = () => {
    if (isNetflix && defaultUnitSale === 144) {
      if (profilesCount === 5) return 600.0;
      if (profilesCount > 5) {
        return Number((Math.floor(profilesCount / 5) * 600 + (profilesCount % 5) * 144).toFixed(2));
      }
    }
    return Number((defaultUnitSale * profilesCount).toFixed(2));
  };

  const rawSale =
    payload.salePriceBs !== undefined && payload.salePriceBs !== null && String(payload.salePriceBs).trim() !== ''
      ? Number(String(payload.salePriceBs).replace(',', '.'))
      : calcDefaultMultiSale();
  const rawCost =
    payload.costBs !== undefined && payload.costBs !== null && String(payload.costBs).trim() !== ''
      ? Number(String(payload.costBs).replace(',', '.'))
      : Number((defaultUnitCost * (isNetflix && profilesCount === 5 ? 1 : profilesCount)).toFixed(2));

  const salePriceBs = Number(Math.max(0, Number.isFinite(rawSale) ? rawSale : 50.0).toFixed(2));
  const costBs = Number(Math.max(0, Number.isFinite(rawCost) ? rawCost : 47.46).toFixed(2));

  let resolvedProductName = productName;
  if (isFullAccountService && normalizedRawModality && !productName.toLowerCase().includes(normalizedRawModality.toLowerCase())) {
    if (normalizedRawModality !== 'Cuenta Completa' || !/cuenta completa/i.test(accountDetails)) {
      resolvedProductName = normalizedRawModality === 'Cuenta Completa' ? productName : `${productName} (${normalizedRawModality})`;
    }
  } else if (profilesCount > 1 && !/\d+\s*perfil/i.test(productName) && !isFullAccountService) {
    resolvedProductName = `${productName} (${profilesCount === 5 && isNetflix ? 'Cuenta Completa · 5 Perfiles' : `${profilesCount} Perfiles`})`;
  }

  let resolvedAccountDetails = accountDetails;
  if (isFullAccountService && !/cuenta completa|plan d[uú]o|plan familiar/i.test(resolvedAccountDetails)) {
    resolvedAccountDetails = resolvedAccountDetails
      ? `${resolvedAccountDetails} | Modalidad: ${accountModality}`
      : `Modalidad: ${accountModality} (${productName})`;
  }

  return {
    id: payload.id || `ren-${nowMs}-${Math.floor(Math.random() * 1000)}`,
    customerName,
    whatsapp,
    productName: resolvedProductName,
    profilesCount,
    profilesSold: profilesCount,
    isFullAccount: isFullAccountService,
    accountModality,
    accountDetails: resolvedAccountDetails,
    vaultId,
    slotNumber,
    salePriceBs,
    costBs,
    customerPaymentMethod: customerPay.key,
    customerPaymentMethodLabel: customerPay.label,
    soldByType,
    resellerName:
      soldByType === 'personal'
        ? resellerName || 'Personal Caja'
        : soldByType === 'revendedor'
        ? resellerName || 'Revendedor WhatsApp'
        : null,
    resellerCommissionBs,
    billingCycle: cycle.key,
    billingCycleLabel: cycle.label,
    durationDays: cycle.days,
    paymentStatus, // 'pagado' | 'pendiente'
    status: payload.status === 'libre' ? 'libre' : 'activo', // 'activo' | 'libre'
    createdAt: new Date(nowMs).toISOString(),
    expiresAt,
    lastDiscordAlertExpiry: null,
  };
}

/**
 * Enriquece un registro de vencimiento manual con días restantes, etiquetas, link de WhatsApp,
 * precio de venta/compra, método de cobro, vendedor/revendedor y detección de <= 4 días.
 */
function enrichManualRenewalItem(item = {}, nowMs = Date.now()) {
  const cycle = resolveRenewalCycle(item.billingCycle);
  const isFree = item.status === 'libre';
  const expMs = item.expiresAt ? new Date(item.expiresAt).getTime() : nowMs;
  const diffDays = Number.isNaN(expMs) ? 0 : Math.ceil((expMs - nowMs) / (24 * 60 * 60 * 1000));
  const daysLeft = isFree ? 0 : diffDays;
  const expiresAtDisplay = formatDateDmy(item.expiresAt);
  const expiresAtInputDate = item.expiresAt ? String(item.expiresAt).slice(0, 10) : '';
  const paymentStatus = item.paymentStatus === 'pendiente' ? 'pendiente' : 'pagado';
  const paymentStatusLabel = paymentStatus === 'pagado' ? '✅ Ya se hizo el pago' : '⏳ Aún falta pagar';

  const customerPay = resolveCommissionPaymentMethod(item.customerPaymentMethod || item.paymentMethod || 'qr_yape');
  const soldByType =
    item.soldByType === 'personal'
      ? 'personal'
      : item.soldByType === 'revendedor' || Boolean(item.resellerName)
      ? 'revendedor'
      : 'directo';
  const soldByLabel =
    soldByType === 'personal'
      ? `👩‍💻 Personal: ${item.resellerName || 'Caja'}${item.resellerCommissionBs > 0 ? ` (${Number(item.resellerCommissionBs).toFixed(2)} Bs com.)` : ''}`
      : soldByType === 'revendedor'
      ? `🤝 Revendedor: ${item.resellerName || 'WhatsApp'}${item.resellerCommissionBs > 0 ? ` (${Number(item.resellerCommissionBs).toFixed(2)} Bs com.)` : ''}`
      : '⚡ Venta Directa (Jhoel)';

  const isNetflix = /netflix/i.test(item.productName || '');
  const isSpotify = /spotify/i.test(item.productName || '');
  const isFullAccount =
    Boolean(item.isFullAccount) ||
    /spotify|youtube|canva|capcut|chatgpt|office|autodesk/i.test(item.productName || '') ||
    /cuenta[_\s-]*completa/i.test(String(item.accountModality || ''));
  const profilesSold = Math.max(1, Number(item.profilesCount || item.profilesSold || 1) || 1);
  const modalityBadgeText = isFullAccount
    ? `👑 ${item.accountModality && !/perfil/i.test(item.accountModality) ? item.accountModality : 'Cuenta Completa'}`
    : profilesSold > 1
    ? `👥 ${profilesSold} Perfiles`
    : '👤 1 Perfil';

  const salePriceBs = Number(
    (item.salePriceBs !== undefined && Number(item.salePriceBs) >= 0
      ? Number(item.salePriceBs)
      : isNetflix
      ? 144.0
      : isSpotify
      ? 50.0
      : 45.0
    ).toFixed(2)
  );
  const costBs = Number(
    (item.costBs !== undefined && Number(item.costBs) >= 0
      ? Number(item.costBs)
      : isNetflix
      ? 67.86
      : isSpotify
      ? 47.46
      : 35.0
    ).toFixed(2)
  );
  const netProfitBs = Number((salePriceBs - costBs - Number(item.resellerCommissionBs || 0)).toFixed(2));

  const isExpiringWithin4Days = !isFree && daysLeft <= 4;
  const isExpired = !isFree && daysLeft < 0;
  const shouldSendAutoDiscordAlert =
    !isFree &&
    daysLeft <= 4 &&
    daysLeft >= -1 &&
    item.lastDiscordAlertExpiry !== item.expiresAt;

  const cleanPhone = String(item.whatsapp || '').replace(/\D/g, '');
  const waPhone = cleanPhone
    ? cleanPhone.startsWith('591') || cleanPhone.length > 8
      ? cleanPhone
      : `591${cleanPhone}`
    : '';

  const paymentPhrase =
    paymentStatus === 'pendiente'
      ? 'Recuerda que aún está pendiente confirmar el pago para mantener activo tu servicio.'
      : 'Si deseas renovar por otro periodo, avísame para mantener tu misma cuenta/perfil sin cortes.';

  const waMessage = `¡Hola *${item.customerName || 'bro'}*! 👋 Te escribe *Jhoel de GAMERECHARGES*.\n\nTe aviso que tu suscripción de *${item.productName || 'Streaming'}* (${cycle.label}) vence el *${expiresAtDisplay}* (${daysLeft <= 0 ? 'vence hoy' : `faltan ${daysLeft} día(s)`}).\n\n${paymentPhrase} ¿Lo renovamos? ⚡`;

  const deliveryInfo = buildCustomerCredentialsDeliveryMessage({
    customerName: item.customerName,
    whatsapp: item.whatsapp,
    productName: item.productName,
    accountDetails: item.accountDetails,
    isFullAccount,
    modalityBadgeText,
    slotNumber: item.slotNumber,
    billingCycleLabel: cycle.label,
    expiresAtDisplay,
  });

  const warrantyStatus = String(item.warrantyStatus || 'activa').trim();
  const warrantyNoticeMessage = [
    `¡Hola *${item.customerName || 'bro'}*! 👋 Te escribe *Jhoel de GAMERECHARGES*.`,
    '',
    `Te comento que hubo una caída/baneo general en el lote de *${item.productName || 'YouTube Premium'}*, pero tu *Garantía Oficial* está 100% activa 🛡️.`,
    'Ya hablé con el proveedor y estoy gestionando tu cuenta de reemplazo sin ningún costo adicional para pasarte tus nuevos datos de acceso en cuanto me los entreguen. ¡Gracias por tu paciencia! ⚡',
  ].join('\n');
  const whatsappWarrantyNoticeUrl = waPhone
    ? `https://wa.me/${waPhone}?text=${encodeURIComponent(warrantyNoticeMessage)}`
    : `https://wa.me/?text=${encodeURIComponent(warrantyNoticeMessage)}`;

  const warrantyReplacementMessage = [
    `¡Hola *${item.customerName || 'bro'}*! 👋 Aquí tienes tu nueva cuenta de *${item.productName || 'YouTube Premium'}* actualizada por *Garantía Oficial* en *GAMERECHARGES* (se mantiene tu vigencia hasta el *${expiresAtDisplay}* sin costo extra):`,
    '',
    deliveryInfo.email ? `📧 *Nuevo Correo:* ${deliveryInfo.email}` : '',
    deliveryInfo.password ? `🔑 *Nueva Contraseña:* ${deliveryInfo.password}` : '',
    `🎯 *Modalidad:* ${deliveryInfo.modalityText}`,
    `📅 *Vigencia:* ${cycle.label} · Vence: ${expiresAtDisplay}`,
    '',
    '🛡️ *Garantía activa:* Cualquier consulta me escribes por aquí. ¡Gracias por tu confianza! ⚡',
  ]
    .filter(Boolean)
    .join('\n');
  const whatsappWarrantyReplacementUrl = waPhone
    ? `https://wa.me/${waPhone}?text=${encodeURIComponent(warrantyReplacementMessage)}`
    : `https://wa.me/?text=${encodeURIComponent(warrantyReplacementMessage)}`;

  return {
    ...item,
    profilesCount: profilesSold,
    profilesSold,
    isFullAccount,
    modalityBadgeText,
    salePriceBs,
    costBs,
    netProfitBs,
    customerPaymentMethod: customerPay.key,
    customerPaymentMethodLabel: customerPay.label,
    soldByType,
    soldByLabel,
    soldByBadgeText: soldByLabel,
    billingCycle: cycle.key,
    billingCycleLabel: cycle.label,
    durationDays: cycle.days,
    paymentStatus,
    paymentStatusLabel,
    daysLeft,
    expiresAtDisplay,
    expiresAtInputDate,
    isFreeForOtherUser: isFree,
    isExpiringWithin4Days,
    isExpired,
    shouldSendAutoDiscordAlert,
    whatsappReminderUrl: waPhone ? `https://wa.me/${waPhone}?text=${encodeURIComponent(waMessage)}` : null,
    customerDeliveryMessage: deliveryInfo.message,
    whatsappDeliveryUrl: deliveryInfo.whatsappUrl,
    warrantyStatus,
    warrantyNoticeMessage,
    whatsappWarrantyNoticeUrl,
    warrantyReplacementMessage,
    whatsappWarrantyReplacementUrl,
  };
}

/**
 * Construye el mensaje formateado y el enlace directo de WhatsApp (`https://wa.me/...`)
 * para enviar los datos de acceso (Correo, Contraseña, Modalidad/Perfil, PIN y Vencimiento)
 * al cliente desde Control de Vencimientos o desde la Bóveda de Streaming.
 */
function buildCustomerCredentialsDeliveryMessage(opts = {}) {
  const customerName = String(opts.customerName || 'Cliente').trim() || 'Cliente';
  const productName = String(opts.productName || opts.platform || 'Streaming Premium').trim();
  const rawDetails = String(opts.accountDetails || '').trim();
  const parsed = parseCredentialsParts(rawDetails);

  const email = String(opts.email || parsed.email || '').trim();
  const password = String(opts.password || parsed.password || '').trim();
  const pinRaw = String(opts.pin || parsed.pin || '').trim();
  const hasPin = Boolean(pinRaw && pinRaw.toLowerCase() !== 'sin pin');

  const isFullAccount =
    opts.isFullAccount !== undefined
      ? Boolean(opts.isFullAccount)
      : /spotify|youtube|canva|capcut|chatgpt|office|autodesk/i.test(productName) ||
        /cuenta completa/i.test(rawDetails);

  const slotNumber = opts.slotNumber ? Number(opts.slotNumber) : null;
  const modalityText = isFullAccount
    ? '👑 Cuenta Completa'
    : parsed.profile
    ? `👤 ${parsed.profile}`
    : slotNumber
    ? `👤 Perfil #${slotNumber}`
    : String(opts.modalityBadgeText || '👤 1 Perfil').trim();

  const expiresAtDisplay = String(opts.expiresAtDisplay || '').trim();
  const billingCycleLabel = String(opts.billingCycleLabel || '').trim();

  const lines = [
    `¡Hola *${customerName}*! 👋 Aquí tienes los datos de acceso de tu *${productName}* en *GAMERECHARGES*:`,
    '',
  ];

  if (email) {
    lines.push(`📧 *Correo:* ${email}`);
  }
  if (password) {
    lines.push(`🔑 *Contraseña:* ${password}`);
  }
  if (!email && !password && rawDetails) {
    lines.push(`🔐 *Acceso:* ${rawDetails}`);
  }
  lines.push(`🎯 *Modalidad:* ${modalityText}`);
  if (hasPin) {
    lines.push(`🔢 *PIN de Perfil:* ${pinRaw}`);
  }
  if (billingCycleLabel || expiresAtDisplay) {
    const planParts = [];
    if (billingCycleLabel) planParts.push(billingCycleLabel);
    if (expiresAtDisplay && expiresAtDisplay !== '—') planParts.push(`Vence: ${expiresAtDisplay}`);
    if (planParts.length > 0) {
      lines.push(`📅 *Vigencia:* ${planParts.join(' · ')}`);
    }
  }

  lines.push('');
  if (isFullAccount) {
    lines.push(
      '🛡️ *Garantía activa:* Cuenta completa personal. Cualquier consulta me escribes por aquí. ¡Que lo disfrutes! ⚡'
    );
  } else {
    lines.push(
      '🛡️ *Garantía activa:* Ingresa únicamente a tu perfil asignado y no modifiques la clave ni otros perfiles para mantener tu garantía. ¡Que lo disfrutes! ⚡'
    );
  }

  const message = lines.join('\n');
  const cleanPhone = String(opts.whatsapp || '').replace(/\D/g, '');
  const waPhone = cleanPhone
    ? cleanPhone.startsWith('591') || cleanPhone.length > 8
      ? cleanPhone
      : `591${cleanPhone}`
    : '';
  const whatsappUrl = waPhone
    ? `https://wa.me/${waPhone}?text=${encodeURIComponent(message)}`
    : `https://wa.me/?text=${encodeURIComponent(message)}`;

  return {
    email,
    password,
    modalityText,
    waPhone,
    message,
    whatsappUrl,
  };
}

/**
 * Si el cliente no va a renovar: cancela su suscripción y pasa el producto a 'libre' para otro usuario.
 */
function cancelAndFreeManualRenewalItem(item = {}, nowMs = Date.now()) {
  return {
    ...item,
    status: 'libre',
    previousCustomerName: item.customerName || null,
    previousWhatsapp: item.whatsapp || null,
    customerName: 'LIBRE PARA OTRO USUARIO',
    whatsapp: '',
    paymentStatus: 'pendiente',
    cancelledAt: new Date(nowMs).toISOString(),
  };
}

/**
 * Reasigna un producto que estaba 'libre' (o renueva uno existente) para un nuevo usuario.
 */
function reassignManualRenewalItem(item = {}, payload = {}, nowMs = Date.now()) {
  const cycle = resolveRenewalCycle(payload.billingCycle || item.billingCycle || 'mensual');
  const customerName = String(payload.customerName || '').trim() || 'Nuevo Cliente WhatsApp';
  const whatsapp = String(payload.whatsapp || '').replace(/[^\d+]/g, '').trim();
  const paymentStatus = String(payload.paymentStatus || 'pagado').trim().toLowerCase() === 'pendiente'
    ? 'pendiente'
    : 'pagado';
  const expiresAt = parseExpirationDateInput(payload.expiresAtDate, nowMs, cycle.days);
  const accountDetails =
    payload.accountDetails !== undefined ? String(payload.accountDetails).trim() : item.accountDetails || '';

  return {
    ...item,
    customerName,
    whatsapp,
    accountDetails,
    billingCycle: cycle.key,
    billingCycleLabel: cycle.label,
    durationDays: cycle.days,
    paymentStatus,
    status: 'activo',
    expiresAt,
    reassignedAt: new Date(nowMs).toISOString(),
    lastDiscordAlertExpiry: null,
  };
}

function resolveCommissionPaymentMethod(rawMethod = '') {
  const clean = String(rawMethod || '').trim().toLowerCase();
  if (clean === 'efectivo' || clean === 'cash' || clean.includes('efectivo')) {
    return { key: 'efectivo', label: '💵 En Efectivo' };
  }
  if (clean === 'binance_usdt' || clean === 'binance' || clean.includes('usdt')) {
    return { key: 'binance_usdt', label: '🪙 Binance / USDT' };
  }
  if (clean === 'saldo_web' || clean === 'billetera' || clean.includes('saldo')) {
    return { key: 'saldo_web', label: '💳 Saldo Billetera Web' };
  }
  return { key: 'qr_yape', label: '📱 QR / Yape Bolivia' };
}

/**
 * Crea un registro manual de comisión adeudada o pagada a un Cajero o Revendedor (de WhatsApp no registrado o de la web).
 */
function createManualCommissionEntry(payload = {}, nowMs = Date.now()) {
  const recipientName =
    String(payload.recipientName || 'Cajero / Revendedor').trim() || 'Cajero / Revendedor';
  const rawType = String(payload.recipientType || 'cajero').trim().toLowerCase();
  const recipientType =
    rawType === 'revendedor_wa' || rawType === 'whatsapp'
      ? 'revendedor_wa'
      : rawType === 'revendedor_web' || rawType === 'reseller'
      ? 'revendedor_web'
      : 'cajero';

  const whatsapp = String(payload.whatsapp || '').replace(/[^\d+]/g, '').trim();
  const rawAmount = Number(String(payload.amountBs ?? '0').replace(',', '.'));
  const amountBs = Number(Math.max(0.5, Number.isFinite(rawAmount) ? rawAmount : 0).toFixed(2));
  const payMethod = resolveCommissionPaymentMethod(
    payload.paymentMethod || (String(payload.concept || '').toLowerCase().includes('efectivo') ? 'efectivo' : 'qr_yape')
  );
  const concept =
    String(payload.concept || '').trim() ||
    (payMethod.key === 'efectivo'
      ? 'Comisión revendedor de WhatsApp (En Efectivo)'
      : 'Comisión por turno / ventas de WhatsApp');
  const status =
    String(payload.status || 'pendiente').trim().toLowerCase() === 'pagado'
      ? 'pagado'
      : 'pendiente';

  return {
    id: payload.id || `com-${nowMs}-${Math.floor(Math.random() * 1000)}`,
    recipientName,
    recipientType,
    whatsapp,
    amountBs,
    paymentMethod: payMethod.key,
    paymentMethodLabel: payMethod.label,
    concept,
    status, // 'pendiente' | 'pagado'
    createdAt: new Date(nowMs).toISOString(),
    paidAt: status === 'pagado' ? new Date(nowMs).toISOString() : null,
  };
}

/**
 * Enriquece un registro de comisión manual con etiquetas y link directo de WhatsApp
 * (adaptando el mensaje si es en Efectivo o por QR bancario / Yape).
 */
function enrichManualCommissionItem(item = {}) {
  const amountBs = Number(Number(item.amountBs || 0).toFixed(2));
  const amountFormatted = amountBs.toFixed(2).replace('.', ',');
  const recipientType = item.recipientType || 'cajero';
  const recipientTypeLabel =
    recipientType === 'revendedor_wa'
      ? '📲 Revendedor WhatsApp'
      : recipientType === 'revendedor_web'
      ? '🤝 Revendedor Web'
      : '🧑‍💻 Cajero de Turno';

  const payMethod = resolveCommissionPaymentMethod(
    item.paymentMethod || (String(item.concept || '').toLowerCase().includes('efectivo') ? 'efectivo' : 'qr_yape')
  );

  const status = item.status === 'pagado' ? 'pagado' : 'pendiente';
  const isPaid = status === 'pagado';
  const statusLabel = isPaid ? '✅ Comisión Pagada' : '⏳ Se debe comisión';
  const createdAtDisplay = formatDateDmy(item.createdAt);

  const cleanPhone = String(item.whatsapp || '').replace(/\D/g, '');
  const waPhone = cleanPhone
    ? cleanPhone.startsWith('591') || cleanPhone.length > 8
      ? cleanPhone
      : `591${cleanPhone}`
    : '';

  const conceptText = item.concept ? ` (${item.concept})` : '';
  const waRequestQrMsg =
    payMethod.key === 'efectivo'
      ? `¡Hola *${item.recipientName || 'bro'}*! 👋 Te escribe *Jhoel de GAMERECHARGES*.\n\nTienes registrada tu comisión de *${amountFormatted} Bs en efectivo* 💵${conceptText}.\n\nAvísame para entregarte los *${amountFormatted} Bs en efectivo* o si prefieres que te los pase por QR. 🤝`
      : `¡Hola *${item.recipientName || 'bro'}*! 👋 Te escribe *Jhoel de GAMERECHARGES*.\n\nTienes a tu favor una comisión acumulada de *${amountFormatted} Bs*${conceptText}.\n\n📲 *Por favor pásame tu QR bancario / Yape por aquí para pasarte tu comisión ahora mismo.* 💸`;

  const whatsappRequestQrUrl = waPhone
    ? `https://wa.me/${waPhone}?text=${encodeURIComponent(waRequestQrMsg)}`
    : `https://api.whatsapp.com/send?text=${encodeURIComponent(waRequestQrMsg)}`;

  return {
    ...item,
    amountBs,
    amountFormatted,
    recipientType,
    recipientTypeLabel,
    paymentMethod: payMethod.key,
    paymentMethodLabel: payMethod.label,
    status,
    isPaid,
    statusLabel,
    createdAtDisplay,
    whatsappPhoneFormatted: waPhone ? `+${waPhone}` : '',
    whatsappRequestQrMessage: waRequestQrMsg,
    whatsappRequestQrUrl,
  };
}

/**
 * Calcula el costo del proveedor, ventas acumuladas y ganancia neta real (en Bs) de una cuenta en la Bóveda.
 */
function calculateVaultAccountFinancials(acc = {}, nowMs = Date.now()) {
  const platLower = String(acc.platform || acc.serviceName || '').toLowerCase();
  const defaultCost =
    acc.costBs !== undefined && acc.costBs !== null && String(acc.costBs).trim() !== ''
      ? Number(String(acc.costBs).replace(',', '.'))
      : platLower.includes('spotify')
      ? 47.46
      : platLower.includes('netflix')
      ? 67.86
      : platLower.includes('youtube')
      ? 24.6
      : 35.0;
  const costBs = Number(Math.max(0, Number.isFinite(defaultCost) ? defaultCost : 0).toFixed(2));

  const defaultSlotPrice = platLower.includes('spotify')
    ? 50.0
    : platLower.includes('netflix')
    ? 144.0
    : platLower.includes('youtube')
    ? 150.0
    : 45.0;

  let revenueBs = 0;
  let occupiedCount = 0;
  let fallenCount = 0;

  for (const slot of acc.profiles || []) {
    if (!slot) continue;
    if (slot.status === 'caida') {
      fallenCount += 1;
    } else if (slot.status === 'ocupado') {
      occupiedCount += 1;
      const slotPrice =
        slot.salePriceBs !== undefined && Number(slot.salePriceBs) > 0
          ? Number(slot.salePriceBs)
          : acc.defaultSalePriceBs !== undefined && Number(acc.defaultSalePriceBs) > 0
          ? Number(acc.defaultSalePriceBs)
          : defaultSlotPrice;
      revenueBs += slotPrice;
    }
  }

  revenueBs = Number(revenueBs.toFixed(2));
  const netProfitBs = Number((revenueBs - costBs).toFixed(2));

  // #14: Contador de cuántos días le quedan de garantía a la cuenta con el proveedor
  const rawWarrantyDays = parseInt(acc.providerWarrantyDays, 10);
  const providerWarrantyDays =
    Number.isFinite(rawWarrantyDays) && rawWarrantyDays > 0
      ? rawWarrantyDays
      : Number(acc.durationDays) >= 300
      ? 365
      : 30;
  const purchaseBaseIso = acc.purchasedFromProviderAt || acc.createdAt || new Date(nowMs).toISOString();
  const purchaseBaseMs = new Date(purchaseBaseIso).getTime();
  const safePurchaseMs = Number.isFinite(purchaseBaseMs) ? purchaseBaseMs : nowMs;
  const warrantyExpiresAtMs = safePurchaseMs + providerWarrantyDays * 86400000;
  const providerWarrantyRemainingDays = Math.max(0, Math.ceil((warrantyExpiresAtMs - nowMs) / 86400000));
  const providerWarrantyExpired = warrantyExpiresAtMs <= nowMs;
  const providerWarrantyExpiresAtDisplay = formatDateDmy(new Date(warrantyExpiresAtMs).toISOString());
  const providerWarrantyLabel = !providerWarrantyExpired
    ? `🛡️ Garantía Proveedor: Quedan ${providerWarrantyRemainingDays}d (de ${providerWarrantyDays}d)`
    : `⚠️ Garantía Proveedor vencida (${providerWarrantyDays}d)`;

  // #30: Semáforo de rentabilidad por Cuenta Madre en Bóveda
  const recoveryPct = costBs > 0 ? Math.min(100, Math.round((revenueBs / costBs) * 100)) : 100;
  const missingToRecoverBs = Math.max(0, Number((costBs - revenueBs).toFixed(2)));
  let profitabilitySemaphore = {
    status: 'rojo',
    badge: '🔴 SIN VENTAS AÚN',
    detail: `Costo: ${costBs.toFixed(2)} Bs | Recuperado: 0,00 Bs | Falta recuperar ${costBs.toFixed(2)} Bs`,
  };
  if (revenueBs >= costBs && revenueBs > 0) {
    profitabilitySemaphore = {
      status: 'verde',
      badge: `🟢 YA EN GANANCIA (+${netProfitBs.toFixed(2)} Bs)`,
      detail: `Costo: ${costBs.toFixed(2)} Bs | Recuperado: ${revenueBs.toFixed(2)} Bs (${occupiedCount} vendido${occupiedCount === 1 ? '' : 's'}) | Ya estás +${netProfitBs.toFixed(2)} Bs en ganancia`,
    };
  } else if (revenueBs > 0) {
    profitabilitySemaphore = {
      status: 'amarillo',
      badge: `🟡 RECUPERANDO (${recoveryPct}%)`,
      detail: `Costo: ${costBs.toFixed(2)} Bs | Recuperado: ${revenueBs.toFixed(2)} Bs | Faltan ${missingToRecoverBs.toFixed(2)} Bs para cubrir costo`,
    };
  }

  return {
    costBs,
    defaultSlotPrice,
    revenueBs,
    netProfitBs,
    occupiedCount,
    fallenCount,
    isProfitable: netProfitBs >= 0,
    recoveryPct,
    recoveryProgressPct: recoveryPct,
    missingToRecoverBs,
    profitabilitySemaphore,
    profitSemaphore:
      profitabilitySemaphore.status === 'verde'
        ? 'green'
        : profitabilitySemaphore.status === 'amarillo'
        ? 'yellow'
        : 'red',
    profitSemaphoreBadge: profitabilitySemaphore.badge,
    providerWarrantyDays,
    providerWarrantyRemainingDays,
    providerWarrantyExpired,
    providerWarrantyExpiresAtDisplay,
    providerWarrantyLabel,
  };
}

/**
 * #4: Registra un evento en el historial interno de una cuenta de Bóveda
 * (cambio de contraseña, reemplazo por caída o nota de seguimiento).
 */
function appendVaultAccountHistoryLog(acc = {}, logPayload = {}, nowMs = Date.now()) {
  if (!acc || typeof acc !== 'object') return null;
  if (!Array.isArray(acc.historyLogs)) acc.historyLogs = [];

  const entry = {
    id: `vhist-${nowMs}-${Math.floor(Math.random() * 1000)}`,
    dateIso: new Date(nowMs).toISOString(),
    dateDisplay: formatDateDmy(new Date(nowMs).toISOString()),
    type: logPayload.type || 'cambio_clave', // 'cambio_clave' | 'reemplazo' | 'nota'
    previousPassword: logPayload.previousPassword || null,
    newPassword: logPayload.newPassword || null,
    note: String(logPayload.note || '').trim(),
  };

  acc.historyLogs.unshift(entry);
  if (acc.historyLogs.length > 25) {
    acc.historyLogs = acc.historyLogs.slice(0, 25);
  }
  return entry;
}

/**
 * #5: Pasa un registro de Control de Vencimientos de 1 Mes (mensual) a 1 Año (anual · 12 meses),
 * sumando 11 meses (335 días) a su vencimiento actual, actualizando su precio de venta (ej. 144 Bs)
 * y sincronizando el perfil correspondiente en la Bóveda.
 */
function upgradeManualRenewalToAnnual(
  manualRenewals = [],
  streamingVault = [],
  payload = {},
  nowMs = Date.now()
) {
  const { renewalId, newSalePriceBs } = payload || {};
  const item = (manualRenewals || []).find((r) => r && r.id === renewalId);
  if (!item) {
    return { ok: false, error: 'Registro de vencimiento no encontrado.' };
  }

  const isNf = /netflix/i.test(String(item.productName || ''));
  const parsedPrice =
    newSalePriceBs !== undefined && newSalePriceBs !== null && String(newSalePriceBs).trim() !== ''
      ? Number(String(newSalePriceBs).replace(',', '.'))
      : isNf
      ? 144
      : Number(item.salePriceBs || 50) * 9;

  const finalSaleBs = Number.isFinite(parsedPrice) && parsedPrice > 0 ? Number(parsedPrice.toFixed(2)) : 144;

  // Si estaba en mensual, sumar 335 días (11 meses adicionales) a su fecha de vencimiento actual
  const baseExpMs = item.expiresAt ? new Date(item.expiresAt).getTime() : nowMs;
  const safeBaseMs = Number.isFinite(baseExpMs) && baseExpMs > nowMs - 30 * 86400000 ? baseExpMs : nowMs;
  const daysToAdd = item.billingCycle === 'mensual' ? 335 : 365;
  const newExpDate = new Date(safeBaseMs + daysToAdd * 86400000);

  item.billingCycle = 'anual';
  item.billingCycleLabel = 'Anual (1 Año)';
  item.durationDays = 365;
  item.salePriceBs = finalSaleBs;
  item.expiresAt = newExpDate.toISOString();
  item.status = 'activo';
  item.upgradedToAnnualAt = new Date(nowMs).toISOString();

  // Sincronizar con la Bóveda si está vinculado
  if (Array.isArray(streamingVault)) {
    const vaultAcc = streamingVault.find(
      (v) =>
        v &&
        (v.id === item.vaultId ||
          (v.email && String(item.accountDetails || '').toLowerCase().includes(String(v.email).toLowerCase())))
    );
    if (vaultAcc) {
      vaultAcc.durationDays = 365;
      vaultAcc.salePriceBs = finalSaleBs;
      vaultAcc.defaultSalePriceBs = finalSaleBs;
      const slots = vaultAcc.profiles || vaultAcc.slots || [];
      const targetSlot =
        slots.find((s) => Number(s.slotNumber) === Number(item.slotNumber || 1)) || slots[0];
      if (targetSlot) {
        targetSlot.salePriceBs = finalSaleBs;
      }
    }
  }

  return {
    ok: true,
    item,
    finalSaleBs,
    newExpiresAt: item.expiresAt,
  };
}

/**
 * Calcula el resumen global de costos, ventas, capital invertido en cuentas libres (#16),
 * descuento de comisiones a revendedores (#8), gasto por proveedor (#11) y alerta de poco stock (#6).
 */
function calculateVaultGlobalProfitSummary(streamingVault = [], manualCommissions = []) {
  let totalCostBs = 0;
  let totalRevenueBs = 0;
  let investedInFreeAccountsBs = 0;
  let recoveredCostInSoldAccountsBs = 0;
  let totalOccupied = 0;
  let totalFree = 0;
  let totalFallen = 0;
  let freeNetflix = 0;
  let freeSpotify = 0;

  const providerMap = new Map();

  for (const acc of streamingVault || []) {
    if (!acc) continue;
    const fin = calculateVaultAccountFinancials(acc);
    totalCostBs += fin.costBs;
    totalRevenueBs += fin.revenueBs;
    totalOccupied += fin.occupiedCount;
    totalFallen += fin.fallenCount;

    const slots = acc.profiles || acc.slots || [];
    const totalSlotsCount = Math.max(1, slots.length);
    const unitSlotCost = fin.costBs / totalSlotsCount;
    const platLower = String(acc.platform || acc.serviceName || '').toLowerCase();

    let accFreeSlots = 0;
    let accOccupiedSlots = 0;

    for (const s of slots) {
      if (!s) continue;
      if (s.status === 'libre') {
        totalFree += 1;
        accFreeSlots += 1;
        investedInFreeAccountsBs += unitSlotCost;
        if (platLower.includes('netflix')) freeNetflix += 1;
        else if (platLower.includes('spotify')) freeSpotify += 1;
      } else if (s.status === 'ocupado') {
        accOccupiedSlots += 1;
        recoveredCostInSoldAccountsBs += unitSlotCost;
      }
    }

    // #11: Agrupar por Proveedor
    const rawProv = String(acc.providerName || 'ResellMe').trim() || 'ResellMe';
    const provCategory = rawProv.toLowerCase().includes('resellme')
      ? 'ResellMe (resellme.xyz)'
      : rawProv.toLowerCase().includes('tokopro') || rawProv.toLowerCase().includes('nuevo proveedor')
      ? 'Nuevo Proveedor (TokoPro)'
      : rawProv.toLowerCase().includes('per')
      ? 'Proveedor Perú #1'
      : rawProv.toLowerCase().includes('propia') || rawProv.toLowerCase().includes('local')
      ? 'Cuenta Propia / Local'
      : rawProv;

    if (!providerMap.has(provCategory)) {
      providerMap.set(provCategory, {
        providerName: provCategory,
        accountsCount: 0,
        freeSlots: 0,
        occupiedSlots: 0,
        totalCostBs: 0,
        totalRevenueBs: 0,
        netProfitBs: 0,
      });
    }
    const pStat = providerMap.get(provCategory);
    pStat.accountsCount += 1;
    pStat.freeSlots += accFreeSlots;
    pStat.occupiedSlots += accOccupiedSlots;
    pStat.totalCostBs = Number((pStat.totalCostBs + fin.costBs).toFixed(2));
    pStat.totalRevenueBs = Number((pStat.totalRevenueBs + fin.revenueBs).toFixed(2));
    pStat.netProfitBs = Number((pStat.totalRevenueBs - pStat.totalCostBs).toFixed(2));
  }

  // #8: Comisiones a Revendedores y Cajeros (manualCommissions)
  let totalResellerCommissionsBs = 0;
  let paidResellerCommissionsBs = 0;
  let pendingResellerCommissionsBs = 0;
  let cashResellerCommissionsBs = 0;
  const commissionsSummaryList = [];

  for (const com of manualCommissions || []) {
    if (!com) continue;
    const enrichedCom = enrichManualCommissionItem(com);
    const amt = Math.max(0, Number(enrichedCom.amountBs || 0));
    totalResellerCommissionsBs += amt;
    if (enrichedCom.paymentMethod === 'efectivo') {
      cashResellerCommissionsBs += amt;
    }
    if (enrichedCom.status === 'pagado') {
      paidResellerCommissionsBs += amt;
    } else {
      pendingResellerCommissionsBs += amt;
    }
    commissionsSummaryList.push({
      id: enrichedCom.id,
      recipientName: enrichedCom.recipientName,
      recipientTypeLabel: enrichedCom.recipientTypeLabel,
      amountBs: amt,
      paymentMethod: enrichedCom.paymentMethod,
      paymentMethodLabel: enrichedCom.paymentMethodLabel,
      status: enrichedCom.status,
      isPaid: enrichedCom.isPaid,
      concept: enrichedCom.concept,
    });
  }

  totalCostBs = Number(totalCostBs.toFixed(2));
  totalRevenueBs = Number(totalRevenueBs.toFixed(2));
  investedInFreeAccountsBs = Number(investedInFreeAccountsBs.toFixed(2));
  recoveredCostInSoldAccountsBs = Number(recoveredCostInSoldAccountsBs.toFixed(2));
  totalResellerCommissionsBs = Number(totalResellerCommissionsBs.toFixed(2));
  paidResellerCommissionsBs = Number(paidResellerCommissionsBs.toFixed(2));
  pendingResellerCommissionsBs = Number(pendingResellerCommissionsBs.toFixed(2));
  cashResellerCommissionsBs = Number(cashResellerCommissionsBs.toFixed(2));

  const totalNetProfitBeforeCommissionsBs = Number((totalRevenueBs - totalCostBs).toFixed(2));
  const totalNetProfitAfterCommissionsBs = Number(
    (totalNetProfitBeforeCommissionsBs - totalResellerCommissionsBs).toFixed(2)
  );

  // #6: Alerta cuando queda 0 o solo 1 cuenta libre en la Bóveda
  const isLowStock = totalFree <= 1 || freeNetflix <= 1 || freeSpotify <= 1;
  let lowStockMessage = '';
  if (totalFree === 0) {
    lowStockMessage = `⚠️ Ojo Jhoel: Ahorita tienes 0 cuentas/perfiles libres en tu Bóveda (0 de Netflix y 0 de Spotify). Todas tus cuentas cargadas ya están vendidas.`;
  } else if (totalFree === 1) {
    lowStockMessage = `⚠️ Ojo Jhoel: Solo te queda 1 cuenta/perfil libre en toda la Bóveda (${freeNetflix} Netflix · ${freeSpotify} Spotify).`;
  } else if (freeNetflix <= 1 || freeSpotify <= 1) {
    lowStockMessage = `⚠️ Stock bajo en Bóveda: te quedan ${freeNetflix} perfil(es) libre(s) de Netflix y ${freeSpotify} cuenta(s) libre(s) de Spotify.`;
  }

  return {
    totalCostBs,
    totalRevenueBs,
    totalNetProfitBs: totalNetProfitBeforeCommissionsBs,
    totalNetProfitBeforeCommissionsBs,
    totalNetProfitAfterCommissionsBs,
    investedInFreeAccountsBs,
    recoveredCostInSoldAccountsBs,
    totalResellerCommissionsBs,
    paidResellerCommissionsBs,
    pendingResellerCommissionsBs,
    cashResellerCommissionsBs,
    commissionsSummaryList,
    totalOccupied,
    totalFree,
    totalFallen,
    freeNetflix,
    freeSpotify,
    lowStockAlert: {
      isLow: isLowStock,
      isZero: totalFree === 0,
      totalFree,
      freeNetflix,
      freeSpotify,
      message: lowStockMessage,
    },
    providerBreakdown: Array.from(providerMap.values()),
  };
}

/**
 * Ejecuta en 1 solo paso una Venta Rápida de WhatsApp desde la Bóveda:
 * 1) Marca la cuenta/perfil como ocupado y guarda el precio de venta y costo de compra en Bs,
 * 2) Registra automáticamente el cliente en Control de Vencimientos (30 días o anual) para avisar 4 días antes,
 * 3) Prepara el objeto para enviar el Proof al canal de Compras en Discord si se marcó la casilla.
 */
function registerQuickWhatsAppVaultSale(
  streamingVault = [],
  manualRenewals = [],
  payload = {},
  nowMs = Date.now(),
  manualCommissions = null
) {
  const {
    vaultId,
    slotNumber,
    profilesCount: rawProfilesCount,
    selectedSlots: rawSelectedSlots,
    customerName,
    whatsapp,
    salePriceBs,
    costBs,
    billingCycle = 'mensual',
    customerPaymentMethod = 'qr_yape',
    soldByType = 'directo',
    resellerName = '',
    resellerWhatsapp = '',
    resellerCommissionBs = 0,
    resellerCommissionPaymentMethod = 'efectivo',
    resellerCommissionStatus = 'pendiente',
  } = payload || {};

  const acc = (streamingVault || []).find((v) => v && v.id === vaultId);
  if (!acc || !Array.isArray(acc.profiles)) {
    return { ok: false, error: 'Cuenta de Bóveda no encontrada.' };
  }

  const slotNum = parseInt(slotNumber, 10) || 1;
  const primarySlot = acc.profiles.find((p) => Number(p.slotNumber) === slotNum) || acc.profiles[0];
  if (!primarySlot) {
    return { ok: false, error: 'Perfil no encontrado en la cuenta.' };
  }

  // #26: Soportar venta manual de 1, 2, 3, 4 o 5 perfiles de un solo saque desde la Bóveda
  const requestedCount = Math.max(1, Math.min(20, Math.floor(Number(rawProfilesCount || 1) || 1)));
  let slotsToOccupy = [primarySlot];
  if (Array.isArray(rawSelectedSlots) && rawSelectedSlots.length > 0) {
    const picked = acc.profiles.filter((p) =>
      rawSelectedSlots.map((n) => Number(n)).includes(Number(p.slotNumber))
    );
    if (picked.length > 0) slotsToOccupy = picked;
  } else if (requestedCount > 1) {
    const otherFreeSlots = acc.profiles.filter(
      (p) => p.status === 'libre' && Number(p.slotNumber) !== Number(primarySlot.slotNumber)
    );
    slotsToOccupy = [primarySlot, ...otherFreeSlots.slice(0, requestedCount - 1)];
  }

  const effectiveProfilesCount = Math.max(requestedCount, slotsToOccupy.length);
  const cleanCustomer = String(customerName || 'Cliente WhatsApp').trim() || 'Cliente WhatsApp';
  const cleanWa = String(whatsapp || '').replace(/[^\d+]/g, '').trim();
  const fin = calculateVaultAccountFinancials(acc);
  const isNetflix = /netflix/i.test(String(acc.platform || acc.serviceName || ''));

  const calcDefaultMultiTotal = () => {
    if (isNetflix && Math.round(fin.defaultSlotPrice) === 144) {
      if (effectiveProfilesCount === 5) return 600;
      if (effectiveProfilesCount > 5) {
        return Math.floor(effectiveProfilesCount / 5) * 600 + (effectiveProfilesCount % 5) * 144;
      }
    }
    return Number((fin.defaultSlotPrice * effectiveProfilesCount).toFixed(2));
  };

  const priceNum = Number(String(salePriceBs ?? '').replace(',', '.'));
  const finalPriceBs =
    Number.isFinite(priceNum) && priceNum > 0 ? Number(priceNum.toFixed(2)) : calcDefaultMultiTotal();

  if (costBs !== undefined && costBs !== null && String(costBs).trim() !== '') {
    const costNum = Number(String(costBs).replace(',', '.'));
    if (Number.isFinite(costNum) && costNum >= 0) {
      acc.costBs = Number(costNum.toFixed(2));
    }
  }

  const perSlotPrice = Number((finalPriceBs / Math.max(1, slotsToOccupy.length)).toFixed(2));
  slotsToOccupy.forEach((sl, idx) => {
    sl.status = 'ocupado';
    sl.assignedUserNick = cleanCustomer;
    sl.clientNick = cleanCustomer;
    sl.assignedWhatsapp = cleanWa || null;
    sl.salePriceBs =
      idx === slotsToOccupy.length - 1
        ? Number((finalPriceBs - perSlotPrice * (slotsToOccupy.length - 1)).toFixed(2))
        : perSlotPrice;
    sl.costBs = acc.costBs !== undefined ? Number(acc.costBs) : fin.costBs;
    sl.assignedAt = new Date(nowMs).toISOString();
    sl.soldAt = sl.assignedAt;
    sl.customerPaymentMethod = customerPaymentMethod;
  });

  const isFull =
    acc.accountMode === 'cuenta_completa' ||
    primarySlot.isFullAccount ||
    primarySlot.profileName === 'Cuenta Completa' ||
    effectiveProfilesCount === 5;
  const profLabel = isFull
    ? 'Cuenta Completa (5 Perfiles)'
    : effectiveProfilesCount > 1
    ? `${effectiveProfilesCount} Perfiles (${slotsToOccupy.map((s) => s.profileName || `Perfil ${s.slotNumber}`).join(', ')})`
    : acc.specificProfileNumber
    ? `Perfil ${acc.specificProfileNumber}`
    : primarySlot.profileName || `Perfil ${primarySlot.slotNumber}`;

  const credsText = `Correo: ${acc.email} | Contra: ${acc.password} | ${profLabel}`;

  const renewalEntry = createManualRenewalEntry(
    {
      customerName: cleanCustomer,
      whatsapp: cleanWa,
      productName: acc.platform || acc.serviceName || 'Streaming',
      profilesCount: effectiveProfilesCount,
      accountDetails: credsText,
      vaultId: acc.id,
      slotNumber: primarySlot.slotNumber,
      salePriceBs: finalPriceBs,
      costBs: primarySlot.costBs,
      billingCycle,
      paymentStatus: 'pagado',
      customerPaymentMethod,
      soldByType,
      resellerName,
      resellerCommissionBs,
    },
    nowMs
  );

  if (Array.isArray(manualRenewals)) {
    manualRenewals.unshift(renewalEntry);
  }

  // #28: Si fue vendido a través de un revendedor (ej. Kennet), registrar su comisión automáticamente
  let createdCommission = null;
  const cleanResellerName = String(resellerName || '').trim();
  const parsedComm = Number(String(resellerCommissionBs ?? '0').replace(',', '.'));
  if (
    Array.isArray(manualCommissions) &&
    (soldByType === 'revendedor' || cleanResellerName) &&
    Number.isFinite(parsedComm) &&
    parsedComm > 0
  ) {
    createdCommission = createManualCommissionEntry(
      {
        recipientName: cleanResellerName || 'Revendedor WhatsApp',
        recipientType: 'revendedor_wa',
        whatsapp: resellerWhatsapp || '',
        amountBs: parsedComm,
        paymentMethod: resellerCommissionPaymentMethod || 'efectivo',
        concept: `Comisión por venta (${cleanCustomer} - ${acc.platform || 'Streaming'} · ${profLabel})`,
        status: resellerCommissionStatus || 'pendiente',
      },
      nowMs
    );
    createdCommission.relatedRenewalId = renewalEntry.id;
    createdCommission.relatedCustomerName = cleanCustomer;
    manualCommissions.unshift(createdCommission);
  }

  return {
    ok: true,
    account: acc,
    slot: primarySlot,
    occupiedSlots: slotsToOccupy,
    profilesCount: effectiveProfilesCount,
    renewalEntry,
    createdCommission,
    finalPriceBs,
    profLabel,
    credsText,
  };
}

/**
 * Reemplazo por Garantía en 1 Clic cuando se cae una cuenta en la Bóveda:
 * 1) Marca la cuenta/perfil anterior como 'caida' (⚠️ Caída / En revisión) y guarda en su historial (#4),
 * 2) Asigna al mismo cliente en la nueva cuenta libre seleccionada conservando su precio y fecha de vencimiento original,
 * 3) Actualiza su ficha en Control de Vencimientos y devuelve el enlace de WhatsApp listo para enviarle sus nuevos datos.
 */
function executeVaultWarrantyReplacement(streamingVault = [], manualRenewals = [], payload = {}, nowMs = Date.now()) {
  const { oldVaultId, oldSlotNumber, newVaultSelection } = payload || {};
  if (!oldVaultId || !newVaultSelection || !String(newVaultSelection).includes('::')) {
    return { ok: false, error: 'Selecciona la cuenta libre de reemplazo.' };
  }

  const [newVaultId, newSlotRaw] = String(newVaultSelection).split('::');
  const oldAcc = (streamingVault || []).find((v) => v && v.id === oldVaultId);
  const newAcc = (streamingVault || []).find((v) => v && v.id === newVaultId);
  if (!oldAcc || !newAcc) {
    return { ok: false, error: 'No se encontró la cuenta caída o la cuenta de reemplazo.' };
  }

  const oldSlotNum = parseInt(oldSlotNumber, 10) || 1;
  const newSlotNum = parseInt(newSlotRaw, 10) || 1;
  const oldSlot = (oldAcc.profiles || []).find((p) => Number(p.slotNumber) === oldSlotNum) || oldAcc.profiles[0];
  const newSlot = (newAcc.profiles || []).find((p) => Number(p.slotNumber) === newSlotNum) || newAcc.profiles[0];
  if (!oldSlot || !newSlot) {
    return { ok: false, error: 'No se encontró el perfil a reemplazar.' };
  }

  const clientName = oldSlot.assignedUserNick || oldSlot.clientNick || 'Cliente';
  const clientWa = oldSlot.assignedWhatsapp || '';
  const prevPrice = oldSlot.salePriceBs || undefined;

  // 1. Marcar el anterior como caído y registrar en el historial (#4)
  oldSlot.status = 'caida';
  oldSlot.fallenAt = new Date(nowMs).toISOString();
  oldSlot.fallenClientName = clientName;
  appendVaultAccountHistoryLog(
    oldAcc,
    {
      type: 'reemplazo',
      note: `Se cayó el perfil de ${clientName}. Reemplazado por ${newAcc.email}`,
    },
    nowMs
  );

  // 2. Asignar al cliente en el nuevo perfil libre y registrar en su historial (#4)
  newSlot.status = 'ocupado';
  newSlot.assignedUserNick = clientName;
  newSlot.clientNick = clientName;
  newSlot.assignedWhatsapp = clientWa || null;
  if (prevPrice) newSlot.salePriceBs = prevPrice;
  newSlot.assignedAt = new Date(nowMs).toISOString();
  appendVaultAccountHistoryLog(
    newAcc,
    {
      type: 'reemplazo',
      note: `Asignada como reemplazo de garantía para ${clientName} (venía de ${oldAcc.email})`,
    },
    nowMs
  );

  const isFullNew =
    newAcc.accountMode === 'cuenta_completa' ||
    newSlot.isFullAccount ||
    newSlot.profileName === 'Cuenta Completa';
  const newProfLabel = isFullNew
    ? 'Cuenta Completa'
    : newAcc.specificProfileNumber
    ? `Perfil ${newAcc.specificProfileNumber}`
    : newSlot.profileName || `Perfil ${newSlot.slotNumber}`;
  const newCredsText = `Correo: ${newAcc.email} | Contra: ${newAcc.password} | ${newProfLabel}`;

  // 3. Actualizar su registro en manualRenewals manteniendo su fecha de vencimiento intacta
  let matchedRenewal = null;
  if (Array.isArray(manualRenewals)) {
    matchedRenewal = manualRenewals.find(
      (r) =>
        r &&
        ((r.vaultId === oldAcc.id && Number(r.slotNumber) === Number(oldSlot.slotNumber)) ||
          (String(r.customerName || '').toLowerCase() === String(clientName).toLowerCase() &&
            String(r.accountDetails || '').includes(oldAcc.email)))
    );
    if (matchedRenewal) {
      matchedRenewal.vaultId = newAcc.id;
      matchedRenewal.slotNumber = newSlot.slotNumber;
      matchedRenewal.accountDetails = newCredsText;
      matchedRenewal.lastReplacementAt = new Date(nowMs).toISOString();
    }
  }

  const expLabel = matchedRenewal ? formatDateDmy(matchedRenewal.expiresAt) : 'tu fecha original';
  const waText = `Hola *${clientName}* 👋, aquí tienes el reemplazo por garantía de tu cuenta *${newAcc.platform || 'Streaming'}* (se mantiene tu vencimiento del *${expLabel}*):\n\n📧 *Correo:* ${newAcc.email}\n🔑 *Contraseña:* ${newAcc.password}\n👤 *Acceso:* ${newProfLabel}\n\nCualquier duda me avisas por aquí 🙌`;
  const cleanPhone = String(clientWa || '').replace(/\D/g, '');
  const waUrl = cleanPhone
    ? `https://wa.me/${cleanPhone.startsWith('591') || cleanPhone.length > 8 ? cleanPhone : `591${cleanPhone}`}?text=${encodeURIComponent(waText)}`
    : `https://api.whatsapp.com/send?text=${encodeURIComponent(waText)}`;

  return {
    ok: true,
    clientName,
    oldEmail: oldAcc.email,
    newEmail: newAcc.email,
    newPassword: newAcc.password,
    newProfLabel,
    waText,
    waUrl,
  };
}

/**
 * Marca una cuenta de la Bóveda (y su vencimiento vinculado) como Baneada / En Garantía con el Proveedor
 * (`en_garantia_proveedor`) o la restaura a `'activa'`, sin duplicar ni alterar el costo invertido (`costBs`).
 */
function markVaultAccountBannedWarranty(streamingVault = [], manualRenewals = [], payload = {}, nowMs = Date.now()) {
  const { vaultId, renewalId, status = 'en_garantia_proveedor', note = '' } = payload || {};
  const nextStatus =
    status === 'activa' || status === 'reemplazada_garantia' ? status : 'en_garantia_proveedor';
  const cleanNote =
    String(note || '').trim() ||
    (nextStatus === 'en_garantia_proveedor'
      ? '🚨 Cuenta baneada / caída · En reclamo de garantía con el proveedor (Sin costo extra)'
      : '✅ Cuenta reactivada / solucionada por garantía');

  let targetVault = null;
  if (vaultId) {
    targetVault = (streamingVault || []).find((v) => v && v.id === vaultId);
  }
  let targetRenewal = null;
  if (renewalId && Array.isArray(manualRenewals)) {
    targetRenewal = manualRenewals.find((r) => r && r.id === renewalId);
    if (targetRenewal && !targetVault && targetRenewal.vaultId) {
      targetVault = (streamingVault || []).find((v) => v && v.id === targetRenewal.vaultId);
    }
  }

  if (targetVault) {
    targetVault.warrantyStatus = nextStatus;
    targetVault.warrantyIncidentNote = cleanNote;
    targetVault.warrantyUpdatedAt = new Date(nowMs).toISOString();
    appendVaultAccountHistoryLog(
      targetVault,
      {
        type: 'reemplazo',
        note: cleanNote,
      },
      nowMs
    );
  }

  if (Array.isArray(manualRenewals)) {
    for (const r of manualRenewals) {
      if (!r) continue;
      const matchesById = renewalId && r.id === renewalId;
      const matchesByVault = targetVault && r.vaultId === targetVault.id;
      const matchesByEmail =
        targetVault &&
        targetVault.email &&
        String(r.accountDetails || '').toLowerCase().includes(String(targetVault.email).toLowerCase());
      if (matchesById || matchesByVault || matchesByEmail) {
        r.warrantyStatus = nextStatus;
        r.warrantyIncidentNote = cleanNote;
        r.warrantyUpdatedAt = new Date(nowMs).toISOString();
      }
    }
  }

  return {
    ok: true,
    vaultId: targetVault ? targetVault.id : vaultId || null,
    warrantyStatus: nextStatus,
    note: cleanNote,
  };
}

/**
 * Cuando el proveedor entrega una nueva cuenta (Correo + Contraseña) por Garantía tras un baneo/caída:
 * 1) Actualiza el correo y contraseña en `streamingVault` conservando el mismo `costBs` (sin sumar doble gasto),
 * 2) Guarda las credenciales baneadas anteriores en el historial de la cuenta (`historyLogs`),
 * 3) Sincroniza automáticamente `accountDetails` en `manualRenewals` (`Control de Vencimientos`) manteniendo la fecha de vencimiento original del cliente,
 * 4) Marca `warrantyStatus = 'reemplazada_garantia'` y devuelve el mensaje/URL de WhatsApp listo para enviar al cliente.
 */
function replaceBannedVaultCredentialsFromProvider(
  streamingVault = [],
  manualRenewals = [],
  payload = {},
  nowMs = Date.now()
) {
  const { vaultId, renewalId, newEmail, newPassword, note, extraCostBs: rawExtraCost, providerName } = payload || {};
  const cleanNewEmail = String(newEmail || '').trim();
  const cleanNewPassword = String(newPassword || '').trim();
  if (!cleanNewEmail || !cleanNewPassword) {
    return { ok: false, error: 'Ingresa el nuevo correo y la nueva contraseña que te dio el proveedor.' };
  }
  const parsedExtraCost = Number(String(rawExtraCost ?? '0').replace(',', '.'));
  const extraCostBs = Number.isFinite(parsedExtraCost) && parsedExtraCost > 0 ? Number(parsedExtraCost.toFixed(2)) : 0;

  let acc = null;
  if (vaultId) {
    acc = (streamingVault || []).find((v) => v && v.id === vaultId);
  }
  let matchedRenewal = null;
  if (renewalId && Array.isArray(manualRenewals)) {
    matchedRenewal = manualRenewals.find((r) => r && r.id === renewalId);
    if (matchedRenewal && !acc && matchedRenewal.vaultId) {
      acc = (streamingVault || []).find((v) => v && v.id === matchedRenewal.vaultId);
    }
  }
  if (!acc && !matchedRenewal) {
    return { ok: false, error: 'No se encontró la cuenta en Bóveda ni en Vencimientos.' };
  }

  const prevEmail = acc ? acc.email || '' : '';
  const prevPassword = acc ? acc.password || '' : '';

  if (acc) {
    acc.previousBannedCredentials = {
      email: prevEmail,
      password: prevPassword,
      replacedAt: new Date(nowMs).toISOString(),
    };
    acc.email = cleanNewEmail;
    acc.password = cleanNewPassword;
    if (providerName && String(providerName).trim()) {
      acc.providerName = String(providerName).trim();
    }
    if (extraCostBs > 0) {
      acc.costBs = Number(((Number(acc.costBs) || 0) + extraCostBs).toFixed(2));
    }
    acc.warrantyStatus = 'reemplazada_garantia';
    acc.warrantyIncidentNote =
      String(note || '').trim() ||
      `✅ Reemplazada (${prevEmail || 'anterior'} → ${cleanNewEmail}${extraCostBs > 0 ? ` · +${extraCostBs.toFixed(2)} Bs` : ' · 0 Bs extra'})`;
    acc.warrantyUpdatedAt = new Date(nowMs).toISOString();

    for (const p of acc.profiles || []) {
      if (p && p.status === 'caida') {
        p.status = 'ocupado';
      }
      if (p && extraCostBs > 0) {
        p.costBs = acc.costBs;
      }
    }
    for (const s of acc.slots || []) {
      if (s && s.status === 'caida') {
        s.status = 'ocupado';
      }
      if (s && extraCostBs > 0) {
        s.costBs = acc.costBs;
      }
    }

    appendVaultAccountHistoryLog(
      acc,
      {
        type: 'reemplazo',
        previousPassword: prevPassword || null,
        newPassword: cleanNewPassword,
        note: `🔄 Reemplazo Proveedor (${extraCostBs > 0 ? `+${extraCostBs.toFixed(2)} Bs` : '0 Bs extra'}): ${prevEmail} → ${cleanNewEmail}${note ? ` · ${String(note).trim()}` : ''}`,
      },
      nowMs
    );
  }

  let updatedRenewal = null;
  if (Array.isArray(manualRenewals)) {
    for (const r of manualRenewals) {
      if (!r) continue;
      const matchesById = renewalId && r.id === renewalId;
      const matchesByVault = acc && r.vaultId === acc.id;
      const matchesByOldEmail =
        prevEmail && String(r.accountDetails || '').toLowerCase().includes(prevEmail.toLowerCase());
      if (matchesById || matchesByVault || matchesByOldEmail) {
        const isFull =
          Boolean(r.isFullAccount) ||
          /spotify|youtube|canva|capcut|chatgpt|office|autodesk/i.test(String(r.productName || ''));
        const modalityLabel = isFull
          ? `Cuenta Completa (${r.productName || (acc && acc.platform) || 'Streaming'})`
          : `Perfil ${r.slotNumber || 1}`;
        r.accountDetails = `Correo: ${cleanNewEmail} | Contraseña: ${cleanNewPassword} | Modalidad: ${modalityLabel}`;
        if (extraCostBs > 0) {
          r.costBs = Number(((Number(r.costBs) || 0) + extraCostBs).toFixed(2));
        }
        r.warrantyStatus = 'reemplazada_garantia';
        r.warrantyIncidentNote = `✅ Reemplazada por garantía (${prevEmail || 'anterior'} → ${cleanNewEmail})`;
        r.lastReplacementAt = new Date(nowMs).toISOString();
        updatedRenewal = r;
      }
    }
  }

  const enriched = updatedRenewal ? enrichManualRenewalItem(updatedRenewal, nowMs) : null;
  return {
    ok: true,
    vaultId: acc ? acc.id : null,
    renewalId: updatedRenewal ? updatedRenewal.id : null,
    oldEmail: prevEmail,
    newEmail: cleanNewEmail,
    newPassword: cleanNewPassword,
    extraCostBs,
    whatsappWarrantyReplacementUrl: enriched ? enriched.whatsappWarrantyReplacementUrl : null,
    warrantyReplacementMessage: enriched ? enriched.warrantyReplacementMessage : null,
  };
}

// ============================================================================
// NUEVAS MEJORAS PEDIDAS POR JHOEL:
// - Editar Precio de Venta y Costo de Compra en Productos Ya Vendidos (Bóveda, Vencimientos y Pedidos)
// - #1 Agenda de Clientes Frecuentes de WhatsApp (Autocompletar en 1 clic)
// - #4 Copiador de "Catálogo Rápido del Día" para WhatsApp (Netflix 144 Bs 1 Perfil Anual y Spotify 50 Bs Mensual)
// - #7 Precios por Meses (1 Mes, 3 Meses, 6 Meses y 1 Año) en la misma Ficha de Streaming
// - #10 Contador Real de "Cuántas Cuentas Quedan" en la Tienda Pública (Sincronizado con la Bóveda)
// ============================================================================

/**
 * Permite editar el Precio de Venta (Bs) y el Costo de Compra (Bs) de una cuenta/perfil YA VENDIDO en la Bóveda
 * y sincroniza automáticamente su registro en Control de Vencimientos.
 */
function updateSoldVaultSlotPrices(arg1 = [], arg2 = [], arg3 = {}) {
  let streamingVault = [];
  let manualRenewals = [];
  let payload = {};

  if (arg1 && !Array.isArray(arg1) && typeof arg1 === 'object') {
    streamingVault = Array.isArray(arg1.streamingVault) ? arg1.streamingVault : [];
    manualRenewals = Array.isArray(arg1.manualRenewals) ? arg1.manualRenewals : [];
    payload = arg2 || {};
  } else {
    streamingVault = Array.isArray(arg1) ? arg1 : [];
    manualRenewals = Array.isArray(arg2) ? arg2 : [];
    payload = arg3 || {};
  }

  const { vaultId, slotNumber, salePriceBs, costBs, assignedUserNick, assignedWhatsapp } = payload || {};
  const acc = (streamingVault || []).find((v) => v && v.id === vaultId);
  const slotList = acc ? (Array.isArray(acc.profiles) ? acc.profiles : Array.isArray(acc.slots) ? acc.slots : null) : null;
  if (!acc || !slotList) {
    return { ok: false, error: 'Cuenta no encontrada en la Bóveda.' };
  }

  const slotNum = parseInt(slotNumber, 10) || 1;
  const slot = slotList.find((p) => Number(p.slotNumber) === slotNum) || slotList[0];
  if (!slot) {
    return { ok: false, error: 'Perfil no encontrado en la cuenta.' };
  }

  if (costBs !== undefined && costBs !== null && String(costBs).trim() !== '') {
    const parsedCost = Number(String(costBs).replace(',', '.'));
    if (Number.isFinite(parsedCost) && parsedCost >= 0) {
      acc.costBs = Number(parsedCost.toFixed(2));
      slot.costBs = acc.costBs;
    }
  }

  if (salePriceBs !== undefined && salePriceBs !== null && String(salePriceBs).trim() !== '') {
    const parsedSale = Number(String(salePriceBs).replace(',', '.'));
    if (Number.isFinite(parsedSale) && parsedSale >= 0) {
      slot.salePriceBs = Number(parsedSale.toFixed(2));
      acc.salePriceBs = slot.salePriceBs;
      acc.defaultSalePriceBs = slot.salePriceBs;
    }
  }

  if (assignedUserNick !== undefined && String(assignedUserNick).trim() !== '') {
    slot.assignedUserNick = String(assignedUserNick).trim();
    slot.clientNick = slot.assignedUserNick;
  }
  if (assignedWhatsapp !== undefined && String(assignedWhatsapp).trim() !== '') {
    slot.assignedWhatsapp = String(assignedWhatsapp).replace(/[^\d+]/g, '').trim();
  }

  // Sincronizar con manualRenewals si existe coincidencia por vaultId o correo/cliente
  if (Array.isArray(manualRenewals)) {
    const platFirst = String(acc.platform || acc.serviceName || '').split(' ')[0].toLowerCase();
    for (const ren of manualRenewals) {
      if (!ren) continue;
      const matchesVault =
        (ren.vaultId && ren.vaultId === acc.id && Number(ren.slotNumber || 1) === Number(slot.slotNumber || 1)) ||
        (acc.email && String(ren.accountDetails || '').toLowerCase().includes(String(acc.email).toLowerCase())) ||
        (slot.assignedUserNick &&
          String(ren.customerName || '').toLowerCase() === String(slot.assignedUserNick).toLowerCase() &&
          platFirst &&
          String(ren.productName || '').toLowerCase().includes(platFirst));
      if (matchesVault) {
        if (slot.salePriceBs !== undefined) ren.salePriceBs = slot.salePriceBs;
        if (acc.costBs !== undefined) ren.costBs = acc.costBs;
      }
    }
  }

  const fin = calculateVaultAccountFinancials(acc);
  return {
    ok: true,
    account: acc,
    slot,
    financials: fin,
  };
}

/**
 * Permite editar el Precio de Venta (`amountBs`) y el Costo de Compra (`providerCostBs`) de un pedido ya vendido en `db.orders`.
 */
function updateSoldOrderPrices(arg1 = [], arg2 = {}) {
  const orders = Array.isArray(arg1) ? arg1 : (arg1 && Array.isArray(arg1.orders) ? arg1.orders : []);
  const payload = arg2 || {};
  const { orderId, amountBs, providerCostBs } = payload || {};
  if (!orderId) return { ok: false, error: 'ID de pedido requerido.' };

  const order = (orders || []).find((o) => o && (o.id === orderId || o.code === orderId));
  if (!order) return { ok: false, error: 'Pedido no encontrado.' };

  if (amountBs !== undefined && amountBs !== null && String(amountBs).trim() !== '') {
    const parsedSale = Number(String(amountBs).replace(',', '.'));
    if (Number.isFinite(parsedSale) && parsedSale >= 0) {
      order.amountBs = Number(parsedSale.toFixed(2));
      order.originalPriceBs = order.amountBs;
    }
  }

  if (providerCostBs !== undefined && providerCostBs !== null && String(providerCostBs).trim() !== '') {
    const parsedCost = Number(String(providerCostBs).replace(',', '.'));
    if (Number.isFinite(parsedCost) && parsedCost >= 0) {
      order.providerCostBs = Number(parsedCost.toFixed(2));
    }
  }

  const netProfitBs = Number((Number(order.amountBs || 0) - Number(order.providerCostBs || 0)).toFixed(2));
  return {
    ok: true,
    order,
    netProfitBs,
  };
}

/**
 * #1 Agenda de Clientes Frecuentes de WhatsApp:
 * Unifica clientes guardados explícitamente en `db.frequentClients` con clientes reales de Bóveda, Vencimientos y Pedidos.
 */
function buildFrequentClientsAgenda(db = {}) {
  const byKey = new Map();

  const addClient = (nameRaw, waRaw, lastProduct = '', note = '', customId = null) => {
    const name = String(nameRaw || '').trim();
    if (!name || name === 'LIBRE PARA OTRO USUARIO' || name === 'Cliente' || name === 'Cliente WhatsApp') return;
    const digits = String(waRaw || '').replace(/\D/g, '');
    const cleanWa = digits
      ? digits.startsWith('591') || digits.length > 8
        ? digits
        : `591${digits}`
      : '';
    const key = name.toLowerCase();
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, {
        id: customId || `cli-${key.replace(/[^a-z0-9]/g, '')}`,
        name,
        customerName: name,
        whatsapp: cleanWa,
        lastProduct: String(lastProduct || 'Streaming / Recargas').trim(),
        note: String(note || '').trim(),
        purchasesCount: 1,
      });
    } else {
      if (!existing.whatsapp && cleanWa) existing.whatsapp = cleanWa;
      if (lastProduct && !existing.lastProduct) existing.lastProduct = lastProduct;
      if (note && !existing.note) existing.note = note;
      existing.purchasesCount += 1;
    }
  };

  for (const fc of db.frequentClients || []) {
    if (fc && (fc.name || fc.customerName)) {
      addClient(fc.name || fc.customerName, fc.whatsapp, fc.lastProduct || fc.favoriteProduct, fc.note, fc.id);
    }
  }

  for (const ren of db.manualRenewals || []) {
    if (ren && ren.customerName && ren.status !== 'libre') {
      addClient(ren.customerName, ren.whatsapp, ren.productName, 'Cliente frecuente WhatsApp');
    }
  }

  for (const acc of db.streamingVault || []) {
    const slots = (acc && (acc.profiles || acc.slots)) || [];
    for (const p of slots) {
      if (p && p.status === 'ocupado' && (p.assignedUserNick || p.clientNick)) {
        addClient(
          p.assignedUserNick || p.clientNick,
          p.assignedWhatsapp,
          acc.platform || acc.serviceName || 'Streaming',
          'Bóveda Streaming'
        );
      }
    }
  }

  for (const ord of db.orders || []) {
    if (ord && ord.status === 'entregado' && ord.userNick) {
      const waDigits = String(ord.whatsapp || '').replace(/\D/g, '');
      if (waDigits.length >= 8) {
        addClient(ord.userNick, waDigits, ord.gameName, 'Pedido Web');
      }
    }
  }

  // Garantizar siempre a Tareck como cliente frecuente real si aún no estaba
  if (!byKey.has('tareck')) {
    addClient('Tareck', '59172148939', 'Spotify Premium', 'Cliente frecuente WhatsApp');
  }

  return Array.from(byKey.values()).sort(
    (a, b) => b.purchasesCount - a.purchasesCount || a.name.localeCompare(b.name)
  );
}

/**
 * Guarda o actualiza un cliente frecuente en `db.frequentClients`.
 */
function upsertFrequentClient(arg1 = [], payload = {}) {
  let list = [];
  if (Array.isArray(arg1)) {
    list = arg1;
  } else if (arg1 && typeof arg1 === 'object') {
    if (!Array.isArray(arg1.frequentClients)) arg1.frequentClients = [];
    list = arg1.frequentClients;
  }

  const name = String(payload.name || payload.customerName || '').trim();
  const digits = String(payload.whatsapp || '').replace(/\D/g, '');
  const whatsapp = digits
    ? digits.startsWith('591') || digits.length > 8
      ? digits
      : `591${digits}`
    : '';
  const lastProduct = String(payload.lastProduct || 'Spotify / Netflix').trim();
  const note = String(payload.note || '').trim();

  if (!name || !whatsapp) {
    return { ok: false, error: 'Ingresa el nombre y el número de WhatsApp del cliente.' };
  }

  const existing = list.find(
    (c) => c && String(c.name || c.customerName || '').toLowerCase() === name.toLowerCase()
  );
  if (existing) {
    existing.name = name;
    existing.customerName = name;
    existing.whatsapp = whatsapp;
    if (lastProduct) existing.lastProduct = lastProduct;
    if (note) existing.note = note;
    return { ok: true, client: existing };
  }

  const created = {
    id: `fc-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    name,
    customerName: name,
    whatsapp,
    lastProduct,
    note,
    createdAt: new Date().toISOString(),
  };
  list.unshift(created);
  return { ok: true, client: created };
}

/**
 * #4 Copiador de "Catálogo Rápido del Día" para WhatsApp:
 * Genera un texto natural y humano con los precios exactos de Jhoel:
 * - Netflix 4K Ultra HD (1 Perfil · Plan Anual): 144 Bs
 * - Spotify Premium Individual (Plan Mensual): 50 Bs
 * más el stock libre real en Bóveda.
 */
function buildQuickWhatsappDailyCatalogText(arg1 = [], arg2 = [], arg3 = {}) {
  // Soporta tanto (products, streamingVault, settings) como (streamingVault, products, settings)
  const firstArr = Array.isArray(arg1) ? arg1 : [];
  const secondArr = Array.isArray(arg2) ? arg2 : [];
  const isFirstVault = firstArr.some((item) => item && (item.profiles || item.slots || item.serviceName));
  const streamingVault = isFirstVault ? firstArr : secondArr;
  const settings = arg3 || {};

  let freeNetflix = 0;
  let freeSpotify = 0;
  for (const acc of streamingVault || []) {
    if (!acc) continue;
    const plat = String(acc.platform || acc.serviceName || '').toLowerCase();
    const slots = acc.profiles || acc.slots || [];
    for (const p of slots) {
      if (p && p.status === 'libre') {
        if (plat.includes('netflix')) freeNetflix += 1;
        else if (plat.includes('spotify')) freeSpotify += 1;
      }
    }
  }

  const nfTag =
    freeNetflix > 0
      ? `(${freeNetflix} disponible${freeNetflix === 1 ? '' : 's'} para entrega ya)`
      : '(a pedido)';
  const spTag =
    freeSpotify > 0
      ? `(${freeSpotify} cuenta${freeSpotify === 1 ? '' : 's'} lista${freeSpotify === 1 ? '' : 's'} para entregar ya)`
      : '(entrega inmediata)';

  const lines = [
    'Hola bro 👋 Te paso los precios actualizados de hoy con entrega rápida:',
    '',
    '🎬 *STREAMING CON GARANTÍA:*',
    `• *Netflix 4K Ultra HD (1 Perfil · Plan Anual 12 Meses):* 144 Bs ${nfTag}`,
    '  ↳ 👥 *Por perfiles:* 2 Perfiles = 288 Bs | 3 Perfiles = 432 Bs | 4 Perfiles = 576 Bs | *5 Perfiles (Cuenta Completa) = 600 Bs* | 6 Perfiles = 744 Bs',
    `• *Spotify Premium Individual (Mensual):* 50 Bs ${spTag} (2 cuentas = 100 Bs | 3 cuentas = 150 Bs)`,
    '• *YouTube Premium (Plan Anual 12 Meses):* 150 Bs',
    '• *Disney+ Premium (1 Perfil Mensual):* 45 Bs',
    '• *Prime Video / Magis TV Pro (1 Mes):* 35 Bs',
    '• *HBO Max (1 Perfil Mensual):* 26 Bs',
    '• *Crunchyroll Mega Fan (1 Perfil Mensual):* 24 Bs',
    '',
    '🎮 *RECARGAS DE JUEGOS POR ID (AL TOQUE):*',
    '• Free Fire · Mobile Legends · Roblox · Clash Royale · Brawl Stars · Genshin Impact',
    '',
    '💳 *Pagos en Bolivia:* QR Bancario / Yape (Hector Zelada Vera) o Binance Pay (xzjhoel).',
    '¿Cuántos perfiles o cuentas te activo hoy? Me avisas por aquí 🙌',
  ];

  const text = lines.join('\n');
  const cleanPhone = String((settings && settings.whatsappNumber) || '59174652185').replace(/\D/g, '');
  return {
    text,
    whatsappText: text,
    netflixAnnualPriceBs: 144,
    netflixFiveProfilesPriceBs: 600,
    spotifyMonthlyPriceBs: 50,
    freeNetflix,
    freeSpotify,
    whatsappShareUrl: `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`,
    directWaUrl: `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`,
  };
}

/**
 * Calcula la suma exacta al vender 1, 2, 3, 4, 5, 6 o más perfiles/cuentas:
 * - Para 1 a 4 perfiles suma el precio unitario (144 + 144 = 288 Bs, 432 Bs, 576 Bs).
 * - Regla especial de Jhoel: cuando el precio base es 144 Bs (Netflix Anual), los 5 perfiles (Cuenta Completa) se dan a 600 Bs (y 6 perfiles = 600 + 144 = 744 Bs).
 */
function calculateMultiProfileStreamingPrice(
  unitPriceBs = 144,
  profilesCount = 1,
  exchangeRate = 12.3,
  options = {}
) {
  const count = Math.max(1, Math.min(100, Math.floor(Number(profilesCount) || 1)));
  const unit = Math.max(0, Number(Number(unitPriceBs || 0).toFixed(2)));
  const rate = Number(exchangeRate) > 0 ? Number(exchangeRate) : 12.3;
  const isNetflixAnnualPrice = Math.round(unit) === 144 && options.strictLinearSum !== true;
  const fivePackBs = Number(options.fiveProfilesPackBs || 600);

  let totalPriceBs = Number((unit * count).toFixed(2));
  let sumFormula =
    count === 1
      ? `${unit} Bs`
      : count <= 4
      ? `${Array(count).fill(unit).join(' + ')} = ${totalPriceBs} Bs`
      : `${unit} × ${count} perfiles = ${totalPriceBs} Bs`;

  if (isNetflixAnnualPrice && count === 5) {
    totalPriceBs = fivePackBs;
    sumFormula = `5 Perfiles Cuenta Completa = ${fivePackBs} Bs (Ahorras 120 Bs)`;
  } else if (isNetflixAnnualPrice && count > 5) {
    const fullPacks = Math.floor(count / 5);
    const rem = count % 5;
    totalPriceBs = Number((fullPacks * fivePackBs + rem * unit).toFixed(2));
    sumFormula =
      rem > 0
        ? `${fullPacks * 5}P (${fullPacks * fivePackBs} Bs) + ${rem}P (${rem * unit} Bs) = ${totalPriceBs} Bs`
        : `${fullPacks} Cuentas Completas (${count}P) = ${totalPriceBs} Bs`;
  }

  const totalPriceUsd = Number((totalPriceBs / rate).toFixed(2));

  return {
    profilesCount: count,
    unitPriceBs: unit,
    totalPriceBs,
    totalPriceUsd,
    sumFormula,
    isFiveProfileSpecial: isNetflixAnnualPrice && count === 5,
    label:
      count === 1
        ? `👤 1 Perfil (${totalPriceBs} Bs)`
        : count === 5 && isNetflixAnnualPrice
        ? `👑 5 Perfiles · Cuenta Completa (${totalPriceBs} Bs)`
        : `👥 ${count} Perfiles (${sumFormula})`,
  };
}

/**
 * Construye la tabla de opciones de 1, 2, 3, 4, 5 y 6 perfiles (o más) sumando el precio unitario de 1 perfil
 * y aplicando 600 Bs en los 5 perfiles de Netflix Anual.
 */
function buildStreamingMultiProfileOptions(basePriceBs = 144, maxQuickProfiles = 6, exchangeRate = 12.3) {
  const limit = Math.max(2, Math.min(20, Math.floor(Number(maxQuickProfiles) || 6)));
  const list = [];
  for (let i = 1; i <= limit; i++) {
    list.push(calculateMultiProfileStreamingPrice(basePriceBs, i, exchangeRate));
  }
  return list;
}

/**
 * #7 Precios por Meses (1 Mes, 3 Meses, 6 Meses y 1 Año) en la misma Ficha de Streaming:
 * Asegura que Netflix tenga 1 Perfil Anual a 144 Bs y Spotify tenga Plan Mensual a 50 Bs,
 * además de las opciones de 1 Mes, 3 Meses, 6 Meses y 1 Año para elegir en la misma ficha.
 */
function buildStreamingDurationPlans(product = {}, exchangeRate = 12.3) {
  const section = String(product.section || '').toLowerCase();
  const slug = String(product.slug || '').toLowerCase();
  if (section !== 'streaming') return [];

  const rate = Number(exchangeRate) > 0 ? Number(exchangeRate) : 12.3;
  const toUsd = (bs) => Number((bs / rate).toFixed(2));
  const pkgs = Array.isArray(product.packages) ? product.packages : [];

  const findPkgForMonths = (months, fallbackId, fallbackName, fallbackPriceBs, fallbackBonus) => {
    const matched =
      pkgs.find((pk) => Number(pk.durationMonths) === months) ||
      pkgs.find((pk) => {
        const n = String(pk.name || '').toLowerCase();
        if (months === 12) return n.includes('anual') || n.includes('12 meses') || n.includes('1 año');
        if (months === 6) return n.includes('6 meses') || n.includes('semestral');
        if (months === 3) return n.includes('3 meses') || n.includes('trimestral');
        if (months === 1) return n.includes('1 mes') || n.includes('mensual') || n.includes('30 días');
        return false;
      });

    const priceBs = matched ? Number(matched.priceBs ?? matched.price ?? fallbackPriceBs) : fallbackPriceBs;
    const labelMap = {
      1: '1 Mes',
      3: '3 Meses',
      6: '6 Meses',
      12: '1 Año',
    };
    const label = labelMap[months] || `${months} Meses`;
    const name = matched ? matched.name : fallbackName;
    const bonus = (matched && matched.bonus) || fallbackBonus;
    const packageId = matched ? matched.id : fallbackId;

    return {
      durationKey: `${months}m`,
      durationLabel: label,
      label,
      months,
      packageId,
      name,
      packageName: name,
      priceBs,
      priceUsd: toUsd(priceBs),
      usdPrice: toUsd(priceBs),
      badge: bonus,
      bonus,
      isHighlighted: months === 12 && slug.includes('netflix') ? true : months === 1 && slug.includes('spotify'),
    };
  };

  if (slug.includes('netflix')) {
    return [
      findPkgForMonths(1, 'nf-1m', '1 Perfil Netflix 4K · 1 Mes (30 Días)', 39, 'Mensual'),
      findPkgForMonths(3, 'nf-3m', '1 Perfil Netflix 4K · 3 Meses', 99, 'Trimestral'),
      findPkgForMonths(6, 'nf-6m', '1 Perfil Netflix 4K · 6 Meses', 125, 'Semestral'),
      findPkgForMonths(12, 'nf-12m-1p', '1 Perfil Anual (12 Meses) · Ultra HD 4K', 144, '🔥 Oferta 144 Bs'),
    ];
  }

  if (slug.includes('spotify')) {
    return [
      findPkgForMonths(1, 'sp-1m', 'Spotify Premium Individual · Mensual (1 Mes)', 50, '🔥 Mensual 50 Bs'),
      findPkgForMonths(3, 'sp-3m', 'Spotify Premium Individual · 3 Meses', 135, 'Trimestral'),
      findPkgForMonths(6, 'sp-6m', 'Spotify Premium Individual · 6 Meses', 250, 'Semestral'),
      findPkgForMonths(12, 'sp-12m', 'Spotify Premium Individual · 1 Año (12 Meses)', 450, 'Anual'),
    ];
  }

  const firstPkg = pkgs[0] || {};
  const basePrice = Number(firstPkg.priceBs || 30);
  const isDefaultAnnual = String(firstPkg.name || '').toLowerCase().includes('anual') || basePrice >= 120;
  const monthlyBs = isDefaultAnnual ? Math.max(25, Math.round(basePrice / 6)) : basePrice;

  return [
    findPkgForMonths(1, firstPkg.id || 'p-1m', `${product.name} · 1 Mes`, monthlyBs, 'Mensual'),
    findPkgForMonths(3, firstPkg.id || 'p-3m', `${product.name} · 3 Meses`, Math.round(monthlyBs * 2.7), 'Ahorra 10%'),
    findPkgForMonths(6, firstPkg.id || 'p-6m', `${product.name} · 6 Meses`, Math.round(monthlyBs * 5.1), 'Ahorra 15%'),
    findPkgForMonths(
      12,
      firstPkg.id || 'p-12m',
      `${product.name} · 1 Año`,
      isDefaultAnnual ? basePrice : Math.round(monthlyBs * 9.5),
      'Anual'
    ),
  ];
}

/**
 * #10 Contador Real de "Cuántas Cuentas Quedan" en la Tienda Pública (Sincronizado con la Bóveda):
 * Cuenta cuántos perfiles/cuentas libres reales hay en `db.streamingVault` para cada servicio de streaming
 * y sincroniza `vaultFreeCount`, `vaultOccupiedCount`, `vaultStockLabel` y `stockCount`.
 */
function syncPublicProductsStockWithVault(products = [], streamingVault = []) {
  const matchPlatformToSlug = (platformRaw = '', slugRaw = '') => {
    const plat = String(platformRaw || '').toLowerCase();
    const slug = String(slugRaw || '').toLowerCase();
    if (!plat || !slug) return false;
    if (slug.includes('netflix') && plat.includes('netflix')) return true;
    if (slug.includes('spotify') && plat.includes('spotify')) return true;
    if (slug.includes('disney') && plat.includes('disney')) return true;
    if (slug.includes('crunchyroll') && plat.includes('crunchyroll')) return true;
    if (slug.includes('prime') && plat.includes('prime')) return true;
    if ((slug === 'max' || slug.includes('hbo')) && (plat.includes('max') || plat.includes('hbo'))) return true;
    if (slug.includes('youtube') && plat.includes('youtube')) return true;
    if (slug.includes('magis') && plat.includes('magis')) return true;
    if (slug.includes('flujo') && plat.includes('flujo')) return true;
    if (slug.includes('vix') && plat.includes('vix')) return true;
    return false;
  };

  return (products || []).map((prod) => {
    if (!prod || String(prod.section || '').toLowerCase() !== 'streaming') {
      return prod;
    }

    let freeSlots = 0;
    let occupiedSlots = 0;
    let totalAccountsForProd = 0;

    for (const acc of streamingVault || []) {
      if (!acc) continue;
      if (matchPlatformToSlug(acc.platform || acc.serviceName, prod.slug)) {
        totalAccountsForProd += 1;
        const slots = acc.profiles || acc.slots || [];
        for (const p of slots) {
          if (!p) continue;
          if (p.status === 'libre') freeSlots += 1;
          else if (p.status === 'ocupado') occupiedSlots += 1;
        }
      }
    }

    // Si el admin marcó manualmente el producto como "A pedido", respetar el estado inmediatamente
    if (prod.forceOnDemand === true) {
      return {
        ...prod,
        stockCount: 0,
        vaultSynced: totalAccountsForProd > 0,
        vaultStockSynced: totalAccountsForProd > 0,
        vaultFreeCount: 0,
        vaultOccupiedCount: occupiedSlots,
        vaultStockLabel: 'A pedido · WhatsApp',
        inStock: false,
      };
    }

    // Si el producto tiene cuentas cargadas en la Bóveda, sincronizar su stock real en vivo con la Bóveda
    if (totalAccountsForProd > 0) {
      const unitWord = String(prod.slug || '').includes('spotify')
        ? freeSlots === 1
          ? 'cuenta disponible hoy en Bóveda'
          : 'cuentas disponibles hoy en Bóveda'
        : freeSlots === 1
        ? 'perfil disponible hoy en Bóveda'
        : 'perfiles disponibles hoy en Bóveda';

      return {
        ...prod,
        stockCount: freeSlots,
        vaultSynced: true,
        vaultStockSynced: true,
        vaultFreeCount: freeSlots,
        vaultOccupiedCount: occupiedSlots,
        vaultStockLabel:
          freeSlots > 0
            ? `En stock (${freeSlots} ${unitWord})`
            : 'A pedido · WhatsApp',
        inStock: prod.status === 'operativo' && freeSlots > 0,
      };
    }

    const fallbackStock = typeof prod.stockCount === 'number' ? prod.stockCount : null;
    return {
      ...prod,
      vaultSynced: false,
      vaultStockSynced: false,
      vaultFreeCount: fallbackStock,
      vaultOccupiedCount: 0,
      vaultStockLabel:
        fallbackStock !== null
          ? fallbackStock > 0
            ? `En stock (${fallbackStock})`
            : 'A pedido'
          : 'Disponible hoy',
      inStock: prod.status === 'operativo' && (fallbackStock === null || fallbackStock > 0),
    };
  });
}

/**
 * #13 Descuento automático si llevan "2 Perfiles (Dúo Familiar / Pareja)" en la misma Ficha de Streaming:
 * Devuelve los planes de 2 Perfiles Dúo con ahorro frente a comprar 2 perfiles por separado.
 */
function buildStreamingDuoProfilePlans(product = {}, exchangeRate = 12.3) {
  const section = String(product.section || '').toLowerCase();
  const slug = String(product.slug || '').toLowerCase();
  if (section !== 'streaming') return [];

  const rate = Number(exchangeRate) > 0 ? Number(exchangeRate) : 12.3;
  const toUsd = (bs) => Number((bs / rate).toFixed(2));
  const pkgs = Array.isArray(product.packages) ? product.packages : [];

  const findDuoPkg = (months, fallbackId, fallbackName, fallbackPriceBs, singlePriceBs) => {
    const matched = pkgs.find((pk) => {
      const n = String(pk.name || '').toLowerCase();
      const isDuo = n.includes('2 perfil') || n.includes('2 cuenta') || n.includes('dúo') || n.includes('duo');
      if (!isDuo) return false;
      if (months === 12) return n.includes('anual') || n.includes('12 meses') || n.includes('1 año');
      if (months === 1) return n.includes('1 mes') || n.includes('mensual') || n.includes('30 días');
      return false;
    });

    const priceBs = matched ? Number(matched.priceBs ?? matched.price ?? fallbackPriceBs) : fallbackPriceBs;
    const regularTwoBs = Number((singlePriceBs * 2).toFixed(2));
    const savingsBs = Math.max(0, Number((regularTwoBs - priceBs).toFixed(2)));

    return {
      duoKey: `duo-${months}m`,
      months,
      profilesCount: 2,
      label: months === 12 ? '👥 2 Perfiles · 1 Año (Dúo)' : '👥 2 Perfiles · 1 Mes (Dúo)',
      packageId: matched ? matched.id : fallbackId,
      name: matched ? matched.name : fallbackName,
      priceBs,
      priceUsd: toUsd(priceBs),
      regularTwoBs,
      savingsBs,
      badge: savingsBs > 0 ? `Ahorras ${savingsBs} Bs` : 'Oferta Dúo',
    };
  };

  if (slug.includes('netflix')) {
    return [
      findDuoPkg(1, 'nf-1m-2p', '2 Perfiles Netflix 4K (Dúo Familiar) · 1 Mes', 69, 39),
      findDuoPkg(12, 'nf-12m-2p', '2 Perfiles Netflix 4K (Dúo Familiar) · Plan Anual (12 Meses)', 260, 144),
    ];
  }

  if (slug.includes('spotify')) {
    return [
      findDuoPkg(1, 'sp-1m-2p', '2 Cuentas Spotify Premium Individual (Pack Pareja) · 1 Mes', 92, 50),
    ];
  }

  const firstPkg = pkgs[0] || {};
  const baseSingle = Number(firstPkg.priceBs || 35);
  const duoMonthly = Math.max(20, Math.round(baseSingle * 2 * 0.88));
  return [
    findDuoPkg(
      1,
      firstPkg.id || 'p-duo-1m',
      `2 Perfiles ${product.name || 'Streaming'} (Dúo Familiar) · 1 Mes`,
      duoMonthly,
      baseSingle
    ),
  ];
}

/**
 * #3: Renovar +1 Mes (+30 días) o +1 Año (+365 días) en 1 clic desde Vencimientos
 * sumando el tiempo directamente desde su fecha de vencimiento actual sin tener que abrir el calendario.
 */
function quickExtendManualRenewal(
  manualRenewals = [],
  streamingVault = [],
  payload = {},
  nowMs = Date.now()
) {
  const { renewalId, extendType, extendMode, addDays, nowMs: payloadNowMs } = payload || {};
  const effectiveNowMs = Number(payloadNowMs) > 0 ? Number(payloadNowMs) : nowMs;
  const item = (manualRenewals || []).find((r) => r && r.id === renewalId);
  if (!item) {
    return { ok: false, error: 'Registro de vencimiento no encontrado.' };
  }

  const rawExtend = String(extendMode || extendType || '1m').toLowerCase();
  const isAnnualExtend =
    rawExtend === '1y' ||
    rawExtend === '1_ano' ||
    rawExtend === 'anual' ||
    Number(addDays) >= 360;
  const daysToAdd = Number(addDays) > 0 ? Number(addDays) : isAnnualExtend ? 365 : 30;

  const currentExpMs = item.expiresAt ? new Date(item.expiresAt).getTime() : effectiveNowMs;
  const baseMs =
    Number.isFinite(currentExpMs) && currentExpMs > effectiveNowMs - 60 * 86400000
      ? currentExpMs
      : effectiveNowMs;
  const newExpIso = new Date(baseMs + daysToAdd * 86400000).toISOString();

  item.expiresAt = newExpIso;
  item.status = 'activo';
  item.paymentStatus = 'pagado';
  item.lastDiscordAlertExpiry = null;

  if (isAnnualExtend) {
    item.billingCycle = 'anual';
    item.billingCycleLabel = 'Anual (1 Año)';
    item.durationDays = 365;
  }

  // Sincronizar con la Bóveda si está vinculado
  if (Array.isArray(streamingVault)) {
    const vaultAcc = streamingVault.find(
      (v) =>
        v &&
        (v.id === item.vaultId ||
          (v.email && String(item.accountDetails || '').toLowerCase().includes(String(v.email).toLowerCase())))
    );
    if (vaultAcc) {
      vaultAcc.expiresAt = newExpIso;
      if (isAnnualExtend) {
        vaultAcc.durationDays = 365;
      }
    }
  }

  return {
    ok: true,
    item,
    daysAdded: daysToAdd,
    addedDays: daysToAdd,
    newExpiresAt: newExpIso,
    newExpiresAtDisplay: formatDateDmy(newExpIso),
  };
}

/**
 * #9: Genera el texto plano de los vencimientos de la semana (<= 7 días, vencidos o pendientes de pago)
 * listo para copiar y pegar en el WhatsApp de control de Jhoel.
 */
function formatWeeklyRenewalsPlainText(manualRenewals = [], arg2 = Date.now(), arg3 = 7) {
  const nowMs = typeof arg2 === 'number' && arg2 > 1000000000 ? arg2 : Date.now();
  const maxDaysWindow = typeof arg3 === 'number' && arg3 > 0 ? arg3 : 7;

  const enriched = (manualRenewals || [])
    .filter((r) => r && r.status !== 'libre')
    .map((r) => {
      if (r.expiresAtDisplay && typeof r.daysLeft === 'number') {
        return {
          ...r,
          daysRemaining: r.daysLeft,
        };
      }
      const e = enrichManualRenewalItem(r, nowMs);
      return {
        ...e,
        daysRemaining: typeof e.daysLeft === 'number' ? e.daysLeft : e.daysRemaining,
      };
    })
    .sort((a, b) => a.daysRemaining - b.daysRemaining);

  const urgentOrWeekly = enriched.filter(
    (r) => r.daysRemaining <= maxDaysWindow || r.paymentStatus === 'pendiente'
  );
  const targetList = urgentOrWeekly.length > 0 ? urgentOrWeekly : enriched;

  const lines = [
    urgentOrWeekly.length > 0
      ? `📋 *CONTROL DE VENCIMIENTOS DE LA SEMANA (${urgentOrWeekly.length}):*`
      : `📋 *PRÓXIMOS VENCIMIENTOS REGISTRADOS (${targetList.length}):*`,
    '',
  ];

  for (const item of targetList) {
    const payTag =
      item.paymentStatus === 'pendiente'
        ? '🔴 Falta pagar'
        : '✅ Ya pagó';
    const daysTag =
      item.daysRemaining < 0
        ? `⚠️ Venció hace ${Math.abs(item.daysRemaining)}d`
        : item.daysRemaining === 0
        ? '🚨 Vence HOY'
        : `en ${item.daysRemaining}d`;
    const priceTag = Number(item.salePriceBs) > 0 ? ` · ${Number(item.salePriceBs).toFixed(2)} Bs` : '';
    lines.push(
      `• *${item.customerName}* — ${item.productName} (${item.billingCycleLabel || 'Mensual'}) | Vence: *${item.expiresAtDisplay}* (${daysTag}) | ${payTag}${priceTag}`
    );
  }

  if (targetList.length === 0) {
    lines.push('• Sin cuentas por vencer esta semana.');
  }

  return {
    text: lines.join('\n'),
    count: urgentOrWeekly.length,
    urgentCount: urgentOrWeekly.length,
    totalCount: enriched.length,
  };
}

/**
 * #11: Armar Combo de 2 servicios distintos en el catálogo (ej. Netflix + Spotify por +45 Bs)
 * dentro de la misma ficha de Streaming con un descuento directo por llevar ambos.
 */
function buildCrossServiceStreamingCombos(product = {}, allProducts = [], exchangeRate = 12.3) {
  const section = String(product.section || '').toLowerCase();
  const slug = String(product.slug || '').toLowerCase();
  if (section !== 'streaming') return [];

  const rate = Number(exchangeRate) > 0 ? Number(exchangeRate) : 12.3;
  const toUsd = (bs) => Number((bs / rate).toFixed(2));
  const withAliases = (list) =>
    list.map((c) => ({
      ...c,
      label: c.title,
      addonPriceBs: c.comboPriceBs,
      addonPriceUsd: c.comboPriceUsd,
    }));

  if (slug.includes('netflix')) {
    return withAliases([
      {
        id: 'combo-add-spotify-1m',
        addonSlug: 'spotify',
        title: '➕ Agregar Spotify Premium Individual (1 Mes)',
        shortLabel: '+ Spotify Premium (1 Mes)',
        regularPriceBs: 50,
        comboPriceBs: 45,
        comboPriceUsd: toUsd(45),
        savingsBs: 5,
        badge: '🔥 +45 Bs (Ahorras 5 Bs)',
        description: 'Llévate tu cuenta de Spotify Premium sin anuncios junto con tu Netflix.',
      },
      {
        id: 'combo-add-disney-1m',
        addonSlug: 'disney-plus',
        title: '➕ Agregar Disney+ Premium (1 Perfil · 1 Mes)',
        shortLabel: '+ Disney+ Premium (1 Mes)',
        regularPriceBs: 45,
        comboPriceBs: 38,
        comboPriceUsd: toUsd(38),
        savingsBs: 7,
        badge: '✨ +38 Bs (Ahorras 7 Bs)',
        description: 'Suma 1 perfil de Disney+ con ESPN en vivo a tu pedido.',
      },
    ]);
  }

  if (slug.includes('spotify')) {
    return withAliases([
      {
        id: 'combo-add-netflix-1m',
        addonSlug: 'netflix',
        title: '➕ Agregar Netflix 4K Ultra HD (1 Perfil · 1 Mes)',
        shortLabel: '+ Netflix 4K (1 Perfil · 1 Mes)',
        regularPriceBs: 35,
        comboPriceBs: 30,
        comboPriceUsd: toUsd(30),
        savingsBs: 5,
        badge: '🔥 +30 Bs (Ahorras 5 Bs)',
        description: 'Suma 1 perfil privado de Netflix 4K con PIN por 30 días.',
      },
      {
        id: 'combo-add-netflix-12m',
        addonSlug: 'netflix',
        title: '➕ Agregar Netflix 4K Ultra HD (1 Perfil · 1 Año)',
        shortLabel: '+ Netflix 4K (1 Perfil · 1 Año)',
        regularPriceBs: 144,
        comboPriceBs: 135,
        comboPriceUsd: toUsd(135),
        savingsBs: 9,
        badge: '⭐ +135 Bs (Ahorras 9 Bs)',
        description: 'Suma 1 perfil de Netflix 4K por todo el año con garantía.',
      },
    ]);
  }

  return withAliases([
    {
      id: 'combo-add-spotify-1m',
      addonSlug: 'spotify',
      title: '➕ Agregar Spotify Premium Individual (1 Mes)',
      shortLabel: '+ Spotify Premium (1 Mes)',
      regularPriceBs: 50,
      comboPriceBs: 45,
      comboPriceUsd: toUsd(45),
      savingsBs: 5,
      badge: '🔥 +45 Bs (Ahorras 5 Bs)',
      description: 'Suma Spotify Premium Individual por 1 mes con descuento.',
    },
    {
      id: 'combo-add-netflix-1m',
      addonSlug: 'netflix',
      title: '➕ Agregar Netflix 4K Ultra HD (1 Perfil · 1 Mes)',
      shortLabel: '+ Netflix 4K (1 Perfil · 1 Mes)',
      regularPriceBs: 35,
      comboPriceBs: 30,
      comboPriceUsd: toUsd(30),
      savingsBs: 5,
      badge: '🔥 +30 Bs (Ahorras 5 Bs)',
      description: 'Suma 1 perfil privado de Netflix 4K por 1 mes.',
    },
  ]);
}

/**
 * #17: Resumen de ganancias por mes (Noviembre, Diciembre, etc.)
 * Agrupa ventas brutas (Web + Bóveda/WhatsApp), costos de proveedores, comisiones a revendedores
 * y ganancia limpia por mes (`YYYY-MM`) además del total histórico (`all`).
 */
function calculateMonthlyFinancialBreakdown(
  ordersOrOpts = [],
  streamingVaultArg = [],
  manualRenewalsArg = [],
  manualCommissionsArg = [],
  gamesArg = [],
  nowMsArg = Date.now()
) {
  const isOptsObj =
    ordersOrOpts &&
    !Array.isArray(ordersOrOpts) &&
    typeof ordersOrOpts === 'object';
  const orders = isOptsObj ? ordersOrOpts.orders || [] : ordersOrOpts || [];
  const streamingVault = isOptsObj
    ? ordersOrOpts.streamingVault || []
    : streamingVaultArg || [];
  const manualCommissions = isOptsObj
    ? ordersOrOpts.manualCommissions || []
    : manualCommissionsArg || [];
  const games = isOptsObj ? ordersOrOpts.games || [] : gamesArg || [];
  const nowMs = isOptsObj && ordersOrOpts.nowMs ? ordersOrOpts.nowMs : nowMsArg;

  const MONTH_NAMES_ES = [
    'Enero',
    'Febrero',
    'Marzo',
    'Abril',
    'Mayo',
    'Junio',
    'Julio',
    'Agosto',
    'Septiembre',
    'Octubre',
    'Noviembre',
    'Diciembre',
  ];

  const toMonthKey = (isoOrDate) => {
    const d = isoOrDate ? new Date(isoOrDate) : new Date(nowMs);
    const validDate = Number.isFinite(d.getTime()) ? d : new Date(nowMs);
    const y = validDate.getUTCFullYear();
    const m = String(validDate.getUTCMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  };

  const formatMonthLabel = (monthKey) => {
    const [y, m] = String(monthKey || '').split('-');
    const mIdx = Math.max(0, Math.min(11, (parseInt(m, 10) || 1) - 1));
    return `${MONTH_NAMES_ES[mIdx]} ${y}`;
  };

  const pkgCostMap = new Map();
  for (const g of games || []) {
    for (const p of (g && g.packages) || []) {
      if (p && p.id) {
        pkgCostMap.set(p.id, Number(p.providerCostBs || Number(p.priceBs || 0) * 0.78));
      }
    }
  }

  const monthBuckets = new Map();
  const ensureBucket = (monthKey) => {
    if (!monthBuckets.has(monthKey)) {
      const lbl = formatMonthLabel(monthKey);
      monthBuckets.set(monthKey, {
        monthKey,
        monthLabel: lbl,
        label: lbl,
        webSalesBs: 0,
        webCostBs: 0,
        webOrdersCount: 0,
        vaultSalesBs: 0,
        vaultCostBs: 0,
        vaultSalesCount: 0,
        grossSalesBs: 0,
        grossRevenueBs: 0,
        totalCostBs: 0,
        providerCostBs: 0,
        resellerCommissionsBs: 0,
        netProfitBeforeCommissionsBs: 0,
        netProfitBs: 0,
        totalSalesCount: 0,
        ordersCount: 0,
      });
    }
    return monthBuckets.get(monthKey);
  };

  // Asegurar siempre el mes actual
  const currentMonthKey = toMonthKey(nowMs);
  ensureBucket(currentMonthKey);

  // 1) Pedidos Web entregados
  for (const o of orders || []) {
    if (!o || o.status !== 'entregado') continue;
    const mk = toMonthKey(o.deliveredAt || o.createdAt || nowMs);
    const b = ensureBucket(mk);
    const sale = Math.max(0, Number(o.amountBs || 0));
    const cost =
      o.providerCostBs !== undefined && o.providerCostBs !== null && String(o.providerCostBs).trim() !== ''
        ? Math.max(0, Number(o.providerCostBs))
        : pkgCostMap.has(o.packageId)
        ? pkgCostMap.get(o.packageId)
        : Number((sale * 0.78).toFixed(2));
    b.webSalesBs += sale;
    b.webCostBs += cost;
    b.webOrdersCount += 1;
  }

  // 2) Cuentas de la Bóveda (gasto e ingresos por perfiles vendidos)
  for (const acc of streamingVault || []) {
    if (!acc) continue;
    const fin = calculateVaultAccountFinancials(acc, nowMs);
    const accMonthKey = toMonthKey(acc.purchasedFromProviderAt || acc.createdAt || nowMs);
    const accBucket = ensureBucket(accMonthKey);
    accBucket.vaultCostBs += fin.costBs;

    for (const slot of acc.profiles || acc.slots || []) {
      if (!slot || slot.status !== 'ocupado') continue;
      const slotMonthKey = toMonthKey(slot.soldAt || slot.assignedAt || acc.createdAt || nowMs);
      const sb = ensureBucket(slotMonthKey);
      const slotSale =
        slot.salePriceBs !== undefined && Number(slot.salePriceBs) > 0
          ? Number(slot.salePriceBs)
          : acc.defaultSalePriceBs !== undefined && Number(acc.defaultSalePriceBs) > 0
          ? Number(acc.defaultSalePriceBs)
          : fin.defaultSlotPrice;
      sb.vaultSalesBs += slotSale;
      sb.vaultSalesCount += 1;
    }
  }

  // 3) Comisiones a Revendedores / Cajeros
  for (const com of manualCommissions || []) {
    if (!com) continue;
    const mk = toMonthKey(com.createdAt || nowMs);
    const b = ensureBucket(mk);
    b.resellerCommissionsBs += Math.max(0, Number(com.amountBs || 0));
  }

  // Redondear y calcular totales por mes y global
  const allTotal = {
    monthKey: 'all',
    monthLabel: 'Histórico Total (Todos los Meses)',
    label: 'Histórico Total (Todos los Meses)',
    webSalesBs: 0,
    webCostBs: 0,
    webOrdersCount: 0,
    vaultSalesBs: 0,
    vaultCostBs: 0,
    vaultSalesCount: 0,
    grossSalesBs: 0,
    grossRevenueBs: 0,
    totalCostBs: 0,
    providerCostBs: 0,
    resellerCommissionsBs: 0,
    netProfitBeforeCommissionsBs: 0,
    netProfitBs: 0,
    totalSalesCount: 0,
    ordersCount: 0,
  };

  const monthsList = Array.from(monthBuckets.values()).sort((a, b) =>
    b.monthKey.localeCompare(a.monthKey)
  );

  for (const b of monthsList) {
    b.webSalesBs = Number(b.webSalesBs.toFixed(2));
    b.webCostBs = Number(b.webCostBs.toFixed(2));
    b.vaultSalesBs = Number(b.vaultSalesBs.toFixed(2));
    b.vaultCostBs = Number(b.vaultCostBs.toFixed(2));
    b.grossSalesBs = Number((b.webSalesBs + b.vaultSalesBs).toFixed(2));
    b.grossRevenueBs = b.grossSalesBs;
    b.totalCostBs = Number((b.webCostBs + b.vaultCostBs).toFixed(2));
    b.providerCostBs = b.totalCostBs;
    b.resellerCommissionsBs = Number(b.resellerCommissionsBs.toFixed(2));
    b.netProfitBeforeCommissionsBs = Number((b.grossSalesBs - b.totalCostBs).toFixed(2));
    b.netProfitBs = Number((b.netProfitBeforeCommissionsBs - b.resellerCommissionsBs).toFixed(2));
    b.totalSalesCount = b.webOrdersCount + b.vaultSalesCount;
    b.ordersCount = b.totalSalesCount;

    allTotal.webSalesBs += b.webSalesBs;
    allTotal.webCostBs += b.webCostBs;
    allTotal.webOrdersCount += b.webOrdersCount;
    allTotal.vaultSalesBs += b.vaultSalesBs;
    allTotal.vaultCostBs += b.vaultCostBs;
    allTotal.vaultSalesCount += b.vaultSalesCount;
    allTotal.resellerCommissionsBs += b.resellerCommissionsBs;
  }

  allTotal.webSalesBs = Number(allTotal.webSalesBs.toFixed(2));
  allTotal.webCostBs = Number(allTotal.webCostBs.toFixed(2));
  allTotal.vaultSalesBs = Number(allTotal.vaultSalesBs.toFixed(2));
  allTotal.vaultCostBs = Number(allTotal.vaultCostBs.toFixed(2));
  allTotal.grossSalesBs = Number((allTotal.webSalesBs + allTotal.vaultSalesBs).toFixed(2));
  allTotal.grossRevenueBs = allTotal.grossSalesBs;
  allTotal.totalCostBs = Number((allTotal.webCostBs + allTotal.vaultCostBs).toFixed(2));
  allTotal.providerCostBs = allTotal.totalCostBs;
  allTotal.resellerCommissionsBs = Number(allTotal.resellerCommissionsBs.toFixed(2));
  allTotal.netProfitBeforeCommissionsBs = Number(
    (allTotal.grossSalesBs - allTotal.totalCostBs).toFixed(2)
  );
  allTotal.netProfitBs = Number(
    (allTotal.netProfitBeforeCommissionsBs - allTotal.resellerCommissionsBs).toFixed(2)
  );
  allTotal.totalSalesCount = allTotal.webOrdersCount + allTotal.vaultSalesCount;
  allTotal.ordersCount = allTotal.totalSalesCount;

  return {
    currentMonthKey,
    allTotal,
    totals: allTotal,
    months: monthsList,
  };
}

// ============================================================================
// NUEVO LOTE DE MEJORAS SELECCIONADAS POR JHOEL (WEB + PANEL ADMIN):
// #2, #4, #5, #6, #7, #9, #10, #15, #16, #17, #18 (5 Perfiles = 600 Bs),
// #20, #21, #23, #25, #26 (Manual Multi-Perfiles), #27, #28, #29, #30,
// #32, #35, #38, #39, #42, #43, #50
// ============================================================================

/**
 * #2: Calculadora de ahorro anual en Netflix (144 Bs el año = 12 Bs al mes vs pagar mes a mes, y 5 Perfiles a 600 Bs).
 */
function calculateNetflixAnnualSavingsComparison(product = {}, exchangeRate = 12.3) {
  const rate = Number(exchangeRate) > 0 ? Number(exchangeRate) : 12.3;
  const pkgs = Array.isArray(product && product.packages) ? product.packages : [];

  const monthlyPkg = pkgs.find((p) => {
    const n = String(p.name || '').toLowerCase();
    return (Number(p.durationMonths) === 1 || n.includes('1 mes')) && !n.includes('2 perfil') && !n.includes('5 perfil');
  });
  const annual1pPkg = pkgs.find((p) => {
    const n = String(p.name || '').toLowerCase();
    return (Number(p.durationMonths) === 12 || n.includes('anual') || n.includes('12 meses')) && !n.includes('2 perfil') && !n.includes('5 perfil') && !n.includes('completa');
  });
  const annual5pPkg = pkgs.find((p) => {
    const n = String(p.name || '').toLowerCase();
    return n.includes('5 perfil') || n.includes('cuenta completa');
  });

  const monthly1pBs = monthlyPkg ? Number(monthlyPkg.priceBs || 35) : 35;
  const annual1pBs = annual1pPkg ? Number(annual1pPkg.priceBs || 144) : 144;
  const annual5pBs = annual5pPkg ? Number(annual5pPkg.priceBs || 600) : 600;

  const twelveMonthsSeparateBs = Number((monthly1pBs * 12).toFixed(2));
  const effectiveMonthlyInAnnualBs = Number((annual1pBs / 12).toFixed(2));
  const annualSavings1pBs = Math.max(0, Number((twelveMonthsSeparateBs - annual1pBs).toFixed(2)));
  const annualSavingsPct =
    twelveMonthsSeparateBs > 0 ? Math.round((annualSavings1pBs / twelveMonthsSeparateBs) * 100) : 66;

  const fiveProfilesSeparateBs = Number((annual1pBs * 5).toFixed(2)); // 720 Bs
  const fiveProfilesSavingsBs = Math.max(0, Number((fiveProfilesSeparateBs - annual5pBs).toFixed(2))); // 120 Bs
  const perProfileInFullPackYearBs = Number((annual5pBs / 5).toFixed(2)); // 120 Bs/año c/u
  const perProfileInFullPackMonthBs = Number((annual5pBs / 5 / 12).toFixed(2)); // 10 Bs/mes c/u

  return {
    monthly1pBs,
    twelveMonthsSeparateBs,
    annual1pBs,
    annual1pUsd: Number((annual1pBs / rate).toFixed(2)),
    effectiveMonthlyInAnnualBs,
    annualSavings1pBs,
    annualSavingsPct,
    annual5pBs,
    annual5pUsd: Number((annual5pBs / rate).toFixed(2)),
    fiveProfilesSeparateBs,
    fiveProfilesSavingsBs,
    perProfileInFullPackYearBs,
    perProfileInFullPackMonthBs,
  };
}

/**
 * #18: Comparador claro entre 1 Perfil Individual (144 Bs), 2 a 4 Perfiles (288/432/576 Bs) y Cuenta Completa 5 Perfiles (600 Bs).
 */
function buildStreamingProfileVsFullComparison(product = {}, exchangeRate = 12.3) {
  const rate = Number(exchangeRate) > 0 ? Number(exchangeRate) : 12.3;
  const slug = String((product && product.slug) || '').toLowerCase();
  const isNetflix = slug.includes('netflix') || /netflix/i.test(String(product && product.name));

  if (!isNetflix) {
    const pkgs = Array.isArray(product && product.packages) ? product.packages : [];
    const baseBs = pkgs[0] ? Number(pkgs[0].priceBs || 50) : 50;
    return [
      {
        key: '1p',
        title: '👤 1 Cuenta / Perfil Individual',
        profilesCount: 1,
        priceBs: baseBs,
        priceUsd: Number((baseBs / rate).toFixed(2)),
        perProfileBs: baseBs,
        devicesText: '1 dispositivo / uso personal',
        pinText: 'Acceso privado garantizado',
        idealFor: 'Uso personal',
        highlight: false,
      },
      {
        key: '2p',
        title: '👥 2 Cuentas / Perfiles',
        profilesCount: 2,
        priceBs: Number((baseBs * 2).toFixed(2)),
        priceUsd: Number(((baseBs * 2) / rate).toFixed(2)),
        perProfileBs: baseBs,
        devicesText: '2 dispositivos simultáneos',
        pinText: '2 accesos independientes',
        idealFor: 'Pareja / Amigos',
        highlight: true,
      },
      {
        key: '3p',
        title: '👥 3 Cuentas / Perfiles',
        profilesCount: 3,
        priceBs: Number((baseBs * 3).toFixed(2)),
        priceUsd: Number(((baseBs * 3) / rate).toFixed(2)),
        perProfileBs: baseBs,
        devicesText: '3 dispositivos simultáneos',
        pinText: '3 accesos independientes',
        idealFor: 'Familia / Hermanos',
        highlight: false,
      },
    ];
  }

  return [
    {
      key: '1p',
      title: '👤 1 Perfil Individual · 1 Año',
      profilesCount: 1,
      priceBs: 144,
      priceUsd: Number((144 / rate).toFixed(2)),
      perProfileBs: 144,
      monthlyEquivBs: 12,
      devicesText: '1 pantalla a la vez en 4K Ultra HD',
      pinText: '1 Perfil con tu propio PIN de 4 dígitos',
      idealFor: 'Uso personal todo el año (Sale a 12 Bs/mes)',
      badge: '🔥 Más Vendido · 12 Bs/mes',
      highlight: false,
    },
    {
      key: '2p_4p',
      title: '👥 2, 3 o 4 Perfiles · 1 Año',
      profilesCount: 2,
      priceBs: 288,
      priceRangeLabel: '2P: 288 Bs · 3P: 432 Bs · 4P: 576 Bs',
      priceUsd: Number((288 / rate).toFixed(2)),
      perProfileBs: 144,
      monthlyEquivBs: 12,
      devicesText: '2 a 4 pantallas simultáneas en 4K',
      pinText: 'Cada perfil con su propio PIN privado',
      idealFor: 'Pareja, hermanos o compartir gastos (144 Bs c/u)',
      badge: '144 + 144 = 288 Bs',
      highlight: false,
    },
    {
      key: '5p_full',
      title: '👑 Cuenta Completa (5 Perfiles) · 1 Año',
      profilesCount: 5,
      priceBs: 600,
      regularSumBs: 720,
      savingsBs: 120,
      priceUsd: Number((600 / rate).toFixed(2)),
      perProfileBs: 120,
      monthlyEquivBs: 10,
      devicesText: 'Los 5 perfiles completos de la cuenta 4K',
      pinText: '5 perfiles con PIN para toda tu familia',
      idealFor: 'Casa completa o entre 5 amigos (Sale a 120 Bs el año c/u = 10 Bs/mes)',
      badge: '💎 Promo 5 Perfiles a 600 Bs (Ahorras 120 Bs)',
      highlight: true,
    },
  ];
}

/**
 * #21: Separa un texto de credenciales entregadas en Correo, Contraseña, Perfil y PIN
 * para mostrar botones de copiado de 1 toque en el celular.
 */
function parseCredentialsParts(rawCredentials = '') {
  const raw = String(rawCredentials || '').trim();
  if (!raw) {
    return { raw: '', email: '', password: '', profile: '', pin: '', hasParts: false };
  }

  const emailMatch =
    raw.match(/(?:correo|email|usuario|user|cuenta)\s*[:=-]\s*([^\s|,;]+)/i) ||
    raw.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
  const passMatch = raw.match(/(?:contra(?:seña|sena)?|clave|pass(?:word)?)\s*[:=-]\s*([^\s|,;]+)/i);
  const pinMatch = raw.match(/(?:pin)\s*[:=-]?\s*(\d{4,6})/i);
  const profMatch =
    raw.match(/(?:perfil|acceso|slot)\s*[:=-]?\s*([^|\n,;]+)/i) ||
    (raw.toLowerCase().includes('cuenta completa') ? [null, 'Cuenta Completa'] : null);

  const email = emailMatch ? String(emailMatch[1]).trim() : '';
  const password = passMatch ? String(passMatch[1]).trim() : '';
  const pin = pinMatch ? String(pinMatch[1]).trim() : '';
  const profile = profMatch ? String(profMatch[1]).trim() : '';

  return {
    raw,
    email,
    password,
    profile,
    pin,
    hasParts: Boolean(email || password || pin),
  };
}

/**
 * #17: Detector automático de errores de dedo al escribir correos (@gamil.com, @hotmial.com, etc.).
 */
const EMAIL_DOMAIN_TYPO_MAP = {
  'gamil.com': 'gmail.com',
  'gmial.com': 'gmail.com',
  'gmal.com': 'gmail.com',
  'gmail.con': 'gmail.com',
  'gmail.co': 'gmail.com',
  'gmail.cm': 'gmail.com',
  'gmai.com': 'gmail.com',
  'hotmial.com': 'hotmail.com',
  'hotmal.com': 'hotmail.com',
  'hotmail.con': 'hotmail.com',
  'hotmai.com': 'hotmail.com',
  'outlok.com': 'outlook.com',
  'outlook.con': 'outlook.com',
  'yaho.com': 'yahoo.com',
  'yahoo.con': 'yahoo.com',
  'icloud.con': 'icloud.com',
};

function detectEmailTypoSuggestion(rawInput = '') {
  const text = String(rawInput || '').trim();
  if (!text || !text.includes('@')) {
    return { hasTypo: false, originalEmail: text, suggestedEmail: null, message: '' };
  }

  // Extraer posible correo dentro del texto
  const emailMatch = text.match(/([a-zA-Z0-9._%+-]+)@([a-zA-Z0-9.-]+)/);
  if (!emailMatch) {
    return { hasTypo: false, originalEmail: text, suggestedEmail: null, message: '' };
  }

  const localPart = emailMatch[1];
  const domainPart = String(emailMatch[2] || '').toLowerCase();
  const fixedDomain = EMAIL_DOMAIN_TYPO_MAP[domainPart];

  if (!fixedDomain) {
    return { hasTypo: false, originalEmail: emailMatch[0], suggestedEmail: null, message: '' };
  }

  const suggestedEmail = `${localPart}@${fixedDomain}`;
  const replacedFullText = text.replace(emailMatch[0], suggestedEmail);

  return {
    hasTypo: true,
    originalEmail: emailMatch[0],
    wrongDomain: domainPart,
    fixedDomain,
    suggestedEmail,
    replacedFullText,
    message: `⚠️ Ojo: escribiste "@${domainPart}". ¿Quisiste poner "${suggestedEmail}"?`,
  };
}

/**
 * #6: Buscador rápido de pedidos por número de WhatsApp, Correo o Código #GR-...
 * (sin exponer contraseñas completas en la consulta pública, solo estado y resumen).
 */
function searchOrdersByContactOrCode(db = {}, queryRaw = '') {
  const q = String(queryRaw || '').trim().toLowerCase();
  if (!q || q.length < 3) {
    return { ok: false, query: queryRaw, matches: [], error: 'Ingresa al menos 3 letras o números.' };
  }

  const qDigits = q.replace(/\D/g, '');
  const orders = Array.isArray(db.orders) ? db.orders : [];
  const renewals = Array.isArray(db.manualRenewals) ? db.manualRenewals : [];
  const matches = [];

  for (const ord of orders) {
    if (!ord) continue;
    const code = String(ord.code || '').toLowerCase();
    const email = String(ord.userEmail || '').toLowerCase();
    const player = String(ord.playerId || '').toLowerCase();
    const nick = String(ord.userNick || '').toLowerCase();
    const playerDigits = player.replace(/\D/g, '');

    const isMatch =
      code.includes(q) ||
      email.includes(q) ||
      player.includes(q) ||
      nick.includes(q) ||
      (qDigits.length >= 6 && playerDigits.includes(qDigits));

    if (isMatch) {
      const statusLabel =
        ord.status === 'entregado'
          ? '✅ ¡Entregado!'
          : ord.status === 'rechazado'
          ? '❌ Rechazado / Observado'
          : '⏳ En revisión por Caja (Jhoel)';
      matches.push({
        source: 'pedido_web',
        code: ord.code || '#GR-WEB',
        customerLabel: ord.userNick || ord.userEmail || 'Cliente',
        gameName: ord.gameName || 'Producto',
        packageName: ord.packageName || '',
        amountBs: Number(ord.amountBs || 0),
        status: ord.status || 'pendiente',
        statusLabel,
        dateDisplay: formatDateDmy(ord.deliveredAt || ord.createdAt),
        hasCredentials: Boolean(ord.deliveredCredentials && ord.status === 'entregado'),
      });
    }
  }

  for (const ren of renewals) {
    if (!ren || ren.status === 'libre') continue;
    const cName = String(ren.customerName || '').toLowerCase();
    const wa = String(ren.whatsapp || '').replace(/\D/g, '');
    const accDet = String(ren.accountDetails || '').toLowerCase();

    const isMatch =
      cName.includes(q) ||
      (qDigits.length >= 6 && wa.includes(qDigits)) ||
      (q.includes('@') && accDet.includes(q));

    if (isMatch) {
      const enriched = enrichManualRenewalItem(ren);
      matches.push({
        source: 'suscripcion_activa',
        code: `VENC-${String(ren.id || '').slice(-4).toUpperCase()}`,
        customerLabel: ren.customerName || 'Cliente WhatsApp',
        gameName: ren.productName || 'Streaming',
        packageName: `${enriched.billingCycleLabel} · Vence: ${enriched.expiresAtDisplay} (${enriched.daysLeft}d)`,
        amountBs: enriched.salePriceBs,
        status: 'entregado',
        statusLabel: `✅ Activo · Vence el ${enriched.expiresAtDisplay}`,
        dateDisplay: enriched.expiresAtDisplay,
        hasCredentials: true,
      });
    }
  }

  return {
    ok: true,
    query: queryRaw,
    count: matches.length,
    matches: matches.slice(0, 15),
  };
}

/**
 * #7: Calcula hace cuánto tiempo salió la última entrega real (global y por producto).
 */
function computeLastRealDeliveryStats(db = {}, nowMs = Date.now()) {
  const orders = Array.isArray(db.orders) ? db.orders : [];
  const vault = Array.isArray(db.streamingVault) ? db.streamingVault : [];
  const renewals = Array.isArray(db.manualRenewals) ? db.manualRenewals : [];

  const formatAgo = (tsMs) => {
    if (!tsMs || !Number.isFinite(tsMs)) return 'Entregas activas hoy';
    const diffMin = Math.max(2, Math.floor((nowMs - tsMs) / 60000));
    if (diffMin < 60) return `Hace ${diffMin} min`;
    const diffHours = Math.floor(diffMin / 60);
    if (diffHours < 24) return `Hace ${diffHours} h`;
    const diffDays = Math.floor(diffHours / 24);
    return diffDays === 1 ? 'Ayer' : `Hace ${diffDays} días`;
  };

  const byProductKey = {};
  let latestGlobalMs = 0;
  let totalDeliveredCount = 0;

  const registerTs = (nameOrSlug, isoStr) => {
    const ms = isoStr ? new Date(isoStr).getTime() : 0;
    if (!Number.isFinite(ms) || ms <= 0) return;
    totalDeliveredCount += 1;
    if (ms > latestGlobalMs) latestGlobalMs = ms;
    const key = String(nameOrSlug || '').toLowerCase();
    if (!byProductKey[key] || ms > byProductKey[key]) {
      byProductKey[key] = ms;
    }
  };

  for (const o of orders) {
    if (o && o.status === 'entregado') {
      registerTs(o.gameSlug || o.gameName, o.deliveredAt || o.createdAt);
    }
  }
  for (const acc of vault) {
    if (!acc) continue;
    for (const s of acc.profiles || acc.slots || []) {
      if (s && s.status === 'ocupado') {
        registerTs(acc.platform || acc.serviceName, s.soldAt || s.assignedAt || acc.createdAt);
      }
    }
  }
  for (const r of renewals) {
    if (r && r.status !== 'libre') {
      registerTs(r.productName, r.createdAt);
    }
  }

  return {
    totalDeliveredCount,
    latestGlobalAgo: formatAgo(latestGlobalMs),
    getForProduct(product = {}) {
      const slug = String(product.slug || '').toLowerCase();
      const name = String(product.name || '').toLowerCase();
      let bestMs = byProductKey[slug] || byProductKey[name] || 0;
      if (!bestMs) {
        for (const [k, ms] of Object.entries(byProductKey)) {
          if ((slug && k.includes(slug)) || (name && k.includes(name.split(' ')[0]))) {
            if (ms > bestMs) bestMs = ms;
          }
        }
      }
      return {
        hasRecent: bestMs > 0,
        agoLabel: bestMs > 0 ? `⚡ Última entrega real: ${formatAgo(bestMs)}` : '⚡ Entrega verificada en ~4 min por Caja',
      };
    },
  };
}

/**
 * #10: Construye la fila destacada de "Cuentas y Planes Anuales (1 Año)" para la portada.
 */
function buildAnnualPlansShowcase(products = [], exchangeRate = 12.3) {
  const rate = Number(exchangeRate) > 0 ? Number(exchangeRate) : 12.3;
  const items = [];

  for (const prod of products || []) {
    if (!prod || prod.status === 'oculto') continue;
    const pkgs = Array.isArray(prod.packages) ? prod.packages : [];
    for (const pkg of pkgs) {
      if (!pkg) continue;
      const n = String(pkg.name || '').toLowerCase();
      const isAnnual =
        Number(pkg.durationMonths) === 12 ||
        n.includes('anual') ||
        n.includes('12 meses') ||
        n.includes('1 año') ||
        n.includes('3 años');
      if (!isAnnual) continue;

      const isFiveProfilesNf =
        String(prod.slug || '').includes('netflix') && (n.includes('5 perfil') || n.includes('cuenta completa'));
      const priceBs = isFiveProfilesNf ? 600 : Number(pkg.priceBs || 144);
      const monthlyEquivalentBs = Number((priceBs / 12).toFixed(2));

      items.push({
        productId: prod.id,
        productSlug: prod.slug,
        productName: prod.name,
        productImage: prod.image,
        section: prod.section || 'streaming',
        packageId: pkg.id,
        packageName: pkg.name,
        priceBs,
        priceUsd: Number((priceBs / rate).toFixed(2)),
        monthlyEquivalentBs,
        bonus: isFiveProfilesNf
          ? '👑 5 Perfiles a 600 Bs (10 Bs/mes c/u)'
          : pkg.bonus || `Sale a ${monthlyEquivalentBs} Bs/mes`,
        inStock: prod.inStock !== false,
      });
    }
  }

  return items;
}

/**
 * #15: Plantillas de Tarjeta de Regalo Personalizada para Cumpleaños / Amigos / Pareja.
 */
const GIFT_CARD_TEMPLATES = [
  {
    id: 'cumple_gamer',
    label: '🎂 ¡Feliz Cumpleaños Gamer!',
    badge: '🎂 Cumpleaños',
    defaultMessage: '¡Feliz cumple bro! Que disfrutes tu cuenta / recarga al máximo 🎮🔥',
  },
  {
    id: 'duo_squad',
    label: '🔥 Para mi Dúo / Squad VIP',
    badge: '🔥 Dúo / Squad',
    defaultMessage: 'Un regalito para que viciemos o maratoneemos sin excusas ⚡🙌',
  },
  {
    id: 'regalo_especial',
    label: '💖 Regalo Especial para Ti',
    badge: '💖 Especial',
    defaultMessage: 'Te mando este regalo con mucho cariño, ¡que lo disfrutes! ✨',
  },
];

function normalizeOrderGiftCard(payload = {}) {
  const isGift =
    payload.isGiftCard === '1' ||
    payload.isGiftCard === 'true' ||
    payload.isGiftCard === true ||
    payload.modality === 'gift';
  if (!isGift) return null;

  const tplId = String(payload.giftTemplateId || 'cumple_gamer').trim();
  const tpl = GIFT_CARD_TEMPLATES.find((t) => t.id === tplId) || GIFT_CARD_TEMPLATES[0];
  const fromName = String(payload.giftFromName || '').trim().slice(0, 50) || 'Un amigo';
  const toName = String(payload.giftToName || '').trim().slice(0, 50) || 'Para ti';
  const message =
    String(payload.giftMessage || '').trim().slice(0, 220) || tpl.defaultMessage;

  return {
    enabled: true,
    templateId: tpl.id,
    templateLabel: tpl.label,
    badge: tpl.badge,
    fromName,
    toName,
    message,
  };
}

/**
 * #16: Devuelve preguntas reales respondidas por Jhoel para mostrar debajo de los planes en la ficha de producto.
 */
function buildAnsweredCustomerQuestionsForProduct(product = {}, customerQuestions = []) {
  const slug = String((product && product.slug) || '').toLowerCase();
  const section = String((product && product.section) || '').toLowerCase();

  const fromDb = (customerQuestions || [])
    .filter((q) => q && q.answer && String(q.answer).trim() !== '')
    .filter((q) => {
      if (!q.gameSlug) return true;
      return String(q.gameSlug).toLowerCase() === slug;
    })
    .map((q) => ({
      id: q.id,
      userNick: q.userNick || 'Cliente Verificado',
      question: q.question,
      answer: q.answer,
      answeredBy: q.answeredBy || 'Jhoel (Caja)',
      dateDisplay: formatDateDmy(q.answeredAt || q.createdAt),
    }));

  const curated = [];
  if (slug.includes('netflix')) {
    curated.push(
      {
        id: 'faq-nf-1',
        userNick: 'Sebastián M.',
        question: '¿Si llevo 2, 3 o 4 perfiles cómo sale el precio? ¿Y los 5 perfiles?',
        answer:
          'Cada perfil anual cuesta 144 Bs (así que 2 perfiles = 288 Bs, 3 perfiles = 432 Bs, 4 perfiles = 576 Bs). Y si te llevas la Cuenta Completa de 5 Perfiles por 1 Año te la dejo en 600 Bs (te ahorras 120 Bs).',
        answeredBy: 'Jhoel · Caja Oficial',
        dateDisplay: 'Verificado',
      },
      {
        id: 'faq-nf-2',
        userNick: 'Carla R.',
        question: '¿El perfil tiene mi propio PIN y funciona en Smart TV en Bolivia?',
        answer:
          'Sí, cada perfil viene con su propio PIN privado de 4 dígitos en calidad 4K Ultra HD y cuenta con garantía real durante todo el tiempo contratado.',
        answeredBy: 'Jhoel · Caja Oficial',
        dateDisplay: 'Verificado',
      }
    );
  } else if (slug.includes('spotify')) {
    curated.push({
      id: 'faq-sp-1',
      userNick: 'Tareck',
      question: '¿El Spotify de 50 Bs es sin anuncios y puedo descargar música?',
      answer:
        'Sí bro, es Spotify Premium Individual a 50 Bs el mes, cero anuncios, saltos ilimitados y descargas offline activas desde el primer minuto.',
      answeredBy: 'Jhoel · Caja Oficial',
      dateDisplay: 'Verificado',
    });
  } else if (section === 'streaming') {
    curated.push({
      id: 'faq-str-1',
      userNick: 'Cliente Bolivia',
      question: '¿En cuánto tiempo me entregas los datos una vez mando el QR o Yape?',
      answer:
        'Apenas verifico tu QR o Binance te paso el correo, contraseña y perfil directo a tu cuenta y por WhatsApp en unos 4 minutos.',
      answeredBy: 'Jhoel · Caja Oficial',
      dateDisplay: 'Verificado',
    });
  } else {
    curated.push({
      id: 'faq-game-1',
      userNick: 'Gamer BO',
      question: '¿Necesito pasar mi contraseña del juego para recargar?',
      answer:
        'En los paquetes por UID solo pones tu ID de jugador y te llega directo a tu cuenta sin pedirte contraseña.',
      answeredBy: 'Jhoel · Caja Oficial',
      dateDisplay: 'Verificado',
    });
  }

  return [...fromDb, ...curated].slice(0, 6);
}

/**
 * #32: Detector de cuentas duplicadas con el mismo correo en la Bóveda de Streaming.
 */
function detectDuplicateVaultAccounts(streamingVault = []) {
  const byEmail = new Map();
  for (const acc of streamingVault || []) {
    if (!acc || !acc.email) continue;
    const key = `${String(acc.platform || '').toLowerCase().trim()}::${String(acc.email || '').toLowerCase().trim()}`;
    if (!byEmail.has(key)) byEmail.set(key, []);
    byEmail.get(key).push(acc);
  }

  const duplicateAccountIds = new Set();
  const duplicatesList = [];
  for (const [, list] of byEmail.entries()) {
    if (list.length > 1) {
      list.forEach((a) => duplicateAccountIds.add(a.id));
      duplicatesList.push({
        email: list[0].email,
        platform: list[0].platform || list[0].serviceName || 'Streaming',
        count: list.length,
        accountIds: list.map((a) => a.id),
      });
    }
  }

  return {
    hasDuplicates: duplicatesList.length > 0,
    duplicatesCount: duplicatesList.length,
    duplicateAccountIds: Array.from(duplicateAccountIds),
    duplicatesList,
    duplicates: duplicatesList,
  };
}

/**
 * #29: Cuenta corriente por Revendedor (Historial de Kennet y otros revendedores):
 * Muestra cuántas ventas trajo cada revendedor, cuánto se le pagó en Efectivo/QR y cuánto queda pendiente.
 */
function buildResellerCurrentAccountsSummary(
  manualCommissions = [],
  manualRenewals = [],
  streamingVault = []
) {
  const map = new Map();

  const ensureReseller = (nameRaw, waRaw = '', roleType = 'revendedor_wa') => {
    const cleanName = String(nameRaw || '').trim();
    if (!cleanName) return null;
    const key = cleanName.toLowerCase();
    if (!map.has(key)) {
      map.set(key, {
        key,
        resellerName: cleanName,
        whatsapp: String(waRaw || '').replace(/\D/g, ''),
        recipientType: roleType,
        salesCount: 0,
        totalCommissionsBs: 0,
        paidBs: 0,
        pendingBs: 0,
        paidCashBs: 0,
        paidQrBs: 0,
        historyItems: [],
      });
    }
    const r = map.get(key);
    if (!r.whatsapp && waRaw) {
      r.whatsapp = String(waRaw).replace(/\D/g, '');
    }
    return r;
  };

  for (const com of manualCommissions || []) {
    if (!com) continue;
    const enriched = enrichManualCommissionItem(com);
    const r = ensureReseller(enriched.recipientName, enriched.whatsapp, enriched.recipientType);
    if (!r) continue;
    r.salesCount += 1;
    r.totalCommissionsBs = Number((r.totalCommissionsBs + enriched.amountBs).toFixed(2));
    if (enriched.isPaid) {
      r.paidBs = Number((r.paidBs + enriched.amountBs).toFixed(2));
      if (enriched.paymentMethod === 'efectivo') {
        r.paidCashBs = Number((r.paidCashBs + enriched.amountBs).toFixed(2));
      } else {
        r.paidQrBs = Number((r.paidQrBs + enriched.amountBs).toFixed(2));
      }
    } else {
      r.pendingBs = Number((r.pendingBs + enriched.amountBs).toFixed(2));
    }
    r.historyItems.push({
      id: enriched.id,
      dateDisplay: enriched.createdAtDisplay,
      concept: enriched.concept,
      amountBs: enriched.amountBs,
      paymentMethodLabel: enriched.paymentMethodLabel,
      isPaid: enriched.isPaid,
      statusLabel: enriched.statusLabel,
    });
  }

  for (const ren of manualRenewals || []) {
    if (!ren || !ren.resellerName) continue;
    const r = ensureReseller(ren.resellerName, '', 'revendedor_wa');
    if (!r) continue;
    // Si no tenía comisión registrada aparte, igual anotar la venta en su historial
    const alreadyInHistory = r.historyItems.some(
      (h) => String(h.concept || '').toLowerCase().includes(String(ren.customerName || '').toLowerCase())
    );
    if (!alreadyInHistory) {
      r.salesCount += 1;
      r.historyItems.push({
        id: ren.id,
        dateDisplay: formatDateDmy(ren.createdAt),
        concept: `Venta a ${ren.customerName} (${ren.productName} · ${ren.salePriceBs} Bs)`,
        amountBs: Number(ren.resellerCommissionBs || 0),
        paymentMethodLabel: 'Venta vinculada',
        isPaid: true,
        statusLabel: 'Registrada en Vencimientos',
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => b.totalCommissionsBs - a.totalCommissionsBs);
}

/**
 * #27: Buscador global instantáneo en el Panel Admin (filtra Bóveda, Vencimientos, Pedidos y Comisiones).
 */
function searchAdminGlobalEverything(db = {}, queryRaw = '') {
  const q = String(queryRaw || '').trim().toLowerCase();
  if (!q) {
    return { query: '', totalHits: 0, vaultHits: [], renewalHits: [], orderHits: [], commissionHits: [] };
  }

  const vaultHits = (db.streamingVault || []).filter((acc) => {
    if (!acc) return false;
    const baseText = `${acc.platform || ''} ${acc.email || ''} ${acc.password || ''} ${acc.providerName || ''}`.toLowerCase();
    if (baseText.includes(q)) return true;
    return (acc.profiles || acc.slots || []).some((s) =>
      `${s.assignedUserNick || ''} ${s.assignedWhatsapp || ''} ${s.profileName || ''}`.toLowerCase().includes(q)
    );
  });

  const renewalHits = (db.manualRenewals || []).filter((r) => {
    if (!r) return false;
    return `${r.customerName || ''} ${r.whatsapp || ''} ${r.productName || ''} ${r.accountDetails || ''} ${r.resellerName || ''}`
      .toLowerCase()
      .includes(q);
  });

  const orderHits = (db.orders || []).filter((o) => {
    if (!o) return false;
    return `${o.code || ''} ${o.userNick || ''} ${o.userEmail || ''} ${o.gameName || ''} ${o.playerId || ''}`
      .toLowerCase()
      .includes(q);
  });

  const commissionHits = (db.manualCommissions || []).filter((c) => {
    if (!c) return false;
    return `${c.recipientName || ''} ${c.whatsapp || ''} ${c.concept || ''} ${c.paymentMethodLabel || ''}`
      .toLowerCase()
      .includes(q);
  });

  return {
    query: queryRaw,
    totalHits: vaultHits.length + renewalHits.length + orderHits.length + commissionHits.length,
    vaultHits,
    renewalHits,
    orderHits,
    commissionHits,
  };
}

/**
 * #38: Calculadora rápida de conversión Euro / Dólar / Bolivianos con comisión de tarjeta (+0.99 €) y margen en vivo.
 */
function calculateProviderEuroToBsQuote(params = {}) {
  const baseEur = Math.max(0, Number(String(params.baseEur ?? 4.0).replace(',', '.')) || 0);
  const cardFeeEur =
    params.cardFeeEur !== undefined
      ? Math.max(0, Number(String(params.cardFeeEur).replace(',', '.')) || 0)
      : 0.99;
  const euroRateBs =
    params.euroRateBs !== undefined && Number(params.euroRateBs) > 0
      ? Number(String(params.euroRateBs).replace(',', '.'))
      : 13.6;
  const salePriceBs =
    params.salePriceBs !== undefined && Number(params.salePriceBs) >= 0
      ? Number(String(params.salePriceBs).replace(',', '.'))
      : 144;
  const profilesSold = Math.max(1, Math.min(20, Math.floor(Number(params.profilesSold || 1) || 1)));

  const totalEurWithFee = Number((baseEur + cardFeeEur).toFixed(2));
  const totalCostBs = Number((totalEurWithFee * euroRateBs).toFixed(2));
  const totalRevenueBs =
    Math.round(salePriceBs) === 144 && profilesSold === 5
      ? 600
      : Number((salePriceBs * profilesSold).toFixed(2));
  const netProfitBs = Number((totalRevenueBs - totalCostBs).toFixed(2));
  const roiPct = totalCostBs > 0 ? Math.round((netProfitBs / totalCostBs) * 100) : 100;

  return {
    baseEur,
    cardFeeEur,
    totalEurWithFee,
    euroRateBs,
    totalCostBs,
    salePriceBs,
    profilesSold,
    totalRevenueBs,
    netProfitBs,
    roiPct,
  };
}

/**
 * #39: Registra un lote de compra al proveedor en `db.providerPurchaseBatches`
 * para mantener el historial de a cuánto se compró cada cuenta sin alterar el costo de cuentas anteriores.
 */
function recordProviderPurchaseBatch(db = {}, batchPayload = {}, nowMs = Date.now()) {
  if (!Array.isArray(db.providerPurchaseBatches)) {
    db.providerPurchaseBatches = [];
  }

  const baseEur = Number(String(batchPayload.baseEur ?? 4.0).replace(',', '.')) || 0;
  const cardFeeEur =
    batchPayload.cardFeeEur !== undefined
      ? Number(String(batchPayload.cardFeeEur).replace(',', '.'))
      : Number((db.settings && db.settings.providerCardFeeEur) ?? 0.99);
  const euroRateBs =
    batchPayload.euroRateBs !== undefined
      ? Number(String(batchPayload.euroRateBs).replace(',', '.'))
      : Number((db.settings && db.settings.euroExchangeRateBs) || 13.6);
  const totalEurWithFee = Number((baseEur + cardFeeEur).toFixed(2));
  const calculatedCostBs = Number((totalEurWithFee * euroRateBs).toFixed(2));
  const rawCostCandidate =
    batchPayload.costBs !== undefined && String(batchPayload.costBs).trim() !== ''
      ? batchPayload.costBs
      : batchPayload.totalCostBs !== undefined && String(batchPayload.totalCostBs).trim() !== ''
      ? batchPayload.totalCostBs
      : null;
  const costBs =
    rawCostCandidate !== null
      ? Number(Number(String(rawCostCandidate).replace(',', '.')).toFixed(2))
      : calculatedCostBs;

  const entry = {
    id: `batch-${nowMs}-${Math.floor(Math.random() * 1000)}`,
    platform: String(batchPayload.platform || batchPayload.serviceName || 'Netflix 4K Ultra HD').trim(),
    accountAlias: String(batchPayload.accountAlias || batchPayload.note || '').trim(),
    email: String(batchPayload.email || batchPayload.accountEmail || '').trim(),
    providerName: String(batchPayload.providerName || 'ResellMe (resellme.xyz)').trim(),
    baseEur,
    cardFeeEur,
    totalEurWithFee,
    euroRateBs,
    costBs,
    purchasedAt: new Date(nowMs).toISOString(),
    purchasedAtDisplay: formatDateDmy(new Date(nowMs).toISOString()),
  };

  db.providerPurchaseBatches.unshift(entry);
  if (db.providerPurchaseBatches.length > 60) {
    db.providerPurchaseBatches = db.providerPurchaseBatches.slice(0, 60);
  }

  return entry;
}

/**
 * #42: Cambio masivo de precios base por servicio para nuevas ventas
 * sin modificar el precio de las cuentas ya vendidas en Bóveda, Vencimientos ni Pedidos.
 */
function bulkUpdateServiceDefaultPrices(db = {}, pricePayload = {}) {
  if (!db.settings) db.settings = {};
  if (!db.settings.serviceDefaultPrices) {
    db.settings.serviceDefaultPrices = {
      netflixAnnual1PBs: 144,
      netflixAnnual5PBs: 600,
      netflixMonthly1PBs: 35,
      spotifyMonthlyBs: 50,
      youtubeAnnualBs: 150,
      disneyMonthlyBs: 45,
    };
  }

  const sp = db.settings.serviceDefaultPrices;
  const parsePos = (val, fallback) => {
    const n = Number(String(val ?? '').replace(',', '.'));
    return Number.isFinite(n) && n > 0 ? Number(n.toFixed(2)) : fallback;
  };

  sp.netflixAnnual1PBs = parsePos(pricePayload.netflixAnnual1PBs, sp.netflixAnnual1PBs || 144);
  sp.netflixAnnual5PBs = parsePos(pricePayload.netflixAnnual5PBs, sp.netflixAnnual5PBs || 600);
  sp.netflixMonthly1PBs = parsePos(pricePayload.netflixMonthly1PBs, sp.netflixMonthly1PBs || 35);
  sp.spotifyMonthlyBs = parsePos(pricePayload.spotifyMonthlyBs, sp.spotifyMonthlyBs || 50);
  sp.youtubeAnnualBs = parsePos(pricePayload.youtubeAnnualBs, sp.youtubeAnnualBs || 150);
  sp.disneyMonthlyBs = parsePos(pricePayload.disneyMonthlyBs, sp.disneyMonthlyBs || 45);

  const rate = Number(db.settings.usdExchangeRate || 12.3);
  const toUsd = (bs) => Number((bs / rate).toFixed(2));

  // Actualizar los paquetes del catálogo público para las NUEVAS ventas (sin tocar ventas pasadas)
  for (const prod of db.products || []) {
    if (!prod || !Array.isArray(prod.packages)) continue;
    const slug = String(prod.slug || '').toLowerCase();

    if (slug.includes('netflix')) {
      for (const pk of prod.packages) {
        const n = String(pk.name || '').toLowerCase();
        if (pk.id === 'netflix-cuenta-completa-anual' || n.includes('5 perfil') || n.includes('cuenta completa')) {
          pk.priceBs = sp.netflixAnnual5PBs;
          pk.creditsCost = sp.netflixAnnual5PBs;
          pk.usdPrice = toUsd(sp.netflixAnnual5PBs);
        } else if (pk.id === 'nf-12m-2p' || (n.includes('2 perfil') && (n.includes('anual') || n.includes('12 meses')))) {
          pk.priceBs = Number((sp.netflixAnnual1PBs * 2).toFixed(2));
          pk.creditsCost = pk.priceBs;
          pk.usdPrice = toUsd(pk.priceBs);
        } else if (Number(pk.durationMonths) === 12 || n.includes('anual') || n.includes('12 meses')) {
          pk.priceBs = sp.netflixAnnual1PBs;
          pk.creditsCost = sp.netflixAnnual1PBs;
          pk.usdPrice = toUsd(sp.netflixAnnual1PBs);
        } else if ((Number(pk.durationMonths) === 1 || n.includes('1 mes')) && !n.includes('2 perfil')) {
          pk.priceBs = sp.netflixMonthly1PBs;
          pk.creditsCost = sp.netflixMonthly1PBs;
          pk.usdPrice = toUsd(sp.netflixMonthly1PBs);
        }
      }
    } else if (slug.includes('spotify')) {
      for (const pk of prod.packages) {
        const n = String(pk.name || '').toLowerCase();
        if (Number(pk.durationMonths) === 1 || n.includes('1 mes') || n.includes('mensual') || pk.id === prod.packages[0]?.id) {
          if (!n.includes('2 cuenta') && !n.includes('anual')) {
            pk.priceBs = sp.spotifyMonthlyBs;
            pk.creditsCost = sp.spotifyMonthlyBs;
            pk.usdPrice = toUsd(sp.spotifyMonthlyBs);
          }
        }
      }
    } else if (slug.includes('youtube')) {
      for (const pk of prod.packages) {
        const n = String(pk.name || '').toLowerCase();
        if (Number(pk.durationMonths) === 12 || n.includes('anual') || n.includes('12 meses')) {
          pk.priceBs = sp.youtubeAnnualBs;
          pk.creditsCost = sp.youtubeAnnualBs;
          pk.usdPrice = toUsd(sp.youtubeAnnualBs);
        }
      }
    } else if (slug.includes('disney')) {
      for (const pk of prod.packages) {
        const n = String(pk.name || '').toLowerCase();
        if (Number(pk.durationMonths) === 1 || n.includes('1 mes') || n.includes('mensual')) {
          pk.priceBs = sp.disneyMonthlyBs;
          pk.creditsCost = sp.disneyMonthlyBs;
          pk.usdPrice = toUsd(sp.disneyMonthlyBs);
        }
      }
    }
  }

  return {
    ok: true,
    updatedPrices: { ...sp },
  };
}

/**
 * #50: Construye el Resumen Diario de Operaciones (23:00 BOT o manual) para enviar al Webhook de Discord.
 */
function buildDailyOperationsDiscordSummary(db = {}, resellmeReport = null, nowMs = Date.now()) {
  const todayStr = new Date(nowMs - 4 * 3600000).toISOString().slice(0, 10); // Fecha en Bolivia (UTC-4)
  const orders = Array.isArray(db.orders) ? db.orders : [];
  const vault = Array.isArray(db.streamingVault) ? db.streamingVault : [];
  const renewals = Array.isArray(db.manualRenewals) ? db.manualRenewals : [];
  const commissions = Array.isArray(db.manualCommissions) ? db.manualCommissions : [];

  let todaySalesCount = 0;
  let todayRevenueBs = 0;
  let todayCostBs = 0;

  for (const o of orders) {
    if (!o || o.status !== 'entregado') continue;
    const dStr = String(o.deliveredAt || o.createdAt || '').slice(0, 10);
    if (dStr === todayStr) {
      todaySalesCount += 1;
      todayRevenueBs += Number(o.amountBs || 0);
      todayCostBs += Number(o.providerCostBs || Number(o.amountBs || 0) * 0.75);
    }
  }

  for (const acc of vault) {
    if (!acc) continue;
    const fin = calculateVaultAccountFinancials(acc, nowMs);
    for (const s of acc.profiles || acc.slots || []) {
      if (!s || s.status !== 'ocupado') continue;
      const sStr = String(s.soldAt || s.assignedAt || acc.createdAt || '').slice(0, 10);
      if (sStr === todayStr) {
        todaySalesCount += 1;
        todayRevenueBs += Number(s.salePriceBs || fin.defaultSlotPrice || 0);
      }
    }
  }

  const vaultGlobal = calculateVaultGlobalProfitSummary(vault, commissions);
  const enrichedRenewals = renewals.map((r) => enrichManualRenewalItem(r, nowMs));
  const expiring4Days = enrichedRenewals.filter((r) => !r.isFreeForOtherUser && r.daysLeft <= 4);

  const expLines =
    expiring4Days.length > 0
      ? expiring4Days
          .slice(0, 8)
          .map(
            (r) =>
              `• **${r.customerName}** — ${r.productName} · Vence: **${r.expiresAtDisplay}** (${r.daysLeft <= 0 ? '¡HOY!' : `${r.daysLeft}d`}) · ${r.salePriceBs.toFixed(2)} Bs`
          )
          .join('\n')
      : '✅ Ningún cliente vence en los próximos 4 días.';

  const stockInfoText = resellmeReport
    ? `📦 **${resellmeReport.inStockPlans || 0}** planes con stock en ResellMe (de ${resellmeReport.totalPlans || 0} revisados)`
    : `📦 Bóveda actual: **${vaultGlobal.totalFree}** libres (${vaultGlobal.freeNetflix} Netflix · ${vaultGlobal.freeSpotify} Spotify)`;

  const embed = {
    title: `📊 Cierre y Resumen Diario · GAMERECHARGES (${formatDateDmy(new Date(nowMs).toISOString())})`,
    color: 0x10b981,
    description: [
      `Resumen de tus ventas, Bóveda, comisiones y vencimientos del día (**${todayStr}**):`,
      '',
      `💰 **Ventas de Hoy:** ${todaySalesCount} venta(s) · **${todayRevenueBs.toFixed(2)} Bs**`,
      `🏦 **Acumulado Bóveda:** Ingresos **${vaultGlobal.totalRevenueBs.toFixed(2)} Bs** | Costo **${vaultGlobal.totalCostBs.toFixed(2)} Bs** | Ganancia Neta (desc. comisiones): **+${vaultGlobal.totalNetProfitAfterCommissionsBs.toFixed(2)} Bs**`,
      `🤝 **Comisiones Revendedores:** Pagadas **${vaultGlobal.paidResellerCommissionsBs.toFixed(2)} Bs** (Efectivo: ${vaultGlobal.cashResellerCommissionsBs.toFixed(2)} Bs) | Pendientes: **${vaultGlobal.pendingResellerCommissionsBs.toFixed(2)} Bs**`,
      stockInfoText,
      '',
      `⏰ **Vencimientos en los próximos 4 días (${expiring4Days.length}):**`,
      expLines,
    ].join('\n'),
    footer: {
      text: 'Reporte Diario 23:00 BOT · Caja GAMERECHARGES Bolivia',
    },
    timestamp: new Date(nowMs).toISOString(),
  };

  return {
    todayStr,
    todaySalesCount,
    todayRevenueBs: Number(todayRevenueBs.toFixed(2)),
    expiring4DaysCount: expiring4Days.length,
    netProfitAfterCommissionsBs: vaultGlobal.totalNetProfitAfterCommissionsBs,
    discordPayload: {
      username: '📊 Cierre Diario · GAMERECHARGES',
      embeds: [embed],
    },
  };
}

// ============================================================================
// PLANTILLA DE PERSONAL DE VENTAS / REVENDEDORES + BOT AUDITOR DE PRECIOS DE BÓVEDA
// ============================================================================

const DEFAULT_SALES_STAFF = [
  {
    id: 'staff-jhoel',
    name: 'Jhoel (Directo)',
    role: 'directo',
    roleLabel: '👑 Venta Directa (Jhoel)',
    defaultCommissionBs: 0,
    paymentMethod: 'efectivo',
    whatsapp: '59174652185',
  },
  {
    id: 'staff-shirley',
    name: 'Shirley (Personal Caja)',
    role: 'personal',
    roleLabel: '👩‍💻 Personal de Caja',
    defaultCommissionBs: 5,
    paymentMethod: 'qr',
    whatsapp: '',
  },
  {
    id: 'staff-kennet',
    name: 'Kennet (revendedor de waps)',
    role: 'revendedor',
    roleLabel: '🤝 Revendedor WhatsApp',
    defaultCommissionBs: 10,
    paymentMethod: 'efectivo',
    whatsapp: '',
  },
];

/**
 * Devuelve la lista de personal de ventas y revendedores registrados para el selector
 * "¿Quién vendió este producto?" en Control de Vencimientos y Bóveda.
 */
function getSalesStaffRoster(db = {}) {
  const settings = (db && db.settings) || {};
  const savedList = Array.isArray(settings.salesStaffRoster)
    ? settings.salesStaffRoster
    : DEFAULT_SALES_STAFF;

  const byKey = new Map();
  for (const item of savedList) {
    if (!item || !item.name) continue;
    const key = String(item.name).trim().toLowerCase();
    const role =
      item.role === 'personal'
        ? 'personal'
        : item.role === 'revendedor'
        ? 'revendedor'
        : 'directo';
    byKey.set(key, {
      id: item.id || `staff-${key.replace(/[^a-z0-9]+/g, '-')}`,
      name: String(item.name).trim(),
      role,
      roleLabel:
        role === 'personal'
          ? '👩‍💻 Personal de Caja'
          : role === 'revendedor'
          ? '🤝 Revendedor'
          : '👑 Venta Directa',
      defaultCommissionBs: Number(Math.max(0, Number(item.defaultCommissionBs || 0)).toFixed(2)),
      paymentMethod: item.paymentMethod === 'qr' ? 'qr' : 'efectivo',
      whatsapp: String(item.whatsapp || '').trim(),
    });
  }

  // Asegurar que Jhoel y Kennet siempre existan si la lista estaba vacía
  if (byKey.size === 0) {
    for (const d of DEFAULT_SALES_STAFF) {
      byKey.set(d.name.toLowerCase(), { ...d });
    }
  }

  // Agregar automáticamente cualquier revendedor o cajero registrado en manualCommissions que aún no esté
  for (const comm of (db && db.manualCommissions) || []) {
    if (!comm || !comm.recipientName) continue;
    const nameClean = String(comm.recipientName).trim();
    const key = nameClean.toLowerCase();
    const baseToken = key.split(/[\s(]+/)[0];
    const alreadyExists =
      byKey.has(key) ||
      Array.from(byKey.keys()).some(
        (existingKey) => existingKey.split(/[\s(]+/)[0] === baseToken && baseToken.length >= 4
      );
    if (!alreadyExists) {
      const role = comm.recipientType === 'cajero' ? 'personal' : 'revendedor';
      byKey.set(key, {
        id: `staff-${key.replace(/[^a-z0-9]+/g, '-')}`,
        name: nameClean,
        role,
        roleLabel: role === 'personal' ? '👩‍💻 Personal de Caja' : '🤝 Revendedor',
        defaultCommissionBs: Number(Math.max(0, Number(comm.amountBs || 10)).toFixed(2)),
        paymentMethod: String(comm.paymentMethod || '').includes('qr') ? 'qr' : 'efectivo',
        whatsapp: String(comm.whatsapp || '').trim(),
      });
    }
  }

  return Array.from(byKey.values());
}

/**
 * Añade o actualiza un miembro del personal de ventas o revendedor en db.settings.salesStaffRoster.
 */
function addSalesStaffMember(db = {}, payload = {}) {
  if (!db.settings) db.settings = {};
  const current = getSalesStaffRoster(db);
  const name = String(payload.name || '').trim();
  if (!name) {
    return { ok: false, error: 'Ingresa el nombre del personal o revendedor.', roster: current };
  }
  const roleRaw = String(payload.role || 'revendedor').trim().toLowerCase();
  const role =
    roleRaw === 'directo' ? 'directo' : roleRaw === 'personal' || roleRaw === 'cajero' ? 'personal' : 'revendedor';
  const parsedComm = Number(String(payload.defaultCommissionBs ?? '10').replace(',', '.'));
  const defaultCommissionBs =
    role === 'directo' ? 0 : Number(Math.max(0, Number.isFinite(parsedComm) ? parsedComm : 10).toFixed(2));
  const paymentMethod = String(payload.paymentMethod || 'efectivo').toLowerCase().includes('qr') ? 'qr' : 'efectivo';
  const whatsapp = String(payload.whatsapp || '').replace(/[^\d+]/g, '').trim();

  const key = name.toLowerCase();
  const existingIdx = current.findIndex((s) => s.name.toLowerCase() === key);
  const entry = {
    id:
      existingIdx >= 0
        ? current[existingIdx].id
        : `staff-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    name,
    role,
    roleLabel:
      role === 'personal'
        ? '👩‍💻 Personal de Caja'
        : role === 'revendedor'
        ? '🤝 Revendedor'
        : '👑 Venta Directa',
    defaultCommissionBs,
    paymentMethod,
    whatsapp,
  };

  if (existingIdx >= 0) {
    current[existingIdx] = entry;
  } else {
    current.push(entry);
  }

  db.settings.salesStaffRoster = current;
  return { ok: true, member: entry, roster: current };
}

/**
 * Elimina un miembro del personal/revendedor por ID o nombre (excepto Jhoel Directo).
 */
function removeSalesStaffMember(db = {}, staffIdOrName = '') {
  if (!db.settings) db.settings = {};
  const target = String(staffIdOrName || '').trim().toLowerCase();
  const current = getSalesStaffRoster(db);
  const filtered = current.filter(
    (s) =>
      s.id.toLowerCase() !== target &&
      s.name.toLowerCase() !== target &&
      s.id !== 'staff-jhoel'
  );
  if (!filtered.some((s) => s.role === 'directo')) {
    filtered.unshift({ ...DEFAULT_SALES_STAFF[0] });
  }
  db.settings.salesStaffRoster = filtered;
  return { ok: true, roster: filtered };
}

/**
 * Bot Auditor Automático de Precios de Venta y Costo de la Bóveda (`streamingVault`).
 * Revisa cada cuenta de la Bóveda (Spotify, Netflix, YouTube, Disney+, Canva, etc.),
 * verifica y sincroniza su precio de venta (`defaultSalePriceBs` / `salePriceBs`) y su costo real
 * de compra (`costBs` con tasa `1€ = 13.6 Bs + 0.99€ comisión tarjeta` si aplica), y devuelve
 * un reporte detallado para el Panel Admin y el selector automático de Vencimientos.
 */
function auditAndSyncStreamingVaultPrices(vaultOrDb = [], settingsArg = {}, resellmeMonitor = null) {
  const isDbObject =
    vaultOrDb &&
    !Array.isArray(vaultOrDb) &&
    typeof vaultOrDb === 'object' &&
    Array.isArray(vaultOrDb.streamingVault);
  const streamingVault = isDbObject
    ? vaultOrDb.streamingVault
    : Array.isArray(vaultOrDb)
    ? vaultOrDb
    : [];
  const settings = isDbObject ? vaultOrDb.settings || {} : settingsArg || {};

  const euroRateBs = Number(settings.euroExchangeRateBs || 13.6) || 13.6;
  const cardFeeEur =
    settings.providerCardFeeEur !== undefined ? Number(settings.providerCardFeeEur) : 0.99;
  const sPrices = (settings && settings.serviceDefaultPrices) || {};

  const platformCatalogDefaults = {
    spotify: {
      platformLabel: 'Spotify Premium (Cuenta Completa)',
      modality: '👑 Cuenta Completa',
      salePriceBs: Number(sPrices.spotifyMonthlyBs || 50),
      costBs: Number(((2.5 + cardFeeEur) * euroRateBs).toFixed(2)), // 47.46 Bs
    },
    netflix_slot: {
      platformLabel: 'Netflix Ultra HD 4K (1 Perfil Anual)',
      modality: '👤 1 Perfil Individual',
      salePriceBs: Number(sPrices.netflixAnnual1PBs || 144),
      costBs: Number(((4.0 + cardFeeEur) * euroRateBs).toFixed(2)), // 67.86 Bs
    },
    netflix_full: {
      platformLabel: 'Netflix Ultra HD 4K (5 Perfiles · Cuenta Completa)',
      modality: '👑 Cuenta Completa (5 Perfiles)',
      salePriceBs: Number(sPrices.netflixAnnual5PBs || 600),
      costBs: Number(((8.0 + cardFeeEur) * euroRateBs).toFixed(2)), // 122.26 Bs
    },
    youtube: {
      platformLabel: 'YouTube Premium (Cuenta Completa Anual)',
      modality: '👑 Cuenta Completa',
      salePriceBs: Number(sPrices.youtubeAnnualBs || 150),
      costBs: Number(sPrices.youtubeProviderCostBs || 24.6), // 24.60 Bs (Nuevo Proveedor)
    },
    disney: {
      platformLabel: 'Disney+ Premium',
      modality: '👤 Perfil / Cuenta',
      salePriceBs: Number(sPrices.disneyMonthlyBs || 45),
      costBs: 35.0,
    },
    canva: {
      platformLabel: 'Canva Pro (Cuenta Completa)',
      modality: '👑 Cuenta Completa',
      salePriceBs: 75.0,
      costBs: Number(((2.0 + cardFeeEur) * euroRateBs).toFixed(2)), // 40.66 Bs
    },
    capcut: {
      platformLabel: 'CapCut Pro (Cuenta Completa)',
      modality: '👑 Cuenta Completa',
      salePriceBs: 85.0,
      costBs: 30.0,
    },
    chatgpt: {
      platformLabel: 'ChatGPT Plus (Cuenta Completa)',
      modality: '👑 Cuenta Completa',
      salePriceBs: 75.0,
      costBs: 55.0,
    },
    max: {
      platformLabel: 'Max (HBO) Platino',
      modality: '👤 Perfil / Cuenta',
      salePriceBs: 26.0,
      costBs: 20.0,
    },
    prime: {
      platformLabel: 'Prime Video',
      modality: '👤 Perfil / Cuenta',
      salePriceBs: 35.0,
      costBs: 25.0,
    },
    crunchyroll: {
      platformLabel: 'Crunchyroll Mega Fan',
      modality: '👤 Perfil / Cuenta',
      salePriceBs: 24.0,
      costBs: 18.0,
    },
    magis: {
      platformLabel: 'Magis TV Pro / Flujo TV',
      modality: '👑 Cuenta Completa',
      salePriceBs: 35.0,
      costBs: 22.0,
    },
    autodesk: {
      platformLabel: 'Autodesk AutoCAD / Revit',
      modality: '👑 Cuenta Completa',
      salePriceBs: 120.0,
      costBs: 45.0,
    },
    office: {
      platformLabel: 'Microsoft Office 365 / 2021',
      modality: '👑 Cuenta Completa',
      salePriceBs: 85.0,
      costBs: 35.0,
    },
  };

  let updatedAccountsCount = 0;
  const auditedAccounts = [];

  for (const acc of streamingVault || []) {
    if (!acc) continue;
    const plat = String(acc.platform || acc.serviceName || 'Streaming');
    const isSpotify = /spotify/i.test(plat);
    const isNetflix = /netflix/i.test(plat);
    const isYoutube = /youtube/i.test(plat);
    const isCanva = /canva/i.test(plat);
    const isCapcut = /capcut/i.test(plat);
    const isChatgpt = /chatgpt/i.test(plat);
    const isDisney = /disney/i.test(plat);
    const isMax = /max|hbo/i.test(plat);
    const isPrime = /prime/i.test(plat);
    const isCrunchy = /crunchyroll/i.test(plat);
    const isMagis = /magis|flujo|iptv/i.test(plat);
    const isAutodesk = /autodesk|autocad|revit/i.test(plat);
    const isOffice = /office/i.test(plat);
    const isFullMode =
      isSpotify ||
      isYoutube ||
      isCanva ||
      isCapcut ||
      isChatgpt ||
      isMagis ||
      isAutodesk ||
      isOffice ||
      acc.accountMode === 'cuenta_completa' ||
      (Array.isArray(acc.profiles) && acc.profiles.length === 1 && acc.profiles[0].isFullAccount);

    let refSaleBs = 50.0;
    let refCostBs = 35.0;
    if (isSpotify) {
      refSaleBs = platformCatalogDefaults.spotify.salePriceBs;
      refCostBs = platformCatalogDefaults.spotify.costBs;
    } else if (isNetflix) {
      if (isFullMode && Number(acc.totalProfiles) >= 5) {
        refSaleBs = platformCatalogDefaults.netflix_full.salePriceBs;
        refCostBs = platformCatalogDefaults.netflix_full.costBs;
      } else {
        refSaleBs = platformCatalogDefaults.netflix_slot.salePriceBs;
        refCostBs = platformCatalogDefaults.netflix_slot.costBs;
      }
    } else if (isYoutube) {
      refSaleBs = platformCatalogDefaults.youtube.salePriceBs;
      refCostBs = platformCatalogDefaults.youtube.costBs;
    } else if (isCanva) {
      refSaleBs = platformCatalogDefaults.canva.salePriceBs;
      refCostBs = platformCatalogDefaults.canva.costBs;
    } else if (isCapcut) {
      refSaleBs = platformCatalogDefaults.capcut.salePriceBs;
      refCostBs = platformCatalogDefaults.capcut.costBs;
    } else if (isChatgpt) {
      refSaleBs = platformCatalogDefaults.chatgpt.salePriceBs;
      refCostBs = platformCatalogDefaults.chatgpt.costBs;
    } else if (isDisney) {
      refSaleBs = platformCatalogDefaults.disney.salePriceBs;
      refCostBs = platformCatalogDefaults.disney.costBs;
    } else if (isMax) {
      refSaleBs = platformCatalogDefaults.max.salePriceBs;
      refCostBs = platformCatalogDefaults.max.costBs;
    } else if (isPrime) {
      refSaleBs = platformCatalogDefaults.prime.salePriceBs;
      refCostBs = platformCatalogDefaults.prime.costBs;
    } else if (isCrunchy) {
      refSaleBs = platformCatalogDefaults.crunchyroll.salePriceBs;
      refCostBs = platformCatalogDefaults.crunchyroll.costBs;
    } else if (isMagis) {
      refSaleBs = platformCatalogDefaults.magis.salePriceBs;
      refCostBs = platformCatalogDefaults.magis.costBs;
    } else if (isAutodesk) {
      refSaleBs = platformCatalogDefaults.autodesk.salePriceBs;
      refCostBs = platformCatalogDefaults.autodesk.costBs;
    } else if (isOffice) {
      refSaleBs = platformCatalogDefaults.office.salePriceBs;
      refCostBs = platformCatalogDefaults.office.costBs;
    }

    const currentCostRaw = Number(acc.costBs || 0);
    const currentSaleRaw = Number(acc.defaultSalePriceBs || acc.salePriceBs || 0);
    let accountChanged = false;

    if (!currentCostRaw || currentCostRaw <= 0 || currentCostRaw === 12) {
      acc.costBs = refCostBs;
      accountChanged = true;
    }
    if (!currentSaleRaw || currentSaleRaw <= 0 || currentSaleRaw === 25) {
      acc.defaultSalePriceBs = refSaleBs;
      acc.salePriceBs = refSaleBs;
      accountChanged = true;
    }
    if (accountChanged) {
      updatedAccountsCount += 1;
    }

    if (isSpotify && acc.accountMode !== 'cuenta_completa') {
      acc.accountMode = 'cuenta_completa';
      acc.accountModeLabel = '👑 Cuenta Completa (Individual)';
      if (Array.isArray(acc.profiles) && acc.profiles.length === 1) {
        acc.profiles[0].profileName = 'Cuenta Completa';
        acc.profiles[0].isFullAccount = true;
      }
    }

    if (Array.isArray(acc.profiles)) {
      for (const p of acc.profiles) {
        if (p && (!p.salePriceBs || Number(p.salePriceBs) <= 0 || (p.status === 'libre' && Number(p.salePriceBs) === 25))) {
          p.salePriceBs = Number(acc.defaultSalePriceBs || refSaleBs);
        }
        if (p && (!p.costBs || Number(p.costBs) <= 0 || (p.status === 'libre' && Number(p.costBs) === 12))) {
          p.costBs = Number(acc.costBs || refCostBs);
        }
      }
    }

    const currentCostBs = Number(Number(acc.costBs || refCostBs).toFixed(2));
    const currentSaleBs = Number(Number(acc.defaultSalePriceBs || acc.salePriceBs || refSaleBs).toFixed(2));
    const totalSlots = Math.max(1, Array.isArray(acc.profiles) ? acc.profiles.length : 1);
    const expectedTotalRevenueBs =
      isNetflix && totalSlots === 5 && isFullMode
        ? 600
        : Number((currentSaleBs * totalSlots).toFixed(2));
    const expectedProfitBs = Number((expectedTotalRevenueBs - currentCostBs).toFixed(2));

    auditedAccounts.push({
      id: acc.id,
      platform: plat,
      email: acc.email,
      modalityLabel: isFullMode ? '👑 Cuenta Completa' : `👥 ${totalSlots} Perfil(es)`,
      costBs: currentCostBs,
      unitSalePriceBs: currentSaleBs,
      expectedTotalRevenueBs,
      expectedProfitBs,
    });
  }

  return {
    ok: true,
    checkedAt: new Date().toISOString(),
    euroRateBs,
    cardFeeEur,
    updatedAccountsCount,
    totalAccountsChecked: auditedAccounts.length,
    totalAccountsAudited: auditedAccounts.length,
    platformDefaults: platformCatalogDefaults,
    auditedAccounts,
  };
}

module.exports = {
  RESELLER_MIN_TOPUP_BS,
  RESELLER_TIERS,
  getResellerStatusAndTier,
  calculateResellerPackagePrice,
  buildWhiteLabelReceiptData,
  buildResellerWarrantyReportUrl,
  DEFAULT_SUBADMIN_PERMISSIONS,
  isSuperAdminUser,
  canAdminPerform,
  createAuditLogEntry,
  calculateCashierShiftAndCommissionSummary,
  verifyOfficialJhoelAccount,
  getDirectCashierWarrantyRules,
  summarizePostPurchaseFeedback,
  createStreamingVaultAccount,
  getAvailableVaultProfiles,
  searchVaultAndOrdersByEmail,
  resolvePackageDeliveryTypeLabel,
  formatOrderCredentialsForCustomerProfile,
  validateGamePlayerIdFormat,
  getGameUidLocationGuide,
  calculateDiamondEventOptimizer,
  countPlayerIdRecharges,
  RENEWAL_CYCLE_MAP,
   resolveRenewalCycle,
  formatDateDmy,
  parseExpirationDateInput,
  createManualRenewalEntry,
  enrichManualRenewalItem,
  buildCustomerCredentialsDeliveryMessage,
  cancelAndFreeManualRenewalItem,
  reassignManualRenewalItem,
  createManualCommissionEntry,
  enrichManualCommissionItem,
  calculateVaultAccountFinancials,
  appendVaultAccountHistoryLog,
  upgradeManualRenewalToAnnual,
  quickExtendManualRenewal,
  formatWeeklyRenewalsPlainText,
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
  calculateMultiProfileStreamingPrice,
  buildStreamingMultiProfileOptions,
  buildStreamingDurationPlans,
  buildStreamingDuoProfilePlans,
  buildCrossServiceStreamingCombos,
  calculateMonthlyFinancialBreakdown,
  syncPublicProductsStockWithVault,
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
  detectDuplicateVaultAccounts,
  buildResellerCurrentAccountsSummary,
  searchAdminGlobalEverything,
  calculateProviderEuroToBsQuote,
  recordProviderPurchaseBatch,
  bulkUpdateServiceDefaultPrices,
  buildDailyOperationsDiscordSummary,
  DEFAULT_SALES_STAFF,
  getSalesStaffRoster,
  addSalesStaffMember,
  removeSalesStaffMember,
  auditAndSyncStreamingVaultPrices,
};

