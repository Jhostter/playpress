import fs from 'node:fs';
import path from 'node:path';
import { compileFlowFiles } from '../nocode/compiler';
import { loadConfig } from './loadConfig';

/**
 * Genera un playwright.config.ts temporal DENTRO del proyecto (no en un tmp
 * del sistema): asi la resolucion de node_modules (@playwright/test, etc.)
 * camina hacia arriba desde el proyecto real, no desde un directorio
 * aislado sin dependencias. Se regenera en cada corrida -nunca a mano.
 *
 * Tambien compila los flujos no-code (`*.flow.yaml` / `*.flow.yml`) en
 * `.playpress/flows/` una sola vez antes de lanzar Playwright (evitando
 * condiciones de carrera si los workers re-importan la config).
 */
export function generatePlaywrightConfig(configPath: string, configDir: string): string {
  const generatedDir = path.join(configDir, '.playpress');
  fs.mkdirSync(generatedDir, { recursive: true });

  const { config } = loadConfig(configDir);
  const resolvedTestDir = path.resolve(configDir, config.testDir ?? 'e2e');
  compileFlowFiles(resolvedTestDir, configDir);

  const tmpConfigPath = path.join(generatedDir, 'pw.generated.config.ts');

  // Rutas absolutas con forward slashes: funcionan como especificador de
  // import tanto en Windows como en POSIX.
  const factoryPath = path.resolve(__dirname, '../core/playwrightConfigFactory.ts').replace(/\\/g, '/');
  const userConfigImportPath = configPath.replace(/\\/g, '/');

  fs.writeFileSync(
    tmpConfigPath,
    `// Generado por playpress - no editar a mano, se regenera en cada corrida.\n` +
      `import { buildPlaywrightConfig } from '${factoryPath}';\n` +
      `import userConfig from '${userConfigImportPath}';\n` +
      `export default buildPlaywrightConfig(userConfig, ${JSON.stringify(configDir)});\n`
  );

  return tmpConfigPath;
}
