import { createServer } from 'node:http';
import { httpServerHandler } from 'cloudflare:node';
import { createApiApp } from '../server.ts';

// Workers and Pages can run Node HTTP servers through Cloudflare's HTTP bridge.
// FFmpeg is deliberately disabled here: child_process is only a compatibility
// stub on Workers. Video assembly must use a browser renderer or an external
// native Windows media worker; the rest of the API continues to run normally.
const apiServer = createServer(
  createApiApp({
    ffmpegProbe: async () => false,
  })
);
apiServer.listen(8787);

// httpServerHandler returns a Worker handler object, not a bare function.
const cloudflareHttpHandler = httpServerHandler({ port: 8787 }) as unknown as {
  fetch(request: Request): Promise<Response>;
};

export function handleCloudflareApiRequest(request: Request): Promise<Response> {
  return cloudflareHttpHandler.fetch(request);
}
