import { chromium } from '@playwright/test';
import { ensureSessionsDir, sessionPath } from 'playpress';
import { selectors } from './selectors';

/**
 * Bootstrap de sesion de WhatsApp Web.
 *
 * Ningun script puede "escanear" el QR por si mismo: se empareja de forma
 * criptografica con el telefono fisico. Lo que si automatizamos es todo lo
 * demas: abrir el navegador, esperar el login (manual, una sola vez) y
 * persistir la sesion para no tener que volver a escanear despues.
 */
export async function loginWithQr(sessionName: string): Promise<string> {
  ensureSessionsDir();
  const outPath = sessionPath(sessionName);

  console.log(`\n==> Iniciando login de WhatsApp para la sesion "${sessionName}"`);
  console.log(`    Se guardara en: ${outPath}\n`);

  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('https://web.whatsapp.com', { waitUntil: 'domcontentloaded' });

  const qr = page.locator(selectors.qrCode);
  const chatList = page.locator(selectors.chatList);

  const firstState = await Promise.race([
    qr.waitFor({ state: 'visible', timeout: 30_000 }).then(() => 'qr' as const),
    chatList.waitFor({ state: 'visible', timeout: 30_000 }).then(() => 'logged' as const),
  ]).catch(() => 'timeout' as const);

  if (firstState === 'qr') {
    console.log('==> Escanea el codigo QR con tu telefono:');
    console.log('    WhatsApp > Ajustes > Dispositivos vinculados > Vincular un dispositivo\n');
    console.log('==> Esperando hasta 2 minutos...\n');
  }

  await chatList.waitFor({ state: 'visible', timeout: 120_000 });
  await context.storageState({ path: outPath });
  await browser.close();

  console.log(`Sesion guardada en ${outPath}`);
  console.log(`Corre los tests con: plugins: [whatsapp({ session: '${sessionName}' })] en tu playpress.config.ts\n`);
  return outPath;
}
