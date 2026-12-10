import { defineConfig } from 'playpress';
import { whatsapp } from '@playpress/plugin-whatsapp';

export default defineConfig({
  testDir: './e2e',
  plugins: [whatsapp({ session: 'qa1' })],
});
