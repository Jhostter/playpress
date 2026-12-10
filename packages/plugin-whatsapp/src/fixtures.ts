import { test as base, expect, ensurePluginReady } from 'playpress';
import { WhatsAppClient } from './client';
import type { WhatsAppPlugin } from './plugin';

/**
 * Extiende el `test` del nucleo (importado como paquete, no por ruta
 * relativa) agregando el fixture `whatsapp`. Busca su propia instancia de
 * plugin dentro de `playpressPlugins` (la lista que el proyecto declaro en
 * `plugins: [whatsapp({session: '...'})]` de su playpress.config.ts).
 *
 * Si el plugin no esta registrado, o esta registrado pero no hay sesion
 * guardada todavia, el test hace SKIP con un motivo claro -nunca se cuelga
 * intentando loguear sin QR disponible.
 */
export const test = base.extend<{ whatsapp: WhatsAppClient }>({
  whatsapp: async ({ ui, playpressPlugins }, use, testInfo) => {
    const plugin = playpressPlugins.find((p) => p.name === 'whatsapp') as WhatsAppPlugin | undefined;
    if (!plugin) {
      testInfo.skip(
        true,
        'El plugin whatsapp no esta registrado en playpress.config.ts (agrega plugins: [whatsapp({ session: "..." })]).'
      );
      return;
    }

    const ready = await ensurePluginReady(plugin, testInfo);
    if (!ready) return;

    await ui.visit('https://web.whatsapp.com');
    await use(new WhatsAppClient(ui));
  },
});

export { expect };
