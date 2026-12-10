import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { findConfigPath } from './loadConfig';
import { generatePlaywrightConfig } from './generatePlaywrightConfig';
import { withTsxRegistered } from './tsxEnv';

export function runTest(args: string[]): never {
  const cwd = process.cwd();
  const configPath = findConfigPath(cwd);
  const configDir = path.dirname(configPath);
  const tmpConfigPath = generatePlaywrightConfig(configPath, configDir);

  let screenshotMode = process.env.PLAYPRESS_SCREENSHOTS;
  let browserName = process.env.PLAYPRESS_BROWSER;
  let mobileMode = process.env.PLAYPRESS_MOBILE;
  const playwrightArgs: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--screenshots' || arg === '--capturas') {
      screenshotMode = 'every-step';
    } else if (arg.startsWith('--screenshots=')) {
      screenshotMode = arg.slice('--screenshots='.length);
    } else if (arg === '--mobile' || arg === '--movil') {
      mobileMode = '1';
    } else if (arg.startsWith('--browser=')) {
      browserName = arg.slice('--browser='.length);
    } else if (arg === '--browser' && args[i + 1]) {
      browserName = args[++i];
    } else {
      playwrightArgs.push(arg);
    }
  }

  const baseEnv: NodeJS.ProcessEnv = { ...process.env };
  if (screenshotMode) baseEnv.PLAYPRESS_SCREENSHOTS = screenshotMode;
  if (browserName) baseEnv.PLAYPRESS_BROWSER = browserName;
  if (mobileMode) baseEnv.PLAYPRESS_MOBILE = mobileMode;

  const result = spawnSync('npx', ['playwright', 'test', '--config', tmpConfigPath, ...playwrightArgs], {
    stdio: 'inherit',
    shell: true,
    cwd: configDir,
    env: withTsxRegistered(baseEnv),
  });

  process.exit(result.status ?? 1);
}
