import path from 'node:path';
import { recordFlow } from '../nocode/recorder';
import { loadConfig } from './loadConfig';

function parseFlag(args: string[], name: string): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith(`--${name}=`)) return a.slice(name.length + 3);
    if (a === `--${name}` && args[i + 1]) return args[i + 1];
  }
  return undefined;
}

export async function runRecord(args: string[]): Promise<void> {
  const cwd = process.cwd();
  const url = args.find((a) => !a.startsWith('-'));
  const langArg = parseFlag(args, 'lang') ?? 'es';
  const lang: 'es' | 'en' = langArg.toLowerCase() === 'en' ? 'en' : 'es';
  const screenshots = args.includes('--screenshots') || args.includes('--capturas');

  let defaultTestDir = path.join(cwd, 'e2e');
  try {
    const { config, configDir } = loadConfig(cwd);
    defaultTestDir = path.resolve(configDir, config.testDir ?? 'e2e');
  } catch {
    // Permite grabar incluso antes de correr `playpress init`.
  }

  let outArg = parseFlag(args, 'out') ?? parseFlag(args, 'o');
  if (!outArg) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    outArg = path.join(defaultTestDir, `grabado-${stamp}.flow.yaml`);
  } else if (!/\.flow\.ya?ml$/i.test(outArg)) {
    outArg = `${outArg}.flow.yaml`;
  }

  const outPath = path.isAbsolute(outArg) ? outArg : path.resolve(cwd, outArg);

  await recordFlow({
    url,
    outPath,
    lang,
    screenshots,
  });
}
