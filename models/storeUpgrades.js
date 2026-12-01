/**
 * Módulos de lógica pura para las mejoras de tienda y caja (/models/storeUpgrades.js):
 * - Verificador oficial de facturas (FAC-YYYY-XXXXXX / VER-...)
 * - Repetir compra en 1 clic (URL segura con plan e ID precargados)
 * - Detección de referencias QR/Yape duplicadas
 * - Cupones relámpago con expiración y cuenta regresiva
 * - Cierre de caja y exportación contable CSV con protección contra inyección de fórmulas
 */

function maskPrivateContact(rawVal) {
  const s = String(rawVal || '').trim();
  if (!s) return 'Protegido';
  if (s.includes('@')) {
    const [local, domain] = s.split('@');
    if (!local || !domain) return 'Protegido';
    const visible = local.slice(0, Math.min(3, local.length));
    return `${visible}***@${domain}`;
  }
  const digits = s.replace(/\D/g, '');
  if (digits.length >= 7) {
    return `${digits.slice(0, 3)}****${digits.slice(-3)}`;
  }
  if (s.length <= 4) return `${s[0]}***`;
  return `${s.slice(0, 3)}***${s.slice(-2)}`;
}

function normalizeLookupCode(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

/**
 * Busca y verifica una factura oficial por número FAC-..., código VER-... o ticket #GR-...
 * Devuelve solo campos seguros para consulta pública.
 */
function verifyOfficialInvoiceCode(db, rawQuery) {
  const q = normalizeLookupCode(rawQuery);
  if (!q || q.length < 4) {
    return {
      found: false,
      error: 'Ingresa un número de factura (ej. FAC-2026-000001) o código de verificación (VER-...).',
    };
  }

  const qNoHash = q.replace(/^#/, '');
  const qWithHash = `#${qNoHash}`;

  const invoices = Array.isArray(db && db.invoices) ? db.invoices : [];
  const orders = Array.isArray(db && db.orders) ? db.orders : [];

  let matchedInvoice = invoices.find((inv) => {
    const num = normalizeLookupCode(inv && inv.invoiceNumber);
    const ver = normalizeLookupCode(inv && inv.verificationCode);
    const ord = normalizeLookupCode(inv && inv.orderCode);
    return (
      (num && num === q) ||
      (ver && ver === q) ||
      (ord && (ord === q || ord === qWithHash || ord.replace(/^#/, '') === qNoHash))
    );
  });

  if (!matchedInvoice) {
    const matchedOrder = orders.find((o) => {
      if (!o || !o.invoice) return false;
      const num = normalizeLookupCode(o.invoice.invoiceNumber);
      const ver = normalizeLookupCode(o.invoice.verificationCode);
      const ord = normalizeLookupCode(o.code);
      return (
        (num && num === q) ||
        (ver && ver === q) ||
        (ord && (ord === q || ord === qWithHash || ord.replace(/^#/, '') === qNoHash))
      );
    });
    if (matchedOrder && matchedOrder.invoice) {
      matchedInvoice = matchedOrder.invoice;
    }
  }

  if (!matchedInvoice) {
    return {
      found: false,
      query: q,
      error: `No encontramos ninguna factura oficial emitida con el código "${q}". Verifica que esté bien escrito o solicita la emisión en el comprobante de tu pedido.`,
    };
  }

  const totalBs = Number(
    matchedInvoice.totalBs ??
      (matchedInvoice.totals && matchedInvoice.totals.totalBs) ??
      0
  );
  const totalUsd = Number(
    matchedInvoice.totalUsd ??
      (matchedInvoice.totals && matchedInvoice.totals.totalUsd) ??
      0
  );

  const items = Array.isArray(matchedInvoice.items)
    ? matchedInvoice.items.map((it) => ({
        name: String(it.name || it.productName || 'Servicio Digital'),
        detail: String(it.detail || it.packageName || ''),
        qty: Math.max(1, Number(it.qty || it.quantity || 1)),
        amountBs: Number(it.amountBs ?? it.subtotalBs ?? it.unitPriceBs ?? totalBs),
      }))
    : [
        {
          name: String(matchedInvoice.productName || 'Servicio Digital GAMERECHARGES'),
          detail: String(matchedInvoice.packageName || ''),
          qty: 1,
          amountBs: totalBs,
        },
      ];

  const customerObj = matchedInvoice.customer || {};
  const issuerObj = matchedInvoice.issuer || {};
  const paymentObj = matchedInvoice.payment || {};

  return {
    found: true,
    verified: true,
    invoice: {
      invoiceNumber: String(matchedInvoice.invoiceNumber || ''),
      verificationCode: String(matchedInvoice.verificationCode || ''),
      orderCode: String(matchedInvoice.orderCode || ''),
      issuedAtDisplay: String(
        matchedInvoice.issuedAtDisplay ||
          matchedInvoice.issuedDateDisplay ||
          matchedInvoice.issuedAt ||
          ''
      ),
      statusLabel: String(matchedInvoice.statusLabel || 'PAGADO Y VERIFICADO'),
      issuerName: String(issuerObj.name || 'GAMERECHARGES BOLIVIA'),
      issuerHolder: String(issuerObj.holder || 'Hector Zelada Vera'),
      customerNick: String(customerObj.nick || customerObj.name || 'Cliente Verificado'),
      customerDestinationMasked: maskPrivateContact(
        customerObj.destination || customerObj.playerId || ''
      ),
      paymentMethod: String(
        paymentObj.methodLabel || paymentObj.method || matchedInvoice.paymentMethod || 'QR Simple Bolivia / Yape'
      ),
      paymentReferenceMasked: maskPrivateContact(
        paymentObj.reference || matchedInvoice.paymentReference || ''
      ),
      totalBs: Number(totalBs.toFixed(2)),
      totalUsd: Number(totalUsd.toFixed(2)),
      items,
      conceptSummary: String(
        (matchedInvoice.aiContent && matchedInvoice.aiContent.conceptSummary) ||
          matchedInvoice.conceptSummary ||
          ''
      ),
      warrantyClause: String(
        (matchedInvoice.aiContent && matchedInvoice.aiContent.warrantyClause) ||
          matchedInvoice.warrantyClause ||
          'Garantía oficial GAMERECHARGES Bolivia vigente.'
      ),
    },
  };
}

/**
 * Construye la URL de "Repetir Compra en 1 Clic" desde el perfil del cliente
 * hacia la página del producto con el mismo plan, ID de jugador y WhatsApp precargados.
 */
function buildRepeatPurchaseUrl(order, fallbackWhatsapp = '') {
  if (!order || !order.gameSlug) return null;
  const slug = String(order.gameSlug).trim();
  if (!slug || slug === 'creditos' || slug === 'membresia-vip') return null;

  const params = new URLSearchParams();
  if (order.code) params.set('repeatOrder', String(order.code).trim());
  if (order.packageId) params.set('packageId', String(order.packageId).trim());
  if (order.packageName) params.set('packageName', String(order.packageName).trim());
  if (order.playerId) {
    const cleanPlayer = String(order.playerId)
      .replace(/^RENOVAR MISMA CUENTA:\s*/i, '')
      .trim();
    if (cleanPlayer) params.set('playerId', cleanPlayer);
  }
  const wa = String(order.whatsapp || fallbackWhatsapp || '').trim();
  if (wa) params.set('whatsapp', wa);

  return `/juego/${encodeURIComponent(slug)}?${params.toString()}#selected-package-summary`;
}

/**
 * Verifica si el número de referencia de un comprobante QR/Yape ya fue utilizado
 * en otro pedido distinto dentro de la base de datos.
 */
function checkDuplicateReceiptReference(orders, detectedReference, excludeOrderId = '') {
  const cleanRef = String(detectedReference || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');

  // Ignorar referencias vacías, muy cortas o placeholders generados localmente
  if (!cleanRef || cleanRef.length < 5 || /^QR-\d{6}$/.test(cleanRef) || cleanRef === 'N/A' || cleanRef === '-') {
    return { isDuplicate: false, matchedOrderCode: null };
  }

  const list = Array.isArray(orders) ? orders : [];
  for (const o of list) {
    if (!o) continue;
    if (excludeOrderId && (String(o.id || '') === String(excludeOrderId) || String(o.code || '') === String(excludeOrderId))) {
      continue;
    }
    const candidates = [
      o.receiptReference,
      o.aiVerification && o.aiVerification.detectedReference,
    ];
    for (const c of candidates) {
      const normalized = String(c || '')
        .trim()
        .toUpperCase()
        .replace(/\s+/g, '');
      if (normalized && normalized.length >= 5 && normalized === cleanRef) {
        return {
          isDuplicate: true,
          matchedOrderCode: o.code || o.id || 'Pedido anterior',
          matchedOrderDate: o.createdAt || null,
        };
      }
    }
  }

  return { isDuplicate: false, matchedOrderCode: null };
}

/**
 * Verifica si un cupón está vencido por fecha (`expiresAt`)
 */
function isCouponExpired(coupon, nowMs = Date.now()) {
  if (!coupon || !coupon.expiresAt) return false;
  const expMs = new Date(coupon.expiresAt).getTime();
  if (!Number.isFinite(expMs)) return false;
  return nowMs >= expMs;
}

/**
 * Obtiene el cupón relámpago activo para mostrar en la barra de cuenta regresiva del Inicio.
 */
function getActiveFlashCoupon(coupons, nowMs = Date.now()) {
  const list = Array.isArray(coupons) ? coupons : [];
  const candidates = list.filter((c) => {
    if (!c || !c.active) return false;
    const hasCountdown = Boolean(c.isFlash || c.expiresAt);
    if (!hasCountdown) return false;
    if (c.expiresAt && isCouponExpired(c, nowMs)) return false;
    if (Number(c.maxUses || 0) > 0 && Number(c.usedCount || 0) >= Number(c.maxUses)) {
      return false;
    }
    return true;
  });

  if (candidates.length === 0) return null;

  // Priorizar los marcados explícitamente como isFlash y luego el que vence más pronto
  candidates.sort((a, b) => {
    if (Boolean(a.isFlash) !== Boolean(b.isFlash)) {
      return a.isFlash ? -1 : 1;
    }
    const expA = a.expiresAt ? new Date(a.expiresAt).getTime() : Number.MAX_SAFE_INTEGER;
    const expB = b.expiresAt ? new Date(b.expiresAt).getTime() : Number.MAX_SAFE_INTEGER;
    return expA - expB;
  });

  const best = candidates[0];
  const maxUses = Number(best.maxUses || 0);
  const usedCount = Number(best.usedCount || 0);
  return {
    id: best.id || '',
    code: String(best.code || '').toUpperCase(),
    discountType: best.discountType === 'percentage' ? 'percentage' : 'fixed_bs',
    discountValue: Number(best.discountValue || 0),
    minPurchaseBs: Number(best.minPurchaseBs || 0),
    maxUses,
    usedCount,
    remainingUses: maxUses > 0 ? Math.max(0, maxUses - usedCount) : null,
    expiresAt: best.expiresAt || null,
    flashBannerText: String(best.flashBannerText || '').trim(),
  };
}

/**
 * Sanitiza un valor para CSV evitando inyección de fórmulas en Excel (=, +, -, @, tab, CR)
 */
function sanitizeCsvCell(val) {
  let s = String(val === undefined || val === null ? '' : val);
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  s = s.replace(/"/g, '""');
  return `"${s}"`;
}

function getBoliviaDateKey(isoOrDate) {
  try {
    const d = isoOrDate ? new Date(isoOrDate) : new Date();
    if (Number.isNaN(d.getTime())) return '';
    // Formato YYYY-MM-DD en zona horaria America/La_Paz (UTC-4)
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/La_Paz',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(d);
    const y = parts.find((p) => p.type === 'year')?.value || '';
    const m = parts.find((p) => p.type === 'month')?.value || '';
    const day = parts.find((p) => p.type === 'day')?.value || '';
    return `${y}-${m}-${day}`;
  } catch {
    return '';
  }
}

/**
 * Construye el reporte de Cierre de Caja y Contabilidad (hoy / mes / todo) en CSV con BOM UTF-8.
 */
function buildAccountingClosureReport(db, { period = 'todo', nowDate = new Date() } = {}) {
  const cleanPeriod = ['hoy', 'mes', 'todo'].includes(String(period || '').toLowerCase())
    ? String(period).toLowerCase()
    : 'todo';

  const todayKey = getBoliviaDateKey(nowDate);
  const monthKey = todayKey.slice(0, 7); // YYYY-MM

  const matchesPeriod = (isoVal) => {
    if (cleanPeriod === 'todo') return true;
    const key = getBoliviaDateKey(isoVal);
    if (!key) return false;
    if (cleanPeriod === 'hoy') return key === todayKey;
    if (cleanPeriod === 'mes') return key.slice(0, 7) === monthKey;
    return true;
  };

  const exchangeRate = Number((db && db.settings && db.settings.usdExchangeRate) || 12.3);
  const allOrders = Array.isArray(db && db.orders) ? db.orders : [];
  const allInvoices = Array.isArray(db && db.invoices) ? db.invoices : [];
  const allIncidents = Array.isArray(db && db.vaultIncidents) ? db.vaultIncidents : [];

  const filteredOrders = allOrders.filter((o) => matchesPeriod(o.deliveredAt || o.createdAt));
  const filteredInvoices = allInvoices.filter((inv) => matchesPeriod(inv.issuedAt || inv.createdAt));
  const filteredIncidents = allIncidents.filter((inc) => matchesPeriod(inc.createdAt));

  const deliveredOrders = filteredOrders.filter((o) => o.status === 'entregado');

  let qrTotalBs = 0;
  let binanceTotalBs = 0;
  let creditsTotalBs = 0;
  let otherTotalBs = 0;

  let totalRevenueBs = 0;
  let totalProviderCostBs = 0;

  for (const o of deliveredOrders) {
    const amount = Number(o.amountBs || 0);
    const cost = Number(o.providerCostBs ?? amount * 0.82);
    totalRevenueBs += amount;
    totalProviderCostBs += cost;

    const pm = String(o.paymentMethod || '').toLowerCase();
    if (pm.includes('binance') || pm.includes('usdt')) {
      binanceTotalBs += amount;
    } else if (pm.includes('credit') || pm.includes('saldo') || pm.includes('billetera')) {
      creditsTotalBs += amount;
    } else if (pm.includes('qr') || pm.includes('yape') || pm.includes('banco')) {
      qrTotalBs += amount;
    } else {
      otherTotalBs += amount;
    }
  }

  const totalIncidentLossBs = filteredIncidents.reduce(
    (acc, inc) => acc + Math.max(0, Number(inc.lossBs ?? inc.costBs ?? 0)),
    0
  );
  const grossProfitBs = totalRevenueBs - totalProviderCostBs;
  const netProfitAfterIncidentsBs = grossProfitBs - totalIncidentLossBs;

  const periodLabel =
    cleanPeriod === 'hoy'
      ? `CIERRE DEL DIA (${todayKey})`
      : cleanPeriod === 'mes'
      ? `CIERRE MENSUAL (${monthKey})`
      : 'HISTORICO COMPLETO';

  const lines = [
    `${sanitizeCsvCell('CIERRE DE CAJA Y CONTABILIDAD GAMERECHARGES BOLIVIA')},${sanitizeCsvCell(periodLabel)}`,
    `${sanitizeCsvCell('Fecha de Exportacion (BOT)')},${sanitizeCsvCell(todayKey)}`,
    `${sanitizeCsvCell('Tasa USD Referencial')},${exchangeRate.toFixed(2)}`,
    `${sanitizeCsvCell('Pedidos Entregados')},${deliveredOrders.length}`,
    `${sanitizeCsvCell('Facturas Oficiales Emitidas (FAC-...)')},${filteredInvoices.length}`,
    `${sanitizeCsvCell('Ingresos Totales (Bs)')},${totalRevenueBs.toFixed(2)}`,
    `${sanitizeCsvCell('Ingresos Totales Aprox (USD)')},${(totalRevenueBs / (exchangeRate || 12.3)).toFixed(2)}`,
    `${sanitizeCsvCell('Desglose QR Simple / Yape (Bs)')},${qrTotalBs.toFixed(2)}`,
    `${sanitizeCsvCell('Desglose Binance Pay (Bs)')},${binanceTotalBs.toFixed(2)}`,
    `${sanitizeCsvCell('Desglose Creditos Billetera (Bs)')},${creditsTotalBs.toFixed(2)}`,
    `${sanitizeCsvCell('Desglose Otros Metodos (Bs)')},${otherTotalBs.toFixed(2)}`,
    `${sanitizeCsvCell('Costos de Proveedor (Bs)')},${totalProviderCostBs.toFixed(2)}`,
    `${sanitizeCsvCell('Perdidas por Incidencias / Baneo Boveda (Bs)')},${totalIncidentLossBs.toFixed(2)}`,
    `${sanitizeCsvCell('Ganancia Neta Real Final (Bs)')},${netProfitAfterIncidentsBs.toFixed(2)}`,
    '',
    [
      'Codigo Pedido',
      'Numero Factura IA',
      'Fecha',
      'Cliente',
      'WhatsApp',
      'Producto',
      'Paquete',
      'Destino / ID',
      'Metodo Pago',
      'Referencia Pago',
      'Monto Final (Bs)',
      'Costo Proveedor (Bs)',
      'Ganancia Neta (Bs)',
      'Verificacion IA QR',
      'Estado',
    ].map(sanitizeCsvCell).join(','),
  ];

  for (const o of filteredOrders) {
    const amount = Number(o.amountBs || 0);
    const cost = Number(o.providerCostBs ?? amount * 0.82);
    const profit = o.status === 'entregado' ? amount - cost : 0;
    const aiTag = o.aiVerification
      ? o.aiVerification.isValid
        ? `OK (${Number(o.aiVerification.detectedAmountBs || 0).toFixed(2)} Bs)`
        : 'ALERTA'
      : 'Manual';

    lines.push(
      [
        sanitizeCsvCell(o.code),
        sanitizeCsvCell((o.invoice && o.invoice.invoiceNumber) || '-'),
        sanitizeCsvCell(o.deliveredAt || o.createdAt || ''),
        sanitizeCsvCell(o.userNick || o.userEmail || ''),
        sanitizeCsvCell(o.whatsapp || ''),
        sanitizeCsvCell(o.gameName || ''),
        sanitizeCsvCell(o.packageName || ''),
        sanitizeCsvCell(o.playerId || ''),
        sanitizeCsvCell(o.paymentMethod || ''),
        sanitizeCsvCell(o.receiptReference || '-'),
        amount.toFixed(2),
        cost.toFixed(2),
        profit.toFixed(2),
        sanitizeCsvCell(aiTag),
        sanitizeCsvCell(o.status === 'entregado' ? 'Entregado' : o.status || 'En Proceso'),
      ].join(',')
    );
  }

  if (filteredIncidents.length > 0) {
    lines.push('');
    lines.push(sanitizeCsvCell('DETALLE DE INCIDENCIAS / BAJAS DE PROVEEDOR EN BOVEDA'));
    lines.push(['Fecha', 'Servicio', 'Cuenta / Detalle', 'Motivo', 'Perdida (Bs)'].map(sanitizeCsvCell).join(','));
    for (const inc of filteredIncidents) {
      lines.push(
        [
          sanitizeCsvCell(inc.createdAt || ''),
          sanitizeCsvCell(inc.serviceName || inc.service || ''),
          sanitizeCsvCell(inc.accountLabel || inc.provider || ''),
          sanitizeCsvCell(inc.reason || ''),
          Number(inc.lossBs ?? inc.costBs ?? 0).toFixed(2),
        ].join(',')
      );
    }
  }

  const filename =
    cleanPeriod === 'hoy'
      ? `cierre-caja-hoy-${todayKey}-gamerecharges.csv`
      : cleanPeriod === 'mes'
      ? `cierre-caja-mes-${monthKey}-gamerecharges.csv`
      : `contabilidad-completa-gamerecharges.csv`;

  return {
    period: cleanPeriod,
    filename,
    summary: {
      deliveredCount: deliveredOrders.length,
      invoicesCount: filteredInvoices.length,
      totalRevenueBs: Number(totalRevenueBs.toFixed(2)),
      qrTotalBs: Number(qrTotalBs.toFixed(2)),
      binanceTotalBs: Number(binanceTotalBs.toFixed(2)),
      creditsTotalBs: Number(creditsTotalBs.toFixed(2)),
      totalProviderCostBs: Number(totalProviderCostBs.toFixed(2)),
      totalIncidentLossBs: Number(totalIncidentLossBs.toFixed(2)),
      netProfitAfterIncidentsBs: Number(netProfitAfterIncidentsBs.toFixed(2)),
    },
    csvContent: '\uFEFF' + lines.join('\r\n'),
  };
}

/**
 * 2.1 — Racha de Compras / Misiones visibles en portada y perfil:
 * Calcula el progreso hacia el próximo bono de saldo gratis (cada 3 compras entregadas = 5 Bs de bono
 * o +1000 GP canjeables), más el resumen de misiones pendientes.
 */
function buildPurchaseStreakBannerInfo(user, orders = [], milestoneTarget = 3, bonusRewardBs = 5) {
  const safeTarget = Math.max(1, Number(milestoneTarget) || 3);
  const safeBonusBs = Math.max(1, Number(bonusRewardBs) || 5);

  if (!user) {
    return {
      authenticated: false,
      completedOrdersCount: 0,
      currentCycleProgress: 0,
      milestoneTarget: safeTarget,
      ordersRemaining: safeTarget,
      progressPct: 12,
      bonusRewardBs: safeBonusBs,
      unlockedCyclesCount: 0,
      claimedCyclesCount: 0,
      canClaimStreakBonus: false,
      headline: `¡Completa ${safeTarget} compras y desbloquea +${safeBonusBs} Bs de saldo gratis en tu Billetera!`,
      subtext: 'Inicia sesión para activar tu Racha de Compras, girar la GamerWheel diaria y reclamar bonos.',
      pwaBonusAvailable: true,
    };
  }

  const userOrders = (Array.isArray(orders) ? orders : []).filter(
    (o) =>
      o &&
      o.status === 'entregado' &&
      !o.isTestNotification &&
      (String(o.userId || '') === String(user.id || '') ||
        (user.email && String(o.userEmail || '').toLowerCase() === String(user.email).toLowerCase()))
  );

  const completedOrdersCount = Math.max(
    userOrders.length,
    Math.max(0, Number(user.rechargeStreak || 0))
  );

  const unlockedCyclesCount = Math.floor(completedOrdersCount / safeTarget);
  const claimedCyclesCount = Math.max(0, Number(user.claimedStreakCycles || 0));
  const canClaimStreakBonus = unlockedCyclesCount > claimedCyclesCount;

  const currentCycleProgress = canClaimStreakBonus
    ? safeTarget
    : completedOrdersCount % safeTarget;
  const ordersRemaining = canClaimStreakBonus
    ? 0
    : Math.max(1, safeTarget - currentCycleProgress);
  const progressPct = canClaimStreakBonus
    ? 100
    : Math.min(95, Math.max(10, Math.round((currentCycleProgress / safeTarget) * 100)));

  const headline = canClaimStreakBonus
    ? `🎉 ¡Racha completada (${completedOrdersCount} compras)! Tienes +${safeBonusBs}.00 Bs de saldo gratis listos para reclamar`
    : ordersRemaining === 1
    ? `🔥 ¡Te falta solo 1 compra para desbloquear +${safeBonusBs}.00 Bs de saldo gratis en tu Billetera!`
    : `⚡ Llevas ${currentCycleProgress}/${safeTarget} compras en tu racha · Te faltan ${ordersRemaining} para ganar +${safeBonusBs}.00 Bs gratis`;

  const subtext = canClaimStreakBonus
    ? 'Reclama tu bono en 1 clic desde tu Perfil Gamer y úsalo en cualquier recarga o cuenta de streaming.'
    : `Cada ${safeTarget} compras verificadas desbloqueas +${safeBonusBs}.00 Bs de saldo directo + puntos VIP extra.`;

  return {
    authenticated: true,
    userId: user.id,
    userNick: user.nick || user.email || 'Gamer',
    completedOrdersCount,
    currentCycleProgress,
    milestoneTarget: safeTarget,
    ordersRemaining,
    progressPct,
    bonusRewardBs: safeBonusBs,
    unlockedCyclesCount,
    claimedCyclesCount,
    canClaimStreakBonus,
    headline,
    subtext,
    pwaBonusAvailable: !user.claimedPwaInstallBonus,
  };
}

/**
 * 2.2 — Centro de Garantía y Soporte en 1 clic:
 * Construye y valida un ticket de garantía vinculado a un pedido real (#GR-XXXX)
 * para que aparezca de inmediato en el Panel Admin con enlace directo de WhatsApp.
 */
function createWarrantySupportTicket({
  order,
  user,
  issueType = 'caida_cuenta',
  description = '',
  contactWhatsapp = '',
  nowDate = new Date(),
} = {}) {
  if (!order || !order.code) {
    return {
      ok: false,
      error: 'Selecciona un pedido válido para reportar soporte o garantía.',
    };
  }

  const allowedTypes = {
    caida_cuenta: '🔑 Caída de cuenta / Contraseña incorrecta',
    codigo_hogar: '📺 Solicitud de Código de Hogar / Actualización TV',
    perfil_ocupado: '👤 Perfil ocupado o PIN no funciona',
    recarga_demorada: '⏳ Consulta de entrega / Recarga pendiente',
    otro_soporte: '🛠️ Otro soporte técnico de garantía',
  };

  const cleanType = allowedTypes[issueType] ? issueType : 'caida_cuenta';
  const issueLabel = allowedTypes[cleanType];
  const cleanDesc = String(description || '')
    .trim()
    .slice(0, 360) || issueLabel;

  const wa = String(
    contactWhatsapp ||
      order.whatsapp ||
      (user && user.whatsapp) ||
      ''
  )
    .trim()
    .slice(0, 25);

  const ticketCode = `GAR-${String(order.code).replace(/^#/, '')}-${String(nowDate.getTime()).slice(-4)}`;

  return {
    ok: true,
    ticket: {
      id: `wt_${nowDate.getTime()}_${Math.random().toString(36).slice(2, 6)}`,
      ticketCode,
      orderId: order.id || '',
      orderCode: order.code,
      userId: (user && user.id) || order.userId || null,
      userNick: (user && user.nick) || order.userNick || 'Cliente',
      userEmail: (user && user.email) || order.userEmail || '',
      whatsapp: wa,
      gameSlug: order.gameSlug || '',
      gameName: order.gameName || 'Servicio Digital',
      packageName: order.packageName || '',
      playerId: order.playerId || '',
      deliveredCredentials: order.deliveredCredentials || '',
      amountBs: Number(order.amountBs || 0),
      issueType: cleanType,
      issueLabel,
      description: cleanDesc,
      status: 'abierto', // 'abierto' | 'en_revision' | 'resuelto'
      adminResolutionNote: '',
      createdAt: nowDate.toISOString(),
      resolvedAt: null,
    },
  };
}

/**
 * 3.1 — Radar de Renovaciones de Streaming (Panel Admin):
 * Unifica cuentas de manualRenewals y pedidos de streaming/software próximos a vencer
 * (especialmente <= 3 días o recién vencidos) con mensaje de WhatsApp personalizado en 1 toque.
 */
function buildStreamingRenewalRadar(db, { nowMs = Date.now(), daysThreshold = 7 } = {}) {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const maxDays = Math.max(1, Number(daysThreshold) || 7);
  const settings = (db && db.settings) || {};
  const products = Array.isArray(db && db.products) ? db.products : [];
  const orders = Array.isArray(db && db.orders) ? db.orders : [];
  const manualRenewals = Array.isArray(db && db.manualRenewals) ? db.manualRenewals : [];

  const priceLookup = new Map();
  for (const p of products) {
    if (!p || !Array.isArray(p.packages)) continue;
    const minPkg = p.packages[0];
    if (minPkg) {
      priceLookup.set(String(p.slug || '').toLowerCase(), Number(minPkg.priceBs || minPkg.price || 35));
    }
  }

  const radarItems = [];
  const seenKeys = new Set();

  const buildWaUrl = ({ whatsapp, clientName, serviceName, packageName, amountBs, daysLeft, expiresDateDisplay, gameSlug }) => {
    const cleanPhone = String(whatsapp || settings.whatsappNumber || '59174652185').replace(/\D/g, '');
    const phoneWithCountry = cleanPhone.length === 8 ? `591${cleanPhone}` : cleanPhone;
    const urgencyText =
      daysLeft < 0
        ? `venció hace ${Math.abs(daysLeft)} día(s) (${expiresDateDisplay})`
        : daysLeft === 0
        ? `vence HOY (${expiresDateDisplay})`
        : `vence en ${daysLeft} día(s) (${expiresDateDisplay})`;

    const amountText = amountBs > 0 ? ` por *${Number(amountBs).toFixed(2)} Bs*` : '';
    const linkPart = gameSlug ? ` Puedes renovar directo aquí: https://gamerecharges.bo/juego/${gameSlug}` : '';
    const msg = `¡Hola *${clientName || 'Cliente'}*! 👋 Te escribimos de *GAMERECHARGES Bolivia* para recordarte que tu cuenta de *${serviceName}* (${packageName || 'Plan Activo'}) ${urgencyText}.${amountText} ¿Deseas renovarla para mantener tu mismo perfil e historial sin cortes?${linkPart}`;
    return {
      whatsappMessage: msg,
      whatsappUrl: `https://wa.me/${phoneWithCountry}?text=${encodeURIComponent(msg)}`,
    };
  };

  // 1. Incluir renovaciones manuales activas
  for (const r of manualRenewals) {
    if (!r || r.status === 'libre' || !r.expiresAt) continue;
    const expMs = new Date(r.expiresAt).getTime();
    if (!Number.isFinite(expMs)) continue;
    const daysLeft = Math.ceil((expMs - nowMs) / DAY_MS);
    if (daysLeft > maxDays || daysLeft < -15) continue;

    const expiresDateDisplay = new Date(expMs).toLocaleDateString('es-BO', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
    const clientName = r.customerName || r.clientName || 'Cliente';
    const serviceName = r.platform || r.service || 'Streaming 4K';
    const packageName = r.profileAssigned || r.planType || 'Perfil Activo';
    const amountBs = Number(r.salePriceBs || r.amountBs || 35);
    const waData = buildWaUrl({
      whatsapp: r.whatsapp,
      clientName,
      serviceName,
      packageName,
      amountBs,
      daysLeft,
      expiresDateDisplay,
      gameSlug: '',
    });

    const dedupKey = `mr:${r.id || ''}:${clientName}:${serviceName}`;
    seenKeys.add(dedupKey);

    radarItems.push({
      id: r.id || `mr-${radarItems.length}`,
      source: 'manual_renewal',
      referenceCode: r.orderCode || `REN-${String(r.id || '').slice(-4).toUpperCase()}`,
      clientName,
      whatsapp: r.whatsapp || '',
      accountEmail: r.accountEmail || '',
      serviceName,
      packageName,
      amountBs: Number(amountBs.toFixed(2)),
      expiresAtIso: new Date(expMs).toISOString(),
      expiresDateDisplay,
      daysLeft,
      urgencyTier: daysLeft < 0 ? 'expired' : daysLeft <= 3 ? 'critical_3d' : 'upcoming_7d',
      ...waData,
    });
  }

  // 2. Incluir pedidos web entregados de Streaming / Software
  for (const o of orders) {
    if (!o || o.status !== 'entregado' || o.isTestNotification) continue;
    const prod = products.find((p) => p.slug === o.gameSlug);
    const isStreamingOrSoftware =
      (prod && (prod.section === 'streaming' || prod.section === 'software')) ||
      /netflix|spotify|disney|youtube|max|crunchyroll|prime|capcut|canva|chatgpt|office/i.test(
        `${o.gameSlug || ''} ${o.gameName || ''}`
      );
    if (!isStreamingOrSoftware) continue;

    const pkgLower = String(o.packageName || '').toLowerCase();
    if (pkgLower.includes('permanente') || pkgLower.includes('vitalicia')) continue;

    let durationDays = 30;
    if (pkgLower.includes('3 meses') || pkgLower.includes('trimestral') || pkgLower.includes('90 d')) {
      durationDays = 90;
    } else if (pkgLower.includes('6 meses') || pkgLower.includes('180 d')) {
      durationDays = 180;
    } else if (pkgLower.includes('1 año') || pkgLower.includes('anual') || pkgLower.includes('12 meses')) {
      durationDays = 365;
    }

    const baseMs = new Date(o.deliveredAt || o.createdAt || nowMs).getTime();
    if (!Number.isFinite(baseMs)) continue;
    const expMs = baseMs + durationDays * DAY_MS;
    const daysLeft = Math.ceil((expMs - nowMs) / DAY_MS);
    if (daysLeft > maxDays || daysLeft < -15) continue;

    const expiresDateDisplay = new Date(expMs).toLocaleDateString('es-BO', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
    const clientName = o.userNick || o.userEmail || 'Cliente';
    const serviceName = o.gameName || 'Streaming';
    const packageName = o.packageName || 'Plan Mensual';
    const amountBs = Number(o.amountBs || priceLookup.get(String(o.gameSlug || '').toLowerCase()) || 35);

    const waData = buildWaUrl({
      whatsapp: o.whatsapp,
      clientName,
      serviceName,
      packageName,
      amountBs,
      daysLeft,
      expiresDateDisplay,
      gameSlug: o.gameSlug || '',
    });

    radarItems.push({
      id: o.id || o.code,
      source: 'web_order',
      referenceCode: o.code || '#GR',
      clientName,
      whatsapp: o.whatsapp || '',
      accountEmail: o.playerId || o.userEmail || '',
      serviceName,
      packageName,
      amountBs: Number(amountBs.toFixed(2)),
      expiresAtIso: new Date(expMs).toISOString(),
      expiresDateDisplay,
      daysLeft,
      urgencyTier: daysLeft < 0 ? 'expired' : daysLeft <= 3 ? 'critical_3d' : 'upcoming_7d',
      ...waData,
    });
  }

  radarItems.sort((a, b) => a.daysLeft - b.daysLeft);

  const dueIn3DaysCount = radarItems.filter((i) => i.daysLeft >= 0 && i.daysLeft <= 3).length;
  const expiredRecentlyCount = radarItems.filter((i) => i.daysLeft < 0).length;
  const upcomingWeekCount = radarItems.filter((i) => i.daysLeft > 3 && i.daysLeft <= maxDays).length;
  const potentialRenewalRevenueBs = radarItems.reduce((sum, i) => sum + Number(i.amountBs || 0), 0);

  return {
    items: radarItems,
    summary: {
      totalRadarCount: radarItems.length,
      dueIn3DaysCount,
      expiredRecentlyCount,
      upcomingWeekCount,
      potentialRenewalRevenueBs: Number(potentialRenewalRevenueBs.toFixed(2)),
    },
  };
}

/**
 * 3.2 — Gráficas de Ventas y Rentabilidad (Panel Admin):
 * Calcula series visuales listas para graficar:
 * - Ventas e ingresos netos de los últimos 7 días
 * - Rentabilidad y margen por categoría (Juegos, Streaming, Software, Gift Cards, etc.)
 * - Horas pico de compra en horario de Bolivia (America/La_Paz)
 */
function buildAdminVisualAnalytics(db, { nowDate = new Date() } = {}) {
  const orders = (Array.isArray(db && db.orders) ? db.orders : []).filter(
    (o) => o && o.status === 'entregado' && !o.isTestNotification
  );
  const products = Array.isArray(db && db.products) ? db.products : [];
  const productBySlug = new Map();
  for (const p of products) {
    if (p && p.slug) productBySlug.set(String(p.slug).toLowerCase(), p);
  }

  // 1. Serie de los últimos 7 días
  const dailyMap = new Map();
  const dayNamesShort = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(nowDate.getTime() - i * 24 * 60 * 60 * 1000);
    const key = getBoliviaDateKey(d);
    const label = `${dayNamesShort[d.getDay()]} ${key.slice(8, 10)}/${key.slice(5, 7)}`;
    dailyMap.set(key, {
      dateKey: key,
      label,
      revenueBs: 0,
      profitBs: 0,
      ordersCount: 0,
    });
  }

  // 2. Categorías que más dejan ganancia
  const categoryLabels = {
    games: { key: 'games', label: '🎮 Videojuegos', colorClass: 'from-cyan-400 to-cyan-600', textClass: 'text-cyan-300' },
    streaming: { key: 'streaming', label: '🎬 Streaming 4K', colorClass: 'from-red-400 to-red-600', textClass: 'text-red-300' },
    software: { key: 'software', label: '💻 Software & IA', colorClass: 'from-blue-400 to-blue-600', textClass: 'text-blue-300' },
    giftcards: { key: 'giftcards', label: '🎁 Gift Cards', colorClass: 'from-purple-400 to-purple-600', textClass: 'text-purple-300' },
    account_recharge: { key: 'account_recharge', label: '👑 Supercell & Login', colorClass: 'from-amber-400 to-amber-600', textClass: 'text-amber-300' },
    services: { key: 'services', label: '🌐 Páginas Web & Otros', colorClass: 'from-emerald-400 to-emerald-600', textClass: 'text-emerald-300' },
  };
  const categoryStatsMap = new Map();
  for (const meta of Object.values(categoryLabels)) {
    categoryStatsMap.set(meta.key, {
      ...meta,
      revenueBs: 0,
      costBs: 0,
      profitBs: 0,
      ordersCount: 0,
    });
  }

  // 3. Franjas horarias pico (Mañana 06-11, Tarde 12-17, Noche 18-23, Madrugada 00-05)
  const hourBuckets = [
    { key: 'manana', label: '🌅 Mañana (06:00 - 11:59)', range: [6, 11], ordersCount: 0, revenueBs: 0 },
    { key: 'tarde', label: '☀️ Tarde (12:00 - 17:59)', range: [12, 17], ordersCount: 0, revenueBs: 0 },
    { key: 'noche', label: '🌙 Noche Pico (18:00 - 23:59)', range: [18, 23], ordersCount: 0, revenueBs: 0 },
    { key: 'madrugada', label: '🦉 Madrugada (00:00 - 05:59)', range: [0, 5], ordersCount: 0, revenueBs: 0 },
  ];

  for (const o of orders) {
    const amountBs = Math.max(0, Number(o.amountBs || 0));
    const costBs =
      o.providerCostBs !== undefined && Number(o.providerCostBs) >= 0
        ? Number(o.providerCostBs)
        : Number((amountBs * 0.8).toFixed(2));
    const profitBs = amountBs - costBs;

    const tsRaw = o.deliveredAt || o.createdAt;
    const dKey = getBoliviaDateKey(tsRaw);
    if (dailyMap.has(dKey)) {
      const dEntry = dailyMap.get(dKey);
      dEntry.revenueBs = Number((dEntry.revenueBs + amountBs).toFixed(2));
      dEntry.profitBs = Number((dEntry.profitBs + profitBs).toFixed(2));
      dEntry.ordersCount += 1;
    }

    const prod = productBySlug.get(String(o.gameSlug || '').toLowerCase());
    let secKey = (prod && prod.section) || 'games';
    if (!categoryStatsMap.has(secKey)) {
      if (/netflix|spotify|disney|youtube|max|crunchy|prime/i.test(String(o.gameName || ''))) {
        secKey = 'streaming';
      } else if (/capcut|canva|office|windows|autodesk|chatgpt/i.test(String(o.gameName || ''))) {
        secKey = 'software';
      } else {
        secKey = 'games';
      }
    }
    const cEntry = categoryStatsMap.get(secKey);
    if (cEntry) {
      cEntry.revenueBs = Number((cEntry.revenueBs + amountBs).toFixed(2));
      cEntry.costBs = Number((cEntry.costBs + costBs).toFixed(2));
      cEntry.profitBs = Number((cEntry.profitBs + profitBs).toFixed(2));
      cEntry.ordersCount += 1;
    }

    // Hora en Bolivia (UTC-4)
    const dObj = tsRaw ? new Date(tsRaw) : nowDate;
    if (!Number.isNaN(dObj.getTime())) {
      const botHour = (dObj.getUTCHours() + 20) % 24;
      const bucket = hourBuckets.find((b) => botHour >= b.range[0] && botHour <= b.range[1]);
      if (bucket) {
        bucket.ordersCount += 1;
        bucket.revenueBs = Number((bucket.revenueBs + amountBs).toFixed(2));
      }
    }
  }

  const dailySeries = Array.from(dailyMap.values());
  const maxDailyRevenue = Math.max(1, ...dailySeries.map((d) => d.revenueBs));
  const maxDailyProfit = Math.max(1, ...dailySeries.map((d) => Math.max(0, d.profitBs)));
  const dailySeriesWithBars = dailySeries.map((d) => ({
    ...d,
    revenueBarPct: d.revenueBs > 0 ? Math.max(8, Math.round((d.revenueBs / maxDailyRevenue) * 100)) : 4,
    profitBarPct: d.profitBs > 0 ? Math.max(8, Math.round((d.profitBs / maxDailyProfit) * 100)) : 4,
  }));

  const categoriesList = Array.from(categoryStatsMap.values())
    .filter((c) => c.ordersCount > 0 || c.key === 'games' || c.key === 'streaming' || c.key === 'software')
    .sort((a, b) => b.profitBs - a.profitBs || b.revenueBs - a.revenueBs);

  const totalCatProfit = Math.max(
    1,
    categoriesList.reduce((acc, c) => acc + Math.max(0, c.profitBs), 0)
  );
  const categoriesWithShare = categoriesList.map((c) => ({
    ...c,
    marginPct: c.revenueBs > 0 ? Number(((c.profitBs / c.revenueBs) * 100).toFixed(1)) : 0,
    profitSharePct: c.profitBs > 0 ? Math.max(6, Math.round((c.profitBs / totalCatProfit) * 100)) : 0,
  }));

  const maxBucketOrders = Math.max(1, ...hourBuckets.map((b) => b.ordersCount));
  const peakHoursSeries = hourBuckets.map((b) => ({
    ...b,
    barPct: b.ordersCount > 0 ? Math.max(10, Math.round((b.ordersCount / maxBucketOrders) * 100)) : 4,
  }));
  const topPeakBucket = [...peakHoursSeries].sort((a, b) => b.ordersCount - a.ordersCount || b.revenueBs - a.revenueBs)[0];

  return {
    dailySeries: dailySeriesWithBars,
    categories: categoriesWithShare,
    peakHours: peakHoursSeries,
    topCategory: categoriesWithShare[0] || null,
    topPeakBucket: topPeakBucket || null,
  };
}

/**
 * #10 — Buscador tolerante a errores ortográficos y sinónimos bolivianos/gamer
 */
const SEARCH_PHONETIC_ALIASES = [
  ['fri fair', 'free fire'],
  ['frifair', 'free fire'],
  ['freefire', 'free fire'],
  ['fri', 'free fire'],
  ['neflis', 'netflix'],
  ['netflis', 'netflix'],
  ['netfli', 'netflix'],
  ['netfliz', 'netflix'],
  ['robox', 'roblox'],
  ['robolx', 'roblox'],
  ['robux', 'roblox'],
  ['espotifai', 'spotify'],
  ['spotifi', 'spotify'],
  ['espotify', 'spotify'],
  ['disnei', 'disney'],
  ['disni', 'disney'],
  ['cranchi', 'crunchyroll'],
  ['crunchi', 'crunchyroll'],
  ['yutub', 'youtube'],
  ['yutube', 'youtube'],
  ['youtobe', 'youtube'],
  ['capcu', 'capcut'],
  ['cap cut', 'capcut'],
  ['canba', 'canva'],
  ['fornai', 'fortnite'],
  ['fornite', 'fortnite'],
  ['pavos', 'fortnite'],
  ['maincra', 'minecraft'],
  ['mincraf', 'minecraft'],
  ['mobail', 'mobile legends'],
  ['mlbb', 'mobile legends'],
  ['valo', 'valorant'],
  ['gensin', 'genshin'],
  ['ofis', 'office'],
  ['windos', 'windows'],
  ['autocad', 'autodesk'],
  ['gpt', 'chatgpt'],
  ['diamantes', 'free fire mobile legends'],
  ['monedas', 'tiktok'],
];

function normalizeSearchText(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function boundedLevenshtein(a, b, maxDist = 2) {
  const s = String(a || '');
  const t = String(b || '');
  if (s === t) return 0;
  if (Math.abs(s.length - t.length) > maxDist) return maxDist + 1;
  const n = s.length;
  const m = t.length;
  if (n === 0) return m;
  if (m === 0) return n;
  let prev = new Array(m + 1);
  let curr = new Array(m + 1);
  for (let j = 0; j <= m; j++) prev[j] = j;
  for (let i = 1; i <= n; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    for (let j = 1; j <= m; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (curr[j] < rowMin) rowMin = curr[j];
    }
    if (rowMin > maxDist) return maxDist + 1;
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[m];
}

function expandSearchQueryAliases(rawQuery) {
  let norm = normalizeSearchText(rawQuery);
  if (!norm) return '';
  for (const [alias, canonical] of SEARCH_PHONETIC_ALIASES) {
    if (norm === alias || norm.includes(alias)) {
      norm = norm.split(alias).join(canonical);
    }
  }
  return norm.replace(/\s+/g, ' ').trim();
}

function fuzzySearchCatalog(items, rawQuery) {
  const list = Array.isArray(items) ? items : [];
  const normRaw = normalizeSearchText(rawQuery);
  if (!normRaw) return list;

  const expanded = expandSearchQueryAliases(normRaw);
  const queryTokens = expanded.split(' ').filter((w) => w.length >= 2);
  if (queryTokens.length === 0) {
    return list.filter((it) =>
      normalizeSearchText(`${it.name || ''} ${it.category || ''} ${it.section || ''} ${it.packagesText || ''}`).includes(normRaw)
    );
  }

  const scored = [];
  for (const it of list) {
    const nameNorm = normalizeSearchText(it.name || '');
    const haystack = normalizeSearchText(
      `${it.name || ''} ${it.slug || ''} ${it.category || ''} ${it.section || ''} ${it.packagesText || ''}`
    );
    const hayWords = haystack.split(' ').filter(Boolean);

    let score = 0;
    if (nameNorm === expanded || nameNorm === normRaw) {
      score += 120;
    } else if (nameNorm.includes(expanded) || haystack.includes(expanded)) {
      score += 80;
    } else if (haystack.includes(normRaw)) {
      score += 70;
    }

    let matchedTokens = 0;
    for (const qTok of queryTokens) {
      if (haystack.includes(qTok)) {
        matchedTokens += 1;
        score += nameNorm.includes(qTok) ? 28 : 16;
        continue;
      }
      const allowedDist = qTok.length >= 5 ? 2 : 1;
      let bestDist = allowedDist + 1;
      for (const hWord of hayWords) {
        if (Math.abs(hWord.length - qTok.length) > allowedDist + 2) continue;
        const probe = hWord.length > qTok.length + 1 ? hWord.slice(0, qTok.length + 1) : hWord;
        const d = boundedLevenshtein(qTok, probe, allowedDist);
        if (d < bestDist) bestDist = d;
        const dFull = boundedLevenshtein(qTok, hWord, allowedDist);
        if (dFull < bestDist) bestDist = dFull;
        if (bestDist === 0) break;
      }
      if (bestDist <= allowedDist) {
        matchedTokens += 1;
        score += bestDist === 1 ? 18 : 10;
      }
    }

    const minRequired = queryTokens.length === 1 ? 1 : Math.ceil(queryTokens.length * 0.6);
    if (score > 0 && matchedTokens >= minRequired) {
      scored.push({ item: it, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.item);
}

/**
 * #20 — Plantillas de Mensajes Rápidos de WhatsApp (1 clic en Panel Admin)
 */
function getDefaultWhatsappQuickTemplates() {
  return [
    {
      id: 'tpl_pago_ok',
      title: 'Pago confirmado',
      category: 'Caja',
      body: 'Hola {cliente}, ya confirmamos tu pago por {monto} Bs del pedido {codigo} ({producto}). En unos minutos te enviamos la entrega.',
    },
    {
      id: 'tpl_proceso',
      title: 'Recarga en proceso',
      category: 'Juegos',
      body: 'Hola {cliente}, estamos procesando tu recarga de {producto} ({paquete}) del pedido {codigo}. Te avisamos apenas quede acreditada.',
    },
    {
      id: 'tpl_codigo_hogar',
      title: 'Instrucciones TV / Código Hogar',
      category: 'Streaming',
      body: 'Hola {cliente}, sobre tu cuenta de {producto} ({codigo}): presiona "Actualizar hogar" o "Estoy de viaje" en tu TV y avísame aquí para pasarte el código al instante.',
    },
    {
      id: 'tpl_cambiar_clave',
      title: 'Reglas de cuenta y clave',
      category: 'Streaming',
      body: 'Hola {cliente}, recuerda no cambiar correo ni contraseña de tu perfil de {producto} para mantener activa tu garantía completa en GAMERECHARGES.',
    },
    {
      id: 'tpl_entregado',
      title: 'Entrega lista + calificación',
      category: 'Post-venta',
      body: 'Listo {cliente}, tu pedido {codigo} ({producto} · {paquete}) ya fue entregado. Puedes ver tu comprobante y dejarnos tu calificación rápida en el recibo.',
    },
  ];
}

function buildWhatsappTemplateUrl(phone, templateBody, context = {}) {
  const digits = String(phone || '59174652185').replace(/\D/g, '');
  const fullPhone = digits.length === 8 ? `591${digits}` : digits || '59174652185';
  const rendered = String(templateBody || '')
    .replace(/\{cliente\}/gi, String(context.cliente || 'Cliente'))
    .replace(/\{codigo\}/gi, String(context.codigo || '#GR'))
    .replace(/\{producto\}/gi, String(context.producto || 'tu pedido'))
    .replace(/\{paquete\}/gi, String(context.paquete || 'Plan'))
    .replace(/\{monto\}/gi, String(context.monto || '0.00'));
  return {
    text: rendered,
    url: `https://wa.me/${fullPhone}?text=${encodeURIComponent(rendered)}`,
  };
}

/**
 * #21 — Prioridad de cola por tiempo de espera (resalta pedidos > 5 min)
 */
function buildOrderWaitQueueInfo(orders, nowMs = Date.now(), slaMinutes = 5) {
  const list = Array.isArray(orders) ? orders : [];
  const threshold = Math.max(1, Number(slaMinutes) || 5);
  const queue = [];

  for (const o of list) {
    if (!o || o.isTestNotification) continue;
    const status = String(o.status || 'pendiente').toLowerCase();
    if (status === 'entregado' || status === 'cancelado' || status === 'rechazado') continue;
    const createdMs = new Date(o.createdAt || nowMs).getTime();
    const waitMs = Math.max(0, nowMs - (Number.isFinite(createdMs) ? createdMs : nowMs));
    const waitMinutes = Math.floor(waitMs / 60000);
    queue.push({
      id: o.id,
      code: o.code || '#GR',
      userNick: o.userNick || 'Cliente',
      whatsapp: o.whatsapp || '',
      gameName: o.gameName || 'Producto',
      packageName: o.packageName || '',
      amountBs: Number(o.amountBs || 0),
      status,
      assignedTo: o.assignedTo || null,
      createdAt: o.createdAt || new Date(nowMs).toISOString(),
      waitMinutes,
      waitLabel:
        waitMinutes >= 60
          ? `${Math.floor(waitMinutes / 60)}h ${waitMinutes % 60}m`
          : `${waitMinutes} min`,
      isOverdueSla: waitMinutes >= threshold,
      priorityScore: waitMinutes,
    });
  }

  queue.sort((a, b) => b.waitMinutes - a.waitMinutes);
  const overdueCount = queue.filter((q) => q.isOverdueSla).length;
  const maxWaitMinutes = queue.length > 0 ? queue[0].waitMinutes : 0;

  return {
    queue,
    pendingCount: queue.length,
    overdueCount,
    maxWaitMinutes,
    slaMinutes: threshold,
  };
}

/**
 * #23 — Ficha de Cliente (Mini-CRM) en Panel Admin
 */
function buildCustomerCrmProfiles(db) {
  const users = Array.isArray(db && db.users) ? db.users : [];
  const orders = (Array.isArray(db && db.orders) ? db.orders : []).filter(
    (o) => o && !o.isTestNotification
  );
  const warrantyTickets = Array.isArray(db && db.warrantyTickets) ? db.warrantyTickets : [];
  const notesMap = (db && db.customerCrmNotes && typeof db.customerCrmNotes === 'object')
    ? db.customerCrmNotes
    : {};

  const map = new Map();

  const getOrCreate = (key, seed = {}) => {
    const cleanKey = String(key || '').trim().toLowerCase();
    if (!cleanKey) return null;
    if (!map.has(cleanKey)) {
      map.set(cleanKey, {
        customerKey: cleanKey,
        userId: seed.userId || null,
        nick: seed.nick || 'Cliente',
        email: seed.email || '',
        whatsapp: seed.whatsapp || '',
        role: seed.role || 'cliente',
        creditsBs: Number(seed.creditsBs || 0),
        gamerPoints: Number(seed.gamerPoints || 0),
        totalSpentBs: 0,
        deliveredCount: 0,
        pendingCount: 0,
        warrantyCount: 0,
        lastOrderAt: null,
        productCounts: {},
        internalNote: typeof notesMap[cleanKey] === 'string' ? notesMap[cleanKey] : '',
      });
    } else {
      const existing = map.get(cleanKey);
      if (!existing.whatsapp && seed.whatsapp) existing.whatsapp = seed.whatsapp;
      if (!existing.email && seed.email) existing.email = seed.email;
      if (!existing.userId && seed.userId) existing.userId = seed.userId;
    }
    return map.get(cleanKey);
  };

  for (const u of users) {
    if (!u || (!u.email && !u.id)) continue;
    const key = u.email ? String(u.email).toLowerCase() : `uid:${u.id}`;
    getOrCreate(key, {
      userId: u.id,
      nick: u.nick || u.email,
      email: u.email || '',
      whatsapp: u.whatsapp || '',
      role: u.role || 'cliente',
      creditsBs: Number(u.credits || 0),
      gamerPoints: Number(u.gamerPoints || 0),
    });
  }

  for (const o of orders) {
    const key = o.userEmail
      ? String(o.userEmail).toLowerCase()
      : o.whatsapp
      ? `wa:${String(o.whatsapp).replace(/\D/g, '')}`
      : o.userNick
      ? `nick:${String(o.userNick).toLowerCase()}`
      : null;
    const prof = getOrCreate(key, {
      userId: o.userId || null,
      nick: o.userNick || 'Cliente',
      email: o.userEmail || '',
      whatsapp: o.whatsapp || '',
    });
    if (!prof) continue;

    if (o.status === 'entregado') {
      prof.deliveredCount += 1;
      prof.totalSpentBs = Number((prof.totalSpentBs + Number(o.amountBs || 0)).toFixed(2));
    } else if (o.status !== 'cancelado' && o.status !== 'rechazado') {
      prof.pendingCount += 1;
    }

    const gName = o.gameName || o.gameSlug || 'Servicio';
    prof.productCounts[gName] = (prof.productCounts[gName] || 0) + 1;

    const ts = o.deliveredAt || o.createdAt;
    if (ts && (!prof.lastOrderAt || new Date(ts).getTime() > new Date(prof.lastOrderAt).getTime())) {
      prof.lastOrderAt = ts;
    }
  }

  for (const wt of warrantyTickets) {
    if (!wt) continue;
    const key = wt.userEmail
      ? String(wt.userEmail).toLowerCase()
      : wt.whatsapp
      ? `wa:${String(wt.whatsapp).replace(/\D/g, '')}`
      : null;
    if (key && map.has(key)) {
      map.get(key).warrantyCount += 1;
    }
  }

  const profiles = Array.from(map.values()).map((p) => {
    const favoriteProducts = Object.entries(p.productCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([name, count]) => ({ name, count }));

    const tierLabel =
      p.totalSpentBs >= 500
        ? 'VIP Oro'
        : p.totalSpentBs >= 150
        ? 'Frecuente Plata'
        : p.deliveredCount > 0
        ? 'Cliente Activo'
        : 'Registrado';

    return {
      customerKey: p.customerKey,
      userId: p.userId,
      nick: p.nick,
      email: p.email,
      whatsapp: p.whatsapp,
      role: p.role,
      creditsBs: Number(p.creditsBs.toFixed(2)),
      gamerPoints: p.gamerPoints,
      totalSpentBs: p.totalSpentBs,
      deliveredCount: p.deliveredCount,
      pendingCount: p.pendingCount,
      warrantyCount: p.warrantyCount,
      lastOrderAt: p.lastOrderAt,
      favoriteProducts,
      tierLabel,
      internalNote: p.internalNote,
    };
  });

  profiles.sort(
    (a, b) =>
      b.totalSpentBs - a.totalSpentBs ||
      b.deliveredCount - a.deliveredCount ||
      b.warrantyCount - a.warrantyCount
  );

  return profiles;
}

/**
 * #24 — Modo "Solo Reservas / Mantenimiento"
 */
function normalizeStoreAvailabilitySettings(settings) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const raw = s.storeAvailability && typeof s.storeAvailability === 'object' ? s.storeAvailability : {};
  let mode = ['open', 'reservations', 'maintenance'].includes(raw.mode) ? raw.mode : 'open';
  if (mode === 'open' && s.maintenanceMode) {
    mode = 'maintenance';
  }
  const etaText = String(raw.etaText || '').trim().slice(0, 80);
  const defaultMsg =
    mode === 'reservations'
      ? 'Estamos recibiendo pedidos en modo Solo Reservas. Tu recarga o cuenta se despachará en el próximo turno confirmado.'
      : mode === 'maintenance'
      ? 'La tienda está en mantenimiento breve para actualizar inventario y pasarelas.'
      : '';

  return {
    mode,
    isOpen: mode === 'open',
    isReservationsOnly: mode === 'reservations',
    isMaintenance: mode === 'maintenance',
    bannerMessage: String(raw.bannerMessage || defaultMsg).trim().slice(0, 220),
    etaText,
  };
}

/**
 * #5 — Recordatorio personalizado de renovación por WhatsApp en 1 clic
 */
function buildPersonalizedRenewalReminder(item, cashierName = 'Jhoel') {
  const safeItem = item && typeof item === 'object' ? item : {};
  const clientName = String(safeItem.clientName || 'Cliente').trim();
  const serviceName = String(safeItem.serviceName || 'tu suscripción').trim();
  const packageName = String(safeItem.packageName || '').trim();
  const expiresDate = String(safeItem.expiresDateDisplay || '').trim();
  const daysLeft = Number(safeItem.daysLeft || 0);
  const amountBs = Number(safeItem.amountBs || 0);
  const cleanCashier = String(cashierName || 'Jhoel').trim();

  let timingPhrase = '';
  if (daysLeft < 0) {
    const daysAgo = Math.abs(daysLeft);
    timingPhrase = `venció hace ${daysAgo} ${daysAgo === 1 ? 'día' : 'días'}${expiresDate ? ` (${expiresDate})` : ''}`;
  } else if (daysLeft === 0) {
    timingPhrase = `vence hoy${expiresDate ? ` (${expiresDate})` : ''}`;
  } else {
    timingPhrase = `vence en ${daysLeft} ${daysLeft === 1 ? 'día' : 'días'}${expiresDate ? ` (${expiresDate})` : ''}`;
  }

  const priceLine = amountBs > 0 ? ` La renovación está en ${amountBs.toFixed(2).replace('.', ',')} Bs por QR Simple o Yape.` : '';
  const planSuffix = packageName ? ` (${packageName})` : '';
  const message = `Hola ${clientName}, te escribe ${cleanCashier} de GAMERECHARGES. Te aviso que tu cuenta de ${serviceName}${planSuffix} ${timingPhrase}.${priceLine} Si quieres renovarla sin perder tu perfil, respóndeme por aquí y te paso el QR.`;

  const digits = String(safeItem.whatsapp || '').replace(/\D/g, '');
  const phone = digits ? (digits.startsWith('591') ? digits : `591${digits}`) : '';
  const whatsappUrl = phone
    ? `https://wa.me/${phone}?text=${encodeURIComponent(message)}`
    : `https://wa.me/?text=${encodeURIComponent(message)}`;

  return {
    message,
    phone,
    whatsappUrl,
  };
}

/**
 * #7 — Meta de ventas del día en Admin (hora Bolivia UTC-4)
 */
function buildDailySalesGoalProgress(orders, settings = {}, nowMs = Date.now()) {
  const list = Array.isArray(orders) ? orders : [];
  const rawGoal = Number(settings && settings.dailySalesGoalBs);
  const goalBs = Number.isFinite(rawGoal) && rawGoal >= 50 ? Math.round(rawGoal) : 500;

  // Convertir timestamp a fecha calendario de Bolivia (UTC-4)
  const boliviaOffsetMs = -4 * 60 * 60 * 1000;
  const toBoliviaDayKey = (ms) => new Date(ms + boliviaOffsetMs).toISOString().slice(0, 10);
  const todayKey = toBoliviaDayKey(nowMs);

  let todayRevenueBs = 0;
  let todayOrdersCount = 0;
  let todayPendingBs = 0;

  for (const o of list) {
    if (!o || o.isTestNotification) continue;
    const status = String(o.status || '').toLowerCase();
    const refTs = new Date(o.deliveredAt || o.createdAt || 0).getTime();
    if (!Number.isFinite(refTs)) continue;
    if (toBoliviaDayKey(refTs) !== todayKey) continue;

    const amt = Number(o.amountBs || 0);
    if (status === 'entregado') {
      todayRevenueBs += amt;
      todayOrdersCount += 1;
    } else if (status === 'pendiente' || status === 'en_revision') {
      todayPendingBs += amt;
    }
  }

  todayRevenueBs = Number(todayRevenueBs.toFixed(2));
  todayPendingBs = Number(todayPendingBs.toFixed(2));
  const remainingBs = Number(Math.max(0, goalBs - todayRevenueBs).toFixed(2));
  const progressPct = goalBs > 0 ? Math.min(100, Math.round((todayRevenueBs / goalBs) * 100)) : 0;
  const rawPct = goalBs > 0 ? Math.round((todayRevenueBs / goalBs) * 100) : 0;

  return {
    todayKey,
    goalBs,
    todayRevenueBs,
    todayOrdersCount,
    todayPendingBs,
    remainingBs,
    progressPct,
    rawPct,
    isGoalMet: todayRevenueBs >= goalBs,
  };
}

/**
 * #9 — Preguntas frecuentes cortas y específicas por producto (copy directo, sin relleno)
 */
function buildProductShortFaqs(product, settings = {}) {
  const p = product && typeof product === 'object' ? product : {};
  const slug = String(p.slug || '').toLowerCase();
  const name = String(p.name || 'este servicio').trim();
  const section = String(p.section || 'games').toLowerCase();
  const recipient = (settings && settings.qrRecipientName) || 'Hector Zelada Vera';

  if (section === 'streaming' || /netflix|spotify|youtube|disney|max|prime|crunchyroll|paramount|vix|iptv/i.test(slug)) {
    const isNetflix = slug.includes('netflix');
    const isMusic = slug.includes('spotify') || slug.includes('youtube');
    return [
      {
        q: '¿Funciona en Smart TV, celular y computadora?',
        a: isMusic
          ? `Sí. Puedes usar ${name} en tu celular, PC, tablet y televisor sin restricciones dentro de Bolivia.`
          : `Sí. Tu acceso de ${name} funciona en Smart TV, Android, iPhone, laptop y navegador en calidad HD/4K.`,
      },
      {
        q: isNetflix ? '¿Qué hago si mi TV pide código de hogar?' : '¿Pide la contraseña de mi cuenta personal?',
        a: isNetflix
          ? 'Si tu televisor muestra el aviso de hogar, nos escribes por WhatsApp con tu código #GR y tu PIN de 4 dígitos. Te pasamos el enlace o código de verificación al momento.'
          : isMusic
          ? `Solo necesitamos el correo donde quieres activar ${name} (o te entregamos una cuenta lista, según el plan elegido). Nunca te pedimos contraseñas bancarias.`
          : `No necesitas darnos ninguna contraseña tuya. Nosotros te entregamos correo, clave y número de perfil asignado listo para entrar.`,
      },
      {
        q: '¿Cuánto tarda en llegar después de pagar por QR?',
        a: `De 5 a 15 minutos en horario de atención (09:00 a 23:30 BOT) tras verificar tu pago a ${recipient} o Binance Pay.`,
      },
      {
        q: '¿Puedo renovar el mismo perfil al terminar el mes?',
        a: 'Sí. Te avisamos antes de que venza para que mantengas tu historial y listas sin cambiar de perfil.',
      },
    ];
  }

  if (section === 'software' || /canva|capcut|windows|office|autodesk|adobe|chatgpt/i.test(slug)) {
    return [
      {
        q: '¿La licencia funciona en mi propia cuenta o correo?',
        a: `En la mayoría de planes de ${name} activamos directo en tu correo o te entregamos licencia original con guía de activación paso a paso.`,
      },
      {
        q: '¿Necesito compartir mi contraseña?',
        a: 'No. Si el plan es por invitación de equipo (como Canva o Autodesk), solo pones tu correo electrónico.',
      },
      {
        q: '¿Sirve para Windows y Mac?',
        a: `Sí, salvo que el plan indique un sistema específico (como Windows 11 Pro). Si tienes dudas antes de pagar, pregúntanos por WhatsApp.`,
      },
      {
        q: '¿Qué garantía incluye?',
        a: 'Cubre toda la duración contratada. Si la licencia se desactiva antes de tiempo, la reponemos sin costo adicional.',
      },
    ];
  }

  if (section === 'giftcards' || /gift|steam|playstation|xbox|roblox-card|google-play|apple/i.test(slug)) {
    return [
      {
        q: '¿Cómo recibo mi código digital?',
        a: `Al confirmar tu pago QR o Binance Pay, el código de ${name} aparece en tu recibo #GR y también te lo enviamos por WhatsApp.`,
      },
      {
        q: '¿Necesitan acceso a mi cuenta para entregar?',
        a: 'No. Recibes el código oficial para canjearlo tú mismo directo en la tienda oficial.',
      },
      {
        q: '¿En qué región funciona la tarjeta?',
        a: 'Revisa el título del paquete elegido (Bolivia, LATAM o USA). Si tu cuenta está en otra región, consúltanos antes de pagar para darte el código correcto.',
      },
    ];
  }

  if (section === 'services' || slug.includes('web')) {
    return [
      {
        q: '¿Incluye adaptación a celular y WhatsApp?',
        a: 'Sí. Todos los diseños se entregan listos para móvil y computadora con botones directos a tu WhatsApp.',
      },
      {
        q: '¿Cómo se acuerdan los detalles y tiempos?',
        a: 'Al reservar o agendar cotización coordinamos por WhatsApp el alcance, plazo exacto y forma de pago por etapas.',
      },
      {
        q: '¿Puedo pedir cambios después de la entrega?',
        a: 'Sí, incluye ronda de ajustes incluidos según el plan elegido.',
      },
    ];
  }

  // Videojuegos / Recargas directas por ID (Free Fire, Roblox, Mobile Legends, etc.)
  const isAccountRecharge = section === 'account_recharge';
  return [
    {
      q: isAccountRecharge ? '¿Por qué este plan pide datos de acceso?' : '¿Pide contraseña de mi cuenta de juego?',
      a: isAccountRecharge
        ? `Este plan de ${name} se acredita dentro de la tienda del juego. Solo se usa para completar la recarga y puedes cambiar tu clave apenas confirmes.`
        : `No. Para ${name} solo necesitamos tu ID de jugador${slug.includes('mobile-legends') ? ' y Zone ID' : ''}. Nunca te pedimos contraseña.`,
    },
    {
      q: '¿Cuánto demora en acreditarse?',
      a: 'Entre 5 y 15 minutos en horario de caja (09:00 a 23:30 BOT) una vez validado tu comprobante QR Simple, Yape o Binance Pay.',
    },
    {
      q: '¿Los precios ya están en Bolivianos sin comisiones?',
      a: 'Sí. El monto que ves en Bs es el total final que pagas por QR Simple o Yape Bolivia.',
    },
    {
      q: '¿Qué pasa si me equivoqué al escribir mi ID?',
      a: 'Avísanos de inmediato por WhatsApp con tu código #GR antes de que despachemos el pedido para corregirlo a tiempo.',
    },
  ];
}

module.exports = {
  maskPrivateContact,
  verifyOfficialInvoiceCode,
  buildRepeatPurchaseUrl,
  checkDuplicateReceiptReference,
  isCouponExpired,
  getActiveFlashCoupon,
  sanitizeCsvCell,
  buildAccountingClosureReport,
  buildPurchaseStreakBannerInfo,
  createWarrantySupportTicket,
  buildStreamingRenewalRadar,
  buildAdminVisualAnalytics,
  SEARCH_PHONETIC_ALIASES,
  normalizeSearchText,
  fuzzySearchCatalog,
  getDefaultWhatsappQuickTemplates,
  buildWhatsappTemplateUrl,
  buildOrderWaitQueueInfo,
  buildCustomerCrmProfiles,
  normalizeStoreAvailabilitySettings,
  buildPersonalizedRenewalReminder,
  buildDailySalesGoalProgress,
  buildProductShortFaqs,
};


