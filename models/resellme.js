/**
 * Integración con Proveedor #1 ResellMe (resellme.xyz)
 * (/models/resellme.js)
 *
 * Base URL: https://resellme.xyz/api/reseller/v1
 * Soporta consulta en tiempo real de saldo, catálogo con stock mayorista,
 * conversión de monedas (EUR -> USD -> Bs) y creación de pedidos.
 */

const https = require('https');

const DEFAULT_API_KEY =
  process.env.RESELLME_API_KEY ||
  'sk_live_73825687bc3e4e4e4701509dc5087f2716869b26641b8bf7';

const BASE_HOST = 'resellme.xyz';
const BASE_PATH = '/api/reseller/v1';

/**
 * Realiza una petición HTTPS a la API de ResellMe
 */
function requestResellMe(method, endpoint, body = null, customKey = null) {
  return new Promise((resolve, reject) => {
    const apiKey = customKey || DEFAULT_API_KEY;
    const postData = body ? JSON.stringify(body) : null;

    const headers = {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
      'User-Agent': 'Gamerecharges-Store/1.0',
    };

    if (postData) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(postData);
    }

    const req = https.request(
      {
        hostname: BASE_HOST,
        path: `${BASE_PATH}${endpoint}`,
        method,
        headers,
        timeout: 10000,
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => (raw += chunk));
        res.on('end', () => {
          try {
            const parsed = raw ? JSON.parse(raw) : {};
            if (res.statusCode >= 200 && res.statusCode < 300) {
              resolve({ ok: true, status: res.statusCode, data: parsed });
            } else {
              resolve({
                ok: false,
                status: res.statusCode,
                error: parsed.message || parsed.error || `HTTP ${res.statusCode}`,
                data: parsed,
              });
            }
          } catch (e) {
            resolve({
              ok: false,
              status: res.statusCode,
              error: 'Respuesta inválida del servidor ResellMe',
              raw,
            });
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, error: 'Tiempo de espera agotado con ResellMe (timeout 10s)' });
    });

    req.on('error', (err) => {
      resolve({ ok: false, error: err.message || 'Error de red con ResellMe' });
    });

    if (postData) {
      req.write(postData);
    }
    req.end();
  });
}

/**
 * Consulta el saldo actual y estado del tier en ResellMe
 */
async function getResellMeBalance(customKey = null) {
  const res = await requestResellMe('GET', '/balance', null, customKey);
  if (!res.ok) {
    return {
      connected: false,
      error: res.error,
      balanceEur: 0,
      email: null,
      tier: null,
    };
  }
  return {
    connected: true,
    email: res.data.email || 'zjosejhoel@gmail.com',
    balanceEur: Number(res.data.balance || 0),
    currency: res.data.currency || 'EUR',
    tier: res.data.tier || {},
    tiers: res.data.tiers || [],
  };
}

/**
 * Consulta el catálogo en vivo con precios y stock mayorista
 */
async function getResellMeProducts(customKey = null) {
  const res = await requestResellMe('GET', '/products', null, customKey);
  if (!res.ok) {
    return {
      ok: false,
      error: res.error,
      products: [],
    };
  }
  return {
    ok: true,
    currency: res.data.currency || 'EUR',
    count: res.data.count || (res.data.products ? res.data.products.length : 0),
    products: res.data.products || [],
  };
}

/**
 * Calcula el costo real de compra en Bs pagando con tarjeta en el proveedor:
 * (Precio Proveedor € + 0.99 € comisión por pago con tarjeta) * 13.6 Bs/€
 */
const DEFAULT_EURO_RATE_BS = 13.6;
const DEFAULT_CARD_FEE_EUR = 0.99;
const WATCHED_NETFLIX_URL = 'https://resellme.xyz/product/netflix?plan=pv_aeccff8225e0a3c4a113';
const WATCHED_NETFLIX_PLAN_ID = 'pv_aeccff8225e0a3c4a113';

function calculateProviderCardCostBs(
  priceEur,
  euroRateBs = DEFAULT_EURO_RATE_BS,
  cardFeeEur = DEFAULT_CARD_FEE_EUR
) {
  const baseEur = Math.max(0, Number(priceEur || 0));
  const feeEur = baseEur > 0 ? Math.max(0, Number(cardFeeEur ?? DEFAULT_CARD_FEE_EUR)) : 0;
  const rateBs = Number(euroRateBs) > 0 ? Number(euroRateBs) : DEFAULT_EURO_RATE_BS;
  const totalEur = Number((baseEur + feeEur).toFixed(2));
  const totalCostBs = Number((totalEur * rateBs).toFixed(2));
  return {
    baseEur: Number(baseEur.toFixed(2)),
    cardFeeEur: Number(feeEur.toFixed(2)),
    totalEur,
    totalEurWithCardFee: totalEur,
    euroRateBs: rateBs,
    totalCostBs,
  };
}

/**
 * Filtra y analiza el plan vigilado de Netflix (pv_aeccff8225e0a3c4a113 de 4€)
 * y los demás productos caros / Full Access / Private que Jhoel compra en ResellMe.
 */
function inspectResellMeExpensivePlans(products = [], options = {}) {
  const euroRateBs = Number(options.euroRateBs) > 0 ? Number(options.euroRateBs) : DEFAULT_EURO_RATE_BS;
  const cardFeeEur =
    options.cardFeeEur !== undefined && options.cardFeeEur !== null
      ? Number(options.cardFeeEur)
      : DEFAULT_CARD_FEE_EUR;
  const minExpensiveEur = Number(options.minExpensiveEur || 2.0);

  let watchedNetflixPlan = null;
  const expensivePlans = [];

  for (const prod of products || []) {
    if (!prod) continue;
    const variants =
      Array.isArray(prod.variants) && prod.variants.length > 0
        ? prod.variants
        : [
            {
              id: prod.id || '',
              name: 'Plan Principal',
              price: prod.price,
              stock: prod.stock,
              visibility: prod.visibility || 'public',
            },
          ];

    for (const v of variants) {
      if (!v) continue;
      const priceEur = Number(v.price ?? prod.price ?? 0);
      const stockCount =
        v.stock !== null && v.stock !== undefined
          ? Number(v.stock)
          : prod.stock !== null && prod.stock !== undefined
          ? Number(prod.stock)
          : 0;
      const costCalc = calculateProviderCardCostBs(priceEur, euroRateBs, cardFeeEur);
      const isWatchedNetflix =
        v.id === WATCHED_NETFLIX_PLAN_ID ||
        (String(prod.slug || '').toLowerCase() === 'netflix' &&
          String(v.name || '').toLowerCase().includes('4k private slot'));

      const slugLower = String(prod.slug || '').toLowerCase();
      const varLower = String(v.name || '').toLowerCase();

      // Precio de venta de Jhoel en Bolivia según sus tarifas reales
      let jhoelSalePriceBs = Number((costCalc.totalCostBs * 1.35).toFixed(0));
      let jhoelPlanLabel = 'Precio sugerido en tienda';
      if (slugLower.includes('netflix')) {
        if (varLower.includes('account') || priceEur >= 7) {
          jhoelSalePriceBs = 600;
          jhoelPlanLabel = 'Netflix Cuenta Completa Anual (600 Bs)';
        } else {
          jhoelSalePriceBs = 144;
          jhoelPlanLabel = 'Netflix 1 Perfil Anual (144 Bs)';
        }
      } else if (slugLower.includes('spotify')) {
        jhoelSalePriceBs = 50;
        jhoelPlanLabel = 'Spotify Premium Mensual (50 Bs)';
      } else if (slugLower.includes('youtube')) {
        jhoelSalePriceBs = 140;
        jhoelPlanLabel = 'YouTube Premium Anual (140 Bs)';
      } else if (slugLower.includes('disney')) {
        jhoelSalePriceBs = 45;
        jhoelPlanLabel = 'Disney+ Premium (45 Bs)';
      } else if (slugLower.includes('canva')) {
        jhoelSalePriceBs = 72.66;
        jhoelPlanLabel = 'Canva Pro 1 Año (72.66 Bs)';
      } else if (slugLower.includes('capcut')) {
        jhoelSalePriceBs = 84.77;
        jhoelPlanLabel = 'CapCut Pro 1 Año (84.77 Bs)';
      } else if (slugLower.includes('crunchyroll')) {
        jhoelSalePriceBs = 65;
        jhoelPlanLabel = 'Crunchyroll Full Access';
      }

      const estimatedProfitBs = Number((jhoelSalePriceBs - costCalc.totalCostBs).toFixed(2));
      const directUrl = v.id
        ? `https://resellme.xyz/product/${prod.slug}?plan=${v.id}`
        : `https://resellme.xyz/product/${prod.slug}`;

      const planEntry = {
        productId: prod.id,
        productName: prod.name,
        slug: prod.slug,
        variantId: v.id || '',
        variantName: v.name || 'Estándar',
        directUrl,
        stock: stockCount,
        inStock: stockCount > 0,
        baseEur: costCalc.baseEur,
        cardFeeEur: costCalc.cardFeeEur,
        totalEur: costCalc.totalEur,
        totalEurWithCardFee: costCalc.totalEur,
        euroRateBs: costCalc.euroRateBs,
        totalCostBs: costCalc.totalCostBs,
        jhoelSalePriceBs,
        suggestedSaleBs: jhoelSalePriceBs,
        jhoelPlanLabel,
        estimatedProfitBs,
        isWatchedNetflix,
        isWatchedTarget: isWatchedNetflix,
      };

      if (isWatchedNetflix) {
        watchedNetflixPlan = planEntry;
      }

      const isExpensiveOrFullAccess =
        isWatchedNetflix ||
        priceEur >= minExpensiveEur ||
        varLower.includes('full access') ||
        varLower.includes('private') ||
        varLower.includes('real account');

      if (isExpensiveOrFullAccess) {
        expensivePlans.push(planEntry);
      }
    }
  }

  // Ordenar: primero el Netflix vigilado de 4€, luego los que tienen stock y mayor relevancia
  expensivePlans.sort((a, b) => {
    if (a.isWatchedNetflix !== b.isWatchedNetflix) return a.isWatchedNetflix ? -1 : 1;
    if (a.inStock !== b.inStock) return a.inStock ? -1 : 1;
    return b.baseEur - a.baseEur;
  });

  return {
    euroRateBs,
    cardFeeEur,
    watchedUrl: WATCHED_NETFLIX_URL,
    watchedNetflixPlan,
    expensivePlans,
  };
}

/**
 * Ejecuta el monitor automático con IA (@google/genai gemini-3.8-flash en servidor)
 * para verificar stock en https://resellme.xyz/product/netflix?plan=pv_aeccff8225e0a3c4a113
 * y demás productos caros que compra Jhoel.
 */
async function runAiResellMeStockMonitor(customKey = null, settings = {}) {
  const euroRateBs = Number(settings.euroExchangeRateBs) > 0 ? Number(settings.euroExchangeRateBs) : DEFAULT_EURO_RATE_BS;
  const cardFeeEur =
    settings.providerCardFeeEur !== undefined && settings.providerCardFeeEur !== null
      ? Number(settings.providerCardFeeEur)
      : DEFAULT_CARD_FEE_EUR;

  const prodRes = await getResellMeProducts(customKey);
  const inspected = inspectResellMeExpensivePlans(prodRes.products || [], {
    euroRateBs,
    cardFeeEur,
  });

  const nf = inspected.watchedNetflixPlan;
  const spotifyPlan = inspected.expensivePlans.find((p) => String(p.slug || '').includes('spotify'));
  const inStockExpensive = inspected.expensivePlans.filter((p) => p.inStock);

  // Resumen directo y natural por defecto (por si no hay API key o como base inmediata)
  let summaryText = nf
    ? nf.inStock
      ? `✅ Hay stock ahora mismo en tu link de Netflix 4K Private Slot (${nf.stock} unidades disponibles a ${nf.baseEur.toFixed(2)} €). Sumando los ${nf.cardFeeEur.toFixed(2)} € de comisión de tarjeta (${nf.totalEur.toFixed(2)} € × ${euroRateBs} Bs), cada perfil te cuesta ${nf.totalCostBs.toFixed(2)} Bs y vendiéndolo a 144 Bs anual te deja +${nf.estimatedProfitBs.toFixed(2)} Bs de ganancia.`
      : `⚠️ Ahorita el Netflix 4K Private Slot (${nf.baseEur.toFixed(2)} €) figura con 0 stock en el proveedor. Su costo con tarjeta es ${nf.totalCostBs.toFixed(2)} Bs (${nf.totalEur.toFixed(2)} € × ${euroRateBs} Bs).`
    : 'No se pudo leer el plan pv_aeccff8225e0a3c4a113 en este momento.';

  if (spotifyPlan) {
    summaryText += ` En Spotify Full Access (${spotifyPlan.baseEur.toFixed(2)} € + ${spotifyPlan.cardFeeEur.toFixed(2)} € tarjeta = ${spotifyPlan.totalCostBs.toFixed(2)} Bs) hay ${spotifyPlan.stock} cuentas en stock para vender a 50 Bs mensual.`;
  }

  // Si GEMINI_API_KEY está disponible en el servidor, enriquecer el reporte con gemini-3.8-flash
  if (process.env.GEMINI_API_KEY) {
    try {
      const { GoogleGenAI } = require('@google/genai');
      const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const topListText = inspected.expensivePlans
        .slice(0, 8)
        .map(
          (p) =>
            `- ${p.productName} (${p.variantName}): Stock=${p.stock} | Base=${p.baseEur}€ + ${p.cardFeeEur}€ tarjeta = ${p.totalEur}€ (${p.totalCostBs} Bs a tasa ${euroRateBs} Bs/€) | Venta en Bolivia=${p.jhoelSalePriceBs} Bs | Ganancia=${p.estimatedProfitBs} Bs`
        )
        .join('\n');

      const prompt = `Eres el asistente interno de caja de Jhoel en su tienda de recargas y streaming en Bolivia.
Habla de forma natural, corta y directa (como un compañero de trabajo en Bolivia, sin frases robóticas ni palabras raras).
Acabas de revisar automáticamente el enlace https://resellme.xyz/product/netflix?plan=pv_aeccff8225e0a3c4a113 y los productos caros del proveedor ResellMe:
${topListText}

Escribe un reporte breve (máximo 3 líneas) diciéndole a Jhoel:
1) Si hay stock ahora mismo del Netflix 4K Private Slot de 4€ (pv_aeccff8225e0a3c4a113), cuántas unidades hay, cuánto le sale en Bs sumando los 0.99€ de comisión de tarjeta al cambio de ${euroRateBs} Bs/€, y cuánto gana vendiendo el perfil anual a 144 Bs.
2) Cómo está el stock de Spotify Full Access (venta 50 Bs mensual) y cuáles otros planes caros tienen buen stock hoy.`;

      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: prompt,
      });

      if (response && response.text && String(response.text).trim()) {
        summaryText = String(response.text).trim();
      }
    } catch (err) {
      // Fallback silencioso al resumen determinista si la API falla
    }
  }

  return {
    ok: prodRes.ok,
    checkedAt: new Date().toISOString(),
    watchedUrl: WATCHED_NETFLIX_URL,
    watchedPlanId: WATCHED_NETFLIX_PLAN_ID,
    euroRateBs,
    cardFeeEur,
    watchedNetflixPlan: nf,
    expensivePlans: inspected.expensivePlans,
    inStockCount: inStockExpensive.length,
    aiSummary: summaryText,
  };
}

/**
 * Crea una orden mayorista en ResellMe y entrega las llaves/credenciales
 */
async function createResellMeOrder(items, customKey = null) {
  const res = await requestResellMe('POST', '/orders', { items }, customKey);
  return res;
}

/**
 * Lista el historial de órdenes en ResellMe
 */
async function getResellMeOrders(page = 1, customKey = null) {
  const res = await requestResellMe('GET', `/orders?page=${page}`, null, customKey);
  return res;
}

module.exports = {
  DEFAULT_API_KEY,
  DEFAULT_EURO_RATE_BS,
  DEFAULT_CARD_FEE_EUR,
  WATCHED_NETFLIX_URL,
  WATCHED_NETFLIX_PLAN_ID,
  getResellMeBalance,
  getResellMeProducts,
  createResellMeOrder,
  getResellMeOrders,
  calculateProviderCardCostBs,
  inspectResellMeExpensivePlans,
  runAiResellMeStockMonitor,
};

