import fs from 'node:fs';
import path from 'node:path';

/**
 * Manejo generico de sesiones persistidas (storageState de Playwright).
 * No es especifico de WhatsApp: cualquier plugin que necesite "iniciar
 * sesion una vez y reusarla despues" (OAuth, usuario/clave, QR, lo que sea)
 * puede apoyarse en estas mismas utilidades.
 */
const SESSIONS_DIR = path.resolve('.sessions');

export function sessionPath(name: string): string {
  return path.join(SESSIONS_DIR, `${name}.json`);
}

export function sessionExists(name: string): boolean {
  return fs.existsSync(sessionPath(name));
}

export function ensureSessionsDir(): void {
  fs.mkdirSync(SESSIONS_DIR, { recursive: true });
}
