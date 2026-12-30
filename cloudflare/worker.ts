import { handleCloudflareApiRequest } from './express-handler';
import {
  handleOrchestratorRequest,
  processOrchestratorQueue,
  processOrchestratorCron,
} from './orchestrator.js';

interface Env {
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
  AGENT_QUEUE: {
    send(message: unknown, options?: { delaySeconds?: number }): Promise<void>;
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/orchestrator/')) {
      return handleOrchestratorRequest(request, env);
    }

    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      return handleCloudflareApiRequest(request);
    }

    return env.ASSETS.fetch(request);
  },

  async queue(batch: { messages: Array<{ body: unknown; attempts: number; ack(): void; retry(options?: { delaySeconds: number }): void }> }, env: Env): Promise<void> {
    await processOrchestratorQueue(batch, env);
  },

  async scheduled(event: unknown, env: Env, ctx: { waitUntil(promise: Promise<unknown>): void }): Promise<void> {
    ctx.waitUntil(processOrchestratorCron(event, env));
  },
};
