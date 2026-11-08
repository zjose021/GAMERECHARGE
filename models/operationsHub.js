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

  return {
    id: payload.id || `vault-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    platform,
    serviceName: platform,
    accountAlias,
    specificProfileNumber,
    adminOtpPortalUrl,
    email,
    password,
    providerName,
    accountMode,
    accountModeLabel,
    totalProfiles,
    durationDays,
    createdAt: payload.createdAt || nowIso,
    expiresAt: expiresIso,
    profiles,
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
    const aliasTag = acc.accountAlias ? ` (${acc.accountAlias})` : '';
    for (const prof of acc.profiles) {
      if (prof && prof.status === 'libre') {
        const isFull =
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

        available.push({
          vaultId: acc.id,
          platform: platName,
          accountAlias: acc.accountAlias || '',
          email: acc.email,
          password: acc.password,
          providerName: acc.providerName,
          accountMode: acc.accountMode || (isFull ? 'cuenta_completa' : 'perfiles'),
          slotNumber: prof.slotNumber,
          profileName: prof.profileName,
          pin: prof.pin,
          formattedCredentials,
          label: `${platName}${aliasTag} · ${acc.email} → ${modeTag}${hasPin ? ` (PIN ${prof.pin})` : ''}`,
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
  anual: { key: 'anual', days: 365, label: 'Anual (1 Año)' },
  dos_anos: { key: 'dos_anos', days: 730, label: 'Por 2 Años (24 Meses)' },
};

function resolveRenewalCycle(cycleInput = 'mensual') {
  const clean = String(cycleInput || 'mensual').trim().toLowerCase();
  if (clean === 'anual' || clean === '1_ano' || clean === 'anual_1') {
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
  // Si ya viene como YYYY-MM-DD
  const ymdMatch = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (ymdMatch) {
    const year = parseInt(ymdMatch[1], 10);
    const month = parseInt(ymdMatch[2], 10);
    const day = parseInt(ymdMatch[3], 10);
    return `${day}/${month}/${year}`;
  }
  // Si viene como D/M/YYYY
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
 * Crea un registro manual de vencimiento (para ventas por WhatsApp o externas).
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

  return {
    id: payload.id || `ren-${nowMs}-${Math.floor(Math.random() * 1000)}`,
    customerName,
    whatsapp,
    productName,
    accountDetails,
    vaultId,
    slotNumber,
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
 * Enriquece un registro de vencimiento manual con días restantes, etiquetas, link de WhatsApp
 * y detección de si faltan <= 4 días para disparar el aviso al Webhook de Pedidos de Discord.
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

  // Regla de aviso 4 días antes al Webhook de Pedidos de Discord:
  // Si está activo y le quedan 4 días o menos (ej. 4, 3, 2, 1, 0) y aún no se envió alerta para esta fecha de vencimiento
  const isExpiringWithin4Days = !isFree && daysLeft <= 4;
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

  return {
    ...item,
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
    shouldSendAutoDiscordAlert,
    whatsappReminderUrl: waPhone ? `https://wa.me/${waPhone}?text=${encodeURIComponent(waMessage)}` : null,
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

/**
 * Crea un registro manual de comisión adeudada a un Cajero o Revendedor (de WhatsApp no registrado o de la web).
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
  const concept =
    String(payload.concept || '').trim() || 'Comisión por turno / ventas de WhatsApp';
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
    concept,
    status, // 'pendiente' | 'pagado'
    createdAt: new Date(nowMs).toISOString(),
    paidAt: status === 'pagado' ? new Date(nowMs).toISOString() : null,
  };
}

/**
 * Enriquece un registro de comisión manual con etiquetas y link directo de WhatsApp
 * pidiéndole su QR bancario / Yape para pasarle la comisión en Bs.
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
  const waRequestQrMsg = `¡Hola *${item.recipientName || 'bro'}*! 👋 Te escribe *Jhoel de GAMERECHARGES*.\n\nTienes a tu favor una comisión acumulada de *${amountFormatted} Bs*${conceptText}.\n\n📲 *Por favor pásame tu QR bancario / Yape por aquí para pasarte tu comisión ahora mismo.* 💸`;

  const whatsappRequestQrUrl = waPhone
    ? `https://wa.me/${waPhone}?text=${encodeURIComponent(waRequestQrMsg)}`
    : `https://api.whatsapp.com/send?text=${encodeURIComponent(waRequestQrMsg)}`;

  return {
    ...item,
    amountBs,
    amountFormatted,
    recipientType,
    recipientTypeLabel,
    status,
    isPaid,
    statusLabel,
    createdAtDisplay,
    whatsappPhoneFormatted: waPhone ? `+${waPhone}` : '',
    whatsappRequestQrMessage: waRequestQrMsg,
    whatsappRequestQrUrl,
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
  cancelAndFreeManualRenewalItem,
  reassignManualRenewalItem,
  createManualCommissionEntry,
  enrichManualCommissionItem,
};
