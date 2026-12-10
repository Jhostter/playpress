import fs from 'node:fs';
import path from 'node:path';
import { diagnose } from '../determinism/diagnose';
import { findConfigPath } from './loadConfig';
import { generatePlaywrightConfig } from './generatePlaywrightConfig';
import { withTsxRegistered } from './tsxEnv';

/**
 * `playpress diagnose <archivo> "<titulo>"` o `playpress diagnose --last-failed`.
 *
 * Con --last-failed no hace falta copiar archivo+titulo a mano (propenso a
 * errores de escape de comillas): lee la lista que el reporter grabo en la
 * ultima corrida (.playpress/last-failed.json) y diagnostica cada uno.
 */
export function runDiagnose(args: string[]): void {
  const cwd = process.cwd();
  const configPath = findConfigPath(cwd);
  const configDir = path.dirname(configPath);
  const tmpConfigPath = generatePlaywrightConfig(configPath, configDir);
  const playwrightCommand = ['npx', 'playwright', 'test', '--config', tmpConfigPath];

  let targets: { file: string; title: string }[];

  if (args.includes('--last-failed')) {
    const lastFailedPath = path.join(configDir, '.playpress', 'last-failed.json');
    if (!fs.existsSync(lastFailedPath)) {
      console.error('No hay un registro de la ultima corrida. Corre "npx playpress test" primero.');
      process.exitCode = 1;
      return;
    }
    targets = JSON.parse(fs.readFileSync(lastFailedPath, 'utf-8'));
    if (targets.length === 0) {
      console.log('La ultima corrida no tuvo fallos. Nada que diagnosticar.');
      return;
    }
  } else {
    const [file, title] = args;
    if (!file || !title) {
      console.error('Uso: npx playpress diagnose <archivo> "<titulo>"  o  npx playpress diagnose --last-failed');
      process.exitCode = 1;
      return;
    }
    targets = [{ file, title }];
  }

  for (const target of targets) {
    console.log(`\nDiagnosticando: ${target.file} :: "${target.title}"`);
    const result = diagnose(target.file, target.title, {
      playwrightCommand,
      cwd: configDir,
      env: withTsxRegistered(),
    });
    for (const run of result.runs) {
      console.log(`  ${run.passed ? '[OK]   ' : '[FALLA]'} ${run.label}`);
    }
    console.log(`  Veredicto: ${result.verdict}`);
  }
}
