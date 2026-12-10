# Playpress

**DSL tipo Cypress sobre Playwright, con un motor de determinismo configurable y diagnóstico automático de tests flaky.**
WhatsApp Web es un plugin de ejemplo — y el banco de pruebas original del motor —, no el producto en sí.

## Por qué existe

El dolor real que casi ningún framework de testing resuelve hoy para E2E:

- Un test falla a veces, sin motivo aparente ("flaky").
- Casi todas las herramientas reaccionan **reintentando a ciegas**.
- Ninguna te dice **por qué** falló: ¿timing?, ¿orden de ejecución?, ¿la red?, ¿el reloj?

Playpress existe para resolver *eso*, bien, antes que nada más. Lo demás (selección de tests por
cambios, property-based testing, contratos vivos contra OpenAPI, soporte Bun) queda en el roadmap
explícito más abajo — a propósito no se mete en v0.2 para no diluir el foco.

## v0.2: de script de un repo a framework configurable

v0.1 funcionaba, pero vivía todo junto en un solo repo (el plugin de WhatsApp, los ejemplos, todo
hardcodeado). Eso significaba que `npm test` sin filtro intentaba correr WhatsApp sin sesión y se
colgaba, y que los valores de latencia del motor de determinismo estaban escritos a mano en el código.

v0.2 separa **núcleo genérico** (motor de determinismo, diagnóstico, reporter, CLI) de **plugins y
configuración** (lo que pone cada proyecto), con un `playpress.config.ts` por proyecto:

```ts
// playpress.config.ts
import { defineConfig } from 'playpress';
import { whatsapp } from '@playpress/plugin-whatsapp';

export default defineConfig({
  testDir: './e2e',
  determinism: {
    seed: 'auto',
    network: {
      intercept: ['**/api/**'], // el motor le inyecta latencia automaticamente a estas rutas
      latencyProbe: [0, 900],   // los extremos que "playpress diagnose" prueba
    },
  },
  plugins: [whatsapp({ session: 'qa1' })], // opcional
});
```

```bash
npx playpress init        # crea playpress.config.ts + un test de ejemplo
npx playpress test
npx playpress diagnose --last-failed
npx playpress report
npx playpress whatsapp login --session=qa1
```

## v0.3: monorepo real con npm workspaces (`packages/core` + `packages/plugin-whatsapp`)

Este es el cambio que faltaba para que "playpress" e "`@playpress/plugin-whatsapp`" dejen de ser una
convención dentro de un repo y pasen a ser lo que sus nombres prometen: **dos paquetes de npm
instalables de verdad**, separados en un monorepo con `npm workspaces`.

```
playpress/ (raiz del workspace, privada, nunca se publica)
├── package.json            "workspaces": ["packages/*", "examples/*"]
├── eslint.config.mjs        no-restricted-imports entre las 3 fronteras (ver mas abajo)
├── packages/
│   ├── core/                 SE PUBLICA COMO "playpress"
│   │   ├── package.json        bin, peerDependencies: @playwright/test
│   │   ├── bin/playpress.js    shim del binario (registra tsx, corre src/cli/index.ts)
│   │   └── src/
│   │       ├── index.ts          API publica. Un plugin/proyecto SOLO importa de aqui.
│   │       ├── core/             No sabe que existe WhatsApp (ni ningun otro plugin).
│   │       │   ├── commands.ts      UiClient: cy.get().click()... pero sobre Playwright
│   │       │   ├── config.ts        defineConfig + tipos (PlaypressConfig, DeterminismConfig)
│   │       │   ├── plugin.ts        Contrato PlaypressPlugin (requires, contextOptions, cli)
│   │       │   ├── fixtures.ts      `test`/`expect`: fusiona UiClient + motor de determinismo
│   │       │   ├── playwrightConfigFactory.ts  PlaypressConfig -> config real de Playwright
│   │       │   └── session.ts       storageState persistido, generico
│   │       ├── determinism/diagnose.ts   Re-corre un test fallido variando una dimension a la vez
│   │       ├── reporter/customReporter.ts  Reporte HTML propio + results.json + last-failed.json
│   │       └── cli/                 El CLI es "core": no importa nada de ningun plugin.
│   │           ├── index.ts           Dispatch: comandos propios, o delega en plugin.cli()
│   │           ├── initCmd.ts / testCmd.ts / diagnoseCmd.ts / reportCmd.ts
│   │           ├── loadConfig.ts      Busca y carga playpress.config.ts
│   │           ├── generatePlaywrightConfig.ts  Genera el config real de Playwright en .playpress/
│   │           └── tsxEnv.ts          Ver "Por que no hace falta compilar nada" mas abajo
│   └── plugin-whatsapp/      SE PUBLICA COMO "@playpress/plugin-whatsapp"
│       ├── package.json        peerDependencies: playpress, @playwright/test
│       └── src/                 Solo importa desde 'playpress' (nunca rutas internas de core).
│           ├── index.ts           Barril publico
│           ├── selectors.ts       Selectores de WhatsApp Web, centralizados
│           ├── client.ts          WhatsAppClient, construido ENCIMA de UiClient
│           ├── plugin.ts          whatsapp({session}): requires() + contextOptions() + cli()
│           ├── fixtures.ts        fixture `whatsapp`, extiende el `test` publico
│           └── login.ts           bootstrap de sesion por QR
└── examples/                  Cada uno es un proyecto independiente, con su propio package.json,
    ├── generic-web/           que declara "playpress" (y "@playpress/plugin-whatsapp" si aplica)
    ├── flaky-demo/            como dependencia real — npm workspaces los enlaza por symlink,
    └── whatsapp-demo/         exactamente como lo haria cualquier proyecto externo.
```

### Reglas de frontera (ya no son solo convención — son fronteras entre paquetes de npm reales)

- `packages/core/src/*` **nunca** importa nada de `packages/plugin-whatsapp/*`. El core no sabe que
  WhatsApp existe.
- `packages/plugin-whatsapp/src/*` **solo** importa desde `'playpress'` (el facade de
  `packages/core/src/index.ts`), nunca por ruta relativa tipo `../../core/src/core/fixtures`.
- `examples/*` importan `from 'playpress'` y `from '@playpress/plugin-whatsapp'` como paquetes
  instalados de verdad (vía `npm workspaces`, declarados en el `package.json` de cada ejemplo) —
  nunca con rutas relativas a `packages/`.

Las tres reglas están vigiladas automáticamente por ESLint (`eslint.config.mjs`), con
`no-restricted-imports` acotado por carpeta, cada una con su propio mensaje de error:

```bash
npm run lint
```

A propósito, esta config de ESLint **no** trae ningún ruleset general (ni `eslint:recommended` ni
`typescript-eslint/recommended`): solo registra el parser de TypeScript y esta regla puntual, para
no mezclar "vigilar la arquitectura" con "opinar sobre estilo de código".

### Cómo se verificó el split (sin publicar nada todavía)

Separar en paquetes con `npm workspaces` no prueba nada por sí solo: los workspaces enlazan los
paquetes con **symlinks**, y un symlink esconde justo los errores que querés detectar antes de
publicar (archivos que faltan en el paquete, `peerDependencies` mal declaradas, exports rotos). Por
eso la verificación real fue en dos pasos:

1. **Dentro del repo, vía workspaces:** `npm install` en la raíz, y correr los tres ejemplos con
   `npx playpress test` (el binario real, resuelto por `node_modules/.bin/playpress`, ya no con
   `node ../../bin/playpress.js` como en v0.2).
2. **La prueba de verdad: `npm pack` + instalación en un proyecto 100% externo**, fuera de este
   repo, sin ningún symlink de por medio:

   ```bash
   npm pack --workspace packages/core --pack-destination /ruta/cualquiera
   npm pack --workspace packages/plugin-whatsapp --pack-destination /ruta/cualquiera
   # en otra carpeta, sin relacion con este repo:
   npm install --save-dev /ruta/cualquiera/playpress-0.2.0.tgz
   npx playpress init && npx playpress test
   ```

Esta segunda prueba encontró un bug real que la primera no detectaba.

### El bug real que encontramos: `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`

Playpress se distribuye como TypeScript sin compilar — sin paso de build, filosofía que venía desde
v0.1. Dentro del monorepo esto nunca fallaba porque `node_modules/playpress` es un **symlink** que
resuelve a `packages/core/src/...`, una ruta que NO contiene literalmente `node_modules` como
segmento. Pero al instalar el `.tgz` en un proyecto externo de verdad, el código de `playpress` queda
**físicamente** bajo `node_modules/playpress/src/...`, y ahí:

```
Error: Stripping types is currently unsupported for files under node_modules, for
".../node_modules/playpress/src/core/playwrightConfigFactory.ts"
    code: 'ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING'
```

Node 22+ tiene soporte nativo para despojar tipos de TypeScript (sin necesitar `tsx` ni `ts-node`),
pero **se niega a propósito a hacerlo para archivos dentro de `node_modules`** (asume que ahí todo ya
es JavaScript válido). Y para colmo, `playpress test` corre `npx playwright test` como un **proceso
hijo aparte** (`spawnSync`), que no hereda el `require('tsx/cjs')` que el propio binario registra en
su proceso — así que ni siquiera `tsx` entraba a jugar ahí.

La solución (`packages/core/src/cli/tsxEnv.ts`) es forzar el registro de `tsx` también en ese proceso
hijo, vía `NODE_OPTIONS`, resolviendo la ruta absoluta de `tsx/cjs` (no un specifier suelto que
dependa de si `tsx` quedó *hoisted* o no en el árbol de `node_modules`):

```ts
export function withTsxRegistered(baseEnv = process.env) {
  const tsxRegister = require.resolve('tsx/cjs');
  const existing = baseEnv.NODE_OPTIONS ?? '';
  return { ...baseEnv, NODE_OPTIONS: existing ? `${existing} --require ${tsxRegister}` : `--require ${tsxRegister}` };
}
```

Con esto, `playpress test` y `playpress diagnose` funcionan igual de bien instalados desde un
`.tgz` real que desde el symlink de un workspace — confirmado repitiendo exactamente la prueba de
arriba (proyecto externo limpio, sin este fix fallaba con el error de arriba; con el fix, pasa).

### Por qué no hace falta un build (`tsc` a `dist/`)

Dado que `tsx` ya es una dependencia obligatoria de `playpress` (el propio CLI la necesita para
cargar el `playpress.config.ts` del usuario, que también es TypeScript), agregar un paso de build
solo para "verse como un paquete de npm normal" hubiera sido complejidad sin beneficio real: mismo
resultado, con un `dist/` que mantener sincronizado y una fuente de bugs más (declaraciones `.d.ts`
desincronizadas, mapas de fuente, etc.). El fix de `tsxEnv.ts` llega al mismo resultado sin eso.

## Instalación y primer uso (dentro de este repo)

```bash
npm install
npx playwright install chromium
```

Cada ejemplo es un proyecto independiente con su propio `playpress.config.ts` y `package.json`:

```bash
cd examples/generic-web
npx playpress test
```

(`npx` resuelve el binario real via `node_modules/.bin/playpress`, enlazado por `npm workspaces` a
`packages/core` — ya no hace falta invocarlo por ruta relativa como en v0.2.)

## Demo del motor de determinismo (sin WhatsApp, 100% offline)

`examples/flaky-demo` es **intencionalmente flaky**: depende de una carrera entre un timeout de
300ms y una latencia de red simulada, controlada por `determinism.network.latencyProbe: [50, 700]`
en su propio `playpress.config.ts` (a propósito distinto del default `[0, 900]` del core, para
demostrar que de verdad viene de la config del proyecto, no de un valor fijo).

```bash
cd examples/flaky-demo
npx playpress test
```

Si falla, investigá sin copiar ningún título a mano:

```bash
npx playpress diagnose --last-failed
```

Vas a ver algo como:

```
Diagnosticando: e2e\flaky.spec.ts :: "la UI muestra "ok" si el ping responde antes de 300ms"
  [FALLA] Replica exacta (misma semilla, misma latencia grabadas)
  [OK]    Misma semilla, pero con el extremo bajo de latencia de red
  [FALLA] Misma semilla, pero con el extremo alto de latencia de red
  [FALLA] Misma latencia, pero con semilla de aleatoriedad distinta
  Veredicto: el resultado cambia al variar la latencia de red -> el test es sensible a tiempos de red.
```

Eso es exactamente la causa real: no es magia, es experimentación controlada automatizada sobre
los extremos que ESE proyecto configuró.

### Límite conocido: cerca del borde exacto, `replay-exact` puede no reproducir

El mecanismo de replay (releer `seed`/`networkDelayMs` del manifiesto en `.determinism/` y volver a
usarlos) funciona de forma perfectamente consistente cuando el resultado no depende de un timing al
límite: forzando `PLAYPRESS_NETWORK_DELAY_MS=450` (bien por encima del timeout de 300ms del demo),
el test falla siempre y `diagnose` lo reproduce siempre igual.

Pero con un delay cercano al límite exacto, no. Corriendo el mismo test 5 veces seguidas con
`PLAYPRESS_NETWORK_DELAY_MS=280` fijo (el mismo valor programático en las 5 corridas), el resultado
real fue: falló, pasó, falló, pasó, falló. La causa no es un bug en el manifiesto ni en la lectura
de `replay-exact` — es que, con `clock: 'real'` (el default), el `setTimeout` de 300ms del lado del
navegador y la respuesta demorada simulada del lado de Node son dos temporizadores reales e
independientes; cuando quedan a menos de ~20-30ms de distancia, el jitter real de scheduling del
sistema operativo puede voltear cuál de los dos gana la carrera. Ningún knob del motor de
determinismo controla ese jitter hoy: `networkDelayMs` fija cuánto demora la respuesta simulada,
pero no congela el reloj real contra el que compite.

En la práctica, esto significa que `replay-exact` es una herramienta de diagnóstico fuerte (como se
ve arriba, deja claro que el test ES sensible a la red), pero no una garantía absoluta de
reproducibilidad bit a bit cuando el resultado depende de un margen de milisegundos. Arreglarlo de
raíz requeriría virtualizar también el lado Node del timer (no solo `page.clock`, que solo controla
el reloj dentro del navegador) para que toda la carrera corra en tiempo virtual — queda en el
roadmap, no es parte de v0.3.

## Usar el plugin de WhatsApp

**Importante primero:** ningún script puede "escanear" el QR por sí mismo — se empareja de forma
criptográfica con el teléfono físico. Lo que automatizamos es todo lo demás: abrir el navegador,
esperar el login (manual, una sola vez) y persistir la sesión para no volver a escanear.

```bash
cd examples/whatsapp-demo
npx playpress whatsapp login --session=qa1
# Escanea el QR con tu telefono cuando se abra el navegador

npx playpress test
```

**Aviso legal:** los Términos de Servicio de WhatsApp prohíben automatización no oficial. Esto está
pensado para testing/QA interno de tus propios flujos — no para mensajería masiva ni evasión de
sus controles.

**Nota de mantenimiento:** WhatsApp Web ofusca y cambia su DOM seguido. Todo selector vive en
`packages/plugin-whatsapp/src/selectors.ts` — si algo se rompe, ese es el único archivo que hay que
tocar.

## Cómo funciona el sistema de plugins

El contrato (`packages/core/src/core/plugin.ts`):

```ts
export interface PlaypressPlugin {
  name: string;
  requires?(): Promise<true | string>;       // precondicion: hay sesion? hay credenciales?
  contextOptions?(): Record<string, unknown>; // ej. storageState, sin que el core sepa de WhatsApp
  cli?(argv: string[]): Promise<void> | void; // ej. "whatsapp login --session=qa1"
}
```

Cuando un test usa el fixture `whatsapp`, este se busca a sí mismo dentro de la lista de plugins
que el proyecto declaró en `playpress.config.ts` (inyectada por Playwright como "test option", el
mismo mecanismo con el que `determinism` recibe su configuración). Si no está registrado, o está
registrado pero `requires()` falla, el test hace `testInfo.skip(true, motivo)` — **nunca se cuelga**.

Esto ya se verificó de punta a punta, incluso instalando el `.tgz` real en un proyecto externo: sin
sesión, `npx playpress test` da `1 skipped` con el motivo exacto, no un timeout confuso.

## Escribir un plugin nuevo

Sigue el mismo patrón que `packages/plugin-whatsapp/`:

1. Un paquete nuevo en `packages/<nombre>/` con su propio `package.json` (`peerDependencies:
   { "playpress": "*", "@playwright/test": ... }`) y `tsconfig.json`.
2. `selectors.ts` — selectores centralizados (si aplica).
3. `client.ts` — una clase que recibe un `UiClient` (importado de `'playpress'`) en el constructor
   y expone comandos de dominio, usando `test.step()` para que se vean bien en el reporter.
4. `plugin.ts` — una fábrica que devuelve un `PlaypressPlugin` (`requires`, `contextOptions`, `cli`
   según haga falta). Importa solo de `'playpress'`, nunca de `../../core/src/core/*`.
5. `fixtures.ts` — extiende el `test` importado de `'playpress'`, buscando su propio plugin dentro
   de `playpressPlugins` (ver "Cómo funciona el sistema de plugins" arriba).
6. `index.ts` — barril público.
7. Agregalo a `"workspaces"` en el `package.json` raíz (si no matchea ya el glob `packages/*`) y
   corré `npm install` para que quede enlazado.

## Interoperabilidad con Jest/pytest

No ejecutamos archivos de Jest o pytest nativamente — eso es un proyecto aparte (Vitest tardó más
de un año con un equipo completo solo para JS; pytest ni siquiera corre en el mismo runtime).
En vez de eso, Playpress exporta resultados en **JUnit XML** (`results/junit.xml`), el formato que
Jest, pytest, y prácticamente cualquier CI ya entienden.

## Decisión de stack

**TypeScript sobre Node.js** (no Bun todavía):

- El mayor mercado de testing está en TS/JS: ahí duele más el flaky y las suites lentas.
- Controlar reloj/red/aleatoriedad es barato en JS (interceptar `Date`, `Math.random`,
  `crypto.getRandomValues`, timers) sin tocar el código del usuario — y se confirmó empíricamente
  que las "test options" de Playwright son el mecanismo correcto para inyectar esa configuración
  desde `playpress.config.ts` hasta el fixture, sin importar en qué archivo esté definido.
- Bun queda como **fast-follow explícito**: Playwright Test (el runner) está pensado y probado
  para Node; Bun todavía tiene aristas sueltas ahí.

## Publicar a npm (pendiente, a propósito)

El split en `packages/` ya está hecho y verificado empíricamente (ver más arriba): ambos nombres,
`playpress` y `@playpress/plugin-whatsapp`, están libres en el registro de npm. Lo único que falta es
correr `npm login` (requiere una cuenta real) y `npm publish --workspace packages/core` /
`--workspace packages/plugin-whatsapp`. Esto se deja como una acción explícita y manual — publicar
un paquete público es básicamente irreversible (un nombre tomado queda tomado) — en vez de algo que
se ejecuta solo.

## Roadmap (explícitamente diferido, no descartado)

- **Publicar `playpress` y `@playpress/plugin-whatsapp` a npm de verdad**, y medir números reales
  contra un proyecto externo (ej. "60% menos de flaky").
- **Selección de tests por cambios para E2E**: cobertura V8 vía CDP + `git diff`.
- **Soporte Bun** como runtime alternativo, una vez que su compatibilidad con Playwright Test madure.
- **Property-based testing / fuzzing** integrado (vía `fast-check`) como complemento.
- **Contratos vivos** (mocks que se autovalidan contra un esquema OpenAPI) — mejor integrar Pact
  que reinventarlo.
- **Runner unificado** unit + API + E2E con las mismas aserciones y reporter.

## Filosofía de configuración

`retries: 0` por defecto, a propósito: el objetivo de este framework es **diagnosticar** el flaky,
no esconderlo reintentando hasta que pase.

**Gotcha conocido:** pasar `--reporter=...` como argumento de `playpress test` reemplaza por
completo el array de reporters de la config (comportamiento normal de Playwright) — incluido el
reporter propio que graba `.playpress/last-failed.json`. Para no perder `diagnose --last-failed`,
evitá pasar `--reporter` manualmente; si necesitás ver el progreso en vivo, el reporter `list` ya
está incluido por defecto en la config generada, así que no hace falta forzarlo por CLI.
