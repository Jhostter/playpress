// @ts-check
import tseslint from 'typescript-eslint';

/**
 * Este archivo NO es un linter de estilo general: a proposito solo habilita
 * el parser de TypeScript y la regla `no-restricted-imports`, para vigilar
 * las tres reglas de frontera entre packages/core, packages/plugin-whatsapp
 * y examples/ (ver README.md, seccion "Reglas de frontera"). Correr:
 * npx eslint .
 *
 * Desde el split en paquetes reales (npm workspaces), estas reglas ya no
 * son solo una convencion: packages/core y packages/plugin-whatsapp son
 * paquetes de npm separados, asi que un import relativo que cruce esa
 * frontera directamente NO resolveria para un usuario externo que instalo
 * "playpress" desde el registro (solo tiene node_modules/playpress, no el
 * codigo fuente del otro paquete). Esta regla detecta ese error ANTES de
 * publicar, no cuando un usuario externo lo reporte como bug.
 */

const CORE_CANNOT_IMPORT_PLUGINS = {
  group: ['**/plugin-whatsapp/**', '**/plugin-whatsapp', '@playpress/*'],
  message:
    'packages/core no debe importar nada de packages/plugin-whatsapp (ni de ' +
    'ningun otro plugin). El core tiene que ser agnostico a que plugins existan.',
};

const PLUGINS_CANNOT_IMPORT_CORE_DIRECTLY = {
  group: ['**/packages/core/**', '**/core/src/**'],
  message:
    'Un plugin solo puede importar la API publica ("playpress"), nunca rutas ' +
    'internas de packages/core/src/* (ej. "../../core/src/core/fixtures"). Si ' +
    'falta algo en la API publica, exportalo desde packages/core/src/index.ts.',
};

const EXAMPLES_CANNOT_IMPORT_PACKAGES_DIRECTLY = {
  group: ['**/packages/**'],
  message:
    'Los ejemplos consumen playpress como lo haria un proyecto externo: ' +
    'importa desde "playpress" / "@playpress/plugin-whatsapp" (paquetes ' +
    'instalados via npm workspaces), nunca con rutas relativas a packages/.',
};

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/test-results/**',
      '**/playpress-report/**',
      '**/.determinism/**',
      '**/.playpress/**',
      '**/results/**',
    ],
  },
  {
    files: ['**/*.ts'],
    languageOptions: {
      parser: tseslint.parser,
    },
  },
  {
    files: ['packages/core/src/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [CORE_CANNOT_IMPORT_PLUGINS] }],
    },
  },
  {
    files: ['packages/plugin-whatsapp/src/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [PLUGINS_CANNOT_IMPORT_CORE_DIRECTLY] }],
    },
  },
  {
    files: ['examples/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [EXAMPLES_CANNOT_IMPORT_PACKAGES_DIRECTLY] }],
    },
  }
);
