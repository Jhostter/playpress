# Changelog

## 1.0.1

- Enriched JSON Schema (`schemas/playpress-flow.schema.json`) with full property autocomplete and descriptions for all bilingual actions.
- Automatic IDE autocomplete setup: `.vscode/settings.json` configured by `npx playpress init --nocode` and `# yaml-language-server: $schema=...` headers added by `init` and `record`.

## 1.0.0

- **Stable v1.0 release** of `playpress` and `@playpress/plugin-whatsapp`.
- **Control flow & real-world web features in `.flow.yaml`:**
  - Conditional steps (`si_existe` / `if_visible` with `entonces` / `sino` and configurable timeout).
  - Embedded iframes (`en_iframe` / `in_iframe`) with full target resolution inside frames.
  - Multi-tab & popup flows (`en_nueva_pestana` / `on_new_tab`).
  - Visual regression testing (`comparar_captura` / `expect_screenshot`).
- **Developer experience & CLI:**
  - Static YAML validator (`npx playpress validate`) and JSON Schema (`playpress/schemas/playpress-flow.schema.json`) for live IDE autocomplete.
  - Mobile & multi-browser CLI flags (`--mobile`, `--browser=chromium|firefox|webkit`).
  - Recorder improvements: `↩ Deshacer` (undo) button and live step preview in the browser toolbar.
- **Diagnostics & reporting:**
  - Order-dependency / isolation check (`--workers=1`) in `playpress diagnose`.
  - Rolling test history (`history.json`) with flakiness badges and sparklines in `playpress report`.
- **Production hardening:**
  - Cross-platform `NODE_OPTIONS` quoting for paths with spaces (Windows/macOS).
  - Fixed `webServer.cwd` resolution and `.flow.spec.ts` location reporting for `diagnose --last-failed`.
  - Expanded unit test suite (18 tests covering YAML parser, context, validator, compiler, recorder, `tsxEnv`, `init`, and `CustomReporter`) + live full-stack benchmark app (`examples/benchmark-app`).

## 0.3.0

- **No-code YAML flows (`.flow.yaml` / `.flow.yml`)** with bilingual commands (Spanish & English) and smart target resolution (no CSS selectors required).
- **Reusable functions & libraries (`funciones` / `functions`, `importar` / `imports`, `llamar` / `call`, `incluir` / `include`)** plus `antes` / `despues` hooks.
- **Variables, `.env` interpolation, dynamic values** (`{{email_aleatorio}}`, `{{uuid}}`, `{{timestamp}}`), and `guardar_texto` / `guardar_valor`.
- **Data-driven tests (`datos` / `data`)**, **tags (`etiquetas` / `tags`)**, **scoped locators (`dentro_de` / `within`, `indice` / `nth`)**, and extended browser/API actions (`subir_archivo`, `aceptar_alerta`, `api_get`/`api_post`, `mock_html`/`mock_json`).
- **Interactive recorder (`playpress record`)** with floating browser toolbar (`📸 Captura`, `✓ Ver texto`, `■ Guardar y salir`).
- **Automatic screenshots (`playpress test --screenshots`)** and visual screenshot gallery in the HTML report (`playpress report`).
- **Monorepo split** (`playpress` + `@playpress/plugin-whatsapp`) with npm workspaces, ESLint boundary rules, unit tests (`node:test`), and `playpress --version`.

## 0.2.0

- Separated generic core (determinism engine, `diagnose --last-failed`, custom HTML reporter, CLI) from plugins and per-project `playpress.config.ts`.

## 0.1.0

- Initial prototype with Cypress-like `UiClient` over Playwright and WhatsApp Web testbed.
