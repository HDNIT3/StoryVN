import type { ConfigService } from '@nestjs/config';

const JWT_SECRET_KEYS = ['JWT_SECRET', 'JWT_REFRESH_SECRET'] as const;
type JwtSecretKey = (typeof JWT_SECRET_KEYS)[number];

function isConfiguredSecret(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function validateJwtSecrets(config: Record<string, unknown>): Record<string, unknown> {
  const missing = JWT_SECRET_KEYS.filter(key => !isConfiguredSecret(config[key]));
  if (missing.length) {
    throw new Error(`Missing required configuration: ${missing.join(', ')}`);
  }
  return config;
}

export function getJwtSecret(config: ConfigService, key: JwtSecretKey): string {
  const value = config.get<unknown>(key);
  if (!isConfiguredSecret(value)) {
    throw new Error(`Missing required configuration: ${key}`);
  }
  return value;
}

export function getJwtSecrets(config: ConfigService) {
  return {
    access: getJwtSecret(config, 'JWT_SECRET'),
    refresh: getJwtSecret(config, 'JWT_REFRESH_SECRET'),
  };
}
