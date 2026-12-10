import fs from 'node:fs';
import path from 'node:path';
import { runInit } from './initCmd';
import { runTest } from './testCmd';
import { runDiagnose } from './diagnoseCmd';
import { runReport } from './reportCmd';
import { runRecord } from './recordCmd';
import { runValidate } from './validateCmd';
import { loadConfig } from './loadConfig';

function readPackageVersion(): string {
  try {
    const pkgPath = path.resolve(__dirname, '../../package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
    return pkg.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

const HELP = `playpress v${readPackageVersion()}

Uso: playpress <comando>

Comandos:
  init [--nocode]                Crea playpress.config.ts y un test de ejemplo (.spec.ts o .flow.yaml)
  validate                       Valida todos los .flow.yaml / .steps.yaml sin abrir navegador
  record [url] [opciones]        Abre el navegador, graba tus acciones y genera un .flow.yaml
                                   --out=<archivo>  Ruta del flujo a guardar
                                   --lang=es|en     Idioma del YAML generado (por defecto: es)
                                   --screenshots    Saca y agrega capturas en cada paso grabado
  test [filtro] [opciones]       Corre los tests .spec.ts y flujos .flow.yaml
                                   --screenshots    Saca capturas en cada paso
                                   --mobile         Emula dispositivo movil (Pixel 5)
                                   --browser=<name> chromium | firefox | webkit
  diagnose <archivo> "<titulo>"  Investiga la causa de un fallo especifico
  diagnose --last-failed         Investiga todos los fallos de la ultima corrida
  report                         Abre el reporte HTML de la ultima corrida
  <nombre-de-plugin> <...>       Delega en el CLI propio de ese plugin (ej. "whatsapp login")

Opciones:
  -v, --version                  Muestra la version instalada de playpress
  -h, --help                     Muestra esta ayuda
`;

async function main(): Promise<void> {
  const [, , cmd, ...rest] = process.argv;

  switch (cmd) {
    case '-v':
    case '--version':
      console.log(readPackageVersion());
      return;
    case '-h':
    case '--help':
    case undefined:
      console.log(HELP);
      return;
    case 'init':
      runInit(rest);
      return;
    case 'validate':
      runValidate();
      return;
    case 'record':
      await runRecord(rest);
      return;
    case 'test':
      runTest(rest); // termina el proceso el mismo (process.exit)
      return;
    case 'diagnose':
      runDiagnose(rest);
      return;
    case 'report':
      runReport();
      return;
  }

  // No es un comando del core: puede ser un plugin registrado en
  // playpress.config.ts que expone su propio CLI (ej. "whatsapp login").
  // El core nunca conoce el nombre de ningun plugin de antemano.
  let plugin;
  try {
    const { config } = loadConfig(process.cwd());
    plugin = (config.plugins ?? []).find((p) => p.name === cmd);
  } catch {
    // Sin config todavia (ej. antes de "init"): cae al mensaje de comando desconocido.
  }

  if (plugin?.cli) {
    await plugin.cli(rest);
    return;
  }

  console.error(`Comando desconocido: "${cmd}"\n`);
  console.log(HELP);
  process.exitCode = 1;
}

main();
