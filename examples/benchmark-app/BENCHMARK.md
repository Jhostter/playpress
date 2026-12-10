# Benchmark y Validación Real — Playpress v0.3.0

Pruebas ejecutadas contra **TaskFlow** (`server.ts`), una aplicación web full-stack local real (servidor HTTP en Node con login con cookies, API REST `GET/POST/DELETE /api/items`, tabla dinámica con diálogo `confirm()` y endpoint `/api/sync` con timeout de 300 ms).

## 1. Playwright TypeScript vs Playpress No-Code YAML (mismos 4 casos reales)

Ambos archivos cubren exactamente los mismos 4 flujos reales contra el servidor en vivo (`http://127.0.0.1:4173`):
- Validación de login (email vacío y clave corta — data-driven).
- CRUD completo de tareas (login, crear tarea urgente, verificar en tabla, eliminar la fila exacta con `confirm()`).
- Logout y retorno a pantalla de login.

| Métrica | Playwright TypeScript (`taskflow.spec.ts`) | Playpress No-Code YAML (`taskflow.flow.yaml` + `auth.steps.yaml`) | Diferencia |
|---|---:|---:|---:|
| **Líneas totales** | 54 | 44 (39 + 5) | **-18.5%** |
| **Caracteres** | 2,282 | 1,565 | **-31.4%** |
| **Código Playwright / CSS requerido** | `async/await`, `getByLabel`, `getByRole`, `page.once('dialog')`, `locator('tr').filter(...)` | **0** (solo YAML declarativo en español) | Sin curva de Playwright |
| **Resultado (1 worker)** | 4/4 passed | 4/4 passed | Idéntico |
| **Tiempo runner Playwright** | 2.3 s | 2.0 s | **Sin penalización de rendimiento** |
| **Tiempo total (wall clock incl. `webServer`)** | 3.86 s | 3.55 s | Equivalente |

## 2. Validación estática, móvil y screenshots automáticos

| Comando | Resultado | Tiempo medido |
|---|---|---:|
| `npx playpress validate` (3 archivos YAML, sin navegador) | `OK: 3 archivo(s) YAML validados sin errores.` | **1.08 s** |
| `npx playpress test --grep @yaml --mobile --screenshots --workers=1` | 4/4 passed en emulación **Pixel 5**, **37 capturas PNG** adjuntas al reporte HTML | **5.1 s** runner (6.60 s wall) |

## 3. Diagnóstico automático de *flaky* real (`playpress diagnose --last-failed`)

Prueba ejecutada sobre el flujo no-code `flaky-sync.flow.yaml` contra el endpoint real `GET /api/sync` (inyectando `PLAYPRESS_NETWORK_DELAY_MS=500` para simular red lenta):

```text
Diagnosticando: .playpress/flows/flaky-sync.flow.spec.ts :: "Sincronizacion en vivo responde antes de 300ms"
  [FALLA] Replica exacta (misma semilla, misma latencia grabadas)
  [OK]    Misma semilla, pero con el extremo bajo de latencia de red
  [FALLA] Misma semilla, pero con el extremo alto de latencia de red
  [FALLA] Misma latencia, pero con semilla de aleatoriedad distinta
  [FALLA] Corrida aislada (1 solo worker, sin otros tests en paralelo)
  Veredicto: ... el resultado cambia al variar la latencia de red -> el test es sensible a tiempos de red.
```

- **Tiempo total de diagnóstico (5 corridas controladas):** **31.61 s** (sin intervención manual).
- **Precisión:** identificó correctamente la causa real (**sensibilidad a latencia de red**), descartando aleatoriedad y dependencia de orden.

## 4. Bugs reales descubiertos y corregidos durante estas pruebas

Correr Playpress contra una app real con `webServer` y `diagnose` sobre YAML reveló **2 bugs reales de producción** que ya quedaron corregidos en el core:
1. **`webServer.cwd`:** Playwright resolvía el comando de `webServer` dentro de `.playpress/` (donde vive el config generado) en vez de la raíz del proyecto. Corregido en `packages/core/src/core/playwrightConfigFactory.ts`.
2. **Ubicación de archivo en flujos YAML para `diagnose`:** `test.location.file` apuntaba a `packages/core/src/nocode/runner.ts` en lugar de `.playpress/flows/<flujo>.flow.spec.ts`, impidiendo que `playpress diagnose --last-failed` re-ejecutara un test YAML fallido. Corregido en `packages/core/src/nocode/compiler.ts` y `packages/core/src/nocode/runner.ts`.

## Cómo reproducir estas mediciones

```bash
cd examples/benchmark-app
npx playpress validate
npx playpress test --grep @ts --workers=1
npx playpress test --grep @yaml --workers=1
npx playpress test --grep @yaml --mobile --screenshots --workers=1
PLAYPRESS_NETWORK_DELAY_MS=500 npx playpress test --grep @flaky-live
npx playpress diagnose --last-failed
```
