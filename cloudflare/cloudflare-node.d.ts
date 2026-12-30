declare module 'cloudflare:node' {
  export interface HttpServerWorkerHandler {
    fetch(request: Request): Promise<Response>;
  }

  export function httpServerHandler(
    serverOrOptions: unknown
  ): HttpServerWorkerHandler;
}
