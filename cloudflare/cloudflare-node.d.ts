declare module 'cloudflare:node' {
  export function httpServerHandler(
    serverOrOptions: unknown
  ): (request: Request, env?: unknown, context?: unknown) => Promise<Response>;
}
