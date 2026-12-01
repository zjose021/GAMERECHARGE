/**
 * Suite Comercial IA, Bóveda y Control Financiero (/models/adminAiSuite.js)
 *
 * Incluye:
 * 1. Generador IA de Pósters e Imágenes Promocionales 1080x1350 (Estilo Póster Neón Bento · PNG + JPG)
 * 2. Asistente IA de Respuestas Rápidas para WhatsApp en el Panel Admin (correo + clave + PIN + vencimiento + reglas)
 * 3. Pronóstico IA de Stock para Fin de Semana (análisis Lunes a Jueves vs Bóveda libre -> alerta viernes)
 * 4. Calendario Visual de Vencimientos del Mes en el Admin (perfiles por día + Bs por cobrar)
 * 5. Modo "Pedido Rápido de Mostrador / WhatsApp" en 10 Segundos (descuenta Bóveda, factura con QR, GamerPoints y WhatsApp)
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { GoogleGenAI, ThinkingLevel } = require('@google/genai');
const {
  getBrandNeonTheme,
  resolveProductForVideo,
  sanitizeAntiAiCopy,
} = require('./aiVideoStudio');
const { buildInvoiceBaseData } = require('./invoiceGenerator');
const { DEFAULT_WHATSAPP_NUMBER, cleanPhoneNumber } = require('./discord');
const {
  linkPurchaseToUserHistory,
  auditVaultSlotsAndStatuses,
} = require('./coreOrchestrator');

const TEXT_MODEL = 'gemini-4-hydrogen';
const GENERATED_POSTERS_DIR = path.join(__dirname, '..', 'public', 'uploads', 'ai-posters');

function ensurePostersDir() {
  if (!fs.existsSync(GENERATED_POSTERS_DIR)) {
    fs.mkdirSync(GENERATED_POSTERS_DIR, { recursive: true });
  }
}

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatBsClean(amount) {
  const n = Number(amount || 0);
  if (!Number.isFinite(n)) return '0,00';
  return n.toFixed(2).replace('.', ',');
}

function formatBoliviaIsoDate(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/La_Paz',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(safe);
    const map = {};
    for (const p of parts) map[p.type] = p.value;
    return `${map.year}-${map.month}-${map.day}`;
  } catch {
    return safe.toISOString().slice(0, 10);
  }
}

function formatDisplayDateEs(isoDate) {
  const raw = String(isoDate || '').trim();
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return raw || 'Según plan contratado';
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function formatWhatsappDisplay(rawPhone) {
  const digits = cleanPhoneNumber(rawPhone, DEFAULT_WHATSAPP_NUMBER);
  if (digits.startsWith('591') && digits.length === 11) {
    return `+591 ${digits.slice(3)}`;
  }
  return `+${digits}`;
}

function loadLocalImageDataUri(imagePathRel) {
  try {
    if (!imagePathRel) return null;
    const rel = String(imagePathRel).replace(/^\/+/, '');
    const full = path.join(__dirname, '..', 'public', rel);
    if (!fs.existsSync(full)) return null;
    const ext = path.extname(full).toLowerCase();
    const mime =
      ext === '.png'
        ? 'image/png'
        : ext === '.webp'
        ? 'image/webp'
        : 'image/jpeg';
    const b64 = fs.readFileSync(full).toString('base64');
    return `data:${mime};base64,${b64}`;
  } catch {
    return null;
  }
}

function parsePlanDurationDays(packageName = '', section = 'streaming') {
  const lower = String(packageName || '').toLowerCase();
  if (/2\s*a[ñn]os|24\s*meses|bianual/i.test(lower)) return 730;
  if (/1\s*a[ñn]o|anual|12\s*meses|365/i.test(lower)) return 365;
  if (/6\s*meses|semestral|180/i.test(lower)) return 180;
  if (/3\s*meses|trimestral|90/i.test(lower)) return 90;
  if (/2\s*meses|60/i.test(lower)) return 60;
  if (/semanal|7\s*d[ií]as/i.test(lower)) return 7;
  if (/1\s*mes|mensual|30\s*d[ií]as/i.test(lower)) return 30;
  return section === 'streaming' || section === 'software' ? 30 : 0;
}

function addDaysToIsoDate(baseIso, days) {
  const safeBase = String(baseIso || formatBoliviaIsoDate()).slice(0, 10);
  const parts = safeBase.split('-').map(Number);
  const dt = new Date(Date.UTC(parts[0] || 2026, (parts[1] || 1) - 1, parts[2] || 1));
  dt.setUTCDate(dt.getUTCDate() + Math.max(1, Number(days) || 30));
  return dt.toISOString().slice(0, 10);
}

// ============================================================================
// 1. GENERADOR IA DE PÓSTERS PROMOCIONALES 1080x1350 (ESTILO PÓSTER NEÓN BENTO)
// ============================================================================

/**
 * Construye el SVG de alta resolución 1080x1350 con diseño Póster Neón Bento
 * para un producto individual o un combo de 2+ productos (estados de WhatsApp / IG / FB).
 */
function buildNeonBentoPosterSvg({
  primaryProduct,
  comboProducts = [],
  flashSale = null,
  customHeadline = '',
  customBadge = '',
  settings = {},
}) {
  const W = 1080;
  const H = 1350;
  const theme = getBrandNeonTheme(primaryProduct);
  const whatsappDisplay = formatWhatsappDisplay(
    (settings && settings.whatsappNumber) || DEFAULT_WHATSAPP_NUMBER
  );
  const storeName = (settings && settings.storeName) || 'GAMERECHARGES BOLIVIA';
  const isCombo = Array.isArray(comboProducts) && comboProducts.length > 0;
  const isFlash = Boolean(flashSale && Number(flashSale.offerPriceBs) > 0);

  const heroTitle = sanitizeAntiAiCopy(
    customHeadline ||
      (isCombo
        ? `COMBO ${primaryProduct.name.split(' ')[0].toUpperCase()} + ${comboProducts
            .map((p) => p.name.split(' ')[0].toUpperCase())
            .join(' + ')}`
        : primaryProduct.name.toUpperCase())
  ).slice(0, 34);

  const topPill = sanitizeAntiAiCopy(
    customBadge ||
      (isFlash
        ? flashSale.flashBadge || 'OFERTA RELÁMPAGO · TIEMPO LIMITADO'
        : isCombo
        ? 'COMBO OFICIAL BOLIVIA · AHORRO INMEDIATO'
        : 'STREAMING & RECARGAS 4K · BOLIVIA')
  ).slice(0, 44);

  const plans = Array.isArray(primaryProduct.plans) ? primaryProduct.plans.slice(0, 3) : [];
  const mainPlan = plans[0] || {
    name: 'Plan Oficial',
    accountType: 'Entrega Directa',
    durationLabel: '30 días',
    priceBs: 15,
  };

  let spotlightPriceBs = Number(mainPlan.priceBs || 0);
  let spotlightOldBs = 0;
  let spotlightSub = `${mainPlan.accountType} · ${mainPlan.durationLabel}`;

  if (isFlash) {
    spotlightPriceBs = Number(flashSale.offerPriceBs || spotlightPriceBs);
    spotlightOldBs = Number(flashSale.originalPriceBs || 0);
    spotlightSub = flashSale.offerSubtitle || 'PRECIO PROMOCIONAL SOLO HOY';
  } else if (isCombo) {
    const comboList = [primaryProduct, ...comboProducts];
    const sumBs = comboList.reduce((acc, p) => {
      const firstPrice =
        p && Array.isArray(p.plans) && p.plans[0] ? Number(p.plans[0].priceBs || 0) : 0;
      return acc + firstPrice;
    }, 0);
    const disc = comboList.length >= 4 ? 25 : comboList.length === 3 ? 15 : 8;
    spotlightOldBs = Number(sumBs.toFixed(2));
    spotlightPriceBs = Number(Math.max(1, sumBs - disc).toFixed(2));
    spotlightSub = `DESCUENTO COMBO -${disc} BS INCLUIDO`;
  }

  const savingsPct =
    spotlightOldBs > spotlightPriceBs
      ? Math.round(((spotlightOldBs - spotlightPriceBs) / spotlightOldBs) * 100)
      : 0;

  const imgUri = loadLocalImageDataUri(primaryProduct.image);
  const accent = isFlash ? '#f59e0b' : theme.accent || '#ef4444';
  const accentGlow = isFlash ? '#fbbf24' : theme.accentGlow || '#ff4d5a';
  const accentDark = isFlash ? '#451a03' : theme.accentDark || '#3b070a';
  const brandLetter = escapeXml(String(primaryProduct.name || 'G').trim().charAt(0).toUpperCase());

  const featureBullets =
    primaryProduct.section === 'games'
      ? [
          'Recarga directa por ID sin contraseña',
          'Acreditación rápida en minutos en Bolivia',
          'Sin recargos ocultos · Precio final en Bs',
          'Soporte directo en caja 09:00 a 23:30 BOT',
        ]
      : [
          'Calidad 4K Ultra HD + HDR sin cortes',
          'Perfil privado con PIN o cuenta completa',
          'Garantía real durante todo el plan contratado',
          'Entrega inmediata tras confirmar tu QR / Yape',
        ];

  const termsLines =
    primaryProduct.section === 'games'
      ? [
          'Verifica tu ID de jugador antes de enviar el QR.',
          'Recibo oficial #GR y factura verificable con QR.',
          'Suma GamerPoints en cada compra para descuentos.',
        ]
      : [
          '1 dispositivo simultáneo por perfil asignado.',
          'No cambiar correo ni clave en perfiles compartidos.',
          'Reemplazo inmediato desde Bóveda si hay caída.',
        ];

  // Construir filas de planes (Bento central derecho o grilla inferior)
  const planRowsSvg = isCombo
    ? [primaryProduct, ...comboProducts]
        .slice(0, 4)
        .map((cp, idx) => {
          const pk = (cp.plans && cp.plans[0]) || { name: 'Plan base', priceBs: 0 };
          const y = 515 + idx * 54;
          return `
            <rect x="64" y="${y}" width="456" height="44" rx="12" fill="#0d111a" stroke="${accent}" stroke-opacity="0.35" stroke-width="1.5"/>
            <text x="82" y="${y + 28}" fill="#ffffff" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="18" font-weight="700">${escapeXml(
            cp.name.slice(0, 26)
          )}</text>
            <text x="502" y="${y + 28}" text-anchor="end" fill="${accentGlow}" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="19" font-weight="800">${escapeXml(
            formatBsClean(pk.priceBs)
          )} Bs</text>
          `;
        })
        .join('')
    : plans
        .map((pl, idx) => {
          const y = 515 + idx * 72;
          return `
            <rect x="64" y="${y}" width="456" height="60" rx="14" fill="#0d111a" stroke="${
            idx === 0 ? accent : 'rgba(255,255,255,0.14)'
          }" stroke-width="${idx === 0 ? '2' : '1.2'}"/>
            <text x="84" y="${y + 26}" fill="#ffffff" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="17" font-weight="700">${escapeXml(
            String(pl.name || '').slice(0, 30)
          )}</text>
            <text x="84" y="${y + 47}" fill="#94a3b8" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="13" font-weight="600">${escapeXml(
            `${pl.accountType} · ${pl.durationLabel}`.slice(0, 38)
          )}</text>
            <text x="502" y="${y + 38}" text-anchor="end" fill="${accentGlow}" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="22" font-weight="900">${escapeXml(
            `${pl.priceBs} Bs`
          )}</text>
          `;
        })
        .join('');

  const featuresSvg = featureBullets
    .map((feat, idx) => {
      const y = 852 + idx * 46;
      return `
        <circle cx="88" cy="${y - 6}" r="11" fill="${accent}" fill-opacity="0.22" stroke="${accentGlow}" stroke-width="1.6"/>
        <text x="88" y="${y - 1}" text-anchor="middle" fill="${accentGlow}" font-family="DejaVu Sans, sans-serif" font-size="14" font-weight="800">✓</text>
        <text x="112" y="${y}" fill="#f1f5f9" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="17" font-weight="600">${escapeXml(
        feat
      )}</text>
      `;
    })
    .join('');

  const termsSvg = termsLines
    .map((line, idx) => {
      const y = 1094 + idx * 34;
      return `
        <circle cx="574" cy="${y - 6}" r="4" fill="${accentGlow}"/>
        <text x="590" y="${y}" fill="#cbd5e1" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="14.5" font-weight="500">${escapeXml(
        line
      )}</text>
      `;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <radialGradient id="bgGlowTop" cx="50%" cy="16%" r="58%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.34"/>
      <stop offset="55%" stop-color="${accentDark}" stop-opacity="0.18"/>
      <stop offset="100%" stop-color="#05060a" stop-opacity="1"/>
    </radialGradient>
    <radialGradient id="bgGlowBottom" cx="80%" cy="85%" r="48%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.20"/>
      <stop offset="100%" stop-color="#05060a" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="priceCardGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${accentDark}" stop-opacity="0.92"/>
      <stop offset="100%" stop-color="#0b0d14" stop-opacity="0.98"/>
    </linearGradient>
    <clipPath id="artClip">
      <rect x="64" y="230" width="456" height="236" rx="22"/>
    </clipPath>
  </defs>

  <!-- Fondo cinematográfico oscuro + grid sutil -->
  <rect width="${W}" height="${H}" fill="#05060a"/>
  <rect width="${W}" height="${H}" fill="url(#bgGlowTop)"/>
  <rect width="${W}" height="${H}" fill="url(#bgGlowBottom)"/>
  <rect x="24" y="24" width="${W - 48}" height="${H - 48}" rx="32" fill="none" stroke="${accent}" stroke-opacity="0.32" stroke-width="2"/>

  <!-- Encabezado superior -->
  <rect x="64" y="54" width="520" height="38" rx="19" fill="${accent}" fill-opacity="0.16" stroke="${accentGlow}" stroke-opacity="0.6" stroke-width="1.5"/>
  <text x="86" y="79" fill="${accentGlow}" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="16" font-weight="800" letter-spacing="1.4">${escapeXml(
    topPill
  )}</text>

  <text x="1016" y="79" text-anchor="end" fill="#e2e8f0" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="16" font-weight="800" letter-spacing="1.2">${escapeXml(
    storeName.toUpperCase()
  )}</text>

  <!-- Título Hero Póster Neón -->
  <text x="64" y="158" fill="#ffffff" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="60" font-weight="900" letter-spacing="-1">${escapeXml(
    heroTitle
  )}</text>
  <text x="64" y="198" fill="#cbd5e1" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="19" font-weight="600">${escapeXml(
    isFlash
      ? 'OFERTA LIMITADA · PAGO EN BS POR QR SIMPLE, YAPE O BINANCE'
      : 'ENTREGA INMEDIATA EN BOLIVIA · GARANTÍA REAL Y SOPORTE DIRECTO'
  )}</text>

  <!-- Monograma Neón gigante a la derecha del título -->
  <rect x="916" y="106" width="100" height="100" rx="24" fill="${accentDark}" stroke="${accentGlow}" stroke-width="2.5"/>
  <text x="966" y="178" text-anchor="middle" fill="${accentGlow}" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="64" font-weight="900">${brandLetter}</text>

  <!-- BENTO IZQUIERDO SUPERIOR: Arte del Producto -->
  <rect x="64" y="230" width="456" height="236" rx="22" fill="#0d111a" stroke="${accent}" stroke-opacity="0.5" stroke-width="2"/>
  ${
    imgUri
      ? `<image href="${imgUri}" x="64" y="230" width="456" height="236" preserveAspectRatio="xMidYMid slice" clip-path="url(#artClip)"/>
         <rect x="64" y="230" width="456" height="236" rx="22" fill="rgba(5,6,10,0.28)" stroke="${accentGlow}" stroke-opacity="0.55" stroke-width="2"/>`
      : `<text x="292" y="366" text-anchor="middle" fill="${accentGlow}" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="76" font-weight="900">${brandLetter}</text>`
  }
  <rect x="84" y="416" width="276" height="34" rx="10" fill="rgba(5,6,10,0.88)" stroke="${accentGlow}" stroke-opacity="0.7" stroke-width="1.2"/>
  <text x="102" y="438" fill="#ffffff" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="14" font-weight="800">CALIDAD VERIFICADA · BOLIVIA</text>

  <!-- BENTO DERECHO SUPERIOR: Spotlight Precio Neón -->
  <rect x="546" y="230" width="470" height="236" rx="22" fill="url(#priceCardGrad)" stroke="${accentGlow}" stroke-width="2.5"/>
  <text x="576" y="272" fill="${accentGlow}" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="16" font-weight="800" letter-spacing="1.6">${
    isFlash ? 'PRECIO OFERTA RELÁMPAGO' : isCombo ? 'PRECIO COMBO CON DESCUENTO' : 'PRECIO OFICIAL DESDE'
  }</text>
  ${
    spotlightOldBs > spotlightPriceBs
      ? `<text x="576" y="314" fill="#94a3b8" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="24" font-weight="700" text-decoration="line-through">Antes: ${escapeXml(
          formatBsClean(spotlightOldBs)
        )} Bs</text>
         <rect x="852" y="286" width="138" height="34" rx="10" fill="#10b981"/>
         <text x="921" y="309" text-anchor="middle" fill="#041019" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="16" font-weight="900">AHORRA ${savingsPct}%</text>`
      : `<text x="576" y="310" fill="#cbd5e1" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="18" font-weight="600">Precio final en Bolivianos · 0% comisiones</text>`
  }
  <text x="576" y="396" fill="#ffffff" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="78" font-weight="900">${escapeXml(
    formatBsClean(spotlightPriceBs)
  )} <tspan fill="${accentGlow}" font-size="42">Bs</tspan></text>
  <rect x="576" y="416" width="410" height="32" rx="10" fill="rgba(255,255,255,0.08)"/>
  <text x="592" y="438" fill="#f8fafc" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="15" font-weight="700">${escapeXml(
    spotlightSub.slice(0, 44)
  )}</text>

  <!-- SECCIÓN MEDIA IZQUIERDA: Planes / Integrantes del Combo -->
  <text x="64" y="502" fill="${accentGlow}" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="16" font-weight="800" letter-spacing="1.4">${
    isCombo ? 'SERVICIOS INCLUIDOS EN EL COMBO' : 'PLANES DISPONIBLES EN BOLIVIANOS'
  }</text>
  ${planRowsSvg}

  <!-- SECCIÓN MEDIA DERECHA: 3 Pilares Bento + Cómo Pedir -->
  <rect x="546" y="492" width="470" height="252" rx="22" fill="#0b0f18" stroke="rgba(255,255,255,0.12)" stroke-width="1.5"/>
  <text x="576" y="530" fill="#ffffff" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="18" font-weight="800">MÁS CALIDAD, ENTREGA AL TOQUE</text>

  <rect x="576" y="550" width="128" height="94" rx="14" fill="#121826" stroke="${accent}" stroke-opacity="0.45" stroke-width="1.5"/>
  <text x="640" y="592" text-anchor="middle" fill="${accentGlow}" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="24" font-weight="900">4K HD</text>
  <text x="640" y="622" text-anchor="middle" fill="#cbd5e1" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="13" font-weight="600">Ultra Nítido</text>

  <rect x="717" y="550" width="128" height="94" rx="14" fill="#121826" stroke="${accent}" stroke-opacity="0.45" stroke-width="1.5"/>
  <text x="781" y="592" text-anchor="middle" fill="#34d399" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="22" font-weight="900">100%</text>
  <text x="781" y="622" text-anchor="middle" fill="#cbd5e1" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="13" font-weight="600">Garantía Real</text>

  <rect x="858" y="550" width="128" height="94" rx="14" fill="#121826" stroke="${accent}" stroke-opacity="0.45" stroke-width="1.5"/>
  <text x="922" y="592" text-anchor="middle" fill="#38bdf8" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="22" font-weight="900">5 MIN</text>
  <text x="922" y="622" text-anchor="middle" fill="#cbd5e1" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="13" font-weight="600">Despacho</text>

  <text x="576" y="684" fill="#fbbf24" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="15" font-weight="800">MÉTODOS DE PAGO EN BOLIVIA:</text>
  <text x="576" y="714" fill="#ffffff" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="18" font-weight="700">QR Simple Bancos · Yape · Binance Pay</text>

  <!-- BENTO INFERIOR IZQUIERDO: Características -->
  <rect x="64" y="772" width="456" height="252" rx="22" fill="#0b0f18" stroke="${accent}" stroke-opacity="0.45" stroke-width="1.8"/>
  <text x="88" y="814" fill="${accentGlow}" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="17" font-weight="800" letter-spacing="1.2">BENEFICIOS INCLUIDOS</text>
  ${featuresSvg}

  <!-- BENTO INFERIOR DERECHO: Cómo Pedir en 3 Pasos -->
  <rect x="546" y="772" width="470" height="252" rx="22" fill="#0b0f18" stroke="rgba(255,255,255,0.14)" stroke-width="1.5"/>
  <text x="576" y="814" fill="#38bdf8" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="17" font-weight="800" letter-spacing="1.2">CÓMO PEDIR EN 3 PASOS</text>
  <text x="576" y="860" fill="#ffffff" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="17" font-weight="700">1. Escríbenos al WhatsApp o elige en la web</text>
  <text x="576" y="906" fill="#ffffff" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="17" font-weight="700">2. Paga exacto en Bs por QR Simple o Yape</text>
  <text x="576" y="952" fill="#ffffff" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="17" font-weight="700">3. Recibe tu acceso + factura oficial con QR</text>
  <rect x="576" y="974" width="410" height="32" rx="9" fill="rgba(16,185,129,0.14)" stroke="rgba(16,185,129,0.45)" stroke-width="1"/>
  <text x="781" y="995" text-anchor="middle" fill="#6ee7b7" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="14" font-weight="800">ATENCIÓN DIRECTA EN CAJA: 09:00 A 23:30 BOT</text>

  <!-- BENTO CONDICIONES / GARANTÍA -->
  <rect x="64" y="1046" width="456" height="148" rx="20" fill="${accentDark}" fill-opacity="0.45" stroke="${accent}" stroke-opacity="0.5" stroke-width="1.5"/>
  <text x="88" y="1084" fill="#fbbf24" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="16" font-weight="800">GARANTÍA Y SOPORTE PRIORITARIO</text>
  <text x="88" y="1118" fill="#f1f5f9" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="15" font-weight="600">Cada compra emite recibo #GR verificable.</text>
  <text x="88" y="1146" fill="#cbd5e1" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="15" font-weight="500">Si un perfil falla, lo reemplazamos al instante</text>
  <text x="88" y="1172" fill="#cbd5e1" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="15" font-weight="500">desde nuestra Bóveda sin costo extra.</text>

  <rect x="546" y="1046" width="470" height="148" rx="20" fill="#0b0f18" stroke="rgba(255,255,255,0.12)" stroke-width="1.5"/>
  <text x="574" y="1074" fill="#94a3b8" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="14" font-weight="800" letter-spacing="1.2">REGLAS DE USO Y CONDICIONES</text>
  ${termsSvg}

  <!-- FOOTER CALL-TO-ACTION WHATSAPP -->
  <rect x="64" y="1216" width="952" height="86" rx="22" fill="#0d1720" stroke="#10b981" stroke-width="2.2"/>
  <text x="94" y="1254" fill="#34d399" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="15" font-weight="800" letter-spacing="1.5">PIDE AHORA POR WHATSAPP OFICIAL BOLIVIA</text>
  <text x="94" y="1286" fill="#ffffff" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="30" font-weight="900">${escapeXml(
    whatsappDisplay
  )}</text>
  <rect x="676" y="1234" width="314" height="50" rx="14" fill="#10b981"/>
  <text x="833" y="1266" text-anchor="middle" fill="#041019" font-family="Noto Sans, DejaVu Sans, sans-serif" font-size="20" font-weight="900">SOLICITAR QR AHORA</text>
</svg>`;
}

/**
 * Renderiza el Póster Neón Bento 1080x1350 en ambos formatos: PNG y JPG de alta calidad.
 */
function generateNeonBentoPromoPoster({
  productSlug = '',
  comboSlugs = [],
  ideaPrompt = '',
  flashSale = null,
  customHeadline = '',
  customBadge = '',
  products = [],
  settings = {},
}) {
  ensurePostersDir();

  const hasFlashSale = Boolean(flashSale && Number(flashSale.offerPriceBs) > 0);
  const primaryProduct = resolveProductForVideo({
    ideaPrompt: hasFlashSale && productSlug ? '' : ideaPrompt,
    productSlug,
    products,
    settings,
  });

  const extraSlugs = Array.isArray(comboSlugs)
    ? comboSlugs.filter((s) => s && s !== primaryProduct.slug).slice(0, 3)
    : [];

  const comboProducts = extraSlugs
    .map((slug) =>
      resolveProductForVideo({
        productSlug: slug,
        products,
        settings,
      })
    )
    .filter(Boolean);

  const svgContent = buildNeonBentoPosterSvg({
    primaryProduct,
    comboProducts,
    flashSale,
    customHeadline,
    customBadge,
    settings,
  });

  const stamp = Date.now();
  const safeSlug =
    String(primaryProduct.slug || 'producto')
      .replace(/[^a-z0-9-_]/gi, '')
      .slice(0, 28) || 'producto';
  const suffix = comboProducts.length > 0 ? '-combo' : flashSale && flashSale.offerPriceBs ? '-oferta' : '';
  const baseName = `poster-${safeSlug}${suffix}-${stamp}`;

  const tempSvgPath = path.join('/tmp', `${baseName}.svg`);
  const pngPath = path.join(GENERATED_POSTERS_DIR, `${baseName}.png`);
  const jpgPath = path.join(GENERATED_POSTERS_DIR, `${baseName}.jpg`);

  fs.writeFileSync(tempSvgPath, svgContent, 'utf-8');
  try {
    execFileSync('ffmpeg', [
      '-y',
      '-loglevel',
      'error',
      '-i',
      tempSvgPath,
      '-vf',
      'scale=1080:1350',
      pngPath,
    ]);
    execFileSync('ffmpeg', [
      '-y',
      '-loglevel',
      'error',
      '-i',
      pngPath,
      '-q:v',
      '2',
      jpgPath,
    ]);
  } finally {
    try {
      if (fs.existsSync(tempSvgPath)) fs.unlinkSync(tempSvgPath);
    } catch {}
  }

  const labelName =
    comboProducts.length > 0
      ? `Combo ${primaryProduct.name} + ${comboProducts.map((p) => p.name).join(' + ')}`
      : primaryProduct.name;

  return {
    id: `poster_${stamp}`,
    createdAt: new Date(stamp).toISOString(),
    width: 1080,
    height: 1350,
    productSlug: primaryProduct.slug,
    productName: labelName,
    isCombo: comboProducts.length > 0,
    isFlashSale: Boolean(flashSale && Number(flashSale.offerPriceBs) > 0),
    pngUrl: `/uploads/ai-posters/${baseName}.png`,
    jpgUrl: `/uploads/ai-posters/${baseName}.jpg`,
    caption: `${labelName} en GAMERECHARGES Bolivia. Paga en Bs por QR Simple, Yape o Binance Pay. Pedidos al ${formatWhatsappDisplay(
      (settings && settings.whatsappNumber) || DEFAULT_WHATSAPP_NUMBER
    )}.`,
  };
}

// ============================================================================
// 2. ASISTENTE IA DE RESPUESTAS RÁPIDAS PARA WHATSAPP (ADMIN PEDIDOS / TICKETS)
// ============================================================================

/**
 * Redacta el mensaje exacto de entrega o soporte para WhatsApp con 1 clic:
 * incluye correo, contraseña, perfil, PIN, fecha de vencimiento y reglas de no cambiar contraseña.
 */
function buildQuickDeliveryWhatsappMessage({
  order = null,
  ticket = null,
  vaultMatch = null,
  settings = {},
  mode = 'delivery', // 'delivery' | 'warranty_swap' | 'followup'
} = {}) {
  const storeName = (settings && settings.storeName) || 'GAMERECHARGES';
  const clientName =
    (order && (order.userNick || order.customerName)) ||
    (ticket && (ticket.userNick || ticket.customerName)) ||
    'Cliente';
  const productName =
    (order && order.gameName) ||
    (ticket && ticket.gameName) ||
    (vaultMatch && vaultMatch.serviceName) ||
    'tu servicio digital';
  const packageName =
    (order && order.packageName) ||
    (ticket && ticket.packageName) ||
    '';
  const orderCode = (order && order.code) || (ticket && ticket.orderCode) || '';
  const phone = cleanPhoneNumber(
    (order && order.whatsapp) || (ticket && ticket.whatsapp) || '',
    DEFAULT_WHATSAPP_NUMBER
  );

  const email =
    (vaultMatch && vaultMatch.email) ||
    (order && order.deliveredEmail) ||
    '';
  const password =
    (vaultMatch && vaultMatch.password) ||
    (order && order.deliveredPassword) ||
    '';
  const profileLabel =
    (vaultMatch && vaultMatch.profileLabel) ||
    (order && order.deliveredProfile) ||
    '';
  const pin =
    (vaultMatch && vaultMatch.pin) ||
    (order && order.deliveredPin) ||
    (order && order.customerSupportPin) ||
    '';
  const expiresAt =
    (vaultMatch && vaultMatch.expiresAt) ||
    (order && order.expiresAt) ||
    '';
  const formattedExpiry = expiresAt
    ? formatDisplayDateEs(expiresAt)
    : 'Según duración del plan contratado';

  const isGameOrRecharge =
    /free fire|roblox|mobile legends|blood strike|brawl|pubg|valorant|diamantes|robux/i.test(
      `${productName} ${packageName}`
    );

  let lines = [];

  if (mode === 'warranty_swap') {
    lines = [
      `Hola ${clientName}, te saludamos de ${storeName}.`,
      `Ya aplicamos tu garantía${orderCode ? ` del pedido ${orderCode}` : ''} para *${productName}* sin costo adicional.`,
      '',
      '*Nuevos datos de acceso:*',
      `Correo: ${email || '[Colocar correo de reemplazo]'}`,
      `Contraseña: ${password || '[Colocar contraseña]'}`,
      profileLabel ? `Perfil asignado: ${profileLabel}` : null,
      pin ? `PIN del perfil: ${pin}` : null,
      `Vencimiento vigente: ${formattedExpiry}`,
      '',
      '*Reglas importantes para mantener tu garantía:*',
      '- No cambiar el correo ni la contraseña de la cuenta.',
      '- Usar únicamente tu perfil asignado y en 1 dispositivo a la vez.',
      '- No borrar ni editar otros perfiles.',
      '',
      'Confírmanos por favor apenas puedas ingresar.',
    ].filter((l) => l !== null);
  } else if (isGameOrRecharge && !email) {
    lines = [
      `Hola ${clientName}, tu recarga en *${storeName}* ya fue entregada con éxito.`,
      orderCode ? `Pedido: ${orderCode}` : null,
      `Producto: ${productName}${packageName ? ` (${packageName})` : ''}`,
      order && order.playerId ? `ID / Destino acreditado: ${order.playerId}` : null,
      order && Number(order.gpEarnedTotal || 0) > 0
        ? `GamerPoints sumados: +${order.gpEarnedTotal} GP`
        : null,
      '',
      'Ya puedes revisar tu cuenta dentro del juego. ¡Gracias por tu preferencia!',
    ].filter((l) => l !== null);
  } else {
    lines = [
      `Hola ${clientName}, gracias por tu compra en *${storeName}*.`,
      `Aquí tienes tus accesos de *${productName}*${packageName ? ` (${packageName})` : ''}${
        orderCode ? ` · Pedido ${orderCode}` : ''
      }:`,
      '',
      `Correo: ${email || '[Completar correo de Bóveda]'}`,
      `Contraseña: ${password || '[Completar clave]'}`,
      profileLabel ? `Perfil: ${profileLabel}` : 'Perfil: Perfil asignado',
      `PIN: ${pin || 'Sin PIN / Personal'}`,
      `Fecha de vencimiento: ${formattedExpiry}`,
      '',
      '*Reglas de garantía (importante):*',
      '- No cambiar contraseña ni correo de la cuenta.',
      '- No modificar nombre, PIN ni configuraciones de otros perfiles.',
      '- Usar solo 1 dispositivo simultáneo por perfil contratado.',
      '',
      'Guarda este chat para renovaciones o soporte prioritario. ¡Disfrútalo!',
    ].filter((l) => l !== null);
  }

  const message = lines.join('\n');
  return {
    phone,
    hasCredentials: Boolean(email),
    message,
    whatsappUrl: `https://wa.me/${phone}?text=${encodeURIComponent(message)}`,
  };
}

async function draftQuickWhatsappReplyWithGemini({
  order = null,
  ticket = null,
  vaultMatch = null,
  settings = {},
  mode = 'delivery',
  extraInstruction = '',
} = {}) {
  const base = buildQuickDeliveryWhatsappMessage({
    order,
    ticket,
    vaultMatch,
    settings,
    mode,
  });

  const ai = getGeminiClient();
  if (!ai || !extraInstruction) {
    return { ...base, aiEnhanced: false };
  }

  try {
    const prompt = [
      'Ajusta ligeramente el siguiente mensaje de WhatsApp para un cliente de Bolivia manteniendo TODOS los datos exactos (correo, contraseña, perfil, PIN, fecha de vencimiento y reglas de no cambiar contraseña).',
      `Instrucción adicional del admin: ${extraInstruction}`,
      'Mensaje base:',
      base.message,
      'Devuelve únicamente el mensaje listo para enviar por WhatsApp, natural, amable y directo.',
    ].join('\n');

    const response = await Promise.race([
      ai.models.generateContent({
        model: TEXT_MODEL,
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'Eres el encargado de entregas de GAMERECHARGES Bolivia. Nunca inventes credenciales ni elimines el correo, clave, PIN, fecha de vencimiento ni las reglas de garantía.',
        },
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 4500)),
    ]);

    const text = String((response && response.text) || '').trim();
    if (text && text.length > 20) {
      return {
        ...base,
        message: text,
        whatsappUrl: `https://wa.me/${base.phone}?text=${encodeURIComponent(text)}`,
        aiEnhanced: true,
      };
    }
  } catch (err) {
    console.warn('[QUICK WA AI NOTICE]:', err.message);
  }

  return { ...base, aiEnhanced: false };
}

// ============================================================================
// 3. PRONÓSTICO IA DE STOCK PARA FIN DE SEMANA (ANÁLISIS LUNES A JUEVES)
// ============================================================================

function normalizeServiceBucket(rawName = '', rawSlug = '') {
  const text = `${rawName} ${rawSlug}`.toLowerCase();
  if (text.includes('netflix')) return { key: 'netflix', label: 'Netflix 4K', unit: 'perfiles' };
  if (text.includes('spotify')) return { key: 'spotify', label: 'Spotify Premium', unit: 'cuentas' };
  if (text.includes('youtube')) return { key: 'youtube-premium', label: 'YouTube Premium', unit: 'cuentas' };
  if (text.includes('disney')) return { key: 'disney-plus', label: 'Disney+ Premium', unit: 'perfiles' };
  if (text.includes('max') || text.includes('hbo')) return { key: 'max', label: 'HBO Max', unit: 'perfiles' };
  if (text.includes('prime')) return { key: 'prime-video', label: 'Prime Video', unit: 'perfiles' };
  if (text.includes('crunchy')) return { key: 'crunchyroll', label: 'Crunchyroll', unit: 'perfiles' };
  if (text.includes('capcut')) return { key: 'capcut-pro-1-ano', label: 'CapCut Pro', unit: 'cuentas' };
  if (text.includes('canva')) return { key: 'canva-pro-1-ano', label: 'Canva Pro', unit: 'cuentas' };
  if (text.includes('free fire') || text.includes('free-fire')) return { key: 'free-fire', label: 'Free Fire', unit: 'recargas' };
  if (text.includes('roblox')) return { key: 'roblox', label: 'Roblox', unit: 'pines' };
  const clean = String(rawName || rawSlug || 'Otros').trim().slice(0, 26);
  const key = clean.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return { key, label: clean, unit: 'unidades' };
}

function getBoliviaDayOfWeek(dateInput) {
  const d = dateInput ? new Date(dateInput) : new Date();
  if (Number.isNaN(d.getTime())) return -1;
  // Bolivia es UTC-4 fijo (sin horario de verano)
  const bo = new Date(d.getTime() - 4 * 60 * 60 * 1000);
  return bo.getUTCDay(); // 0=Dom, 1=Lun, 2=Mar, 3=Mié, 4=Jue, 5=Vie, 6=Sáb
}

/**
 * Analiza ventas de Lunes a Jueves (últimos 14 días para estabilidad + semana actual)
 * y compara contra slots libres en la Bóveda para emitir la recomendación del viernes.
 */
function buildWeekendStockForecast({
  orders = [],
  manualRenewals = [],
  streamingVault = [],
  products = [],
  nowDate = new Date(),
} = {}) {
  const nowMs = new Date(nowDate).getTime();
  const windowMs = 21 * 24 * 60 * 60 * 1000; // últimos 21 días (hasta 3 ciclos Lun-Jue)
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

  const statsMap = new Map();

  function ensureBucket(name, slug) {
    const bucket = normalizeServiceBucket(name, slug);
    if (!statsMap.has(bucket.key)) {
      statsMap.set(bucket.key, {
        key: bucket.key,
        label: bucket.label,
        unit: bucket.unit,
        monThuThisWeek: 0,
        monThuRecentTotal: 0,
        totalSalesRecent: 0,
        freeVaultSlots: 0,
        manualStock: null,
        avgCostBs: 0,
        costSamples: 0,
      });
    }
    return statsMap.get(bucket.key);
  }

  // Sembrar servicios principales de streaming aunque tengan 0 ventas recientes
  ['Netflix 4K', 'Spotify Premium', 'YouTube Premium', 'Disney+ Premium', 'HBO Max', 'Prime Video'].forEach(
    (svc) => ensureBucket(svc, '')
  );

  // 1. Contar ventas desde Orders
  for (const o of Array.isArray(orders) ? orders : []) {
    if (!o || o.status === 'cancelado' || o.status === 'rechazado') continue;
    const ts = new Date(o.createdAt || o.deliveredAt || 0).getTime();
    if (!ts || nowMs - ts > windowMs) continue;
    const dow = getBoliviaDayOfWeek(ts);
    const isMonThu = dow >= 1 && dow <= 4;
    const b = ensureBucket(o.gameName || o.productName, o.gameSlug);
    b.totalSalesRecent += 1;
    if (isMonThu) {
      b.monThuRecentTotal += 1;
      if (nowMs - ts <= sevenDaysMs) b.monThuThisWeek += 1;
    }
  }

  // 2. Contar ventas externas desde ManualRenewals
  for (const r of Array.isArray(manualRenewals) ? manualRenewals : []) {
    if (!r || r.status === 'libre') continue;
    const ts = new Date(r.createdAt || r.startDate || 0).getTime();
    if (!ts || nowMs - ts > windowMs) continue;
    const dow = getBoliviaDayOfWeek(ts);
    const isMonThu = dow >= 1 && dow <= 4;
    const b = ensureBucket(r.productName || r.serviceName, r.productSlug);
    b.totalSalesRecent += 1;
    if (isMonThu) {
      b.monThuRecentTotal += 1;
      if (nowMs - ts <= sevenDaysMs) b.monThuThisWeek += 1;
    }
    if (Number(r.costBs || r.providerCostBs || 0) > 0) {
      b.avgCostBs += Number(r.costBs || r.providerCostBs);
      b.costSamples += 1;
    }
  }

  // 3. Contar slots libres y ventas recientes en la Bóveda Streaming
  for (const acc of Array.isArray(streamingVault) ? streamingVault : []) {
    if (!acc) continue;
    const b = ensureBucket(acc.serviceName || acc.service, acc.productSlug);
    const profiles = Array.isArray(acc.profiles) ? acc.profiles : [];
    const totalSlots = Math.max(1, Number(acc.totalSlots || profiles.length || 1));
    let occupiedCount = 0;
    for (const p of profiles) {
      if (p && p.status === 'ocupado') {
        occupiedCount += 1;
        const ts = new Date(p.assignedAt || acc.createdAt || 0).getTime();
        if (ts && nowMs - ts <= windowMs) {
          const dow = getBoliviaDayOfWeek(ts);
          b.totalSalesRecent += 1;
          if (dow >= 1 && dow <= 4) {
            b.monThuRecentTotal += 1;
            if (nowMs - ts <= sevenDaysMs) b.monThuThisWeek += 1;
          }
        }
      }
    }
    if (acc.status !== 'caida' && acc.status !== 'baneada' && acc.status !== 'vencida') {
      b.freeVaultSlots += Math.max(0, totalSlots - occupiedCount);
    }
    if (Number(acc.providerCostBs || 0) > 0) {
      b.avgCostBs += Number(acc.providerCostBs) / totalSlots;
      b.costSamples += 1;
    }
  }

  // 4. Leer stock manual de productos si no tienen cuentas en bóveda
  for (const prod of Array.isArray(products) ? products : []) {
    if (!prod) continue;
    const b = normalizeServiceBucket(prod.name, prod.slug);
    if (statsMap.has(b.key) && typeof prod.stockCount === 'number') {
      statsMap.get(b.key).manualStock = prod.forceOnDemand ? 0 : prod.stockCount;
    }
  }

  const items = [];
  for (const b of statsMap.values()) {
    // Demanda base Lun-Jue: usar semana actual si hay ventas, si no promedio de últimos ciclos + demanda mínima de catálogo top
    const weeklyMonThuRate =
      b.monThuThisWeek > 0
        ? b.monThuThisWeek
        : b.monThuRecentTotal > 0
        ? Math.ceil(b.monThuRecentTotal / 2)
        : b.totalSalesRecent > 0
        ? Math.ceil(b.totalSalesRecent / 2)
        : 0;

    // Multiplicador fin de semana (Viernes-Domingo suele subir +35%)
    const projectedWeekendNeed =
      weeklyMonThuRate > 0 ? Math.max(2, Math.ceil(weeklyMonThuRate * 1.35)) : 0;

    const availableStock =
      b.freeVaultSlots > 0
        ? b.freeVaultSlots
        : b.manualStock !== null
        ? b.manualStock
        : 0;

    const deficitToBuy = Math.max(0, projectedWeekendNeed - availableStock);
    const unitCostBs = b.costSamples > 0 ? Number((b.avgCostBs / b.costSamples).toFixed(2)) : 0;
    const estimatedInvestmentBs = Number((deficitToBuy * unitCostBs).toFixed(2));

    let urgency = 'ok';
    if (deficitToBuy >= 4 || (projectedWeekendNeed > 0 && availableStock === 0)) urgency = 'alta';
    else if (deficitToBuy > 0) urgency = 'media';

    if (weeklyMonThuRate > 0 || availableStock === 0) {
      items.push({
        key: b.key,
        label: b.label,
        unit: b.unit,
        monThuSales: weeklyMonThuRate,
        projectedWeekendNeed,
        availableStock,
        deficitToBuy,
        unitCostBs,
        estimatedInvestmentBs,
        urgency,
      });
    }
  }

  items.sort((a, b) => {
    if (b.deficitToBuy !== a.deficitToBuy) return b.deficitToBuy - a.deficitToBuy;
    return b.projectedWeekendNeed - a.projectedWeekendNeed;
  });

  const topNeeds = items.filter((it) => it.deficitToBuy > 0).slice(0, 3);
  let headline =
    'Tu stock actual cubre la demanda proyectada para este fin de semana. Sin faltantes críticos detectados.';
  if (topNeeds.length > 0) {
    const phrases = topNeeds.map((it) => `~${it.deficitToBuy} ${it.unit} más de ${it.label}`);
    headline = `Para este fin de semana necesitarás ${
      phrases.length === 1
        ? phrases[0]
        : phrases.slice(0, -1).join(', ') + ' y ' + phrases[phrases.length - 1]
    }.`;
  }

  const dowNow = getBoliviaDayOfWeek(nowDate);
  const isFridayAlertWindow = dowNow === 5 || dowNow === 4; // Jueves tarde / Viernes

  return {
    generatedAtIso: new Date(nowMs).toISOString(),
    boliviaDate: formatBoliviaIsoDate(nowDate),
    isFridayAlertWindow,
    headline,
    totalDeficitSlots: items.reduce((s, it) => s + it.deficitToBuy, 0),
    totalEstimatedInvestmentBs: Number(
      items.reduce((s, it) => s + it.estimatedInvestmentBs, 0).toFixed(2)
    ),
    items: items.slice(0, 8),
  };
}

async function generateWeekendForecastAiAdvice(forecast) {
  const ai = getGeminiClient();
  if (!ai || !forecast) return { advice: '', aiGenerated: false };
  try {
    const summary = (forecast.items || [])
      .slice(0, 5)
      .map(
        (it) =>
          `${it.label}: ventas Lun-Jue=${it.monThuSales}, proyección finde=${it.projectedWeekendNeed}, libres=${it.availableStock}, faltan=${it.deficitToBuy} ${it.unit}`
      )
      .join(' | ');
    const response = await Promise.race([
      ai.models.generateContent({
        model: TEXT_MODEL,
        contents: `Resumen de inventario y ventas Lun-Jue en Bolivia: ${summary}. Redacta 2 consejos breves y accionables para el admin antes del viernes (qué reponer primero y qué promo rápida lanzar).`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'Eres asesor de inventario de GAMERECHARGES Bolivia. Sé directo, claro, en español de Bolivia, máximo 2 frases sin clichés.',
        },
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 4500)),
    ]);
    return {
      advice: String((response && response.text) || '').trim(),
      aiGenerated: true,
    };
  } catch {
    return { advice: '', aiGenerated: false };
  }
}

// ============================================================================
// 4. CALENDARIO VISUAL DE VENCIMIENTOS DEL MES EN EL ADMIN
// ============================================================================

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

/**
 * Construye una grilla mensual completa (Lunes a Domingo) con cuántos perfiles vencen
 * cada día del mes y cuánto dinero en Bs representan esas renovaciones por cobrar.
 */
function buildMonthlyRenewalsCalendar({
  manualRenewals = [],
  streamingVault = [],
  year = null,
  month = null, // 1..12
  nowDate = new Date(),
  settings = {},
} = {}) {
  const todayIso = formatBoliviaIsoDate(nowDate);
  const [todayY, todayM] = todayIso.split('-').map(Number);

  const targetYear = Number(year) >= 2020 && Number(year) <= 2100 ? Number(year) : todayY;
  const targetMonth = Number(month) >= 1 && Number(month) <= 12 ? Number(month) : todayM;
  const monthPrefix = `${targetYear}-${String(targetMonth).padStart(2, '0')}`;
  const daysInMonth = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();

  // Primer día del mes: convertir 0=Dom..6=Sáb a Lunes=0..Domingo=6
  const firstDowUtc = new Date(Date.UTC(targetYear, targetMonth - 1, 1)).getUTCDay();
  const leadingEmptyDays = firstDowUtc === 0 ? 6 : firstDowUtc - 1;

  const dayMap = new Map();
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${monthPrefix}-${String(d).padStart(2, '0')}`;
    dayMap.set(iso, {
      day: d,
      isoDate: iso,
      isToday: iso === todayIso,
      isPast: iso < todayIso,
      count: 0,
      totalBs: 0,
      items: [],
    });
  }

  const seenDedupKeys = new Set();
  const storeName = (settings && settings.storeName) || 'GAMERECHARGES';

  function pushRenewalItem(isoDate, item) {
    if (!isoDate || !dayMap.has(isoDate)) return;
    const dedupKey = `${isoDate}|${String(item.phone || '').slice(-8)}|${String(
      item.service || ''
    )
      .toLowerCase()
      .slice(0, 12)}|${String(item.clientName || '').toLowerCase().slice(0, 14)}`;
    if (seenDedupKeys.has(dedupKey)) return;
    seenDedupKeys.add(dedupKey);

    const cell = dayMap.get(isoDate);
    const amount = Number(item.amountBs || 0);
    const waPhone = cleanPhoneNumber(item.phone || '', DEFAULT_WHATSAPP_NUMBER);
    const waMsg = `Hola ${item.clientName}, te avisamos de ${storeName} que tu plan de ${item.service} vence el ${formatDisplayDateEs(
      isoDate
    )}. La renovación es de ${formatBsClean(amount)} Bs. ¿Deseas que te enviemos el QR para mantener tu mismo acceso sin cortes?`;

    cell.count += 1;
    cell.totalBs = Number((cell.totalBs + amount).toFixed(2));
    cell.items.push({
      ...item,
      amountBs: Number(amount.toFixed(2)),
      whatsappUrl: `https://wa.me/${waPhone}?text=${encodeURIComponent(waMsg)}`,
    });
  }

  // 1. Vencimientos manuales activos
  for (const r of Array.isArray(manualRenewals) ? manualRenewals : []) {
    if (!r || r.status === 'libre' || r.status === 'cancelado') continue;
    const iso = String(r.expiresAt || r.endDate || '').slice(0, 10);
    if (!iso.startsWith(monthPrefix)) continue;
    pushRenewalItem(iso, {
      id: r.id || '',
      clientName: r.clientName || 'Cliente',
      phone: r.clientPhone || r.whatsapp || '',
      service: r.productName || r.serviceName || 'Streaming',
      planLabel: r.durationLabel || r.planDuration || 'Plan',
      amountBs: Number(r.salePriceBs || r.amountBs || 0),
      source: 'vencimientos',
    });
  }

  // 2. Perfiles ocupados en la Bóveda Streaming
  for (const acc of Array.isArray(streamingVault) ? streamingVault : []) {
    if (!acc || acc.status === 'caida' || acc.status === 'baneada') continue;
    const profiles = Array.isArray(acc.profiles) ? acc.profiles : [];
    for (const p of profiles) {
      if (!p || p.status !== 'ocupado') continue;
      const iso = String(p.expiresAt || acc.expiresAt || '').slice(0, 10);
      if (!iso.startsWith(monthPrefix)) continue;
      pushRenewalItem(iso, {
        id: `${acc.id}_${p.profileIndex || 1}`,
        clientName: p.clientName || 'Cliente Bóveda',
        phone: p.clientPhone || '',
        service: `${acc.serviceName || 'Streaming'} (${p.label || 'Perfil'})`,
        planLabel: acc.modality || 'Perfil',
        amountBs: Number(p.salePriceBs || acc.salePricePerSlotBs || 0),
        source: 'boveda',
      });
    }
  }

  const days = Array.from(dayMap.values());
  let totalProfilesMonth = 0;
  let totalCollectibleBs = 0;
  let busiestDay = null;

  for (const d of days) {
    totalProfilesMonth += d.count;
    totalCollectibleBs = Number((totalCollectibleBs + d.totalBs).toFixed(2));
    if (d.count > 0 && (!busiestDay || d.count > busiestDay.count)) {
      busiestDay = { day: d.day, isoDate: d.isoDate, count: d.count, totalBs: d.totalBs };
    }
  }

  const prevMonthDate = new Date(Date.UTC(targetYear, targetMonth - 2, 1));
  const nextMonthDate = new Date(Date.UTC(targetYear, targetMonth, 1));

  return {
    year: targetYear,
    month: targetMonth,
    monthName: MONTH_NAMES_ES[targetMonth - 1] || 'Mes',
    monthLabel: `${MONTH_NAMES_ES[targetMonth - 1] || 'Mes'} ${targetYear}`,
    todayIso,
    leadingEmptyDays,
    daysInMonth,
    totalProfilesMonth,
    totalCollectibleBs,
    busiestDay,
    prevYear: prevMonthDate.getUTCFullYear(),
    prevMonth: prevMonthDate.getUTCMonth() + 1,
    nextYear: nextMonthDate.getUTCFullYear(),
    nextMonth: nextMonthDate.getUTCMonth() + 1,
    days,
  };
}

// ============================================================================
// 5. MODO "PEDIDO RÁPIDO DE MOSTRADOR / WHATSAPP" EN 10 SEGUNDOS (+ GAMERPOINTS)
// ============================================================================

/**
 * Ejecuta una venta rápida de mostrador en 1 solo clic:
 * - Descuenta automáticamente 1 perfil libre de la Bóveda Streaming (si aplica) o stock manual.
 * - Crea la orden aprobada #GR-XXXX con Factura Oficial + Código de Verificación QR.
 * - Acredita GamerPoints (+GP) si el celular pertenece a un cliente registrado.
 * - Registra automáticamente el vencimiento para seguimiento.
 * - Devuelve link directo a WhatsApp con los accesos listos y link a la Factura PDF/QR.
 */
function executeCounterQuickOrder(
  db,
  {
    productSlug = '',
    packageId = '',
    customerPhone = '',
    customerName = '',
    paymentMethod = 'qr',
    adminNick = 'Jhoel',
    nowDate = new Date(),
  } = {}
) {
  const products = Array.isArray(db.products) ? db.products : [];
  const product = products.find(
    (p) => String(p.slug || '').toLowerCase() === String(productSlug || '').trim().toLowerCase()
  );
  if (!product) {
    return { ok: false, error: 'Selecciona un producto válido del catálogo.' };
  }

  const cleanPhone = cleanPhoneNumber(customerPhone, '');
  if (!cleanPhone || cleanPhone.length < 7) {
    return { ok: false, error: 'Ingresa un número de celular/WhatsApp válido (ej. 74652185).' };
  }

  const pkgs = Array.isArray(product.packages) ? product.packages : [];
  const pkg =
    pkgs.find((pk) => String(pk.id) === String(packageId)) ||
    pkgs[0];
  if (!pkg) {
    return { ok: false, error: 'El producto seleccionado no tiene planes configurados.' };
  }

  const priceBs = Number(pkg.priceBs ?? pkg.price ?? 0);
  const gpReward = Math.max(5, Number(pkg.gp || Math.round(priceBs)));
  const todayIso = formatBoliviaIsoDate(nowDate);
  const durationDays = parsePlanDurationDays(pkg.name, product.section);
  const expiresAtIso = durationDays > 0 ? addDaysToIsoDate(todayIso, durationDays) : '';

  // Buscar cliente registrado por teléfono (últimos 8 dígitos) para acreditarle GamerPoints
  if (!Array.isArray(db.users)) db.users = [];
  const last8 = cleanPhone.slice(-8);
  const matchedUser = db.users.find((u) => {
    const uDigits = cleanPhoneNumber(u.whatsapp || u.phone || '', '');
    return uDigits && uDigits.slice(-8) === last8;
  });

  const resolvedClientName =
    String(customerName || '').trim() ||
    (matchedUser && matchedUser.nick) ||
    `Cliente ${last8}`;

  // 1. Intentar reclamar automáticamente 1 perfil libre de la Bóveda Streaming
  if (!Array.isArray(db.streamingVault)) db.streamingVault = [];
  let claimedVault = null;
  const prodSlugLower = String(product.slug || '').toLowerCase();
  const prodNameLower = String(product.name || '').toLowerCase();

  for (const acc of db.streamingVault) {
    if (!acc || acc.status === 'caida' || acc.status === 'baneada' || acc.status === 'vencida') {
      continue;
    }
    const accSlug = String(acc.productSlug || '').toLowerCase();
    const accSvc = String(acc.serviceName || acc.service || '').toLowerCase();
    const matchesService =
      (accSlug && accSlug === prodSlugLower) ||
      (accSvc && (prodNameLower.includes(accSvc.split(' ')[0]) || accSvc.includes(prodSlugLower.split('-')[0])));

    if (!matchesService) continue;

    if (!Array.isArray(acc.profiles) || acc.profiles.length === 0) {
      const slots = Math.max(1, Number(acc.totalSlots || 1));
      acc.profiles = Array.from({ length: slots }, (_, idx) => ({
        profileIndex: idx + 1,
        label: `Perfil ${idx + 1}`,
        pin: '',
        status: 'libre',
      }));
    }

    const freeProfile = acc.profiles.find((p) => p && p.status !== 'ocupado');
    if (freeProfile) {
      freeProfile.status = 'ocupado';
      freeProfile.clientName = resolvedClientName;
      freeProfile.clientPhone = cleanPhone;
      freeProfile.salePriceBs = priceBs;
      freeProfile.assignedAt = new Date(nowDate).toISOString();
      freeProfile.expiresAt = expiresAtIso || acc.expiresAt || addDaysToIsoDate(todayIso, 30);

      claimedVault = {
        accountId: acc.id,
        serviceName: acc.serviceName || product.name,
        email: acc.email || '',
        password: acc.password || '',
        profileLabel: freeProfile.label || `Perfil ${freeProfile.profileIndex || 1}`,
        pin: freeProfile.pin || '',
        expiresAt: freeProfile.expiresAt,
      };
      break;
    }
  }

  // Si no salió de la Bóveda, descontar 1 del stock manual si existe y es > 0
  if (!claimedVault && typeof product.stockCount === 'number' && product.stockCount > 0) {
    product.stockCount = Math.max(0, product.stockCount - 1);
    if (product.stockCount === 0) {
      product.inStock = false;
    }
  }

  // 2. Generar Orden aprobada #GR-XXXX + Factura Oficial con Código de Verificación QR
  if (!Array.isArray(db.orders)) db.orders = [];
  if (!Array.isArray(db.invoices)) db.invoices = [];

  const orderSeq = 1000 + db.orders.length + Math.floor(Math.random() * 90);
  const orderCode = `#GR-${orderSeq}`;
  const orderId = `ord_quick_${Date.now()}_${Math.floor(Math.random() * 999)}`;
  const supportPin = String(1000 + Math.floor(Math.random() * 9000));

  const newOrder = {
    id: orderId,
    code: orderCode,
    userId: matchedUser ? matchedUser.id : null,
    userNick: resolvedClientName,
    userEmail: matchedUser ? matchedUser.email : `${last8}@mostrador.local`,
    whatsapp: cleanPhone,
    gameSlug: product.slug,
    gameName: product.name,
    packageId: pkg.id,
    packageName: pkg.name,
    playerId: claimedVault ? claimedVault.email : `WhatsApp ${cleanPhone}`,
    modality: 'account',
    paymentMethod: paymentMethod || 'qr',
    amountBs: Number(priceBs.toFixed(2)),
    originalPriceBs: Number(priceBs.toFixed(2)),
    gpEarnedTotal: gpReward,
    status: 'entregado',
    approvedBy: adminNick,
    customerSupportPin: supportPin,
    receiptReference: `MOSTRADOR-${orderCode.replace('#', '')}`,
    source: 'counter_quick_10s',
    deliveredEmail: claimedVault ? claimedVault.email : '',
    deliveredPassword: claimedVault ? claimedVault.password : '',
    deliveredProfile: claimedVault ? claimedVault.profileLabel : '',
    deliveredPin: claimedVault ? claimedVault.pin : '',
    expiresAt: claimedVault ? claimedVault.expiresAt : expiresAtIso,
    createdAt: new Date(nowDate).toISOString(),
    deliveredAt: new Date(nowDate).toISOString(),
  };

  // Emitir Factura Oficial con código de verificación QR
  const invoiceObj = buildInvoiceBaseData({
    order: newOrder,
    settings: db.settings || {},
    existingInvoices: db.invoices,
  });
  newOrder.invoice = invoiceObj;
  db.invoices.unshift(invoiceObj);
  db.orders.unshift(newOrder);

  // 3. Acreditar GamerPoints al cliente si existe en db.users y vincular a su historial_compras
  let gpAwardedToUser = false;
  if (matchedUser) {
    matchedUser.gamerPoints = Number(matchedUser.gamerPoints || 0) + gpReward;
    linkPurchaseToUserHistory(matchedUser, newOrder);
    gpAwardedToUser = true;
  }
  if (Array.isArray(db.streamingVault)) {
    auditVaultSlotsAndStatuses(db.streamingVault);
  }

  // 4. Registrar en Vencimientos Manuales si tiene duración
  if (durationDays > 0) {
    if (!Array.isArray(db.manualRenewals)) db.manualRenewals = [];
    db.manualRenewals.unshift({
      id: `ren_quick_${Date.now()}`,
      clientName: resolvedClientName,
      clientPhone: cleanPhone,
      productSlug: product.slug,
      productName: product.name,
      durationLabel: pkg.name,
      salePriceBs: Number(priceBs.toFixed(2)),
      startDate: todayIso,
      expiresAt: newOrder.expiresAt || expiresAtIso,
      status: 'activo',
      sellerName: adminNick,
      vaultEmail: claimedVault ? claimedVault.email : '',
      orderCode,
      createdAt: new Date(nowDate).toISOString(),
    });
  }

  // 5. Construir mensaje WhatsApp listo con accesos + link de factura PDF/QR
  const quickWa = buildQuickDeliveryWhatsappMessage({
    order: newOrder,
    vaultMatch: claimedVault,
    settings: db.settings || {},
    mode: 'delivery',
  });

  const cleanCodeUrl = encodeURIComponent(orderCode.replace(/^#/, ''));
  const receiptUrl = `/orden/recibo/${cleanCodeUrl}`;
  const receiptPdfUrl = `/orden/recibo/${cleanCodeUrl}?print=1#factura-oficial-ia`;

  const messageWithReceipt = `${quickWa.message}\n\nFactura oficial: ${invoiceObj.invoiceNumber} (Cód. verificación: ${invoiceObj.verificationCode})${
    gpAwardedToUser ? `\nGamerPoints acreditados: +${gpReward} GP` : ''
  }`;

  return {
    ok: true,
    order: newOrder,
    invoice: invoiceObj,
    claimedVault,
    gpReward,
    gpAwardedToUser,
    receiptUrl,
    receiptPdfUrl,
    whatsappMessage: messageWithReceipt,
    whatsappUrl: `https://wa.me/${cleanPhone}?text=${encodeURIComponent(messageWithReceipt)}`,
  };
}

module.exports = {
  buildNeonBentoPosterSvg,
  generateNeonBentoPromoPoster,
  buildQuickDeliveryWhatsappMessage,
  draftQuickWhatsappReplyWithGemini,
  buildWeekendStockForecast,
  generateWeekendForecastAiAdvice,
  buildMonthlyRenewalsCalendar,
  executeCounterQuickOrder,
  parsePlanDurationDays,
  formatBoliviaIsoDate,
};
