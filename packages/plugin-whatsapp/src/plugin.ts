import type { PlaypressPlugin } from 'playpress';
import { sessionExists, sessionPath } from 'playpress';
import { loginWithQr } from './login';

export interface WhatsAppPluginOptions {
  /** Nombre de la sesion persistida (ver plugins/whatsapp/login.ts). */
  session: string;
}

export interface WhatsAppPlugin extends PlaypressPlugin {
  options: WhatsAppPluginOptions;
}

/**
 * Fabrica del plugin de WhatsApp: `whatsapp({ session: 'qa1' })`.
 *
 * `requires()` es la pieza que evita el cuelgue: si la sesion no existe
 * todavia (nadie corrio `playpress whatsapp login`), el fixture que lo usa
 * hace skip con un motivo claro en vez de intentar loguear e intentar
 * escanear un QR que nadie va a escanear en CI.
 *
 * `contextOptions()` conecta la sesion con Playwright: le dice a
 * buildPlaywrightConfig que storageState cargar, sin que el core sepa que
 * "WhatsApp" existe.
 */
export function whatsapp(options: WhatsAppPluginOptions): WhatsAppPlugin {
  return {
    name: 'whatsapp',
    options,
    async requires() {
      if (!sessionExists(options.session)) {
        return `No hay sesion de WhatsApp guardada para "${options.session}". Corre: npx playpress whatsapp login --session=${options.session}`;
      }
      return true;
    },
    contextOptions() {
      return sessionExists(options.session) ? { storageState: sessionPath(options.session) } : {};
    },
    async cli(argv: string[]) {
      const [sub, ...rest] = argv;
      if (sub === 'login') {
        const sessionArg = rest.find((a) => a.startsWith('--session='));
        const session = sessionArg?.split('=')[1] ?? options.session;
        await loginWithQr(session);
        return;
      }
      console.error('Uso: npx playpress whatsapp login [--session=<nombre>]');
      process.exitCode = 1;
    },
  };
}
