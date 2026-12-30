interface ServiceFetcher {
  fetch(request: Request): Promise<Response>;
}

interface Env {
  KANTOR_API: ServiceFetcher;
}

export const onRequest = async (context: {
  request: Request;
  env: Env;
}): Promise<Response> => {
  // Cloudflare Pages is the frontend/edge gateway. The Node/Express API runs
  // in the dedicated Cloudflare Worker and is called with a private Service
  // Binding (no public origin URL and no second Express runtime in Pages).
  return context.env.KANTOR_API.fetch(context.request);
};
