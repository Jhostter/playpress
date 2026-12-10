import fs from 'node:fs';
import path from 'node:path';
import type { FrameLocator, Locator, Page, TestInfo } from '@playwright/test';
import { test, expect } from '../core/fixtures';
import { parseYaml, type YamlValue } from './yamlParser';
import {
  interpolateString,
  interpolateValue,
  normalizeVars,
  type FlowRuntimeContext,
} from './context';

export type RawStep = Record<string, YamlValue>;

export interface FlowTestCase {
  name: string;
  steps: RawStep[];
  vars: Record<string, string>;
  tags: string[];
  dataRows?: Record<string, string>[];
}

export interface FlowDocument {
  suite?: string;
  vars: Record<string, string>;
  tags: string[];
  functions: Record<string, RawStep[]>;
  beforeEach: RawStep[];
  afterEach: RawStep[];
  tests: FlowTestCase[];
  /** Si es true, el archivo solo provee pasos/funciones para `incluir`/`importar`. */
  libraryOnly: boolean;
}

const MAX_CALL_DEPTH = 15;

/** Lista canonica de acciones soportadas (normalizadas en minusculas sin acentos). */
export const KNOWN_FLOW_ACTIONS = new Set([
  'llamar', 'call', 'ejecutar',
  'incluir', 'include', 'run',
  'definir', 'set', 'variable',
  'ir_a', 'visitar', 'abrir', 'visit', 'goto', 'open',
  'recargar', 'reload',
  'volver', 'atras', 'go_back', 'back',
  'click', 'hacer_click', 'pulsar', 'presionar_boton',
  'doble_click', 'double_click', 'dblclick',
  'pasar_mouse', 'hover',
  'scroll_a', 'bajar_hasta', 'scroll_to',
  'escribir', 'llenar', 'ingresar', 'type', 'fill',
  'limpiar', 'clear',
  'presionar', 'tecla', 'press', 'key',
  'seleccionar', 'elegir', 'select',
  'marcar', 'check',
  'desmarcar', 'uncheck',
  'subir_archivo', 'upload',
  'aceptar_alerta', 'accept_dialog',
  'cancelar_alerta', 'dismiss_dialog',
  'guardar_texto', 'save_text',
  'guardar_valor', 'save_value',
  'esperar', 'wait', 'sleep',
  'esperar_elemento', 'wait_for', 'wait_visible',
  'esperar_respuesta', 'wait_response',
  'ver_texto', 'verificar_texto', 'expect_text', 'see', 'should_see',
  'no_ver_texto', 'expect_no_text', 'not_see', 'should_not_see',
  'ver_valor', 'verificar_valor', 'expect_value',
  'ver_titulo', 'verificar_titulo', 'expect_title',
  'ver_url', 'verificar_url', 'expect_url',
  'ver_elemento', 'verificar_elemento', 'expect_visible',
  'no_ver_elemento', 'no_ver', 'expect_hidden',
  'ver_habilitado', 'expect_enabled',
  'ver_deshabilitado', 'expect_disabled',
  'api_get', 'api_post', 'api_put', 'api_delete',
  'mock_html', 'mock_json',
  'captura', 'foto', 'screenshot',
  'comparar_captura', 'expect_screenshot', 'match_screenshot',
  'si_existe', 'if_visible', 'si_visible',
  'en_iframe', 'in_iframe',
  'en_nueva_pestana', 'on_new_tab', 'en_popup',
]);

function isObject(v: YamlValue | undefined): v is Record<string, YamlValue> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function asString(v: YamlValue | undefined, context: string): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  throw new Error(`Se esperaba texto en ${context}, pero se recibio: ${JSON.stringify(v)}`);
}

function pickField(obj: Record<string, YamlValue>, keys: string[]): YamlValue | undefined {
  for (const k of keys) {
    if (obj[k] !== undefined) return obj[k];
  }
  return undefined;
}

function parseStepsArray(raw: YamlValue | undefined, context: string): RawStep[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new Error(`Se esperaba una lista de pasos en ${context}.`);
  }
  return raw.map((s, idx) => {
    if (!isObject(s)) {
      throw new Error(`El paso #${idx + 1} en ${context} debe ser un objeto "accion: valor".`);
    }
    return s;
  });
}

function parseTags(raw: YamlValue | undefined): string[] {
  if (raw === undefined || raw === null) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  return list
    .map((t) => String(t).trim())
    .filter((t) => t.length > 0)
    .map((t) => (t.startsWith('@') ? t : `@${t}`));
}

function parseFunctionsMap(
  raw: YamlValue | undefined,
  yamlPath: string
): Record<string, RawStep[]> {
  const out: Record<string, RawStep[]> = {};
  if (raw === undefined || raw === null) return out;
  if (!isObject(raw)) {
    throw new Error(`"funciones"/"functions" en ${yamlPath} debe ser un objeto de bloques nombrados.`);
  }
  for (const [fnName, fnBody] of Object.entries(raw)) {
    if (Array.isArray(fnBody)) {
      out[fnName] = parseStepsArray(fnBody, `${yamlPath}::funciones.${fnName}`);
    } else if (isObject(fnBody)) {
      const stepsRaw = pickField(fnBody, ['pasos', 'steps']);
      out[fnName] = parseStepsArray(stepsRaw, `${yamlPath}::funciones.${fnName}.pasos`);
    } else {
      throw new Error(
        `La funcion "${fnName}" en ${yamlPath} debe ser una lista de pasos o un objeto con "pasos"/"steps".`
      );
    }
  }
  return out;
}

function parseDataRows(raw: YamlValue | undefined, context: string): Record<string, string>[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw)) {
    throw new Error(`"datos"/"data" en ${context} debe ser una lista de objetos.`);
  }
  return raw.map((row, idx) => {
    if (!isObject(row)) {
      throw new Error(`La fila #${idx + 1} de "datos" en ${context} debe ser un objeto.`);
    }
    return normalizeVars(row);
  });
}

/**
 * Normaliza un archivo `.flow.yaml` / `.steps.yaml` en una estructura uniforme.
 * Acepta claves tanto en espanol como en ingles, funciones reutilizables,
 * hooks (`antes`/`despues`), `importar`, `variables`, `etiquetas` y `datos`.
 */
export function loadFlowDocument(yamlPath: string): FlowDocument {
  const absPath = path.resolve(yamlPath);
  const source = fs.readFileSync(absPath, 'utf-8');
  const parsed = parseYaml(source, absPath);
  if (!isObject(parsed)) {
    throw new Error(`El archivo ${absPath} debe ser un objeto YAML.`);
  }

  const suiteRaw = pickField(parsed, ['suite', 'grupo', 'describe']);
  const suite = suiteRaw != null ? asString(suiteRaw, 'suite') : undefined;

  const vars = normalizeVars(pickField(parsed, ['variables', 'vars']));
  const tags = parseTags(pickField(parsed, ['etiquetas', 'tags']));
  const libraryOnly = Boolean(pickField(parsed, ['solo_incluir', 'library', 'libreria']));

  // Cargar funciones importadas desde archivos externos (si se declararon)
  const functions: Record<string, RawStep[]> = {};
  const importsRaw = pickField(parsed, ['importar', 'imports']);
  if (importsRaw !== undefined && importsRaw !== null) {
    const importList = Array.isArray(importsRaw) ? importsRaw : [importsRaw];
    for (const item of importList) {
      const rel = asString(item, `${absPath}::importar`);
      const importedPath = path.resolve(path.dirname(absPath), rel);
      const importedDoc = loadFlowDocument(importedPath);
      Object.assign(functions, importedDoc.functions);
    }
  }

  // Las funciones locales sobreescriben a las importadas si comparten nombre
  Object.assign(
    functions,
    parseFunctionsMap(pickField(parsed, ['funciones', 'functions', 'bloques', 'blocks']), absPath)
  );

  const beforeEach = parseStepsArray(
    pickField(parsed, ['antes', 'antes_de_cada', 'before', 'before_each']),
    `${absPath}::antes`
  );
  const afterEach = parseStepsArray(
    pickField(parsed, ['despues', 'despues_de_cada', 'after', 'after_each']),
    `${absPath}::despues`
  );

  const listRaw = pickField(parsed, ['pruebas', 'tests', 'escenarios', 'scenarios']);
  if (listRaw !== undefined) {
    if (!Array.isArray(listRaw)) {
      throw new Error(`"pruebas"/"tests" en ${absPath} debe ser una lista.`);
    }
    const tests: FlowTestCase[] = listRaw.map((entry, idx) => {
      if (!isObject(entry)) {
        throw new Error(`La prueba #${idx + 1} en ${absPath} debe ser un objeto.`);
      }
      const nameRaw = pickField(entry, ['nombre', 'name', 'titulo', 'title']);
      const name = nameRaw != null ? asString(nameRaw, `prueba #${idx + 1}.nombre`) : `Prueba #${idx + 1}`;
      const stepsRaw = pickField(entry, ['pasos', 'steps']);
      if (!Array.isArray(stepsRaw)) {
        throw new Error(`La prueba "${name}" en ${absPath} debe tener una lista "pasos" (o "steps").`);
      }
      return {
        name,
        steps: parseStepsArray(stepsRaw, `${absPath}::${name}`),
        vars: normalizeVars(pickField(entry, ['variables', 'vars'])),
        tags: parseTags(pickField(entry, ['etiquetas', 'tags'])),
        dataRows: parseDataRows(
          pickField(entry, ['datos', 'ejemplos', 'data', 'examples']),
          `${absPath}::${name}`
        ),
      };
    });
    return { suite, vars, tags, functions, beforeEach, afterEach, tests, libraryOnly };
  }

  // Archivo de prueba unica (o libreria pura de funciones sin pasos)
  const stepsRaw = pickField(parsed, ['pasos', 'steps']);
  if (stepsRaw === undefined) {
    if (libraryOnly || Object.keys(functions).length > 0) {
      return { suite, vars, tags, functions, beforeEach, afterEach, tests: [], libraryOnly: true };
    }
    throw new Error(
      `El archivo ${absPath} debe definir "pasos"/"steps", "pruebas"/"tests" o "funciones"/"functions".`
    );
  }

  const nameRaw = pickField(parsed, ['nombre', 'name', 'titulo', 'title']);
  const defaultName = path.basename(absPath).replace(/\.(flow|steps)\.ya?ml$/i, '');
  const name = nameRaw != null ? asString(nameRaw, 'nombre') : defaultName;

  return {
    suite,
    vars,
    tags,
    functions,
    beforeEach,
    afterEach,
    libraryOnly,
    tests: [
      {
        name,
        steps: parseStepsArray(stepsRaw, `${absPath}::${name}`),
        vars: {},
        tags: [],
        dataRows: parseDataRows(
          pickField(parsed, ['datos', 'ejemplos', 'data', 'examples']),
          `${absPath}::${name}`
        ),
      },
    ],
  };
}

/** Detecta si el usuario paso un selector explicito CSS/XPath/Playwright. */
function isExplicitSelector(target: string): boolean {
  return (
    target.startsWith('#') ||
    target.startsWith('.') ||
    target.startsWith('[') ||
    target.startsWith('//') ||
    /^(css|xpath|text|role|id|data-testid)=/i.test(target)
  );
}

interface TargetSpec {
  target: string;
  within?: string;
  nth?: number;
}

function extractTargetSpec(
  arg: YamlValue,
  rawAction: string,
  targetKeys: string[] = ['en', 'elemento', 'objetivo', 'in', 'target', 'selector', 'field', 'campo']
): TargetSpec {
  if (!isObject(arg)) {
    return { target: asString(arg, rawAction) };
  }
  const targetRaw = pickField(arg, targetKeys);
  if (targetRaw === undefined) {
    throw new Error(`"${rawAction}" requiere especificar el objetivo (${targetKeys.slice(0, 3).join('/')}).`);
  }
  const withinRaw = pickField(arg, ['dentro_de', 'en_fila', 'within', 'inside']);
  const nthRaw = pickField(arg, ['indice', 'posicion', 'nth', 'index']);
  const nth =
    nthRaw !== undefined && nthRaw !== null
      ? Number(nthRaw)
      : undefined;
  if (nth !== undefined && (Number.isNaN(nth) || nth < 1)) {
    throw new Error(`"${rawAction}.indice" (o "nth") debe ser un numero entero >= 1 (1 = primero).`);
  }
  return {
    target: asString(targetRaw, `${rawAction}.objetivo`),
    within: withinRaw !== undefined && withinRaw !== null ? asString(withinRaw, `${rawAction}.dentro_de`) : undefined,
    nth,
  };
}

type ActionScope = Page | FrameLocator | Locator;

/**
 * Resuelve un contenedor de alcance (`dentro_de` / `within`):
 * si es selector CSS lo usa directo; si es texto humano busca una fila (`tr`),
 * item de lista (`li`), tarjeta (`article`/`section`) o `div` que contenga ese texto.
 */
function resolveScope(root: Page | FrameLocator, within?: string): ActionScope {
  if (!within) return root;
  if (isExplicitSelector(within)) {
    return root.locator(within).first();
  }
  return root
    .locator('tr, li, article, section, [role="row"], [role="listitem"], div')
    .filter({ hasText: within })
    .last();
}

/**
 * Resuelve un objetivo escrito en lenguaje humano ("Entrar", "Email", "Acepto")
 * con soporte opcional para `dentro_de` (scoping), `en_iframe` e `indice` (1-based).
 */
function resolveTarget(
  root: Page | FrameLocator,
  spec: TargetSpec | string,
  kind: 'click' | 'input' | 'check' | 'any'
): Locator {
  const { target, within, nth } = typeof spec === 'string' ? { target: spec } : spec;
  const scope = resolveScope(root, within);

  let base: Locator;
  if (isExplicitSelector(target)) {
    base = scope.locator(target);
  } else {
    switch (kind) {
      case 'click':
        base = scope
          .getByRole('button', { name: target })
          .or(scope.getByRole('link', { name: target }))
          .or(scope.getByLabel(target))
          .or(scope.getByText(target));
        break;
      case 'input':
        base = scope
          .getByLabel(target)
          .or(scope.getByPlaceholder(target))
          .or(scope.getByRole('textbox', { name: target }))
          .or(scope.getByRole('combobox', { name: target }));
        break;
      case 'check':
        base = scope
          .getByLabel(target)
          .or(scope.getByRole('checkbox', { name: target }))
          .or(scope.getByRole('radio', { name: target }));
        break;
      case 'any':
        base = scope
          .getByLabel(target)
          .or(scope.getByPlaceholder(target))
          .or(scope.getByRole('button', { name: target }))
          .or(scope.getByRole('link', { name: target }))
          .or(scope.getByText(target));
        break;
    }
  }

  return nth !== undefined ? base.nth(nth - 1) : base.first();
}

function normalizeActionName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s-]+/g, '_');
}

function formatStepLabel(action: string, arg: YamlValue): string {
  if (typeof arg === 'string' || typeof arg === 'number' || typeof arg === 'boolean') {
    return `${action}: ${arg}`;
  }
  const json = JSON.stringify(arg);
  return `${action}: ${json.length > 100 ? json.slice(0, 97) + '...' : json}`;
}

const NON_VISUAL_ACTIONS = new Set([
  'mock_html',
  'mock_json',
  'definir',
  'set',
  'variable',
  'aceptar_alerta',
  'accept_dialog',
  'cancelar_alerta',
  'dismiss_dialog',
  'captura',
  'foto',
  'screenshot',
  'llamar',
  'call',
  'ejecutar',
  'incluir',
  'include',
  'run',
  'si_existe',
  'if_visible',
  'si_visible',
  'en_iframe',
  'in_iframe',
  'en_nueva_pestana',
  'on_new_tab',
  'en_popup',
]);

async function executeSteps(
  page: Page,
  steps: RawStep[],
  ctx: FlowRuntimeContext,
  testInfo: TestInfo,
  stepCounter: { count: number },
  frame?: FrameLocator
): Promise<void> {
  for (const step of steps) {
    await executeStep(page, step, ctx, testInfo, stepCounter, frame);
  }
}

async function executeStep(
  page: Page,
  rawStep: RawStep,
  ctx: FlowRuntimeContext,
  testInfo: TestInfo,
  stepCounter: { count: number },
  frame?: FrameLocator
): Promise<void> {
  const keys = Object.keys(rawStep);
  if (keys.length === 0) return;

  const root: Page | FrameLocator = frame ?? page;
  const rawAction = keys[0];
  const action = normalizeActionName(rawAction);
  const arg = interpolateValue(rawStep[rawAction], ctx.vars);

  await test.step(formatStepLabel(rawAction, arg), async () => {
    switch (action) {
      // --- Control de flujo (condicionales, iframes y pestanas) ---
      case 'si_existe':
      case 'if_visible':
      case 'si_visible': {
        if (!isObject(arg)) {
          throw new Error(
            `"${rawAction}" requiere un objeto como { elemento: "Aceptar cookies", entonces: [ ... ] }.`
          );
        }
        const spec = extractTargetSpec(arg, rawAction, ['elemento', 'texto', 'en', 'target', 'text', 'selector']);
        const timeoutRaw = pickField(arg, ['timeout', 'tiempo', 'timeout_ms']);
        const timeout = typeof timeoutRaw === 'number' ? timeoutRaw : 2_000;
        const thenRaw = pickField(arg, ['entonces', 'pasos', 'then', 'steps']);
        const elseRaw = pickField(arg, ['sino', 'si_no', 'else']);

        const loc = resolveTarget(root, spec, 'any');
        const visible = await loc
          .waitFor({ state: 'visible', timeout })
          .then(() => true)
          .catch(() => false);

        if (visible && thenRaw !== undefined) {
          const thenSteps = parseStepsArray(thenRaw, `${rawAction}.entonces`);
          await executeSteps(page, thenSteps, ctx, testInfo, stepCounter, frame);
        } else if (!visible && elseRaw !== undefined) {
          const elseSteps = parseStepsArray(elseRaw, `${rawAction}.sino`);
          await executeSteps(page, elseSteps, ctx, testInfo, stepCounter, frame);
        }
        return;
      }

      case 'en_iframe':
      case 'in_iframe': {
        if (!isObject(arg)) {
          throw new Error(
            `"${rawAction}" requiere { selector: "#mi-iframe", pasos: [ ... ] }.`
          );
        }
        const selRaw = pickField(arg, ['selector', 'iframe', 'frame', 'en', 'target']);
        const stepsRaw = pickField(arg, ['pasos', 'steps']);
        if (selRaw === undefined || stepsRaw === undefined) {
          throw new Error(`"${rawAction}" requiere "selector" y "pasos" (o "steps").`);
        }
        const selector = asString(selRaw, `${rawAction}.selector`);
        const nestedSteps = parseStepsArray(stepsRaw, `${rawAction}.pasos`);
        const nestedFrame = root.frameLocator(selector);
        await executeSteps(page, nestedSteps, ctx, testInfo, stepCounter, nestedFrame);
        return;
      }

      case 'en_nueva_pestana':
      case 'on_new_tab':
      case 'en_popup': {
        if (!isObject(arg)) {
          throw new Error(
            `"${rawAction}" requiere { al_hacer_click: "Ver factura", pasos: [ ... ] }.`
          );
        }
        const clickRaw = pickField(arg, ['al_hacer_click', 'click', 'on_click', 'trigger']);
        const stepsRaw = pickField(arg, ['pasos', 'steps']);
        const closeAfter = pickField(arg, ['cerrar', 'close']) !== false;
        if (clickRaw === undefined || stepsRaw === undefined) {
          throw new Error(`"${rawAction}" requiere "al_hacer_click" (o "on_click") y "pasos" (o "steps").`);
        }
        const clickSpec = extractTargetSpec(clickRaw, `${rawAction}.al_hacer_click`);
        const popupSteps = parseStepsArray(stepsRaw, `${rawAction}.pasos`);

        const [popup] = await Promise.all([
          page.context().waitForEvent('page'),
          resolveTarget(root, clickSpec, 'click').click(),
        ]);
        await popup.waitForLoadState('domcontentloaded');
        try {
          await executeSteps(popup, popupSteps, ctx, testInfo, stepCounter);
        } finally {
          if (closeAfter && !popup.isClosed()) {
            await popup.close();
          }
        }
        return;
      }
      // --- Flujo y reutilizacion ---
      case 'llamar':
      case 'call':
      case 'ejecutar': {
        if (ctx.callDepth >= MAX_CALL_DEPTH) {
          throw new Error(
            `Se alcanzo el limite de recursion (${MAX_CALL_DEPTH}) en "${rawAction}". Revisa ciclos entre funciones.`
          );
        }
        let fnName: string;
        let callVars: Record<string, string> = {};
        if (isObject(arg)) {
          const nameRaw = pickField(arg, ['funcion', 'bloque', 'nombre', 'fn', 'function', 'block', 'name']);
          if (nameRaw === undefined) {
            throw new Error(`"${rawAction}" requiere "funcion" (o "fn"/"bloque").`);
          }
          fnName = asString(nameRaw, `${rawAction}.funcion`);
          callVars = normalizeVars(pickField(arg, ['con', 'params', 'with', 'args', 'variables', 'vars']));
        } else {
          fnName = asString(arg, rawAction);
        }

        const fnSteps = ctx.functions[fnName];
        if (!fnSteps) {
          const available = Object.keys(ctx.functions);
          throw new Error(
            `Funcion "${fnName}" no encontrada en ${ctx.currentFile}. ` +
              (available.length > 0
                ? `Disponibles: ${available.join(', ')}.`
                : 'No hay funciones definidas ni importadas en este archivo.')
          );
        }

        const childCtx: FlowRuntimeContext = {
          ...ctx,
          vars: { ...ctx.vars, ...callVars },
          callDepth: ctx.callDepth + 1,
        };
        await executeSteps(page, fnSteps, childCtx, testInfo, stepCounter, frame);
        // Propagar variables guardadas durante la funcion (sin pisar parametros locales)
        for (const [k, v] of Object.entries(childCtx.vars)) {
          if (!Object.prototype.hasOwnProperty.call(callVars, k)) {
            ctx.vars[k] = v;
          }
        }
        return;
      }

      case 'incluir':
      case 'include':
      case 'run': {
        if (ctx.callDepth >= MAX_CALL_DEPTH) {
          throw new Error(
            `Se alcanzo el limite de recursion (${MAX_CALL_DEPTH}) en "${rawAction}". Revisa ciclos entre archivos.`
          );
        }
        let relFile: string;
        let callVars: Record<string, string> = {};
        if (isObject(arg)) {
          const fileRaw = pickField(arg, ['archivo', 'flujo', 'file', 'flow', 'path']);
          if (fileRaw === undefined) {
            throw new Error(`"${rawAction}" requiere "archivo" (o "file").`);
          }
          relFile = asString(fileRaw, `${rawAction}.archivo`);
          callVars = normalizeVars(pickField(arg, ['con', 'params', 'with', 'args', 'variables', 'vars']));
        } else {
          relFile = asString(arg, rawAction);
        }

        const targetPath = path.resolve(path.dirname(ctx.currentFile), relFile);
        const doc = loadFlowDocument(targetPath);
        if (doc.tests.length === 0) {
          throw new Error(`El archivo incluido ${relFile} no contiene "pasos"/"steps" ejecutables.`);
        }

        const childCtx: FlowRuntimeContext = {
          vars: { ...ctx.vars, ...doc.vars, ...callVars },
          currentFile: targetPath,
          functions: { ...ctx.functions, ...doc.functions },
          callDepth: ctx.callDepth + 1,
        };
        for (const tc of doc.tests) {
          await executeSteps(page, tc.steps, childCtx, testInfo, stepCounter, frame);
        }
        for (const [k, v] of Object.entries(childCtx.vars)) {
          if (!Object.prototype.hasOwnProperty.call(callVars, k)) {
            ctx.vars[k] = v;
          }
        }
        return;
      }

      case 'definir':
      case 'set':
      case 'variable': {
        if (!isObject(arg)) {
          throw new Error(`"${rawAction}" requiere un objeto { nombre: "mi_var", valor: "..." } o { mi_var: "..." }.`);
        }
        const nameRaw = pickField(arg, ['nombre', 'name', 'clave', 'key']);
        const valRaw = pickField(arg, ['valor', 'value']);
        if (nameRaw !== undefined && valRaw !== undefined) {
          ctx.vars[asString(nameRaw, `${rawAction}.nombre`)] = asString(valRaw, `${rawAction}.valor`);
        } else {
          for (const [k, v] of Object.entries(arg)) {
            ctx.vars[k] = v === null ? '' : String(v);
          }
        }
        return;
      }

      // --- Navegacion ---
      case 'ir_a':
      case 'visitar':
      case 'abrir':
      case 'visit':
      case 'goto':
      case 'open': {
        const url = asString(arg, rawAction);
        await page.goto(url, { waitUntil: 'domcontentloaded' });
        return;
      }

      case 'recargar':
      case 'reload': {
        await page.reload({ waitUntil: 'domcontentloaded' });
        return;
      }

      case 'volver':
      case 'atras':
      case 'go_back':
      case 'back': {
        await page.goBack({ waitUntil: 'domcontentloaded' });
        return;
      }

      // --- Interaccion ---
      case 'click':
      case 'hacer_click':
      case 'pulsar':
      case 'presionar_boton': {
        const spec = extractTargetSpec(arg, rawAction);
        await resolveTarget(root, spec, 'click').click();
        return;
      }

      case 'doble_click':
      case 'double_click':
      case 'dblclick': {
        const spec = extractTargetSpec(arg, rawAction);
        await resolveTarget(root, spec, 'click').dblclick();
        return;
      }

      case 'pasar_mouse':
      case 'hover': {
        const spec = extractTargetSpec(arg, rawAction);
        await resolveTarget(root, spec, 'any').hover();
        return;
      }

      case 'scroll_a':
      case 'bajar_hasta':
      case 'scroll_to': {
        const spec = extractTargetSpec(arg, rawAction);
        await resolveTarget(root, spec, 'any').scrollIntoViewIfNeeded();
        return;
      }

      case 'escribir':
      case 'llenar':
      case 'ingresar':
      case 'type':
      case 'fill': {
        if (!isObject(arg)) {
          throw new Error(
            `"${rawAction}" requiere un objeto como { en: "Email", texto: "ana@test.com" } (o { in: "Email", text: "..." }).`
          );
        }
        const spec = extractTargetSpec(arg, rawAction);
        const textRaw = pickField(arg, ['texto', 'valor', 'text', 'value']);
        if (textRaw === undefined) {
          throw new Error(`"${rawAction}" requiere "texto" (o "text"/"value").`);
        }
        await resolveTarget(root, spec, 'input').fill(asString(textRaw, `${rawAction}.texto`));
        return;
      }

      case 'limpiar':
      case 'clear': {
        const spec = extractTargetSpec(arg, rawAction);
        await resolveTarget(root, spec, 'input').clear();
        return;
      }

      case 'presionar':
      case 'tecla':
      case 'press':
      case 'key': {
        if (isObject(arg)) {
          const targetRaw = pickField(arg, ['en', 'in', 'target', 'selector']);
          const keyRaw = pickField(arg, ['tecla', 'key']);
          if (keyRaw === undefined) {
            throw new Error(`"${rawAction}" requiere "tecla" (o "key").`);
          }
          const key = asString(keyRaw, `${rawAction}.tecla`);
          if (targetRaw !== undefined) {
            const spec = extractTargetSpec(arg, rawAction);
            await resolveTarget(root, spec, 'input').press(key);
          } else {
            await page.keyboard.press(key);
          }
        } else {
          await page.keyboard.press(asString(arg, rawAction));
        }
        return;
      }

      case 'seleccionar':
      case 'elegir':
      case 'select': {
        if (!isObject(arg)) {
          throw new Error(
            `"${rawAction}" requiere un objeto como { en: "Pais", opcion: "Argentina" } (o { in: "Country", option: "..." }).`
          );
        }
        const spec = extractTargetSpec(arg, rawAction);
        const optRaw = pickField(arg, ['opcion', 'valor', 'option', 'value']);
        if (optRaw === undefined) {
          throw new Error(`"${rawAction}" requiere "opcion" (o "option"/"value").`);
        }
        const locator = resolveTarget(root, spec, 'input');
        const val = asString(optRaw, `${rawAction}.opcion`);
        await locator.selectOption({ label: val }).catch(() => locator.selectOption(val));
        return;
      }

      case 'marcar':
      case 'check': {
        const spec = extractTargetSpec(arg, rawAction);
        await resolveTarget(root, spec, 'check').check();
        return;
      }

      case 'desmarcar':
      case 'uncheck': {
        const spec = extractTargetSpec(arg, rawAction);
        await resolveTarget(root, spec, 'check').uncheck();
        return;
      }

      case 'subir_archivo':
      case 'upload': {
        if (!isObject(arg)) {
          throw new Error(`"${rawAction}" requiere { en: "Foto", archivo: "./imagen.png" }.`);
        }
        const spec = extractTargetSpec(arg, rawAction);
        const fileRaw = pickField(arg, ['archivo', 'file', 'path']);
        if (fileRaw === undefined) {
          throw new Error(`"${rawAction}" requiere "archivo" (o "file").`);
        }
        const resolvedFile = path.resolve(path.dirname(ctx.currentFile), asString(fileRaw, `${rawAction}.archivo`));
        await resolveTarget(root, spec, 'input').setInputFiles(resolvedFile);
        return;
      }

      case 'aceptar_alerta':
      case 'accept_dialog': {
        const promptText =
          typeof arg === 'string' && arg.length > 0 && arg !== 'true' ? arg : undefined;
        page.once('dialog', async (dialog) => {
          await dialog.accept(promptText);
        });
        return;
      }

      case 'cancelar_alerta':
      case 'dismiss_dialog': {
        page.once('dialog', async (dialog) => {
          await dialog.dismiss();
        });
        return;
      }

      // --- Lectura a variables ---
      case 'guardar_texto':
      case 'save_text': {
        if (!isObject(arg)) {
          throw new Error(`"${rawAction}" requiere { de: "#codigo", en: "mi_variable" } (o { from: "...", as: "..." }).`);
        }
        const spec = extractTargetSpec(arg, rawAction, ['de', 'from', 'elemento', 'target', 'selector']);
        const varRaw = pickField(arg, ['en', 'como', 'variable', 'as', 'var', 'to']);
        if (varRaw === undefined) {
          throw new Error(`"${rawAction}" requiere "en" (o "as"/"variable") con el nombre de la variable.`);
        }
        const text = (await resolveTarget(root, spec, 'any').textContent()) ?? '';
        ctx.vars[asString(varRaw, `${rawAction}.en`)] = text.trim();
        return;
      }

      case 'guardar_valor':
      case 'save_value': {
        if (!isObject(arg)) {
          throw new Error(`"${rawAction}" requiere { de: "Email", en: "mi_variable" } (o { from: "...", as: "..." }).`);
        }
        const spec = extractTargetSpec(arg, rawAction, ['de', 'from', 'elemento', 'target', 'selector']);
        const varRaw = pickField(arg, ['en', 'como', 'variable', 'as', 'var', 'to']);
        if (varRaw === undefined) {
          throw new Error(`"${rawAction}" requiere "en" (o "as"/"variable") con el nombre de la variable.`);
        }
        const value = await resolveTarget(root, spec, 'input').inputValue();
        ctx.vars[asString(varRaw, `${rawAction}.en`)] = value;
        return;
      }

      // --- Esperas ---
      case 'esperar':
      case 'wait':
      case 'sleep': {
        const ms = typeof arg === 'number' ? arg : Number(asString(arg, rawAction));
        if (Number.isNaN(ms) || ms < 0) {
          throw new Error(`"${rawAction}" requiere un numero de milisegundos (ej. 500).`);
        }
        await page.waitForTimeout(ms);
        return;
      }

      case 'esperar_elemento':
      case 'wait_for':
      case 'wait_visible': {
        if (isObject(arg)) {
          const spec = extractTargetSpec(arg, rawAction, ['elemento', 'texto', 'en', 'target', 'text', 'selector']);
          const timeoutRaw = pickField(arg, ['timeout', 'tiempo', 'timeout_ms']);
          const timeout = typeof timeoutRaw === 'number' ? timeoutRaw : 15_000;
          await resolveTarget(root, spec, 'any').waitFor({ state: 'visible', timeout });
        } else {
          await resolveTarget(root, asString(arg, rawAction), 'any').waitFor({
            state: 'visible',
            timeout: 15_000,
          });
        }
        return;
      }

      case 'esperar_respuesta':
      case 'wait_response': {
        let urlPattern: string;
        let expectedStatus: number | undefined;
        let timeout = 15_000;
        if (isObject(arg)) {
          const urlRaw = pickField(arg, ['url', 'ruta', 'pattern']);
          if (urlRaw === undefined) {
            throw new Error(`"${rawAction}" requiere "url".`);
          }
          urlPattern = asString(urlRaw, `${rawAction}.url`);
          const stRaw = pickField(arg, ['estado', 'status']);
          if (stRaw !== undefined && stRaw !== null) expectedStatus = Number(stRaw);
          const tRaw = pickField(arg, ['timeout', 'tiempo']);
          if (typeof tRaw === 'number') timeout = tRaw;
        } else {
          urlPattern = asString(arg, rawAction);
        }
        await page.waitForResponse(
          (res) =>
            res.url().includes(urlPattern) &&
            (expectedStatus === undefined || res.status() === expectedStatus),
          { timeout }
        );
        return;
      }

      // --- Verificaciones ---
      case 'ver_texto':
      case 'verificar_texto':
      case 'expect_text':
      case 'see':
      case 'should_see': {
        if (isObject(arg)) {
          const targetRaw = pickField(arg, ['en', 'in', 'target', 'selector']);
          const textRaw = pickField(arg, ['texto', 'text', 'valor', 'value']);
          const withinRaw = pickField(arg, ['dentro_de', 'en_fila', 'within', 'inside']);
          if (textRaw === undefined) {
            throw new Error(`"${rawAction}" requiere "texto" (o "text").`);
          }
          const text = asString(textRaw, `${rawAction}.texto`);
          if (targetRaw !== undefined) {
            const spec = extractTargetSpec(arg, rawAction);
            await expect(resolveTarget(root, spec, 'any')).toContainText(text);
          } else {
            const scope = resolveScope(
              root,
              withinRaw !== undefined && withinRaw !== null ? asString(withinRaw, `${rawAction}.dentro_de`) : undefined
            );
            await expect(scope.getByText(text).first()).toBeVisible();
          }
        } else {
          const text = asString(arg, rawAction);
          await expect(root.getByText(text).first()).toBeVisible();
        }
        return;
      }

      case 'no_ver_texto':
      case 'expect_no_text':
      case 'not_see':
      case 'should_not_see': {
        const text = asString(arg, rawAction);
        await expect(root.getByText(text)).toHaveCount(0);
        return;
      }

      case 'ver_valor':
      case 'verificar_valor':
      case 'expect_value': {
        if (!isObject(arg)) {
          throw new Error(`"${rawAction}" requiere { en: "Email", valor: "ana@test.com" }.`);
        }
        const spec = extractTargetSpec(arg, rawAction);
        const valRaw = pickField(arg, ['valor', 'texto', 'value', 'text']);
        if (valRaw === undefined) {
          throw new Error(`"${rawAction}" requiere "valor" (o "value").`);
        }
        await expect(resolveTarget(root, spec, 'input')).toHaveValue(asString(valRaw, `${rawAction}.valor`));
        return;
      }

      case 'ver_titulo':
      case 'verificar_titulo':
      case 'expect_title': {
        const title = asString(arg, rawAction);
        const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        await expect(page).toHaveTitle(new RegExp(escaped));
        return;
      }

      case 'ver_url':
      case 'verificar_url':
      case 'expect_url': {
        const fragment = asString(arg, rawAction);
        const escaped = fragment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        await expect(page).toHaveURL(new RegExp(escaped));
        return;
      }

      case 'ver_elemento':
      case 'verificar_elemento':
      case 'expect_visible': {
        const spec = extractTargetSpec(arg, rawAction);
        await expect(resolveTarget(root, spec, 'any')).toBeVisible();
        return;
      }

      case 'no_ver_elemento':
      case 'no_ver':
      case 'expect_hidden': {
        const spec = extractTargetSpec(arg, rawAction);
        await expect(resolveTarget(root, spec, 'any')).toBeHidden();
        return;
      }

      case 'ver_habilitado':
      case 'expect_enabled': {
        const spec = extractTargetSpec(arg, rawAction);
        await expect(resolveTarget(root, spec, 'any')).toBeEnabled();
        return;
      }

      case 'ver_deshabilitado':
      case 'expect_disabled': {
        const spec = extractTargetSpec(arg, rawAction);
        await expect(resolveTarget(root, spec, 'any')).toBeDisabled();
        return;
      }

      // --- API y Mocks ---
      case 'api_get':
      case 'api_post':
      case 'api_put':
      case 'api_delete': {
        const method = action.replace('api_', '').toUpperCase();
        let url: string;
        let body: YamlValue | undefined;
        let headers: Record<string, string> | undefined;
        let expectedStatus: number | undefined;
        let saveAs: string | undefined;

        if (isObject(arg)) {
          const urlRaw = pickField(arg, ['url', 'ruta']);
          if (urlRaw === undefined) throw new Error(`"${rawAction}" requiere "url".`);
          url = asString(urlRaw, `${rawAction}.url`);
          body = pickField(arg, ['datos', 'cuerpo', 'body', 'data', 'json']);
          const headersRaw = pickField(arg, ['headers', 'cabeceras']);
          if (isObject(headersRaw)) headers = normalizeVars(headersRaw);
          const stRaw = pickField(arg, ['estado', 'status']);
          if (stRaw !== undefined && stRaw !== null) expectedStatus = Number(stRaw);
          const saveRaw = pickField(arg, ['guardar_en', 'save_as', 'en']);
          if (saveRaw !== undefined && saveRaw !== null) saveAs = asString(saveRaw, `${rawAction}.guardar_en`);
        } else {
          url = asString(arg, rawAction);
        }

        const response = await page.request.fetch(url, {
          method,
          headers,
          data: body,
        });

        if (expectedStatus !== undefined) {
          expect(response.status()).toBe(expectedStatus);
        } else {
          expect(response.ok()).toBeTruthy();
        }

        if (saveAs) {
          ctx.vars[saveAs] = await response.text();
        }
        return;
      }

      case 'mock_html': {
        if (!isObject(arg)) {
          throw new Error(`"mock_html" requiere { url: "**/ruta", html: "<h1>Hola</h1>" }.`);
        }
        const urlRaw = pickField(arg, ['url', 'ruta', 'pattern']);
        const htmlRaw = pickField(arg, ['html', 'contenido', 'body']);
        if (urlRaw === undefined || htmlRaw === undefined) {
          throw new Error(`"mock_html" requiere "url" y "html".`);
        }
        const url = asString(urlRaw, 'mock_html.url');
        const html = asString(htmlRaw, 'mock_html.html');
        await page.route(url, async (route) => {
          await route.fulfill({
            status: 200,
            contentType: 'text/html; charset=utf-8',
            body: html,
          });
        });
        return;
      }

      case 'mock_json': {
        if (!isObject(arg)) {
          throw new Error(`"mock_json" requiere { url: "**/api/...", datos: { ... } }.`);
        }
        const urlRaw = pickField(arg, ['url', 'ruta', 'pattern']);
        const dataRaw = pickField(arg, ['datos', 'json', 'data', 'body']);
        const statusRaw = pickField(arg, ['estado', 'status']);
        if (urlRaw === undefined || dataRaw === undefined) {
          throw new Error(`"mock_json" requiere "url" y "datos" (o "json"/"data").`);
        }
        const url = asString(urlRaw, 'mock_json.url');
        const status = statusRaw !== undefined && statusRaw !== null ? Number(statusRaw) : 200;
        const body = JSON.stringify(dataRaw);
        await page.route(url, async (route) => {
          await route.fulfill({
            status,
            contentType: 'application/json; charset=utf-8',
            body,
          });
        });
        return;
      }

      // --- Utilidades y visual regression ---
      case 'captura':
      case 'foto':
      case 'screenshot': {
        const file = asString(arg, rawAction);
        const outPath = path.isAbsolute(file) ? file : path.resolve(process.cwd(), file);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        await page.screenshot({ path: outPath, fullPage: true });
        await testInfo.attach(path.basename(outPath), { path: outPath, contentType: 'image/png' });
        return;
      }

      case 'comparar_captura':
      case 'expect_screenshot':
      case 'match_screenshot': {
        if (isObject(arg)) {
          const nameRaw = pickField(arg, ['nombre', 'archivo', 'name', 'file']);
          const targetRaw = pickField(arg, ['en', 'elemento', 'target', 'selector']);
          const ratioRaw = pickField(arg, ['tolerancia', 'max_diff_ratio', 'tolerance']);
          const opts: { maxDiffPixelRatio?: number; fullPage?: boolean } = {};
          if (ratioRaw !== undefined && ratioRaw !== null) {
            opts.maxDiffPixelRatio = Number(ratioRaw);
          }
          const name = nameRaw !== undefined ? asString(nameRaw, `${rawAction}.nombre`) : undefined;
          if (targetRaw !== undefined) {
            const spec = extractTargetSpec(arg, rawAction);
            if (name) {
              await expect(resolveTarget(root, spec, 'any')).toHaveScreenshot(name, opts);
            } else {
              await expect(resolveTarget(root, spec, 'any')).toHaveScreenshot(opts);
            }
          } else {
            opts.fullPage = true;
            if (name) {
              await expect(page).toHaveScreenshot(name, opts);
            } else {
              await expect(page).toHaveScreenshot(opts);
            }
          }
        } else {
          const name = asString(arg, rawAction);
          await expect(page).toHaveScreenshot(name, { fullPage: true });
        }
        return;
      }

      default:
        throw new Error(
          `Accion desconocida "${rawAction}" en flujo YAML. ` +
            `Revisa los comandos soportados (ir_a/visit, click, escribir/type, seleccionar/select, ` +
            `marcar/check, llamar/call, incluir/include, definir/set, guardar_texto/save_text, ` +
            `ver_texto/expect_text, ver_valor/expect_value, api_get/api_post, mock_html, mock_json, etc.).`
        );
    }
  });

  if (process.env.PLAYPRESS_SCREENSHOTS === 'every-step' && !NON_VISUAL_ACTIONS.has(action)) {
    stepCounter.count++;
    const safeAction = action.replace(/[^a-z0-9_-]/gi, '_');
    const fileName = `step-${String(stepCounter.count).padStart(2, '0')}-${safeAction}.png`;
    const shotPath = testInfo.outputPath(fileName);
    await page.screenshot({ path: shotPath, fullPage: true });
    await testInfo.attach(`${String(stepCounter.count).padStart(2, '0')} · ${formatStepLabel(rawAction, arg)}`, {
      path: shotPath,
      contentType: 'image/png',
    });
  }
}

export interface CompiledFlowTestEntry {
  title: string;
  suite?: string;
  options: { tag?: string[] };
  initialVars: Record<string, string>;
  absPath: string;
  functions: Record<string, RawStep[]>;
  beforeEach: RawStep[];
  afterEach: RawStep[];
  steps: RawStep[];
}

/** Construye la lista plana de casos (ya expandiendo `datos` y `etiquetas`). */
export function buildFlowTestEntries(yamlPath: string): CompiledFlowTestEntry[] {
  const absPath = path.resolve(yamlPath);
  const doc = loadFlowDocument(absPath);
  if (doc.libraryOnly || doc.tests.length === 0) return [];

  const entries: CompiledFlowTestEntry[] = [];
  for (const tc of doc.tests) {
    const mergedTags = Array.from(new Set([...doc.tags, ...tc.tags]));
    const options = mergedTags.length > 0 ? { tag: mergedTags } : {};
    const rows = tc.dataRows && tc.dataRows.length > 0 ? tc.dataRows : [{}];

    for (let i = 0; i < rows.length; i++) {
      const rowVars = rows[i];
      const initialVars = { ...doc.vars, ...tc.vars, ...rowVars };
      const interpolatedTitle = interpolateString(tc.name, initialVars);
      const finalTitle =
        rows.length > 1 && interpolatedTitle === tc.name
          ? `${tc.name} [caso #${i + 1}]`
          : interpolatedTitle;

      entries.push({
        title: finalTitle,
        suite: doc.suite,
        options,
        initialVars,
        absPath,
        functions: { ...doc.functions },
        beforeEach: doc.beforeEach,
        afterEach: doc.afterEach,
        steps: tc.steps,
      });
    }
  }
  return entries;
}

/** Ejecuta un caso compilado (usado por los wrappers `.flow.spec.ts` y por `defineFlowTests`). */
export async function runFlowTestEntry(
  entry: CompiledFlowTestEntry,
  page: Page,
  testInfo: TestInfo
): Promise<void> {
  const ctx: FlowRuntimeContext = {
    vars: { ...entry.initialVars },
    currentFile: entry.absPath,
    functions: { ...entry.functions },
    callDepth: 0,
  };
  const stepCounter = { count: 0 };

  if (entry.beforeEach.length > 0) {
    await executeSteps(page, entry.beforeEach, ctx, testInfo, stepCounter);
  }

  try {
    await executeSteps(page, entry.steps, ctx, testInfo, stepCounter);
  } finally {
    if (entry.afterEach.length > 0) {
      await executeSteps(page, entry.afterEach, ctx, testInfo, stepCounter);
    }
  }
}

/**
 * Registra todos los tests definidos en un archivo `.flow.yaml` usando el
 * `test` de Playpress (con determinismo, hooks, funciones, variables, tags y datos).
 */
export function defineFlowTests(yamlPath: string): void {
  const entries = buildFlowTestEntries(yamlPath);
  if (entries.length === 0) return;

  const suite = entries[0].suite;
  const registerAll = () => {
    for (const entry of entries) {
      test(entry.title, entry.options, async ({ page, determinism: _determinism }, testInfo) => {
        await runFlowTestEntry(entry, page, testInfo);
      });
    }
  };

  if (suite) {
    test.describe(suite, registerAll);
  } else {
    registerAll();
  }
}
