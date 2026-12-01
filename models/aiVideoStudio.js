/**
 * Estudio de Videos IA para TikTok e Instagram Reels (/models/aiVideoStudio.js)
 * - Exclusivo para el Panel Admin de GAMERECHARGES Bolivia.
 * - Genera videos verticales MP4 (9:16, 720x1280) de máximo 40 segundos (objetivo 24-36s).
 * - SIEMPRE incluye:
 *   1) Voz IA hablada con total claridad en español (ElevenLabs Multilingual v2 / Gemini TTS / Neural Spanish Speech es-419/es-US) + pista ambiental suave de fondo.
 *   2) Especificación exacta del producto: precios en Bs, duración (Mensual / Trimestral / Anual) y modalidad (1 Perfil Individual vs Cuenta Completa 5 Perfiles).
 *   3) Mini tutorial paso a paso de cómo comprar en la tienda (Paso 1: Elegir plan, Paso 2: Pagar por QR Simple / Yape / Binance Pay, Paso 3: Enviar comprobante al WhatsApp +591 74652185).
 *   4) Diseño visual de alta calidad en 5 escenas sincronizadas con la voz IA (siguiendo /skills/anti-ai-web-craft/SKILL.md).
 * - Flujo de consulta diaria automática:
 *   Si al día siguiente ningún admin creó un video, NO envía el video directamente: primero envía una consulta
 *   ("¿Quieres crear un video automáticamente o deseas crearlo tú con un prompt?").
 *   - Si elige "Crearlo con un prompt", cancela la creación automática y espera el prompt del admin en la página.
 *   - Si elige "Crear un video automáticamente", elige un producto del catálogo, lee sus precios, duración y si es perfil o cuenta completa, genera el video MP4 y lo envía a zjosejhoel@gmail.com y a Discord.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { GoogleGenAI, Type, ThinkingLevel } = require('@google/genai');
const nodemailer = require('nodemailer');
const { DEFAULT_DISCORD_WEBHOOK_URL, DEFAULT_WHATSAPP_NUMBER, cleanPhoneNumber } = require('./discord');
const {
  pickNextDynamicVideoThemeAndLayout,
  applyTikTokAntiBanShield,
  buildPunchyShortSubtitles,
  SPOKEN_WHATSAPP_BO,
} = require('./coreOrchestrator');
const {
  resolveGeneralModalityLabel,
  computeExactVideoDuration,
  buildTimedTikTokSubtitles,
  renderAnimatedVideoSvgFrame,
} = require('./videoMotionRenderer');

const TEXT_MODEL = 'gemini-4-hydrogen';
const TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const MAX_VIDEO_DURATION_SECONDS = 55; // Límite estricto Núcleo Operativo: < 55s (ideal 42-52s)
const MIN_VIDEO_DURATION_SECONDS = 38;
const TARGET_ADMIN_EMAIL = 'zjosejhoel@gmail.com';

const GENERATED_VIDEOS_DIR = path.join(__dirname, '..', 'public', 'uploads', 'ai-videos');

let currentVideoGenerationProgress = {
  active: false,
  percent: 0,
  fractionText: '0/100%',
  stageLabel: 'En espera de instrucción',
  etaSeconds: 0,
  etaText: 'Tiempo de espera: 0 segundos',
  productName: '',
  startedAt: null,
  updatedAt: null,
};

function formatWaitTimeLabel(secondsRemaining = 0) {
  const sec = Math.max(0, Math.round(Number(secondsRemaining) || 0));
  if (sec <= 0) {
    return 'Tiempo de espera: Completado (0 s)';
  }
  if (sec >= 60) {
    const mins = Math.floor(sec / 60);
    const remSec = sec % 60;
    return `Tiempo de espera: ~${mins} ${mins === 1 ? 'minuto' : 'minutos'}${remSec > 0 ? ` ${remSec} s` : ''}`;
  }
  return `Tiempo de espera: ~${sec} ${sec === 1 ? 'segundo' : 'segundos'}`;
}

function updateVideoGenerationProgress({
  active = true,
  percent = 1,
  stageLabel = 'Procesando video IA...',
  etaSeconds = 15,
  productName = '',
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
  const nowIso = new Date().toISOString();
  currentVideoGenerationProgress = {
    active: Boolean(active),
    percent: clamped,
    fractionText: `${clamped}/100%`,
    stageLabel: String(stageLabel || ''),
    etaSeconds: Math.max(0, Math.round(Number(etaSeconds) || 0)),
    etaText: formatWaitTimeLabel(etaSeconds),
    productName: productName || currentVideoGenerationProgress.productName || '',
    startedAt: active ? currentVideoGenerationProgress.startedAt || nowIso : currentVideoGenerationProgress.startedAt,
    updatedAt: nowIso,
  };
  return currentVideoGenerationProgress;
}

function getVideoGenerationProgress() {
  return { ...currentVideoGenerationProgress };
}

function ensureVideosDir() {
  if (!fs.existsSync(GENERATED_VIDEOS_DIR)) {
    fs.mkdirSync(GENERATED_VIDEOS_DIR, { recursive: true });
  }
}

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getBoliviaDateKey(nowMs = Date.now()) {
  const boliviaDate = new Date(nowMs - 4 * 60 * 60 * 1000);
  return boliviaDate.toISOString().slice(0, 10);
}

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatWhatsappDisplay(rawPhone) {
  const digits = cleanPhoneNumber(rawPhone, DEFAULT_WHATSAPP_NUMBER);
  if (digits.startsWith('591') && digits.length === 11) {
    return `+591 ${digits.slice(3)}`;
  }
  return `+${digits}`;
}

/**
 * Palabras prohibidas por la skill anti-ai-web-craft para que el guion no suene a anuncio genérico de IA
 */
const BANNED_AI_CLICHES = [
  /eleva tu experiencia/gi,
  /lleva tu [a-záéíóú]+ al siguiente nivel/gi,
  /al siguiente nivel/gi,
  /ecosistema integral/gi,
  /ecosistema/gi,
  /sin precedentes/gi,
  /revolucionario/gi,
  /soluci[oó]n integral/gi,
  /testimonio de excelencia/gi,
  /un antes y un despu[eé]s/gi,
  /sum[eé]rgete en/gi,
  /en conclusi[oó]n/gi,
];

function sanitizeAntiAiCopy(text, options = {}) {
  return applyTikTokAntiBanShield(text, options).cleanText;
}

/**
 * Analiza un paquete o plan y determina con precisión:
 * - Si es "1 Perfil Individual", "5 Perfiles (Cuenta Completa)", "Cuenta Completa", "Recarga Directa por ID" o "Licencia Original"
 * - Su duración ("1 Mes (30 días)", "3 Meses", "6 Meses", "1 Año (12 meses)", "Permanente")
 * - Su nombre corto y claro para la tarjeta del video
 */
function classifyPlanDetails(rawName = '', priceBs = 0, productSlug = '', section = 'streaming') {
  const lower = String(rawName || '').toLowerCase();
  const slugLower = String(productSlug || '').toLowerCase();
  const priceNum = Number(priceBs) || 0;

  // 1. Determinar duración
  let durationLabel = '1 Mes (30 días)';
  let shortDuration = 'Mensual';
  if (/2\s*a[ñn]os|24\s*meses/i.test(lower)) {
    durationLabel = '2 Años (24 meses)';
    shortDuration = '2 Años';
  } else if (/anual|1\s*a[ñn]o|12\s*meses/i.test(lower)) {
    durationLabel = '1 Año (12 meses)';
    shortDuration = 'Anual';
  } else if (/semestral|6\s*meses/i.test(lower)) {
    durationLabel = '6 Meses';
    shortDuration = '6 Meses';
  } else if (/trimestral|3\s*meses/i.test(lower)) {
    durationLabel = '3 Meses';
    shortDuration = 'Trimestral';
  } else if (/mensual|1\s*mes|30\s*d[ií]as/i.test(lower)) {
    durationLabel = '1 Mes (30 días)';
    shortDuration = 'Mensual';
  } else if (/permanente|vitalicia|oem|retail/i.test(lower)) {
    durationLabel = 'Licencia Permanente';
    shortDuration = 'Permanente';
  } else if (section === 'games' || /diamantes|monedas|robux|pavos|uc|creditos/i.test(lower)) {
    durationLabel = 'Acreditación al instante';
    shortDuration = 'Inmediato';
  } else if (slugLower.includes('netflix')) {
    if (priceNum >= 120) {
      durationLabel = '1 Año (12 meses)';
      shortDuration = 'Anual';
    } else if (priceNum >= 70) {
      durationLabel = '3 Meses';
      shortDuration = 'Trimestral';
    } else {
      durationLabel = '1 Mes (30 días)';
      shortDuration = 'Mensual';
    }
  }

  // 2. Determinar modalidad (1 Perfil vs 5 Perfiles Cuenta Completa vs Recarga)
  let accountType = '1 Perfil Individual';
  if (/5\s*perfiles|cuenta\s*completa.*5|familiar.*5/i.test(lower) || (slugLower.includes('netflix') && priceNum >= 450)) {
    accountType = '5 Perfiles (Cuenta Completa)';
  } else if (/cuenta\s*completa|cuenta\s*individual\s*completa|a\s*tu\s*correo/i.test(lower)) {
    accountType = 'Cuenta Completa';
  } else if (/1\s*perfil|perfil\s*individual|perfil/i.test(lower)) {
    accountType = '1 Perfil Individual';
  } else if (slugLower.includes('netflix')) {
    accountType = priceNum >= 450 ? '5 Perfiles (Cuenta Completa)' : '1 Perfil Individual';
  } else if (slugLower.includes('spotify') || slugLower.includes('youtube') || slugLower.includes('canva') || slugLower.includes('capcut')) {
    accountType = 'Cuenta Completa Individual';
  } else if (section === 'games' || /diamantes|robux|pavos|monedas|uc/i.test(lower)) {
    accountType = 'Recarga Directa por ID';
  } else if (section === 'software' || /windows|office|autodesk|eset/i.test(slugLower)) {
    accountType = 'Licencia Original';
  }

  // 3. Construir título limpio y explícito para mostrar en el video
  let displayName = sanitizeAntiAiCopy(rawName);
  if (slugLower.includes('netflix')) {
    if (accountType.includes('5 Perfiles')) {
      displayName = `5 Perfiles (Cuenta Completa) ${shortDuration}`;
    } else {
      displayName = `1 Perfil ${shortDuration} (${shortDuration === 'Anual' ? '12 meses' : shortDuration === 'Trimestral' ? '3 meses' : '30 días'})`;
    }
  } else if (!displayName || displayName.length < 4) {
    displayName = `${accountType} · ${shortDuration}`;
  }

  return {
    name: displayName,
    accountType,
    durationLabel,
    shortDuration,
    priceBs: priceNum,
  };
}

/**
 * Encuentra el producto del catálogo que mejor coincide con la idea escrita o el slug elegido,
 * y extrae sus precios en Bs, su duración (Mensual / Anual / etc.) y si es Perfil o Cuenta Completa.
 */
function resolveProductForVideo({ ideaPrompt = '', productSlug = '', products = [], settings = {} }) {
  const validProducts = (Array.isArray(products) ? products : []).filter(
    (p) => p && p.slug && p.name && Array.isArray(p.packages) && p.packages.length > 0
  );

  let chosen = null;
  if (productSlug) {
    chosen = validProducts.find((p) => p.slug === productSlug) || null;
  }

  if (!chosen && ideaPrompt) {
    const lowerIdea = String(ideaPrompt).toLowerCase();
    chosen =
      validProducts.find(
        (p) =>
          lowerIdea.includes(String(p.name).toLowerCase()) ||
          lowerIdea.includes(String(p.slug).toLowerCase().replace(/-/g, ' '))
      ) || null;

    if (!chosen) {
      const keywords = [
        { match: ['netflix', 'neflis', 'pelicula', 'serie'], slug: 'netflix' },
        { match: ['spotify', 'musica', 'spoty'], slug: 'spotify' },
        { match: ['youtube', 'yt'], slug: 'youtube-premium' },
        { match: ['disney'], slug: 'disney-plus' },
        { match: ['free fire', 'diamantes', 'ff'], slug: 'free-fire' },
        { match: ['canva'], slug: 'canva-pro-1-ano' },
        { match: ['capcut'], slug: 'capcut-pro-1-ano' },
        { match: ['roblox', 'robux'], slug: 'roblox' },
        { match: ['crunchyroll', 'anime'], slug: 'crunchyroll' },
        { match: ['max', 'hbo'], slug: 'hbo-max' },
        { match: ['prime'], slug: 'prime-video' },
      ];
      for (const kw of keywords) {
        if (kw.match.some((m) => lowerIdea.includes(m))) {
          chosen = validProducts.find((p) => p.slug.includes(kw.slug)) || null;
          if (chosen) break;
        }
      }
    }
  }

  if (!chosen) {
    chosen = validProducts[0] || {
      slug: 'netflix',
      name: 'Netflix Ultra HD',
      section: 'streaming',
      image: '/images/games/netflix.jpg',
      deliveryTime: 'Entrega en 5 minutos',
      packages: [
        { name: '1 Perfil Mensual (30 días)', priceBs: 15 },
        { name: '1 Perfil Anual (12 meses)', priceBs: 144 },
        { name: '5 Perfiles (Cuenta Completa) Anual', priceBs: 600 },
      ],
    };
  }

  const isNetflix = String(chosen.slug || '').toLowerCase().includes('netflix');
  const ideaText = String(ideaPrompt || '');

  // Extraer precios mencionados en el prompt del admin (ej: "15 bs un perfil mensual 144 1 perfil anual y 600 bs 5 perfiles (cuenta completa) anual")
  const extractedPrices = [];
  const priceRegex = /(\d+(?:[.,]\d+)?)\s*(?:bs|bolivianos)?\s*(1\s*perfil\s*mensual|un\s*perfil\s*mensual|mensual(?:es)?|1\s*perfil\s*anual|un\s*perfil\s*anual|5\s*perfiles[^,.;]*anual|cuenta\s*completa[^,.;]*anual|anual(?:es)?|trimestral)?/gi;

  // Buscar patrones explícitos con "bs" o números clave junto a perfil/mensual/anual
  const explicitMatches = [
    ...ideaText.matchAll(
      /(\d+(?:[.,]\d+)?)\s*bs(?:\s*(?:un\s*perfil\s*mensual|1\s*perfil\s*mensual|mensual(?:es)?|1\s*perfil\s*anual|un\s*perfil\s*anual|5\s*perfiles(?:\s*\(cuenta\s*completa\))?\s*anual|cuenta\s*completa\s*anual|anual(?:es)?|trimestral))?/gi
    ),
  ];

  for (const m of explicitMatches) {
    const val = Number(String(m[1]).replace(',', '.'));
    const fullSnippet = String(m[0] || '').toLowerCase();
    if (val > 0 && val !== 5) {
      extractedPrices.push({
        priceBs: val,
        snippet: fullSnippet,
      });
    }
  }

  // Si en el prompt escribieron "144 1 perfil anual" sin poner "bs" justo después del 144:
  if (isNetflix && /\b144\b/i.test(ideaText) && !extractedPrices.some((p) => p.priceBs === 144)) {
    extractedPrices.push({ priceBs: 144, snippet: '144 1 perfil anual' });
  }
  if (isNetflix && /\b600\b/i.test(ideaText) && !extractedPrices.some((p) => p.priceBs === 600)) {
    extractedPrices.push({ priceBs: 600, snippet: '600 5 perfiles cuenta completa anual' });
  }
  if (isNetflix && /\b15\b/i.test(ideaText) && !extractedPrices.some((p) => p.priceBs === 15)) {
    extractedPrices.push({ priceBs: 15, snippet: '15 1 perfil mensual' });
  }

  const plansToShow = [];

  if (isNetflix) {
    // Regla oficial de Netflix pedida por Jhoel:
    // 15 Bs = 1 Perfil Mensual | 144 Bs = 1 Perfil Anual | 600 Bs = 5 Perfiles (Cuenta Completa) Anual
    const officialNetflixPlans = [
      {
        name: '1 Perfil Mensual (30 días)',
        accountType: '1 Perfil Individual',
        durationLabel: '1 Mes (30 días)',
        shortDuration: 'Mensual',
        priceBs: 15,
      },
      {
        name: '1 Perfil Anual (12 meses)',
        accountType: '1 Perfil Individual',
        durationLabel: '1 Año (12 meses)',
        shortDuration: 'Anual',
        priceBs: 144,
      },
      {
        name: '5 Perfiles (Cuenta Completa) Anual',
        accountType: '5 Perfiles (Cuenta Completa)',
        durationLabel: '1 Año (12 meses)',
        shortDuration: 'Anual',
        priceBs: 600,
      },
    ];

    if (extractedPrices.length > 0) {
      extractedPrices.sort((a, b) => a.priceBs - b.priceBs);
      for (const ep of extractedPrices) {
        if (ep.priceBs <= 45) {
          plansToShow.push({
            ...officialNetflixPlans[0],
            priceBs: ep.priceBs,
          });
        } else if (ep.priceBs >= 400 || ep.snippet.includes('5 perfiles') || ep.snippet.includes('completa')) {
          plansToShow.push({
            ...officialNetflixPlans[2],
            priceBs: ep.priceBs,
          });
        } else {
          plansToShow.push({
            ...officialNetflixPlans[1],
            priceBs: ep.priceBs,
          });
        }
      }
    }

    for (const offPlan of officialNetflixPlans) {
      if (plansToShow.length >= 3) break;
      if (!plansToShow.some((p) => p.name === offPlan.name || Math.abs(p.priceBs - offPlan.priceBs) < 0.5)) {
        plansToShow.push(offPlan);
      }
    }
  } else {
    const sortedPackages = (chosen.packages || [])
      .filter((k) => k && Number(k.priceBs) > 0)
      .sort((a, b) => Number(a.priceBs) - Number(b.priceBs));

    if (extractedPrices.length > 0) {
      extractedPrices.slice(0, 3).forEach((ep, idx) => {
        const fallbackPkg = sortedPackages[idx] || sortedPackages[0];
        const analyzed = classifyPlanDetails(
          ep.snippet || (fallbackPkg && fallbackPkg.name) || 'Plan Activo',
          ep.priceBs,
          chosen.slug,
          chosen.section
        );
        plansToShow.push(analyzed);
      });
    }

    for (const pkg of sortedPackages) {
      if (plansToShow.length >= 3) break;
      const priceNum = Number(pkg.priceBs);
      if (!plansToShow.some((p) => Math.abs(p.priceBs - priceNum) < 0.5)) {
        plansToShow.push(
          classifyPlanDetails(pkg.name, priceNum, chosen.slug, chosen.section)
        );
      }
    }
  }

  if (plansToShow.length === 0) {
    plansToShow.push(
      classifyPlanDetails('1 Perfil Mensual (30 días)', 15, chosen.slug, chosen.section)
    );
  }

  const whatsappDisplay = formatWhatsappDisplay((settings && settings.whatsappNumber) || DEFAULT_WHATSAPP_NUMBER);
  const paymentMethodsText = 'QR Simple, Yape Bolivia y Binance Pay';

  // Resumen de modalidad del producto y etiqueta dinámica exacta (nunca fija "Perfiles y Cuenta Completa" si es solo Cuenta Completa)
  const uniqueAccountTypes = Array.from(new Set(plansToShow.map((p) => p.accountType)));
  const modalitySummary = uniqueAccountTypes.join(' · ');
  const etiqueta_modalidad_general = resolveGeneralModalityLabel({
    slug: chosen.slug,
    section: chosen.section || 'streaming',
    plans: plansToShow,
  });

  return {
    slug: chosen.slug,
    name: chosen.name,
    section: chosen.section || 'streaming',
    image: chosen.image || '/images/games/netflix.jpg',
    deliveryTime: chosen.deliveryTime || 'Entrega en 5 minutos',
    modalitySummary,
    etiqueta_modalidad_general,
    plans: plansToShow.slice(0, 3),
    whatsappDisplay,
    whatsappRaw: cleanPhoneNumber((settings && settings.whatsappNumber) || DEFAULT_WHATSAPP_NUMBER),
    paymentMethodsText,
  };
}

/**
 * Elige automáticamente el siguiente producto de la tienda para el video diario:
 * - Solo productos con stock real disponible (inStock !== false, no en modo "A pedido").
 * - Sin repetir ningún producto promocionado en los últimos 5 días.
 */
function pickNextAutoProductForDailyVideo(db = {}) {
  const allProducts = Array.isArray(db.products)
    ? db.products.filter((p) => p && p.slug && Array.isArray(p.packages) && p.packages.length > 0)
    : [];
  const inStockProducts = allProducts.filter(
    (p) =>
      p.inStock !== false &&
      !p.forceOnDemand &&
      (typeof p.stockCount !== 'number' || p.stockCount > 0)
  );
  const products = inStockProducts.length > 0 ? inStockProducts : allProducts;

  const videos = Array.isArray(db.aiVideos) ? db.aiVideos : [];
  const fiveDaysAgoMs = Date.now() - 5 * 24 * 60 * 60 * 1000;
  const recentSlugs = new Set(
    videos
      .filter((v) => {
        if (!v || !v.productSlug) return false;
        const ts = Date.parse(v.createdAt || '');
        return Number.isFinite(ts) ? ts >= fiveDaysAgoMs : true;
      })
      .map((v) => v.productSlug)
  );

  const priorityOrder = [
    'spotify',
    'netflix',
    'youtube-premium',
    'free-fire',
    'disney-plus',
    'canva-pro-1-ano',
    'capcut-pro-1-ano',
    'roblox',
    'crunchyroll',
    'hbo-max',
  ];

  for (const slug of priorityOrder) {
    const found = products.find((p) => p.slug === slug && !recentSlugs.has(p.slug));
    if (found) return found;
  }

  const anyUnseen = products.find((p) => !recentSlugs.has(p.slug));
  return anyUnseen || products[0] || null;
}

/**
 * Construye un plan de 5 escenas verticales 9:16 de alta calidad visual + guion hablado por escena
 * que especifica claramente:
 * 1) El producto, precios en Bs, duración y si es 1 Perfil o Cuenta Completa (5 Perfiles).
 * 2) Un pequeño tutorial paso a paso de cómo comprar en la tienda.
 * 3) Métodos de pago (QR Simple, Yape Bolivia, Binance Pay) y WhatsApp oficial (+591 74652185).
 * Garantiza que la duración hablada total sea siempre <= 38 segundos (máximo 40s).
 */
function buildDeterministicVideoPlan(productInfo, ideaPrompt = '', flashSale = null) {
  const plans = productInfo.plans || [];
  const p1 = plans[0] || { name: '1 Perfil Mensual', accountType: '1 Perfil Individual', durationLabel: '1 Mes', priceBs: 15 };
  const p2 = plans[1] || null;
  const p3 = plans[2] || null;

  const isNetflix = String(productInfo.slug || '').includes('netflix');
  const isFlash = Boolean(flashSale && Number(flashSale.offerPriceBs) > 0);
  const flashBadge = (flashSale && flashSale.flashBadge) || 'Solo por hoy fin de semana';
  const origBs = Number((flashSale && flashSale.originalPriceBs) || 0);
  const offerBs = Number((flashSale && flashSale.offerPriceBs) || 0);
  const flashHeadline = sanitizeAntiAiCopy((flashSale && flashSale.offerHeadline) || ideaPrompt || `${productInfo.name} en oferta relámpago`);

  const spokenScene1 = isFlash
    ? `Ojo al dato Bolivia, oferta relámpago ${flashBadge.toLowerCase()} en Game Recharges. ${flashHeadline.slice(0, 110)}.`
    : isNetflix
    ? `Mira si buscas ${productInfo.name} cuatro K en Bolivia sin vueltas y con entrega al toque, en Game Recharges tenemos perfil individual con tu propio PIN y también cuenta completa.`
    : `Ojo al dato si buscas ${productInfo.name} en Bolivia a precio directo en bolivianos: en Game Recharges tienes ${productInfo.modalitySummary.toLowerCase()} con activación al toque y garantía real.`;

  let spokenScene2 = '';
  if (isFlash) {
    spokenScene2 = origBs > offerBs
      ? `Mira el ahorro antes de que cierre la promo: precio normal ${origBs} bolivianos, pero hoy te lo llevas a ${offerBs} bolivianos con garantía real incluida.`
      : `Precio oferta relámpago por tiempo limitado: llévate ${productInfo.name} por solo ${offerBs} bolivianos con entrega inmediata en Bolivia.`;
  } else if (isNetflix) {
    spokenScene2 = `Mira nuestros precios oficiales en bolivianos: un perfil mensual por ${p1.priceBs} bolivianos, un perfil anual por ${p2 ? p2.priceBs : 144} bolivianos, y la cuenta completa de cinco perfiles anual por ${p3 ? p3.priceBs : 600} bolivianos.`;
  } else if (p1 && p2 && p3) {
    spokenScene2 = `Mira los planes disponibles hoy: ${p1.name} por ${p1.priceBs} bolivianos, ${p2.name} por ${p2.priceBs} bolivianos, o ${p3.name} por ${p3.priceBs} bolivianos.`;
  } else if (p1 && p2) {
    spokenScene2 = `Tienes ${p1.name} por ${p1.priceBs} bolivianos y ${p2.name} por ${p2.priceBs} bolivianos, sin recargos ocultos.`;
  } else {
    spokenScene2 = `Lleva ${p1.name} con duración ${p1.durationLabel.toLowerCase()} por solo ${p1.priceBs} bolivianos.`;
  }

  const spokenScene3 = isFlash
    ? `¿Cómo pedir esta oferta en minutos? Paso uno: entra a nuestra tienda o escríbenos directo al WhatsApp mencionando la promo ${flashBadge.toLowerCase()}.`
    : `¿Cómo comprar sin vueltas? Paso uno: entra a nuestra tienda oficial o escríbenos por WhatsApp y elige si prefieres un perfil individual o cuenta completa.`;

  const spokenScene4 = `Paso dos: paga el monto exacto en bolivianos con QR Simple desde cualquier banco, Yape Bolivia o Binance Pay.`;

  const spokenScene5 = isFlash
    ? `Paso tres: manda tu comprobante al WhatsApp ${SPOKEN_WHATSAPP_BO}, antes de que acabe la promo y recibe tu acceso al toque.`
    : `Paso tres: manda tu comprobante al WhatsApp ${SPOKEN_WHATSAPP_BO}, y recibe tu cuenta verificada al toque.`;

  const sceneVoiceScripts = [
    sanitizeAntiAiCopy(spokenScene1),
    sanitizeAntiAiCopy(spokenScene2),
    sanitizeAntiAiCopy(spokenScene3),
    sanitizeAntiAiCopy(spokenScene4),
    sanitizeAntiAiCopy(spokenScene5),
  ];

  const fullVoiceoverScript = sceneVoiceScripts.join(' ');

  const priceSummaryText = plans
    .map((p) => `${p.name}: ${p.priceBs} Bs`)
    .join(' · ');

  const tutorialSteps = [
    {
      stepNumber: 'PASO 1',
      title: 'Elige tu Perfil o Cuenta Completa',
      detail: `Elige ${plans.map((p) => `${p.priceBs} Bs (${p.shortDuration || p.durationLabel})`).join(' · ')} en la tienda web o WhatsApp.`,
    },
    {
      stepNumber: 'PASO 2',
      title: 'Paga en Bs sin recargos ocultos',
      detail: 'Escanea con QR Simple desde cualquier banco, Yape Bolivia o transfiere por Binance Pay.',
    },
    {
      stepNumber: 'PASO 3',
      title: 'Envía comprobante y recibe tu acceso',
      detail: `Manda tu captura al WhatsApp ${productInfo.whatsappDisplay} y te entregamos tu cuenta en minutos.`,
    },
  ];

  const cleanCaption = sanitizeAntiAiCopy(
    `${productInfo.name} en Bolivia (${priceSummaryText}). Cómo pedir sin vueltas: 1) Elige Perfil Individual o Cuenta Completa, 2) Paga por ${productInfo.paymentMethodsText}, 3) Recibe al toque por WhatsApp ${productInfo.whatsappDisplay} #bolivia #gamerecharges #${productInfo.slug.replace(/[^a-z0-9]/gi, '')}`,
    { isCaption: true }
  );

  return {
    title: `${productInfo.name} en Bolivia · Precios y Tutorial de Compra`,
    captionTiktok: cleanCaption,
    voiceoverScript: fullVoiceoverScript,
    sceneVoiceScripts,
    tutorialSteps,
    scenes: [
      {
        sceneType: 'hero',
        tag: '01 · CATÁLOGO OFICIAL BOLIVIA',
        headline: `${productInfo.name} desde ${p1.priceBs} Bs`,
        subheadline: `${productInfo.modalitySummary} · Entrega inmediata con garantía`,
        footerNote: 'Precios finales en Bolivianos · Atención 09:00 a 23:30 BOT',
        spokenText: sceneVoiceScripts[0],
      },
      {
        sceneType: 'pricing',
        tag: '02 · PRECIOS, PERFILES Y DURACIÓN',
        headline: isNetflix ? '1 Perfil o 5 Perfiles (Cuenta Completa)' : 'Planes, Duración y Modalidad',
        subheadline: priceSummaryText,
        footerNote: 'Cada perfil cuenta con su propio PIN privado y soporte garantizado',
        spokenText: sceneVoiceScripts[1],
      },
      {
        sceneType: 'tutorial',
        tag: '03 · MINI TUTORIAL DE COMPRA',
        headline: 'Cómo comprar en 3 pasos simples',
        subheadline: 'Paso 1: Elige tu Perfil o Cuenta Completa en la tienda o por WhatsApp',
        footerNote: 'Sin formularios largos ni esperas complicadas',
        spokenText: sceneVoiceScripts[2],
      },
      {
        sceneType: 'payments',
        tag: '04 · MÉTODOS DE PAGO EN BOLIVIA',
        headline: 'QR Simple · Yape · Binance Pay',
        subheadline: 'Paso 2: Paga desde cualquier banco de Bolivia en Bs o USDT',
        footerNote: '0% recargo adicional · Verificación instantánea en caja',
        spokenText: sceneVoiceScripts[3],
      },
      {
        sceneType: 'contact',
        tag: '05 · ENTREGA INMEDIATA POR WHATSAPP',
        headline: productInfo.whatsappDisplay,
        subheadline: `Paso 3: Envía tu comprobante y recibe tu ${productInfo.name} al toque`,
        footerNote: 'GAMERECHARGES Bolivia · Tienda Oficial Verificada',
        spokenText: sceneVoiceScripts[4],
      },
    ],
  };
}

/**
 * Usa Gemini ('gemini-4-hydrogen') si está configurado para enriquecer los titulares,
 * pero conserva siempre los precios exactos, la distinción 1 Perfil vs Cuenta Completa y el mini tutorial de 3 pasos.
 */
async function generateVideoScriptWithGemini(productInfo, ideaPrompt = '', flashSale = null) {
  const basePlan = buildDeterministicVideoPlan(productInfo, ideaPrompt, flashSale);
  const ai = getGeminiClient();
  if (!ai) {
    return basePlan;
  }

  try {
    const plansSummary = productInfo.plans
      .map((p) => `${p.name} [${p.accountType} · ${p.durationLabel}]: ${p.priceBs} Bs`)
      .join(' | ');
    const isFlash = Boolean(flashSale && Number(flashSale.offerPriceBs) > 0);
    const flashContext = isFlash
      ? `MODO OFERTA RELÁMPAGO / FIN DE SEMANA ACTIVO: Etiqueta="${flashSale.flashBadge || 'Solo por hoy'}", Precio Antes=${flashSale.originalPriceBs || 0} Bs, Precio Oferta=${flashSale.offerPriceBs} Bs. Destaca el ahorro y la urgencia por tiempo limitado con voz natural Roger.`
      : '';

    const prompt = [
      `Producto de la tienda: ${productInfo.name} (slug: ${productInfo.slug})`,
      `Planes exactos (con modalidad Perfil/Cuenta Completa y duración): ${plansSummary}`,
      flashContext,
      `Métodos de pago obligatorios: ${productInfo.paymentMethodsText}`,
      `WhatsApp oficial obligatorio: ${productInfo.whatsappDisplay}`,
      ideaPrompt ? `Prompt del Admin: "${ideaPrompt}"` : '',
      'Redacta 5 frases habladas cortas (una por escena, máximo 80 palabras en total para que dure entre 35 y 48 segundos):',
      'Escena 1: Presentación clara del producto en Bolivia (y si es Oferta Relámpago, menciona la urgencia por tiempo limitado).',
      'Escena 2: Menciona TODOS los precios en bolivianos (si es Oferta Relámpago, contrasta el precio ANTES vs el precio OFERTA en Bs) especificando duración y si es 1 perfil o cuenta completa.',
      'Escena 3: Mini tutorial Paso 1 (cómo elegir el plan o pedir la oferta en la tienda o WhatsApp).',
      'Escena 4: Mini tutorial Paso 2 (cómo pagar con QR Simple, Yape Bolivia o Binance Pay).',
      'Escena 5: Mini tutorial Paso 3 (enviar comprobante al WhatsApp +591 74652185 y recibir al instante).',
    ].filter(Boolean).join('\n');

    const withTimeout = (promise, ms) =>
      Promise.race([
        promise,
        new Promise((_, reject) => setTimeout(() => reject(new Error('Gemini script timeout')), ms)),
      ]);

    const response = await withTimeout(
      ai.models.generateContent({
        model: TEXT_MODEL,
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'Eres el locutor comercial de GAMERECHARGES Bolivia. Habla con claridad, naturalidad y precisión siguiendo anti-ai-web-craft: CERO emojis, CERO rayas largas (—), CERO frases cliché de IA. Especifica siempre si cada precio corresponde a 1 perfil o a cuenta completa (5 perfiles), su duración (mensual o anual), e incluye el pequeño tutorial de compra en 3 pasos.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              captionTiktok: { type: Type.STRING },
              scene1Voice: { type: Type.STRING },
              scene2Voice: { type: Type.STRING },
              scene3Voice: { type: Type.STRING },
              scene4Voice: { type: Type.STRING },
              scene5Voice: { type: Type.STRING },
            },
            required: ['title', 'captionTiktok', 'scene1Voice', 'scene2Voice', 'scene3Voice', 'scene4Voice', 'scene5Voice'],
          },
        },
      }),
      4000
    );

    const parsed = JSON.parse((response.text || '{}').trim());
    const customVoices = [
      sanitizeAntiAiCopy(parsed.scene1Voice || basePlan.sceneVoiceScripts[0]),
      sanitizeAntiAiCopy(parsed.scene2Voice || basePlan.sceneVoiceScripts[1]),
      sanitizeAntiAiCopy(parsed.scene3Voice || basePlan.sceneVoiceScripts[2]),
      sanitizeAntiAiCopy(parsed.scene4Voice || basePlan.sceneVoiceScripts[3]),
      sanitizeAntiAiCopy(parsed.scene5Voice || basePlan.sceneVoiceScripts[4]),
    ];

    const updatedScenes = basePlan.scenes.map((sc, i) => ({
      ...sc,
      spokenText: customVoices[i] || sc.spokenText,
    }));

    return {
      ...basePlan,
      title: sanitizeAntiAiCopy(parsed.title || basePlan.title).slice(0, 75),
      captionTiktok: sanitizeAntiAiCopy(parsed.captionTiktok || basePlan.captionTiktok, {
        isCaption: true,
      }).slice(0, 340),
      sceneVoiceScripts: customVoices,
      voiceoverScript: customVoices.join(' '),
      scenes: updatedScenes,
    };
  } catch (err) {
    console.warn('[AI VIDEO SCRIPT DETERMINISTIC NOTICE]:', err.message);
    return basePlan;
  }
}

/**
 * Parte un texto en fragmentos de <= 170 caracteres respetando signos de puntuación
 * para la síntesis neuronal de voz en español.
 */
function splitSpanishTextIntoSpeechChunks(text, maxLen = 165) {
  const clean = String(text || '')
    .replace(/\+591\s*74652185/g, 'más cinco nueve uno, siete cuatro seis cinco dos uno ocho cinco')
    .replace(/\b4K\b/gi, 'cuatro K')
    .replace(/\bBs\b/g, 'bolivianos')
    .replace(/\bQR\b/g, 'Q R')
    .replace(/\s+/g, ' ')
    .trim();

  if (!clean) return [];
  const rawSentences = clean.split(/(?<=[.!?:;])\s+/);
  const chunks = [];

  for (const sent of rawSentences) {
    if (sent.length <= maxLen) {
      chunks.push(sent);
    } else {
      const subParts = sent.split(/(?<=,)\s+/);
      let current = '';
      for (const sub of subParts) {
        const candidate = current ? `${current} ${sub}` : sub;
        if (candidate.length <= maxLen) {
          current = candidate;
        } else {
          if (current) chunks.push(current);
          if (sub.length <= maxLen) {
            current = sub;
          } else {
            const words = sub.split(/\s+/);
            let wAcc = '';
            for (const w of words) {
              const wCand = wAcc ? `${wAcc} ${w}` : w;
              if (wCand.length <= maxLen) {
                wAcc = wCand;
              } else {
                if (wAcc) chunks.push(wAcc);
                wAcc = w;
              }
            }
            current = wAcc;
          }
        }
      }
      if (current) chunks.push(current);
    }
  }
  return chunks.filter(Boolean);
}

/**
 * Mide la duración exacta en segundos de un archivo WAV de 24kHz mono (o cualquier WAV PCM estándar).
 */
function getWavDurationSeconds(wavFilePath) {
  try {
    const stat = fs.statSync(wavFilePath);
    if (stat.size <= 44) return 4;
    const headerLen = Math.min(stat.size, 512);
    const header = Buffer.alloc(headerLen);
    const fd = fs.openSync(wavFilePath, 'r');
    fs.readSync(fd, header, 0, headerLen, 0);
    fs.closeSync(fd);
    const fmtIdx = header.indexOf(Buffer.from('fmt '), 8);
    const dataIdx = header.indexOf(Buffer.from('data'), 12);
    const byteRate = (fmtIdx >= 0 && fmtIdx + 20 <= headerLen ? header.readUInt32LE(fmtIdx + 16) : header.readUInt32LE(28)) || 48000;
    const pcmStart = dataIdx >= 0 ? dataIdx + 8 : 44;
    const rawDeclared = dataIdx >= 0 && dataIdx + 8 <= headerLen ? header.readUInt32LE(dataIdx + 4) : 0;
    const pcmBytes = rawDeclared > 0 && rawDeclared <= stat.size - pcmStart ? rawDeclared : stat.size - pcmStart;
    const rawDuration = pcmBytes / byteRate;
    if (!Number.isFinite(rawDuration) || rawDuration <= 0.4) return 4;
    return Number(rawDuration.toFixed(2));
  } catch {
    return 4.5;
  }
}

/**
 * Genera una pista WAV de respaldo de duración exacta (solo si no hay red externa).
 */
function createFallbackNarrationWav(targetFilePath, durationSec = 4.5) {
  const sampleRate = 24000;
  const clampedSec = Math.max(2, Math.min(MAX_VIDEO_DURATION_SECONDS, Number(durationSec) || 4.5));
  const numSamples = Math.round(sampleRate * clampedSec);
  const dataSize = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  const chordFreqs = [220, 277.18, 329.63, 440];
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const beatEnv = 0.65 + 0.35 * Math.sin(2 * Math.PI * 1.5 * t);
    const sampleVal =
      (Math.sin(2 * Math.PI * chordFreqs[0] * t) * 0.35 +
        Math.sin(2 * Math.PI * chordFreqs[1] * t) * 0.25 +
        Math.sin(2 * Math.PI * chordFreqs[2] * t) * 0.2 +
        Math.sin(2 * Math.PI * chordFreqs[3] * t) * 0.1) *
      beatEnv *
      2200;
    buffer.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(sampleVal))), 44 + i * 2);
  }

  fs.writeFileSync(targetFilePath, buffer);
  return { durationSeconds: clampedSec, voiceEngine: 'synth-ambient-fallback' };
}

/**
 * Mezcla una base musical suave de estudio (al 6% de volumen) debajo de la voz hablada (100% clara y normalizada)
 * para que el video tenga acabado profesional de TikTok/Reels pero la voz se escuche con total nitidez.
 */
function mixSubtleBackgroundBedIntoVoiceWav(voiceWavPath) {
  try {
    const stat = fs.statSync(voiceWavPath);
    if (stat.size <= 80) return;
    const buf = fs.readFileSync(voiceWavPath);
    const fmtIdx = buf.indexOf(Buffer.from('fmt '), 8);
    const dataIdx = buf.indexOf(Buffer.from('data'), 12);
    if (dataIdx < 0 || dataIdx + 8 >= buf.length) return;

    const sampleRate = (fmtIdx >= 0 && fmtIdx + 16 <= buf.length ? buf.readUInt32LE(fmtIdx + 12) : buf.readUInt32LE(24)) || 24000;
    const pcmStart = dataIdx + 8;
    const declaredDataBytes = buf.readUInt32LE(dataIdx + 4);
    const availableBytes =
      declaredDataBytes > 0 && declaredDataBytes <= buf.length - pcmStart
        ? declaredDataBytes
        : buf.length - pcmStart;
    const totalSamples = Math.floor(availableBytes / 2);

    const freqs = [196.0, 246.94, 293.66, 392.0]; // Sol Mayor cálido
    for (let i = 0; i < totalSamples; i++) {
      const offset = pcmStart + i * 2;
      const voiceSample = buf.readInt16LE(offset);
      const t = i / sampleRate;
      const pulse = 0.55 + 0.45 * Math.sin(2 * Math.PI * 1.8 * t);
      const bedSample =
        (Math.sin(2 * Math.PI * freqs[0] * t) * 0.35 +
          Math.sin(2 * Math.PI * freqs[1] * t) * 0.25 +
          Math.sin(2 * Math.PI * freqs[2] * t) * 0.2 +
          Math.sin(2 * Math.PI * freqs[3] * t) * 0.1) *
        pulse *
        480; // Volumen muy sutil (~5%) para que la voz hablada domine con claridad total
      const mixed = Math.max(-32767, Math.min(32767, Math.round(voiceSample * 1.08 + bedSample)));
      buf.writeInt16LE(mixed, offset);
    }
    fs.writeFileSync(voiceWavPath, buf);
  } catch {}
}

const ATTACHED_ROGER_MP3_PATH = path.join(
  __dirname,
  '..',
  'public',
  'assets',
  'aistudio',
  'ElevenLabs_2026-11-28T21_44_51_Roger_-_Laid-Back__Casual__Resonant_pre_s50_sim75_v4_aeadf9cc.mp3'
);

/**
 * Sintetiza una frase en voz hablada en español claro con estilo masculino resonante "Roger - Laid-Back, Casual, Resonant":
 * 1) ElevenLabs Multilingual v2 con el voice_id oficial de Roger ('CwhRBWXzGAHq8TQ4Fs17', s50, sim75) si hay ELEVENLABS_API_KEY.
 * 2) Voz Masculina Neuronal Latinoamericana (es_mx_002 / es_002) con timbre grave, cálido y natural sin requerir API key.
 * 3) Respaldo Google Neural Spanish Speech con ajuste de formantes masculinos.
 */
async function synthesizeSinglePhraseToMp3Buffer(text, voiceName = 'Roger', settings = {}) {
  const elevenKey =
    (settings && settings.elevenLabsApiKey) ||
    process.env.ELEVENLABS_API_KEY ||
    '';

  if (elevenKey && String(elevenKey).trim().length > 10) {
    try {
      // Roger ('CwhRBWXzGAHq8TQ4Fs17') es la voz principal pedida por el admin (Laid-Back, Casual, Resonant, s50, sim75)
      const voiceMap = {
        Roger: 'CwhRBWXzGAHq8TQ4Fs17', // Roger - Laid-Back, Casual, Resonant
        Roger_Sample: 'CwhRBWXzGAHq8TQ4Fs17',
        Puck: 'CwhRBWXzGAHq8TQ4Fs17', // Roger por defecto
        Charon: 'ErXwobaYiN019PkySvjV', // Antoni
        Fenrir: 'VR6AewLTigWG4xSOukaG', // Arnold
        Kore: '21m00Tcm4TlvDq8ikWAM', // Rachel
        Zephyr: 'EXAVITQu4vr4xnSDxMaL', // Bella
      };
      const voiceId = voiceMap[voiceName] || voiceMap.Roger;
      const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
        method: 'POST',
        headers: {
          'xi-api-key': String(elevenKey).trim(),
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
        },
        body: JSON.stringify({
          text,
          model_id: 'eleven_multilingual_v2',
          voice_settings: {
            stability: 0.5,
            similarity_boost: 0.75,
          },
        }),
      });
      if (res.ok) {
        const arr = await res.arrayBuffer();
        if (arr.byteLength > 500) {
          return {
            buffer: Buffer.from(arr),
            engine: `ElevenLabs Roger · Laid-Back Casual Resonant (${voiceName})`,
            isMaleNeural: true,
          };
        }
      }
    } catch (e) {
      console.warn('[ELEVENLABS TTS NOTICE]:', e.message);
    }
  }

  const chunks = splitSpanishTextIntoSpeechChunks(text, 260);
  const preferFemale = voiceName === 'Kore' || voiceName === 'Zephyr';

  // Motor Neuronal Masculino Latinoamericano (voz cálida, casual y resonante estilo Roger para TikTok/Reels)
  if (!preferFemale) {
    try {
      const tiktokVoice = voiceName === 'Charon' ? 'es_002' : 'es_mx_002';
      const neuralBuffers = [];
      for (const chunk of chunks) {
        const res = await fetch('https://tiktok-tts.weilnet.workers.dev/api/generation', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: chunk,
            voice: tiktokVoice,
          }),
        });
        if (res.ok) {
          const json = await res.json();
          if (json && json.data) {
            const buf = Buffer.from(json.data, 'base64');
            if (buf.length > 300) {
              neuralBuffers.push(buf);
            }
          }
        }
      }
      if (neuralBuffers.length === chunks.length && neuralBuffers.length > 0) {
        return {
          buffer: Buffer.concat(neuralBuffers),
          engine: `Voz IA Roger · Masculina Resonante Casual (${tiktokVoice})`,
          isMaleNeural: true,
        };
      }
    } catch (e) {
      console.warn('[MALE NEURAL TTS NOTICE]:', e.message);
    }
  }

  // Respaldo Neural Español Latino
  const localeMap = {
    Roger: 'es-US',
    Roger_Sample: 'es-US',
    Puck: 'es-US',
    Kore: 'es-419',
    Charon: 'es-MX',
    Zephyr: 'es-ES',
    Fenrir: 'es-US',
  };
  const tl = localeMap[voiceName] || 'es-US';
  const buffers = [];

  for (const chunk of chunks) {
    const url =
      `https://translate.google.com/translate_tts?ie=UTF-8&tl=${encodeURIComponent(tl)}&client=tw-ob&q=` +
      encodeURIComponent(chunk);
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
    });
    if (res.ok) {
      const arr = await res.arrayBuffer();
      if (arr.byteLength > 200) {
        buffers.push(Buffer.from(arr));
      }
    }
  }

  if (buffers.length > 0) {
    return {
      buffer: Buffer.concat(buffers),
      engine: `Voz IA Español Claro (${tl} · ${voiceName})`,
      isMaleNeural: false,
    };
  }

  throw new Error('No se pudo obtener stream de voz.');
}

/**
 * Sintetiza las 5 escenas de voz por separado para que cada escena visual dure exactamente
 * lo que tarda la voz IA estilo Roger en explicarla, y garantiza que la suma total esté entre 35 y 50 segundos.
 * Si voiceName === 'Roger_Sample' y existe el audio original de ElevenLabs Roger adjunto, lo integra en las primeras escenas
 * y completa el tutorial paso a paso de la tienda con voz masculina resonante.
 */
async function synthesizeScenesVoiceover({
  sceneVoiceScripts = [],
  outputWavPath,
  voiceName = 'Roger',
  settings = {},
  tempDir,
}) {
  const scripts = Array.isArray(sceneVoiceScripts) && sceneVoiceScripts.length > 0
    ? sceneVoiceScripts
    : ['Adquiere tu cuenta en Game Recharges Bolivia.'];

  const rawSceneWavs = [];
  let detectedEngine = `Voz IA Roger · Masculina Resonante (${voiceName || 'Roger'})`;
  const useAttachedRogerIntro =
    voiceName === 'Roger_Sample' && fs.existsSync(ATTACHED_ROGER_MP3_PATH);

  try {
    for (let i = 0; i < scripts.length; i++) {
      const phrase = scripts[i];
      const mp3Path = path.join(tempDir, `voice_raw_${i}.mp3`);
      const wavPath = path.join(tempDir, `voice_scene_${i}.wav`);

      const scenePercent = Math.min(75, 22 + Math.round(((i + 1) / scripts.length) * 50));
      const remainingVoiceSec = Math.max(4, Math.round((scripts.length - i) * 2.4 + 4));
      updateVideoGenerationProgress({
        active: true,
        percent: scenePercent,
        stageLabel: `Sintetizando Voz IA Roger (Resonante Casual) · Escena ${i + 1} de ${scripts.length}`,
        etaSeconds: remainingVoiceSec,
      });

      // Si el admin eligió la pista adjunta de ElevenLabs Roger, usamos la primera mitad en Escena 1 y la segunda mitad en Escena 2
      if (useAttachedRogerIntro && (i === 0 || i === 1)) {
        const sliceArgs =
          i === 0
            ? ['-ss', '0', '-t', '11.8']
            : ['-ss', '11.8', '-t', '11.9'];
        execFileSync('ffmpeg', [
          '-y',
          '-loglevel',
          'error',
          ...sliceArgs,
          '-i',
          ATTACHED_ROGER_MP3_PATH,
          '-af',
          'equalizer=f=125:width_type=o:width=1.4:g=2.5,volume=1.55,apad=pad_dur=0.35',
          '-ar',
          '24000',
          '-ac',
          '1',
          wavPath,
        ]);
        detectedEngine = 'ElevenLabs Roger Original Adjunto (s50 · sim75) + Tutorial Tienda';
        rawSceneWavs.push(wavPath);
        continue;
      }

      const { buffer, engine, isMaleNeural } = await synthesizeSinglePhraseToMp3Buffer(
        phrase,
        voiceName || 'Roger',
        settings
      );
      if (!useAttachedRogerIntro) {
        detectedEngine = engine;
      }
      fs.writeFileSync(mp3Path, buffer);

      // Masterización estilo "Roger - Laid-Back, Casual, Resonant" (cuerpo cálido en 125Hz + presencia de estudio en 3.4kHz)
      const preferFemale = voiceName === 'Kore' || voiceName === 'Zephyr';
      const audioFilter = isMaleNeural
        ? 'silenceremove=start_periods=1:start_silence=0.04:start_threshold=-45dB,atempo=0.97,equalizer=f=125:width_type=o:width=1.4:g=3.4,equalizer=f=3400:width_type=o:width=1.8:g=2.2,volume=1.65,apad=pad_dur=0.38'
        : preferFemale
          ? 'silenceremove=start_periods=1:start_silence=0.05:start_threshold=-45dB,atempo=1.02,volume=1.55,apad=pad_dur=0.35'
          : 'silenceremove=start_periods=1:start_silence=0.05:start_threshold=-45dB,asetrate=24000*0.86,aresample=24000,atempo=1.14,equalizer=f=125:width_type=o:width=1.4:g=3.2,volume=1.65,apad=pad_dur=0.35';

      execFileSync('ffmpeg', [
        '-y',
        '-loglevel',
        'error',
        '-i',
        mp3Path,
        '-af',
        audioFilter,
        '-ar',
        '24000',
        '-ac',
        '1',
        wavPath,
      ]);

      rawSceneWavs.push(wavPath);
    }

    // Medir duración de cada escena
    let sceneDurations = rawSceneWavs.map((w) => getWavDurationSeconds(w));
    let totalRawDuration = sceneDurations.reduce((acc, d) => acc + d, 0);

    // Garantizar que la locución completa esté siempre dentro del rango oficial de 35 a 50 segundos (objetivo ~39-46s)
    if (totalRawDuration > 48.5 || totalRawDuration < 35.5) {
      const targetSec = totalRawDuration > 48.5 ? 45.0 : 39.5;
      const tempoFactor = Math.max(0.82, Math.min(1.42, Number((totalRawDuration / targetSec).toFixed(2))));
      for (let i = 0; i < rawSceneWavs.length; i++) {
        const adjWav = path.join(tempDir, `voice_adj_${i}.wav`);
        execFileSync('ffmpeg', [
          '-y',
          '-loglevel',
          'error',
          '-i',
          rawSceneWavs[i],
          '-af',
          `atempo=${tempoFactor}`,
          '-ar',
          '24000',
          '-ac',
          '1',
          adjWav,
        ]);
        rawSceneWavs[i] = adjWav;
      }
      sceneDurations = rawSceneWavs.map((w) => getWavDurationSeconds(w));
      totalRawDuration = sceneDurations.reduce((acc, d) => acc + d, 0);
    }

    // Unir los WAV de todas las escenas en el archivo WAV maestro
    const concatAudioTxt = path.join(tempDir, 'audio_concat.txt');
    fs.writeFileSync(
      concatAudioTxt,
      rawSceneWavs.map((w) => `file '${w}'`).join('\n'),
      'utf-8'
    );

    execFileSync('ffmpeg', [
      '-y',
      '-loglevel',
      'error',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      concatAudioTxt,
      '-ar',
      '24000',
      '-ac',
      '1',
      outputWavPath,
    ]);

    // Añadir cama musical sutil de estudio debajo de la voz clara
    mixSubtleBackgroundBedIntoVoiceWav(outputWavPath);

    // Preservar duración exacta de la voz Roger (<= 53.5s) para que el video termine exactamente 1.2s después (< 55s)
    const exactAudioSec = Number(Math.min(53.5, Math.max(4, totalRawDuration)).toFixed(2));
    return {
      ok: true,
      durationSeconds: exactAudioSec,
      sceneDurations,
      voiceEngine: detectedEngine,
    };
  } catch (err) {
    console.warn('[VOICE SYNTHESIS FALLBACK NOTICE]:', err.message);
    const fallbackPerScene = 7.6;
    const sceneDurations = scripts.map(() => fallbackPerScene);
    const totalSec = Math.min(
      MAX_VIDEO_DURATION_SECONDS,
      Math.max(MIN_VIDEO_DURATION_SECONDS, Math.round(scripts.length * fallbackPerScene))
    );
    createFallbackNarrationWav(outputWavPath, totalSec);
    return {
      ok: false,
      durationSeconds: totalSec,
      sceneDurations,
      voiceEngine: 'synth-ambient-fallback',
    };
  }
}

/**
 * Compatibilidad con llamadas directas a synthesizeVoiceWithGeminiTts
 */
async function synthesizeVoiceWithGeminiTts(voiceoverScript, outputWavPath, voiceName = 'Roger') {
  const tempDir = fs.mkdtempSync(path.join('/tmp', 'gr-tts-'));
  try {
    const res = await synthesizeScenesVoiceover({
      sceneVoiceScripts: [voiceoverScript],
      outputWavPath,
      voiceName,
      tempDir,
    });
    return {
      durationSeconds: res.durationSeconds,
      voiceEngine: res.voiceEngine,
    };
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {}
  }
}

/**
 * Parte un texto largo en líneas equilibradas para renderizar en SVG sin cortar palabras prematuramente
 */
function wrapTextLines(text, maxCharsPerLine = 32, maxLines = 3) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const candidate = current ? `${current} ${w}` : w;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (lines.length < maxLines - 1) {
        if (current) lines.push(current);
        current = w;
      } else {
        // Estamos en la última línea permitida: acumular el resto y truncar limpiamente solo si supera el límite
        const rest = [current, ...words.slice(i)].filter(Boolean).join(' ');
        current = rest.length > maxCharsPerLine + 4 ? rest.slice(0, maxCharsPerLine + 2).trim() + '…' : rest;
        break;
      }
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines.slice(0, maxLines);
}

/**
 * Carga la imagen real del producto desde /public/... como Data URI base64 para incrustarla en cada frame SVG.
 */
function loadProductImageDataUri(imagePathRel) {
  try {
    const cleanRel = String(imagePathRel || '/images/games/netflix.jpg').replace(/^\/+/, '');
    const absPath = path.join(__dirname, '..', 'public', cleanRel);
    if (!fs.existsSync(absPath)) return null;
    const ext = path.extname(absPath).toLowerCase();
    if (ext === '.svg') {
      const b64 = fs.readFileSync(absPath).toString('base64');
      return `data:image/svg+xml;base64,${b64}`;
    }
    const mime = ext === '.png' ? 'image/png' : 'image/jpeg';
    const b64 = fs.readFileSync(absPath).toString('base64');
    return `data:${mime};base64,${b64}`;
  } catch {
    return null;
  }
}

let cachedReferenceAssets = null;

function getReferencePosterAssets() {
  if (cachedReferenceAssets) return cachedReferenceAssets;
  cachedReferenceAssets = {
    netflixPedestalUri: loadProductImageDataUri('/assets/aistudio/ref_n_pedestal.jpg'),
    netflixDevicesUri: loadProductImageDataUri('/assets/aistudio/ref_netflix_devices.jpg'),
    cinemaStripUri: loadProductImageDataUri('/assets/aistudio/ref_cinema_strip.jpg'),
  };
  return cachedReferenceAssets;
}

/**
 * Define la paleta neón oscura ("Neon Cinema Bento Poster") adaptada a Netflix y a cualquier otro producto de la tienda,
 * siguiendo el estilo exacto de la imagen de referencia enviada por el admin.
 */
function getBrandNeonTheme(productInfo = {}, dynamicDesign = null) {
  const slug = String(productInfo.slug || '').toLowerCase();
  const rawName = String(productInfo.name || 'Netflix Premium').trim();

  const applyDynamicPalette = (baseTheme) => {
    if (!dynamicDesign || !dynamicDesign.colores_hex) {
      return {
        ...baseTheme,
        bgHex: '#040204',
        highlightHex: '#FACC15',
        paletteKey: 'BRAND_DEFAULT',
        layoutKey: 'BENTO_CLASICO_VERTICAL',
      };
    }
    const c = dynamicDesign.colores_hex;
    return {
      ...baseTheme,
      bgHex: c.fondo || '#070B14',
      cardFill: c.tarjetas || baseTheme.cardFill,
      glowBg: c.tarjetas || baseTheme.glowBg,
      primary: c.acento_primario || baseTheme.primary,
      bright: c.acento_secundario || c.acento_primario || baseTheme.bright,
      soft: c.texto_destacado || baseTheme.soft,
      highlightHex: c.texto_destacado || '#FACC15',
      paletteKey: dynamicDesign.tema_color_seleccionado || 'CYAN_CYBER',
      layoutKey: dynamicDesign.layout_bento_seleccionado || 'BENTO_CLASICO_VERTICAL',
    };
  };

  if (slug.includes('netflix')) {
    return applyDynamicPalette({
      brandWord: 'Netflix',
      subWord: 'Premium !',
      pillText: 'STREAM EN 4K · MIRA CON ESTILO',
      monogram: 'N',
      primary: '#e50914',
      bright: '#ff1e27',
      soft: '#ff9ea2',
      glowBg: '#1c0305',
      cardFill: '#080304',
      useNetflixAssets: true,
      features: [
        'Premium 4K Ultra HD + HDR',
        'Perfil con PIN privado (Lock)',
        'Renueva cada mes o año',
        'Garantía oficial en Bolivia',
      ],
    });
  }

  if (slug.includes('spotify')) {
    return applyDynamicPalette({
      brandWord: 'Spotify',
      subWord: 'Premium !',
      pillText: 'MÚSICA SIN ANUNCIOS · AUDIO HD',
      monogram: 'S',
      primary: '#1db954',
      bright: '#1ed760',
      soft: '#86efac',
      glowBg: '#03190b',
      cardFill: '#030a05',
      useNetflixAssets: false,
      features: [
        'Audio 320kbps sin anuncios',
        'Descargas offline ilimitadas',
        'En tu correo o cuenta nueva',
        'Garantía real todo tu plan',
      ],
    });
  }

  if (slug.includes('youtube')) {
    return applyDynamicPalette({
      brandWord: 'YouTube',
      subWord: 'Premium !',
      pillText: 'CERO ANUNCIOS · YOUTUBE MUSIC',
      monogram: 'YT',
      primary: '#e11d48',
      bright: '#ff1f4b',
      soft: '#fda4af',
      glowBg: '#1b0308',
      cardFill: '#090305',
      useNetflixAssets: false,
      features: [
        'Cero anuncios en videos',
        'Reproducción en 2do plano',
        'Incluye YouTube Music Pro',
        'Renovable con garantía real',
      ],
    });
  }

  if (slug.includes('disney') || slug.includes('max') || slug.includes('prime')) {
    const words = rawName.split(/\s+/);
    return applyDynamicPalette({
      brandWord: words[0] || 'Streaming',
      subWord: `${words.slice(1).join(' ') || 'Premium'} !`,
      pillText: 'CINE Y SERIES 4K · SIN CORTES',
      monogram: (words[0] || 'S').slice(0, 2).toUpperCase(),
      primary: '#0284c7',
      bright: '#38bdf8',
      soft: '#bae6fd',
      glowBg: '#031320',
      cardFill: '#03080e',
      useNetflixAssets: false,
      features: [
        'Calidad 4K Ultra HD + HDR',
        'Perfil propio con PIN privado',
        'Compatible con Smart TV y Cel',
        'Soporte y garantía en Bolivia',
      ],
    });
  }

  if (slug.includes('canva') || slug.includes('capcut') || productInfo.section === 'software') {
    const words = rawName.split(/\s+/);
    return applyDynamicPalette({
      brandWord: words[0] || 'Creative',
      subWord: `${words.slice(1, 3).join(' ') || 'Pro'} !`,
      pillText: 'SUITE CREATIVA PRO · 100% OFICIAL',
      monogram: (words[0] || 'C').slice(0, 2).toUpperCase(),
      primary: '#9333ea',
      bright: '#c084fc',
      soft: '#e9d5ff',
      glowBg: '#140422',
      cardFill: '#07030c',
      useNetflixAssets: false,
      features: [
        'Funciones Pro desbloqueadas',
        'Exportación 4K sin marca',
        'Activación directa a tu cuenta',
        'Garantía durante todo el año',
      ],
    });
  }

  // Juegos (Free Fire, Roblox, etc.) o cualquier otro producto del catálogo
  const words = rawName.split(/\s+/);
  return applyDynamicPalette({
    brandWord: words.slice(0, 2).join(' ') || rawName.slice(0, 12),
    subWord: 'Oficial !',
    pillText: 'RECARGA Y ENTREGA AL INSTANTE',
    monogram: (words[0] || 'GR').slice(0, 2).toUpperCase(),
    primary: '#ea580c',
    bright: '#fb923c',
    soft: '#fed7aa',
    glowBg: '#1c0c02',
    cardFill: '#090502',
    useNetflixAssets: false,
    features: [
      'Acreditación rápida en minutos',
      'Precios directos en Bolivianos',
      'Bono oficial verificado',
      '100% seguro con comprobante',
    ],
  });
}

/**
 * Construye un frame vertical 720x1280 (9:16 HD) 100% vectorial y animado delegando a videoMotionRenderer:
 * - Cero cuadros negros con la letra "S" y cero imágenes externas con fallo CORS.
 * - Modalidad dinámica desde `producto.etiqueta_modalidad_general` + insignia "100% ORIGINAL".
 * - Animación por escena (Zoom cabecera + partículas, foco Precios 1.04 + 45% dimming, 3 Pasos cada 3s,
 *   brillo deslizante en Pagos Bolivia, pulso + notificación en botón WhatsApp).
 * - Subtítulos dinámicos centrados tipo TikTok (sin bloque fijo "MIRA MÁS. PAGA MENOS.").
 * - Rotación automática de las 6 paletas HEX (`diseno_visual_dinamico.colores_hex`).
 */
function buildSceneSvgFrame({
  sceneIndex = 0,
  totalScenes = 5,
  scene = {},
  productInfo = {},
  subtitleSnippet = '',
  tutorialSteps = [],
  subFrameIndex = 0,
  dynamicDesign = null,
  tSec = null,
  totalDurationSec = 48,
  timedSubtitles = null,
}) {
  const defaultSceneTimes = [3.5, 14.0, 26.0, 38.0, 45.5];
  const resolvedT =
    typeof tSec === 'number' && !Number.isNaN(tSec)
      ? tSec
      : (defaultSceneTimes[sceneIndex] || 3.5) + subFrameIndex * 1.5;
  const resolvedTotal = Math.min(54.8, Math.max(10, Number(totalDurationSec) || 48));
  const scriptForSubs =
    subtitleSnippet ||
    (scene && scene.spokenText) ||
    `${productInfo.name || 'Producto'} oficial en Bolivia con entrega en 5 minutos por WhatsApp.`;
  const subs =
    Array.isArray(timedSubtitles) && timedSubtitles.length > 0
      ? timedSubtitles
      : buildTimedTikTokSubtitles(scriptForSubs, resolvedTotal - 1.2).map((chunk) => ({
          ...chunk,
          startSec: Math.max(0, resolvedT - 0.5),
          endSec: resolvedT + 3.0,
        }));

  return renderAnimatedVideoSvgFrame({
    tSec: resolvedT,
    totalDurationSec: resolvedTotal,
    productInfo: {
      ...productInfo,
      etiqueta_modalidad_general: resolveGeneralModalityLabel(productInfo),
    },
    tutorialSteps,
    timedSubtitles: subs,
    dynamicDesign,
  });
}

/**
 * Renderiza el video MP4 9:16 (720x1280) con animación continua cuadro a cuadro (8 fps vectoriales -> 24 fps H.264)
 * en una sola pasada de FFmpeg + audio WAV de voz Roger + 1.2s exactos de cierre silencioso (estrictamente < 55s).
 */
function renderMp4WithFfmpeg({
  scenes = [],
  productInfo = {},
  tutorialSteps = [],
  voiceoverScript = '',
  wavPath,
  audioDurationSec,
  outputMp4Path,
  dynamicDesign = null,
}) {
  const cleanAudioSec = Number(Math.min(53.5, Math.max(4, Number(audioDurationSec) || 42)).toFixed(2));
  const totalDuration = computeExactVideoDuration(cleanAudioSec);
  const ANIM_FPS = 8;
  const totalFrames = Math.max(ANIM_FPS * 4, Math.ceil(totalDuration * ANIM_FPS));

  const enrichedProduct = {
    ...productInfo,
    etiqueta_modalidad_general: resolveGeneralModalityLabel(productInfo),
  };

  const fullScript =
    String(voiceoverScript || '').trim() ||
    (Array.isArray(scenes) ? scenes.map((s) => s.spokenText || '').join(' ').trim() : '');
  const timedSubtitles = buildTimedTikTokSubtitles(fullScript, cleanAudioSec);

  const tempDir = fs.mkdtempSync(path.join('/tmp', 'gr-video-anim-'));

  try {
    for (let f = 0; f < totalFrames; f++) {
      const tSec = Number((f / ANIM_FPS).toFixed(3));
      const svgContent = renderAnimatedVideoSvgFrame({
        tSec,
        totalDurationSec: totalDuration,
        productInfo: enrichedProduct,
        tutorialSteps,
        timedSubtitles,
        dynamicDesign,
      });
      const frameFile = path.join(tempDir, `frame_${String(f).padStart(4, '0')}.svg`);
      fs.writeFileSync(frameFile, svgContent, 'utf-8');
    }

    execFileSync('ffmpeg', [
      '-y',
      '-loglevel',
      'error',
      '-framerate',
      String(ANIM_FPS),
      '-i',
      path.join(tempDir, 'frame_%04d.svg'),
      '-i',
      wavPath,
      '-filter_complex',
      '[1:a]apad=pad_dur=1.2[aout]',
      '-map',
      '0:v',
      '-map',
      '[aout]',
      '-t',
      String(totalDuration),
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-r',
      '24',
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      '-movflags',
      '+faststart',
      outputMp4Path,
    ]);

    return {
      ok: true,
      durationSeconds: totalDuration,
      audioDurationSeconds: cleanAudioSec,
      totalFramesRendered: totalFrames,
      timedSubtitles,
    };
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {}
  }
}

/**
 * Envía el video MP4 generado al Webhook de Discord diciendo:
 * "Generación automática de videos para TikTok e Instagram del producto <Nombre>"
 * y adjuntando el archivo .mp4 directamente.
 */
async function sendGeneratedVideoToDiscord(videoRecord, settings = {}) {
  const targetUrl =
    (settings && settings.discordWebhookUrl) ||
    process.env.DISCORD_WEBHOOK_URL ||
    DEFAULT_DISCORD_WEBHOOK_URL;

  if (!targetUrl || !String(targetUrl).trim().startsWith('http')) {
    return { sent: false, reason: 'Sin URL de Webhook Discord' };
  }

  const exactHeadline = `Generación automática de videos para TikTok e Instagram del producto ${videoRecord.productName}`;

  const embedObj = {
    title: `🎬 Video vertical 9:16 con Voz IA + Tutorial · ${videoRecord.productName}`,
    description: `${exactHeadline}\n\n**Guion de Voz IA (${videoRecord.durationSeconds}s):**\n> ${videoRecord.voiceoverScript}`,
    color: 0xf59e0b,
    fields: [
      {
        name: 'Producto y Modalidad',
        value: `**${videoRecord.productName}** (${videoRecord.modalitySummary || 'Perfiles y Cuenta Completa'})`,
        inline: true,
      },
      {
        name: 'Precios, Duración y Perfiles',
        value:
          (videoRecord.plans || [])
            .map((p) => `${p.name} [${p.accountType || 'Perfil'}]: **${p.priceBs} Bs**`)
            .join('\n') || '-',
        inline: true,
      },
      {
        name: 'Duración y Motor de Voz IA',
        value: `${videoRecord.durationSeconds}s · MP4 9:16 (${videoRecord.voiceEngine || 'Voz IA Español'})`,
        inline: true,
      },
      {
        name: 'Tutorial de Compra + Pagos + Contacto',
        value: `3 Pasos de Compra · QR Simple · Yape Bolivia · Binance Pay · WhatsApp **${videoRecord.whatsappDisplay}**`,
        inline: false,
      },
      {
        name: 'Descripción sugerida para TikTok / Instagram',
        value: `\`${videoRecord.captionTiktok || videoRecord.title}\``,
        inline: false,
      },
    ],
    timestamp: new Date().toISOString(),
    footer: {
      text: `GAMERECHARGES Bolivia · Estudio de Videos IA (${videoRecord.triggerType === 'auto-daily' ? 'Automático Diario' : 'Creado en Admin'})`,
    },
  };

  const payload = {
    username: '🎬 Estudio TikTok & Reels · GAMERECHARGES',
    content: `🎬 **${exactHeadline}** (${videoRecord.durationSeconds}s · Voz IA + Tutorial de Compra + Precios en Bs + QR/Yape/Binance + WhatsApp ${videoRecord.whatsappDisplay}). El archivo MP4 va adjunto abajo:`,
    embeds: [embedObj],
  };

  try {
    const absMp4Path = path.join(__dirname, '..', 'public', videoRecord.videoUrl.replace(/^\/+/, ''));
    if (fs.existsSync(absMp4Path) && typeof FormData !== 'undefined' && typeof Blob !== 'undefined') {
      const mp4Buffer = fs.readFileSync(absMp4Path);
      const form = new FormData();
      form.append('payload_json', JSON.stringify(payload));
      form.append(
        'files[0]',
        new Blob([mp4Buffer], { type: 'video/mp4' }),
        path.basename(absMp4Path)
      );
      const res = await fetch(String(targetUrl).trim(), {
        method: 'POST',
        body: form,
      });
      if (res.ok) {
        return { sent: true, attachedMp4: true };
      }
    }

    const resJson = await fetch(String(targetUrl).trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return { sent: resJson.ok, attachedMp4: false };
  } catch (err) {
    console.warn('[AI VIDEO DISCORD SEND NOTICE]:', err.message);
    return { sent: false, reason: err.message };
  }
}

/**
 * Envía el video MP4 adjunto por correo a zjosejhoel@gmail.com con el asunto:
 * "Generación automática de videos para TikTok e Instagram del producto <Nombre>"
 */
async function sendGeneratedVideoByEmail(videoRecord, settings = {}) {
  const recipient = (settings && settings.videoNotificationEmail) || TARGET_ADMIN_EMAIL;
  const subject = `Generación automática de videos para TikTok e Instagram del producto ${videoRecord.productName}`;
  const absMp4Path = path.join(__dirname, '..', 'public', videoRecord.videoUrl.replace(/^\/+/, ''));

  const smtpHost = (settings && settings.smtpHost) || process.env.SMTP_HOST || 'smtp.gmail.com';
  const smtpPort = Number((settings && settings.smtpPort) || process.env.SMTP_PORT || 465);
  const smtpUser = (settings && settings.smtpUser) || process.env.SMTP_USER || TARGET_ADMIN_EMAIL;
  const smtpPass = (settings && settings.smtpPass) || process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD || '';

  const htmlBody = `
    <div style="font-family:system-ui,-apple-system,sans-serif;max-width:600px;margin:0 auto;padding:20px;background:#0b0f17;color:#f8fafc;border-radius:16px;border:1px solid #1e293b;">
      <p style="color:#fbbf24;font-size:12px;text-transform:uppercase;letter-spacing:0.08em;margin:0 0 6px 0;">GAMERECHARGES BOLIVIA · ESTUDIO DE VIDEOS IA</p>
      <h2 style="margin:0 0 12px 0;font-size:20px;color:#ffffff;">${escapeXml(subject)}</h2>
      <p style="font-size:14px;color:#cbd5e1;line-height:1.5;">
        Se generó el video vertical (9:16, <strong>${videoRecord.durationSeconds} segundos</strong>) con voz IA clara en español, precios verificados, distinción de perfil o cuenta completa, mini tutorial de compra en 3 pasos, métodos de pago y WhatsApp oficial.
      </p>
      <div style="background:#111827;padding:14px;border-radius:12px;border:1px solid #334155;margin:14px 0;">
        <p style="margin:0 0 6px 0;font-size:13px;color:#fbbf24;"><strong>Planes, Duración y Modalidad en el video:</strong></p>
        <ul style="margin:0;padding-left:18px;font-size:13px;color:#e2e8f0;">
          ${(videoRecord.plans || [])
            .map(
              (p) =>
                `<li>${escapeXml(p.name)} (<em>${escapeXml(p.accountType || 'Perfil')} · ${escapeXml(
                  p.durationLabel || ''
                )}</em>): <strong>${p.priceBs} Bs</strong></li>`
            )
            .join('')}
        </ul>
        <p style="margin:10px 0 0 0;font-size:13px;color:#34d399;">
          <strong>Pagos y Contacto:</strong> QR Simple · Yape Bolivia · Binance Pay · WhatsApp ${escapeXml(videoRecord.whatsappDisplay)}
        </p>
      </div>
      <p style="font-size:13px;color:#94a3b8;margin:10px 0;">
        <strong>Locución IA (${escapeXml(videoRecord.voiceEngine || 'Voz IA')}):</strong> "${escapeXml(videoRecord.voiceoverScript)}"
      </p>
      <p style="font-size:13px;color:#94a3b8;margin:10px 0;">
        <strong>Texto listo para TikTok / Instagram:</strong><br/>
        <code style="color:#f8fafc;">${escapeXml(videoRecord.captionTiktok)}</code>
      </p>
    </div>
  `;

  if (!smtpPass) {
    return {
      sent: false,
      recipient,
      subject,
      reason: 'Guardado en bandeja del Admin y enviado a Discord (configura Clave de Aplicación Gmail en el estudio para envío SMTP directo).',
    };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
    });

    const attachments = fs.existsSync(absMp4Path)
      ? [
          {
            filename: `${videoRecord.productSlug}-tiktok-reel.mp4`,
            path: absMp4Path,
            contentType: 'video/mp4',
          },
        ]
      : [];

    await transporter.sendMail({
      from: `"GAMERECHARGES Videos IA" <${smtpUser}>`,
      to: recipient,
      subject,
      html: htmlBody,
      attachments,
    });

    return {
      sent: true,
      recipient,
      subject,
    };
  } catch (err) {
    console.warn('[AI VIDEO EMAIL SEND NOTICE]:', err.message);
    return {
      sent: false,
      recipient,
      subject,
      reason: `Error SMTP: ${err.message}`,
    };
  }
}

/**
 * Envía el mensaje de CONSULTA DIARIA (sin generar ni adjuntar el video todavía) preguntando:
 * "¿Quieres crear un video automáticamente o deseas crearlo tú con un prompt?"
 */
async function sendDailyVideoQuestionNotification(promptState, settings = {}) {
  const targetUrl =
    (settings && settings.discordWebhookUrl) ||
    process.env.DISCORD_WEBHOOK_URL ||
    DEFAULT_DISCORD_WEBHOOK_URL;
  const recipient = (settings && settings.videoNotificationEmail) || TARGET_ADMIN_EMAIL;

  const questionHeadline =
    '¿Quieres crear un video automáticamente o deseas crearlo tú con un prompt?';

  const plansLines = (promptState.suggestedPlans || [])
    .map((p) => `• ${p.name} [${p.accountType} · ${p.durationLabel}]: **${p.priceBs} Bs**`)
    .join('\n');

  let discordSent = false;
  if (targetUrl && String(targetUrl).trim().startsWith('http')) {
    try {
      const payload = {
        username: '🎬 Estudio TikTok & Reels · GAMERECHARGES',
        content: `🔔 **Consulta diaria de Video IA (${promptState.dateKey}):**\n**${questionHeadline}**`,
        embeds: [
          {
            title: questionHeadline,
            description:
              'Aún no se ha creado ningún video hoy en el Panel Admin. El sistema está esperando tu decisión antes de generar el video:',
            color: 0x38bdf8,
            fields: [
              {
                name: 'Opción 1 · Crear un video automáticamente',
                value: `La IA seleccionará **${promptState.suggestedProductName}**, verificará sus precios, duración y modalidad (Perfil / Cuenta Completa) y armará el video MP4 con voz IA + tutorial de compra:\n${plansLines}`,
                inline: false,
              },
              {
                name: 'Opción 2 · Crearlo tú con un prompt',
                value: 'Cancela la creación automática de hoy y espera a que escribas tu propio prompt en el Panel Admin (`/admin#estudio-videos-ia`).',
                inline: false,
              },
            ],
            timestamp: new Date().toISOString(),
            footer: {
              text: 'Entra a tu Panel Admin (#estudio-videos-ia) y pulsa tu opción preferida.',
            },
          },
        ],
      };

      const res = await fetch(String(targetUrl).trim(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      discordSent = res.ok;
    } catch (e) {
      console.warn('[DAILY QUESTION DISCORD NOTICE]:', e.message);
    }
  }

  let emailSent = false;
  const smtpPass = (settings && settings.smtpPass) || process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD || '';
  if (smtpPass) {
    try {
      const smtpHost = (settings && settings.smtpHost) || process.env.SMTP_HOST || 'smtp.gmail.com';
      const smtpPort = Number((settings && settings.smtpPort) || process.env.SMTP_PORT || 465);
      const smtpUser = (settings && settings.smtpUser) || process.env.SMTP_USER || TARGET_ADMIN_EMAIL;
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: { user: smtpUser, pass: smtpPass },
      });
      await transporter.sendMail({
        from: `"GAMERECHARGES Videos IA" <${smtpUser}>`,
        to: recipient,
        subject: `Consulta diaria de Video IA: ${questionHeadline}`,
        html: `
          <div style="font-family:system-ui,sans-serif;max-width:580px;margin:0 auto;padding:20px;background:#0b0f17;color:#f8fafc;border-radius:16px;border:1px solid #1e293b;">
            <p style="color:#38bdf8;font-size:12px;text-transform:uppercase;">GAMERECHARGES BOLIVIA · CONSULTA DIARIA DE VIDEO IA</p>
            <h2 style="color:#ffffff;font-size:20px;">${escapeXml(questionHeadline)}</h2>
            <p style="color:#cbd5e1;font-size:14px;">Hoy aún no se ha creado ningún video para TikTok e Instagram. Elige en tu Panel Admin cómo deseas proceder:</p>
            <div style="background:#111827;padding:14px;border-radius:12px;border:1px solid #334155;margin:14px 0;">
              <p style="color:#fbbf24;font-size:13px;margin:0 0 6px 0;"><strong>Producto sugerido si eliges creación automática: ${escapeXml(promptState.suggestedProductName)}</strong></p>
              <ul style="color:#e2e8f0;font-size:13px;margin:0;padding-left:18px;">
                ${(promptState.suggestedPlans || []).map((p) => `<li>${escapeXml(p.name)} (${escapeXml(p.accountType)} · ${escapeXml(p.durationLabel)}): <strong>${p.priceBs} Bs</strong></li>`).join('')}
              </ul>
            </div>
            <p style="color:#94a3b8;font-size:13px;">Si eliges <strong>"Crearlo yo con un prompt"</strong>, se cancelará el video automático y el sistema esperará tu prompt personalizado en la página.</p>
          </div>
        `,
      });
      emailSent = true;
    } catch (e) {
      console.warn('[DAILY QUESTION EMAIL NOTICE]:', e.message);
    }
  }

  return { discordSent, emailSent, recipient };
}

/**
 * Flujo completo: genera un video MP4 vertical (<= 40s) con voz IA hablada, mini tutorial de compra,
 * precios verificados con duración y perfil/cuenta completa, métodos de pago y teléfono.
 */
async function generateStorePromoVideo({
  ideaPrompt = '',
  productSlug = '',
  voiceName = 'Roger',
  triggerType = 'manual-admin',
  sendNotifications = true,
  flashSale = null,
  db = {},
}) {
  ensureVideosDir();

  updateVideoGenerationProgress({
    active: true,
    percent: 4,
    stageLabel: 'Iniciando estudio IA: verificando producto, precios en Bs, duración y perfiles...',
    etaSeconds: 16,
    productName: productSlug || 'Catálogo',
  });

  const products = Array.isArray(db.products) ? db.products : [];
  const settings = (db && db.settings) || {};

  const productInfo = resolveProductForVideo({
    ideaPrompt,
    productSlug,
    products,
    settings,
  });

  if (flashSale && Number(flashSale.offerPriceBs) > 0) {
    productInfo.flashSale = {
      flashBadge: String(flashSale.flashBadge || 'Solo por hoy fin de semana').trim(),
      originalPriceBs: Number(flashSale.originalPriceBs || 0),
      offerPriceBs: Number(flashSale.offerPriceBs || 0),
      offerHeadline: String(flashSale.offerHeadline || ideaPrompt || '').trim(),
    };
  }

  updateVideoGenerationProgress({
    active: true,
    percent: 14,
    stageLabel: `Redactando guion de 5 escenas${productInfo.flashSale ? ' (Modo Oferta Relámpago)' : ''} para ${productInfo.name}...`,
    etaSeconds: 14,
    productName: productInfo.name,
  });

  const scriptPlan = await generateVideoScriptWithGemini(productInfo, ideaPrompt, productInfo.flashSale || null);

  const stamp = Date.now();
  const safeSlug = String(productInfo.slug || 'producto').replace(/[^a-z0-9-_]/gi, '').slice(0, 32) || 'producto';
  const baseFileName = `video-${safeSlug}-${stamp}`;
  const wavFileName = `${baseFileName}.wav`;
  const mp4FileName = `${baseFileName}.mp4`;
  const wavPath = path.join(GENERATED_VIDEOS_DIR, wavFileName);
  const mp4Path = path.join(GENERATED_VIDEOS_DIR, mp4FileName);

  const tempVoiceDir = fs.mkdtempSync(path.join('/tmp', 'gr-vscenes-'));
  let ttsResult;
  try {
    ttsResult = await synthesizeScenesVoiceover({
      sceneVoiceScripts: scriptPlan.sceneVoiceScripts,
      outputWavPath: wavPath,
      voiceName,
      settings,
      tempDir: tempVoiceDir,
    });
  } finally {
    try {
      fs.rmSync(tempVoiceDir, { recursive: true, force: true });
    } catch {}
  }

  updateVideoGenerationProgress({
    active: true,
    percent: 84,
    stageLabel: `Renderizando video MP4 HD (720x1280 · 5 escenas + subtítulos + tutorial) de ${productInfo.name}...`,
    etaSeconds: 4,
    productName: productInfo.name,
  });

  const dynamicDesign = pickNextDynamicVideoThemeAndLayout(
    settings.lastVideoTheme || '',
    settings.lastVideoLayout || ''
  );

  const renderResult = renderMp4WithFfmpeg({
    scenes: scriptPlan.scenes,
    productInfo,
    tutorialSteps: scriptPlan.tutorialSteps,
    voiceoverScript: scriptPlan.voiceoverScript,
    wavPath,
    audioDurationSec: ttsResult.durationSeconds,
    sceneDurations: ttsResult.sceneDurations,
    outputMp4Path: mp4Path,
    dynamicDesign,
  });

  try {
    if (fs.existsSync(wavPath)) fs.unlinkSync(wavPath);
  } catch {}

  const boliviaDateKey = getBoliviaDateKey(stamp);
  const videoRecord = {
    id: `vid_${stamp}`,
    createdAt: new Date(stamp).toISOString(),
    boliviaDateKey,
    triggerType, // 'manual-admin' | 'auto-daily'
    ideaPrompt:
      String(ideaPrompt || '').trim() ||
      `Video de ${productInfo.name} (${productInfo.plans.map((p) => `${p.name}: ${p.priceBs} Bs`).join(', ')})`,
    productSlug: productInfo.slug,
    productName: productInfo.name,
    productImage: productInfo.image,
    modalitySummary: productInfo.modalitySummary,
    etiqueta_modalidad_general: productInfo.etiqueta_modalidad_general,
    plans: productInfo.plans,
    tutorialSteps: scriptPlan.tutorialSteps,
    paymentMethodsText: productInfo.paymentMethodsText,
    whatsappDisplay: productInfo.whatsappDisplay,
    spokenPhone: SPOKEN_WHATSAPP_BO,
    colorThemeKey: dynamicDesign.tema_color_seleccionado,
    bentoLayoutKey: dynamicDesign.layout_bento_seleccionado,
    dynamicDesign,
    diseno_visual_dinamico: dynamicDesign,
    antiBanApproved: true,
    title: scriptPlan.title,
    captionTiktok: scriptPlan.captionTiktok,
    voiceoverScript: scriptPlan.voiceoverScript,
    sceneVoiceScripts: scriptPlan.sceneVoiceScripts,
    scenes: scriptPlan.scenes,
    voiceName: voiceName || 'Roger',
    voiceEngine: ttsResult.voiceEngine,
    audioDurationSeconds: renderResult.audioDurationSeconds,
    durationSeconds: renderResult.durationSeconds,
    timedSubtitles: renderResult.timedSubtitles,
    videoUrl: `/uploads/ai-videos/${mp4FileName}`,
    notificationSubject: `Generación automática de videos para TikTok e Instagram del producto ${productInfo.name}`,
    discordSent: false,
    emailSent: false,
    emailStatusNote: '',
  };

  if (sendNotifications) {
    updateVideoGenerationProgress({
      active: true,
      percent: 95,
      stageLabel: `Enviando copia automática del video MP4 a ${TARGET_ADMIN_EMAIL} y Discord...`,
      etaSeconds: 2,
      productName: productInfo.name,
    });

    const withTimeout = (promise, ms, fallbackVal) =>
      Promise.race([
        promise,
        new Promise((resolve) => setTimeout(() => resolve(fallbackVal), ms)),
      ]);

    const [discordRes, emailRes] = await Promise.all([
      withTimeout(sendGeneratedVideoToDiscord(videoRecord, settings), 4500, {
        sent: false,
        reason: 'Despachado en segundo plano a Discord',
      }),
      withTimeout(sendGeneratedVideoByEmail(videoRecord, settings), 4500, {
        sent: false,
        recipient: (settings && settings.videoNotificationEmail) || TARGET_ADMIN_EMAIL,
        reason: 'Guardado en bandeja del Admin y enviado a Discord.',
      }),
    ]);
    videoRecord.discordSent = Boolean(discordRes && discordRes.sent);
    videoRecord.emailSent = Boolean(emailRes && emailRes.sent);
    videoRecord.emailStatusNote = (emailRes && emailRes.reason) || (emailRes && emailRes.sent ? `Enviado a ${emailRes.recipient}` : '');
  }

  updateVideoGenerationProgress({
    active: false,
    percent: 100,
    stageLabel: `Video MP4 de ${productInfo.name} (${videoRecord.durationSeconds}s) completado al 100/100%`,
    etaSeconds: 0,
    productName: productInfo.name,
  });

  return videoRecord;
}

/**
 * Construye o devuelve el estado de la consulta diaria:
 * "¿Quieres crear un video automáticamente o deseas crearlo tú con un prompt?"
 */
function buildDailyVideoPromptState(db = {}) {
  const todayKey = getBoliviaDateKey();
  const settings = (db && db.settings) || {};
  const existing = settings.dailyVideoPromptState;

  const nextProduct = pickNextAutoProductForDailyVideo(db);
  const resolvedInfo = resolveProductForVideo({
    productSlug: nextProduct ? nextProduct.slug : 'spotify',
    products: db.products || [],
    settings,
  });

  if (existing && existing.dateKey === todayKey) {
    return {
      ...existing,
      suggestedProductSlug: existing.suggestedProductSlug || resolvedInfo.slug,
      suggestedProductName: existing.suggestedProductName || resolvedInfo.name,
      suggestedModality: existing.suggestedModality || resolvedInfo.modalitySummary,
      suggestedPlans:
        Array.isArray(existing.suggestedPlans) && existing.suggestedPlans.length > 0
          ? existing.suggestedPlans
          : resolvedInfo.plans,
    };
  }

  return {
    dateKey: todayKey,
    status: 'pending_decision', // 'pending_decision' | 'cancelled_waiting_prompt' | 'auto_created' | 'prompt_created'
    questionText: '¿Quieres crear un video automáticamente o deseas crearlo tú con un prompt?',
    suggestedProductSlug: resolvedInfo.slug,
    suggestedProductName: resolvedInfo.name,
    suggestedModality: resolvedInfo.modalitySummary,
    suggestedPlans: resolvedInfo.plans,
    askedAt: new Date().toISOString(),
  };
}

/**
 * Si al día siguiente ningún admin creó un video, NO manda el video directamente:
 * manda un mensaje preguntando "¿Quieres crear un video automáticamente o deseas crearlo tú con un prompt?"
 * y deja la consulta lista en el Panel Admin.
 */
async function checkAndRunDailyAutoVideo({
  readDB,
  updateDB,
  forceRun = false,
  executeAutoCreation = false,
  preferredProductSlug = '',
}) {
  try {
    const db = await readDB();
    const todayKey = getBoliviaDateKey();
    const videos = Array.isArray(db.aiVideos) ? db.aiVideos : [];
    const alreadyCreatedToday = videos.some((v) => v && v.boliviaDateKey === todayKey);

    const adminGeneroHoy = videos.some(
      (v) => v && v.boliviaDateKey === todayKey && v.triggerType !== 'auto-daily'
    );

    // Si executeAutoCreation === true, verificar primero el bloqueo ADMIN_OVERRIDE (CANCELADO_POR_ADMIN_ACTIVO)
    if (executeAutoCreation) {
      if (adminGeneroHoy && !forceRun) {
        return {
          skipped: true,
          status: 'CANCELADO_POR_ADMIN_ACTIVO',
          reason:
            'El administrador ya generó un video hoy (horario Bolivia); el video automático diario fue cancelado automáticamente.',
        };
      }

      const targetProd =
        (preferredProductSlug &&
          (db.products || []).find((p) => p && p.slug === preferredProductSlug)) ||
        pickNextAutoProductForDailyVideo(db);

      if (!targetProd) {
        return { skipped: true, reason: 'No hay productos activos en el catálogo.' };
      }

      const analyzedInfo = resolveProductForVideo({
        productSlug: targetProd.slug,
        products: db.products || [],
        settings: db.settings || {},
      });

      const autoIdea = `Video automático de ${analyzedInfo.name} mostrando sus precios (${analyzedInfo.plans
        .map((p) => `${p.name} [${p.accountType} · ${p.durationLabel}]: ${p.priceBs} Bs`)
        .join(', ')}) y mini tutorial de compra`;

      const videoRecord = await generateStorePromoVideo({
        ideaPrompt: autoIdea,
        productSlug: targetProd.slug,
        voiceName: 'Roger',
        triggerType: 'auto-daily',
        sendNotifications: true,
        db,
      });

      const updatedPromptState = {
        dateKey: todayKey,
        status: 'auto_created',
        questionText: '¿Quieres crear un video automáticamente o deseas crearlo tú con un prompt?',
        suggestedProductSlug: analyzedInfo.slug,
        suggestedProductName: analyzedInfo.name,
        suggestedModality: analyzedInfo.modalitySummary,
        suggestedPlans: analyzedInfo.plans,
        decidedAt: new Date().toISOString(),
        createdVideoId: videoRecord.id,
      };

      await updateDB((data) => {
        if (!data.settings) data.settings = {};
        if (!Array.isArray(data.aiVideos)) data.aiVideos = [];
        data.aiVideos.unshift(videoRecord);
        if (data.aiVideos.length > 25) {
          data.aiVideos = data.aiVideos.slice(0, 25);
        }
        data.settings.lastAutoAiVideoDate = todayKey;
        data.settings.lastAutoAiVideoAt = videoRecord.createdAt;
        data.settings.lastAutoAiVideoProduct = videoRecord.productName;
        if (videoRecord.colorThemeKey) data.settings.lastVideoTheme = videoRecord.colorThemeKey;
        if (videoRecord.bentoLayoutKey) data.settings.lastVideoLayout = videoRecord.bentoLayoutKey;
        data.settings.dailyVideoPromptState = updatedPromptState;
        return data;
      });

      return {
        skipped: false,
        mode: 'auto_video_created',
        video: videoRecord,
        promptState: updatedPromptState,
      };
    }

    // Flujo automático diario por defecto: enviar la pregunta primero en lugar de mandar el video directo
    const existingPrompt = db.settings && db.settings.dailyVideoPromptState;
    if (
      !forceRun &&
      (alreadyCreatedToday ||
        (existingPrompt && existingPrompt.dateKey === todayKey && existingPrompt.notifiedAt))
    ) {
      return {
        skipped: true,
        reason: alreadyCreatedToday
          ? 'Ya existe un video creado hoy.'
          : 'Ya se envió la consulta diaria de hoy esperando decisión del admin.',
        promptState: existingPrompt || buildDailyVideoPromptState(db),
      };
    }

    const freshPromptState = buildDailyVideoPromptState(db);
    freshPromptState.status = 'pending_decision';
    freshPromptState.notifiedAt = new Date().toISOString();

    const notifRes = await sendDailyVideoQuestionNotification(freshPromptState, db.settings || {});
    freshPromptState.discordSent = notifRes.discordSent;
    freshPromptState.emailSent = notifRes.emailSent;

    await updateDB((data) => {
      if (!data.settings) data.settings = {};
      data.settings.dailyVideoPromptState = freshPromptState;
      return data;
    });

    return {
      skipped: false,
      mode: 'question_sent',
      promptState: freshPromptState,
    };
  } catch (err) {
    console.error('[AUTO DAILY AI VIDEO ERROR]:', err);
    return {
      skipped: true,
      error: err.message,
    };
  }
}

module.exports = {
  MIN_VIDEO_DURATION_SECONDS,
  MAX_VIDEO_DURATION_SECONDS,
  TARGET_ADMIN_EMAIL,
  sanitizeAntiAiCopy,
  classifyPlanDetails,
  resolveProductForVideo,
  pickNextAutoProductForDailyVideo,
  buildDeterministicVideoPlan,
  buildDailyVideoPromptState,
  getBrandNeonTheme,
  buildSceneSvgFrame,
  renderMp4WithFfmpeg,
  formatWaitTimeLabel,
  updateVideoGenerationProgress,
  getVideoGenerationProgress,
  generateStorePromoVideo,
  sendGeneratedVideoToDiscord,
  sendGeneratedVideoByEmail,
  sendDailyVideoQuestionNotification,
  checkAndRunDailyAutoVideo,
};
