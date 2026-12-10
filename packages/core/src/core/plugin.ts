/**
 * Contrato que debe cumplir cualquier plugin (whatsapp, o uno futuro).
 *
 * La pieza clave es `requires()`: un plugin declara su propia precondicion
 * (hay sesion, hay credenciales, el servicio esta arriba...) y, si no se
 * cumple, el fixture que la usa debe llamar a `testInfo.skip(true, motivo)`
 * en vez de intentar seguir y colgarse o fallar con un error confuso.
 *
 * `contextOptions()` es la segunda pieza: deja que un plugin influya en las
 * opciones del contexto de Playwright (ej. storageState) SIN que el core
 * sepa nada de ese plugin en concreto. buildPlaywrightConfig (ver
 * playwrightConfigFactory.ts) los combina a todos.
 *
 * Este archivo no importa nada de ningun plugin concreto: es el contrato,
 * no una implementacion.
 */
export interface PlaypressPlugin {
  name: string;
  /**
   * Devuelve `true` si el plugin puede operar ahora mismo, o un string con
   * el motivo exacto por el que no (se usa tal cual como razon del skip).
   */
  requires?(): Promise<true | string>;
  /** Opciones de contexto de Playwright que este plugin quiere aportar (ej. storageState). */
  contextOptions?(): Record<string, unknown>;
  /**
   * CLI propio del plugin (ej. "whatsapp login --session=qa1"). El CLI del
   * core (src/cli/index.ts) nunca conoce el nombre de ningun plugin: si el
   * comando que recibe no es uno de los suyos, busca un plugin registrado
   * con ese `name` y le delega el resto de los argumentos aqui.
   */
  cli?(argv: string[]): Promise<void> | void;
}

/**
 * Helper para que un fixture de plugin aplique `requires()` de forma
 * consistente: si falla, marca skip y corta ahi mismo.
 */
export async function ensurePluginReady(
  plugin: PlaypressPlugin,
  testInfo: { skip(condition: boolean, description?: string): void }
): Promise<boolean> {
  if (!plugin.requires) return true;
  const result = await plugin.requires();
  if (result !== true) {
    testInfo.skip(true, result);
    return false;
  }
  return true;
}
