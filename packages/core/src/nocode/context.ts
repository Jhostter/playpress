import crypto from 'node:crypto';
import type { YamlValue } from './yamlParser';

export interface FlowRuntimeContext {
  vars: Record<string, string>;
  /** Ruta absoluta del archivo YAML actual (para resolver `incluir` y `subir_archivo`). */
  currentFile: string;
  /** Funciones/bloques reutilizables definidos en el archivo actual. */
  functions: Record<string, Record<string, YamlValue>[]>;
  /** Profundidad de recursion para evitar ciclos infinitos en `llamar`/`incluir`. */
  callDepth: number;
}

function resolveBuiltinVar(name: string): string | undefined {
  if (name.startsWith('env.')) {
    const envKey = name.slice(4);
    return process.env[envKey] ?? '';
  }

  switch (name) {
    case 'timestamp':
    case 'ahora':
      return String(Date.now());
    case 'uuid':
      return crypto.randomUUID();
    case 'email_aleatorio':
    case 'random_email':
      return `user_${Date.now()}_${Math.floor(Math.random() * 10_000)}@test.local`;
    case 'numero_aleatorio':
    case 'random_number':
      return String(Math.floor(1000 + Math.random() * 9000));
    default:
      return undefined;
  }
}

/**
 * Reemplaza expresiones `{{variable}}`, `{{env.CLAVE}}`, `{{email_aleatorio}}`, etc.
 * dentro de un string. Si una variable no existe, deja el placeholder intacto
 * para que sea obvio en el mensaje de error o reporte.
 */
export function interpolateString(input: string, vars: Record<string, string>): string {
  return input.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (match, rawKey: string) => {
    const key = rawKey.trim();
    if (Object.prototype.hasOwnProperty.call(vars, key)) {
      return vars[key];
    }
    const builtin = resolveBuiltinVar(key);
    if (builtin !== undefined) {
      return builtin;
    }
    return match;
  });
}

/** Aplica interpolacion `{{...}}` recursivamente a cualquier valor YAML. */
export function interpolateValue(value: YamlValue, vars: Record<string, string>): YamlValue {
  if (typeof value === 'string') {
    return interpolateString(value, vars);
  }
  if (Array.isArray(value)) {
    return value.map((item) => interpolateValue(item, vars));
  }
  if (typeof value === 'object' && value !== null) {
    const out: Record<string, YamlValue> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = interpolateValue(v, vars);
    }
    return out;
  }
  return value;
}

export function normalizeVars(raw: YamlValue | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    out[k] = v === null ? '' : String(v);
  }
  return out;
}
