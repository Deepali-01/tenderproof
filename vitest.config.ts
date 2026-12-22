import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const fakes = fileURLToPath(new URL('./tests/fakes.ts', import.meta.url));
export default defineConfig({ test: { alias: { '@forge/kvs': fakes, '@forge/api': fakes }, include: ['src/**/*.test.ts', 'tests/**/*.test.ts'] } });
