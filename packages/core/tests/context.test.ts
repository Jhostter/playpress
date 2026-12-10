import test from 'node:test';
import assert from 'node:assert/strict';
import { interpolateString, interpolateValue, normalizeVars } from '../src/nocode/context';

test('interpolateString: replaces user vars and keeps unknown placeholders', () => {
  const out = interpolateString('Hola {{nombre}}, tu rol es {{rol}} ({{desconocida}})', {
    nombre: 'Ana',
    rol: 'admin',
  });
  assert.equal(out, 'Hola Ana, tu rol es admin ({{desconocida}})');
});

test('interpolateString: resolves env and built-in dynamic variables', () => {
  process.env.PLAYPRESS_TEST_SECRET = 'top-secret';
  try {
    assert.equal(interpolateString('{{env.PLAYPRESS_TEST_SECRET}}', {}), 'top-secret');
    assert.match(interpolateString('{{email_aleatorio}}', {}), /^user_\d+_\d+@test\.local$/);
    assert.match(interpolateString('{{numero_aleatorio}}', {}), /^\d{4}$/);
    assert.match(interpolateString('{{timestamp}}', {}), /^\d+$/);
    assert.match(
      interpolateString('{{uuid}}', {}),
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    );
  } finally {
    delete process.env.PLAYPRESS_TEST_SECRET;
  }
});

test('interpolateValue: recursively interpolates objects and arrays', () => {
  const val = interpolateValue(
    { en: '{{campo}}', lista: ['a', '{{valor}}'], numero: 10 },
    { campo: 'Email', valor: 'ana@test.com' }
  );
  assert.deepEqual(val, { en: 'Email', lista: ['a', 'ana@test.com'], numero: 10 });
});

test('normalizeVars: converts primitives to strings and ignores non-objects', () => {
  assert.deepEqual(normalizeVars({ a: 1, b: true, c: null, d: 'ok' }), {
    a: '1',
    b: 'true',
    c: '',
    d: 'ok',
  });
  assert.deepEqual(normalizeVars(['not', 'an', 'object']), {});
});
