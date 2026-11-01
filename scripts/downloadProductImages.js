const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');

function download(url, dest) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https') ? https : http;
    client.get(url, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return download(res.headers.location, dest).then(resolve).catch(reject);
      }
      if (res.statusCode !== 200) {
        return reject(new Error(`Status ${res.statusCode} for ${url}`));
      }
      const file = fs.createWriteStream(dest);
      res.pipe(file);
      file.on('finish', () => file.close(() => resolve(true)));
    }).on('error', reject);
  });
}

// URLs curadas de alta resolución optimizadas para cada plataforma y videojuego
const imageMapping = [
  {
    slugs: ['crunchyroll'],
    filename: 'crunchyroll.jpg',
    url: 'https://images.unsplash.com/photo-1578632767115-351597cf2477?w=800&auto=format&fit=crop&q=80', // Anime aesthetic Japanese manga
  },
  {
    slugs: ['disney-plus'],
    filename: 'disney-plus.jpg',
    url: 'https://images.unsplash.com/photo-1534447677768-be436bb09401?w=800&auto=format&fit=crop&q=80', // Starfield magical cosmos deep blue
  },
  {
    slugs: ['netflix'],
    filename: 'netflix.jpg',
    url: 'https://images.unsplash.com/photo-1574375927938-d5a98e8ffe85?w=800&auto=format&fit=crop&q=80', // Netflix cinema dark red
  },
  {
    slugs: ['prime-video'],
    filename: 'prime-video.jpg',
    url: 'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?w=800&auto=format&fit=crop&q=80', // Movie theater cinema blue
  },
  {
    slugs: ['hbo-max'],
    filename: 'hbo-max.jpg',
    url: 'https://images.unsplash.com/photo-1517604931442-7e0c8ed2963c?w=800&auto=format&fit=crop&q=80', // Cinematic purple cinema
  },
  {
    slugs: ['spotify'],
    filename: 'spotify.jpg',
    url: 'https://images.unsplash.com/photo-1614680376593-902f749f7ffc?w=800&auto=format&fit=crop&q=80', // Spotify green audio neon
  },
  {
    slugs: ['magis-tv-pro'],
    filename: 'magis-tv.jpg',
    url: 'https://images.unsplash.com/photo-1593784991095-a205069470b6?w=800&auto=format&fit=crop&q=80', // Ultra HD smart TV IPTV
  },
  {
    slugs: ['flujo-tv'],
    filename: 'flujo-tv.jpg',
    url: 'https://images.unsplash.com/photo-1461151304267-38535e780c79?w=800&auto=format&fit=crop&q=80', // Neon streaming television
  },
  {
    slugs: ['vix-plus'],
    filename: 'vix-plus.jpg',
    url: 'https://images.unsplash.com/photo-1522869635100-9f4c5e86aa37?w=800&auto=format&fit=crop&q=80', // Orange vibrant cinema entertainment
  },
  {
    slugs: ['gemini-pro'],
    filename: 'gemini-pro.jpg',
    url: 'https://images.unsplash.com/photo-1620712943543-bcc4688e7485?w=800&auto=format&fit=crop&q=80', // Futuristic AI purple-cyan neural intelligence
  },
  {
    slugs: ['paginas-web'],
    filename: 'paginas-web.jpg',
    url: 'https://images.unsplash.com/photo-1507238691740-187a5b1d37b8?w=800&auto=format&fit=crop&q=80', // Modern web design & coding workspace
  },
  {
    slugs: ['minecraft-gift-cards'],
    filename: 'minecraft.jpg',
    url: 'https://images.unsplash.com/photo-1627856013091-fed6e4e30025?w=800&auto=format&fit=crop&q=80', // Voxel Minecraft grass block
  },
  {
    slugs: ['roblox-gift-cards'],
    filename: 'roblox-giftcards.jpg',
    url: 'https://images.unsplash.com/photo-1563089145-599997674d42?w=800&auto=format&fit=crop&q=80', // Digital gift cards & neon gaming
  },
  {
    slugs: ['steam-usd'],
    filename: 'steam.jpg',
    url: 'https://images.unsplash.com/photo-1612287271131-31ba51121c21?w=800&auto=format&fit=crop&q=80', // Steam gaming controller & PC gear
  },
  {
    slugs: ['clash-of-clans', 'clash-of-clans-sin-bonus'],
    filename: 'clash-of-clans.jpg',
    url: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?w=800&auto=format&fit=crop&q=80', // Medieval warrior fortress battle
  },
  {
    slugs: ['clash-royale', 'clash-royale-sin-bonus'],
    filename: 'clash-royale.jpg',
    url: 'https://images.unsplash.com/photo-1563089145-599997674d42?w=800&auto=format&fit=crop&q=80', // Neon crown arena cards
  },
  {
    slugs: ['brawl-stars'],
    filename: 'brawl-stars.jpg',
    url: 'https://images.unsplash.com/photo-1550745165-9bc0b252726f?w=800&auto=format&fit=crop&q=80', // Retro colorful gaming arcade
  },
  {
    slugs: ['fortnite'],
    filename: 'fortnite.jpg',
    url: 'https://images.unsplash.com/photo-1542751371-adc38448a05e?w=800&auto=format&fit=crop&q=80', // Fortnite battle royale purple dusk
  },
  {
    slugs: ['roblox-cuenta'],
    filename: 'roblox-cuenta.jpg',
    url: 'https://images.unsplash.com/photo-1511512578047-dfb367046420?w=800&auto=format&fit=crop&q=80', // Video game immersive world
  },
  {
    slugs: ['tiktok'],
    filename: 'tiktok.jpg',
    url: 'https://images.unsplash.com/photo-1611162618071-b39a2ec055fb?w=800&auto=format&fit=crop&q=80', // TikTok musical neon digital stream
  },
];

async function run() {
  const targetDir = path.join(__dirname, '..', 'public', 'images', 'games');
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const dbPath = path.join(__dirname, '..', 'database.json');
  const db = JSON.parse(fs.readFileSync(dbPath, 'utf8'));

  for (const item of imageMapping) {
    const filePath = path.join(targetDir, item.filename);
    const localRelPath = `/images/games/${item.filename}`;

    try {
      if (!fs.existsSync(filePath) || fs.statSync(filePath).size < 1000) {
        console.log(`Descargando imagen para [${item.slugs.join(', ')}] -> ${item.filename}...`);
        await download(item.url, filePath);
        console.log(`✅ Descargada con éxito: ${item.filename} (${fs.statSync(filePath).size} bytes)`);
      } else {
        console.log(`Ya existe: ${item.filename}`);
      }

      // Asignar en database.json
      for (const slug of item.slugs) {
        const prod = db.products.find(p => p.slug === slug);
        if (prod) {
          prod.image = localRelPath;
          console.log(`  -> Producto "${prod.name}" (${prod.slug}) actualizado con imagen: ${localRelPath}`);
        }
      }
    } catch (err) {
      console.error(`❌ Error al descargar ${item.filename}:`, err.message);
    }
  }

  db.settings = db.settings || {};
  db.settings.lastUpdated = Date.now();
  fs.writeFileSync(dbPath, JSON.stringify(db, null, 2), 'utf8');
  console.log('✅ database.json guardado con éxito.');

  // Sincronizar también con Firestore live_database
  try {
    const { saveDatabaseToCloud } = require('../models/cloudPersistence');
    await saveDatabaseToCloud(db);
    console.log('✅ Respaldo en Firestore actualizado con todas las nuevas imágenes.');
  } catch (err) {
    console.error('Error al sincronizar con Firestore:', err);
  }
}

run();
