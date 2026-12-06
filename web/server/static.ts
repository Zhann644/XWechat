import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import path from 'node:path';

/** 极简静态文件：只读普通文件，拒绝目录穿越，不做目录列表。 */

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

export function contentType(file: string): string {
  return MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
}

export function sendText(
  response: ServerResponse,
  status: number,
  body: string,
  extra: Record<string, string> = {},
): void {
  response.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    ...extra,
  });
  response.end(body);
}

export function sendJson(
  response: ServerResponse,
  status: number,
  value: unknown,
): void {
  const body = JSON.stringify(value);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  response.end(body);
}

export function setSecurityHeaders(
  response: ServerResponse,
  connectSources: readonly string[],
): void {
  response.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self'",
      "img-src 'self' data:",
      `connect-src ${["'self'", ...connectSources].join(' ')}`,
      "frame-ancestors 'none'",
      "base-uri 'none'",
      "form-action 'self'",
    ].join('; '),
  );
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Cache-Control', 'no-store');
}

/**
 * 在 root 下找相对路径并发送。
 * 返回 false 表示没有这个文件（调用方决定 404 还是继续匹配其他 root）。
 */
export async function serveStatic(
  response: ServerResponse,
  root: string,
  relative: string,
  method: string,
): Promise<boolean> {
  const normalized = normalizeRelative(relative);
  if (normalized === undefined) return false;

  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(resolvedRoot, normalized);
  if (
    resolved !== resolvedRoot &&
    !resolved.startsWith(`${resolvedRoot}${path.sep}`)
  )
    return false;

  let info;
  try {
    info = await stat(resolved);
  } catch {
    return false;
  }
  if (!info.isFile()) return false;

  response.writeHead(200, {
    'Content-Type': contentType(resolved),
    'Content-Length': info.size,
  });
  if (method === 'HEAD') {
    response.end();
    return true;
  }

  await new Promise<void>((resolve) => {
    const stream = createReadStream(resolved);
    stream.on('error', () => {
      if (!response.headersSent) response.writeHead(500);
      response.end();
      resolve();
    });
    stream.on('close', () => resolve());
    stream.pipe(response);
  });
  return true;
}

function normalizeRelative(relative: string): string | undefined {
  let decoded: string;
  try {
    decoded = decodeURIComponent(relative);
  } catch {
    return undefined;
  }
  if (decoded.includes('\0')) return undefined;

  const trimmed = decoded.replace(/^\/+/, '');
  if (trimmed === '') return undefined;

  const parts = trimmed.split('/');
  for (const part of parts) {
    if (part === '' || part === '.' || part === '..') return undefined;
    if (path.isAbsolute(part)) return undefined;
  }
  return parts.join(path.sep);
}
