import serverless from 'serverless-http';
import { createApiApp } from '../server.ts';

interface CloudflarePageRequestEvent {
  version: '2.0';
  rawPath: string;
  rawQueryString: string;
  headers: Record<string, string>;
  cookies?: string[];
  body: string;
  isBase64Encoded: boolean;
  requestContext: {
    requestId: string;
    http: {
      method: string;
      sourceIp: string;
    };
  };
}

interface CloudflarePageResponse {
  statusCode: number;
  headers?: Record<string, string>;
  cookies?: string[];
  body?: string;
  isBase64Encoded?: boolean;
}

const apiHandler = serverless(
  createApiApp({
    // Pages Functions is also a Workers runtime: native child_process/FFmpeg
    // is unavailable. Use browser rendering or a separate media worker instead.
    ffmpegProbe: async () => false,
  }),
  {
    binary: ['audio/*', 'video/*', 'image/*', 'application/octet-stream'],
  }
);

function encodeBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

function decodeBase64(value: string): ArrayBuffer {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes.buffer as ArrayBuffer;
}

/**
 * Pages Functions runs on the Fetch Request/Response model. Adapt the incoming
 * request to API Gateway v2 for serverless-http, which invokes the existing
 * Express app without creating a Node HTTP listening server.
 */
export async function handleCloudflarePagesApiRequest(
  request: Request
): Promise<Response> {
  const url = new URL(request.url);
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  const bodyBytes = hasBody ? new Uint8Array(await request.arrayBuffer()) : new Uint8Array();
  const headers = Object.fromEntries(request.headers.entries());

  const event: CloudflarePageRequestEvent = {
    version: '2.0',
    rawPath: url.pathname,
    rawQueryString: url.search.startsWith('?') ? url.search.slice(1) : url.search,
    headers,
    cookies: request.headers.has('cookie')
      ? [request.headers.get('cookie') || '']
      : [],
    body: hasBody ? encodeBase64(bodyBytes) : '',
    isBase64Encoded: hasBody,
    requestContext: {
      requestId: request.headers.get('cf-ray') || crypto.randomUUID(),
      http: {
        method: request.method,
        sourceIp: request.headers.get('cf-connecting-ip') || '0.0.0.0',
      },
    },
  };

  const result = (await apiHandler(event, {})) as CloudflarePageResponse;
  const responseHeaders = new Headers();

  for (const [name, value] of Object.entries(result.headers || {})) {
    if (value) responseHeaders.set(name, value);
  }
  for (const cookie of result.cookies || []) {
    responseHeaders.append('set-cookie', cookie);
  }

  const status = result.statusCode || 200;
  const noBody = request.method === 'HEAD' || status === 204 || status === 304;
  const responseBody = noBody
    ? null
    : result.isBase64Encoded
      ? decodeBase64(result.body || '')
      : result.body || '';

  return new Response(responseBody, {
    status,
    headers: responseHeaders,
  });
}
