const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 8765);
const PASSWORD = process.env.NV_CASINO_ADMIN_PASSWORD;
if (!PASSWORD) {
  console.error('NV_CASINO_ADMIN_PASSWORD is required.');
  process.exit(1);
}
const CONFIG_PATH = path.join(ROOT, 'admin.json');
const sessions = new Map();
const loginAttempts = new Map();

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

function defaultConfig() {
  return {
    mode: 'normal',
    startingBalance: 2500,
    enabledGames: { slots: true, roulette: true, blackjack: true, dice: true, hilo: true },
    maintenanceMode: false,
    dailyBonus: 250,
    jackpotSeed: 5000,
    announcements: true,
    reducedMotion: false
  };
}

function readConfig() {
  try {
    return { ...defaultConfig(), ...JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')) };
  } catch {
    return defaultConfig();
  }
}

function writeConfig(config) {
  const temp = `${CONFIG_PATH}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(config, null, 2)}\n`);
  fs.renameSync(temp, CONFIG_PATH);
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 10000) req.destroy();
    });
    req.on('end', () => {
      try { resolve(body ? JSON.parse(body) : {}); } catch { reject(new Error('Invalid JSON')); }
    });
  });
}

function cookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').filter(Boolean).map(pair => {
    const index = pair.indexOf('=');
    return [pair.slice(0, index).trim(), decodeURIComponent(pair.slice(index + 1).trim())];
  }));
}

function sessionFor(req) {
  const token = cookies(req)['nv_admin'];
  const session = token && sessions.get(token);
  return session && session.expires > Date.now() ? session : null;
}

function authorized(req) {
  return Boolean(sessionFor(req));
}

function csrfValid(req) {
  const session = sessionFor(req);
  return session && safeEqual(req.headers['x-csrf-token'] || '', session.csrf);
}

function trustedRequest(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = req.headers.host;
  return origin === `http://${host}` || origin === `https://${host}`;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (req.method === 'GET' && url.pathname === '/admin.json') {
    json(res, 200, readConfig());
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/admin/session') {
    json(res, 200, { authenticated: authorized(req) });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/admin/login') {
    try {
      const body = await readBody(req);
      const ip = req.socket.remoteAddress || 'unknown';
      const attempt = loginAttempts.get(ip) || { count: 0, until: 0 };
      if (attempt.until > Date.now()) return json(res, 429, { error: 'Too many attempts. Try again later.' });
      if (!trustedRequest(req) || !safeEqual(body.password || '', PASSWORD)) {
        attempt.count++;
        if (attempt.count >= 5) attempt.until = Date.now() + 15 * 60 * 1000;
        loginAttempts.set(ip, attempt);
        json(res, 401, { error: 'Incorrect passphrase' });
        return;
      }
      loginAttempts.delete(ip);
      const token = crypto.randomBytes(32).toString('base64url');
      const csrf = crypto.randomBytes(32).toString('base64url');
      sessions.set(token, { expires: Date.now() + 8 * 60 * 60 * 1000, csrf });
      const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Set-Cookie': [`nv_admin=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${8 * 60 * 60}${secure}`, `nv_csrf=${csrf}; SameSite=Strict; Path=/; Max-Age=${8 * 60 * 60}${secure}`],
        'Cache-Control': 'no-store'
      });
      res.end(JSON.stringify({ ok: true, csrf }));
    } catch {
      json(res, 400, { error: 'Invalid request' });
    }
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/admin/config') {
    if (!trustedRequest(req)) return json(res, 403, { error: 'Invalid origin' });
    if (!authorized(req)) return json(res, 401, { error: 'Authentication required' });
    if (!csrfValid(req)) return json(res, 403, { error: 'Invalid CSRF token' });
    try {
      const body = await readBody(req);
      const current = readConfig();
      const config = {
        mode: ['normal', 'lucky', 'unlucky'].includes(body.mode) ? body.mode : current.mode,
        startingBalance: Number.isFinite(Number(body.startingBalance)) ? Math.max(0, Math.min(100000, Number(body.startingBalance))) : current.startingBalance,
        maintenanceMode: Boolean(body.maintenanceMode),
        dailyBonus: Number.isFinite(Number(body.dailyBonus)) ? Math.max(0, Math.min(10000, Number(body.dailyBonus))) : current.dailyBonus,
        jackpotSeed: Number.isFinite(Number(body.jackpotSeed)) ? Math.max(0, Math.min(1000000, Number(body.jackpotSeed))) : current.jackpotSeed,
        announcements: Boolean(body.announcements),
        reducedMotion: Boolean(body.reducedMotion),
        enabledGames: {
          slots: body.enabledGames ? Boolean(body.enabledGames.slots) : current.enabledGames.slots,
          roulette: body.enabledGames ? Boolean(body.enabledGames.roulette) : current.enabledGames.roulette,
          blackjack: body.enabledGames ? Boolean(body.enabledGames.blackjack) : current.enabledGames.blackjack,
          dice: body.enabledGames ? Boolean(body.enabledGames.dice) : current.enabledGames.dice,
          hilo: body.enabledGames ? Boolean(body.enabledGames.hilo) : current.enabledGames.hilo
        }
      };
      writeConfig(config);
      json(res, 200, config);
    } catch {
      json(res, 400, { error: 'Invalid configuration' });
    }
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/admin/logout') {
    const token = cookies(req)['nv_admin'];
    sessions.delete(token);
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Set-Cookie': 'nv_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0',
      'Cache-Control': 'no-store'
    });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (!['GET', 'HEAD'].includes(req.method)) {
    json(res, 405, { error: 'Method not allowed' });
    return;
  }

  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { res.writeHead(400); res.end('Bad request'); return; }
  if (pathname === '/') pathname = '/index.html';
  const file = path.resolve(ROOT, `.${pathname}`);
  if (file !== ROOT && !file.startsWith(`${ROOT}${path.sep}`)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  fs.readFile(file, (error, data) => {
    if (error) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, {
      'Content-Type': mime[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:",
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer'
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
});

setInterval(() => {
  for (const [token, session] of sessions) if (session.expires <= Date.now()) sessions.delete(token);
}, 60 * 1000).unref();

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Noir & Velvet listening on http://localhost:${PORT}`);
});
