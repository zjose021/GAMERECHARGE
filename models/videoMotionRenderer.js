/**
 * Motor de Renderizado Animado de Video Vertical 9:16 (/models/videoMotionRenderer.js)
 *
 * Reescritura limpia y 100% vectorial (cero imágenes externas con fallo CORS, cero rectángulos negros con "S"):
 * 1. Gráficos vectoriales nítidos por categoría (Audio/Equalizer, Cine 4K, Gaming, Suite Pro) + insignia "100% ORIGINAL" + barra de progreso animada.
 * 2. Modalidad 100% dinámica leída desde `producto.etiqueta_modalidad_general` (nunca fija "Perfiles y Cuenta Completa" cuando es solo Cuenta Completa).
 * 3. Animación continua por escena según el segundo exacto `t`:
 *    - Escena 1 (0s - 8s): Zoom-in suave de entrada (scale 1.08 -> 1.0) en cabecera + partículas neón flotantes.
 *    - Escena 2 (8s - 22s): Tarjeta PRECIOS crece (scale 1.04) con pulso neón brillante mientras las demás bajan opacidad a 0.45.
 *    - Escena 3 (22s - 34s): Tarjeta 3 PASOS DE COMPRA iluminada al 100%, resaltando Paso 1, Paso 2 y Paso 3 secuencialmente cada 3 segundos.
 *    - Escena 4 (34s - 43s): Tarjeta PAGOS EN BOLIVIA (QR Simple, Yape Bolivia, Binance Pay) con efecto de brillo deslizante.
 *    - Escena 5 (43s - fin): Zoom-in al botón de WhatsApp (+591 74652185) con pulso y notificación entrante animada.
 * 4. Subtítulos dinámicos centrados tipo TikTok en zona inferior central (fuente gruesa, sombra negra dura, palabra clave en amarillo neón #FACC15, cambiando cada 3-4 palabras). Cero bloque fijo "MIRA MÁS. PAGA MENOS.".
 * 5. Rotación automática de las 6 paletas HEX (`diseno_visual_dinamico.colores_hex`) y 3 layouts Bento.
 * 6. Control estricto de duración: termina exactamente 1.2 segundos después del audio de voz Roger, siempre < 55 segundos.
 */

const {
  DYNAMIC_VIDEO_PALETTES,
  pickNextDynamicVideoThemeAndLayout,
  applyTikTokAntiBanShield,
} = require('./coreOrchestrator');

const VIDEO_WIDTH = 720;
const VIDEO_HEIGHT = 1280;
const HARD_MAX_VIDEO_SECONDS = 54.8; // Estrictamente < 55 segundos
const AUDIO_TAIL_PADDING_SECONDS = 1.2;

const TIKTOK_KEYWORD_SET = new Set([
  'bolivia', 'netflix', 'spotify', 'youtube', 'disney', 'canva', 'capcut', 'free', 'fire',
  'perfil', 'perfiles', 'completa', 'cuenta', 'bolivianos', 'bs', 'anual', 'mensual',
  'garantia', 'garantía', 'qr', 'simple', 'yape', 'binance', 'whatsapp', 'toque',
  'oferta', 'original', 'oficial', 'ahorro', 'minutos', 'cinco', 'inmediata', 'privado',
  'pin', 'paso', 'uno', 'dos', 'tres', 'comprobante', 'audio', 'cuatro',
]);

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function easeOutCubic(x) {
  const c = clamp(x, 0, 1);
  return 1 - Math.pow(1 - c, 3);
}

/**
 * 1. Determina dinámicamente `producto.etiqueta_modalidad_general` a partir de los planes reales.
 * Evita mostrar "Perfiles y Cuenta Completa" cuando el producto es únicamente Cuenta Completa (ej. Spotify)
 * o únicamente Perfil Individual.
 */
function resolveGeneralModalityLabel(productInfo = {}) {
  if (productInfo.etiqueta_modalidad_general && String(productInfo.etiqueta_modalidad_general).trim()) {
    return String(productInfo.etiqueta_modalidad_general).trim();
  }

  const slug = String(productInfo.slug || '').toLowerCase();
  const section = String(productInfo.section || '').toLowerCase();
  const plans = Array.isArray(productInfo.plans) ? productInfo.plans : [];

  if (section === 'games' || /free-fire|roblox|fortnite|mobile-legends|valorant|pubg|cod/.test(slug)) {
    return 'Recarga Directa por ID';
  }
  if (section === 'software' && !/canva|capcut/.test(slug)) {
    return 'Licencia 100% Original';
  }

  let hasIndividualProfile = false;
  let hasFullAccount = false;

  for (const pl of plans) {
    const combined = `${pl.accountType || ''} ${pl.name || ''}`.toLowerCase();
    if (/5\s*perfiles|cuenta\s*completa|a\s*tu\s*correo|completa\s*individual/.test(combined)) {
      hasFullAccount = true;
    } else if (/perfil|1\s*perfil|pantalla/.test(combined)) {
      hasIndividualProfile = true;
    }
  }

  if (hasIndividualProfile && hasFullAccount) {
    return 'Perfiles y Cuenta Completa';
  }
  if (hasFullAccount && !hasIndividualProfile) {
    return 'Cuenta Completa Individual';
  }
  if (hasIndividualProfile && !hasFullAccount) {
    return 'Perfil Individual con PIN';
  }

  if (/spotify|youtube|canva|capcut/.test(slug)) {
    return 'Cuenta Completa Individual';
  }
  if (/netflix/.test(slug)) {
    return 'Perfiles y Cuenta Completa';
  }
  return 'Acceso Oficial Verificado';
}

/**
 * 5. Control de duración estricto (< 55 segundos):
 * El video termina exactamente 1.2 segundos después de que finaliza el audio de voz Roger.
 */
function computeExactVideoDuration(audioDurationSec) {
  const cleanAudio = Math.max(4, Number(audioDurationSec) || 42);
  const rawTotal = cleanAudio + AUDIO_TAIL_PADDING_SECONDS;
  return Number(Math.min(HARD_MAX_VIDEO_SECONDS, rawTotal).toFixed(2));
}

/**
 * 2. Calcula el estado de animación exacto para el segundo `tSec` del video:
 * - Escena 1 (0s - 8s): zoom-in cabecera (scale 1.08 -> 1.0), partículas flotando.
 * - Escena 2 (8s - 22s): tarjeta PRECIOS crece (scale 1.04) + pulso neón; demás tarjetas a opacidad 0.45.
 * - Escena 3 (22s - 34s): tarjeta 3 PASOS DE COMPRA al 100%, resaltando paso 1, 2 y 3 cada 3 segundos; demás a 0.45.
 * - Escena 4 (34s - 43s): tarjeta PAGOS EN BOLIVIA al 100% con brillo deslizante; demás a 0.45.
 * - Escena 5 (43s - fin): zoom-in botón WhatsApp (+591 74652185) con pulso y notificación entrante.
 */
function computeSceneTimelineState(tSec, totalDurationSec = 48) {
  const total = Math.max(10, Number(totalDurationSec) || 48);
  const t = clamp(Number(tSec) || 0, 0, total);

  // Límites oficiales de escena (0-8, 8-22, 22-34, 34-43, 43-fin).
  // Si el audio dura menos de 46s, escalamos suavemente para que la Escena 5 siempre tenga al menos 5.5s al cierre.
  let s1End = 8;
  let s2End = 22;
  let s3End = 34;
  let s4End = 43;

  if (total < 46) {
    const ratio = total / 50;
    s1End = Number((8 * ratio).toFixed(2));
    s2End = Number((22 * ratio).toFixed(2));
    s3End = Number((34 * ratio).toFixed(2));
    s4End = Number((43 * ratio).toFixed(2));
  }

  let sceneIndex = 1;
  let sceneStart = 0;
  let sceneEnd = s1End;

  if (t < s1End) {
    sceneIndex = 1;
    sceneStart = 0;
    sceneEnd = s1End;
  } else if (t < s2End) {
    sceneIndex = 2;
    sceneStart = s1End;
    sceneEnd = s2End;
  } else if (t < s3End) {
    sceneIndex = 3;
    sceneStart = s2End;
    sceneEnd = s3End;
  } else if (t < s4End) {
    sceneIndex = 4;
    sceneStart = s3End;
    sceneEnd = s4End;
  } else {
    sceneIndex = 5;
    sceneStart = s4End;
    sceneEnd = total;
  }

  const sceneElapsed = Math.max(0, t - sceneStart);
  const sceneDur = Math.max(0.5, sceneEnd - sceneStart);
  const sceneProgress = clamp(sceneElapsed / sceneDur, 0, 1);

  // Escena 1: Zoom-in suave 1.08 -> 1.0 en la cabecera
  const headerScale =
    sceneIndex === 1
      ? Number((1.08 - 0.08 * easeOutCubic(sceneProgress)).toFixed(4))
      : 1.0;

  // Opacidad dinámica de tarjetas: en Escenas 2-5 la tarjeta activa va al 100% y las demás bajan a 45% (0.45)
  const cardOpacity = {
    header: sceneIndex === 1 ? 1.0 : 0.72,
    pricing: sceneIndex === 1 ? 0.92 : sceneIndex === 2 ? 1.0 : 0.45,
    steps: sceneIndex === 1 ? 0.88 : sceneIndex === 3 ? 1.0 : 0.45,
    payments: sceneIndex === 1 ? 0.88 : sceneIndex === 4 ? 1.0 : 0.45,
    whatsapp: sceneIndex === 1 ? 0.92 : sceneIndex === 5 ? 1.0 : 0.45,
  };

  // Escena 2: Tarjeta de PRECIOS escala a 1.04 y borde neón pulsa continuamente
  const pricingFocusEase = sceneIndex === 2 ? easeOutCubic(clamp(sceneElapsed / 0.65, 0, 1)) : 0;
  const pricingScale = Number((1 + 0.04 * pricingFocusEase).toFixed(4));
  const pricingPulse = sceneIndex === 2 ? Number((0.5 + 0.5 * Math.sin(t * Math.PI * 2.2)).toFixed(3)) : 0;

  // Escena 3: Resaltado secuencial de Paso 1, Paso 2 y Paso 3 cada 3 segundos
  const activeStepIndex = sceneIndex === 3 ? Math.floor(sceneElapsed / 3) % 3 : -1;

  // Escena 4: Brillo deslizante continuo de izquierda a derecha sobre la tarjeta de Pagos en Bolivia
  const shimmerCycle = (sceneElapsed % 2.4) / 2.4;
  const paymentsShimmerRatio = sceneIndex === 4 ? Number(shimmerCycle.toFixed(3)) : -1;

  // Escena 5: Zoom-in al botón de WhatsApp (+591 74652185) con pulso y notificación entrante
  const waEase = sceneIndex === 5 ? easeOutCubic(clamp(sceneElapsed / 0.75, 0, 1)) : 0;
  const waPulse = sceneIndex === 5 ? Number((0.5 + 0.5 * Math.sin(sceneElapsed * Math.PI * 2.6)).toFixed(3)) : 0;
  const whatsappScale = Number((1 + 0.055 * waEase + 0.015 * waPulse).toFixed(4));
  const whatsappNotifPop = sceneIndex === 5 ? easeOutCubic(clamp((sceneElapsed - 0.35) / 0.55, 0, 1)) : 0;

  return {
    t: Number(t.toFixed(2)),
    totalDuration: total,
    progressRatio: Number(clamp(t / total, 0, 1).toFixed(4)),
    sceneIndex,
    sceneProgress: Number(sceneProgress.toFixed(3)),
    headerScale,
    cardOpacity,
    pricingScale,
    pricingPulse,
    activeStepIndex,
    paymentsShimmerRatio,
    whatsappScale,
    whatsappPulse: waPulse,
    whatsappNotifPop: Number(whatsappNotifPop.toFixed(3)),
  };
}

/**
 * 3. Divide el guion hablado de Roger en bloques cronometrados de 3 a 4 palabras
 * identificando la palabra clave que se resaltará en amarillo neón (#FACC15).
 */
function buildTimedTikTokSubtitles(voiceoverScript = '', audioDurationSec = 42) {
  const clean = applyTikTokAntiBanShield(voiceoverScript).cleanText;
  const rawWords = clean.split(/\s+/).filter(Boolean);
  if (rawWords.length === 0) return [];

  const chunks = [];
  let idx = 0;
  while (idx < rawWords.length) {
    const remaining = rawWords.length - idx;
    const take = remaining === 5 ? 3 : remaining <= 4 ? remaining : (chunks.length % 2 === 0 ? 4 : 3);
    chunks.push(rawWords.slice(idx, idx + take));
    idx += take;
  }

  const totalSpeakSec = Math.max(4, Number(audioDurationSec) || 42);
  const totalWordCount = rawWords.length;
  let cursorSec = 0;

  return chunks.map((words) => {
    const shareSec = (words.length / totalWordCount) * totalSpeakSec;
    const startSec = Number(cursorSec.toFixed(2));
    cursorSec += shareSec;
    const endSec = Number(cursorSec.toFixed(2));

    // Elegir exactamente 1 palabra clave principal por bloque (número/Bs/marca/palabra potente)
    let keywordIdx = -1;
    for (let i = 0; i < words.length; i++) {
      const bare = words[i].toLowerCase().replace(/[^a-záéíóúñ0-9]/gi, '');
      if (/^\d+$/.test(bare) || TIKTOK_KEYWORD_SET.has(bare)) {
        keywordIdx = i;
        break;
      }
    }
    if (keywordIdx === -1) {
      // Si no coincide con diccionario, destacar la palabra más larga del grupo
      let bestLen = 0;
      for (let i = 0; i < words.length; i++) {
        if (words[i].length >= bestLen) {
          bestLen = words[i].length;
          keywordIdx = i;
        }
      }
    }

    const tokens = words.map((w, i) => ({
      text: i === keywordIdx ? w.toUpperCase() : w.toUpperCase(),
      isKeyword: i === keywordIdx,
    }));

    return {
      startSec,
      endSec,
      rawText: words.join(' '),
      tokens,
    };
  });
}

function getActiveSubtitleChunk(timedSubtitles = [], tSec = 0) {
  if (!Array.isArray(timedSubtitles) || timedSubtitles.length === 0) return null;
  const found = timedSubtitles.find((c) => tSec >= c.startSec && tSec <= c.endSec);
  if (found) return found;
  if (tSec < timedSubtitles[0].startSec) return timedSubtitles[0];
  return timedSubtitles[timedSubtitles.length - 1];
}

/**
 * Resuelve la paleta HEX desde `diseno_visual_dinamico.colores_hex` (6 paletas rotativas).
 */
function resolveDynamicPaletteColors(dynamicDesign = null) {
  const fallback = DYNAMIC_VIDEO_PALETTES.CYAN_CYBER;
  const c =
    dynamicDesign && dynamicDesign.colores_hex
      ? dynamicDesign.colores_hex
      : dynamicDesign && dynamicDesign.tema_color_seleccionado && DYNAMIC_VIDEO_PALETTES[dynamicDesign.tema_color_seleccionado]
      ? DYNAMIC_VIDEO_PALETTES[dynamicDesign.tema_color_seleccionado]
      : fallback;

  return {
    tema: (dynamicDesign && dynamicDesign.tema_color_seleccionado) || fallback.key,
    layout: (dynamicDesign && dynamicDesign.layout_bento_seleccionado) || 'BENTO_CLASICO_VERTICAL',
    fondo: c.fondo || fallback.fondo,
    tarjetas: c.tarjetas || fallback.tarjetas,
    acento_primario: c.acento_primario || fallback.acento_primario,
    acento_secundario: c.acento_secundario || fallback.acento_secundario,
    texto_destacado: c.texto_destacado || '#FACC15',
  };
}

/**
 * Dibuja un emblema vectorial limpio y animado (100% Canvas/SVG puro, CERO rectángulos negros con "S", CERO imágenes CORS).
 */
function buildCategoryVectorEmblemSvg(productInfo, colors, tSec) {
  const slug = String((productInfo && productInfo.slug) || '').toLowerCase();
  const section = String((productInfo && productInfo.section) || '').toLowerCase();

  // Audio / Spotify / Música: Ondas de ecualizador animadas + ícono de audio limpio
  if (/spotify|apple-music|tidal|deezer|music/.test(slug)) {
    const bars = [0, 1, 2, 3, 4].map((idx) => {
      const h = Math.round(14 + 22 * (0.5 + 0.5 * Math.sin(tSec * 5.2 + idx * 1.15)));
      const bx = 568 + idx * 14;
      const by = 114 - Math.floor(h / 2);
      return `<rect x="${bx}" y="${by}" width="8" height="${h}" rx="4" fill="${idx % 2 === 0 ? colors.acento_primario : colors.acento_secundario}"/>`;
    }).join('');
    return `
      <g>
        <circle cx="600" cy="114" r="54" fill="${colors.tarjetas}" stroke="${colors.acento_primario}" stroke-width="2.6"/>
        <circle cx="600" cy="114" r="44" fill="none" stroke="${colors.acento_secundario}" stroke-opacity="0.35" stroke-width="1.5" stroke-dasharray="6 4"/>
        ${bars}
      </g>
    `;
  }

  // Gaming / Free Fire / Roblox: Diamante vectorial neón + brillo pulsante
  if (section === 'games' || /free-fire|roblox|fortnite|mobile-legends|valorant|pubg|cod/.test(slug)) {
    const glowOp = (0.35 + 0.35 * Math.sin(tSec * 4.2)).toFixed(2);
    return `
      <g>
        <circle cx="600" cy="114" r="54" fill="${colors.tarjetas}" stroke="${colors.acento_primario}" stroke-width="2.6"/>
        <polygon points="600,76 632,102 600,152 568,102" fill="${colors.acento_primario}" fill-opacity="${glowOp}" stroke="${colors.acento_secundario}" stroke-width="2.5" stroke-linejoin="round"/>
        <line x1="568" y1="102" x2="632" y2="102" stroke="#ffffff" stroke-opacity="0.65" stroke-width="1.8"/>
        <line x1="600" y1="76" x2="586" y2="102" stroke="#ffffff" stroke-opacity="0.55" stroke-width="1.4"/>
        <line x1="600" y1="76" x2="614" y2="102" stroke="#ffffff" stroke-opacity="0.55" stroke-width="1.4"/>
      </g>
    `;
  }

  // Software / Canva / CapCut: Destello vectorial creativo + insignia PRO
  if (section === 'software' || /canva|capcut|office|windows|autodesk|chatgpt/.test(slug)) {
    const spinDeg = Math.round((tSec * 22) % 360);
    return `
      <g>
        <circle cx="600" cy="114" r="54" fill="${colors.tarjetas}" stroke="${colors.acento_primario}" stroke-width="2.6"/>
        <g transform="rotate(${spinDeg} 600 114)">
          <circle cx="600" cy="114" r="42" fill="none" stroke="${colors.acento_secundario}" stroke-opacity="0.45" stroke-width="2" stroke-dasharray="10 8"/>
        </g>
        <path d="M600 80 L608 106 L634 114 L608 122 L600 148 L592 122 L566 114 L592 106 Z" fill="${colors.acento_primario}" stroke="#ffffff" stroke-width="1.5"/>
      </g>
    `;
  }

  // Streaming 4K (Netflix, Disney+, YouTube, Max, Prime, Crunchyroll): Botón Play 4K vectorial con anillo animado
  const ringR = (42 + 4 * Math.sin(tSec * 3.8)).toFixed(1);
  return `
    <g>
      <circle cx="600" cy="114" r="54" fill="${colors.tarjetas}" stroke="${colors.acento_primario}" stroke-width="2.6"/>
      <circle cx="600" cy="114" r="${ringR}" fill="none" stroke="${colors.acento_secundario}" stroke-opacity="0.45" stroke-width="1.8"/>
      <polygon points="588,92 588,136 626,114" fill="${colors.acento_primario}" stroke="#ffffff" stroke-width="1.8" stroke-linejoin="round"/>
      <rect x="576" y="144" width="48" height="18" rx="6" fill="${colors.fondo}" stroke="${colors.acento_secundario}" stroke-width="1.3"/>
      <text x="600" y="157" fill="#ffffff" font-family="Noto Sans Display" font-size="10.5" font-weight="900" text-anchor="middle">4K HD</text>
    </g>
  `;
}

/**
 * Genera las partículas neón flotantes animadas en el fondo según `tSec`.
 */
function buildFloatingParticlesSvg(colors, tSec) {
  const seeds = [
    { x0: 68, y0: 210, r: 5, speedY: 22, ampX: 18, phase: 0.4 },
    { x0: 650, y0: 340, r: 7, speedY: 16, ampX: 22, phase: 1.7 },
    { x0: 120, y0: 540, r: 4, speedY: 26, ampX: 15, phase: 2.9 },
    { x0: 615, y0: 710, r: 6, speedY: 19, ampX: 20, phase: 3.8 },
    { x0: 85, y0: 890, r: 5, speedY: 24, ampX: 16, phase: 4.9 },
    { x0: 640, y0: 1030, r: 4.5, speedY: 20, ampX: 14, phase: 5.5 },
    { x0: 360, y0: 290, r: 3.5, speedY: 14, ampX: 26, phase: 1.1 },
    { x0: 290, y0: 960, r: 5.5, speedY: 18, ampX: 19, phase: 2.2 },
  ];

  return seeds
    .map((p, i) => {
      const y = ((p.y0 - tSec * p.speedY) % VIDEO_HEIGHT + VIDEO_HEIGHT) % VIDEO_HEIGHT;
      const x = p.x0 + Math.sin(tSec * 1.4 + p.phase) * p.ampX;
      const op = (0.18 + 0.28 * (0.5 + 0.5 * Math.sin(tSec * 2.5 + p.phase))).toFixed(2);
      const fill = i % 2 === 0 ? colors.acento_primario : colors.acento_secundario;
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${p.r}" fill="${fill}" fill-opacity="${op}"/>`;
    })
    .join('\n');
}

/**
 * Renderiza un frame SVG vectorial 720x1280 en el instante exacto `tSec`.
 */
function renderAnimatedVideoSvgFrame({
  tSec = 0,
  totalDurationSec = 46,
  productInfo = {},
  dynamicDesign = null,
  timedSubtitles = [],
  tutorialSteps = [],
}) {
  const colors = resolveDynamicPaletteColors(dynamicDesign);
  const state = computeSceneTimelineState(tSec, totalDurationSec);
  const modalityLabel = resolveGeneralModalityLabel(productInfo);
  const plans = (Array.isArray(productInfo.plans) ? productInfo.plans : []).slice(0, 3);
  const productName = String(productInfo.name || 'Netflix Ultra HD').trim();
  const whatsappDisplay = String(productInfo.whatsappDisplay || '+591 74652185').trim();
  const isFlash = Boolean(productInfo.flashSale && Number(productInfo.flashSale.offerPriceBs) > 0);

  // Barra superior de progreso continua + indicador de escena
  const progressBarW = Math.max(8, Math.round(672 * state.progressRatio));
  const sceneTitles = [
    '01 · PRODUCTO OFICIAL',
    '02 · PRECIOS EN BS',
    '03 · CÓMO COMPRAR',
    '04 · PAGOS BOLIVIA',
    '05 · ENTREGA AL TOQUE',
  ];

  // Escala de cabecera centrada (360, 128) para Escena 1 zoom-in 1.08 -> 1.0
  const headerTransform =
    state.headerScale !== 1
      ? `translate(360 128) scale(${state.headerScale}) translate(-360 -128)`
      : '';

  // Escala de tarjeta de PRECIOS centrada (360, 396) para Escena 2 (scale 1.04 + pulso neón)
  const pricingTransform =
    state.pricingScale !== 1
      ? `translate(360 396) scale(${state.pricingScale}) translate(-360 -396)`
      : '';
  const pricingStrokeW = (2.2 + state.pricingPulse * 2.4).toFixed(2);
  const pricingGlowOpacity = (0.14 + state.pricingPulse * 0.28).toFixed(2);

  // Renderizado de las tarjetas de precios (sin duplicar precios en la misma línea)
  const priceItemsSvg = isFlash
    ? (() => {
        const fsData = productInfo.flashSale;
        const oldBs = Number(fsData.originalPriceBs || 0);
        const offerBs = Number(fsData.offerPriceBs || 0);
        const pct = oldBs > offerBs ? Math.round(((oldBs - offerBs) / oldBs) * 100) : 0;
        return `
          <rect x="52" y="346" width="616" height="44" rx="12" fill="${colors.texto_destacado}"/>
          <text x="360" y="375" fill="#070B14" font-family="Noto Sans Display" font-size="18" font-weight="900" text-anchor="middle">${escapeXml(
            String(fsData.flashBadge || 'OFERTA RELÁMPAGO HOY').toUpperCase().slice(0, 34)
          )}</text>
          <rect x="52" y="406" width="616" height="114" rx="16" fill="${colors.fondo}" stroke="${colors.texto_destacado}" stroke-width="2.6"/>
          ${
            oldBs > offerBs
              ? `<text x="86" y="454" fill="#94a3b8" font-family="JetBrains Mono" font-size="24" font-weight="bold" text-decoration="line-through">Antes ${oldBs} Bs</text>
                 <rect x="292" y="428" width="118" height="34" rx="10" fill="#10B981"/>
                 <text x="351" y="451" fill="#041019" font-family="Noto Sans Display" font-size="16" font-weight="900" text-anchor="middle">-${pct}% HOY</text>`
              : ''
          }
          <text x="640" y="482" fill="${colors.texto_destacado}" font-family="JetBrains Mono" font-size="48" font-weight="bold" text-anchor="end">${offerBs} Bs</text>
          <text x="86" y="498" fill="#e2e8f0" font-family="Noto Sans Display" font-size="16" font-weight="bold">${escapeXml(modalityLabel)} · Entrega inmediata</text>
        `;
      })()
    : plans
        .map((pl, idx) => {
          const yTop = 342 + idx * 62;
          const isHighlighted = state.sceneIndex === 2 && Math.floor(tSec / 2.6) % Math.max(1, plans.length) === idx;
          const priceStr = `${Number(pl.priceBs).toFixed(Number(pl.priceBs) % 1 === 0 ? 0 : 2)} Bs`;
          const planTitle = String(pl.name || `${pl.accountType || 'Plan'} · ${pl.shortDuration || ''}`).slice(0, 36);
          const planSub = `${pl.accountType || modalityLabel} · ${pl.durationLabel || pl.shortDuration || 'Activo'}`;
          return `
            <g>
              <rect x="48" y="${yTop}" width="624" height="54" rx="13" fill="${isHighlighted ? colors.tarjetas : colors.fondo}" stroke="${isHighlighted ? colors.texto_destacado : colors.acento_primario}" stroke-opacity="${isHighlighted ? '1' : '0.55'}" stroke-width="${isHighlighted ? '2.4' : '1.4'}"/>
              <circle cx="72" cy="${yTop + 27}" r="7" fill="${isHighlighted ? colors.texto_destacado : colors.acento_primario}"/>
              <text x="92" y="${yTop + 24}" fill="#ffffff" font-family="Noto Sans Display" font-size="17" font-weight="900">${escapeXml(planTitle)}</text>
              <text x="92" y="${yTop + 43}" fill="#94a3b8" font-family="Noto Sans Display" font-size="12.5" font-weight="bold">${escapeXml(planSub.slice(0, 44))}</text>
              <rect x="524" y="${yTop + 9}" width="136" height="36" rx="10" fill="${isHighlighted ? colors.texto_destacado : colors.acento_primario}" fill-opacity="${isHighlighted ? '1' : '0.18'}" stroke="${isHighlighted ? colors.texto_destacado : colors.acento_primario}" stroke-width="1.5"/>
              <text x="592" y="${yTop + 34}" fill="${isHighlighted ? '#070B14' : colors.texto_destacado}" font-family="JetBrains Mono" font-size="22" font-weight="bold" text-anchor="middle">${escapeXml(priceStr)}</text>
            </g>
          `;
        })
        .join('\n');

  // Escena 3: 3 PASOS DE COMPRA (se ilumina secuencialmente Paso 1, Paso 2, Paso 3 cada 3 segundos)
  const stepsList = [
    {
      num: 'PASO 1',
      title: (tutorialSteps[0] && tutorialSteps[0].title) || `Elige ${modalityLabel}`,
      desc: `Elige tu plan de ${productName} en tienda o WhatsApp.`,
    },
    {
      num: 'PASO 2',
      title: 'Paga exacto en Bs sin recargos',
      desc: 'Escanea QR Simple, Yape Bolivia o Binance Pay.',
    },
    {
      num: 'PASO 3',
      title: 'Envía comprobante y recibe al toque',
      desc: `Manda tu captura al ${whatsappDisplay} · entrega en 5 min.`,
    },
  ];

  const stepsRowsSvg = stepsList
    .map((st, idx) => {
      const sy = 626 + idx * 54;
      const isActiveStep = state.activeStepIndex === idx;
      return `
        <g opacity="${state.sceneIndex === 3 && !isActiveStep ? '0.52' : '1'}">
          <rect x="48" y="${sy}" width="624" height="46" rx="12" fill="${isActiveStep ? colors.acento_primario : colors.fondo}" fill-opacity="${isActiveStep ? '0.2' : '0.92'}" stroke="${isActiveStep ? colors.texto_destacado : colors.acento_primario}" stroke-opacity="${isActiveStep ? '1' : '0.35'}" stroke-width="${isActiveStep ? '2.4' : '1.2'}"/>
          <rect x="60" y="${sy + 9}" width="78" height="28" rx="8" fill="${isActiveStep ? colors.texto_destacado : colors.tarjetas}" stroke="${colors.acento_primario}" stroke-width="1.2"/>
          <text x="99" y="${sy + 28}" fill="${isActiveStep ? '#070B14' : colors.acento_secundario}" font-family="JetBrains Mono" font-size="13" font-weight="bold" text-anchor="middle">${st.num}</text>
          <text x="152" y="${sy + 21}" fill="#ffffff" font-family="Noto Sans Display" font-size="15.5" font-weight="900">${escapeXml(st.title.slice(0, 44))}</text>
          <text x="152" y="${sy + 38}" fill="${isActiveStep ? '#f8fafc' : '#94a3b8'}" font-family="Noto Sans Display" font-size="12">${escapeXml(st.desc.slice(0, 64))}</text>
        </g>
      `;
    })
    .join('\n');

  // Escena 4: Efecto de brillo deslizante sobre PAGOS EN BOLIVIA
  const shimmerX = Math.round(-120 + state.paymentsShimmerRatio * 880);
  const paymentsShimmerSvg =
    state.sceneIndex === 4
      ? `
        <g clip-path="url(#paymentsClip)">
          <polygon points="${shimmerX},814 ${shimmerX + 96},814 ${shimmerX + 36},942 ${shimmerX - 60},942" fill="#ffffff" fill-opacity="0.22"/>
          <polygon points="${shimmerX + 26},814 ${shimmerX + 54},814 ${shimmerX - 6},942 ${shimmerX - 34},942" fill="${colors.texto_destacado}" fill-opacity="0.26"/>
        </g>
      `
      : '';

  // Escena 5: Botón WhatsApp con zoom-in, ondas de pulso y notificación entrante
  const waTransform =
    state.whatsappScale !== 1
      ? `translate(360 1018) scale(${state.whatsappScale}) translate(-360 -1018)`
      : '';
  const pulseRingExpand = Math.round(state.whatsappPulse * 14);
  const pulseRingOpacity = (0.55 - state.whatsappPulse * 0.45).toFixed(2);
  const waNotifY = Math.round(956 - state.whatsappNotifPop * 18);

  // Subtítulos dinámicos centrados tipo TikTok en zona inferior central (3-4 palabras, palabra clave en #FACC15)
  const activeSub = getActiveSubtitleChunk(timedSubtitles, tSec);
  let tiktokSubtitleSvg = '';
  if (activeSub && Array.isArray(activeSub.tokens) && activeSub.tokens.length > 0) {
    // Dividir en máximo 2 líneas limpias si supera 18 caracteres
    const tokens = activeSub.tokens;
    const totalChars = tokens.map((tk) => tk.text).join(' ').length;
    const lines =
      totalChars > 18 && tokens.length >= 3
        ? [tokens.slice(0, Math.ceil(tokens.length / 2)), tokens.slice(Math.ceil(tokens.length / 2))]
        : [tokens];

    const renderTokenTspans = (lineTokens, isShadow) =>
      lineTokens
        .map((tk) => {
          const fill = isShadow ? '#000000' : tk.isKeyword ? '#FACC15' : '#FFFFFF';
          return `<tspan fill="${fill}">${escapeXml(tk.text)}</tspan>`;
        })
        .join('&#160;');

    const startY = lines.length === 1 ? 1188 : 1164;
    tiktokSubtitleSvg = lines
      .map((lineTokens, lineIdx) => {
        const ly = startY + lineIdx * 46;
        return `
          <!-- Sombra negra dura + contorno tipo TikTok -->
          <text x="364" y="${ly + 4}" xml:space="preserve" font-family="Noto Sans Display" font-size="38" font-weight="900" text-anchor="middle" fill="#000000" fill-opacity="0.95">${renderTokenTspans(lineTokens, true)}</text>
          <text x="360" y="${ly}" xml:space="preserve" font-family="Noto Sans Display" font-size="38" font-weight="900" text-anchor="middle" stroke="#000000" stroke-width="8" stroke-linejoin="round" paint-order="stroke fill">${renderTokenTspans(lineTokens, false)}</text>
        `;
      })
      .join('\n');
  }

  // Diferenciación sutil según layout Bento rotado
  const cornerAccentSvg =
    colors.layout === 'BENTO_TARJETA_FLOTANTE'
      ? `<rect x="16" y="16" width="688" height="1248" rx="28" fill="none" stroke="${colors.acento_primario}" stroke-opacity="0.28" stroke-width="2"/>`
      : colors.layout === 'BENTO_SPLIT_COMPARATIVO'
      ? `<line x1="24" y1="252" x2="696" y2="252" stroke="${colors.acento_primario}" stroke-opacity="0.45" stroke-width="2" stroke-dasharray="10 6"/>`
      : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${VIDEO_WIDTH}" height="${VIDEO_HEIGHT}" viewBox="0 0 ${VIDEO_WIDTH} ${VIDEO_HEIGHT}">
  <defs>
    <linearGradient id="dynBg" x1="0" y1="0" x2="0.4" y2="1">
      <stop offset="0%" stop-color="${colors.fondo}"/>
      <stop offset="52%" stop-color="${colors.tarjetas}"/>
      <stop offset="100%" stop-color="${colors.fondo}"/>
    </linearGradient>
    <radialGradient id="topGlow" cx="50%" cy="10%" r="55%">
      <stop offset="0%" stop-color="${colors.acento_primario}" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="${colors.fondo}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="bottomGlow" cx="50%" cy="86%" r="48%">
      <stop offset="0%" stop-color="${colors.acento_secundario}" stop-opacity="0.20"/>
      <stop offset="100%" stop-color="${colors.fondo}" stop-opacity="0"/>
    </radialGradient>
    <clipPath id="paymentsClip">
      <rect x="28" y="814" width="664" height="128" rx="20"/>
    </clipPath>
  </defs>

  <!-- Fondo Dinámico Rotativo (6 paletas HEX) -->
  <rect width="${VIDEO_WIDTH}" height="${VIDEO_HEIGHT}" fill="url(#dynBg)"/>
  <rect width="${VIDEO_WIDTH}" height="${VIDEO_HEIGHT}" fill="url(#topGlow)"/>
  <rect width="${VIDEO_WIDTH}" height="${VIDEO_HEIGHT}" fill="url(#bottomGlow)"/>
  ${cornerAccentSvg}

  <!-- Partículas Neón Flotantes Animadas -->
  ${buildFloatingParticlesSvg(colors, tSec)}

  <!-- Barra de Progreso Continua Superior + Indicador de Escena -->
  <rect x="24" y="18" width="672" height="8" rx="4" fill="#ffffff" fill-opacity="0.12"/>
  <rect x="24" y="18" width="${progressBarW}" height="8" rx="4" fill="${colors.acento_primario}"/>
  <text x="28" y="44" fill="${colors.acento_secundario}" font-family="JetBrains Mono" font-size="12" font-weight="bold">${sceneTitles[state.sceneIndex - 1]}</text>
  <text x="692" y="44" fill="#cbd5e1" font-family="JetBrains Mono" font-size="12" font-weight="bold" text-anchor="end">GAMERECHARGES BOLIVIA</text>

  <!-- ================= ESCENA 1: CABECERA VECTORIAL LIMPIA (CERO CUADROS NEGROS CON "S") ================= -->
  <g opacity="${state.cardOpacity.header}" ${headerTransform ? `transform="${headerTransform}"` : ''}>
    <rect x="28" y="56" width="664" height="184" rx="22" fill="${colors.tarjetas}" fill-opacity="0.92" stroke="${colors.acento_primario}" stroke-width="2.2"/>

    <!-- Insignia 100% ORIGINAL + Modalidad Dinámica -->
    <rect x="48" y="74" width="142" height="28" rx="9" fill="${colors.acento_primario}"/>
    <text x="119" y="93" fill="#070B14" font-family="Noto Sans Display" font-size="13" font-weight="900" text-anchor="middle">✓ 100% ORIGINAL</text>

    <rect x="200" y="74" width="318" height="28" rx="9" fill="${colors.fondo}" stroke="${colors.acento_secundario}" stroke-width="1.4"/>
    <text x="359" y="93" fill="${colors.texto_destacado}" font-family="Noto Sans Display" font-size="13" font-weight="bold" text-anchor="middle">${escapeXml(modalityLabel.toUpperCase().slice(0, 32))}</text>

    <!-- Nombre del Producto con Tipografía Display Gruesa -->
    <text x="48" y="154" fill="#ffffff" font-family="Noto Sans Display" font-size="${productName.length > 16 ? '40' : '48'}" font-weight="900">${escapeXml(productName.slice(0, 22))}</text>
    <text x="48" y="186" fill="${colors.acento_secundario}" font-family="Noto Sans Display" font-size="18" font-weight="bold">Entrega inmediata en Bolivia · Garantía real</text>
    <text x="48" y="216" fill="#94a3b8" font-family="JetBrains Mono" font-size="13">Modalidad oficial: ${escapeXml(modalityLabel)}</text>

    <!-- Emblema Vectorial Limpio por Categoría (Audio / 4K / Gaming / Pro) -->
    ${buildCategoryVectorEmblemSvg(productInfo, colors, tSec)}
  </g>

  <!-- ================= ESCENA 2: TARJETA DE PRECIOS EN BS (SCALE 1.04 + PULSO NEÓN) ================= -->
  <g opacity="${state.cardOpacity.pricing}" ${pricingTransform ? `transform="${pricingTransform}"` : ''}>
    ${
      state.sceneIndex === 2
        ? `<rect x="22" y="258" width="676" height="288" rx="26" fill="${colors.acento_primario}" fill-opacity="${pricingGlowOpacity}"/>`
        : ''
    }
    <rect x="28" y="264" width="664" height="276" rx="22" fill="${colors.tarjetas}" fill-opacity="0.96" stroke="${state.sceneIndex === 2 ? colors.texto_destacado : colors.acento_primario}" stroke-width="${pricingStrokeW}"/>
    <text x="48" y="300" fill="${colors.texto_destacado}" font-family="Noto Sans Display" font-size="21" font-weight="900" letter-spacing="0.8">PRECIOS OFICIALES EN BOLIVIANOS</text>
    <rect x="448" y="278" width="224" height="30" rx="10" fill="${colors.fondo}" stroke="${colors.acento_secundario}" stroke-width="1.3"/>
    <text x="560" y="298" fill="#ffffff" font-family="Noto Sans Display" font-size="12.5" font-weight="bold" text-anchor="middle">${escapeXml(modalityLabel.slice(0, 26))}</text>
    <line x1="48" y1="322" x2="672" y2="322" stroke="#ffffff" stroke-opacity="0.12" stroke-width="1.2"/>
    ${priceItemsSvg}
  </g>

  <!-- ================= ESCENA 3: TARJETA DE 3 PASOS DE COMPRA (RESALTADO CADA 3 SEGUNDOS) ================= -->
  <g opacity="${state.cardOpacity.steps}">
    <rect x="28" y="558" width="664" height="240" rx="22" fill="${colors.tarjetas}" fill-opacity="0.95" stroke="${state.sceneIndex === 3 ? colors.texto_destacado : colors.acento_primario}" stroke-width="${state.sceneIndex === 3 ? '3.2' : '1.8'}"/>
    <text x="48" y="594" fill="${colors.acento_primario}" font-family="Noto Sans Display" font-size="20" font-weight="900" letter-spacing="0.6">CÓMO COMPRAR EN 3 PASOS SIMPLES</text>
    <text x="672" y="594" fill="${colors.texto_destacado}" font-family="JetBrains Mono" font-size="13" font-weight="bold" text-anchor="end">${state.sceneIndex === 3 ? `PASO ${state.activeStepIndex + 1} ACTIVO` : 'SIN VUELTAS'}</text>
    <line x1="48" y1="608" x2="672" y2="608" stroke="#ffffff" stroke-opacity="0.12" stroke-width="1.2"/>
    ${stepsRowsSvg}
  </g>

  <!-- ================= ESCENA 4: PAGOS EN BOLIVIA (BRILLO DESLIZANTE) ================= -->
  <g opacity="${state.cardOpacity.payments}">
    <rect x="28" y="814" width="664" height="128" rx="20" fill="${colors.tarjetas}" fill-opacity="0.95" stroke="${state.sceneIndex === 4 ? colors.texto_destacado : colors.acento_primario}" stroke-width="${state.sceneIndex === 4 ? '3.2' : '1.8'}"/>
    <text x="48" y="846" fill="${colors.acento_secundario}" font-family="Noto Sans Display" font-size="18" font-weight="900">PAGOS EN BOLIVIA · 0% RECARGO OCULTO</text>

    <rect x="48" y="864" width="198" height="58" rx="12" fill="${colors.fondo}" stroke="${colors.acento_primario}" stroke-width="1.6"/>
    <text x="147" y="891" fill="#ffffff" font-family="Noto Sans Display" font-size="16" font-weight="900" text-anchor="middle">QR SIMPLE</text>
    <text x="147" y="910" fill="${colors.acento_secundario}" font-family="Noto Sans Display" font-size="11.5" text-anchor="middle">Cualquier Banco BO</text>

    <rect x="261" y="864" width="198" height="58" rx="12" fill="${colors.fondo}" stroke="${colors.acento_primario}" stroke-width="1.6"/>
    <text x="360" y="891" fill="#ffffff" font-family="Noto Sans Display" font-size="16" font-weight="900" text-anchor="middle">YAPE BOLIVIA</text>
    <text x="360" y="910" fill="${colors.acento_secundario}" font-family="Noto Sans Display" font-size="11.5" text-anchor="middle">Confirmación rápida</text>

    <rect x="474" y="864" width="198" height="58" rx="12" fill="${colors.fondo}" stroke="${colors.acento_primario}" stroke-width="1.6"/>
    <text x="573" y="891" fill="#ffffff" font-family="Noto Sans Display" font-size="16" font-weight="900" text-anchor="middle">BINANCE PAY</text>
    <text x="573" y="910" fill="${colors.acento_secundario}" font-family="Noto Sans Display" font-size="11.5" text-anchor="middle">Alias xzjhoel · USDT</text>

    ${paymentsShimmerSvg}
  </g>

  <!-- ================= ESCENA 5: BOTÓN WHATSAPP ZOOM-IN + PULSO + NOTIFICACIÓN ENTRANTE ================= -->
  <g opacity="${state.cardOpacity.whatsapp}" ${waTransform ? `transform="${waTransform}"` : ''}>
    ${
      state.sceneIndex === 5
        ? `<rect x="${28 - pulseRingExpand}" y="${966 - pulseRingExpand}" width="${664 + pulseRingExpand * 2}" height="${104 + pulseRingExpand * 2}" rx="28" fill="none" stroke="#10B981" stroke-opacity="${pulseRingOpacity}" stroke-width="3.5"/>`
        : ''
    }
    <rect x="28" y="966" width="664" height="104" rx="22" fill="#064E3B" stroke="#10B981" stroke-width="${state.sceneIndex === 5 ? '3.5' : '2'}"/>
    <circle cx="88" cy="1018" r="30" fill="#10B981"/>
    <text x="88" y="1028" fill="#041019" font-family="Noto Sans Display" font-size="24" font-weight="900" text-anchor="middle">WA</text>
    <text x="136" y="1004" fill="#A7F3D0" font-family="Noto Sans Display" font-size="15" font-weight="bold">ESCRIBE AHORA AL WHATSAPP OFICIAL</text>
    <text x="136" y="1046" fill="#ffffff" font-family="JetBrains Mono" font-size="36" font-weight="bold">${escapeXml(whatsappDisplay)}</text>

    ${
      state.whatsappNotifPop > 0.05
        ? `
          <g opacity="${state.whatsappNotifPop.toFixed(2)}">
            <rect x="444" y="${waNotifY}" width="236" height="36" rx="18" fill="${colors.texto_destacado}" stroke="#070B14" stroke-width="2"/>
            <circle cx="464" cy="${waNotifY + 18}" r="6" fill="#10B981"/>
            <text x="568" y="${waNotifY + 23}" fill="#070B14" font-family="Noto Sans Display" font-size="13" font-weight="900" text-anchor="middle">1 MENSAJE · ENTREGA 5 MIN</text>
          </g>
        `
        : ''
    }
  </g>

  <!-- ================= SUBTÍTULOS DINÁMICOS CENTRADOS TIPO TIKTOK ================= -->
  <g>
    ${tiktokSubtitleSvg}
  </g>
</svg>`;
}

module.exports = {
  VIDEO_WIDTH,
  VIDEO_HEIGHT,
  HARD_MAX_VIDEO_SECONDS,
  AUDIO_TAIL_PADDING_SECONDS,
  resolveGeneralModalityLabel,
  computeExactVideoDuration,
  computeSceneTimelineState,
  buildTimedTikTokSubtitles,
  getActiveSubtitleChunk,
  resolveDynamicPaletteColors,
  renderAnimatedVideoSvgFrame,
  pickNextDynamicVideoThemeAndLayout,
};
