
import * as http from "http";
import * as fs from "fs";
import * as path from "path";
import { brandHtmlTitle, readBrand } from "../../shared/brand.js";
import { fillProductTokens } from "../../shared/product.js";
import { addDenUiMarker } from "../../shared/ui-marker.js";
import { engineVersion } from "../../shared/paths.js";
import { isStampedFile, stampAssetUrls } from "../../updates/asset-stamp.js";


const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript",
  ".mjs": "application/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".zip": "application/zip",
  ".txt": "text/plain",
};

function mime(filePath: string): string {
  return (
    MIME[path.extname(filePath).toLowerCase()] ?? "application/octet-stream"
  );
}


export function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk: Buffer) => {
      body += chunk.toString();
    });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

export function readBodyCapped(
  req: http.IncomingMessage,
  max: number,
): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let over = false;
    req.on("data", (chunk: Buffer) => {
      if (over) return;
      size += chunk.length;
      if (size > max) {
        over = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () =>
      resolve(over ? null : Buffer.concat(chunks).toString("utf-8")),
    );
    req.on("error", reject);
  });
}

export const SERVED_METHODS: ReadonlySet<string> = new Set([
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
]);

export function sendMethodNotAllowed(
  res: http.ServerResponse,
  allow = "GET, HEAD, POST, PUT, PATCH, DELETE",
): void {
  res.setHeader("Allow", allow);
  sendJson(
    res,
    {
      ok: false,
      code: "method_not_allowed",
      error: `This method isn't served here. Allowed: ${allow}.`,
    },
    405,
  );
}

export function readMethodOnly(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  also: readonly string[] = [],
): boolean {
  const m = (req.method ?? "GET").toUpperCase();
  if (m === "GET" || m === "HEAD" || also.includes(m)) return true;
  sendMethodNotAllowed(res, ["GET", "HEAD", ...also].join(", "));
  return false;
}

export function sendJson(
  res: http.ServerResponse,
  data: unknown,
  status = 200,
): void {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

let htmlFill: ((html: string) => string) | null = null;
export function setHtmlFill(fn: ((html: string) => string) | null): void {
  htmlFill = fn;
}

let assetVersion: string | null | undefined;
export function setAssetVersion(v: string | null): void {
  assetVersion = v;
}
export function stampServed(file: string, text: string): string {
  if (assetVersion === undefined) assetVersion = engineVersion() ?? null;
  return assetVersion && isStampedFile(file)
    ? stampAssetUrls(text, assetVersion)
    : text;
}

export function serveFile(
  res: http.ServerResponse,
  filePath: string,
  transform?: (html: string) => string,
  status = 200,
): void {
  try {
    let data: Buffer | string = fs.readFileSync(filePath);
    if (transform) data = transform(data.toString("utf-8"));
    if (filePath.endsWith(".html") || filePath.endsWith(".js"))
      data = fillProductTokens(data.toString("utf-8"));
    if (filePath.endsWith(".html")) {
      data = addDenUiMarker(brandHtmlTitle(String(data), readBrand()));
      if (htmlFill) data = htmlFill(data);
    }
    if (isStampedFile(filePath)) data = stampServed(filePath, String(data));
    const headers: Record<string, string> = { "Content-Type": mime(filePath) };
    if (filePath.endsWith(".html") || filePath.endsWith(".js"))
      headers["Cache-Control"] = "no-store";
    if (filePath.endsWith(".html") && !res.getHeader("Referrer-Policy"))
      headers["Referrer-Policy"] = "same-origin";
    res.writeHead(status, headers);
    res.end(data);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found");
  }
}

export const UNTRUSTED_FILE_HEADERS: Readonly<Record<string, string>> = {
  "Content-Security-Policy":
    "sandbox allow-scripts allow-popups allow-downloads; frame-ancestors 'self'",
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
};

export function serveUntrustedFile(
  res: http.ServerResponse,
  filePath: string,
): void {
  let data: Buffer;
  try {
    data = fs.readFileSync(filePath);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found");
    return;
  }
  res.writeHead(200, {
    "Content-Type": mime(filePath),
    ...UNTRUSTED_FILE_HEADERS,
  });
  res.end(data);
}

export function send400(res: http.ServerResponse, msg: string): void {
  res.writeHead(400, { "Content-Type": "text/plain" });
  res.end(msg);
}

export function send404(res: http.ServerResponse): void {
  res.writeHead(404, { "Content-Type": "text/plain" });
  res.end("not found");
}

export function escAttr(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

export function shortRunId(): string {
  return Math.random().toString(36).slice(2, 8);
}
