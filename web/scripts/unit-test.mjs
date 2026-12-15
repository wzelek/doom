// Zero-dependency unit test runner (P3 #16): bundles test/unit.ts with the
// esbuild that is already a devDependency and runs it under node — no browser,
// no vitest, no new packages. Usage: node scripts/unit-test.mjs
import { build } from 'esbuild';

const OUT = '/tmp/opencode/unit-test.bundle.mjs';
await build({
  entryPoints: ['test/unit.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: OUT,
  logLevel: 'error',
});
// the bundle runs its checks on import and sets process.exitCode on failure
await import(OUT);