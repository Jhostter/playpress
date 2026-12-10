import path from 'node:path';
import { loadConfig } from './loadConfig';
import { validateFlowsInDir } from '../nocode/validator';

export function runValidate(): void {
  const cwd = process.cwd();
  let testDir = path.join(cwd, 'e2e');
  try {
    const { config, configDir } = loadConfig(cwd);
    testDir = path.resolve(configDir, config.testDir ?? 'e2e');
  } catch {
    // Permite validar `./e2e` incluso sin playpress.config.ts.
  }

  const result = validateFlowsInDir(testDir);
  if (result.filesChecked === 0) {
    console.log(`No se encontraron archivos *.flow.yaml o *.steps.yaml en ${testDir}.`);
    return;
  }

  if (result.issues.length === 0) {
    console.log(`OK: ${result.filesChecked} archivo(s) YAML validados sin errores.`);
    return;
  }

  console.error(`Se encontraron ${result.issues.length} error(es) en ${result.filesChecked} archivo(s):\n`);
  for (const issue of result.issues) {
    const rel = path.relative(cwd, issue.file);
    console.error(`  - ${rel}: ${issue.message}`);
  }
  process.exitCode = 1;
}
