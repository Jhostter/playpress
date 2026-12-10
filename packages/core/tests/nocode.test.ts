import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadFlowDocument } from '../src/nocode/runner';
import { compileFlowFiles } from '../src/nocode/compiler';
import { serializeRecordedFlow } from '../src/nocode/recorder';
import { validateFlowsInDir } from '../src/nocode/validator';
import { parseYaml } from '../src/nocode/yamlParser';

test('loadFlowDocument: loads imported functions, hooks, tags, and data rows', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'playpress-unit-'));
  try {
    const libPath = path.join(tmpDir, 'auth.steps.yaml');
    fs.writeFileSync(
      libPath,
      `funciones:\n  login:\n    - click: Entrar\n`,
      'utf-8'
    );

    const flowPath = path.join(tmpDir, 'demo.flow.yaml');
    fs.writeFileSync(
      flowPath,
      `
suite: Suite Demo
importar:
  - ./auth.steps.yaml
etiquetas: [smoke]
variables:
  base: https://demo.local
antes:
  - ir_a: "{{base}}"
pruebas:
  - nombre: Caso {{caso}}
    etiquetas: [auth]
    datos:
      - { caso: A, email: a@test.com }
      - { caso: B, email: b@test.com }
    pasos:
      - llamar: login
`,
      'utf-8'
    );

    const doc = loadFlowDocument(flowPath);
    assert.equal(doc.suite, 'Suite Demo');
    assert.deepEqual(doc.tags, ['@smoke']);
    assert.equal(doc.vars.base, 'https://demo.local');
    assert.equal(doc.beforeEach.length, 1);
    assert.ok(Array.isArray(doc.functions.login));
    assert.equal(doc.tests.length, 1);
    assert.deepEqual(doc.tests[0].tags, ['@auth']);
    assert.equal(doc.tests[0].dataRows?.length, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('compileFlowFiles: generates .flow.spec.ts only for *.flow.yaml and cleans stale files', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'playpress-compile-'));
  try {
    const testDir = path.join(tmpDir, 'e2e');
    fs.mkdirSync(path.join(testDir, 'pasos'), { recursive: true });
    fs.writeFileSync(path.join(testDir, 'pasos', 'lib.steps.yaml'), 'funciones: {}\n');
    fs.writeFileSync(path.join(testDir, 'login.flow.yaml'), 'nombre: Login\npasos:\n  - ir_a: https://a.com\n');

    const count = compileFlowFiles(testDir, tmpDir);
    assert.equal(count, 1);
    assert.ok(fs.existsSync(path.join(tmpDir, '.playpress', 'flows', 'login.flow.spec.ts')));
    assert.ok(!fs.existsSync(path.join(tmpDir, '.playpress', 'flows', 'pasos', 'lib.steps.spec.ts')));

    // Eliminar el flujo y recompilar debe limpiar .playpress/flows
    fs.unlinkSync(path.join(testDir, 'login.flow.yaml'));
    const countAfter = compileFlowFiles(testDir, tmpDir);
    assert.equal(countAfter, 0);
    assert.ok(!fs.existsSync(path.join(tmpDir, '.playpress', 'flows')));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('serializeRecordedFlow: produces valid YAML in ES and EN', () => {
  const steps = [
    { type: 'visit' as const, url: 'https://example.com' },
    { type: 'type' as const, target: 'Email', value: 'ana@test.com' },
    { type: 'click' as const, target: 'Entrar' },
    { type: 'screenshot' as const, value: 'screenshots/paso-01.png' },
    { type: 'expect_text' as const, value: 'Hola: Ana' },
  ];

  const esYaml = serializeRecordedFlow('Flujo ES', steps, 'es');
  const esParsed = parseYaml(esYaml) as Record<string, unknown>;
  assert.equal(esParsed.nombre, 'Flujo ES');
  assert.equal((esParsed.pasos as unknown[]).length, 5);

  const enYaml = serializeRecordedFlow('Flow EN', steps, 'en');
  const enParsed = parseYaml(enYaml) as Record<string, unknown>;
  assert.equal(enParsed.name, 'Flow EN');
  assert.equal((enParsed.steps as unknown[]).length, 5);
});

test('validateFlowsInDir: reports unknown actions, missing functions, and broken includes', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'playpress-validate-'));
  try {
    fs.writeFileSync(
      path.join(tmpDir, 'ok.flow.yaml'),
      `nombre: Valido\npasos:\n  - ir_a: https://example.com\n  - comparar_captura: home.png\n`
    );
    fs.writeFileSync(
      path.join(tmpDir, 'bad.flow.yaml'),
      `nombre: Con errores\npasos:\n  - accion_inventada: 123\n  - llamar: no_existe\n  - incluir: ./falta.steps.yaml\n`
    );

    const res = validateFlowsInDir(tmpDir);
    assert.equal(res.filesChecked, 2);
    assert.equal(res.issues.length, 3);
    assert.match(res.issues[0].message, /Accion desconocida/);
    assert.match(res.issues[1].message, /no_existe/);
    assert.match(res.issues[2].message, /falta\.steps\.yaml/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('JSON Schema for .flow.yaml is valid JSON', () => {
  const schemaPath = path.resolve(__dirname, '../schemas/playpress-flow.schema.json');
  const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf-8'));
  assert.equal(schema.type, 'object');
  assert.ok(schema.definitions.stepList.items.properties.comparar_captura);
  assert.ok(schema.definitions.stepList.items.properties.si_existe);
  assert.ok(schema.definitions.stepList.items.properties.en_iframe);
  assert.ok(schema.definitions.stepList.items.properties.en_nueva_pestana);
});

test('validateFlowsInDir: recursively validates steps inside si_existe and en_iframe', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'playpress-nested-'));
  try {
    fs.writeFileSync(
      path.join(tmpDir, 'nested.flow.yaml'),
      `nombre: Anidado\npasos:\n  - si_existe:\n      elemento: Cookies\n      entonces:\n        - accion_mala_1: x\n  - en_iframe:\n      selector: "#f"\n      pasos:\n        - accion_mala_2: y\n`
    );
    const res = validateFlowsInDir(tmpDir);
    assert.equal(res.issues.length, 2);
    assert.match(res.issues[0].message, /accion_mala_1/);
    assert.match(res.issues[1].message, /accion_mala_2/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
