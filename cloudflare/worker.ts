import { handleCloudflareApiRequest } from './express-handler';

interface Env {
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
  FIREBASE_PROJECT_ID?: string;
  KANTOR_OWNER_UID?: string;
  FIREBASE_SERVICE_ACCOUNT_JSON?: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      return handleCloudflareApiRequest(request, env);
    }

    return env.ASSETS.fetch(request);
  }
};
