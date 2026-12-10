import type { PlaywrightTestConfig } from '@playwright/test';
import type { PlaypressPlugin } from './plugin';

/**
 * Que rutas de red controla el motor de determinismo, y que extremos de
 * latencia prueba el diagnosticador cuando intenta aislar la causa de un
 * fallo. No hay un "/api/ping" fijo: cada proyecto declara las suyas.
 */
export interface NetworkDeterminismConfig {
  /** Patrones de ruta (glob de Playwright) que el motor intercepta y retrasa a demanda. */
  intercept?: string[];
  /** [bajo, alto] en ms: los dos extremos que "playpress diagnose" prueba para aislar sensibilidad a latencia. */
  latencyProbe?: [number, number];
}

export interface DeterminismConfig {
  /** 'auto' (una semilla nueva por corrida normal) o un numero fijo para reproducir siempre lo mismo. */
  seed?: 'auto' | number;
  /** 'controlled' instala page.clock en un instante fijo; 'real' no lo toca (por defecto). */
  clock?: 'real' | 'controlled';
  network?: NetworkDeterminismConfig;
  /** Carpeta donde se graban los manifiestos de reproduccion (por defecto ".determinism"). */
  storeDir?: string;
}

export type ScreenshotMode = 'only-on-failure' | 'on' | 'every-step' | 'off';

export interface PlaypressConfig {
  testDir?: string;
  baseURL?: string;
  /** Controla cuando se generan capturas: 'only-on-failure' (default), 'on', 'every-step' o 'off'. */
  screenshots?: ScreenshotMode;
  webServer?: PlaywrightTestConfig['webServer'];
  determinism?: DeterminismConfig;
  plugins?: PlaypressPlugin[];
  /**
   * Escape hatch: cualquier opcion de Playwright que el config de alto nivel
   * no cubra todavia se puede pasar tal cual aqui y se mezcla por encima.
   */
  playwright?: PlaywrightTestConfig;
}

/**
 * No hace nada mas que tipar el objeto (y dejar un solo punto de entrada
 * estable para quien escriba playpress.config.ts). La construccion real del
 * config de Playwright pasa por buildPlaywrightConfig, no por aqui.
 */
export function defineConfig(config: PlaypressConfig): PlaypressConfig {
  return config;
}
