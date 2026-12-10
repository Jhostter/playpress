# playpress

**E2E testing framework over Playwright with no-code YAML flows (ES/EN), interactive browser recorder, automatic screenshots, and flaky test diagnostics.**

## Installation

```bash
npm install --save-dev playpress @playwright/test
npx playwright install chromium
```

## Quick start (No-Code)

```bash
npx playpress init --nocode
npx playpress test --screenshots
npx playpress report
```

Or record a flow directly from the browser:

```bash
npx playpress record https://example.com --out=e2e/my-flow.flow.yaml --screenshots
```

## Writing `.flow.yaml` tests (Spanish or English)

```yaml
suite: Login & Users
etiquetas: [smoke]

funciones:
  completar_login:
    - escribir: { en: Email, texto: "{{email}}" }
    - escribir: { en: Clave, texto: "{{clave}}" }
    - click: Entrar

pruebas:
  - nombre: Validacion ({{caso}})
    datos:
      - { caso: email vacio, email: "", clave: "123", mensaje: "Falta email" }
      - { caso: clave corta, email: "ana@test.com", clave: "12", mensaje: "Clave muy corta" }
    pasos:
      - ir_a: https://miapp.com/login
      - llamar: { funcion: completar_login, con: { email: "{{email}}", clave: "{{clave}}" } }
      - ver_texto: "{{mensaje}}"
```

### Supported YAML actions (ES / EN)

- **Navigation:** `ir_a` / `visit`, `recargar` / `reload`, `volver` / `back`
- **Interaction:** `click`, `doble_click` / `double_click`, `pasar_mouse` / `hover`, `scroll_a` / `scroll_to`, `escribir` / `type`, `limpiar` / `clear`, `presionar` / `press`, `seleccionar` / `select`, `marcar` / `check`, `desmarcar` / `uncheck`, `subir_archivo` / `upload`, `aceptar_alerta` / `accept_dialog`, `cancelar_alerta` / `dismiss_dialog`
- **Reuse & State:** `llamar` / `call`, `incluir` / `include`, `definir` / `set`, `guardar_texto` / `save_text`, `guardar_valor` / `save_value`
- **Waits & Assertions:** `esperar` / `wait`, `esperar_elemento` / `wait_for`, `esperar_respuesta` / `wait_response`, `ver_texto` / `expect_text`, `no_ver_texto` / `expect_no_text`, `ver_valor` / `expect_value`, `ver_titulo` / `expect_title`, `ver_url` / `expect_url`, `ver_elemento` / `expect_visible`, `no_ver_elemento` / `expect_hidden`, `ver_habilitado` / `expect_enabled`, `ver_deshabilitado` / `expect_disabled`
- **Control flow:** `si_existe` / `if_visible`, `en_iframe` / `in_iframe`, `en_nueva_pestana` / `on_new_tab`
- **API, Mocks & Visual:** `api_get`, `api_post`, `api_put`, `api_delete`, `mock_html`, `mock_json`, `captura` / `screenshot`, `comparar_captura` / `expect_screenshot`

### IDE Autocomplete (VS Code / Cursor)

`npx playpress init --nocode` automatically configures `.vscode/settings.json` and `npx playpress record` adds the `# yaml-language-server: $schema=...` header to generated flows. With the Red Hat **YAML** extension installed, you get live autocomplete and validation for all `.flow.yaml` / `.steps.yaml` files.

## Flaky test diagnosis

Playpress runs with `retries: 0` by default and records determinism metadata (seed + network latency) for every run. When a test fails:

```bash
npx playpress diagnose --last-failed
```

## CLI commands

```bash
npx playpress init [--nocode]
npx playpress validate
npx playpress record [url] [--out=e2e/flow.flow.yaml] [--lang=es|en] [--screenshots]
npx playpress test [filter] [--screenshots] [--mobile] [--browser=chromium|firefox|webkit]
npx playpress diagnose --last-failed
npx playpress report
npx playpress --version
```

## License

MIT
