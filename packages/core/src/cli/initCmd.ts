import fs from 'node:fs';
import path from 'node:path';

const CONFIG_TEMPLATE = `import { defineConfig } from 'playpress';

export default defineConfig({
  testDir: './e2e',
  determinism: {
    seed: 'auto',
    network: {
      // Patrones de ruta que el motor controla automaticamente (les inyecta
      // la latencia de \`determinism.networkDelayMs\` sin que el test tenga
      // que escribir su propio page.route). Dejalo vacio si tus tests
      // prefieren mockear sus propias respuestas.
      intercept: [],
      // Los dos extremos que "playpress diagnose" prueba para aislar si un
      // fallo es sensible a la latencia de red.
      latencyProbe: [0, 900],
    },
  },
  plugins: [],
});
`;

const EXAMPLE_TEST_TEMPLATE = `import { test, expect } from 'playpress';

test('ejemplo: visita una pagina y verifica su titulo', async ({ ui, page }) => {
  await ui.visit('https://example.com');
  await expect(page).toHaveTitle(/Example/);
});
`;

const EXAMPLE_FLOW_TEMPLATE = `nombre: Ejemplo no-code - visita una pagina y verifica su titulo
pasos:
  - ir_a: https://example.com
  - ver_titulo: Example
  - ver_texto: Example Domain
`;

const GITIGNORE_LINES = [
  '.determinism/',
  '.playpress/',
  'playpress-report/',
  'results/',
  'test-results/',
  'playwright-report/',
];

function writeIfMissing(filePath: string, content: string, label: string): void {
  if (fs.existsSync(filePath)) {
    console.log(`Ya existe ${label}, no se toca.`);
    return;
  }
  fs.writeFileSync(filePath, content);
  console.log(`Creado ${label}`);
}

export function runInit(args: string[] = []): void {
  const cwd = process.cwd();
  const nocode = args.includes('--nocode');

  writeIfMissing(path.join(cwd, 'playpress.config.ts'), CONFIG_TEMPLATE, 'playpress.config.ts');

  const e2eDir = path.join(cwd, 'e2e');
  fs.mkdirSync(e2eDir, { recursive: true });
  if (nocode) {
    writeIfMissing(path.join(e2eDir, 'ejemplo.flow.yaml'), EXAMPLE_FLOW_TEMPLATE, 'e2e/ejemplo.flow.yaml');
  } else {
    writeIfMissing(path.join(e2eDir, 'example.spec.ts'), EXAMPLE_TEST_TEMPLATE, 'e2e/example.spec.ts');
  }

  const gitignorePath = path.join(cwd, '.gitignore');
  let existing = fs.existsSync(gitignorePath) ? fs.readFileSync(gitignorePath, 'utf-8') : '';
  let changed = false;
  for (const line of GITIGNORE_LINES) {
    if (!existing.includes(line)) {
      existing += (existing.length > 0 && !existing.endsWith('\n') ? '\n' : '') + line + '\n';
      changed = true;
    }
  }
  if (changed) {
    fs.writeFileSync(gitignorePath, existing);
    console.log('Actualizado .gitignore');
  }

  console.log('\nListo. Corre: npx playpress test');
}
