import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

export interface RecordedStep {
  type:
    | 'visit'
    | 'click'
    | 'type'
    | 'select'
    | 'check'
    | 'uncheck'
    | 'press'
    | 'expect_text'
    | 'screenshot';
  target?: string;
  value?: string;
  url?: string;
}

export interface RecordOptions {
  url?: string;
  outPath: string;
  lang: 'es' | 'en';
  screenshots: boolean;
  headless?: boolean;
}

function yamlQuote(val: string): string {
  if (val === '') return '""';
  if (/[:#{}[\],&*?|<>=!%@`'"\n\r]/.test(val) || /^\s|\s$/.test(val) || /^(true|false|null|~|-?\d+(\.\d+)?)$/i.test(val)) {
    return JSON.stringify(val);
  }
  return val;
}

const SCHEMA_HEADER =
  '# yaml-language-server: $schema=https://raw.githubusercontent.com/Jhostter/playpress/main/packages/core/schemas/playpress-flow.schema.json';

/** Convierte una lista de pasos grabados en un archivo `.flow.yaml` limpio y legible. */
export function serializeRecordedFlow(
  name: string,
  steps: RecordedStep[],
  lang: 'es' | 'en' = 'es'
): string {
  const es = lang === 'es';
  const lines: string[] = [SCHEMA_HEADER];
  lines.push(`${es ? 'nombre' : 'name'}: ${yamlQuote(name)}`);
  lines.push(`${es ? 'pasos' : 'steps'}:`);

  if (steps.length === 0) {
    lines.push(`  # No se grabaron pasos todavia.`);
    return lines.join('\n') + '\n';
  }

  for (const step of steps) {
    switch (step.type) {
      case 'visit':
        lines.push(`  - ${es ? 'ir_a' : 'visit'}: ${yamlQuote(step.url ?? '')}`);
        break;
      case 'click':
        lines.push(`  - click: ${yamlQuote(step.target ?? '')}`);
        break;
      case 'type':
        lines.push(
          `  - ${es ? 'escribir' : 'type'}: { ${es ? 'en' : 'in'}: ${yamlQuote(step.target ?? '')}, ${es ? 'texto' : 'text'}: ${yamlQuote(step.value ?? '')} }`
        );
        break;
      case 'select':
        lines.push(
          `  - ${es ? 'seleccionar' : 'select'}: { ${es ? 'en' : 'in'}: ${yamlQuote(step.target ?? '')}, ${es ? 'opcion' : 'option'}: ${yamlQuote(step.value ?? '')} }`
        );
        break;
      case 'check':
        lines.push(`  - ${es ? 'marcar' : 'check'}: ${yamlQuote(step.target ?? '')}`);
        break;
      case 'uncheck':
        lines.push(`  - ${es ? 'desmarcar' : 'uncheck'}: ${yamlQuote(step.target ?? '')}`);
        break;
      case 'press':
        lines.push(`  - ${es ? 'presionar' : 'press'}: ${yamlQuote(step.value ?? '')}`);
        break;
      case 'expect_text':
        lines.push(`  - ${es ? 'ver_texto' : 'expect_text'}: ${yamlQuote(step.value ?? '')}`);
        break;
      case 'screenshot':
        lines.push(`  - ${es ? 'captura' : 'screenshot'}: ${yamlQuote(step.value ?? 'captura.png')}`);
        break;
    }
  }

  return lines.join('\n') + '\n';
}

/**
 * Script inyectado en el navegador durante `playpress record`.
 * Captura interacciones humanas (click, escribir, select, checkbox, Enter) y
 * muestra una barra flotante minima para sacar capturas, verificar texto o detener.
 */
function buildRecorderInitScript(): string {
  return `(() => {
    if (window.__playpressRecorderInstalled) return;
    window.__playpressRecorderInstalled = true;

    let assertMode = false;

    function isToolbarEl(el) {
      return !!(el && el.closest && el.closest('#__playpress_toolbar'));
    }

    function computeTarget(el) {
      if (!el) return '';
      const aria = el.getAttribute && el.getAttribute('aria-label');
      if (aria && aria.trim()) return aria.trim();

      if (el.id) {
        const label = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
        if (label && label.textContent && label.textContent.trim()) {
          return label.textContent.trim();
        }
      }
      const parentLabel = el.closest && el.closest('label');
      if (parentLabel && parentLabel.textContent && parentLabel.textContent.trim()) {
        return parentLabel.textContent.trim().replace(/\\s+/g, ' ');
      }

      const placeholder = el.getAttribute && el.getAttribute('placeholder');
      if (placeholder && placeholder.trim()) return placeholder.trim();

      const tag = (el.tagName || '').toLowerCase();
      if (tag === 'button' || tag === 'a' || el.getAttribute('role') === 'button') {
        const txt = (el.innerText || el.textContent || '').trim().replace(/\\s+/g, ' ');
        if (txt && txt.length <= 60) return txt;
      }

      if (el.id) return '#' + el.id;
      const testId = el.getAttribute && el.getAttribute('data-testid');
      if (testId) return '[data-testid="' + testId + '"]';

      const txt = (el.innerText || el.textContent || '').trim().replace(/\\s+/g, ' ');
      if (txt && txt.length <= 60) return txt;

      const name = el.getAttribute && el.getAttribute('name');
      if (name) return '[name="' + name + '"]';
      return tag;
    }

    function send(event) {
      if (typeof window.__playpressRecord === 'function') {
        window.__playpressRecord(event);
      }
    }

    document.addEventListener('click', (e) => {
      const targetEl = e.target;
      if (!targetEl || isToolbarEl(targetEl)) return;

      if (assertMode) {
        e.preventDefault();
        e.stopPropagation();
        assertMode = false;
        const btn = document.getElementById('__playpress_assert_btn');
        if (btn) btn.style.background = '#21262d';
        const txt = (targetEl.innerText || targetEl.textContent || '').trim().replace(/\\s+/g, ' ');
        if (txt) {
          send({ type: 'expect_text', value: txt.slice(0, 80) });
        }
        return;
      }

      const clickable = targetEl.closest('button, a, [role="button"], input[type="submit"], input[type="button"]') || targetEl;
      const tag = (clickable.tagName || '').toLowerCase();
      if (tag === 'input') {
        const inputType = (clickable.type || 'text').toLowerCase();
        // Inputs de texto/checkbox/radio se graban en 'change' para no duplicar clicks innecesarios.
        if (!['submit', 'button'].includes(inputType)) return;
      }
      if (tag === 'select' || tag === 'textarea') return;

      const target = computeTarget(clickable);
      if (target) send({ type: 'click', target });
    }, true);

    document.addEventListener('change', (e) => {
      const el = e.target;
      if (!el || isToolbarEl(el)) return;
      const tag = (el.tagName || '').toLowerCase();
      const target = computeTarget(el);
      if (!target) return;

      if (tag === 'select') {
        const opt = el.options && el.options[el.selectedIndex];
        const value = opt ? opt.text.trim() : el.value;
        send({ type: 'select', target, value });
      } else if (tag === 'input' && (el.type === 'checkbox' || el.type === 'radio')) {
        send({ type: el.checked ? 'check' : 'uncheck', target });
      } else if (tag === 'input' || tag === 'textarea') {
        send({ type: 'type', target, value: el.value });
      }
    }, true);

    document.addEventListener('keydown', (e) => {
      if (isToolbarEl(e.target)) return;
      if (e.key === 'Enter' || e.key === 'Escape') {
        send({ type: 'press', value: e.key });
      }
    }, true);

    function mountToolbar() {
      if (!document.body || document.getElementById('__playpress_toolbar')) return;
      const bar = document.createElement('div');
      bar.id = '__playpress_toolbar';
      bar.style.cssText = [
        'position:fixed', 'bottom:14px', 'right:14px', 'z-index:2147483647',
        'background:#161b22', 'color:#e6edf3', 'border:1px solid #30363d',
        'border-radius:10px', 'padding:8px 10px', 'display:flex', 'gap:6px',
        'align-items:center', 'font-family:-apple-system,Segoe UI,sans-serif',
        'font-size:12px', 'box-shadow:0 6px 24px rgba(0,0,0,0.45)'
      ].join(';');

      const dot = document.createElement('span');
      dot.textContent = '● Grabando';
      dot.style.cssText = 'color:#f85149;font-weight:700;margin-right:4px;';

      const preview = document.createElement('span');
      preview.id = '__playpress_preview';
      preview.textContent = '0 pasos';
      preview.style.cssText = 'color:#8b949e;max-width:210px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-right:4px;';

      const btnStyle = 'background:#21262d;color:#e6edf3;border:1px solid #30363d;border-radius:6px;padding:4px 8px;cursor:pointer;font-size:12px;';

      const shotBtn = document.createElement('button');
      shotBtn.type = 'button';
      shotBtn.textContent = '📸 Captura';
      shotBtn.style.cssText = btnStyle;
      shotBtn.onclick = () => send({ type: 'screenshot' });

      const assertBtn = document.createElement('button');
      assertBtn.id = '__playpress_assert_btn';
      assertBtn.type = 'button';
      assertBtn.textContent = '✓ Ver texto';
      assertBtn.style.cssText = btnStyle;
      assertBtn.onclick = () => {
        assertMode = !assertMode;
        assertBtn.style.background = assertMode ? '#7C6CF2' : '#21262d';
      };

      const undoBtn = document.createElement('button');
      undoBtn.type = 'button';
      undoBtn.textContent = '↩ Deshacer';
      undoBtn.style.cssText = btnStyle;
      undoBtn.onclick = () => send({ type: '__undo' });

      const stopBtn = document.createElement('button');
      stopBtn.type = 'button';
      stopBtn.textContent = '■ Guardar y salir';
      stopBtn.style.cssText = btnStyle + 'background:#238636;border-color:#2ea043;';
      stopBtn.onclick = () => send({ type: '__stop' });

      bar.append(dot, preview, shotBtn, assertBtn, undoBtn, stopBtn);
      document.body.appendChild(bar);
    }

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', mountToolbar);
    } else {
      mountToolbar();
    }
  })();`;
}

/**
 * Abre un navegador interactivo para grabar acciones del usuario y guardarlas
 * automaticamente como un archivo `.flow.yaml` ejecutable con `playpress test`.
 */
export async function recordFlow(options: RecordOptions): Promise<{ outPath: string; steps: RecordedStep[] }> {
  const steps: RecordedStep[] = [];
  let screenshotCounter = 0;
  let lastUrl = '';

  const browser = await chromium.launch({ headless: options.headless ?? false });
  const context = await browser.newContext();
  await context.addInitScript(buildRecorderInitScript());

  const page = await context.newPage();

  const outDir = path.dirname(path.resolve(options.outPath));
  const shotsDir = path.join(outDir, 'screenshots');

  async function syncToolbarPreview(): Promise<void> {
    const last = steps[steps.length - 1];
    const lastLabel = last
      ? `${last.type}: ${last.target ?? last.value ?? last.url ?? ''}`
      : 'sin pasos';
    const text = `${steps.length} paso(s) · ${lastLabel}`;
    await page
      .evaluate((msg) => {
        const el = document.getElementById('__playpress_preview');
        if (el) el.textContent = msg;
      }, text)
      .catch(() => {});
  }

  async function takeRecordedScreenshot(): Promise<void> {
    screenshotCounter++;
    const fileName = `paso-${String(screenshotCounter).padStart(2, '0')}.png`;
    const relPath = `screenshots/${fileName}`;
    fs.mkdirSync(shotsDir, { recursive: true });
    await page.screenshot({ path: path.join(shotsDir, fileName), fullPage: true });
    steps.push({ type: 'screenshot', value: relPath });
    console.log(`  [+] captura: ${relPath}`);
    await syncToolbarPreview();
  }

  let resolveDone!: () => void;
  const donePromise = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });

  await context.exposeBinding(
    '__playpressRecord',
    async (_source, event: RecordedStep | { type: '__stop' } | { type: '__undo' }) => {
      if (event.type === '__stop') {
        resolveDone();
        return;
      }

      if (event.type === '__undo') {
        const removed = steps.pop();
        if (removed) {
          console.log(`  [-] deshecho: ${removed.type}`);
        }
        await syncToolbarPreview();
        return;
      }

      if (event.type === 'screenshot') {
        await takeRecordedScreenshot();
        return;
      }

      // Si el paso anterior fue `type` en el mismo campo, actualizamos su valor en vez de duplicar.
      const prev = steps[steps.length - 1];
      if (event.type === 'type' && prev && prev.type === 'type' && prev.target === event.target) {
        prev.value = event.value;
      } else {
        steps.push(event);
      }

      const detail = event.target
        ? event.value !== undefined
          ? `${event.target} -> "${event.value}"`
          : event.target
        : event.value ?? event.url ?? '';
      console.log(`  [+] ${event.type}: ${detail}`);
      await syncToolbarPreview();

      if (options.screenshots) {
        await takeRecordedScreenshot();
      }
    }
  );

  page.on('framenavigated', (frame) => {
    if (frame !== page.mainFrame()) return;
    const url = frame.url();
    if (!url || url === 'about:blank' || url === lastUrl) return;
    lastUrl = url;
    // Evitar duplicar ir_a si ya se registro la URL inicial
    const lastStep = steps[steps.length - 1];
    if (lastStep?.type === 'visit' && lastStep.url === url) return;
    if (steps.length === 0) {
      steps.push({ type: 'visit', url });
      console.log(`  [+] ir_a: ${url}`);
    }
  });

  page.on('close', () => resolveDone());
  browser.on('disconnected', () => resolveDone());

  console.log('\nPlaypress Record iniciado.');
  console.log('Interactua con la pagina. Usa la barra flotante para sacar capturas, verificar texto o guardar.');
  console.log('Tambien podes cerrar el navegador para guardar y salir.\n');

  if (options.url) {
    lastUrl = options.url;
    steps.push({ type: 'visit', url: options.url });
    console.log(`  [+] ir_a: ${options.url}`);
    await page.goto(options.url, { waitUntil: 'domcontentloaded' });
    if (options.screenshots) {
      await takeRecordedScreenshot();
    }
  }

  await donePromise;
  await browser.close().catch(() => {});

  const flowName = path
    .basename(options.outPath)
    .replace(/\.flow\.ya?ml$/i, '')
    .replace(/[-_]+/g, ' ');

  const yaml = serializeRecordedFlow(flowName, steps, options.lang);
  fs.mkdirSync(path.dirname(path.resolve(options.outPath)), { recursive: true });
  fs.writeFileSync(path.resolve(options.outPath), yaml, 'utf-8');

  console.log(`\nFlujo guardado en: ${path.resolve(options.outPath)} (${steps.length} pasos)`);
  console.log('Corre tus pruebas con: npx playpress test');

  return { outPath: path.resolve(options.outPath), steps };
}
