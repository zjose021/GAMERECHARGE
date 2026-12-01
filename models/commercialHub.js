/**
 * Centro Comercial, Combos Automáticos, A Pedido WhatsApp y Control de Bóveda
 * (/models/commercialHub.js)
 *
 * Lógica pura y determinista sin dependencias de DOM/Express:
 * - A pedido por WhatsApp (reemplaza "Sin stock" con mensaje directo pidiendo QR)
 * - Comercial #1: Armador de Combos Dúo / Trío / Mega Pack con descuento automático en Bs
 * - Comercial #2: Comparador Mensual vs Anual / Ahorro y costo por día
 * - Comercial #4: Sugerencias Cross-Sell para completar combo en /carrito
 * - Comercial #5: Lista de espera / Alertas de stock y precio por WhatsApp
 * - Admin & Bóveda #1: Swap de Bóveda en 1 Clic desde Tickets de Garantía
 * - Admin & Bóveda #2: Radar de Salud de Bóveda, Stock Crítico y Cola "A pedido"
 */

function formatBsClean(amount) {
  const num = Number(amount || 0);
  if (!Number.isFinite(num)) return '0,00';
  return num.toFixed(2).replace('.', ',');
}

function normalizeBoliviaPhone(rawPhone, fallback = '59174652185') {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return String(fallback || '59174652185').replace(/\D/g, '');
  if (digits.length === 8) return `591${digits}`;
  return digits;
}

/**
 * Extrae el tiempo / duración legible de un paquete (ej. "1 Mes", "3 Meses", "1 Año").
 */
function extractPlanDurationLabel(packageName = '') {
  const raw = String(packageName || '').trim();
  const lower = raw.toLowerCase();
  if (!raw) return 'Plan estándar';

  if (/\b2\s*a[ñn]os\b|24\s*meses|bianual/i.test(lower)) return '2 Años (24 meses)';
  if (/\b1\s*a[ñn]o\b|\banual\b|12\s*meses|365\s*d/i.test(lower)) return '1 Año (12 meses)';
  if (/\b6\s*meses\b|semestral|180\s*d/i.test(lower)) return '6 Meses';
  if (/\b3\s*meses\b|trimestral|90\s*d/i.test(lower)) return '3 Meses';
  if (/\b2\s*meses\b|60\s*d/i.test(lower)) return '2 Meses';
  if (/\b1\s*mes\b|mensual|30\s*d[ií]as/i.test(lower)) return '1 Mes (30 días)';
  if (/semanal|7\s*d[ií]as/i.test(lower)) return '7 Días (Semanal)';
  if (/permanente|vitalicia|de por vida|lifetime/i.test(lower)) return 'Licencia Permanente';
  return 'Entrega directa';
}

/**
 * Construye el mensaje y enlace directo de WhatsApp para productos "A pedido" (sin stock inmediato).
 * Ejemplo: "Hola GAMERECHARGES, quiero pedir Netflix Ultra HD (1 Perfil Anual · 1 Año) a 144,00 Bs. ¿Me pasas el QR para pagar por favor?"
 */
function buildOnDemandWhatsappOrder({
  productName = 'Producto',
  packageName = '',
  priceBs = 0,
  durationLabel = '',
  whatsappNumber = '59174652185',
} = {}) {
  const cleanProduct = String(productName || 'Producto').trim();
  const cleanPkg = String(packageName || '').trim();
  const resolvedDuration = String(durationLabel || '').trim() || extractPlanDurationLabel(cleanPkg);
  const numericPrice = Number(priceBs || 0);
  const priceStr = numericPrice > 0 ? `${formatBsClean(numericPrice)} Bs` : 'precio vigente';

  // Evitar repetir la duración si ya viene explícita en el nombre del paquete
  const pkgLower = cleanPkg.toLowerCase();
  const hasExplicitDuration =
    /\b(anual|mensual|semestral|trimestral|semanal|permanente|vitalicia|\d+\s*(mes|meses|a[ñn]o|a[ñn]os|d[ií]as))\b/i.test(
      pkgLower
    );
  let planDetail = cleanPkg;
  if (cleanPkg && !hasExplicitDuration && resolvedDuration && resolvedDuration !== 'Entrega directa') {
    planDetail = `${cleanPkg} (${resolvedDuration})`;
  } else if (!cleanPkg && resolvedDuration) {
    planDetail = resolvedDuration;
  }

  const planFragment = planDetail ? ` - ${planDetail}` : '';
  const message = `Hola GAMERECHARGES, quiero pedir ${cleanProduct}${planFragment} con precio de ${priceStr}. ¿Me pasas el QR para pagar por favor?`;
  const phone = normalizeBoliviaPhone(whatsappNumber, '59174652185');

  return {
    phone,
    durationLabel: resolvedDuration,
    priceDisplay: priceStr,
    message,
    whatsappUrl: `https://wa.me/${phone}?text=${encodeURIComponent(message)}`,
  };
}

/**
 * Comercial #1 y #4: Calcula el descuento automático por armar combos Dúo / Trío / Mega Pack.
 * - 2 servicios -> -8.00 Bs (Combo Dúo)
 * - 3 servicios -> -15.00 Bs (Combo Trío)
 * - 4+ servicios -> -25.00 Bs (Mega Pack)
 * Con tope de seguridad del 35% del subtotal para evitar totales negativos o gratuitos.
 */
function calculateCustomComboQuote(items = [], exchangeRate = 12.3, whatsappNumber = '59174652185') {
  const list = Array.isArray(items)
    ? items.filter((it) => it && Number(it.priceBs || it.price || 0) > 0)
    : [];
  const rate = Number(exchangeRate) > 0 ? Number(exchangeRate) : 12.3;
  const count = list.length;
  const subtotalBs = Number(
    list.reduce((sum, it) => sum + Number(it.priceBs ?? it.price ?? 0), 0).toFixed(2)
  );

  let tierKey = 'none';
  let tierLabel = 'Sin combo activo';
  let rawDiscountBs = 0;
  let nextTierHint = 'Elige 2 servicios y desbloquea -8,00 Bs de descuento automático.';

  if (count === 1) {
    nextTierHint = 'Agrega 1 servicio más para activar el Combo Dúo (-8,00 Bs).';
  } else if (count === 2) {
    tierKey = 'duo';
    tierLabel = 'Combo Dúo (-8 Bs)';
    rawDiscountBs = 8;
    nextTierHint = 'Agrega 1 servicio más para subir al Combo Trío (-15,00 Bs).';
  } else if (count === 3) {
    tierKey = 'trio';
    tierLabel = 'Combo Trío (-15 Bs)';
    rawDiscountBs = 15;
    nextTierHint = 'Agrega 1 más para activar el Mega Pack (-25,00 Bs).';
  } else if (count >= 4) {
    tierKey = 'mega';
    tierLabel = 'Mega Pack (-25 Bs)';
    rawDiscountBs = 25;
    nextTierHint = 'Descuento máximo de combo aplicado automáticamente.';
  }

  // Tope de seguridad: el descuento de combo nunca supera el 35% del subtotal
  const maxAllowedDiscount = Number((subtotalBs * 0.35).toFixed(2));
  const discountBs =
    subtotalBs > 1 ? Number(Math.min(rawDiscountBs, maxAllowedDiscount).toFixed(2)) : 0;
  const finalTotalBs =
    subtotalBs > 0 ? Number(Math.max(1, subtotalBs - discountBs).toFixed(2)) : 0;
  const finalTotalUsd = Number((finalTotalBs / rate).toFixed(2));

  const itemsSummary = list
    .map((it) => `${it.gameName || it.name} (${it.packageName || 'Plan'} - ${formatBsClean(it.priceBs ?? it.price)} Bs)`)
    .join(' + ');
  const waMsg =
    count > 0
      ? `Hola GAMERECHARGES, armé este ${tierKey !== 'none' ? tierLabel : 'pedido'}: ${itemsSummary}. Subtotal: ${formatBsClean(subtotalBs)} Bs${discountBs > 0 ? `, descuento combo: -${formatBsClean(discountBs)} Bs` : ''}, total final: ${formatBsClean(finalTotalBs)} Bs. ¿Me pasas el QR para pagar por favor?`
      : 'Hola GAMERECHARGES, quiero armar un combo de streaming y recargas.';

  const phone = normalizeBoliviaPhone(whatsappNumber, '59174652185');

  return {
    itemsCount: count,
    subtotalBs,
    discountBs,
    finalTotalBs,
    finalTotalUsd,
    tierKey,
    tierLabel,
    hasComboDiscount: discountBs > 0,
    nextTierHint,
    whatsappMessage: waMsg,
    whatsappUrl: `https://wa.me/${phone}?text=${encodeURIComponent(waMsg)}`,
  };
}

/**
 * Comercial #1: Prepara el catálogo liviano para el Armador de Combos en portada.
 */
function buildComboBuilderCatalog(products = [], exchangeRate = 12.3) {
  const rate = Number(exchangeRate) > 0 ? Number(exchangeRate) : 12.3;
  const preferredSlugs = [
    'netflix',
    'spotify',
    'youtube-premium',
    'disney-plus',
    'max',
    'prime-video',
    'crunchyroll',
    'capcut-pro-1-ano',
    'canva-pro-1-ano',
    'chatgpt-plus',
    'free-fire',
    'roblox',
  ];

  const validProducts = (Array.isArray(products) ? products : []).filter(
    (p) => p && Array.isArray(p.packages) && p.packages.some((pk) => Number(pk.priceBs || pk.price || 0) > 0)
  );

  const picked = [];
  const usedSlugs = new Set();

  for (const slug of preferredSlugs) {
    const match = validProducts.find((p) => String(p.slug || '').toLowerCase() === slug);
    if (match && !usedSlugs.has(match.slug)) {
      usedSlugs.add(match.slug);
      picked.push(match);
    }
  }

  for (const p of validProducts) {
    if (picked.length >= 12) break;
    if (!usedSlugs.has(p.slug) && (p.section === 'streaming' || p.section === 'software' || p.section === 'games')) {
      usedSlugs.add(p.slug);
      picked.push(p);
    }
  }

  return picked.slice(0, 12).map((p) => {
    const sortedPkgs = [...p.packages]
      .filter((pk) => Number(pk.priceBs || pk.price || 0) > 0)
      .sort((a, b) => Number(a.priceBs || a.price) - Number(b.priceBs || b.price));
    const bestPkg = sortedPkgs[0];
    const priceBs = Number(bestPkg.priceBs ?? bestPkg.price ?? 0);
    const stockNum = typeof p.stockCount === 'number' ? p.stockCount : null;
    const isOnDemand = p.inStock === false || stockNum === 0;

    return {
      gameSlug: p.slug,
      gameName: p.name,
      section: p.section || 'streaming',
      image: p.image || '',
      packageId: bestPkg.id,
      packageName: bestPkg.name,
      durationLabel: extractPlanDurationLabel(bestPkg.name),
      priceBs: Number(priceBs.toFixed(2)),
      priceUsd: Number((priceBs / rate).toFixed(2)),
      isOnDemand,
    };
  });
}

/**
 * Comercial #2: Comparador de Ahorro Mensual vs Anual / Largo Plazo + Costo por día en Bs.
 */
function buildMonthlyVsAnnualComparison(product = {}, exchangeRate = 12.3) {
  if (!product || !Array.isArray(product.packages) || product.packages.length === 0) {
    return null;
  }

  const rate = Number(exchangeRate) > 0 ? Number(exchangeRate) : 12.3;
  const pkgs = product.packages
    .map((pk) => {
      const name = String(pk.name || '');
      const lower = name.toLowerCase();
      const priceBs = Number(pk.effectivePriceBs ?? pk.priceBs ?? pk.price ?? 0);
      let days = 30;
      if (/\b2\s*a[ñn]os\b|24\s*meses/i.test(lower)) days = 730;
      else if (/\b1\s*a[ñn]o\b|\banual\b|12\s*meses|365/i.test(lower)) days = 365;
      else if (/\b6\s*meses\b|semestral|180/i.test(lower)) days = 180;
      else if (/\b3\s*meses\b|trimestral|90/i.test(lower)) days = 90;
      else if (/\b2\s*meses\b|60/i.test(lower)) days = 60;
      else if (/\b1\s*mes\b|mensual|30/i.test(lower)) days = 30;
      else if (/semanal|7\s*d/i.test(lower)) days = 7;
      else if (/permanente|vitalicia/i.test(lower)) days = 365;

      const isFullAccount = /completa|5\s*perfiles|4\s*perfiles|familiar/i.test(lower);
      return {
        id: pk.id,
        name,
        priceBs,
        days,
        isFullAccount,
        dailyCostBs: days > 0 ? Number((priceBs / days).toFixed(2)) : 0,
        monthlyEquivBs: days > 0 ? Number(((priceBs / days) * 30).toFixed(2)) : priceBs,
      };
    })
    .filter((p) => p.priceBs > 0);

  if (pkgs.length === 0) return null;

  const section = String(product.section || '').toLowerCase();
  if (section !== 'streaming' && section !== 'software') return null;

  // Buscar un plan corto (<= 90d) y uno largo (>= 180d) de modalidad similar, o comparar contra precio mensual referencial
  const shortPlan = pkgs
    .filter((p) => p.days <= 90 && !p.isFullAccount)
    .sort((a, b) => a.days - b.days || a.priceBs - b.priceBs)[0]
    || pkgs.slice().sort((a, b) => a.days - b.days || a.priceBs - b.priceBs)[0];

  const annualPlan = pkgs
    .filter((p) => p.days >= 300 && !p.isFullAccount)
    .sort((a, b) => a.priceBs - b.priceBs)[0]
    || pkgs.filter((p) => p.days >= 180).sort((a, b) => a.priceBs - b.priceBs)[0];

  if (!annualPlan) {
    // Si solo hay plan mensual/único, mostrar al menos el costo por día real
    const lead = shortPlan || pkgs[0];
    return {
      hasAnnualComparison: false,
      recommendedPackageId: lead.id,
      recommendedPackageName: lead.name,
      recommendedPriceBs: lead.priceBs,
      dailyCostBs: lead.dailyCostBs,
      monthlyEquivBs: lead.monthlyEquivBs,
      savingsBs: 0,
      savingsPct: 0,
      headline: `Te sale a ${formatBsClean(lead.dailyCostBs)} Bs por día`,
      subline: `Plan ${lead.name} a ${formatBsClean(lead.priceBs)} Bs ($${(lead.priceBs / rate).toFixed(2)} USD) sin comisiones.`,
    };
  }

  // Referencia de costo si se pagara renovando el plan corto durante el mismo periodo
  let baselineYearlyBs = 0;
  let baselineLabel = '';

  if (shortPlan && shortPlan.id !== annualPlan.id && shortPlan.days < annualPlan.days) {
    const multiplier = annualPlan.days / shortPlan.days;
    baselineYearlyBs = Number((shortPlan.priceBs * multiplier).toFixed(2));
    baselineLabel = `${shortPlan.name} (${formatBsClean(shortPlan.priceBs)} Bs c/${shortPlan.days}d)`;
  } else {
    // Si solo tiene planes anuales (ej. Netflix 144 Bs/año vs 15 Bs mensual habitual en Bolivia)
    const slugLower = String(product.slug || '').toLowerCase();
    const refMonthlyBs = slugLower.includes('netflix')
      ? 15
      : slugLower.includes('youtube')
      ? 20
      : slugLower.includes('spotify')
      ? 25
      : Number((annualPlan.monthlyEquivBs * 1.35).toFixed(2));
    baselineYearlyBs = Number((refMonthlyBs * 12).toFixed(2));
    baselineLabel = `Pagando mes a mes (~${formatBsClean(refMonthlyBs)} Bs/mes)`;
  }

  const savingsBs = Number(Math.max(0, baselineYearlyBs - annualPlan.priceBs).toFixed(2));
  const savingsPct =
    baselineYearlyBs > 0 ? Math.max(0, Math.round((savingsBs / baselineYearlyBs) * 100)) : 0;

  return {
    hasAnnualComparison: savingsBs > 0,
    recommendedPackageId: annualPlan.id,
    recommendedPackageName: annualPlan.name,
    recommendedPriceBs: annualPlan.priceBs,
    recommendedPriceUsd: Number((annualPlan.priceBs / rate).toFixed(2)),
    baselineYearlyBs,
    baselineLabel,
    savingsBs,
    savingsPct,
    dailyCostBs: annualPlan.dailyCostBs,
    monthlyEquivBs: annualPlan.monthlyEquivBs,
    headline:
      savingsBs > 0
        ? `Ahorras ${formatBsClean(savingsBs)} Bs eligiendo ${annualPlan.name}`
        : `${annualPlan.name} te sale a ${formatBsClean(annualPlan.dailyCostBs)} Bs por día`,
    subline:
      savingsBs > 0
        ? `Equivale a ${formatBsClean(annualPlan.monthlyEquivBs)} Bs al mes (${formatBsClean(annualPlan.dailyCostBs)} Bs/día) frente a ${formatBsClean(baselineYearlyBs)} Bs renovando por separado.`
        : `Equivale a ${formatBsClean(annualPlan.monthlyEquivBs)} Bs al mes sin tener que renovar cada 30 días.`,
  };
}

/**
 * Comercial #4: Sugiere productos complementarios en /carrito para completar Combo Dúo / Trío.
 */
function buildCartCrossSellSuggestions(products = [], cartSlugs = [], exchangeRate = 12.3, limit = 3) {
  const rate = Number(exchangeRate) > 0 ? Number(exchangeRate) : 12.3;
  const excluded = new Set((Array.isArray(cartSlugs) ? cartSlugs : []).map((s) => String(s || '').toLowerCase()));
  const priorityOrder = ['spotify', 'youtube-premium', 'netflix', 'disney-plus', 'capcut-pro-1-ano', 'canva-pro-1-ano', 'free-fire', 'roblox'];

  const candidates = (Array.isArray(products) ? products : [])
    .filter((p) => {
      if (!p || !p.slug || excluded.has(String(p.slug).toLowerCase())) return false;
      if (p.inStock === false || p.stockCount === 0) return false;
      return Array.isArray(p.packages) && p.packages.some((pk) => Number(pk.priceBs || pk.price || 0) > 0);
    })
    .sort((a, b) => {
      const idxA = priorityOrder.indexOf(String(a.slug).toLowerCase());
      const idxB = priorityOrder.indexOf(String(b.slug).toLowerCase());
      const scoreA = idxA === -1 ? 999 : idxA;
      const scoreB = idxB === -1 ? 999 : idxB;
      return scoreA - scoreB;
    });

  return candidates.slice(0, Math.max(1, limit)).map((p) => {
    const minPkg = [...p.packages]
      .filter((pk) => Number(pk.priceBs || pk.price || 0) > 0)
      .sort((a, b) => Number(a.priceBs || a.price) - Number(b.priceBs || b.price))[0];
    const priceBs = Number(minPkg.priceBs ?? minPkg.price ?? 0);
    return {
      gameSlug: p.slug,
      gameName: p.name,
      section: p.section || 'streaming',
      image: p.image || '',
      packageId: minPkg.id,
      packageName: minPkg.name,
      priceBs: Number(priceBs.toFixed(2)),
      priceUsd: Number((priceBs / rate).toFixed(2)),
    };
  });
}

/**
 * Comercial #5: Normaliza y valida una solicitud de Alerta de Stock / Precio por WhatsApp.
 */
function normalizeStockAlertEntry(payload = {}, nowDate = new Date()) {
  const whatsappRaw = String(payload.whatsapp || '').trim();
  const digits = whatsappRaw.replace(/\D/g, '');
  if (digits.length < 7) {
    return {
      ok: false,
      error: 'Ingresa un número de WhatsApp válido (mínimo 7 dígitos) para avisarte.',
    };
  }

  const productSlug = String(payload.productSlug || '').trim().toLowerCase().slice(0, 80);
  const productName = String(payload.productName || 'Producto').trim().slice(0, 100);
  const packageName = String(payload.packageName || 'Plan disponible').trim().slice(0, 120);
  const customerName = String(payload.customerName || 'Cliente').trim().slice(0, 60);
  const priceBs = Math.max(0, Number(payload.priceBs || 0));
  const alertType = payload.alertType === 'precio' ? 'precio' : 'stock';
  const normalizedPhone = normalizeBoliviaPhone(digits, '59174652185');

  return {
    ok: true,
    alert: {
      id: `sa_${nowDate.getTime()}_${Math.random().toString(36).slice(2, 6)}`,
      productSlug,
      productName,
      packageName,
      priceBs: Number(priceBs.toFixed(2)),
      customerName,
      whatsapp: normalizedPhone,
      alertType, // 'stock' | 'precio'
      status: 'pendiente', // 'pendiente' | 'avisado'
      createdAt: nowDate.toISOString(),
      notifiedAt: null,
    },
  };
}

/**
 * Admin, Bóveda & Control #1:
 * Swap de Bóveda en 1 Clic directamente desde un Ticket de Garantía (#tickets-garantia-admin).
 * - Marca la cuenta/perfil anterior como caída si coincide con el pedido/credencial
 * - Ocupa el nuevo perfil libre elegido de `streamingVault`
 * - Actualiza `order.deliveredCredentials` y guarda historial de garantía
 * - Resuelve el ticket de garantía y construye el mensaje + enlace de WhatsApp al cliente
 */
function executeTicketVaultSwap(
  streamingVault = [],
  orders = [],
  warrantyTickets = [],
  { ticketId = '', vaultSelection = '', adminNick = 'Jhoel', nowDate = new Date() } = {}
) {
  const cleanTicketId = String(ticketId || '').trim();
  const cleanSelection = String(vaultSelection || '').trim();
  if (!cleanTicketId || !cleanSelection || !cleanSelection.includes('::')) {
    return {
      ok: false,
      error: 'Selecciona una cuenta o perfil libre de la Bóveda para hacer el reemplazo en 1 clic.',
    };
  }

  const ticket = (warrantyTickets || []).find(
    (t) => t && (t.id === cleanTicketId || t.ticketCode === cleanTicketId)
  );
  if (!ticket) {
    return { ok: false, error: 'No se encontró el ticket de garantía seleccionado.' };
  }

  const [newVaultId, slotRaw] = cleanSelection.split('::');
  const newSlotNum = parseInt(slotRaw, 10) || 1;
  const targetAcc = (streamingVault || []).find((a) => a && a.id === newVaultId);
  if (!targetAcc || !Array.isArray(targetAcc.profiles)) {
    return { ok: false, error: 'La cuenta seleccionada en la Bóveda ya no existe.' };
  }

  const targetSlot = targetAcc.profiles.find(
    (p) => p && Number(p.slotNumber) === newSlotNum && p.status === 'libre'
  );
  if (!targetSlot) {
    return { ok: false, error: 'Ese perfil de la Bóveda ya está ocupado. Elige otro libre.' };
  }

  const nowIso = nowDate.toISOString();

  // 1. Marcar el slot antiguo como caída por garantía si se encuentra vinculado al mismo orderCode o email
  let markedOldAccountEmail = null;
  const oldCredsLower = String(ticket.deliveredCredentials || '').toLowerCase();
  for (const acc of streamingVault || []) {
    if (!acc || !Array.isArray(acc.profiles)) continue;
    const accEmailLower = String(acc.email || '').toLowerCase();
    for (const p of acc.profiles) {
      if (!p || p.status !== 'ocupado') continue;
      const matchesOrder =
        ticket.orderCode &&
        String(p.assignedOrderCode || '').toUpperCase() === String(ticket.orderCode).toUpperCase();
      const matchesCreds =
        accEmailLower &&
        oldCredsLower.includes(accEmailLower) &&
        (!ticket.userNick ||
          String(p.assignedUserNick || '').toLowerCase() === String(ticket.userNick).toLowerCase());
      if (matchesOrder || matchesCreds) {
        p.status = 'caida_garantia';
        p.warrantyReplacedAt = nowIso;
        markedOldAccountEmail = acc.email;
      }
    }
  }

  // 2. Ocupar el nuevo slot libre con los datos del cliente y pedido
  const isFullAccount =
    targetAcc.accountMode === 'cuenta_completa' ||
    targetSlot.isFullAccount ||
    targetSlot.profileName === 'Cuenta Completa';
  const hasPin = !isFullAccount && targetSlot.pin && targetSlot.pin !== 'Sin PIN';
  const platName = targetAcc.platform || targetAcc.serviceName || ticket.gameName || 'Streaming';
  const newProfileLabel = isFullAccount
    ? 'Cuenta Completa'
    : targetSlot.profileName || `Perfil ${targetSlot.slotNumber}`;

  targetSlot.status = 'ocupado';
  targetSlot.assignedOrderCode = ticket.orderCode || ticket.ticketCode;
  targetSlot.assignedUserNick = ticket.userNick || 'Cliente';
  targetSlot.assignedWhatsapp = ticket.whatsapp || null;
  targetSlot.assignedAt = nowIso;
  targetSlot.warrantySwapFrom = ticket.ticketCode || ticket.id;

  const formattedCredentials = isFullAccount
    ? `Correo: ${targetAcc.email} | Contraseña: ${targetAcc.password} | Modalidad: Cuenta Completa (${platName})`
    : `Correo: ${targetAcc.email} | Contraseña: ${targetAcc.password} | Perfil: ${newProfileLabel}${hasPin ? ` | PIN: ${targetSlot.pin}` : ''}`;

  // 3. Actualizar pedido original si existe en db.orders
  const linkedOrder = (orders || []).find(
    (o) =>
      o &&
      ((ticket.orderId && o.id === ticket.orderId) ||
        (ticket.orderCode && String(o.code).toUpperCase() === String(ticket.orderCode).toUpperCase()))
  );
  if (linkedOrder) {
    if (!Array.isArray(linkedOrder.warrantyReplacements)) linkedOrder.warrantyReplacements = [];
    linkedOrder.warrantyReplacements.unshift({
      at: nowIso,
      by: adminNick,
      ticketCode: ticket.ticketCode,
      previousCredentials: linkedOrder.deliveredCredentials || '',
      newCredentials: formattedCredentials,
      newVaultId: targetAcc.id,
      newSlotNumber: targetSlot.slotNumber,
    });
    linkedOrder.deliveredCredentials = formattedCredentials;
  }

  // 4. Construir mensaje listo para WhatsApp del cliente
  const waMsg = `Hola ${ticket.userNick || 'Cliente'}, ya resolvimos tu garantía (${ticket.ticketCode || ticket.orderCode}) de ${platName}. Aquí tienes tu reemplazo listo:\n${formattedCredentials}\nRecuerda no cambiar correo ni clave para mantener tu garantía activa.`;
  const clientPhone = normalizeBoliviaPhone(ticket.whatsapp, '59174652185');
  const whatsappDeliveryUrl = `https://wa.me/${clientPhone}?text=${encodeURIComponent(waMsg)}`;

  // 5. Resolver el ticket de garantía
  ticket.status = 'resuelto';
  ticket.handledBy = adminNick;
  ticket.resolvedAt = nowIso;
  ticket.updatedAt = nowIso;
  ticket.replacedVaultId = targetAcc.id;
  ticket.replacedSlotNumber = targetSlot.slotNumber;
  ticket.replacementCredentials = formattedCredentials;
  ticket.replacementWhatsappUrl = whatsappDeliveryUrl;
  ticket.adminResolutionNote = `Reemplazo desde Bóveda: ${targetAcc.email} (${newProfileLabel}${hasPin ? ` · PIN ${targetSlot.pin}` : ''})`;

  return {
    ok: true,
    ticketCode: ticket.ticketCode,
    orderCode: ticket.orderCode,
    clientName: ticket.userNick || 'Cliente',
    platform: platName,
    newEmail: targetAcc.email,
    newProfileLabel,
    markedOldAccountEmail,
    formattedCredentials,
    whatsappDeliveryMessage: waMsg,
    whatsappDeliveryUrl,
  };
}

/**
 * Admin, Bóveda & Control #2:
 * Radar de Salud de Bóveda, Stock Crítico y Lista de Espera ("A pedido").
 */
function buildVaultAndStockHealthRadar(db = {}, nowMs = Date.now()) {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const products = Array.isArray(db && db.products) ? db.products : [];
  const vault = Array.isArray(db && db.streamingVault) ? db.streamingVault : [];
  const rawAlerts = Array.isArray(db && db.stockAlerts) ? db.stockAlerts : [];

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
    if (slug.includes('capcut') && plat.includes('capcut')) return true;
    if (slug.includes('canva') && plat.includes('canva')) return true;
    if (slug.includes('chatgpt') && plat.includes('chatgpt')) return true;
    return false;
  };

  let vaultFreeSlots = 0;
  let vaultOccupiedSlots = 0;
  let vaultFallenSlots = 0;
  let vaultExpiringSoonCount = 0;

  for (const acc of vault) {
    if (!acc) continue;
    if (acc.expiresAt) {
      const daysLeft = Math.ceil((new Date(acc.expiresAt).getTime() - nowMs) / DAY_MS);
      if (Number.isFinite(daysLeft) && daysLeft <= 5) {
        vaultExpiringSoonCount += 1;
      }
    }
    for (const p of acc.profiles || acc.slots || []) {
      if (!p) continue;
      if (p.status === 'libre') vaultFreeSlots += 1;
      else if (p.status === 'ocupado') vaultOccupiedSlots += 1;
      else if (String(p.status || '').includes('caida') || String(p.status || '').includes('baneo')) {
        vaultFallenSlots += 1;
      }
    }
  }

  const pendingAlertsBySlug = new Map();
  const stockAlerts = rawAlerts.map((a) => {
    const slugKey = String((a && a.productSlug) || '').toLowerCase();
    if (a && a.status !== 'avisado') {
      pendingAlertsBySlug.set(slugKey, (pendingAlertsBySlug.get(slugKey) || 0) + 1);
    }
    const notifyMsg = `Hola ${a.customerName || 'Cliente'}, te avisamos de GAMERECHARGES que ya tenemos disponible ${a.productName || 'tu producto'}${a.packageName ? ` (${a.packageName})` : ''}${Number(a.priceBs || 0) > 0 ? ` a ${formatBsClean(a.priceBs)} Bs` : ''}. Si lo quieres hoy, respóndeme y te paso el QR.`;
    const phone = normalizeBoliviaPhone(a.whatsapp, '59174652185');
    return {
      ...a,
      notifyWhatsappMessage: notifyMsg,
      notifyWhatsappUrl: `https://wa.me/${phone}?text=${encodeURIComponent(notifyMsg)}`,
    };
  });

  const productHealthRows = products.map((prod) => {
    const linkedAccounts = vault.filter((acc) => matchPlatformToSlug(acc.platform || acc.serviceName, prod.slug));
    let linkedFree = 0;
    let linkedOccupied = 0;
    let earliestExpiryDays = null;

    for (const acc of linkedAccounts) {
      for (const p of acc.profiles || acc.slots || []) {
        if (!p) continue;
        if (p.status === 'libre') linkedFree += 1;
        else if (p.status === 'ocupado') linkedOccupied += 1;
      }
      if (acc.expiresAt) {
        const dLeft = Math.ceil((new Date(acc.expiresAt).getTime() - nowMs) / DAY_MS);
        if (Number.isFinite(dLeft) && (earliestExpiryDays === null || dLeft < earliestExpiryDays)) {
          earliestExpiryDays = dLeft;
        }
      }
    }

    const effectiveStock = prod.forceOnDemand === true
      ? 0
      : linkedAccounts.length > 0
      ? linkedFree
      : typeof prod.stockCount === 'number'
      ? prod.stockCount
      : null;

    const isOnDemand = prod.forceOnDemand === true || prod.inStock === false || effectiveStock === 0;
    const isLowStock = !isOnDemand && effectiveStock !== null && effectiveStock <= 2;
    const healthTier = isOnDemand ? 'a_pedido' : isLowStock ? 'critico' : 'saludable';

    const minPkg = Array.isArray(prod.packages) && prod.packages.length > 0
      ? prod.packages.reduce((m, pk) => (Number(pk.priceBs || 0) < Number(m.priceBs || 0) ? pk : m), prod.packages[0])
      : null;

    return {
      slug: prod.slug,
      name: prod.name,
      section: prod.section || 'games',
      effectiveStock,
      vaultLinked: linkedAccounts.length > 0,
      linkedFree,
      linkedOccupied,
      earliestExpiryDays,
      isOnDemand,
      isLowStock,
      healthTier,
      waitingAlertsCount: pendingAlertsBySlug.get(String(prod.slug || '').toLowerCase()) || 0,
      minPriceBs: minPkg ? Number(minPkg.priceBs || minPkg.price || 0) : 0,
    };
  });

  // Ordenar: primero A pedido (0), luego Stock crítico (1-2), luego con alertas esperando, luego saludables
  const tierRank = { a_pedido: 0, critico: 1, saludable: 2 };
  productHealthRows.sort((a, b) => {
    if (tierRank[a.healthTier] !== tierRank[b.healthTier]) {
      return tierRank[a.healthTier] - tierRank[b.healthTier];
    }
    if (b.waitingAlertsCount !== a.waitingAlertsCount) {
      return b.waitingAlertsCount - a.waitingAlertsCount;
    }
    return String(a.name).localeCompare(String(b.name));
  });

  const onDemandCount = productHealthRows.filter((r) => r.healthTier === 'a_pedido').length;
  const lowStockCount = productHealthRows.filter((r) => r.healthTier === 'critico').length;
  const healthyCount = productHealthRows.filter((r) => r.healthTier === 'saludable').length;
  const pendingStockAlertsCount = stockAlerts.filter((a) => a.status !== 'avisado').length;

  return {
    summary: {
      totalProducts: productHealthRows.length,
      onDemandCount,
      lowStockCount,
      healthyCount,
      vaultAccountsCount: vault.length,
      vaultFreeSlots,
      vaultOccupiedSlots,
      vaultFallenSlots,
      vaultExpiringSoonCount,
      pendingStockAlertsCount,
    },
    rows: productHealthRows,
    stockAlerts,
  };
}

module.exports = {
  formatBsClean,
  normalizeBoliviaPhone,
  extractPlanDurationLabel,
  buildOnDemandWhatsappOrder,
  calculateCustomComboQuote,
  buildComboBuilderCatalog,
  buildMonthlyVsAnnualComparison,
  buildCartCrossSellSuggestions,
  normalizeStockAlertEntry,
  executeTicketVaultSwap,
  buildVaultAndStockHealthRadar,
};
