import { defineConfig } from 'playpress';

export default defineConfig({
  testDir: './e2e',
  determinism: {
    // A proposito distinto del default (0, 900) del core: prueba que estos
    // valores salen de ESTA config, no de un numero fijo adentro del motor.
    network: { latencyProbe: [50, 700] },
  },
  plugins: [],
});
