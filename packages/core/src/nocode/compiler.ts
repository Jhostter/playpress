import fs from 'node:fs';
import path from 'node:path';

const FLOW_EXT_RE = /\.flow\.ya?ml$/i;

function walkFlowFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFlowFiles(full));
    } else if (entry.isFile() && FLOW_EXT_RE.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

/**
 * Busca archivos `*.flow.yaml` / `*.flow.yml` dentro de `testDir` y genera
 * wrappers `.flow.spec.ts` dentro de `<configDir>/.playpress/flows/` para que
 * Playwright los ejecute de forma nativa (con determinismo, reportes y diagnose).
 *
 * Devuelve la cantidad de flujos compilados.
 */
export function compileFlowFiles(testDir: string, configDir: string): number {
  const flowsOutDir = path.resolve(configDir, '.playpress', 'flows');
  const flowFiles = walkFlowFiles(testDir);

  if (fs.existsSync(flowsOutDir)) {
    fs.rmSync(flowsOutDir, { recursive: true, force: true });
  }

  if (flowFiles.length === 0) {
    return 0;
  }

  const runnerPath = path.resolve(__dirname, 'runner.ts').replace(/\\/g, '/');
  const fixturesPath = path.resolve(__dirname, '../core/fixtures.ts').replace(/\\/g, '/');

  for (const yamlAbsPath of flowFiles) {
    const relFromTestDir = path.relative(testDir, yamlAbsPath);
    const specRelPath = relFromTestDir.replace(FLOW_EXT_RE, '.flow.spec.ts');
    const outPath = path.join(flowsOutDir, specRelPath);

    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    // Invocamos `test(...)` directamente desde este archivo generado para que
    // Playwright registre `test.location.file` aqui (y `playpress diagnose`
    // pueda re-ejecutar exactamente este flujo sin apuntar a runner.ts).
    fs.writeFileSync(
      outPath,
      `// Generado por playpress a partir de ${relFromTestDir.replace(/\\/g, '/')} - no editar a mano.\n` +
        `import { test } from '${fixturesPath}';\n` +
        `import { buildFlowTestEntries, runFlowTestEntry } from '${runnerPath}';\n` +
        `const entries = buildFlowTestEntries(${JSON.stringify(yamlAbsPath)});\n` +
        `if (entries.length > 0) {\n` +
        `  const suite = entries[0].suite;\n` +
        `  const register = () => {\n` +
        `    for (const entry of entries) {\n` +
        `      test(entry.title, entry.options, async ({ page, determinism: _d }, testInfo) => {\n` +
        `        await runFlowTestEntry(entry, page, testInfo);\n` +
        `      });\n` +
        `    }\n` +
        `  };\n` +
        `  if (suite) test.describe(suite, register); else register();\n` +
        `}\n`
    );
  }

  return flowFiles.length;
}
