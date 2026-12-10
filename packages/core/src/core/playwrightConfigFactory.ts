import { defineConfig as pwDefineConfig, devices } from '@playwright/test';
import type { PlaywrightTestConfig } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import type { PlaypressConfig } from './config';
import type { PlaypressOptions } from './fixtures';

/**
 * Convierte un PlaypressConfig (lo que escribe el usuario en
 * playpress.config.ts) en un config real de Playwright.
 *
 * `configDir` es el directorio donde vive ese playpress.config.ts: todas
 * las rutas relativas (testDir, storeDir, salidas de reportes) se resuelven
 * contra ahi, no contra el paquete playpress en si.
 */
export function buildPlaywrightConfig(
  config: PlaypressConfig,
  configDir: string
): PlaywrightTestConfig<PlaypressOptions> {
  const plugins = config.plugins ?? [];

  // Cada plugin puede aportar opciones de contexto de Playwright (ej. el
  // storageState de una sesion de WhatsApp) sin que este archivo sepa nada
  // de ningun plugin en particular.
  let pluginContextOptions: Record<string, unknown> = {};
  for (const plugin of plugins) {
    if (plugin.contextOptions) {
      pluginContextOptions = { ...pluginContextOptions, ...plugin.contextOptions() };
    }
  }

  const reporterOutputDir = path.resolve(configDir, 'playpress-report');
  const junitOutputFile = path.resolve(configDir, 'results', 'junit.xml');
  const lastFailedFile = path.resolve(configDir, '.playpress', 'last-failed.json');
  // Ruta absoluta al reporter propio: este archivo vive dentro del paquete
  // playpress (fijo en disco), nunca relativo al proyecto que lo consume.
  const customReporterPath = path.resolve(__dirname, '../reporter/customReporter.ts');

  const flowsDir = path.resolve(configDir, '.playpress', 'flows');
  const hasFlows = fs.existsSync(flowsDir);
  const screenshotMode = process.env.PLAYPRESS_SCREENSHOTS ?? config.screenshots ?? 'only-on-failure';
  const pwScreenshot: 'on' | 'off' | 'only-on-failure' =
    screenshotMode === 'every-step' || screenshotMode === 'on'
      ? 'on'
      : screenshotMode === 'off'
        ? 'off'
        : 'only-on-failure';
  if (!process.env.PLAYPRESS_SCREENSHOTS && config.screenshots) {
    process.env.PLAYPRESS_SCREENSHOTS = config.screenshots;
  }

  const browserChoice = (process.env.PLAYPRESS_BROWSER ?? 'chromium').toLowerCase();
  const isMobile = process.env.PLAYPRESS_MOBILE === '1';
  const devicePreset = isMobile
    ? browserChoice === 'webkit'
      ? devices['iPhone 14']
      : devices['Pixel 5']
    : browserChoice === 'firefox'
      ? devices['Desktop Firefox']
      : browserChoice === 'webkit'
        ? devices['Desktop Safari']
        : devices['Desktop Chrome'];
  const projectLabel = isMobile ? `${browserChoice}-mobile` : browserChoice;

  const resolvedWebServer = config.webServer
    ? Array.isArray(config.webServer)
      ? config.webServer.map((ws) => ({ cwd: configDir, ...ws }))
      : { cwd: configDir, ...config.webServer }
    : undefined;

  return pwDefineConfig<PlaypressOptions>({
    testDir: path.resolve(configDir, config.testDir ?? 'e2e'),
    timeout: 30_000,
    fullyParallel: true,
    // Filosofia del framework: diagnosticar el flaky, no esconderlo reintentando a ciegas.
    retries: 0,
    reporter: [
      ['list'],
      ['junit', { outputFile: junitOutputFile }], // interoperabilidad con Jest/pytest/CI
      [customReporterPath, { outputDir: reporterOutputDir, lastFailedFile }],
    ],
    use: {
      baseURL: config.baseURL,
      determinismConfig: config.determinism ?? {},
      playpressPlugins: plugins,
      trace: 'retain-on-failure',
      screenshot: pwScreenshot,
      video: 'retain-on-failure',
      ...pluginContextOptions,
    },
    webServer: resolvedWebServer,
    projects: [
      { name: projectLabel, use: { ...devicePreset } },
      ...(hasFlows
        ? [{ name: `${projectLabel}-flows`, testDir: flowsDir, use: { ...devicePreset } }]
        : []),
    ],
    ...config.playwright,
  });
}
