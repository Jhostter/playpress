import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { TestCase, TestResult, FullResult } from '@playwright/test/reporter';
import { runInit } from '../src/cli/initCmd';
import CustomReporter from '../src/reporter/customReporter';

test('runInit: creates config, example flow with --nocode, and .gitignore', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'playpress-init-'));
  const prevCwd = process.cwd();
  try {
    process.chdir(tmpDir);
    runInit(['--nocode']);

    assert.ok(fs.existsSync(path.join(tmpDir, 'playpress.config.ts')));
    assert.ok(fs.existsSync(path.join(tmpDir, 'e2e', 'ejemplo.flow.yaml')));
    assert.ok(fs.existsSync(path.join(tmpDir, '.gitignore')));
    const gitignore = fs.readFileSync(path.join(tmpDir, '.gitignore'), 'utf-8');
    assert.match(gitignore, /playpress-report\//);
  } finally {
    process.chdir(prevCwd);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('CustomReporter: writes HTML, results.json, last-failed.json, and tracks flaky history', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'playpress-reporter-'));
  const outputDir = path.join(tmpDir, 'playpress-report');
  const lastFailedFile = path.join(tmpDir, '.playpress', 'last-failed.json');

  const fakeTest = {
    title: 'Login checkout',
    location: { file: path.join(process.cwd(), 'e2e', 'checkout.spec.ts'), line: 1, column: 1 },
  } as unknown as TestCase;

  const makeResult = (status: TestResult['status']): TestResult =>
    ({
      status,
      duration: 250,
      steps: [],
      attachments: [],
      annotations: [],
      error: status === 'failed' ? { message: 'Timeout' } : undefined,
    }) as unknown as TestResult;

  try {
    // Run 1: failed
    const r1 = new CustomReporter({ outputDir, lastFailedFile });
    r1.onBegin();
    r1.onTestEnd(fakeTest, makeResult('failed'));
    await r1.onEnd({ status: 'failed' } as FullResult);

    const lastFailed = JSON.parse(fs.readFileSync(lastFailedFile, 'utf-8'));
    assert.equal(lastFailed.length, 1);
    assert.equal(lastFailed[0].title, 'Login checkout');

    // Run 2: passed -> history should now mark it as Flaky!
    const r2 = new CustomReporter({ outputDir, lastFailedFile });
    r2.onBegin();
    r2.onTestEnd(fakeTest, makeResult('passed'));
    await r2.onEnd({ status: 'passed' } as FullResult);

    const html = fs.readFileSync(path.join(outputDir, 'index.html'), 'utf-8');
    assert.match(html, /Flaky 1\/2/);

    const history = JSON.parse(fs.readFileSync(path.join(outputDir, 'history.json'), 'utf-8'));
    const entry = Object.values(history)[0] as { statuses: string[] };
    assert.deepEqual(entry.statuses, ['failed', 'passed']);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
