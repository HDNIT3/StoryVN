// Keep the original CLI entry point, but only run the isolated Vitest fixture.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const result = spawnSync(process.execPath, [
  'node_modules/vitest/vitest.mjs', 'run', '--config', 'vitest.config.e2e.ts',
  'test/account-flows.e2e-spec.ts', '-t', 'author request lifecycle',
], { cwd: fileURLToPath(new URL('../', import.meta.url)), stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
