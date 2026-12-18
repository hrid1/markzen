import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import { env } from 'node:process';
import type { NextRequest } from 'next/server';

type RouteContext = { params: Promise<{ parts: string[] }> };
const upstream = env.MARKZEN_API_ORIGIN ?? 'http://127.0.0.1:8000';
const trustedIpHeader =
  env.MARKZEN_TRUSTED_CLIENT_IP_HEADER ??
  (env.VERCEL === '1' ? 'x-vercel-forwarded-for' : undefined);

function signClientAddress(
  request: NextRequest,
  path: string,
  headers: Headers,
) {
  const key = env.MARKZEN_DASHBOARD_PROXY_SECRET;
  // Configure this header only behind an ingress that overwrites incoming values.
  const ip = trustedIpHeader && request.headers.get(trustedIpHeader);
  if (!key || !ip || !isIP(ip)) return;
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', key)
    .update(`${timestamp}\n${request.method}\n${path}\n${ip}`)
    .digest('hex');
  headers.set('x-markzen-client-ip', ip);
  headers.set('x-markzen-client-time', timestamp);
  headers.set('x-markzen-client-signature', signature);
}

async function proxy(request: NextRequest, context: RouteContext) {
  const { parts } = await context.params;
  if (!parts.length || parts.some((part) => !/^[a-zA-Z0-9_-]+$/.test(part))) {
    return Response.json({ detail: 'Unknown API route' }, { status: 404 });
  }
  const url = new URL(
    '/api/v1/' + parts.map(encodeURIComponent).join('/'),
    upstream,
  );
  url.search = request.nextUrl.search;
  const headers = new Headers();
  for (const name of ['cookie', 'origin', 'content-type']) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  if (parts[0] === 'auth' && request.method === 'POST') {
    signClientAddress(request, url.pathname, headers);
  }
  const limit = 128 * 1024;
  const readBody = request.method !== 'GET' && request.method !== 'HEAD';
  let body: Uint8Array<ArrayBuffer> | undefined;
  if (readBody && request.body) {
    const reader = request.body.getReader();
    const buffer = new Uint8Array(limit);
    let length = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.length + length > limit) {
        await reader.cancel();
        return Response.json(
          { detail: 'Request body too large' },
          { status: 413 },
        );
      }
      buffer.set(value, length);
      length += value.length;
    }
    if (length) body = buffer.subarray(0, length);
  }
  try {
    const response = await fetch(url, {
      method: request.method,
      headers,
      body,
      cache: 'no-store',
      redirect: 'manual',
    });
    const resultHeaders = new Headers({ 'Cache-Control': 'no-store' });
    const contentType = response.headers.get('content-type');
    if (contentType) resultHeaders.set('content-type', contentType);
    for (const cookie of response.headers.getSetCookie())
      resultHeaders.append('Set-Cookie', cookie);
    return new Response(response.body, {
      status: response.status,
      headers: resultHeaders,
    });
  } catch {
    return Response.json(
      { detail: 'The Markzen API is unavailable.' },
      { status: 502 },
    );
  }
}

export const GET = proxy;
export const POST = proxy;
export const PATCH = proxy;
export const PUT = proxy;
export const DELETE = proxy;
