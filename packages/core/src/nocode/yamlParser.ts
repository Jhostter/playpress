/**
 * Parser ligero de YAML (cero dependencias) pensado especificamente para
 * archivos `.flow.yaml` de Playpress.
 *
 * Soporta:
 * - Comentarios (`# ...`) y lineas vacias
 * - Escalares: strings (comillas simples, dobles o sin comillas), numeros, booleanos, null
 * - Objetos en bloque (`clave: valor` anidado por indentacion)
 * - Listas en bloque (`- item`, `- clave: valor`, listas de objetos multilinea)
 * - Objetos y listas en linea (`{ en: "Email", texto: "a@b.com" }`, `[a, b]`)
 * - Strings multilinea con `|` (literal) y `>` (folded)
 */

export type YamlValue =
  | string
  | number
  | boolean
  | null
  | YamlValue[]
  | { [key: string]: YamlValue };

interface Line {
  num: number;
  indent: number;
  raw: string;
  text: string;
}

function stripInlineComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
    } else if (ch === '"' && !inSingle && line[i - 1] !== '\\') {
      inDouble = !inDouble;
    } else if (ch === '#' && !inSingle && !inDouble && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i).trimEnd();
    }
  }
  return line.trimEnd();
}

function splitTopLevel(input: string, sep: string): string[] {
  const parts: string[] = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  let depth = 0;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      current += ch;
    } else if (ch === '"' && !inSingle && input[i - 1] !== '\\') {
      inDouble = !inDouble;
      current += ch;
    } else if (!inSingle && !inDouble) {
      if (ch === '{' || ch === '[') {
        depth++;
        current += ch;
      } else if (ch === '}' || ch === ']') {
        depth--;
        current += ch;
      } else if (ch === sep && depth === 0) {
        parts.push(current);
        current = '';
      } else {
        current += ch;
      }
    } else {
      current += ch;
    }
  }
  if (current.trim().length > 0) parts.push(current);
  return parts;
}

function findKeyColon(text: string): number {
  let inSingle = false;
  let inDouble = false;
  let depth = 0;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
    } else if (ch === '"' && !inSingle && text[i - 1] !== '\\') {
      inDouble = !inDouble;
    } else if (!inSingle && !inDouble) {
      if (ch === '{' || ch === '[') depth++;
      else if (ch === '}' || ch === ']') depth--;
      else if (ch === ':' && depth === 0) {
        const next = text[i + 1];
        if (next === undefined || next === ' ' || next === '\t') {
          return i;
        }
      }
    }
  }
  return -1;
}

function unquote(val: string): string {
  if (val.startsWith('"') && val.endsWith('"') && val.length >= 2) {
    return val
      .slice(1, -1)
      .replace(/\\n/g, '\n')
      .replace(/\\t/g, '\t')
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\');
  }
  if (val.startsWith("'") && val.endsWith("'") && val.length >= 2) {
    return val.slice(1, -1).replace(/''/g, "'");
  }
  return val;
}

function parseScalar(raw: string, lineNum: number, filePath?: string): YamlValue {
  const val = raw.trim();
  if (val === '' || val === 'null' || val === '~') return null;
  if (val === 'true') return true;
  if (val === 'false') return false;

  if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
    return unquote(val);
  }

  if (val.startsWith('{') && val.endsWith('}')) {
    const inner = val.slice(1, -1).trim();
    const obj: Record<string, YamlValue> = {};
    if (inner.length === 0) return obj;
    for (const pair of splitTopLevel(inner, ',')) {
      const idx = findKeyColon(pair);
      if (idx === -1) {
        throw new Error(
          `Error de sintaxis YAML${filePath ? ` en ${filePath}` : ''} (linea ${lineNum}): se esperaba "clave: valor" dentro de { ... }, recibido "${pair.trim()}"`
        );
      }
      const key = unquote(pair.slice(0, idx).trim());
      const valueStr = pair.slice(idx + 1).trim();
      obj[key] = parseScalar(valueStr, lineNum, filePath);
    }
    return obj;
  }

  if (val.startsWith('[') && val.endsWith(']')) {
    const inner = val.slice(1, -1).trim();
    if (inner.length === 0) return [];
    return splitTopLevel(inner, ',').map((item) => parseScalar(item, lineNum, filePath));
  }

  if (/^-?\d+(\.\d+)?$/.test(val)) {
    return Number(val);
  }

  return val;
}

export function parseYaml(source: string, filePath?: string): YamlValue {
  const rawLines = source.replace(/\r\n/g, '\n').split('\n');
  const lines: Line[] = [];

  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i];
    const withoutComment = stripInlineComment(raw);
    const trimmed = withoutComment.trim();
    if (trimmed.length === 0) continue;
    const indent = raw.length - raw.trimStart().length;
    lines.push({ num: i + 1, indent, raw, text: trimmed });
  }

  if (lines.length === 0) return {};

  let pos = 0;

  function parseBlockString(parentIndent: number, style: '|' | '>'): string {
    const blockLines: { indent: number; raw: string }[] = [];
    const startLineIdx = lines[pos - 1].num; // 1-based line number of the `|` or `>` line
    let minIndent = Infinity;

    for (let rawIdx = startLineIdx; rawIdx < rawLines.length; rawIdx++) {
      const r = rawLines[rawIdx];
      if (r.trim().length === 0) {
        blockLines.push({ indent: -1, raw: '' });
        continue;
      }
      const ind = r.length - r.trimStart().length;
      if (ind <= parentIndent) break;
      if (ind < minIndent) minIndent = ind;
      blockLines.push({ indent: ind, raw: r });
    }

    // Avanzar `pos` mas alla de las lineas ya consumidas por el bloque multilinea.
    const lastRawLineNum = startLineIdx + blockLines.length;
    while (pos < lines.length && lines[pos].num <= lastRawLineNum) {
      pos++;
    }

    // Quitar lineas vacias finales.
    while (blockLines.length > 0 && blockLines[blockLines.length - 1].indent === -1) {
      blockLines.pop();
    }

    if (minIndent === Infinity) return '';
    const stripped = blockLines.map((l) => (l.indent === -1 ? '' : l.raw.slice(minIndent)));
    return style === '|' ? stripped.join('\n') : stripped.join(' ').replace(/\s+/g, ' ').trim();
  }

  function parseNode(minIndent: number): YamlValue {
    if (pos >= lines.length) return null;
    const current = lines[pos];
    if (current.text === '-' || current.text.startsWith('- ')) {
      return parseList(current.indent);
    }
    if (findKeyColon(current.text) !== -1) {
      return parseMap(current.indent);
    }
    pos++;
    return parseScalar(current.text, current.num, filePath);
  }

  function parseList(listIndent: number): YamlValue[] {
    const arr: YamlValue[] = [];
    while (pos < lines.length) {
      const line = lines[pos];
      if (line.indent < listIndent) break;
      if (line.indent > listIndent) {
        throw new Error(
          `Error de indentacion YAML${filePath ? ` en ${filePath}` : ''} (linea ${line.num})`
        );
      }
      if (!(line.text === '-' || line.text.startsWith('- '))) break;

      const rest = line.text === '-' ? '' : line.text.slice(2).trim();
      pos++;

      if (rest === '') {
        if (pos < lines.length && lines[pos].indent > listIndent) {
          arr.push(parseNode(lines[pos].indent));
        } else {
          arr.push(null);
        }
        continue;
      }

      const colonIdx = findKeyColon(rest);
      if (colonIdx !== -1 && !rest.startsWith('{') && !rest.startsWith('[')) {
        // Item de lista que inicia un objeto: `- clave: valor`
        const itemIndent = line.indent + 2;
        const obj: Record<string, YamlValue> = {};
        const key = unquote(rest.slice(0, colonIdx).trim());
        const valPart = rest.slice(colonIdx + 1).trim();

        if (valPart === '|' || valPart === '>') {
          obj[key] = parseBlockString(itemIndent, valPart);
        } else if (valPart === '') {
          if (pos < lines.length && lines[pos].indent > itemIndent) {
            obj[key] = parseNode(lines[pos].indent);
          } else {
            obj[key] = null;
          }
        } else {
          obj[key] = parseScalar(valPart, line.num, filePath);
        }

        // Claves adicionales al mismo nivel que `itemIndent`
        while (pos < lines.length && lines[pos].indent >= itemIndent) {
          const next = lines[pos];
          if (next.indent !== itemIndent) break;
          if (next.text === '-' || next.text.startsWith('- ')) break;
          const nextColon = findKeyColon(next.text);
          if (nextColon === -1) break;
          pos++;
          const nextKey = unquote(next.text.slice(0, nextColon).trim());
          const nextVal = next.text.slice(nextColon + 1).trim();
          if (nextVal === '|' || nextVal === '>') {
            obj[nextKey] = parseBlockString(itemIndent, nextVal);
          } else if (nextVal === '') {
            if (pos < lines.length && lines[pos].indent > itemIndent) {
              obj[nextKey] = parseNode(lines[pos].indent);
            } else {
              obj[nextKey] = null;
            }
          } else {
            obj[nextKey] = parseScalar(nextVal, next.num, filePath);
          }
        }

        arr.push(obj);
      } else {
        arr.push(parseScalar(rest, line.num, filePath));
      }
    }
    return arr;
  }

  function parseMap(mapIndent: number): Record<string, YamlValue> {
    const obj: Record<string, YamlValue> = {};
    while (pos < lines.length) {
      const line = lines[pos];
      if (line.indent < mapIndent) break;
      if (line.indent > mapIndent) {
        throw new Error(
          `Error de indentacion YAML${filePath ? ` en ${filePath}` : ''} (linea ${line.num})`
        );
      }
      if (line.text === '-' || line.text.startsWith('- ')) break;

      const colonIdx = findKeyColon(line.text);
      if (colonIdx === -1) {
        throw new Error(
          `Error de sintaxis YAML${filePath ? ` en ${filePath}` : ''} (linea ${line.num}): se esperaba "clave: valor"`
        );
      }
      pos++;
      const key = unquote(line.text.slice(0, colonIdx).trim());
      const valPart = line.text.slice(colonIdx + 1).trim();

      if (valPart === '|' || valPart === '>') {
        obj[key] = parseBlockString(mapIndent, valPart);
      } else if (valPart === '') {
        if (pos < lines.length && lines[pos].indent > mapIndent) {
          obj[key] = parseNode(lines[pos].indent);
        } else {
          obj[key] = null;
        }
      } else {
        obj[key] = parseScalar(valPart, line.num, filePath);
      }
    }
    return obj;
  }

  return parseNode(lines[0].indent);
}
