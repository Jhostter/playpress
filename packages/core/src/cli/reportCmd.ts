import { exec } from 'node:child_process';
import path from 'node:path';
import { findConfigPath } from './loadConfig';

export function runReport(): void {
  const cwd = process.cwd();
  const configDir = path.dirname(findConfigPath(cwd));
  const reportPath = path.join(configDir, 'playpress-report', 'index.html');
  const opener =
    process.platform === 'win32' ? 'start ""' : process.platform === 'darwin' ? 'open' : 'xdg-open';

  console.log(`Abriendo ${reportPath}`);
  exec(`${opener} "${reportPath}"`);
}
