import { handleCloudflarePagesApiRequest } from '../../cloudflare/pages-handler';

export const onRequest = async (context: { request: Request }): Promise<Response> => {
  return handleCloudflarePagesApiRequest(context.request);
};
