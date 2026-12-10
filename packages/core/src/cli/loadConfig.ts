import fs from 'node:fs';
import path from 'node:path';
import type { PlaypressConfig } from '../core/config';

const CANDIDATES = ['playpress.config.ts', 'playpress.config.js', 'playpress.config.mjs'];

/** Busca playpress.config.ts (o .js/.mjs) en el directorio dado. No lo carga todavia. */
export function findConfigPath(cwd: string): string {
  for (const candidate of CANDIDATES) {
    const candidatePath = path.join(cwd, candidate);
    if (fs.existsSync(candidatePath)) return candidatePath;
  }
  throw new Error(
    `No se encontro playpress.config.ts en ${cwd}. Corre "npx playpress init" primero.`
  );
}

/** Busca y ademas ejecuta (require) el archivo de config, devolviendo el objeto resuelto. */
export function loadConfig(cwd: string): { config: PlaypressConfig; configPath: string; configDir: string } {
  const configPath = findConfigPath(cwd);
  delete require.cache[require.resolve(configPath)];
  const mod = require(configPath);
  const config: PlaypressConfig = mod.default ?? mod;
  return { config, configPath, configDir: path.dirname(configPath) };
}
