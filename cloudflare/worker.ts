import { handleCloudflareApiRequest } from './express-handler';
import {
  consumeCloudJobs,
  handleCloudStorageRequest,
  type CloudStorageEnv
} from './storage-api';

interface Env extends CloudStorageEnv {
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/cloud-storage/v1/')) {
      try {
        return await handleCloudStorageRequest(request, env);
      } catch (error) {
        console.error('Cloud storage request failed:', error instanceof Error ? error.message : 'unknown error');
        return Response.json(
          { ok: false, error: 'Layanan Cloud Storage mengalami kesalahan internal.' },
          { status: 500, headers: { 'Cache-Control': 'no-store' } }
        );
      }
    }

    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      return handleCloudflareApiRequest(request);
    }

    return env.ASSETS.fetch(request);
  },

  async queue(
    batch: Parameters<typeof consumeCloudJobs>[0],
    env: Env
  ): Promise<void> {
    await consumeCloudJobs(batch, env);
  }
};
