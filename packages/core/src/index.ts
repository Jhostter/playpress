/**
 * API publica de playpress. Un plugin o un proyecto NUNCA deberia importar
 * algo de src/core/* o src/determinism/* por ruta relativa: todo lo que
 * necesita vive aqui. Eso es lo que permite, el dia que se separe en
 * packages/core + packages/plugin-* (ver roadmap), que el split sea solo
 * mover carpetas y escribir dos package.json.
 */

// DSL + motor de determinismo combinados en un solo `test`/`expect`.
export { test, expect } from './core/fixtures';
export type { DeterminismContext, PlaypressFixtures, PlaypressOptions } from './core/fixtures';

// Config de alto nivel (playpress.config.ts).
export { defineConfig } from './core/config';
export type { PlaypressConfig, DeterminismConfig, NetworkDeterminismConfig, ScreenshotMode } from './core/config';

// Contrato de plugins.
export { ensurePluginReady } from './core/plugin';
export type { PlaypressPlugin } from './core/plugin';

// El DSL en si (para quien quiera tipar un `client: UiClient` en su propio plugin).
export { UiClient } from './core/commands';

// Sesiones persistidas (storageState): generico, lo usa cualquier plugin
// que necesite "loguearse una vez y reusar despues" (OAuth, QR, lo que sea).
export { sessionPath, sessionExists, ensureSessionsDir } from './core/session';

// Flujos no-code en YAML (.flow.yaml): sintaxis declarativa bilingue (ES/EN), validador y grabador.
export { defineFlowTests, loadFlowDocument, KNOWN_FLOW_ACTIONS } from './nocode/runner';
export type { FlowDocument, FlowTestCase } from './nocode/runner';
export { validateFlowsInDir } from './nocode/validator';
export type { ValidationIssue, ValidationResult } from './nocode/validator';
export { recordFlow, serializeRecordedFlow } from './nocode/recorder';
export type { RecordedStep, RecordOptions } from './nocode/recorder';
