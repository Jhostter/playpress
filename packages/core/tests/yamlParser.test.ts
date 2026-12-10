import test from 'node:test';
import assert from 'node:assert/strict';
import { parseYaml } from '../src/nocode/yamlParser';

test('parseYaml: parses scalars, comments, booleans, numbers, and null', () => {
  const doc = parseYaml(`
    # Comentario inicial
    texto: Hola mundo # comentario al final
    comillas_dobles: "Linea 1\\nLinea 2"
    comillas_simples: 'It''s ok'
    entero: 42
    decimal: 3.14
    activo: true
    inactivo: false
    vacio: null
  `);

  assert.deepEqual(doc, {
    texto: 'Hola mundo',
    comillas_dobles: 'Linea 1\nLinea 2',
    comillas_simples: "It's ok",
    entero: 42,
    decimal: 3.14,
    activo: true,
    inactivo: false,
    vacio: null,
  });
});

test('parseYaml: parses nested maps, block lists, inline objects, and inline arrays', () => {
  const doc = parseYaml(`
    suite: Mi Suite
    etiquetas: [smoke, auth]
    pasos:
      - ir_a: https://example.com
      - escribir: { en: "Email", texto: "ana@test.com" }
      - click: Entrar
  `);

  assert.deepEqual(doc, {
    suite: 'Mi Suite',
    etiquetas: ['smoke', 'auth'],
    pasos: [
      { ir_a: 'https://example.com' },
      { escribir: { en: 'Email', texto: 'ana@test.com' } },
      { click: 'Entrar' },
    ],
  });
});

test('parseYaml: parses multiline literal (|) and folded (>) strings', () => {
  const doc = parseYaml(`
    html: |
      <div>
        <h1>Hola</h1>
      </div>
    resumen: >
      Primera linea
      segunda linea
  `);

  assert.deepEqual(doc, {
    html: '<div>\n  <h1>Hola</h1>\n</div>',
    resumen: 'Primera linea segunda linea',
  });
});

test('parseYaml: reports line numbers on syntax errors', () => {
  assert.throws(
    () => parseYaml('pasos:\n  - escribir: { sin_dos_puntos }', 'demo.flow.yaml'),
    /demo\.flow\.yaml.*linea 2/
  );
});
