/**
 * Barril del plugin: lo unico que un proyecto deberia importar es desde
 * aqui (via el alias "@playpress/plugin-whatsapp" en tsconfig.json), nunca
 * un archivo interno (./client, ./selectors, etc.) por ruta relativa. El
 * nombre del alias ya anticipa el nombre real del paquete separado el dia
 * que se haga el split (ver roadmap en el README): ese dia, este archivo
 * no cambia en nada.
 */
export { test, expect } from './fixtures';
export { whatsapp } from './plugin';
export type { WhatsAppPlugin, WhatsAppPluginOptions } from './plugin';
export { WhatsAppClient } from './client';
