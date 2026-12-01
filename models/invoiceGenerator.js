/**
 * Generador Oficial de Facturas / Tickets con IA (@google/genai)
 * y Analizador de Incidencias / Pérdidas de Bóveda
 * (/models/invoiceGenerator.js)
 */

const crypto = require('crypto');
const { GoogleGenAI, Type } = require('@google/genai');

function formatBoliviaDateTime(dateInput) {
  const d = dateInput ? new Date(dateInput) : new Date();
  const safeDate = Number.isNaN(d.getTime()) ? new Date() : d;
  try {
    const dateParts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/La_Paz',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(safeDate);
    const map = {};
    for (const p of dateParts) map[p.type] = p.value;

    const timeDisplay = new Intl.DateTimeFormat('es-BO', {
      timeZone: 'America/La_Paz',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(safeDate);

    const year = Number(map.year) || safeDate.getFullYear();
    const dateDisplay = `${map.day}/${map.month}/${map.year}`;
    return {
      isoDate: `${map.year}-${map.month}-${map.day}`,
      dateDisplay,
      timeDisplay: `${timeDisplay} BOT`,
      fullDisplay: `${dateDisplay} · ${timeDisplay} BOT`,
      year,
    };
  } catch {
    const year = safeDate.getFullYear();
    const m = String(safeDate.getMonth() + 1).padStart(2, '0');
    const day = String(safeDate.getDate()).padStart(2, '0');
    const hh = String(safeDate.getHours()).padStart(2, '0');
    const mm = String(safeDate.getMinutes()).padStart(2, '0');
    return {
      isoDate: `${year}-${m}-${day}`,
      dateDisplay: `${day}/${m}/${year}`,
      timeDisplay: `${hh}:${mm} BOT`,
      fullDisplay: `${day}/${m}/${year} · ${hh}:${mm} BOT`,
      year,
    };
  }
}

/**
 * Genera el siguiente número correlativo de factura oficial: FAC-YYYY-XXXXXX
 */
function generateInvoiceNumber(existingInvoices = [], yearOverride) {
  const dt = formatBoliviaDateTime(new Date());
  const year = Number(yearOverride) || dt.year;
  const prefix = `FAC-${year}-`;

  let maxSeq = 0;
  for (const inv of Array.isArray(existingInvoices) ? existingInvoices : []) {
    const num = String((inv && inv.invoiceNumber) || inv || '').trim().toUpperCase();
    if (num.startsWith(prefix)) {
      const seqStr = num.slice(prefix.length).replace(/\D/g, '');
      const parsed = Number(seqStr);
      if (Number.isFinite(parsed) && parsed > maxSeq) {
        maxSeq = parsed;
      }
    }
  }

  const nextSeq = String(maxSeq + 1).padStart(6, '0');
  return `${prefix}${nextSeq}`;
}

function resolvePaymentMethodLabel(rawMethod) {
  const m = String(rawMethod || '').toLowerCase();
  if (m.includes('binance') || m.includes('usdt')) return 'Binance Pay (USDT)';
  if (m.includes('credit') || m.includes('billetera') || m.includes('saldo')) return 'Créditos GAMERECHARGES (Bs)';
  if (m.includes('yape')) return 'Yape Bolivia / QR Simple';
  if (m.includes('efectivo')) return 'Efectivo / Caja Directa';
  return 'QR Simple Bolivia / Yape';
}

function buildVerificationCode(invoiceNumber, orderCode, amountBs) {
  const raw = `${invoiceNumber}|${orderCode}|${Number(amountBs || 0).toFixed(2)}|GAMERECHARGES-BO`;
  const digest = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 12).toUpperCase();
  return `VER-${digest.slice(0, 4)}-${digest.slice(4, 8)}-${digest.slice(8, 12)}`;
}

function buildDeterministicWarrantyClause(productName = '', category = '') {
  const combined = `${productName} ${category}`.toLowerCase();
  if (/netflix|spotify|youtube|disney|max|prime|crunchyroll|paramount|stream/i.test(combined)) {
    return 'Garantía activa durante el periodo contratado. Soporte y reposición prioritaria por WhatsApp oficial presentando tu número de factura o PIN de cliente. No modificar correo ni contraseña en perfiles compartidos.';
  }
  if (/capcut|canva|chatgpt|windows|office|autocad|revit|software|licencia/i.test(combined)) {
    return 'Licencia digital verificada con soporte de activación incluido. Reposición garantizada ante fallas de acceso atribuibles al proveedor durante la vigencia del plan.';
  }
  return 'Recarga digital procesada directamente al ID / destino indicado por el cliente. Entrega garantizada en máximo 48 horas o devolución del 100% del monto abonado en Bolivianos.';
}

/**
 * Construye la estructura determinista base de una factura/ticket completo
 */
function buildInvoiceBaseData({ order = null, manualInput = null, settings = {}, existingInvoices = [] }) {
  const rate = Number(settings.usdExchangeRate) > 0 ? Number(settings.usdExchangeRate) : 12.3;
  const whatsappOfficial = String(settings.whatsappNumber || '59174652185').replace(/\D/g, '') || '59174652185';
  const cashierDefault = String(settings.cashierName || 'Jhoel');

  if (order) {
    const dt = formatBoliviaDateTime(order.deliveredAt || order.createdAt || new Date());
    const invoiceNumber =
      (order.invoice && order.invoice.invoiceNumber) ||
      generateInvoiceNumber(existingInvoices, dt.year);

    const totalBs = Number(Math.max(0, Number(order.amountBs || 0)).toFixed(2));
    const originalBs = Number(Math.max(totalBs, Number(order.originalPriceBs || totalBs)).toFixed(2));
    const discountBs = Number(Math.max(0, originalBs - totalBs).toFixed(2));
    const totalUsd = Number((totalBs / rate).toFixed(2));
    const quantity = Math.max(1, Number(order.quantity || 1));
    const unitPriceBs = Number((originalBs / quantity).toFixed(2));
    const orderCode = String(order.code || '#GR-0000');

    const statusLabel =
      order.status === 'entregado'
        ? 'PAGADO Y ENTREGADO'
        : order.status === 'verificando'
        ? 'VERIFICANDO PAGO EN CAJA'
        : 'EN PROCESO DE VERIFICACIÓN';

    const productName = String(order.gameName || 'Producto Digital');
    const packageName = String(order.packageName || 'Plan Oficial');

    return {
      invoiceNumber,
      orderCode,
      source: 'order',
      issuedAt: new Date().toISOString(),
      issuedDateDisplay: dt.dateDisplay,
      issuedTimeDisplay: dt.timeDisplay,
      issuedFullDisplay: dt.fullDisplay,
      issuer: {
        brand: 'GAMERECHARGES BOLIVIA',
        legalHolder: 'Hector Zelada Vera',
        location: 'Bolivia · Tienda Digital Oficial',
        whatsapp: whatsappOfficial,
        binanceAlias: 'xzjhoel',
        binanceId: '1054706158',
      },
      customer: {
        name: String(order.userNick || order.recipientName || 'Cliente GAMERECHARGES'),
        email: String(order.userEmail || ''),
        whatsapp: String(order.whatsapp || ''),
        playerId: String(order.playerId || order.giftCodeGenerated || 'Cuenta Directa'),
      },
      items: [
        {
          productName,
          packageName,
          quantity,
          unitPriceBs,
          subtotalBs: originalBs,
          category: String(order.modality || 'digital'),
        },
      ],
      financials: {
        subtotalBs: originalBs,
        discountBs,
        gpUsed: Number(order.gpUsed || 0),
        totalBs,
        totalUsd,
        exchangeRate: rate,
        gpEarned: Number(order.gpEarnedTotal || 0),
      },
      payment: {
        methodLabel: resolvePaymentMethodLabel(order.paymentMethod),
        reference: String(order.receiptReference || order.giftCodeGenerated || orderCode),
        statusLabel,
        cashierName: String(order.approvedBy || order.dispatchedByCashier || cashierDefault),
      },
      verificationCode: buildVerificationCode(invoiceNumber, orderCode, totalBs),
      executiveSummary: `Compra oficial de ${productName} (${packageName}) registrada bajo el ticket ${orderCode}.`,
      warrantyClause: buildDeterministicWarrantyClause(productName, order.modality),
      thankYouNote: `¡Gracias por tu compra, ${String(order.userNick || 'Gamer')}! Conserva esta factura digital como respaldo oficial de garantía en GAMERECHARGES Bolivia.`,
      aiGenerated: false,
      aiModel: 'Motor Oficial GAMERECHARGES',
    };
  }

  // Modo factura manual (generada desde el Panel Admin para ventas de WhatsApp / Bóveda)
  const m = manualInput || {};
  const dt = formatBoliviaDateTime(m.issuedAt || new Date());
  const invoiceNumber = generateInvoiceNumber(existingInvoices, dt.year);
  const quantity = Math.max(1, Number(m.quantity || 1));
  const totalBs = Number(Math.max(0, Number(m.amountBs || 0)).toFixed(2));
  const discountBs = Number(Math.max(0, Number(m.discountBs || 0)).toFixed(2));
  const subtotalBs = Number((totalBs + discountBs).toFixed(2));
  const unitPriceBs = Number((subtotalBs / quantity).toFixed(2));
  const totalUsd = Number((totalBs / rate).toFixed(2));
  const orderCode = String(m.orderCode || `WA-${dt.isoDate.replace(/-/g, '').slice(-6)}`).trim();
  const productName = String(m.productName || 'Servicio Digital').trim();
  const packageName = String(m.packageName || 'Plan Oficial').trim();
  const customerName = String(m.customerName || 'Cliente WhatsApp').trim();

  return {
    invoiceNumber,
    orderCode,
    source: 'manual',
    issuedAt: new Date().toISOString(),
    issuedDateDisplay: dt.dateDisplay,
    issuedTimeDisplay: dt.timeDisplay,
    issuedFullDisplay: dt.fullDisplay,
    issuer: {
      brand: 'GAMERECHARGES BOLIVIA',
      legalHolder: 'Hector Zelada Vera',
      location: 'Bolivia · Tienda Digital Oficial',
      whatsapp: whatsappOfficial,
      binanceAlias: 'xzjhoel',
      binanceId: '1054706158',
    },
    customer: {
      name: customerName,
      email: String(m.customerEmail || '').trim(),
      whatsapp: String(m.customerWhatsapp || '').trim(),
      playerId: String(m.playerId || m.customerEmail || m.customerWhatsapp || 'Entrega Directa').trim(),
    },
    items: [
      {
        productName,
        packageName,
        quantity,
        unitPriceBs,
        subtotalBs,
        category: String(m.category || 'digital'),
      },
    ],
    financials: {
      subtotalBs,
      discountBs,
      gpUsed: 0,
      totalBs,
      totalUsd,
      exchangeRate: rate,
      gpEarned: Math.floor((totalBs / 4) * 10),
    },
    payment: {
      methodLabel: resolvePaymentMethodLabel(m.paymentMethod),
      reference: String(m.reference || orderCode).trim(),
      statusLabel: String(m.statusLabel || 'PAGADO Y ENTREGADO').trim(),
      cashierName: String(m.cashierName || cashierDefault).trim(),
    },
    verificationCode: buildVerificationCode(invoiceNumber, orderCode, totalBs),
    executiveSummary: `Factura oficial por ${productName} (${packageName}) emitida directamente por caja GAMERECHARGES Bolivia.`,
    warrantyClause: buildDeterministicWarrantyClause(productName, m.category),
    thankYouNote: `¡Gracias por preferir GAMERECHARGES Bolivia, ${customerName}! Tu factura ${invoiceNumber} respalda tu garantía y soporte prioritario.`,
    aiGenerated: false,
    aiModel: 'Motor Oficial GAMERECHARGES',
  };
}

/**
 * Enriquecimiento oficial con Gemini ('gemini-4-hydrogen') server-side
 */
async function generateOfficialInvoiceWithAI({ order = null, manualInput = null, settings = {}, existingInvoices = [] }) {
  const base = buildInvoiceBaseData({ order, manualInput, settings, existingInvoices });

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return base;
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const item = base.items[0] || {};
    const prompt = `
Eres el sistema oficial de facturación digital de GAMERECHARGES Bolivia (recargas gamer, streaming 4K y software original).
Redacta los textos formales en español para la siguiente factura/ticket de compra:
- Número de Factura: ${base.invoiceNumber}
- Código de Ticket: ${base.orderCode}
- Cliente: ${base.customer.name}
- Destino/ID: ${base.customer.playerId}
- Producto: ${item.productName}
- Plan/Paquete: ${item.packageName} (Cantidad: ${item.quantity})
- Monto Total: ${base.financials.totalBs.toFixed(2)} Bs ($${base.financials.totalUsd.toFixed(2)} USD)
- Método de Pago: ${base.payment.methodLabel}
- Estado: ${base.payment.statusLabel}

Devuelve un JSON exacto con:
1. "executiveSummary": Descripción formal y concisa del concepto facturado (máximo 160 caracteres).
2. "warrantyClause": Cláusula oficial de garantía y soporte adaptada exactamente al tipo de producto (máximo 220 caracteres, sin promesas falsas, mencionando soporte por WhatsApp oficial con el número de factura).
3. "thankYouNote": Nota cálida y profesional de agradecimiento al cliente por su compra en GAMERECHARGES Bolivia (máximo 160 caracteres).
`.trim();

    const response = await Promise.race([
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          temperature: 0.2,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              executiveSummary: { type: Type.STRING },
              warrantyClause: { type: Type.STRING },
              thankYouNote: { type: Type.STRING },
            },
            required: ['executiveSummary', 'warrantyClause', 'thankYouNote'],
          },
        },
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('AI invoice timeout')), 9000)),
    ]);

    const raw = response && response.text ? response.text.trim() : '';
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.executiveSummary) base.executiveSummary = String(parsed.executiveSummary).trim();
      if (parsed.warrantyClause) base.warrantyClause = String(parsed.warrantyClause).trim();
      if (parsed.thankYouNote) base.thankYouNote = String(parsed.thankYouNote).trim();
      base.aiGenerated = true;
      base.aiModel = 'Gemini IA (gemini-4-hydrogen)';
    }
  } catch (err) {
    console.warn('[INVOICE AI FALLBACK]:', err && err.message ? err.message : err);
  }

  return base;
}

/**
 * Calcula las pérdidas reales por incidencias / baneos de proveedores en Bóveda
 * y las descuenta de la ganancia neta.
 */
function calculateVaultIncidentsSummary(vaultIncidents = [], netProfitBs = 0, exchangeRate = 12.3) {
  const rate = Number(exchangeRate) > 0 ? Number(exchangeRate) : 12.3;
  const list = Array.isArray(vaultIncidents) ? vaultIncidents : [];

  let totalLossBs = 0;
  let totalAffectedCount = 0;
  const providerMap = {};

  for (const inc of list) {
    const costBs = Math.max(0, Number(inc.costBs || 0));
    const affected = Math.max(1, Number(inc.affectedCount || 1));
    const provider = String(inc.provider || 'Otro Proveedor').trim() || 'Otro Proveedor';

    totalLossBs += costBs;
    totalAffectedCount += affected;

    if (!providerMap[provider]) {
      providerMap[provider] = { provider, incidentsCount: 0, affectedCount: 0, lossBs: 0 };
    }
    providerMap[provider].incidentsCount += 1;
    providerMap[provider].affectedCount += affected;
    providerMap[provider].lossBs = Number((providerMap[provider].lossBs + costBs).toFixed(2));
  }

  totalLossBs = Number(totalLossBs.toFixed(2));
  const totalLossUsd = Number((totalLossBs / rate).toFixed(2));
  const netProfitAfterIncidentsBs = Number((Number(netProfitBs || 0) - totalLossBs).toFixed(2));

  return {
    incidentsCount: list.length,
    totalAffectedCount,
    totalLossBs,
    totalLossUsd,
    netProfitAfterIncidentsBs,
    byProvider: Object.values(providerMap).sort((a, b) => b.lossBs - a.lossBs),
  };
}

/**
 * Construye el escaparate de "Más Vendidos / Ofertas Relámpago" con productos reales
 * y colores monocromáticos acordes a su categoría.
 */
function buildFeaturedFlashOffers(products = [], exchangeRate = 12.3, limit = 6) {
  const rate = Number(exchangeRate) > 0 ? Number(exchangeRate) : 12.3;
  const list = Array.isArray(products) ? products : [];

  const sectionThemes = {
    games: {
      label: 'VIDEOJUEGOS',
      badge: 'bg-cyan-500/15 border-cyan-400/40 text-cyan-200',
      border: 'border-cyan-500/35 hover:border-cyan-400',
      priceColor: 'text-cyan-300',
      btnGrad: 'bg-gradient-to-r from-cyan-300 via-cyan-500 to-cyan-700 text-slate-950',
      topBar: 'from-cyan-200 via-cyan-500 to-cyan-800',
    },
    streaming: {
      label: 'STREAMING 4K',
      badge: 'bg-red-500/15 border-red-400/40 text-red-200',
      border: 'border-red-500/35 hover:border-red-400',
      priceColor: 'text-red-300',
      btnGrad: 'bg-gradient-to-r from-red-400 via-red-600 to-red-800 text-white',
      topBar: 'from-red-300 via-red-600 to-red-900',
    },
    software: {
      label: 'SOFTWARE PRO',
      badge: 'bg-blue-500/15 border-blue-400/40 text-blue-200',
      border: 'border-blue-500/35 hover:border-blue-400',
      priceColor: 'text-blue-300',
      btnGrad: 'bg-gradient-to-r from-blue-400 via-blue-600 to-blue-800 text-white',
      topBar: 'from-blue-300 via-blue-600 to-blue-900',
    },
    giftcards: {
      label: 'GIFT CARDS',
      badge: 'bg-purple-500/15 border-purple-400/40 text-purple-200',
      border: 'border-purple-500/35 hover:border-purple-400',
      priceColor: 'text-purple-300',
      btnGrad: 'bg-gradient-to-r from-purple-400 via-purple-600 to-purple-800 text-white',
      topBar: 'from-purple-300 via-purple-600 to-purple-900',
    },
    account_recharge: {
      label: 'RECARGA CUENTA',
      badge: 'bg-amber-500/15 border-amber-400/40 text-amber-200',
      border: 'border-amber-500/35 hover:border-amber-400',
      priceColor: 'text-amber-300',
      btnGrad: 'bg-gradient-to-r from-amber-200 via-amber-400 to-amber-700 text-slate-950',
      topBar: 'from-amber-200 via-amber-500 to-amber-800',
    },
    services: {
      label: 'PÁGINAS WEB',
      badge: 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200',
      border: 'border-emerald-500/35 hover:border-emerald-400',
      priceColor: 'text-emerald-300',
      btnGrad: 'bg-gradient-to-r from-emerald-300 via-emerald-500 to-emerald-700 text-slate-950',
      topBar: 'from-emerald-300 via-emerald-500 to-emerald-800',
    },
  };

  const preferredSlugs = [
    'netflix',
    'free-fire',
    'spotify',
    'capcut-pro',
    'youtube-premium',
    'mobile-legends',
    'roblox',
    'canva-pro',
    'disney-plus',
    'chatgpt-plus',
  ];

  const picked = [];
  const usedSlugs = new Set();

  const tryPickProduct = (prod) => {
    if (!prod || usedSlugs.has(prod.slug)) return;
    const pkgs = Array.isArray(prod.packages) ? prod.packages.filter((p) => Number(p.priceBs) > 0) : [];
    if (pkgs.length === 0) return;

    // Preferir paquete con oferta flash o paquete estrella (2do o 1ro)
    const flashPkg = pkgs.find((p) => Number(p.flashDiscountPct || 0) > 0);
    const chosen = flashPkg || pkgs[Math.min(1, pkgs.length - 1)] || pkgs[0];

    const basePrice = Number(chosen.priceBs);
    const flashPct = Number(chosen.flashDiscountPct || 0);
    const finalPriceBs =
      flashPct > 0
        ? Number(Math.max(1, basePrice * (1 - flashPct / 100)).toFixed(2))
        : basePrice;

    // Precio de referencia regular (si tiene descuento flash usa basePrice; si no, calcula precio referencial sin promo directa)
    const compareAtBs =
      flashPct > 0
        ? basePrice
        : Number((finalPriceBs * 1.15).toFixed(2));
    const savingsBs = Number(Math.max(0, compareAtBs - finalPriceBs).toFixed(2));
    const secKey = prod.section || 'games';
    const theme = sectionThemes[secKey] || sectionThemes.games;

    usedSlugs.add(prod.slug);
    picked.push({
      slug: prod.slug,
      name: prod.name,
      image: prod.image || '',
      section: secKey,
      packageName: chosen.name,
      priceBs: finalPriceBs,
      compareAtBs,
      savingsBs,
      priceUsd: Number((finalPriceBs / rate).toFixed(2)),
      flashDiscountPct: flashPct,
      stockCount: typeof prod.stockCount === 'number' ? prod.stockCount : null,
      theme,
    });
  };

  for (const slug of preferredSlugs) {
    if (picked.length >= limit) break;
    const found = list.find((p) => String(p.slug || '').toLowerCase().includes(slug));
    if (found) tryPickProduct(found);
  }

  for (const prod of list) {
    if (picked.length >= limit) break;
    tryPickProduct(prod);
  }

  return picked;
}

module.exports = {
  formatBoliviaDateTime,
  generateInvoiceNumber,
  resolvePaymentMethodLabel,
  buildVerificationCode,
  buildDeterministicWarrantyClause,
  buildInvoiceBaseData,
  generateOfficialInvoiceWithAI,
  calculateVaultIncidentsSummary,
  buildFeaturedFlashOffers,
};
