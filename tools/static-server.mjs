/** static-server.mjs - local preview server, read only, and the pieces the studio reuses. */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bin': 'application/octet-stream',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.woff2': 'font/woff2',
};

// A baked IIIF info.json carries the production absolute id. Rewriting it to the
// requesting origin lets the same committed tiles serve from localhost unchanged.
const SITE_ORIGIN = 'https://higashimado.github.io/CelestialConcordance';

function sendInfoJson(file, req, res) {
  fs.readFile(file, 'utf8', (err, text) => {
    if (err) {
      res.writeHead(404).end('not found');
      return;
    }
    const origin = `http://${req.headers.host}`;
    const body = text.split(SITE_ORIGIN).join(origin);
    res.writeHead(200, {
      'Content-Type': MIME['.json'],
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(body);
  });
}

/** Serve one path out of the repository. The studio's server hands its reads here too. */
export function serveStatic(req, res) {
  let url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/') url = '/index.html';
  const file = path.join(ROOT, url);
  if (!file.startsWith(ROOT)) {
    res.writeHead(403).end('forbidden');
    return;
  }
  fs.stat(file, (err, st) => {
    if (!err && st.isDirectory()) {
      const idx = path.join(file, 'index.html');
      fs.stat(idx, (e2, st2) => {
        if (e2 || !st2.isFile()) {
          res.writeHead(404).end('not found: ' + url);
          return;
        }
        res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store' });
        sendBody(req, res, idx);
      });
      return;
    }
    if (err || !st.isFile()) {
      res.writeHead(404).end('not found: ' + url);
      return;
    }
    if (path.basename(file) === 'info.json') {
      sendInfoJson(file, req, res);
      return;
    }
    const mime = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': mime,
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
    });
    sendBody(req, res, file);
  });
}

/** The headers are the whole of a HEAD response. */
function sendBody(req, res, file) {
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(file).pipe(res);
}

/** True when a request is a plain read, which is everything this server will do. */
export function isRead(req) {
  return req.method === 'GET' || req.method === 'HEAD';
}

export function refuseMethod(res, allow) {
  res.writeHead(405, { Allow: allow, 'Cache-Control': 'no-store' });
  res.end('method not allowed here');
}

// ---- Entry ----

// Importing this file must not start a server, because the studio's server imports it
// for the pieces above and then binds its own port.
const isEntry = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntry) {
  const portArg = process.argv.find((a) => /^\d{4,5}$/.test(a));
  const port = Number(portArg || process.env.PORT || 8103);
  http
    .createServer((req, res) => {
      // Refuse writes aloud: a POST answered with the file would read as a success.
      if (!isRead(req)) {
        refuseMethod(res, 'GET, HEAD');
        return;
      }
      serveStatic(req, res);
    })
    .listen(port, '127.0.0.1', () => {
      console.log(`Serving ${ROOT} read only at http://localhost:${port}/`);
    });
}
