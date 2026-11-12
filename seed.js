/**
 * Script Seed de Inicialización (seed.js)
 * GAMERECHARGES - Bolivia
 *
 * Instrucciones: Ejecutar con `node seed.js`
 * - Crea database.json (si no existe) con arrays vacíos (users, products, orders, giftCodes, feedback).
 * - Inyecta al usuario Administrador: zjosejhoel@gmail.com | 2612jose | role: 'admin' (contraseña encriptada con bcrypt).
 * - Carga el Catálogo Base Inicial de los 10 juegos oficiales con precios reales en Bs/Créditos.
 */

const bcrypt = require('bcryptjs');
const { readDB, writeDB, createBackup, refreshInMemoryDbCache } = require('./models/db');
const { syncOnStartup } = require('./models/cloudPersistence');
const { calculateGamerPoints } = require('./models/economy');

const INITIAL_GAMES = [
  {
    id: 'game-free-fire',
    slug: 'free-fire',
    name: 'Free Fire',
    category: 'Battle Royale',
    categoryColor: 'amber',
    currencyName: 'Diamantes',
    status: 'operativo',
    image: '/images/games/free-fire.svg',
    description: 'Recarga Diamantes y Tarjetas de Membresía para Garena Free Fire al instante con tu ID de Jugador.',
    packages: [
      { id: 'ff-100', name: '100 Diamantes', bonus: '+10 bono', type: 'currency', priceBs: 10.0 },
      { id: 'ff-310', name: '310 Diamantes', bonus: '+31 bono', type: 'currency', priceBs: 29.5 },
      { id: 'ff-520', name: '520 Diamantes', bonus: '+52 bono', type: 'currency', priceBs: 48.7 },
      { id: 'ff-1060', name: '1060 Diamantes', bonus: '+106 bono', type: 'currency', priceBs: 90.0 },
      { id: 'ff-2180', name: '2180 Diamantes', bonus: '+218 bono', type: 'currency', priceBs: 175.0 },
      { id: 'ff-5600', name: '5600 Diamantes', bonus: '+560 bono', type: 'currency', priceBs: 430.0 },
      { id: 'ff-booyah', name: 'Pase Booyah', bonus: null, type: 'pass', priceBs: 24.0 },
      { id: 'ff-pase-nivel', name: 'Pase de Nivel (Level Up Pass)', bonus: 'Hasta 1.000 💎', type: 'pass', priceBs: 26.5 },
      { id: 'ff-sem-basica', name: 'Tarjeta Semanal Básica', bonus: null, type: 'pass', priceBs: 6.4 },
      { id: 'ff-semanal', name: 'Tarjeta Semanal', bonus: null, type: 'pass', priceBs: 20.0 },
      { id: 'ff-mensual', name: 'Tarjeta Mensual', bonus: null, type: 'pass', priceBs: 81.6 },
    ],
  },
  {
    id: 'game-blood-strike',
    slug: 'blood-strike',
    name: 'Blood Strike',
    category: 'Shooter',
    categoryColor: 'red',
    currencyName: 'Lingotes de Oro',
    status: 'operativo',
    image: '/images/games/blood-strike.svg',
    description: 'Recarga Lingotes de Oro y Pases de Élite para Blood Strike con entrega directa por User ID.',
    packages: [
      { id: 'bs-100', name: '100 Lingotes de Oro', bonus: '+5 bono', type: 'currency', priceBs: 9.5 },
      { id: 'bs-300', name: '300 Lingotes de Oro', bonus: '+20 bono', type: 'currency', priceBs: 27.0 },
      { id: 'bs-500', name: '500 Lingotes de Oro', bonus: '+40 bono', type: 'currency', priceBs: 45.0 },
      { id: 'bs-1000', name: '1000 Lingotes de Oro', bonus: '+100 bono', type: 'currency', priceBs: 88.0 },
      { id: 'bs-2000', name: '2000 Lingotes de Oro', bonus: '+260 bono', type: 'currency', priceBs: 172.0 },
      { id: 'bs-pase', name: 'Pase Strike Élite', bonus: null, type: 'pass', priceBs: 35.0 },
    ],
  },
  {
    id: 'game-pubg-mobile',
    slug: 'pubg-mobile',
    name: 'PUBG Mobile',
    category: 'Battle Royale',
    categoryColor: 'amber',
    currencyName: 'Unknown Cash (UC)',
    status: 'operativo',
    image: '/images/games/pubg-mobile.svg',
    description: 'Compra Unknown Cash (UC) y Royale Pass para PUBG Mobile en Bolivia.',
    packages: [
      { id: 'pubg-60', name: '60 UC', bonus: null, type: 'currency', priceBs: 10.5 },
      { id: 'pubg-300', name: '300 UC', bonus: '+25 UC', type: 'currency', priceBs: 49.0 },
      { id: 'pubg-600', name: '600 UC', bonus: '+60 UC', type: 'currency', priceBs: 96.0 },
      { id: 'pubg-1500', name: '1500 UC', bonus: '+300 UC', type: 'currency', priceBs: 235.0 },
      { id: 'pubg-3000', name: '3000 UC', bonus: '+850 UC', type: 'currency', priceBs: 460.0 },
      { id: 'pubg-rp', name: 'Royale Pass A-Series', bonus: null, type: 'pass', priceBs: 78.0 },
    ],
  },
  {
    id: 'game-arena-breakout',
    slug: 'arena-breakout',
    name: 'Arena Breakout',
    category: 'Extraction Shooter',
    categoryColor: 'emerald',
    currencyName: 'Bonos',
    status: 'operativo',
    image: '/images/games/arena-breakout.jpg',
    description: 'Equípate en la Zona Oscura recargando Bonos y Cajas Antibalas para Arena Breakout.',
    packages: [
      { id: 'ab-60', name: '60 Bonos', bonus: '+6 bono', type: 'currency', priceBs: 11.0 },
      { id: 'ab-310', name: '310 Bonos', bonus: '+25 bono', type: 'currency', priceBs: 52.0 },
      { id: 'ab-630', name: '630 Bonos', bonus: '+45 bono', type: 'currency', priceBs: 102.0 },
      { id: 'ab-1580', name: '1580 Bonos', bonus: '+110 bono', type: 'currency', priceBs: 245.0 },
      { id: 'ab-case', name: 'Caja Compuesta (30 Días)', bonus: null, type: 'pass', priceBs: 32.0 },
    ],
  },
  {
    id: 'game-mobile-legends',
    slug: 'mobile-legends',
    name: 'Mobile Legends',
    category: 'MOBA',
    categoryColor: 'blue',
    currencyName: 'Diamantes',
    status: 'operativo',
    image: '/images/games/mobile-legends.jpg',
    description: 'Recarga Diamantes, Pase Semanal y Miembro Estrella para Mobile Legends: Bang Bang.',
    packages: [
      { id: 'ml-86', name: '78 Diamantes', bonus: '+8 bono', type: 'currency', priceBs: 14.5 },
      { id: 'ml-172', name: '156 Diamantes', bonus: '+16 bono', type: 'currency', priceBs: 28.5 },
      { id: 'ml-257', name: '234 Diamantes', bonus: '+23 bono', type: 'currency', priceBs: 42.0 },
      { id: 'ml-706', name: '625 Diamantes', bonus: '+81 bono', type: 'currency', priceBs: 112.0 },
      { id: 'ml-2195', name: '1860 Diamantes', bonus: '+335 bono', type: 'currency', priceBs: 335.0 },
      { id: 'ml-weekly', name: 'Pase de Diamante Semanal', bonus: null, type: 'pass', priceBs: 18.5 },
    ],
  },
  {
    id: 'game-honor-of-kings',
    slug: 'honor-of-kings',
    name: 'Honor of Kings',
    category: 'MOBA',
    categoryColor: 'amber',
    currencyName: 'Tokens',
    status: 'operativo',
    image: '/images/games/honor-of-kings.jpg',
    description: 'Adquiere Tokens y Tarjetas Semanales para Honor of Kings con acreditación inmediata.',
    packages: [
      { id: 'hok-80', name: '80 Tokens', bonus: '+8 bono', type: 'currency', priceBs: 10.0 },
      { id: 'hok-240', name: '240 Tokens', bonus: '+17 bono', type: 'currency', priceBs: 29.0 },
      { id: 'hok-400', name: '400 Tokens', bonus: '+32 bono', type: 'currency', priceBs: 48.0 },
      { id: 'hok-800', name: '800 Tokens', bonus: '+65 bono', type: 'currency', priceBs: 94.0 },
      { id: 'hok-2400', name: '2400 Tokens', bonus: '+208 bono', type: 'currency', priceBs: 275.0 },
      { id: 'hok-weekly', name: 'Tarjeta Semanal HoK', bonus: null, type: 'pass', priceBs: 12.0 },
    ],
  },
  {
    id: 'game-genshin-impact',
    slug: 'genshin-impact',
    name: 'Genshin Impact',
    category: 'RPG',
    categoryColor: 'cyan',
    currencyName: ' Cristales Génesis',
    status: 'operativo',
    image: '/images/games/genshin-impact.jpg',
    description: 'Cristales Génesis y Bendición de la Luna Welkin para Genshin Impact vía UID y Servidor.',
    packages: [
      { id: 'gi-60', name: '60 Cristales Génesis', bonus: null, type: 'currency', priceBs: 9.5 },
      { id: 'gi-300', name: '300 Cristales Génesis', bonus: '+30 bono', type: 'currency', priceBs: 46.0 },
      { id: 'gi-980', name: '980 Cristales Génesis', bonus: '+110 bono', type: 'currency', priceBs: 138.0 },
      { id: 'gi-1980', name: '1980 Cristales Génesis', bonus: '+260 bono', type: 'currency', priceBs: 270.0 },
      { id: 'gi-3280', name: '3280 Cristales Génesis', bonus: '+600 bono', type: 'currency', priceBs: 445.0 },
      { id: 'gi-welkin', name: 'Bendición de la Luna Welkin', bonus: null, type: 'pass', priceBs: 46.0 },
    ],
  },
  {
    id: 'game-zzz',
    slug: 'zzz',
    name: 'Zenless Zone Zero',
    category: 'Acción',
    categoryColor: 'yellow',
    currencyName: 'Monocromos',
    status: 'operativo',
    image: '/images/games/zzz.jpg',
    description: 'Recarga Monocromos y Suscripción Inter-Nudo para Zenless Zone Zero en Nueva Eridu.',
    packages: [
      { id: 'zzz-60', name: '60 Monocromos', bonus: null, type: 'currency', priceBs: 9.5 },
      { id: 'zzz-300', name: '300 Monocromos', bonus: '+30 bono', type: 'currency', priceBs: 46.0 },
      { id: 'zzz-980', name: '980 Monocromos', bonus: '+110 bono', type: 'currency', priceBs: 138.0 },
      { id: 'zzz-1980', name: '1980 Monocromos', bonus: '+260 bono', type: 'currency', priceBs: 270.0 },
      { id: 'zzz-internot', name: 'Suscripción Inter-Nudo', bonus: null, type: 'pass', priceBs: 46.0 },
    ],
  },
  {
    id: 'game-honkai-star-rail',
    slug: 'honkai-star-rail',
    name: 'Honkai Star Rail',
    category: 'RPG',
    categoryColor: 'purple',
    currencyName: 'Esquirlas Oníricas',
    status: 'operativo',
    image: '/images/games/honkai-star-rail.jpg',
    description: 'Esquirlas Oníricas y Pase de Suministros del Expreso para Honkai: Star Rail.',
    packages: [
      { id: 'hsr-60', name: '60 Esquirlas Oníricas', bonus: null, type: 'currency', priceBs: 9.5 },
      { id: 'hsr-300', name: '300 Esquirlas Oníricas', bonus: '+30 bono', type: 'currency', priceBs: 46.0 },
      { id: 'hsr-980', name: '980 Esquirlas Oníricas', bonus: '+110 bono', type: 'currency', priceBs: 138.0 },
      { id: 'hsr-1980', name: '1980 Esquirlas Oníricas', bonus: '+260 bono', type: 'currency', priceBs: 270.0 },
      { id: 'hsr-express', name: 'Pase de Suministros del Expreso', bonus: null, type: 'pass', priceBs: 46.0 },
    ],
  },
  {
    id: 'game-roblox',
    slug: 'roblox',
    name: 'Roblox',
    category: 'Sandbox',
    categoryColor: 'green',
    currencyName: 'Robux',
    status: 'operativo',
    image: '/images/games/roblox.jpg',
    description: 'Tarjetas y paquetes de Robux para personalizar tu avatar y experiencias en Roblox.',
    packages: [
      { id: 'rbx-80', name: '80 Robux', bonus: null, type: 'currency', priceBs: 11.0 },
      { id: 'rbx-400', name: '400 Robux', bonus: '+40 bono', type: 'currency', priceBs: 48.0 },
      { id: 'rbx-800', name: '800 Robux', bonus: '+80 bono', type: 'currency', priceBs: 95.0 },
      { id: 'rbx-1700', name: '1700 Robux', bonus: '+170 bono', type: 'currency', priceBs: 192.0 },
      { id: 'rbx-4500', name: '4500 Robux', bonus: '+450 bono', type: 'currency', priceBs: 475.0 },
      { id: 'rbx-premium', name: 'Roblox Premium 450', bonus: null, type: 'pass', priceBs: 52.0 },
    ],
  },
];

async function runSeed() {
  try {
    await syncOnStartup((restored) => refreshInMemoryDbCache(restored));
    const db = await readDB();

    // Asegurar configuración base de WhatsApp y Discord Webhook
    db.settings = {
      ...db.settings,
      whatsappNumber:
        db.settings && db.settings.whatsappNumber && db.settings.whatsappNumber !== '59170000000'
          ? db.settings.whatsappNumber
          : '59174652185',
      discordWebhookUrl:
        db.settings && db.settings.discordWebhookUrl
          ? db.settings.discordWebhookUrl
          : 'https://discord.com/api/webhooks/1563929420840833066/4eGmkWUhGGjUfYWnzW8fTGY-_2Ny4NXayiuwo3GcTE0uG7xD718zdVD2B1_KnKIEYtvo',
    };

    // Asegurar arrays base vacíos si no existen
    db.users = Array.isArray(db.users) ? db.users : [];
    db.products = Array.isArray(db.products) ? db.products : [];
    db.orders = Array.isArray(db.orders) ? db.orders : [];
    db.giftCodes = Array.isArray(db.giftCodes) ? db.giftCodes : [];
    db.feedback = Array.isArray(db.feedback) ? db.feedback : [];
    db.news = Array.isArray(db.news) ? db.news : [];

    // 1. Inyectar o actualizar la cuenta Administradora obligatoria
    const adminEmail = 'zjosejhoel@gmail.com';
    const hashedPassword = await bcrypt.hash('2612jose', 10);
    const existingAdminIndex = db.users.findIndex(
      (u) => u.email && u.email.toLowerCase() === adminEmail.toLowerCase()
    );

    if (existingAdminIndex === -1) {
      db.users.push({
        id: 'admin-001',
        nick: 'JoseJhoelAdmin',
        email: adminEmail,
        password: hashedPassword,
        role: 'admin',
        credits: 0, // Saldo en Bs (1 Crédito = 1 Bs)
        gamerPoints: 0, // Puntos de fidelidad GP (Meta VIP: 30,000 GP)
        isVip: false,
        dailyStreak: 1,
        rechargeStreak: 0,
        lastWheelSpin: null,
        blocked: false,
        createdAt: new Date().toISOString(),
      });
      console.log('[SEED] Usuario Administrador zjosejhoel@gmail.com creado con éxito (role: admin).');
    } else {
      db.users[existingAdminIndex].password = hashedPassword;
      db.users[existingAdminIndex].role = 'admin';
      if (typeof db.users[existingAdminIndex].credits !== 'number') {
        db.users[existingAdminIndex].credits = 0;
      }
      if (typeof db.users[existingAdminIndex].gamerPoints !== 'number') {
        db.users[existingAdminIndex].gamerPoints = 0;
      }
      console.log('[SEED] Credenciales y rol admin verificados para zjosejhoel@gmail.com.');
    }

    const rate = (db.settings && db.settings.usdExchangeRate) ? Number(db.settings.usdExchangeRate) : 12.11;
    if (!db.settings) db.settings = {};
    db.settings.usdExchangeRate = rate;

    // 2. Poblar Catálogo Base Inicial de 10 juegos con GP y USD precalculados
    const existingPkgMap = new Map();
    for (const prod of db.products || []) {
      for (const p of prod.packages || []) {
        existingPkgMap.set(`${prod.slug}:${p.id}`, p);
      }
    }

    const enrichedGames = INITIAL_GAMES.map((game) => ({
      ...game,
      packages: game.packages.map((pkg) => {
        const prev = existingPkgMap.get(`${game.slug}:${pkg.id}`);
        const priceBs = prev && prev.priceBs ? Number(prev.priceBs) : Number(pkg.priceBs);
        const providerCostBs = prev && prev.providerCostBs ? Number(prev.providerCostBs) : Number((priceBs * 0.80).toFixed(2));
        return {
          ...pkg,
          priceBs,
          usdPrice: Number((priceBs / rate).toFixed(2)),
          providerCostBs,
          providerCostUsd: Number((providerCostBs / rate).toFixed(2)),
          flashDiscountPct: prev && prev.flashDiscountPct ? Number(prev.flashDiscountPct) : 0,
          creditsCost: priceBs,
          gamerPointsEarned: calculateGamerPoints(priceBs),
        };
      }),
    }));

    if (db.products.length === 0) {
      db.products = enrichedGames;
      console.log(`[SEED] Catálogo inicial de ${enrichedGames.length} juegos inyectado.`);
    } else {
      // Sincronizar juegos base preservando streaming, software, servicios y estado configurado por el admin
      const statusMap = new Map(db.products.map((p) => [p.slug, p.status]));
      const nonGameProducts = db.products.filter((p) => p.section && p.section !== 'games');
      const updatedGames = enrichedGames.map((g) => ({
        ...g,
        section: 'games',
        status: statusMap.get(g.slug) || g.status,
      }));
      db.products = [...updatedGames, ...nonGameProducts];
      console.log(`[SEED] Catálogo base sincronizado (${db.products.length} productos totales).`);
    }

    await writeDB(db);
    await createBackup();
    console.log('[SEED] Inicialización de database.json y database.backup.json completada.');
  } catch (error) {
    console.error('[SEED ERROR]:', error);
    process.exit(1);
  }
}

if (require.main === module) {
  runSeed();
}

module.exports = { runSeed, INITIAL_GAMES };
