import type { Reporter, TestCase, TestResult, FullResult } from '@playwright/test/reporter';
import fs from 'node:fs';
import path from 'node:path';

interface StepRecord {
  title: string;
  durationMs: number;
  error?: string;
}

interface ScreenshotRecord {
  name: string;
  relPath: string;
}

interface TestHistoryEntry {
  statuses: TestResult['status'][];
  durationsMs: number[];
}

interface TestRecord {
  title: string;
  file: string;
  status: TestResult['status'];
  durationMs: number;
  steps: StepRecord[];
  screenshots: ScreenshotRecord[];
  history?: TestHistoryEntry;
  error?: string;
  diagnoseCommand?: string;
  skipReason?: string;
}

const MAX_HISTORY_RUNS = 20;

/**
 * Reporter propio del framework: ademas de pasar/fallar, deja un atajo
 * directo para investigar cualquier test que fallo con el motor de
 * diagnostico de determinismo (src/determinism/diagnose.ts).
 */
export default class CustomReporter implements Reporter {
  private outputDir: string;
  private lastFailedFile: string;
  private results: TestRecord[] = [];
  private startedAt = 0;
  private screenshotSeq = 0;

  constructor(options: { outputDir?: string; lastFailedFile?: string } = {}) {
    this.outputDir = options.outputDir ?? 'playpress-report';
    this.lastFailedFile = options.lastFailedFile ?? '.playpress/last-failed.json';
  }

  onBegin() {
    this.startedAt = Date.now();
    this.screenshotSeq = 0;
    const shotsDir = path.join(this.outputDir, 'screenshots');
    if (fs.existsSync(shotsDir)) {
      fs.rmSync(shotsDir, { recursive: true, force: true });
    }
  }

  onTestEnd(test: TestCase, result: TestResult) {
    const failed = result.status === 'failed' || result.status === 'timedOut';
    const relFile = path.relative(process.cwd(), test.location.file);
    // test.titlePath() incluye el nombre del proyecto (ej. "chromium") y la
    // ruta del archivo como segmentos propios; eso rompe el -g de Playwright
    // si lo usamos para el comando de diagnostico. test.title es solo el
    // titulo real (sin describes anidados, que hoy no usamos).
    const title = test.title;
    const skipAnnotation = result.annotations.find((a) => a.type === 'skip' && a.description);

    const screenshots: ScreenshotRecord[] = [];
    for (const att of result.attachments) {
      if (!att.contentType.startsWith('image/')) continue;
      const ext = att.contentType.includes('jpeg') ? '.jpg' : '.png';
      this.screenshotSeq++;
      const safeName = `${String(this.screenshotSeq).padStart(3, '0')}-${att.name.replace(/[^a-z0-9_-]/gi, '_').slice(0, 50)}${ext}`;
      const shotsDir = path.join(this.outputDir, 'screenshots');
      fs.mkdirSync(shotsDir, { recursive: true });
      const destPath = path.join(shotsDir, safeName);
      if (att.path && fs.existsSync(att.path)) {
        fs.copyFileSync(att.path, destPath);
        screenshots.push({ name: att.name, relPath: `screenshots/${safeName}` });
      } else if (att.body) {
        fs.writeFileSync(destPath, att.body);
        screenshots.push({ name: att.name, relPath: `screenshots/${safeName}` });
      }
    }

    this.results.push({
      title,
      file: relFile,
      status: result.status,
      durationMs: result.duration,
      steps: result.steps
        .filter((s) => s.category === 'test.step')
        .map((s) => ({ title: s.title, durationMs: s.duration, error: s.error?.message })),
      screenshots,
      error: result.error?.message,
      diagnoseCommand: failed ? `npx playpress diagnose "${relFile}" "${title}"` : undefined,
      skipReason: skipAnnotation?.description,
    });
  }

  async onEnd(_result: FullResult) {
    fs.mkdirSync(this.outputDir, { recursive: true });

    // Actualizar historial de corridas para detectar tests historicamente flaky o lentos.
    const historyPath = path.join(this.outputDir, 'history.json');
    let historyMap: Record<string, TestHistoryEntry> = {};
    if (fs.existsSync(historyPath)) {
      try {
        historyMap = JSON.parse(fs.readFileSync(historyPath, 'utf-8'));
      } catch {
        historyMap = {};
      }
    }

    for (const r of this.results) {
      const key = `${r.file}::${r.title}`;
      const entry = historyMap[key] ?? { statuses: [], durationsMs: [] };
      entry.statuses.push(r.status);
      entry.durationsMs.push(r.durationMs);
      if (entry.statuses.length > MAX_HISTORY_RUNS) {
        entry.statuses = entry.statuses.slice(-MAX_HISTORY_RUNS);
        entry.durationsMs = entry.durationsMs.slice(-MAX_HISTORY_RUNS);
      }
      historyMap[key] = entry;
      r.history = entry;
    }

    fs.writeFileSync(historyPath, JSON.stringify(historyMap, null, 2));

    const summary = {
      total: this.results.length,
      passed: this.results.filter((r) => r.status === 'passed').length,
      failed: this.results.filter((r) => r.status === 'failed' || r.status === 'timedOut').length,
      skipped: this.results.filter((r) => r.status === 'skipped').length,
      durationMs: Date.now() - this.startedAt,
      generatedAt: new Date().toISOString(),
    };

    fs.writeFileSync(path.join(this.outputDir, 'results.json'), JSON.stringify({ summary, tests: this.results }, null, 2));
    fs.writeFileSync(path.join(this.outputDir, 'index.html'), renderHtml(summary, this.results));

    // Lista de fallos de esta corrida, para que "playpress diagnose --last-failed"
    // no obligue a copiar archivo+titulo a mano (propenso a errores de escape).
    const failedList = this.results
      .filter((r) => r.status === 'failed' || r.status === 'timedOut')
      .map((r) => ({ file: r.file, title: r.title }));
    fs.mkdirSync(path.dirname(this.lastFailedFile), { recursive: true });
    fs.writeFileSync(this.lastFailedFile, JSON.stringify(failedList, null, 2));

    console.log(`\nReporte: ${path.join(this.outputDir, 'index.html')}`);
    if (summary.failed > 0) {
      console.log(`Atajo: npx playpress diagnose --last-failed (investiga los ${summary.failed} fallo(s) de esta corrida)`);
    }
    for (const r of this.results) {
      if (r.diagnoseCommand) {
        console.log(`"${r.title}" fallo -> investigar con: ${r.diagnoseCommand}`);
      }
    }
  }
}

function escapeHtml(s: string): string {
  const map: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return s.replace(/[&<>"']/g, (c) => map[c]);
}

function renderHtml(summary: Record<string, unknown>, tests: TestRecord[]): string {
  const rows = tests
    .map((t) => {
      const statusClass = t.status === 'passed' ? 'pass' : t.status === 'skipped' ? 'skip' : 'fail';
      const steps = t.steps
        .map(
          (s) => `
      <li class="${s.error ? 'step-fail' : 'step-ok'}">
        <span class="step-title">${escapeHtml(s.title)}</span>
        <span class="step-duration">${s.durationMs} ms</span>
        ${s.error ? `<div class="step-error">${escapeHtml(s.error)}</div>` : ''}
      </li>`
        )
        .join('');

      const gallery =
        t.screenshots.length > 0
          ? `<div class="screenshots">${t.screenshots
              .map(
                (sc) => `
            <a class="shot-card" href="${escapeHtml(sc.relPath)}" target="_blank">
              <img src="${escapeHtml(sc.relPath)}" alt="${escapeHtml(sc.name)}" loading="lazy" />
              <span>${escapeHtml(sc.name)}</span>
            </a>`
              )
              .join('')}</div>`
          : '';

      let historyBadge = '';
      if (t.history && t.history.statuses.length > 1) {
        const passes = t.history.statuses.filter((s) => s === 'passed').length;
        const fails = t.history.statuses.filter((s) => s === 'failed' || s === 'timedOut').length;
        const isFlaky = passes > 0 && fails > 0;
        const avgMs = Math.round(
          t.history.durationsMs.reduce((a, b) => a + b, 0) / t.history.durationsMs.length
        );
        const dots = t.history.statuses
          .slice(-8)
          .map((s) =>
            s === 'passed'
              ? '<span class="dot ok" title="passed">●</span>'
              : s === 'skipped'
                ? '<span class="dot sk" title="skipped">●</span>'
                : '<span class="dot fl" title="failed">●</span>'
          )
          .join('');
        historyBadge = `<span class="history" title="Promedio: ${avgMs} ms (${t.history.statuses.length} corridas)">${
          isFlaky ? `<span class="flaky-pill">⚡ Flaky ${fails}/${t.history.statuses.length}</span>` : ''
        }${dots}</span>`;
      }

      return `
      <details class="test-card ${statusClass}">
        <summary>
          <span class="badge ${statusClass}">${t.status}</span>
          <span class="test-title">${escapeHtml(t.title)}</span>
          ${historyBadge}
          ${t.screenshots.length > 0 ? `<span class="shot-count">📸 ${t.screenshots.length}</span>` : ''}
          <span class="test-duration">${t.durationMs} ms</span>
        </summary>
        <div class="test-body">
          <div class="test-file">${escapeHtml(t.file)}</div>
          ${steps ? `<ul class="steps">${steps}</ul>` : '<p class="no-steps">Sin pasos registrados.</p>'}
          ${gallery}
          ${t.error ? `<pre class="test-error">${escapeHtml(t.error)}</pre>` : ''}
          ${t.skipReason ? `<div class="skip-reason">Omitido: ${escapeHtml(t.skipReason)}</div>` : ''}
          ${t.diagnoseCommand ? `<div class="diagnose-hint">Investigar causa: <code>${escapeHtml(t.diagnoseCommand)}</code></div>` : ''}
        </div>
      </details>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8" />
<title>Playpress - Reporte de ejecucion</title>
<style>
  :root {
    --accent: #7C6CF2;
    --red: #e5484d;
    --gray: #8b949e;
    --bg: #0d1117;
    --card-bg: #161b22;
    --text: #e6edf3;
    --muted: #8b949e;
    --border: #30363d;
  }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, Segoe UI, Roboto, sans-serif; background: var(--bg); color: var(--text); padding: 2rem; }
  h1 { font-size: 1.4rem; margin: 0 0 1.5rem; color: var(--accent); }
  .summary { display: flex; gap: 1rem; margin-bottom: 2rem; flex-wrap: wrap; }
  .stat { background: var(--card-bg); border: 1px solid var(--border); border-radius: 10px; padding: 0.8rem 1.2rem; min-width: 110px; }
  .stat .n { font-size: 1.6rem; font-weight: 700; display: block; }
  .stat.passed .n { color: #3fb950; }
  .stat.failed .n { color: var(--red); }
  .stat.skipped .n { color: var(--gray); }
  .stat .l { font-size: 0.75rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.05em; }
  .test-card { background: var(--card-bg); border: 1px solid var(--border); border-left: 4px solid var(--gray); border-radius: 8px; margin-bottom: 0.6rem; overflow: hidden; }
  .test-card.pass { border-left-color: #3fb950; }
  .test-card.fail { border-left-color: var(--red); }
  .test-card.skip { border-left-color: var(--gray); }
  summary { cursor: pointer; padding: 0.8rem 1rem; display: flex; align-items: center; gap: 0.8rem; list-style: none; }
  summary::-webkit-details-marker { display: none; }
  .badge { font-size: 0.7rem; font-weight: 700; text-transform: uppercase; padding: 0.15rem 0.5rem; border-radius: 999px; }
  .badge.pass { background: rgba(63,185,80,0.15); color: #3fb950; }
  .badge.fail { background: rgba(229,72,77,0.15); color: var(--red); }
  .badge.skip { background: rgba(139,148,158,0.15); color: var(--gray); }
  .test-title { flex: 1; font-size: 0.92rem; }
  .test-duration { color: var(--muted); font-size: 0.8rem; }
  .test-body { padding: 0 1rem 1rem; border-top: 1px solid var(--border); }
  .test-file { color: var(--muted); font-size: 0.75rem; margin: 0.6rem 0; }
  .steps { list-style: none; padding: 0; margin: 0; }
  .steps li { display: flex; justify-content: space-between; padding: 0.4rem 0.6rem; border-bottom: 1px solid var(--border); font-size: 0.85rem; }
  .step-fail { color: var(--red); }
  .step-error, .test-error { background: rgba(229,72,77,0.08); border: 1px solid rgba(229,72,77,0.3); color: #ffb3b6; padding: 0.6rem; border-radius: 6px; font-size: 0.8rem; white-space: pre-wrap; margin-top: 0.5rem; }
  .diagnose-hint { margin-top: 0.6rem; font-size: 0.8rem; color: var(--accent); }
  .diagnose-hint code { background: rgba(124,108,242,0.12); padding: 0.1rem 0.4rem; border-radius: 4px; }
  .skip-reason { margin-top: 0.6rem; font-size: 0.8rem; color: var(--gray); }
  .no-steps { color: var(--muted); font-size: 0.8rem; }
  .shot-count { font-size: 0.75rem; color: var(--muted); }
  .history { display: inline-flex; align-items: center; gap: 3px; font-size: 0.72rem; }
  .flaky-pill { background: rgba(210,153,34,0.18); color: #e3b341; border-radius: 999px; padding: 0.1rem 0.45rem; font-weight: 600; margin-right: 4px; }
  .dot.ok { color: #3fb950; }
  .dot.fl { color: var(--red); }
  .dot.sk { color: var(--gray); }
  .screenshots { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 0.7rem; margin-top: 0.9rem; }
  .shot-card { display: flex; flex-direction: column; gap: 0.35rem; background: #0d1117; border: 1px solid var(--border); border-radius: 6px; padding: 0.4rem; text-decoration: none; color: var(--muted); font-size: 0.72rem; }
  .shot-card:hover { border-color: var(--accent); color: var(--text); }
  .shot-card img { width: 100%; height: 110px; object-fit: cover; border-radius: 4px; }
  footer { margin-top: 2rem; color: var(--muted); font-size: 0.75rem; }
</style>
</head>
<body>
  <h1>Playpress - Reporte de ejecucion</h1>
  <div class="summary">
    <div class="stat"><span class="n">${summary.total}</span><span class="l">Total</span></div>
    <div class="stat passed"><span class="n">${summary.passed}</span><span class="l">Pasaron</span></div>
    <div class="stat failed"><span class="n">${summary.failed}</span><span class="l">Fallaron</span></div>
    <div class="stat skipped"><span class="n">${summary.skipped}</span><span class="l">Omitidos</span></div>
    <div class="stat"><span class="n">${Math.round(Number(summary.durationMs) / 1000)}s</span><span class="l">Duracion</span></div>
  </div>
  <section>${rows || '<p>No se ejecutaron tests.</p>'}</section>
  <footer>Generado el ${summary.generatedAt}</footer>
</body>
</html>`;
}
