import { test, expect } from '@playpress/plugin-whatsapp';

/**
 * Requiere una sesion ya logueada:
 *   npx playpress whatsapp login --session=qa1
 *
 * Si no hay sesion, este test hace SKIP con un motivo claro (ver
 * src/plugins/whatsapp/fixtures.ts) en vez de colgarse.
 */
test('envia un mensaje a un chat y confirma que fue entregado', async ({ whatsapp, page }) => {
  await whatsapp.sendMessageTo('Juan', 'Hola, este es un mensaje de prueba automatizado');
  await whatsapp.waitForDelivered();
  await expect(page.locator('div.message-out').last()).toContainText('mensaje de prueba');
});
