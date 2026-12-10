import fs from 'node:fs';
import path from 'node:path';
import { loadFlowDocument, KNOWN_FLOW_ACTIONS, type RawStep } from './runner';
import type { YamlValue } from './yamlParser';

export interface ValidationIssue {
  file: string;
  message: string;
}

export interface ValidationResult {
  filesChecked: number;
  issues: ValidationIssue[];
}

const YAML_FLOW_OR_STEPS_RE = /\.(flow|steps)\.ya?ml$/i;

function walkYamlFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkYamlFiles(full));
    } else if (entry.isFile() && YAML_FLOW_OR_STEPS_RE.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function normalizeAction(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s-]+/g, '_');
}

function isObject(v: YamlValue | undefined): v is Record<string, YamlValue> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function validateStepsList(
  steps: RawStep[],
  file: string,
  context: string,
  availableFunctions: Set<string>,
  issues: ValidationIssue[]
): void {
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const keys = Object.keys(step);
    if (keys.length === 0) continue;
    const rawAction = keys[0];
    const action = normalizeAction(rawAction);
    const arg = step[rawAction];

    if (!KNOWN_FLOW_ACTIONS.has(action)) {
      issues.push({
        file,
        message: `[${context}, paso #${i + 1}] Accion desconocida "${rawAction}".`,
      });
      continue;
    }

    if (action === 'llamar' || action === 'call' || action === 'ejecutar') {
      const fnName = isObject(arg)
        ? String(arg.funcion ?? arg.bloque ?? arg.nombre ?? arg.fn ?? arg.function ?? arg.block ?? arg.name ?? '')
        : String(arg ?? '');
      if (!fnName) {
        issues.push({ file, message: `[${context}, paso #${i + 1}] "${rawAction}" no indica el nombre de la funcion.` });
      } else if (!fnName.includes('{{') && !availableFunctions.has(fnName)) {
        issues.push({
          file,
          message: `[${context}, paso #${i + 1}] La funcion "${fnName}" no esta definida ni importada.`,
        });
      }
    }

    if (action === 'incluir' || action === 'include' || action === 'run') {
      const rel = isObject(arg)
        ? String(arg.archivo ?? arg.flujo ?? arg.file ?? arg.flow ?? arg.path ?? '')
        : String(arg ?? '');
      if (!rel) {
        issues.push({ file, message: `[${context}, paso #${i + 1}] "${rawAction}" no indica el archivo a incluir.` });
      } else if (!rel.includes('{{')) {
        const target = path.resolve(path.dirname(file), rel);
        if (!fs.existsSync(target)) {
          issues.push({
            file,
            message: `[${context}, paso #${i + 1}] Archivo incluido no encontrado: "${rel}".`,
          });
        }
      }
    }

    if ((action === 'si_existe' || action === 'if_visible' || action === 'si_visible') && isObject(arg)) {
      const thenSteps = arg.entonces ?? arg.pasos ?? arg.then ?? arg.steps;
      const elseSteps = arg.sino ?? arg.si_no ?? arg.else;
      if (Array.isArray(thenSteps)) {
        validateStepsList(thenSteps as RawStep[], file, `${context}::${rawAction}.entonces`, availableFunctions, issues);
      }
      if (Array.isArray(elseSteps)) {
        validateStepsList(elseSteps as RawStep[], file, `${context}::${rawAction}.sino`, availableFunctions, issues);
      }
    }

    if (
      (action === 'en_iframe' ||
        action === 'in_iframe' ||
        action === 'en_nueva_pestana' ||
        action === 'on_new_tab' ||
        action === 'en_popup') &&
      isObject(arg)
    ) {
      const nested = arg.pasos ?? arg.steps;
      if (Array.isArray(nested)) {
        validateStepsList(nested as RawStep[], file, `${context}::${rawAction}`, availableFunctions, issues);
      }
    }
  }
}

/**
 * Valida estaticamente todos los archivos `*.flow.yaml` y `*.steps.yaml` de
 * `testDir` en milisegundos, sin lanzar ningun navegador.
 */
export function validateFlowsInDir(testDir: string): ValidationResult {
  const files = walkYamlFiles(testDir);
  const issues: ValidationIssue[] = [];

  for (const file of files) {
    try {
      const doc = loadFlowDocument(file);
      const fnNames = new Set(Object.keys(doc.functions));

      for (const [fnName, fnSteps] of Object.entries(doc.functions)) {
        validateStepsList(fnSteps, file, `funcion:${fnName}`, fnNames, issues);
      }
      validateStepsList(doc.beforeEach, file, 'antes', fnNames, issues);
      validateStepsList(doc.afterEach, file, 'despues', fnNames, issues);

      for (const tc of doc.tests) {
        validateStepsList(tc.steps, file, tc.name, fnNames, issues);
      }
    } catch (err) {
      issues.push({
        file,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return { filesChecked: files.length, issues };
}
