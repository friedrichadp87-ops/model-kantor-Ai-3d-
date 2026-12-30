export interface ServerRuntimeConfig {
  FIREBASE_PROJECT_ID?: string;
  KANTOR_OWNER_UID?: string;
  FIREBASE_SERVICE_ACCOUNT_JSON?: string;
}

let workerRuntimeConfig: ServerRuntimeConfig = {};

export function setServerRuntimeConfig(config: ServerRuntimeConfig): void {
  workerRuntimeConfig = { ...config };
}

export function getServerRuntimeEnv(name: keyof ServerRuntimeConfig | string): string {
  const workerValue = workerRuntimeConfig[name as keyof ServerRuntimeConfig];
  if (typeof workerValue === 'string' && workerValue.length > 0) return workerValue;
  const nodeEnv = (globalThis as unknown as {
    process?: { env?: Record<string, string | undefined> };
  }).process?.env;
  const value = nodeEnv?.[name];
  return typeof value === 'string' ? value : '';
}
