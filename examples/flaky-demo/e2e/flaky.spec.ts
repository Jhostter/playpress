import { test, expect } from 'playpress';

/**
 * Demo intencional del motor de determinismo: la pagina hace un fetch con
 * una carrera (abort a los 300ms) contra un endpoint simulado cuya latencia
 * variamos nosotros mismos via `determinism.networkDelayMs` (que a su vez
 * sale de `determinism.network.latencyProbe` en playpress.config.ts: [50, 700]).
 *
 * Sin el framework: este test es flaky de verdad (pasa o falla segun el
 * azar de Math.random en la latencia). Con el framework: cada corrida queda
 * grabada en .determinism/, y "playpress diagnose --last-failed" dice que
 * la causa es sensibilidad a la latencia de red (porque efectivamente lo es).
 */
const PAGE = `<!doctype html>
<html><body>
  <div id="status">loading</div>
  <script>
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 300);
    fetch('/api/ping', { signal: controller.signal })
      .then(() => { clearTimeout(timeout); document.getElementById('status').textContent = 'ok'; })
      .catch(() => { document.getElementById('status').textContent = 'timeout'; });
  </script>
</body></html>`;

test('la UI muestra "ok" si el ping responde antes de 300ms', async ({ page, determinism }) => {
  // page.setContent() deja la pagina en "about:blank", y un fetch('/api/ping')
  // relativo no resuelve bien contra ese origen (falla siempre, sin importar
  // la latencia). Navegamos a una URL real interceptada en su lugar.
  await page.route('**/api/ping', async (route) => {
    await new Promise((r) => setTimeout(r, determinism.networkDelayMs));
    await route.fulfill({ status: 200, body: 'pong' });
  });
  await page.route('**/flaky-demo', async (route) => {
    await route.fulfill({ status: 200, contentType: 'text/html', body: PAGE });
  });
  await page.goto('https://example-local.test/flaky-demo');

  await expect(page.locator('#status')).toHaveText('ok', { timeout: 5000 });

  determinism.record({ note: 'demo intencionalmente sensible a latencia de red' });
});
