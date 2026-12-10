import test from 'node:test';
import assert from 'node:assert/strict';
import { formatNodeRequireFlag, withTsxRegistered } from '../src/cli/tsxEnv';

test('formatNodeRequireFlag: quotes paths with spaces (Windows/macOS safety)', () => {
  assert.equal(formatNodeRequireFlag('/usr/local/tsx/index.cjs'), '--require /usr/local/tsx/index.cjs');
  assert.equal(
    formatNodeRequireFlag('C:\\Users\\Juan Perez\\app\\node_modules\\tsx\\index.cjs'),
    '--require "C:\\Users\\Juan Perez\\app\\node_modules\\tsx\\index.cjs"'
  );
});

test('withTsxRegistered: preserves existing NODE_OPTIONS and avoids duplicates', () => {
  const pathWithSpaces = '/Users/Ana Gomez/proj/node_modules/tsx/cjs.js';
  const env1 = withTsxRegistered({ NODE_OPTIONS: '--max-old-space-size=4096' }, pathWithSpaces);
  assert.equal(
    env1.NODE_OPTIONS,
    '--max-old-space-size=4096 --require "/Users/Ana Gomez/proj/node_modules/tsx/cjs.js"'
  );

  // Calling a second time should not duplicate --require
  const env2 = withTsxRegistered(env1, pathWithSpaces);
  assert.equal(env2.NODE_OPTIONS, env1.NODE_OPTIONS);
});
