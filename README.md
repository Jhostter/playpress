# Playpress

**Framework de testing E2E sobre Playwright con flujos no-code en YAML (ES/EN), grabador interactivo en navegador, screenshots automáticos y diagnóstico automático de tests *flaky*.**

[![npm](https://img.shields.io/npm/v/playpress)](https://www.npmjs.com/package/playpress)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![node](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](https://nodejs.org)

---

## Por qué Playpress

Playpress corre **encima de Playwright** (heredando auto-wait, paralelismo, trazas, multi-navegador y JUnit XML) y resuelve dos dolores concretos del testing E2E diario:

1. **Tests *flaky* sin explicación:** en vez de ocultar fallos reintentando a ciegas (`retries: 0` por defecto), `playpress diagnose --last-failed` re-ejecuta el test variando **una dimensión a la vez** (latencia de red, semilla de aleatoriedad y aislamiento) y te da un veredicto sobre la causa real.
2. **Barrera de entrada de Playwright:** permite escribir o grabar pruebas en **YAML declarativo bilingüe (español/inglés)** sin selectores CSS ni código TypeScript, manteniendo la posibilidad de mezclar archivos `.spec.ts` en el mismo proyecto cuando necesites lógica avanzada.

---

## Instalación rápida

```bash
npm install --save-dev playpress @playwright/test
npx playwright install chromium
```

### Empezar en modo No-Code

```bash
# 1. Crear playpress.config.ts y un flujo de ejemplo
npx playpress init --nocode

# 2. (Opcional) Grabar un flujo haciendo clicks en el navegador
npx playpress record https://tu-app.com --out=e2e/login.flow.yaml --screenshots

# 3. Validar sintaxis y referencias en milisegundos (sin abrir navegador)
npx playpress validate

# 4. Correr las pruebas con capturas automáticas y abrir el reporte HTML
npx playpress test --screenshots
npx playpress report
```

---

## Flujos No-Code (`.flow.yaml`)

Todos los comandos aceptan alias en **español e inglés** y resuelven botones, enlaces y campos por su texto visible o `<label>` (sin necesidad de selectores CSS; `#id` y `.clase` siguen disponibles como *escape hatch*).

```yaml
suite: Checkout y Usuarios
importar:
  - ./pasos/auth.steps.yaml

etiquetas: [smoke]

variables:
  base_url: https://tu-app.com

pruebas:
  - nombre: Validación de login ({{caso}})
    datos:
      - { caso: email vacío, email: "", clave: "1234", error: "Email obligatorio" }
      - { caso: clave corta, email: "qa@app.com", clave: "12", error: "Clave muy corta" }
    pasos:
      - ir_a: "{{base_url}}/login"
      - llamar: { funcion: iniciar_sesion, con: { email: "{{email}}", clave: "{{clave}}" } }
      - ver_texto: "{{error}}"

  - nombre: Flujo completo con cookies, iframe y nueva pestaña
    pasos:
      - ir_a: "{{base_url}}"
      - si_existe:
          elemento: Aceptar cookies
          entonces:
            - click: Aceptar cookies
      - llamar: { funcion: iniciar_sesion, con: { email: "{{env.QA_EMAIL}}", clave: "{{env.QA_PASS}}" } }
      - en_iframe:
          selector: "#payment-frame"
          pasos:
            - escribir: { en: Tarjeta, texto: "4242" }
            - click: Pagar
            - ver_texto: Pago aprobado
      - en_nueva_pestana:
          al_hacer_click: Ver factura
          pasos:
            - ver_titulo: Factura
            - ver_texto: Pagada
      - comparar_captura: resumen.png
```

### Acciones soportadas (ES / EN)

| Categoría | Comandos |
|---|---|
| **Navegación** | `ir_a` / `visit`, `recargar` / `reload`, `volver` / `back` |
| **Interacción** | `click`, `doble_click` / `double_click`, `pasar_mouse` / `hover`, `scroll_a` / `scroll_to`, `escribir` / `type`, `limpiar` / `clear`, `presionar` / `press`, `seleccionar` / `select`, `marcar` / `check`, `desmarcar` / `uncheck`, `subir_archivo` / `upload`, `aceptar_alerta` / `accept_dialog`, `cancelar_alerta` / `dismiss_dialog` |
| **Reutilización y estado** | `funciones` / `functions`, `importar` / `imports`, `llamar` / `call`, `incluir` / `include`, `antes` / `before`, `despues` / `after`, `definir` / `set`, `guardar_texto` / `save_text`, `guardar_valor` / `save_value` |
| **Control de flujo** | `si_existe` / `if_visible`, `en_iframe` / `in_iframe`, `en_nueva_pestana` / `on_new_tab` |
| **Scoping y datos** | `dentro_de` / `within`, `indice` / `nth`, `datos` / `data`, `etiquetas` / `tags`, `{{env.*}}`, `{{email_aleatorio}}`, `{{numero_aleatorio}}`, `{{timestamp}}`, `{{uuid}}` |
| **Esperas y aserciones** | `esperar` / `wait`, `esperar_elemento` / `wait_for`, `esperar_respuesta` / `wait_response`, `ver_texto` / `expect_text`, `no_ver_texto` / `expect_no_text`, `ver_valor` / `expect_value`, `ver_titulo` / `expect_title`, `ver_url` / `expect_url`, `ver_elemento` / `expect_visible`, `no_ver_elemento` / `expect_hidden`, `ver_habilitado` / `expect_enabled`, `ver_deshabilitado` / `expect_disabled` |
| **API, mocks y visual** | `api_get`, `api_post`, `api_put`, `api_delete`, `mock_html`, `mock_json`, `captura` / `screenshot`, `comparar_captura` / `expect_screenshot` |

> **Autocompletado en tu IDE (VS Code / Cursor / Windsurf):**
> `npx playpress init --nocode` configura automáticamente `.vscode/settings.json` y `npx playpress record` incluye la cabecera `# yaml-language-server: $schema=...` en cada flujo generado. Con la extensión oficial **YAML** de Red Hat instalada, tenés autocompletado de todos los comandos, propiedades y validación de errores en tiempo real.

---

## Modo grabación (`playpress record`)

```bash
npx playpress record https://tu-app.com --out=e2e/mi-flujo.flow.yaml --screenshots
```

Abre un navegador Chromium con una barra flotante para grabar clicks, inputs, selects, checkboxes y navegación, con botones para **sacar captura (`📸 Captura`)**, **verificar texto (`✓ Ver texto`)**, **deshacer (`↩ Deshacer`)** y **guardar el `.flow.yaml`**.

---

## Diagnóstico automático de tests *flaky* (`playpress diagnose`)

Configurá las rutas críticas en `playpress.config.ts`:

```ts
import { defineConfig } from 'playpress';

export default defineConfig({
  testDir: './e2e',
  screenshots: 'only-on-failure', // 'only-on-failure' | 'on' | 'every-step' | 'off'
  determinism: {
    seed: 'auto',
    network: {
      intercept: ['**/api/**'],
      latencyProbe: [40, 650],
    },
  },
});
```

Cuando un test falla, ejecutá:

```bash
npx playpress diagnose --last-failed
```

Salida real sobre una app full-stack (`examples/benchmark-app`):

```text
Diagnosticando: .playpress/flows/flaky-sync.flow.spec.ts :: "Sincronizacion en vivo responde antes de 300ms"
  [FALLA] Replica exacta (misma semilla, misma latencia grabadas)
  [OK]    Misma semilla, pero con el extremo bajo de latencia de red
  [FALLA] Misma semilla, pero con el extremo alto de latencia de red
  [FALLA] Misma latencia, pero con semilla de aleatoriedad distinta
  [FALLA] Corrida aislada (1 solo worker, sin otros tests en paralelo)
  Veredicto: ... el resultado cambia al variar la latencia de red -> el test es sensible a tiempos de red.
```

---

## Referencia de comandos CLI

```bash
npx playpress init [--nocode]                # Crea playpress.config.ts y un test inicial
npx playpress validate                       # Valida todos los .flow.yaml / .steps.yaml sin navegador
npx playpress record [url] [opciones]        # Graba acciones en el navegador y genera un .flow.yaml
npx playpress test [filtro] [opciones]       # Corre tests .spec.ts y .flow.yaml
  --screenshots                              #   Captura cada paso y arma galería en el reporte HTML
  --mobile                                   #   Emula dispositivo móvil (Pixel 5 / iPhone 14)
  --browser=chromium|firefox|webkit          #   Elige el navegador
  --grep @tag                                #   Filtra por etiqueta
npx playpress diagnose --last-failed         # Investiga automáticamente los fallos de la última corrida
npx playpress report                         # Abre el reporte HTML (con historial de flakiness y capturas)
npx playpress --version                      # Muestra la versión instalada
```

---

## Benchmarks medidos

Validado contra **TaskFlow** (`examples/benchmark-app`), una app full-stack local real con login por cookies, API REST CRUD, tabla con `confirm()`, iframe embebido, nueva pestaña y endpoint sensible a latencia (ver detalles completos en [`examples/benchmark-app/BENCHMARK.md`](./examples/benchmark-app/BENCHMARK.md)):

| Métrica | Playwright TS | Playpress YAML |
|---|---:|---:|
| Líneas / caracteres (mismos 4 flujos reales) | 54 líneas / 2,282 chars | **44 líneas / 1,565 chars (-31%)** |
| Tiempo de ejecución (4/4 passed) | 2.3 s | **2.0 s** (sin penalización) |
| Emulación móvil + 37 screenshots por paso | — | **5.1 s** (4/4 passed) |
| Diagnóstico automático de *flaky* (5 corridas) | Manual | **31.6 s** (causa exacta identificada) |

---

## Sistema de plugins (`@playpress/plugin-whatsapp`)

El núcleo de Playpress es completamente agnóstico a plugins. Cualquier plugin implementa la interfaz `PlaypressPlugin` (`requires`, `contextOptions`, `cli`) y se registra en `playpress.config.ts`.

Como ejemplo oficial, este monorepo incluye **`@playpress/plugin-whatsapp`** (`packages/plugin-whatsapp`) para QA interno sobre WhatsApp Web con persistencia de sesión por QR:

```ts
import { defineConfig } from 'playpress';
import { whatsapp } from '@playpress/plugin-whatsapp';

export default defineConfig({
  testDir: './e2e',
  plugins: [whatsapp({ session: 'qa1' })],
});
```

```bash
npx playpress whatsapp login --session=qa1
npx playpress test
```

> **Aviso:** los Términos de Servicio de WhatsApp prohíben automatización no oficial. El plugin está pensado únicamente para QA interno sobre tus propios flujos.

---

## Estructura del monorepo y desarrollo

```text
playpress/
├── packages/
│   ├── core/               # Paquete npm "playpress" (CLI, DSL, motor no-code, determinismo, reporter)
│   └── plugin-whatsapp/    # Paquete npm "@playpress/plugin-whatsapp"
├── examples/
│   ├── generic-web/        # Tests TS + YAML básicos y avanzados
│   ├── flaky-demo/         # Demo offline de diagnóstico de tests flaky
│   ├── benchmark-app/      # App full-stack real + BENCHMARK.md
│   └── whatsapp-demo/      # Ejemplo con el plugin de WhatsApp
└── eslint.config.mjs       # Reglas de frontera entre core, plugins y ejemplos
```

### Comandos de desarrollo

```bash
npm install
npx playwright install chromium
npm run check               # typecheck + eslint + 18 tests unitarios del core
```

## Licencia

[MIT](./LICENSE)
