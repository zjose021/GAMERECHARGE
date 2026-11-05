/**
 * Formateador y utilidades puras para Reseñas Reales (1 a 5 estrellas) y Catálogos Separados
 * (/models/reviewFormatter.js)
 */

const CATALOG_SECTIONS = {
  juegos: {
    key: 'juegos',
    slug: 'juegos',
    dbSection: 'games',
    title: 'Catálogo de Videojuegos Oficiales',
    subtitle: 'Diamantes, UC, Robux, Lingotes, Cristales y Pases con entrega manual verificada.',
    badge: '🎮 VIDEOJUEGOS OFICIALES',
    accent: 'cyan',
    icon: '🎮',
  },
  streaming: {
    key: 'streaming',
    slug: 'streaming',
    dbSection: 'streaming',
    title: 'Catálogo de Plataformas de Streaming',
    subtitle: 'Perfiles privados y planes anuales de Netflix Ultra HD, YouTube Premium, Crunchyroll, Disney+, Max, Spotify y más.',
    badge: '🎬 CUENTAS & PANTALLAS STREAMING',
    accent: 'amber',
    icon: '🎬',
  },
  giftcards: {
    key: 'giftcards',
    slug: 'giftcards',
    dbSection: 'giftcards',
    title: 'Catálogo de Gift Cards Oficiales',
    subtitle: 'Tarjetas de regalo y códigos digitales oficiales para Minecraft, Roblox y Steam.',
    badge: '🎁 GIFT CARDS DIGITALES',
    accent: 'fuchsia',
    icon: '🎁',
  },
  'recargas-cuenta': {
    key: 'recargas-cuenta',
    slug: 'recargas-cuenta',
    dbSection: 'account_recharge',
    title: 'Catálogo de Recargas por Cuenta',
    subtitle: 'Gemas de Clash of Clans, Clash Royale, Brawl Stars, Pavos de Fortnite, Robux y Monedas de TikTok.',
    badge: '📲 RECARGAS DIRECTAS POR CUENTA',
    accent: 'sky',
    icon: '📲',
  },
  software: {
    key: 'software',
    slug: 'software',
    dbSection: 'software',
    title: 'Catálogo de Software Original & Licencias',
    subtitle: 'Licencias permanentes de Windows 10/11 Pro, Suite Autodesk 2026, S10 Presupuestos, Office, Canva Pro y CapCut.',
    badge: '💻 SOFTWARE & LICENCIAS',
    accent: 'indigo',
    icon: '💻',
  },
  'paginas-web': {
    key: 'paginas-web',
    slug: 'paginas-web',
    dbSection: 'services',
    title: 'Catálogo de Venta de Páginas Web & Sistemas',
    subtitle: 'Desarrollo web profesional en Bolivia: Landing Esencial ($99 USD), Web Negocio ($299 USD) y Sistema Completo ($799 USD).',
    badge: '🌐 DESARROLLO DE PÁGINAS WEB',
    accent: 'emerald',
    icon: '🌐',
  },
};

/**
 * Enmascara el nick del autor al estilo de la imagen de referencia: primeros 3 caracteres + "****"
 * Ejemplo: "Carlos" -> "Car****", "100pro" -> "100****", "eve" -> "eve****"
 */
function maskReviewAuthor(nick) {
  const clean = String(nick || 'Gamer').trim();
  if (!clean) return 'Gam****';
  const prefix = clean.slice(0, 3);
  return `${prefix}****`;
}

/**
 * Obtiene la inicial para el avatar circular naranja
 */
function getAuthorInitial(nick) {
  const clean = String(nick || 'G').trim();
  return clean ? clean.charAt(0) : 'G';
}

/**
 * Normaliza la calificación entre 1 estrella (mínimo) y 5 estrellas (máximo)
 */
function clampStarRating(rating) {
  const parsed = parseInt(String(rating), 10);
  if (Number.isNaN(parsed)) return 5;
  return Math.min(5, Math.max(1, parsed));
}

/**
 * Calcula la etiqueta de tiempo relativo en formato espaciado ("HACE 14 D", "HACE 2 H", "HOY")
 */
function formatRelativeDaysLabel(createdAtIso, nowMs = Date.now()) {
  if (!createdAtIso) return 'H O Y';
  const createdMs = new Date(createdAtIso).getTime();
  if (!Number.isFinite(createdMs)) return 'H O Y';
  const diffMs = Math.max(0, nowMs - createdMs);
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays >= 1) {
    return `HACE ${diffDays} D`;
  }
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  if (diffHours >= 1) {
    return `HACE ${diffHours} H`;
  }
  return 'HOY';
}

/**
 * Calcula estadísticas reales a partir del array de reseñas de la base de datos
 */
function calculateRealReviewStats(reviews = []) {
  const list = Array.isArray(reviews) ? reviews : [];
  const totalCount = list.length;
  const countsByStar = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };

  if (totalCount === 0) {
    return {
      totalCount: 0,
      total: 0,
      averageRating: 0,
      average: 0,
      averageDisplay: '0.0',
      countsByStar,
      counts: countsByStar,
    };
  }

  let sum = 0;
  for (const r of list) {
    const star = clampStarRating(r.rating);
    countsByStar[star] = (countsByStar[star] || 0) + 1;
    sum += star;
  }

  const avg = sum / totalCount;
  return {
    totalCount,
    total: totalCount,
    averageRating: Number(avg.toFixed(2)),
    average: Number(avg.toFixed(2)),
    averageDisplay: avg.toFixed(1),
    countsByStar,
    counts: countsByStar,
  };
}

module.exports = {
  CATALOG_SECTIONS,
  maskReviewAuthor,
  getAuthorInitial,
  clampStarRating,
  formatRelativeDaysLabel,
  calculateRealReviewStats,
};
