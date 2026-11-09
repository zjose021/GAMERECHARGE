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
      : 35.0;
  const costBs = Number(Math.max(0, Number.isFinite(parsedCost) ? parsedCost : 0).toFixed(2));

  const parsedSale =
    payload.salePriceBs !== undefined && payload.salePriceBs !== null && String(payload.salePriceBs).trim() !== ''
      ? Number(String(payload.salePriceBs).replace(',', '.'))
      : /spotify/i.test(platform)
      ? 50.0
      : /netflix/i.test(platform)
      ? 144.0
      : 45.0;
  const defaultSalePriceBs = Number(Math.max(0, Number.isFinite(parsedSale) ? parsedSale : 50.0).toFixed(2));

  for (const p of profiles) {
    if (p && p.status === 'ocupado' && !p.salePriceBs) {
      p.salePriceBs = defaultSalePriceBs;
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

  const isNetflix = /netflix/i.test(productName);
  const isSpotify = /spotify/i.test(productName);
  const rawSale = payload.salePriceBs !== undefined && payload.salePriceBs !== null && String(payload.salePriceBs).trim() !== ''
    ? Number(String(payload.salePriceBs).replace(',', '.'))
    : isNetflix
    ? 144.0
    : isSpotify
    ? 50.0
    : 45.0;
  const rawCost = payload.costBs !== undefined && payload.costBs !== null && String(payload.costBs).trim() !== ''
    ? Number(String(payload.costBs).replace(',', '.'))
    : isNetflix
    ? 67.86
    : isSpotify
    ? 47.46
    : 35.0;

  const salePriceBs = Number(Math.max(0, Number.isFinite(rawSale) ? rawSale : 50.0).toFixed(2));
  const costBs = Number(Math.max(0, Number.isFinite(rawCost) ? rawCost : 47.46).toFixed(2));

  return {
    id: payload.id || `ren-${nowMs}-${Math.floor(Math.random() * 1000)}`,
    customerName,
    whatsapp,
    productName,
    accountDetails,
    vaultId,
    slotNumber,
    salePriceBs,
    costBs,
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
 * precio de venta/compra y detección de si faltan <= 4 días para disparar el aviso al Webhook de Pedidos de Discord.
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

  const isNetflix = /netflix/i.test(item.productName || '');
  const isSpotify = /spotify/i.test(item.productName || '');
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
  const netProfitBs = Number((salePriceBs - costBs).toFixed(2));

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
    salePriceBs,
    costBs,
    netProfitBs,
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
      : 35.0;
  const costBs = Number(Math.max(0, Number.isFinite(defaultCost) ? defaultCost : 0).toFixed(2));

  const defaultSlotPrice = platLower.includes('spotify')
    ? 50.0
    : platLower.includes('netflix')
    ? 144.0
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

  return {
    costBs,
    defaultSlotPrice,
    revenueBs,
    netProfitBs,
    occupiedCount,
    fallenCount,
    isProfitable: netProfitBs >= 0,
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
function registerQuickWhatsAppVaultSale(streamingVault = [], manualRenewals = [], payload = {}, nowMs = Date.now()) {
  const {
    vaultId,
    slotNumber,
    customerName,
    whatsapp,
    salePriceBs,
    costBs,
    billingCycle = 'mensual',
  } = payload || {};

  const acc = (streamingVault || []).find((v) => v && v.id === vaultId);
  if (!acc || !Array.isArray(acc.profiles)) {
    return { ok: false, error: 'Cuenta de Bóveda no encontrada.' };
  }

  const slotNum = parseInt(slotNumber, 10) || 1;
  const slot = acc.profiles.find((p) => Number(p.slotNumber) === slotNum) || acc.profiles[0];
  if (!slot) {
    return { ok: false, error: 'Perfil no encontrado en la cuenta.' };
  }

  const cleanCustomer = String(customerName || 'Cliente WhatsApp').trim() || 'Cliente WhatsApp';
  const cleanWa = String(whatsapp || '').replace(/[^\d+]/g, '').trim();
  const fin = calculateVaultAccountFinancials(acc);
  const priceNum = Number(String(salePriceBs ?? '').replace(',', '.'));
  const finalPriceBs = Number.isFinite(priceNum) && priceNum > 0 ? Number(priceNum.toFixed(2)) : fin.defaultSlotPrice;

  if (costBs !== undefined && costBs !== null && String(costBs).trim() !== '') {
    const costNum = Number(String(costBs).replace(',', '.'));
    if (Number.isFinite(costNum) && costNum >= 0) {
      acc.costBs = Number(costNum.toFixed(2));
    }
  }

  slot.status = 'ocupado';
  slot.assignedUserNick = cleanCustomer;
  slot.clientNick = cleanCustomer;
  slot.assignedWhatsapp = cleanWa || null;
  slot.salePriceBs = finalPriceBs;
  slot.costBs = acc.costBs !== undefined ? Number(acc.costBs) : fin.costBs;
  slot.assignedAt = new Date(nowMs).toISOString();

  const isFull =
    acc.accountMode === 'cuenta_completa' ||
    slot.isFullAccount ||
    slot.profileName === 'Cuenta Completa';
  const profLabel = isFull
    ? 'Cuenta Completa'
    : acc.specificProfileNumber
    ? `Perfil ${acc.specificProfileNumber}`
    : slot.profileName || `Perfil ${slot.slotNumber}`;

  const credsText = `Correo: ${acc.email} | Contra: ${acc.password} | ${profLabel}`;

  const renewalEntry = createManualRenewalEntry(
    {
      customerName: cleanCustomer,
      whatsapp: cleanWa,
      productName: acc.platform || acc.serviceName || 'Streaming',
      accountDetails: credsText,
      vaultId: acc.id,
      slotNumber: slot.slotNumber,
      salePriceBs: finalPriceBs,
      costBs: slot.costBs,
      billingCycle,
      paymentStatus: 'pagado',
    },
    nowMs
  );

  if (Array.isArray(manualRenewals)) {
    manualRenewals.unshift(renewalEntry);
  }

  return {
    ok: true,
    account: acc,
    slot,
    renewalEntry,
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
    `• *Spotify Premium Individual (Mensual):* 50 Bs ${spTag}`,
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
    '¿Cuál te activo hoy? Me avisas por aquí 🙌',
  ];

  const text = lines.join('\n');
  const cleanPhone = String((settings && settings.whatsappNumber) || '59174652185').replace(/\D/g, '');
  return {
    text,
    whatsappText: text,
    netflixAnnualPriceBs: 144,
    spotifyMonthlyPriceBs: 50,
    freeNetflix,
    freeSpotify,
    whatsappShareUrl: `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`,
    directWaUrl: `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`,
  };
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
            ? `🟢 Quedan ${freeSlots} ${unitWord}`
            : '🔴 Agotado hoy en Bóveda (A pedido)',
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
            ? `🟢 ${fallbackStock} disponibles hoy`
            : '🔴 Agotado temporalmente'
          : '🟢 Disponible para activación hoy',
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
  calculateVaultAccountFinancials,
  appendVaultAccountHistoryLog,
  upgradeManualRenewalToAnnual,
  quickExtendManualRenewal,
  formatWeeklyRenewalsPlainText,
  calculateVaultGlobalProfitSummary,
  registerQuickWhatsAppVaultSale,
  executeVaultWarrantyReplacement,
  updateSoldVaultSlotPrices,
  updateSoldOrderPrices,
  buildFrequentClientsAgenda,
  upsertFrequentClient,
  buildQuickWhatsappDailyCatalogText,
  buildStreamingDurationPlans,
  buildStreamingDuoProfilePlans,
  buildCrossServiceStreamingCombos,
  calculateMonthlyFinancialBreakdown,
  syncPublicProductsStockWithVault,
};


