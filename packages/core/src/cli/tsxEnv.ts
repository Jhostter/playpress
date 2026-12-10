/**
 * Playpress se distribuye como TypeScript sin compilar (sin paso de build).
 * Node permite su "type stripping" nativo solo para archivos FUERA de
 * node_modules; cuando un proyecto externo instala "playpress" desde npm,
 * su codigo vive fisicamente bajo node_modules/playpress, asi que un
 * proceso hijo (ej. "npx playwright test") que lo requiera sin ayuda falla
 * con ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING. En el propio proceso de
 * la CLI esto no pasa porque bin/playpress.js ya registra tsx/cjs, pero esa
 * registracion no la hereda un proceso hijo spawneado aparte. Forzamos el
 * mismo registro ahi via NODE_OPTIONS, resolviendo la ruta absoluta (en vez
 * de depender de que "tsx" quede hoisteado en el node_modules de arriba).
 */
export function formatNodeRequireFlag(modulePath: string): string {
  // En Windows y macOS las rutas de usuario suelen tener espacios ("C:\Users\Juan Perez\...").
  // NODE_OPTIONS soporta comillas dobles para rutas con espacios.
  const quoted = /\s/.test(modulePath) ? `"${modulePath}"` : modulePath;
  return `--require ${quoted}`;
}

export function withTsxRegistered(
  baseEnv: NodeJS.ProcessEnv = process.env,
  tsxPath: string = require.resolve('tsx/cjs')
): NodeJS.ProcessEnv {
  const existing = (baseEnv.NODE_OPTIONS ?? '').trim();
  const flag = formatNodeRequireFlag(tsxPath);
  if (existing.includes(tsxPath)) {
    return { ...baseEnv };
  }
  return {
    ...baseEnv,
    NODE_OPTIONS: existing ? `${existing} ${flag}` : flag,
  };
}
