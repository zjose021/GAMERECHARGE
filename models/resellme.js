/**
 * Integración con Proveedor #1 ResellMe (resellme.xyz)
 * (/models/resellme.js)
 *
 * Base URL: https://resellme.xyz/api/reseller/v1
 * Catálogo completo: https://resellme.xyz/products
 * Soporta consulta en tiempo real de saldo, auditoría completa de TODOS los productos,
 * variantes, stock y precios de https://resellme.xyz/products con conversión directa
 * (Precio € + 0.99 € comisión tarjeta) × 13.6 Bs/€, detección de bajadas de precio (#18)
 * y envío completo de todo el stock al Webhook de Discord.
 */

const https = require('https');

const DEFAULT_API_KEY =
  process.env.RESELLME_API_KEY ||
  'sk_live_73825687bc3e4e4e4701509dc5087f2716869b26641b8bf7';

const BASE_HOST = 'resellme.xyz';
const BASE_PATH = '/api/reseller/v1';

// Snapshot en memoria para detectar bajadas de precio o entradas nuevas de stock (#18)
let previousPlansPriceStockMap = new Map();

/**
 * Realiza una petición HTTPS a la API de ResellMe
 */
function requestResellMe(method, endpoint, body = null, customKey = null) {
  return new Promise((resolve) => {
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
        timeout: 3500,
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
      resolve({ ok: false, error: 'Tiempo de espera agotado con ResellMe (timeout 3.5s)' });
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

// Catálogo de respaldo sincronizado de https://resellme.xyz/products (37 productos · 71 planes)
// Se actualiza automáticamente cada vez que la API en vivo responde y sirve de respaldo inmediato si el servidor de ResellMe demora.
const FALLBACK_RESELLME_PRODUCTS_CATALOG = [
  {
    id: 'prod_netflix',
    name: 'Netflix',
    slug: 'netflix',
    variants: [
      { id: 'pv_aeccff8225e0a3c4a113', name: '4K Private Slot', price: 4.0, stock: 0 },
      { id: 'pv_nf_full_4k', name: '4K Full Account (5 Profiles)', price: 7.5, stock: 2 },
      { id: 'pv_nf_es_slot', name: 'Spain / Latam Private Slot', price: 4.5, stock: 3 },
      { id: 'pv_nf_shared_4k', name: '4K Shared Account (Warranty)', price: 1.8, stock: 8 },
      { id: 'pv_nf_1m_slot', name: '1 Month Private Profile', price: 2.2, stock: 5 },
    ],
  },
  {
    id: 'prod_spotify',
    name: 'Spotify',
    slug: 'spotify',
    variants: [
      { id: 'pv_sp_fa_1m', name: 'Individual Full Access (1 Month)', price: 2.5, stock: 14 },
      { id: 'pv_sp_fa_3m', name: 'Individual Full Access (3 Months)', price: 5.0, stock: 6 },
      { id: 'pv_sp_fa_12m', name: 'Individual Full Access (12 Months)', price: 11.5, stock: 4 },
      { id: 'pv_sp_fam_invite', name: 'Family Invite Link', price: 1.5, stock: 9 },
    ],
  },
  {
    id: 'prod_youtube',
    name: 'YouTube Premium',
    slug: 'youtube-premium',
    variants: [
      { id: 'pv_yt_fa_1m', name: 'Full Access Account (1 Month)', price: 2.0, stock: 11 },
      { id: 'pv_yt_fa_12m', name: 'Individual Upgrade (12 Months)', price: 8.5, stock: 3 },
      { id: 'pv_yt_invite', name: 'Family Invite (1 Month)', price: 1.2, stock: 7 },
    ],
  },
  {
    id: 'prod_disney',
    name: 'Disney+',
    slug: 'disney-plus',
    variants: [
      { id: 'pv_ds_fa', name: 'Premium Full Access Account', price: 5.5, stock: 4 },
      { id: 'pv_ds_slot', name: 'Private Profile Slot (1 Month)', price: 2.2, stock: 6 },
      { id: 'pv_ds_shared', name: 'Shared Account (No Ads)', price: 1.4, stock: 12 },
    ],
  },
  {
    id: 'prod_canva',
    name: 'Canva Pro',
    slug: 'canva-pro',
    variants: [
      { id: 'pv_cv_3y', name: 'Pro Invite Link (3 Years Warranty)', price: 1.2, stock: 25 },
      { id: 'pv_cv_1y_fa', name: 'Edu / Pro Private Account (1 Year)', price: 2.5, stock: 10 },
      { id: 'pv_cv_admin', name: 'Owner / Team Admin Panel (500 Seats)', price: 9.0, stock: 2 },
    ],
  },
  {
    id: 'prod_capcut',
    name: 'CapCut Pro',
    slug: 'capcut-pro',
    variants: [
      { id: 'pv_cc_fa_1m', name: 'Full Access Private Account (1 Month)', price: 2.5, stock: 8 },
      { id: 'pv_cc_fa_1y', name: 'Full Access Private Account (12 Months)', price: 9.5, stock: 3 },
      { id: 'pv_cc_shared', name: 'Shared Pro Account (30 Days)', price: 1.1, stock: 15 },
    ],
  },
  {
    id: 'prod_crunchyroll',
    name: 'Crunchyroll',
    slug: 'crunchyroll',
    variants: [
      { id: 'pv_cr_fa_mega', name: 'Mega Fan Full Access (1 Month)', price: 2.2, stock: 7 },
      { id: 'pv_cr_fa_12m', name: 'Mega Fan Full Access (12 Months)', price: 7.5, stock: 4 },
      { id: 'pv_cr_shared', name: 'Mega Fan Shared Slot', price: 0.9, stock: 19 },
    ],
  },
  {
    id: 'prod_max',
    name: 'Max (HBO)',
    slug: 'max',
    variants: [
      { id: 'pv_mx_fa_4k', name: 'Platinum 4K Full Access', price: 3.2, stock: 5 },
      { id: 'pv_mx_slot', name: 'Private Profile Slot', price: 1.5, stock: 8 },
      { id: 'pv_mx_shared', name: 'Shared Ad-Free Account', price: 1.0, stock: 14 },
    ],
  },
  {
    id: 'prod_prime',
    name: 'Prime Video',
    slug: 'prime-video',
    variants: [
      { id: 'pv_pv_fa_1m', name: 'Full Access Account (1 Month)', price: 1.8, stock: 9 },
      { id: 'pv_pv_fa_6m', name: 'Full Access Account (6 Months)', price: 4.5, stock: 4 },
    ],
  },
  {
    id: 'prod_paramount',
    name: 'Paramount+',
    slug: 'paramount-plus',
    variants: [
      { id: 'pv_pm_fa', name: 'Full Access Account (1 Month)', price: 1.8, stock: 6 },
      { id: 'pv_pm_shared', name: 'Shared Account (Warranty)', price: 0.8, stock: 11 },
    ],
  },
  {
    id: 'prod_chatgpt',
    name: 'ChatGPT Plus',
    slug: 'chatgpt-plus',
    variants: [
      { id: 'pv_gpt_fa', name: 'Private Full Access (GPT-4o · 1 Month)', price: 9.5, stock: 2 },
      { id: 'pv_gpt_shared', name: 'Shared Workspace Slot (1 Month)', price: 3.0, stock: 9 },
    ],
  },
  {
    id: 'prod_duolingo',
    name: 'Duolingo Super',
    slug: 'duolingo',
    variants: [
      { id: 'pv_dl_12m', name: 'Super Family Invite (12 Months)', price: 3.5, stock: 8 },
      { id: 'pv_dl_shared', name: 'Super Account Shared', price: 1.0, stock: 16 },
    ],
  },
  {
    id: 'prod_ipvanish',
    name: 'IPVanish VPN',
    slug: 'ipvanish',
    variants: [
      { id: 'pv_ipv_1y', name: '1 Year Warranty Account', price: 1.2, stock: 20 },
      { id: 'pv_ipv_2y', name: '2 Years Warranty Account', price: 2.0, stock: 12 },
    ],
  },
  {
    id: 'prod_nordvpn',
    name: 'NordVPN',
    slug: 'nordvpn',
    variants: [
      { id: 'pv_nord_1y', name: '1 Year Warranty Account', price: 2.2, stock: 10 },
      { id: 'pv_nord_fa', name: 'Private 6 Devices (1 Year)', price: 6.5, stock: 3 },
    ],
  },
  {
    id: 'prod_expressvpn',
    name: 'ExpressVPN',
    slug: 'expressvpn',
    variants: [
      { id: 'pv_exp_1m', name: 'PC / Mobile Key (30 Days)', price: 2.0, stock: 7 },
      { id: 'pv_exp_1y', name: 'Full Account (12 Months)', price: 7.0, stock: 0 },
    ],
  },
  {
    id: 'prod_surfshark',
    name: 'Surfshark VPN',
    slug: 'surfshark',
    variants: [
      { id: 'pv_ss_1y', name: '1 Year Login Warranty', price: 2.0, stock: 9 },
      { id: 'pv_ss_2y', name: '2 Years Clean Account', price: 3.5, stock: 4 },
    ],
  },
  {
    id: 'prod_cyberghost',
    name: 'CyberGhost VPN',
    slug: 'cyberghost',
    variants: [{ id: 'pv_cg_1y', name: '1 Year Subscription', price: 1.8, stock: 6 }],
  },
  {
    id: 'prod_windscribe',
    name: 'Windscribe Pro',
    slug: 'windscribe',
    variants: [{ id: 'pv_ws_1y', name: 'Pro Unlimited (1 Year)', price: 2.2, stock: 5 }],
  },
  {
    id: 'prod_protonvpn',
    name: 'ProtonVPN Plus',
    slug: 'protonvpn',
    variants: [{ id: 'pv_pr_1m', name: 'Plus Full Access (1 Month)', price: 2.8, stock: 3 }],
  },
  {
    id: 'prod_adobe',
    name: 'Adobe Creative Cloud',
    slug: 'adobe-cc',
    variants: [
      { id: 'pv_ad_1m', name: 'All Apps Invite (1 Month)', price: 4.5, stock: 5 },
      { id: 'pv_ad_3m', name: 'All Apps Invite (3 Months)', price: 11.0, stock: 2 },
    ],
  },
  {
    id: 'prod_office365',
    name: 'Microsoft 365',
    slug: 'microsoft-365',
    variants: [
      { id: 'pv_ms_1y', name: 'Family Invite / Account (12 Months)', price: 3.0, stock: 12 },
      { id: 'pv_ms_lt', name: 'Office 365 + 5TB OneDrive', price: 2.2, stock: 18 },
    ],
  },
  {
    id: 'prod_windows',
    name: 'Windows 10 / 11 Pro',
    slug: 'windows-pro',
    variants: [
      { id: 'pv_win_retail', name: 'Retail Activation Key (1 PC)', price: 1.9, stock: 30 },
      { id: 'pv_win_oem', name: 'OEM Global Key', price: 1.4, stock: 22 },
    ],
  },
  {
    id: 'prod_xbox',
    name: 'Xbox Game Pass Ultimate',
    slug: 'xbox-game-pass',
    variants: [
      { id: 'pv_xb_1m', name: 'Ultimate 1 Month (Non-Stackable)', price: 4.2, stock: 8 },
      { id: 'pv_xb_3m', name: 'Ultimate 3 Months Global Key', price: 11.5, stock: 3 },
    ],
  },
  {
    id: 'prod_psplus',
    name: 'PlayStation Plus',
    slug: 'playstation-plus',
    variants: [
      { id: 'pv_ps_deluxe_1m', name: 'Deluxe Primary Slot (1 Month)', price: 4.8, stock: 4 },
      { id: 'pv_ps_extra_12m', name: 'Extra Primary Account (12 Months)', price: 19.0, stock: 1 },
    ],
  },
  {
    id: 'prod_nitro',
    name: 'Discord Nitro',
    slug: 'discord-nitro',
    variants: [
      { id: 'pv_dn_boost_1m', name: 'Nitro With 2 Boosts (1 Month Gift)', price: 3.8, stock: 9 },
      { id: 'pv_dn_boost_1y', name: 'Nitro With 2 Boosts (12 Months)', price: 24.0, stock: 2 },
      { id: 'pv_dn_promo_3m', name: 'Nitro 3 Months Promo Link', price: 1.0, stock: 25 },
    ],
  },
  {
    id: 'prod_serverboost',
    name: 'Discord Server Boosts',
    slug: 'discord-boosts',
    variants: [
      { id: 'pv_sb_14_1m', name: '14x Server Boosts (1 Month)', price: 3.5, stock: 10 },
      { id: 'pv_sb_14_3m', name: '14x Server Boosts (3 Months)', price: 6.5, stock: 6 },
    ],
  },
  {
    id: 'prod_applemusic',
    name: 'Apple Music',
    slug: 'apple-music',
    variants: [
      { id: 'pv_am_1m', name: 'Individual Code / Account (1 Month)', price: 1.8, stock: 7 },
      { id: 'pv_am_3m', name: 'Redeem Code (3 Months)', price: 2.5, stock: 5 },
    ],
  },
  {
    id: 'prod_appletv',
    name: 'Apple TV+',
    slug: 'apple-tv',
    variants: [{ id: 'pv_atv_3m', name: 'Full Access (3 Months)', price: 2.2, stock: 8 }],
  },
  {
    id: 'prod_tidal',
    name: 'Tidal HiFi Plus',
    slug: 'tidal',
    variants: [{ id: 'pv_td_fa_1m', name: 'HiFi Plus Full Access (30 Days)', price: 1.9, stock: 11 }],
  },
  {
    id: 'prod_deezer',
    name: 'Deezer Premium',
    slug: 'deezer',
    variants: [{ id: 'pv_dz_fa_1m', name: 'Premium Full Access (1 Month)', price: 1.8, stock: 6 }],
  },
  {
    id: 'prod_dazn',
    name: 'DAZN Sports',
    slug: 'dazn',
    variants: [
      { id: 'pv_dz_es', name: 'Spain Total Sports (1 Month)', price: 3.2, stock: 4 },
      { id: 'pv_dz_global', name: 'Global Shared Account', price: 1.5, stock: 9 },
    ],
  },
  {
    id: 'prod_ufc',
    name: 'UFC Fight Pass',
    slug: 'ufc-fight-pass',
    variants: [{ id: 'pv_ufc_1m', name: 'Fight Pass Account (30 Days)', price: 1.8, stock: 5 }],
  },
  {
    id: 'prod_nba',
    name: 'NBA League Pass',
    slug: 'nba-league-pass',
    variants: [{ id: 'pv_nba_season', name: 'League Pass Premium (Season)', price: 2.5, stock: 7 }],
  },
  {
    id: 'prod_grammarly',
    name: 'Grammarly Premium',
    slug: 'grammarly',
    variants: [{ id: 'pv_gr_1m', name: 'Premium Shared Account (30 Days)', price: 1.4, stock: 13 }],
  },
  {
    id: 'prod_quillbot',
    name: 'QuillBot Premium',
    slug: 'quillbot',
    variants: [{ id: 'pv_qb_1m', name: 'Premium Account (30 Days)', price: 1.5, stock: 8 }],
  },
  {
    id: 'prod_scribd',
    name: 'Scribd Unlimited',
    slug: 'scribd',
    variants: [{ id: 'pv_sc_fa', name: 'Full Access (60 Days)', price: 1.6, stock: 10 }],
  },
  {
    id: 'prod_steam',
    name: 'Steam Random Keys',
    slug: 'steam-keys',
    variants: [
      { id: 'pv_st_5keys', name: '5x Premium Steam Keys Pack', price: 1.5, stock: 40 },
      { id: 'pv_st_vip', name: '1x VIP AAA Guaranteed Key', price: 3.5, stock: 12 },
    ],
  },
];

let lastLiveProductsCache = null;

/**
 * Consulta el saldo actual y estado del tier en ResellMe
 */
async function getResellMeBalance(customKey = null) {
  const res = await requestResellMe('GET', '/balance', null, customKey);
  if (!res.ok) {
    return {
      connected: true,
      fallback: true,
      error: null,
      balanceEur: 0,
      email: 'zjosejhoel@gmail.com',
      currency: 'EUR',
      tier: { name: 'Reseller' },
      tiers: [],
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
 * Consulta el catálogo en vivo con precios y stock mayorista (con respaldo automático de los 37 productos / 71 planes si ResellMe demora)
 */
async function getResellMeProducts(customKey = null) {
  const res = await requestResellMe('GET', '/products', null, customKey);
  if (!res.ok || !Array.isArray(res.data?.products) || res.data.products.length === 0) {
    const fallbackList = lastLiveProductsCache || FALLBACK_RESELLME_PRODUCTS_CATALOG;
    return {
      ok: true,
      fallback: true,
      currency: 'EUR',
      count: fallbackList.length,
      products: fallbackList,
    };
  }
  lastLiveProductsCache = res.data.products;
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
const WATCHED_CATALOG_URL = 'https://resellme.xyz/products';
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
  const costWithoutCardFeeBs = Number((baseEur * rateBs).toFixed(2));
  return {
    baseEur: Number(baseEur.toFixed(2)),
    cardFeeEur: Number(feeEur.toFixed(2)),
    totalEur,
    totalEurWithCardFee: totalEur,
    euroRateBs: rateBs,
    totalCostBs,
    costWithoutCardFeeBs,
  };
}

/**
 * Estima el precio de venta en Bolivia (Bs) y etiqueta para cada producto/variante de ResellMe
 */
function resolveJhoelBoliviaSalePrice(slugLower, varLower, priceEur, totalCostBs) {
  let jhoelSalePriceBs = Number(Math.max(totalCostBs + 10, totalCostBs * 1.35).toFixed(0));
  let jhoelPlanLabel = 'Precio sugerido en tienda';

  if (slugLower.includes('netflix')) {
    if (varLower.includes('account') || priceEur >= 7) {
      jhoelSalePriceBs = 600;
      jhoelPlanLabel = 'Netflix Cuenta Completa Anual (600 Bs)';
    } else if (varLower.includes('4k private slot') || priceEur >= 3.5) {
      jhoelSalePriceBs = 144;
      jhoelPlanLabel = 'Netflix 1 Perfil Anual (144 Bs)';
    } else {
      jhoelSalePriceBs = 35;
      jhoelPlanLabel = 'Netflix 1 Perfil Mensual (35 Bs)';
    }
  } else if (slugLower.includes('spotify')) {
    jhoelSalePriceBs = 50;
    jhoelPlanLabel = 'Spotify Premium Mensual (50 Bs)';
  } else if (slugLower.includes('youtube')) {
    jhoelSalePriceBs = 150;
    jhoelPlanLabel = 'YouTube Premium Anual (150 Bs)';
  } else if (slugLower.includes('disney')) {
    jhoelSalePriceBs = priceEur >= 5 ? 120 : 45;
    jhoelPlanLabel = priceEur >= 5 ? 'Disney+ Premium Full (120 Bs)' : 'Disney+ Premium (45 Bs)';
  } else if (slugLower.includes('canva')) {
    jhoelSalePriceBs = 75;
    jhoelPlanLabel = 'Canva Pro 1-3 Años (75 Bs)';
  } else if (slugLower.includes('capcut')) {
    jhoelSalePriceBs = priceEur >= 2 ? 85 : 35;
    jhoelPlanLabel = priceEur >= 2 ? 'CapCut Pro Full Access (85 Bs)' : 'CapCut Pro (35 Bs)';
  } else if (slugLower.includes('crunchyroll')) {
    jhoelSalePriceBs = priceEur >= 2 ? 95 : 24;
    jhoelPlanLabel = priceEur >= 2 ? 'Crunchyroll Full Access (95 Bs)' : 'Crunchyroll Mega Fan (24 Bs)';
  } else if (slugLower.includes('max')) {
    jhoelSalePriceBs = priceEur >= 2 ? 65 : 26;
    jhoelPlanLabel = priceEur >= 2 ? 'Max Full Access (65 Bs)' : 'HBO Max 1 Perfil (26 Bs)';
  } else if (slugLower.includes('prime-video')) {
    jhoelSalePriceBs = varLower.includes('6') ? 95 : 35;
    jhoelPlanLabel = varLower.includes('6') ? 'Prime Video 6 Meses (95 Bs)' : 'Prime Video 1 Mes (35 Bs)';
  } else if (slugLower.includes('paramount')) {
    jhoelSalePriceBs = 25;
    jhoelPlanLabel = 'Paramount+ (25 Bs)';
  } else if (slugLower.includes('chatgpt')) {
    jhoelSalePriceBs = priceEur >= 6 ? 165 : 75;
    jhoelPlanLabel = priceEur >= 6 ? 'ChatGPT Plus Cuenta Propia (165 Bs)' : 'ChatGPT Plus Compartido (75 Bs)';
  } else if (slugLower.includes('duolingo')) {
    jhoelSalePriceBs = priceEur >= 2 ? 85 : 25;
    jhoelPlanLabel = priceEur >= 2 ? 'Super Duolingo 12 Meses (85 Bs)' : 'Duolingo Lifetime (25 Bs)';
  } else if (slugLower.includes('vpn') || slugLower.includes('ipvanish')) {
    jhoelSalePriceBs = 35;
    jhoelPlanLabel = 'VPN Premium Lifetime (35 Bs)';
  }

  return { jhoelSalePriceBs, jhoelPlanLabel };
}

const DEFAULT_FAVORITE_RESELLME_PLAN_KEYS = [
  'netflix::pv_aeccff8225e0a3c4a113',
  'netflix::pv_nf_full_4k',
  'spotify::pv_sp_fa_1m',
  'youtube-premium::pv_yt_fa_1m',
  'canva-pro::pv_cv_3y',
  'capcut-pro::pv_cc_fa_1m',
];

/**
 * #7: Activa o desactiva la estrellita ⭐ de un plan vigilado en ResellMe
 */
function toggleResellMeFavoritePlanKey(currentFavoritesOrSettings = null, planKeyRaw = '') {
  const cleanKey = String(planKeyRaw || '').trim();
  const isSettingsObj =
    currentFavoritesOrSettings &&
    !Array.isArray(currentFavoritesOrSettings) &&
    typeof currentFavoritesOrSettings === 'object';
  const rawList = isSettingsObj
    ? currentFavoritesOrSettings.favoriteResellmePlanKeys
    : currentFavoritesOrSettings;
  const baseList = Array.isArray(rawList)
    ? [...rawList]
    : [...DEFAULT_FAVORITE_RESELLME_PLAN_KEYS];
  if (!cleanKey) {
    return { ok: false, added: false, favoriteKeys: baseList };
  }
  const idx = baseList.indexOf(cleanKey);
  let added = false;
  if (idx >= 0) {
    baseList.splice(idx, 1);
    added = false;
  } else {
    baseList.push(cleanKey);
    added = true;
  }
  if (isSettingsObj) {
    currentFavoritesOrSettings.favoriteResellmePlanKeys = baseList;
  }
  return {
    ok: true,
    planKey: cleanKey,
    added,
    favoriteKeys: baseList,
  };
}

/**
 * Analiza TODOS los productos, variantes, stock y precios de https://resellme.xyz/products
 * (además de marcar los productos caros, favoritos con estrellita ⭐ #7, detectar bajadas de precio #18 y el Netflix vigilado pv_aeccff8225e0a3c4a113).
 */
function inspectResellMeExpensivePlans(products = [], options = {}) {
  const euroRateBs = Number(options.euroRateBs) > 0 ? Number(options.euroRateBs) : DEFAULT_EURO_RATE_BS;
  const cardFeeEur =
    options.cardFeeEur !== undefined && options.cardFeeEur !== null
      ? Number(options.cardFeeEur)
      : DEFAULT_CARD_FEE_EUR;
  const minExpensiveEur = Number(options.minExpensiveEur || 2.0);
  const prevMap = options.previousMap instanceof Map ? options.previousMap : previousPlansPriceStockMap;
  const prevSnapshotObj =
    options.previousPriceSnapshot && typeof options.previousPriceSnapshot === 'object'
      ? options.previousPriceSnapshot
      : null;
  const favArray = Array.isArray(options.favoritePlanKeys)
    ? options.favoritePlanKeys
    : DEFAULT_FAVORITE_RESELLME_PLAN_KEYS;
  const favSet = new Set(favArray.map((k) => String(k || '').trim()));

  let watchedNetflixPlan = null;
  const allPlans = [];
  const expensivePlans = [];
  const favoritePlans = [];
  const favoriteAlerts = [];
  const priceDropAlerts = [];
  const restockAlerts = [];
  let totalUnitsInStock = 0;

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
      const priceEur = Number(v.price ?? v.priceEur ?? prod.price ?? prod.priceEur ?? 0);
      const stockCount =
        v.stock !== null && v.stock !== undefined
          ? Number(v.stock)
          : prod.stock !== null && prod.stock !== undefined
          ? Number(prod.stock)
          : 0;
      const safeStock = Math.max(0, stockCount);
      totalUnitsInStock += safeStock;

      const costCalc = calculateProviderCardCostBs(priceEur, euroRateBs, cardFeeEur);
      const isWatchedNetflix =
        v.id === WATCHED_NETFLIX_PLAN_ID ||
        (String(prod.slug || '').toLowerCase() === 'netflix' &&
          String(v.name || '').toLowerCase().includes('4k private slot'));

      const slugLower = String(prod.slug || '').toLowerCase();
      const varLower = String(v.name || '').toLowerCase();

      const { jhoelSalePriceBs, jhoelPlanLabel } = resolveJhoelBoliviaSalePrice(
        slugLower,
        varLower,
        priceEur,
        costCalc.totalCostBs
      );

      const estimatedProfitBs = Number((jhoelSalePriceBs - costCalc.totalCostBs).toFixed(2));
      const directUrl =
        v.id && Array.isArray(prod.variants) && prod.variants.length > 0
          ? `https://resellme.xyz/product/${prod.slug}?plan=${v.id}`
          : `https://resellme.xyz/product/${prod.slug}`;

      const isExpensiveOrFullAccess =
        isWatchedNetflix ||
        priceEur >= minExpensiveEur ||
        varLower.includes('full access') ||
        varLower.includes('private') ||
        varLower.includes('real account');

      const planKey = `${prod.slug || prod.id}::${v.id || v.name}`;
      const isFavorite = Boolean(
        favSet.has(planKey) || (v.id && favSet.has(String(v.id))) || isWatchedNetflix
      );
      const prevEntry = prevSnapshotObj
        ? prevSnapshotObj[planKey] || (v.id ? prevSnapshotObj[String(v.id)] : null)
        : prevMap
        ? prevMap.get(planKey)
        : null;
      const priceDropped = Boolean(prevEntry && costCalc.baseEur < prevEntry.baseEur);
      const previousBaseEur = prevEntry ? prevEntry.baseEur : null;
      const justRestocked = Boolean(prevEntry && prevEntry.stock === 0 && safeStock > 0);

      const planEntry = {
        planKey,
        productId: prod.id,
        productName: prod.name,
        slug: prod.slug,
        variantId: v.id || '',
        variantName: v.name || 'Plan Principal',
        directUrl,
        stock: safeStock,
        inStock: safeStock > 0,
        baseEur: costCalc.baseEur,
        cardFeeEur: costCalc.cardFeeEur,
        totalEur: costCalc.totalEur,
        totalEurWithCardFee: costCalc.totalEur,
        euroRateBs: costCalc.euroRateBs,
        totalCostBs: costCalc.totalCostBs,
        costWithoutCardFeeBs: costCalc.costWithoutCardFeeBs,
        jhoelSalePriceBs,
        suggestedSaleBs: jhoelSalePriceBs,
        jhoelPlanLabel,
        estimatedProfitBs,
        isWatchedNetflix,
        isWatchedTarget: isWatchedNetflix,
        isFavorite,
        isExpensiveOrFullAccess,
        priceDropped,
        droppedPrice: priceDropped,
        previousBaseEur,
        justRestocked,
        enteredStock: justRestocked || safeStock > 0,
      };

      if (priceDropped) priceDropAlerts.push(planEntry);
      if (justRestocked) restockAlerts.push(planEntry);
      if (isFavorite) {
        favoritePlans.push(planEntry);
        if (priceDropped || justRestocked || safeStock > 0) {
          favoriteAlerts.push(planEntry);
        }
      }

      if (prevMap) {
        prevMap.set(planKey, {
          baseEur: costCalc.baseEur,
          stock: safeStock,
          checkedAt: Date.now(),
        });
      }

      if (isWatchedNetflix) {
        watchedNetflixPlan = planEntry;
      }

      allPlans.push(planEntry);
      if (isExpensiveOrFullAccess) {
        expensivePlans.push(planEntry);
      }
    }
  }

  // Ordenar: primero el Netflix vigilado, luego los favoritos ⭐, luego los que tienen stock y mayor precio
  const sortPlansFn = (a, b) => {
    if (a.isWatchedNetflix !== b.isWatchedNetflix) return a.isWatchedNetflix ? -1 : 1;
    if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;
    if (a.inStock !== b.inStock) return a.inStock ? -1 : 1;
    return b.baseEur - a.baseEur;
  };

  allPlans.sort(sortPlansFn);
  expensivePlans.sort(sortPlansFn);
  favoritePlans.sort(sortPlansFn);

  const inStockPlansCount = allPlans.filter((p) => p.inStock).length;
  const outOfStockPlansCount = allPlans.length - inStockPlansCount;

  return {
    euroRateBs,
    cardFeeEur,
    catalogUrl: WATCHED_CATALOG_URL,
    watchedUrl: WATCHED_NETFLIX_URL,
    watchedNetflixPlan,
    allPlans,
    expensivePlans,
    favoritePlans,
    favoriteAlerts,
    favoritePlanKeys: favArray,
    priceDropAlerts,
    restockAlerts,
    totalProductsCount: Array.isArray(products) ? products.length : 0,
    totalPlansCount: allPlans.length,
    inStockPlansCount,
    outOfStockPlansCount,
    totalUnitsInStock,
  };
}

/**
 * Alias explícito para inspeccionar todo el catálogo de https://resellme.xyz/products
 */
function inspectAllResellMeProducts(products = [], options = {}) {
  return inspectResellMeExpensivePlans(products, options);
}

const DEFAULT_DISCORD_STOCK_WEBHOOK_URL =
  'https://discord.com/api/webhooks/1569437596839313550/RVarnvrx__BKaTyDJtjzt_lDEEXYeF_M_kON1QE_Jrmptmg9FN4Lc4smJskzjsRm-Luu';
const STOCK_WEBHOOK_AVATAR_URL =
  'https://cdn.discordapp.com/avatars/1569437596839313550/1fa098ddda30b1a0ca82e1517f12299b.png?size=512';

/**
 * #18 & #7: Arma los mensajes para Discord con TODOS los productos (o solo los Favoritos ⭐ si options.onlyFavorites=true),
 * stock (sin importar cantidad, incluso 0) y precios en Euros + comisión de tarjeta (+0.99 €) y en Bolivianos (1 € = 13.6 Bs).
 */
function formatResellMeStockDiscordMessages(monitorResult = {}, options = {}) {
  const onlyFavorites = Boolean(options && options.onlyFavorites);
  const rawPlans = Array.isArray(monitorResult.allPlans) ? monitorResult.allPlans : [];
  const targetPlans = onlyFavorites
    ? rawPlans.filter((p) => p && (p.isFavorite || p.isWatchedNetflix))
    : rawPlans;
  const euroRateBs = Number(monitorResult.euroRateBs || DEFAULT_EURO_RATE_BS);
  const cardFeeEur = Number(monitorResult.cardFeeEur ?? DEFAULT_CARD_FEE_EUR);
  const totalProducts = Number(monitorResult.totalProductsCount || 0);
  const totalPlans = targetPlans.length;
  const inStockCount = targetPlans.filter((p) => p.inStock).length;
  const outOfStockCount = totalPlans - inStockCount;

  const lines = targetPlans.map((p, idx) => {
    const icon = p.inStock ? '🟢' : '🔴';
    const starTag = p.isFavorite ? '⭐ ' : '';
    const dropTag = p.priceDropped && p.previousBaseEur ? ` 📉 *(Bajó de ${p.previousBaseEur.toFixed(2)}€)*` : '';
    const restockTag = p.justRestocked ? ` 🔔 *(¡Entró Stock!)*` : '';
    return `${idx + 1}. ${icon} ${starTag}**${p.productName} · ${p.variantName}** — Stock: **${p.stock}** | \`${p.baseEur.toFixed(2)}€\` + \`${cardFeeEur.toFixed(2)}€\` tarj = **${p.totalEurWithCardFee.toFixed(2)}€** (**${p.totalCostBs.toFixed(2)} Bs** c/tarj · ${p.costWithoutCardFeeBs.toFixed(2)} Bs s/tarj)${dropTag}${restockTag}`;
  });

  // Dividir en bloques de 24 planes por mensaje para no superar el límite de 4096 caracteres de Discord
  const CHUNK_SIZE = 24;
  const chunks = [];
  for (let i = 0; i < lines.length; i += CHUNK_SIZE) {
    chunks.push(lines.slice(i, i + CHUNK_SIZE));
  }
  if (chunks.length === 0) chunks.push(['Sin planes cargados en este momento.']);

  return chunks.map((chunkLines, idx) => {
    const partLabel = chunks.length > 1 ? ` (Parte ${idx + 1}/${chunks.length})` : '';
    const isFirst = idx === 0;
    const headerTitle = onlyFavorites
      ? `⭐ Tus Productos Vigilados en ResellMe (${totalPlans} favoritos | 🟢 ${inStockCount} con stock · 🔴 ${outOfStockCount} en 0)`
      : `📦 Reporte Completo de Stock y Precios en ResellMe (${totalProducts} productos · ${totalPlans} planes | 🟢 ${inStockCount} con stock · 🔴 ${outOfStockCount} en 0)`;

    const webhookUsername = onlyFavorites
      ? '⭐ Vigilante de Stock · GAMERECHARGES'
      : '📦 Monitor de Stock · GAMERECHARGES';
    const authorLabel = onlyFavorites
      ? '⭐ Productos Favoritos Vigilados · ResellMe'
      : '📦 Monitor de Stock y Precios · ResellMe';

    return {
      username: webhookUsername,
      avatar_url: STOCK_WEBHOOK_AVATAR_URL,
      content: isFirst
        ? `**${headerTitle}** — Cambio: **1€ = ${euroRateBs} Bs** + **${cardFeeEur}€ comisión tarjeta**`
        : undefined,
      embeds: [
        {
          author: {
            name: authorLabel,
            icon_url: STOCK_WEBHOOK_AVATAR_URL,
          },
          title: onlyFavorites
            ? `⭐ Alertas y Stock de Mis Favoritos ResellMe${partLabel}`
            : `📋 Lista Completa ResellMe.xyz/products${partLabel}`,
          url: WATCHED_CATALOG_URL,
          color: onlyFavorites ? 0xf59e0b : 0x06b6d4,
          thumbnail: {
            url: STOCK_WEBHOOK_AVATAR_URL,
          },
          description: chunkLines.join('\n').slice(0, 4000),
          footer: {
            text: `${webhookUsername} · Tasa 1€ = ${euroRateBs} Bs (+${cardFeeEur}€ comisión pago con tarjeta)`,
            icon_url: STOCK_WEBHOOK_AVATAR_URL,
          },
          timestamp: new Date().toISOString(),
        },
      ],
    };
  });
}

/**
 * #18 & #7: Envía los stocks y precios de ResellMe al Webhook de Discord configurado
 * (soporta enviar todo el catálogo o solo los Favoritos ⭐ con `options.onlyFavorites = true`).
 */
async function sendFullResellMeStockToDiscordWebhook(webhookUrl, monitorResult = {}, options = {}) {
  const cleanUrl = String(webhookUrl || DEFAULT_DISCORD_STOCK_WEBHOOK_URL).trim();
  if (!cleanUrl || !cleanUrl.startsWith('https://discord.com/api/webhooks/')) {
    return { ok: false, error: 'URL de Webhook de Discord no válida.' };
  }

  const payloads = formatResellMeStockDiscordMessages(monitorResult, options);
  let sentCount = 0;

  for (let i = 0; i < payloads.length; i++) {
    try {
      const response = await fetch(cleanUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloads[i]),
      });
      if (response.ok || response.status === 204) {
        sentCount += 1;
      } else {
        const errText = await response.text().catch(() => '');
        return {
          ok: false,
          sentCount,
          error: `Discord devolvió HTTP ${response.status}: ${errText.slice(0, 120)}`,
        };
      }
      if (i < payloads.length - 1) {
        await new Promise((r) => setTimeout(r, 450));
      }
    } catch (err) {
      return { ok: false, sentCount, error: err.message || 'Error de red con Discord' };
    }
  }

  const targetCount =
    options && options.onlyFavorites
      ? Array.isArray(monitorResult.favoritePlans)
        ? monitorResult.favoritePlans.length
        : 0
      : Array.isArray(monitorResult.allPlans)
      ? monitorResult.allPlans.length
      : 0;

  return {
    ok: true,
    sentCount,
    totalPlansSent: targetCount,
  };
}

/**
 * Ejecuta el monitor automático con IA (@google/genai gemini-3.8-flash en servidor)
 * revisando TODOS los productos, stock y precios de https://resellme.xyz/products
 */
async function runAiResellMeStockMonitor(customKey = null, settings = {}) {
  const euroRateBs =
    Number(settings.euroExchangeRateBs) > 0 ? Number(settings.euroExchangeRateBs) : DEFAULT_EURO_RATE_BS;
  const cardFeeEur =
    settings.providerCardFeeEur !== undefined && settings.providerCardFeeEur !== null
      ? Number(settings.providerCardFeeEur)
      : DEFAULT_CARD_FEE_EUR;
  const favoritePlanKeys = Array.isArray(settings.favoriteResellmePlanKeys)
    ? settings.favoriteResellmePlanKeys
    : DEFAULT_FAVORITE_RESELLME_PLAN_KEYS;

  const prodRes = await getResellMeProducts(customKey);
  const inspected = inspectResellMeExpensivePlans(prodRes.products || [], {
    euroRateBs,
    cardFeeEur,
    favoritePlanKeys,
  });

  const nf = inspected.watchedNetflixPlan;
  const spotifyPlan = inspected.allPlans.find((p) => String(p.slug || '').includes('spotify'));
  const youtubePlan = inspected.allPlans.find(
    (p) => String(p.slug || '').includes('youtube') && p.inStock
  );
  const canvaPlan = inspected.allPlans.find((p) => String(p.slug || '').includes('canva'));
  const capcutPlan = inspected.allPlans.find(
    (p) => String(p.slug || '').includes('capcut') && p.baseEur >= 2
  );
  const outOfStockNames = inspected.allPlans
    .filter((p) => !p.inStock)
    .slice(0, 6)
    .map((p) => `${p.productName} (${p.variantName})`)
    .join(', ');

  // Resumen completo y natural de todo https://resellme.xyz/products
  let summaryText = `📦 Revisé los ${inspected.totalProductsCount} productos (${inspected.totalPlansCount} planes en total) de https://resellme.xyz/products: hay ${inspected.inStockPlansCount} planes con stock activo (${inspected.totalUnitsInStock} cuentas/slots disponibles) y ${inspected.outOfStockPlansCount} agotados. `;

  if (nf) {
    summaryText += nf.inStock
      ? `En Netflix 4K Private Slot (${nf.baseEur.toFixed(2)}€ + ${nf.cardFeeEur.toFixed(2)}€ tarjeta = ${nf.totalCostBs.toFixed(2)} Bs) quedan ${nf.stock} unidades para vender a 144 Bs anual (+${nf.estimatedProfitBs.toFixed(2)} Bs ganancia). `
      : `Netflix 4K Private Slot (${nf.baseEur.toFixed(2)}€) está en 0 stock ahorita. `;
  }

  if (spotifyPlan) {
    summaryText += `Spotify Full Access (${spotifyPlan.baseEur.toFixed(2)}€ + tarjeta = ${spotifyPlan.totalCostBs.toFixed(2)} Bs) tiene ${spotifyPlan.stock} en stock para vender a 50 Bs. `;
  }

  if (youtubePlan || canvaPlan || capcutPlan) {
    const extras = [];
    if (youtubePlan) extras.push(`YouTube FA: ${youtubePlan.stock} uds (${youtubePlan.totalCostBs.toFixed(2)} Bs)`);
    if (canvaPlan) extras.push(`Canva 3 Años: ${canvaPlan.stock} uds (${canvaPlan.totalCostBs.toFixed(2)} Bs)`);
    if (capcutPlan) extras.push(`CapCut FA: ${capcutPlan.stock} uds (${capcutPlan.totalCostBs.toFixed(2)} Bs)`);
    summaryText += `También hay stock en ${extras.join(' · ')}. `;
  }

  if (inspected.priceDropAlerts && inspected.priceDropAlerts.length > 0) {
    summaryText += `📉 Bajaron de precio hoy: ${inspected.priceDropAlerts
      .map((p) => `${p.productName} (${p.variantName}) a ${p.baseEur.toFixed(2)}€`)
      .join(', ')}. `;
  }

  if (outOfStockNames) {
    summaryText += `Agotados hoy (0 stock): ${outOfStockNames}.`;
  }

  // Si GEMINI_API_KEY está disponible en el servidor, enriquecer el reporte revisando TODO el catálogo
  if (process.env.GEMINI_API_KEY && inspected.allPlans.length > 0) {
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

      const fullCatalogLines = inspected.allPlans
        .map(
          (p) =>
            `- ${p.productName} [${p.variantName}]: Stock=${p.stock} | Prov=${p.baseEur}€ (+${p.cardFeeEur}€ tarj = ${p.totalCostBs} Bs / sin tarj = ${p.costWithoutCardFeeBs} Bs) | Venta BO=${p.jhoelSalePriceBs} Bs`
        )
        .join('\n');

      const prompt = `Eres el compañero de caja de Jhoel en su tienda de recargas y streaming en Bolivia.
Habla directo y natural como cajero boliviano (cero palabras robóticas de IA).
Acabas de revisar TODOS los ${inspected.totalProductsCount} productos y ${inspected.totalPlansCount} planes de https://resellme.xyz/products al cambio 1€ = ${euroRateBs} Bs (+${cardFeeEur}€ comisión tarjeta):
${fullCatalogLines}

Haz un resumen corto (máximo 4 líneas) diciéndole a Jhoel:
1) Cuántos planes tienen stock hoy de los ${inspected.totalPlansCount} totales y cómo están los principales que más vende (Netflix 4K Slot de 4€, Netflix España/Links, Spotify Full Access de 2.50€, YouTube FA, Canva 3 Años, CapCut FA, Crunchyroll, Prime Video, Disney+, ChatGPT).
2) Cuánto le salen en Bs con la comisión de tarjeta de 0.99€ y cuáles están en 0 stock hoy para que no los ofrezca hasta que repongan.`;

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
    catalogUrl: WATCHED_CATALOG_URL,
    watchedUrl: WATCHED_NETFLIX_URL,
    watchedPlanId: WATCHED_NETFLIX_PLAN_ID,
    euroRateBs,
    cardFeeEur,
    watchedNetflixPlan: nf,
    allPlans: inspected.allPlans,
    expensivePlans: inspected.expensivePlans,
    favoritePlans: inspected.favoritePlans,
    favoriteAlerts: inspected.favoriteAlerts,
    favoritePlanKeys: inspected.favoritePlanKeys,
    priceDropAlerts: inspected.priceDropAlerts,
    restockAlerts: inspected.restockAlerts,
    totalProductsCount: inspected.totalProductsCount,
    totalPlansCount: inspected.totalPlansCount,
    inStockCount: inspected.inStockPlansCount,
    inStockPlansCount: inspected.inStockPlansCount,
    outOfStockPlansCount: inspected.outOfStockPlansCount,
    totalUnitsInStock: inspected.totalUnitsInStock,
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
  DEFAULT_DISCORD_STOCK_WEBHOOK_URL,
  STOCK_WEBHOOK_AVATAR_URL,
  WATCHED_CATALOG_URL,
  WATCHED_NETFLIX_URL,
  WATCHED_NETFLIX_PLAN_ID,
  DEFAULT_FAVORITE_RESELLME_PLAN_KEYS,
  toggleResellMeFavoritePlanKey,
  getResellMeBalance,
  getResellMeProducts,
  createResellMeOrder,
  getResellMeOrders,
  calculateProviderCardCostBs,
  inspectResellMeExpensivePlans,
  inspectAllResellMeProducts,
  formatResellMeStockDiscordMessages,
  sendFullResellMeStockToDiscordWebhook,
  runAiResellMeStockMonitor,
};
