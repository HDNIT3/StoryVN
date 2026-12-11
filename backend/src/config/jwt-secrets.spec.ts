import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import { getJwtSecret, getJwtSecrets, validateJwtSecrets } from './jwt-secrets.js';

const valid = { JWT_SECRET: 'qa-access-only', JWT_REFRESH_SECRET: 'qa-refresh-only' };
const config = (values: Record<string, unknown>) => ({ get: (key: string) => values[key] }) as ConfigService;

describe('required JWT configuration', () => {
  it.each(['JWT_SECRET', 'JWT_REFRESH_SECRET'] as const)('rejects an absent or blank %s', key => {
    for (const value of [undefined, null, '', '  \t\n', 42, false]) {
      const values = { ...valid, [key]: value };
      expect(() => validateJwtSecrets(values)).toThrow(key);
      expect(() => getJwtSecret(config(values), key)).toThrow(key);
      expect(() => getJwtSecrets(config(values))).toThrow(key);
    }
  });

  it('reports both missing variable names without logging configuration values', () => {
    expect(() => validateJwtSecrets({})).toThrow('Missing required configuration: JWT_SECRET, JWT_REFRESH_SECRET');
    try { validateJwtSecrets({ ...valid, JWT_REFRESH_SECRET: '' }); }
    catch (error) { expect((error as Error).message).not.toContain(valid.JWT_SECRET); }
  });

  it('retains configured secrets exactly and preserves unrelated configuration', () => {
    const values = { JWT_SECRET: '  qa access secret  ', JWT_REFRESH_SECRET: 'qa refresh secret', PORT: '3000' };
    expect(validateJwtSecrets(values)).toBe(values);
    expect(getJwtSecrets(config(values))).toEqual({ access: values.JWT_SECRET, refresh: values.JWT_REFRESH_SECRET });
  });

  it('rejects a missing refresh key before signing any access token', async () => {
    const { AuthService } = await import('../modules/auth/services/auth.service.js');
    const jwt = { signAsync: vi.fn() };
    const service = new AuthService({} as never, {} as never, {} as never, jwt as never, config({ JWT_SECRET: valid.JWT_SECRET }), {} as never);
    await expect((service as any).generateTokens({ _id: 'qa-user' })).rejects.toThrow('JWT_REFRESH_SECRET');
    expect(jwt.signAsync).not.toHaveBeenCalled();
  });
});
