import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openStore, NotFoundError } from './db.js';
import { ValidationError } from '../public/js/model.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PUBLIC = join(ROOT, 'public');
const MAX_BODY = 5 * 1024 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

/**
 * Nur bekannte Namen annehmen. Das verhindert, dass fremde Webseiten die App über
 * einen umgebogenen DNS-Eintrag (DNS-Rebinding) erreichen.
 */
export function hostAllowed(hostHeader, extra = []) {
  const host = String(hostHeader ?? '').toLowerCase().replace(/:\d+$/, '');
  const own = hostname().toLowerCase();
  return (
    ['localhost', '127.0.0.1', '[::1]', own, ...extra].includes(host) ||
    /^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net$/.test(host) ||
    // Tailscale-Adressen 100.64.0.0/10
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$/.test(host)
  );
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { ...SECURITY_HEADERS, 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}

const sendJson = (res, status, data, headers = {}) =>
  send(res, status, JSON.stringify(data), { 'Content-Type': MIME['.json'], ...headers });

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= MAX_BODY) chunks.push(chunk);
  }
  if (size > MAX_BODY) throw new ValidationError('Die Datei ist zu groß (höchstens 5 MB)');
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null');
  } catch {
    throw new ValidationError('Die Anfrage ist kein gültiges JSON');
  }
}

async function serveStatic(req, res, pathname) {
  let relative;
  try {
    relative = normalize(decodeURIComponent(pathname === '/' ? '/index.html' : pathname));
  } catch {
    return send(res, 400, 'Ungültige Adresse');
  }
  const file = join(PUBLIC, relative);
  const type = MIME[extname(file).toLowerCase()];
  if (!file.startsWith(PUBLIC + sep) || !type) return send(res, 404, 'Nicht gefunden');
  try {
    const content = await readFile(file);
    send(res, 200, req.method === 'HEAD' ? undefined : content, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
  } catch {
    send(res, 404, 'Nicht gefunden');
  }
}

export function createApp(store, { allowedHosts = [] } = {}) {
  let backupTimer = null;
  const scheduleBackup = () => {
    if (backupTimer) return;
    backupTimer = setTimeout(() => {
      backupTimer = null;
      try { store.writeBackup(); } catch (error) { console.error('Sicherung fehlgeschlagen:', error.message); }
    }, 5000);
    backupTimer.unref();
  };

  const routes = [
    ['GET', /^\/api\/state$/, () => store.snapshot()],
    ['GET', /^\/api\/health$/, () => ({ ok: true })],
    ['POST', /^\/api\/years$/, (_, body) => store.createYear(body)],
    ['DELETE', /^\/api\/years\/(\d{4})$/, ([year]) => {
      store.writeBackup(`vor-loeschen-${new Date().toISOString().replace(/[:.]/g, '-')}`);
      return store.deleteYear(Number(year));
    }],
    ['PUT', /^\/api\/years\/(\d{4})\/settings$/, ([year], body) => store.saveSettings(Number(year), body?.settings, body?.subjectProfiles)],
    ['POST', /^\/api\/years\/(\d{4})\/import$/, ([year], body) => store.importSubjects(Number(year), body?.subjects)],
    ['POST', /^\/api\/subjects$/, (_, body) => store.createSubject(body)],
    ['PUT', /^\/api\/subjects\/([\w-]+)$/, ([id], body) => store.updateSubject(id, body)],
    ['DELETE', /^\/api\/subjects\/([\w-]+)$/, ([id]) => store.deleteSubject(id)],
    ['POST', /^\/api\/grades$/, (_, body) => store.createGrade(body)],
    ['PUT', /^\/api\/grades\/([\w-]+)$/, ([id], body) => store.updateGrade(id, body)],
    ['DELETE', /^\/api\/grades\/([\w-]+)$/, ([id]) => store.deleteGrade(id)],
    ['POST', /^\/api\/restore$/, (_, body) => {
      // Vor dem Überschreiben den alten Stand aufheben.
      store.writeBackup(`vor-wiederherstellung-${new Date().toISOString().replace(/[:.]/g, '-')}`);
      return store.restore(body);
    }],
  ];

  return createServer(async (req, res) => {
    try {
      if (!hostAllowed(req.headers.host, allowedHosts)) return send(res, 421, 'Unbekannter Hostname');
      const { pathname } = new URL(req.url, 'http://localhost');

      if (pathname === '/api/export' && req.method === 'GET') {
        const name = `notentracker-${new Date().toISOString().slice(0, 10)}.json`;
        return sendJson(res, 200, store.exportData(), { 'Content-Disposition': `attachment; filename="${name}"` });
      }

      if (pathname.startsWith('/api/')) {
        const writing = req.method !== 'GET';
        // Eigene Kopfzeile: fremde Seiten können sie nicht ohne Erlaubnis (CORS) setzen.
        if (writing && req.headers['x-notentracker'] !== '1') return sendJson(res, 403, { error: 'Anfrage abgelehnt' });
        for (const [method, pattern, handler] of routes) {
          const match = method === req.method && pathname.match(pattern);
          if (!match) continue;
          const body = writing && req.method !== 'DELETE' ? await readJson(req) : null;
          const result = handler(match.slice(1), body);
          if (writing) scheduleBackup();
          return sendJson(res, 200, result ?? { ok: true });
        }
        return sendJson(res, 404, { error: 'Unbekannte Adresse' });
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Nicht erlaubt');
      await serveStatic(req, res, pathname);
    } catch (error) {
      if (error instanceof ValidationError) return sendJson(res, 400, { error: error.message });
      if (error instanceof NotFoundError) return sendJson(res, 404, { error: error.message });
      console.error(error);
      sendJson(res, 500, { error: 'Interner Fehler' });
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const portArg = process.argv.find((a) => a.startsWith('--port='))?.slice(7);
  const port = Number(portArg || process.env.PORT || 4000);
  const host = process.env.HOST || '127.0.0.1';
  const dataDir = resolve(process.env.DATA_DIR || join(ROOT, 'data'));
  const allowedHosts = (process.env.ALLOWED_HOSTS || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
  const store = openStore(dataDir);
  store.writeBackup();
  const server = createApp(store, { allowedHosts });
  server.on('error', (error) => {
    console.error(error.code === 'EADDRINUSE' ? `Port ${port} ist schon belegt.` : error);
    process.exit(1);
  });
  server.listen(port, host, () => console.log(`Notentracker läuft auf http://${host}:${port} (Daten: ${dataDir})`));
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      store.close();
      process.exit(0);
    });
  }
}
