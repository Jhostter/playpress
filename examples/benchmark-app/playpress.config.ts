import { defineConfig } from 'playpress';

export default defineConfig({
  testDir: './e2e',
  baseURL: 'http://127.0.0.1:4173',
  webServer: {
    command: 'node --require tsx/cjs server.ts',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: true,
    timeout: 15_000,
  },
  determinism: {
    seed: 'auto',
    network: {
      // El motor de determinismo controla automaticamente la latencia de /api/sync
      intercept: ['**/api/sync'],
      latencyProbe: [40, 650],
    },
  },
  plugins: [],
});
