import { test, expect } from 'playpress';

/**
 * Demuestra que el DSL (`ui`) no tiene nada de WhatsApp: sirve para
 * cualquier pagina. Usamos page.route para no depender de ningun sitio
 * externo real, asi el test es 100% offline y determinista por diseno.
 */
test('ui.visit + ui.click funcionan contra cualquier pagina, no solo WhatsApp', async ({ ui, page }) => {
  await page.route('**/demo', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: `<!doctype html><html><body>
        <h1 id="title">Antes del click</h1>
        <button onclick="document.getElementById('title').textContent='Despues del click'">Cambiar</button>
      </body></html>`,
    });
  });

  await ui.visit('https://example-local.test/demo');
  await ui.shouldContainText('#title', 'Antes del click');
  await ui.click('text=Cambiar');
  await ui.shouldContainText('#title', 'Despues del click');
});
