const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 4321;
const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const UNIVERSES_DIR = path.join(DATA_DIR, 'universes');
const DB_FILE = path.join(DATA_DIR, 'studio-db.json');

// Ensure directories exist
function ensureDirs() {
  [PUBLIC_DIR, DATA_DIR, UNIVERSES_DIR].forEach((dir) => {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  });
}

// Generate sample SVG placeholder images saved to disk so the user sees how AI assets work immediately
function seedInitialData() {
  if (fs.existsSync(DB_FILE)) return;
  const initialDb = {
    activeUniverseId: 'proy-1',
    universes: [
      { id: 'proy-1', name: 'Proyecto 1', format: 'comic', genre: '', accentColor: '#a3a3a3', synopsis: '',
        aiStylePrompt: '', negativePrompt: '', aspectRatioDefault: '--ar 16:9',
        characters: [], locations: [], timeline: [], assets: [], episodes: [] },
      { id: 'proy-poemario', name: 'Poemario', format: 'poem', genre: 'Poesía', accentColor: '#a3a3a3', synopsis: '',
        poems: [], characters: [], locations: [], timeline: [], assets: [], episodes: [] }
    ]
  };
  fs.writeFileSync(DB_FILE, JSON.stringify(initialDb, null, 2), 'utf8');
}

function readDb() {
  ensureDirs();
  seedInitialData();
  const raw = fs.readFileSync(DB_FILE, 'utf8');
  return JSON.parse(raw);
}

function writeDb(data) {
  ensureDirs();
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf8');
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml'
};

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(payload));
}

function collectRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalSize = 0;
    const MAX_SIZE = 65 * 1024 * 1024; // 65MB limit for high-res AI image batches
    req.on('data', (chunk) => {
      totalSize += chunk.length;
      if (totalSize > MAX_SIZE) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', reject);
  });
}

function sanitizeFileName(name) {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_');
}

const server = http.createServer(async (req, res) => {
  try {
    const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = decodeURIComponent(parsedUrl.pathname);

    // API: Get full studio database
    if (req.method === 'GET' && pathname === '/api/state') {
      const db = readDb();
      return sendJson(res, 200, {
        ok: true,
        workspacePath: ROOT_DIR,
        dataDir: DATA_DIR,
        db
      });
    }

    // API: Save full studio database
    if (req.method === 'POST' && pathname === '/api/state') {
      const bodyStr = await collectRequestBody(req);
      const payload = JSON.parse(bodyStr);
      if (!payload || !payload.db || !Array.isArray(payload.db.universes)) {
        return sendJson(res, 400, { ok: false, error: 'Invalid database payload' });
      }
      // Ensure every universe has its physical assets directory on disk
      payload.db.universes.forEach((u) => {
        if (u && u.id) {
          const uDir = path.join(UNIVERSES_DIR, sanitizeFileName(u.id), 'assets');
          if (!fs.existsSync(uDir)) {
            fs.mkdirSync(uDir, { recursive: true });
          }
        }
      });
      writeDb(payload.db);
      return sendJson(res, 200, { ok: true, savedAt: new Date().toISOString() });
    }

    // API: Upload AI Image Asset to disk inside data/universes/<universeId>/assets/
    if (req.method === 'POST' && pathname === '/api/upload-asset') {
      const bodyStr = await collectRequestBody(req);
      const payload = JSON.parse(bodyStr);
      const { universeId, fileName, dataUrl, title, category, promptUsed, tags } = payload;

      if (!universeId || !dataUrl) {
        return sendJson(res, 400, { ok: false, error: 'Missing universeId or dataUrl' });
      }

      const safeUnivId = sanitizeFileName(universeId);
      const uAssetsDir = path.join(UNIVERSES_DIR, safeUnivId, 'assets');
      if (!fs.existsSync(uAssetsDir)) {
        fs.mkdirSync(uAssetsDir, { recursive: true });
      }

      const matches = dataUrl.match(/^data:([A-Za-z-+/]+);base64,(.+)$/);
      let ext = '.png';
      let buffer;

      if (matches && matches.length === 3) {
        const mime = matches[1];
        if (mime.includes('jpeg') || mime.includes('jpg')) ext = '.jpg';
        else if (mime.includes('webp')) ext = '.webp';
        else if (mime.includes('svg')) ext = '.svg';
        else if (mime.includes('gif')) ext = '.gif';
        buffer = Buffer.from(matches[2], 'base64');
      } else {
        return sendJson(res, 400, { ok: false, error: 'Invalid base64 image dataUrl' });
      }

      const baseName = fileName ? path.parse(sanitizeFileName(fileName)).name : 'ai_image';
      const uniqueFile = `${Date.now()}_${baseName}${ext}`;
      const fullDiskPath = path.join(uAssetsDir, uniqueFile);
      fs.writeFileSync(fullDiskPath, buffer);

      const publicUrl = `/universes/${safeUnivId}/assets/${uniqueFile}`;
      const newAsset = {
        id: 'asset-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
        title: title || baseName,
        category: category || 'panel',
        url: publicUrl,
        diskPath: fullDiskPath,
        promptUsed: promptUsed || '',
        tags: Array.isArray(tags) ? tags : [],
        createdAt: new Date().toISOString()
      };

      // Also persist inside DB
      const db = readDb();
      const targetUniv = db.universes.find((u) => u.id === universeId);
      if (targetUniv) {
        if (!Array.isArray(targetUniv.assets)) targetUniv.assets = [];
        targetUniv.assets.unshift(newAsset);
        writeDb(db);
      }

      return sendJson(res, 200, { ok: true, asset: newAsset });
    }

    // Serve universe assets from data/universes/...
    if (req.method === 'GET' && pathname.startsWith('/universes/')) {
      const relPath = pathname.replace(/^\/universes\//, '');
      const safePath = path.normalize(path.join(UNIVERSES_DIR, relPath));
      if (!safePath.startsWith(UNIVERSES_DIR)) {
        res.writeHead(403);
        return res.end('Forbidden');
      }
      if (fs.existsSync(safePath) && fs.statSync(safePath).isFile()) {
        const ext = path.extname(safePath).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
        return fs.createReadStream(safePath).pipe(res);
      }
      res.writeHead(404);
      return res.end('Asset not found');
    }

    // Serve static frontend files from public/
    let filePath = pathname === '/' ? path.join(PUBLIC_DIR, 'index.html') : path.join(PUBLIC_DIR, pathname);
    filePath = path.normalize(filePath);
    if (!filePath.startsWith(PUBLIC_DIR)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }

    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'no-cache'
      });
      return fs.createReadStream(filePath).pipe(res);
    }

    res.writeHead(404);
    res.end('Not found');
  } catch (err) {
    console.error('Server error:', err);
    sendJson(res, 500, { ok: false, error: err.message });
  }
});

ensureDirs();
seedInitialData();

server.listen(PORT, '127.0.0.1', () => {
  console.log(`====================================================`);
  console.log(`🚀 AI Comic & Story Studio activo en: http://localhost:${PORT}`);
  console.log(`📁 Carpeta de datos y activos IA: ${DATA_DIR}`);
  console.log(`====================================================`);
});
