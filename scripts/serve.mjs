#!/usr/bin/env node
/**
 * Zero-dependency static preview server for Muify Web App (`dist/`).
 * Supports SPA fallback, HTTP Range requests for local audio seeking,
 * and an optional same-origin `/v1/*` + `/health` reverse proxy via `API_PROXY`.
 */
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../dist');
const port = Number(process.env.PORT || 4175);
const host = process.env.HOST || '127.0.0.1';
const apiProxy = (process.env.API_PROXY || '').replace(/\/+$/, '');
const upstreamProxyEnv = process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy || '';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/opus',
  '.wav': 'audio/wav',
  '.webm': 'audio/webm',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8'
};

function rewriteSetCookie(cookies) {
  if (!Array.isArray(cookies)) return cookies;
  return cookies.map((cookie) =>
    cookie
      .replace(/;\s*Secure/gi, '')
      .replace(/;\s*Domain=[^;]*/gi, '')
      .replace(/;\s*SameSite=None/gi, '; SameSite=Lax')
  );
}

function proxyRequest(req, res) {
  const target = new URL(apiProxy + req.url);
  if (upstreamProxyEnv && target.protocol === 'https:') {
    // Node's built-in `https.request` ignores HTTPS_PROXY; delegate through `curl` in local dev
    // environments that sit behind an outbound HTTP proxy so preview matches production Caddy.
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const args = [
        '-sS',
        '-i',
        '--max-time',
        '15',
        '-X',
        req.method || 'GET',
        '-H',
        `Origin: ${target.origin}`,
        '-H',
        `Referer: ${target.origin}/`
      ];
      for (const h of ['cookie', 'authorization', 'content-type', 'x-muify-csrf', 'accept', 'range']) {
        if (req.headers[h]) args.push('-H', `${h}: ${req.headers[h]}`);
      }
      const body = Buffer.concat(chunks);
      if (body.length > 0) {
        args.push('--data-binary', body.toString('utf8'));
      }
      args.push(target.toString());
      execFile('curl', args, { encoding: 'buffer', maxBuffer: 16 * 1024 * 1024 }, (err, stdout) => {
        if (err && !stdout?.length) {
          if (!res.headersSent) {
            res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ error: { code: 'proxy_error', message: String(err.message || err) } }));
          }
          return;
        }
        const raw = stdout.toString('latin1');
        // Handle optional proxy `HTTP/1.1 200 Connection established` preamble before final response block.
        const blocks = raw.split(/\r?\n\r?\n/);
        let headerIdx = 0;
        while (headerIdx + 1 < blocks.length && /Connection established/i.test(blocks[headerIdx])) {
          headerIdx += 1;
        }
        const headerText = blocks[headerIdx] || '';
        const bodyStart = raw.indexOf(headerText) + headerText.length;
        const bodyBuf = stdout.subarray(Buffer.byteLength(raw.slice(0, bodyStart), 'latin1')).subarray(raw.slice(bodyStart).startsWith('\r\n\r\n') ? 4 : 2);
        const lines = headerText.split(/\r?\n/);
        const statusMatch = /^HTTP\/[\d.]+\s+(\d{3})/.exec(lines[0] || '');
        const status = statusMatch ? Number(statusMatch[1]) : 502;
        const outHeaders = {};
        const setCookies = [];
        for (const line of lines.slice(1)) {
          const colon = line.indexOf(':');
          if (colon <= 0) continue;
          const name = line.slice(0, colon).trim().toLowerCase();
          const val = line.slice(colon + 1).trim();
          if (name === 'transfer-encoding' || name === 'content-encoding' || name === 'content-length') continue;
          if (name === 'set-cookie') setCookies.push(val);
          else outHeaders[name] = val;
        }
        if (setCookies.length > 0) outHeaders['set-cookie'] = rewriteSetCookie(setCookies);
        outHeaders['content-length'] = String(bodyBuf.length);
        res.writeHead(status, outHeaders);
        res.end(bodyBuf);
      });
    });
    return;
  }

  const lib = target.protocol === 'https:' ? https : http;
  const headers = { ...req.headers, host: target.host };
  // Rewrite Origin/Referer so the upstream same-origin CSRF check accepts local dev requests.
  if (headers.origin) headers.origin = target.origin;
  if (headers.referer) headers.referer = `${target.origin}/`;
  delete headers['accept-encoding'];
  delete headers['connection'];
  headers.connection = 'close';

  const proxyReq = lib.request(
    {
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port || (target.protocol === 'https:' ? 443 : 80),
      method: req.method,
      path: target.pathname + target.search,
      headers,
      timeout: 15_000
    },
    (proxyRes) => {
      const resHeaders = { ...proxyRes.headers };
      if (resHeaders['set-cookie']) {
        resHeaders['set-cookie'] = rewriteSetCookie(resHeaders['set-cookie']);
      }
      res.writeHead(proxyRes.statusCode || 502, resHeaders);
      proxyRes.pipe(res);
    }
  );

  proxyReq.on('timeout', () => {
    proxyReq.destroy(new Error('Upstream timeout'));
  });

  proxyReq.on('error', (err) => {
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: { code: 'proxy_error', message: String(err.message || err) } }));
    }
  });

  req.pipe(proxyReq);
}

function serveFile(filePath, req, res) {
  const stat = fs.statSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME[ext] || 'application/octet-stream';
  const cacheControl =
    ext === '.html' ? 'no-cache' : filePath.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'public, max-age=3600';

  const range = req.headers.range;
  if (range && stat.size > 0 && /^bytes=\d*-\d*$/.test(range)) {
    const [startRaw, endRaw] = range.replace('bytes=', '').split('-');
    let start = startRaw === '' ? 0 : Number(startRaw);
    let end = endRaw === '' ? stat.size - 1 : Number(endRaw);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= stat.size) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
      res.end();
      return;
    }
    end = Math.min(end, stat.size - 1);
    res.writeHead(206, {
      'Content-Type': contentType,
      'Content-Range': `bytes ${start}-${end}/${stat.size}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1,
      'Cache-Control': cacheControl
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': stat.size,
    'Accept-Ranges': 'bytes',
    'Cache-Control': cacheControl
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer((req, res) => {
  const rawUrl = req.url || '/';
  const pathname = decodeURIComponent(rawUrl.split('?')[0]);

  if (apiProxy && (pathname.startsWith('/v1/') || pathname === '/health')) {
    proxyRequest(req, res);
    return;
  }

  const candidate = path.resolve(distDir, '.' + pathname);
  if (!candidate.startsWith(distDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  let target = candidate;
  if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
    target = path.join(target, 'index.html');
  }

  if (fs.existsSync(target) && fs.statSync(target).isFile()) {
    serveFile(target, req, res);
    return;
  }

  // SPA fallback for client routes
  const fallback = path.join(distDir, 'index.html');
  if (fs.existsSync(fallback)) {
    serveFile(fallback, req, res);
    return;
  }

  res.writeHead(404);
  res.end('Not found — run npm run build first.');
});

server.listen(port, host, () => {
  console.log(`Muify Web App listening on http://${host}:${port}/`);
  if (apiProxy) console.log(`Proxying /v1/* and /health -> ${apiProxy}`);
});
