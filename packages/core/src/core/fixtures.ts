import { test as base, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { UiClient } from './commands';
import type { DeterminismConfig } from './config';
import type { PlaypressPlugin } from './plugin';

/**
 * Punto de extension raiz del framework: TODO plugin extiende este `test`
 * (nunca el de Playwright directamente), y nunca importa nada de otro
 * plugin. Este archivo combina las dos cosas que son genuinamente
 * genericas -el DSL `ui` y el motor de determinismo- en un solo fixture
 * base, para que un proyecto solo tenga que hacer `import { test } from
 * 'playpress'` y tenga ambas cosas.
 */

export interface DeterminismContext {
  /** Milisegundos de retraso de red vigentes en esta corrida (ver `determinism.network.intercept`). */
  networkDelayMs: number;
  /** Semilla usada para sembrar Math.random/crypto.getRandomValues dentro del navegador. */
  seed: number;
  /** Congela el reloj de la pagina en un instante fijo (opt-in incluso con clock:'real' en la config). */
  freezeClock(time?: Date): Promise<void>;
  /** Guarda datos arbitrarios de esta corrida en el manifiesto de reproduccion. */
  record(data: Record<string, unknown>): void;
}

/** Required<DeterminismConfig> no alcanza: network tiene sus propios campos opcionales anidados. */
interface ResolvedDeterminismConfig {
  seed: 'auto' | number;
  clock: 'real' | 'controlled';
  network: { intercept: string[]; latencyProbe: [number, number] };
  storeDir: string;
}

const DEFAULT_DETERMINISM: ResolvedDeterminismConfig = {
  seed: 'auto',
  clock: 'real',
  network: { intercept: [], latencyProbe: [0, 900] },
  storeDir: '.determinism',
};

function resolveDeterminismConfig(config: DeterminismConfig): ResolvedDeterminismConfig {
  return {
    seed: config.seed ?? DEFAULT_DETERMINISM.seed,
    clock: config.clock ?? DEFAULT_DETERMINISM.clock,
    network: {
      intercept: config.network?.intercept ?? DEFAULT_DETERMINISM.network.intercept,
      latencyProbe: config.network?.latencyProbe ?? DEFAULT_DETERMINISM.network.latencyProbe,
    },
    storeDir: config.storeDir ?? DEFAULT_DETERMINISM.storeDir,
  };
}

function seededRandomInitScript(seed: number): string {
  // Se inyecta como texto plano en cada documento nuevo del navegador
  // (page.addInitScript), por eso tiene que ser una IIFE autocontenida.
  // Sembramos tanto Math.random como crypto.getRandomValues: cualquiera
  // de los dos puede ser la fuente real de no-determinismo en una app.
  return `(() => {
    let s = ${seed} >>> 0;
    function next() {
      s |= 0; s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    Math.random = next;
    if (window.crypto && window.crypto.getRandomValues) {
      const orig = window.crypto.getRandomValues.bind(window.crypto);
      window.crypto.getRandomValues = function (arr) {
        if (!arr) return orig(arr);
        for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(next() * 256);
        return arr;
      };
    }
  })();`;
}

function manifestPath(storeDir: string, testId: string): string {
  return path.join(path.resolve(storeDir), `${testId}.json`);
}

function readPreviousManifest(storeDir: string, testId: string): Record<string, any> | null {
  const file = manifestPath(storeDir, testId);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf-8')) : null;
}

type PlaypressFixtures = {
  ui: UiClient;
  determinism: DeterminismContext;
};

type PlaypressOptions = {
  /** Inyectado por buildPlaywrightConfig() a partir de `determinism` en playpress.config.ts. */
  determinismConfig: DeterminismConfig;
  /**
   * Inyectado por buildPlaywrightConfig() a partir de `plugins` en
   * playpress.config.ts. Cualquier fixture de plugin (ej. `whatsapp` en
   * src/plugins/whatsapp/fixtures.ts) busca AQUI su propia instancia por
   * `name`, en vez de adivinar su configuracion por su cuenta. Asi el core
   * no necesita saber que plugins existen, y un plugin nuevo sigue el mismo
   * patron sin tocar nada de aqui.
   */
  playpressPlugins: PlaypressPlugin[];
};

export const test = base.extend<PlaypressOptions & PlaypressFixtures>({
  determinismConfig: [{}, { option: true }],
  playpressPlugins: [[], { option: true }],

  ui: async ({ page }, use) => {
    await use(new UiClient(page));
  },

  determinism: async ({ page, determinismConfig }, use, testInfo) => {
    const config = resolveDeterminismConfig(determinismConfig);
    fs.mkdirSync(path.resolve(config.storeDir), { recursive: true });

    const testId = testInfo.titlePath.join(' - ').replace(/[^a-z0-9]+/gi, '_');
    const mode = process.env.PLAYPRESS_MODE ?? 'normal';
    const previous = readPreviousManifest(config.storeDir, testId);

    let seed: number;
    if (mode === 'replay-exact' && previous?.seed != null) {
      seed = previous.seed;
    } else if (mode === 'vary-seed') {
      seed = Date.now() % 1_000_000;
    } else if (typeof config.seed === 'number') {
      seed = config.seed;
    } else {
      seed = Math.floor(Math.random() * 1_000_000);
    }
    await page.addInitScript(seededRandomInitScript(seed));

    if (config.clock === 'controlled') {
      await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
    }

    const [latencyLow, latencyHigh] = config.network.latencyProbe;
    let networkDelayMs: number;
    if (mode === 'replay-exact' && previous?.networkDelayMs != null) {
      networkDelayMs = previous.networkDelayMs;
    } else if (mode === 'inject-latency-low') {
      networkDelayMs = latencyLow;
    } else if (mode === 'inject-latency-high') {
      networkDelayMs = latencyHigh;
    } else if (process.env.PLAYPRESS_NETWORK_DELAY_MS) {
      networkDelayMs = Number(process.env.PLAYPRESS_NETWORK_DELAY_MS);
    } else {
      networkDelayMs = Math.floor(latencyLow + Math.random() * (latencyHigh - latencyLow));
    }

    // Si el proyecto declaro patrones de red (determinism.network.intercept
    // en playpress.config.ts), el motor les inyecta la latencia solo, sin
    // que el test tenga que escribir su propio page.route(). Un test que
    // necesita mockear la respuesta (no solo retrasar una real) sigue
    // pudiendo leer `determinism.networkDelayMs` y montar su propio route.
    for (const pattern of config.network.intercept) {
      await page.route(pattern, async (route) => {
        await new Promise((r) => setTimeout(r, networkDelayMs));
        await route.continue();
      });
    }

    const manifest: Record<string, unknown> = {
      testId,
      mode,
      seed,
      networkDelayMs,
      recordedAt: new Date().toISOString(),
    };

    await use({
      networkDelayMs,
      seed,
      async freezeClock(time = new Date('2026-01-01T00:00:00Z')) {
        await page.clock.install({ time });
      },
      record: (data) => Object.assign(manifest, data),
    });

    // Solo persistimos un manifiesto nuevo en corridas normales: durante un
    // diagnostico NO queremos sobreescribir el caso original investigado.
    if (mode === 'normal') {
      fs.writeFileSync(manifestPath(config.storeDir, testId), JSON.stringify(manifest, null, 2));
    }
  },
});

export { expect };
export type { PlaypressOptions, PlaypressFixtures };
