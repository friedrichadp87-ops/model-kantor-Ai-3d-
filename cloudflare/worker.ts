import { handleCloudflareApiRequest } from './express-handler';

interface Env {
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      return handleCloudflareApiRequest(request);
    }

    return env.ASSETS.fetch(request);
  },
};
