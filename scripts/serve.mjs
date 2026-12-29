#!/usr/bin/env node
/* Minimal static preview server for out/local (or --dir). Supports Range for audio seeks. */
import { createServer, request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";

const rootArg = process.argv.includes("--dir") ? process.argv[process.argv.indexOf("--dir") + 1] : null;
const root = path.resolve(rootArg || "out/local");
const port = Number(process.env.PORT || 4173);

const API_PROXY = (process.env.API_PROXY || "").replace(/\/$/, "");
const PROXY_PREFIXES = ["/v1/", "/health", "/admin", "/dashboard"];

function proxyApi(req, res) {
  const target = new URL(API_PROXY);
  const client = target.protocol === "https:" ? httpsRequest : httpRequest;
  const headers = { ...req.headers, host: target.host };
  if (headers.origin) headers.origin = target.origin; // dev proxy: keep browser Origin same-origin with the API
  const upstream = client(
    {
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port || (target.protocol === "https:" ? 443 : 80),
      path: req.url,
      method: req.method,
      headers,
    },
    (upstreamRes) => {
      res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers);
      upstreamRes.pipe(res);
    }
  );
  upstream.on("error", () => {
    res.writeHead(502, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: { code: "bad_gateway", message: "API proxy unreachable" } }));
  });
  req.pipe(upstream);
}

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".mp3": "audio/mpeg",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (API_PROXY && PROXY_PREFIXES.some((p) => url.pathname === p.replace(/\/$/, "") || url.pathname.startsWith(p))) {
      proxyApi(req, res);
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith("/")) rel += "index.html";
    let file = path.resolve(root, "." + rel);
    if (!file.startsWith(root)) {
      res.writeHead(403).end("forbidden");
      return;
    }
    let st;
    try {
      st = await stat(file);
      if (st.isDirectory()) {
        file = path.join(file, "index.html");
        st = await stat(file);
      }
    } catch {
      res.writeHead(404, { "content-type": "text/plain" }).end("not found");
      return;
    }
    const type = TYPES[path.extname(file).toLowerCase()] || "application/octet-stream";
    const headers = {
      "content-type": type,
      "accept-ranges": "bytes",
      "cache-control": "no-cache",
    };
    const range = req.headers.range;
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (m) {
        let start = m[1] === "" ? null : Number(m[1]);
        let end = m[2] === "" ? null : Number(m[2]);
        if (start === null) {
          start = Math.max(0, st.size - (end || 0));
          end = st.size - 1;
        } else if (end === null || end >= st.size) {
          end = st.size - 1;
        }
        if (start > end || start >= st.size) {
          res.writeHead(416, { "content-range": `bytes */${st.size}` }).end();
          return;
        }
        res.writeHead(206, {
          ...headers,
          "content-range": `bytes ${start}-${end}/${st.size}`,
          "content-length": end - start + 1,
        });
        if (req.method === "HEAD") return res.end();
        createReadStream(file, { start, end }).pipe(res);
        return;
      }
    }
    res.writeHead(200, { ...headers, "content-length": st.size });
    if (req.method === "HEAD") return res.end();
    createReadStream(file).pipe(res);
  } catch (err) {
    res.writeHead(500, { "content-type": "text/plain" }).end(String(err));
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Muify preview: http://127.0.0.1:${port}/  (en: /en/  fa: /fa/)`);
});
