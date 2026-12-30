import { handleCloudflareApiRequest } from '../../cloudflare/express-handler';

export const onRequest = async (context: { request: Request }): Promise<Response> => {
  return handleCloudflareApiRequest(context.request);
};
