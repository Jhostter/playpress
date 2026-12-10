import { spawnSync } from 'node:child_process';

export interface DiagnosisRun {
  mode: string;
  label: string;
  passed: boolean;
}

export interface DiagnosisResult {
  testFile: string;
  testTitle: string;
  runs: DiagnosisRun[];
  verdict: string;
}

export interface DiagnoseOptions {
  /** Comando y argumentos base para correr Playwright (ya resuelto con la config del proyecto). */
  playwrightCommand: string[];
  cwd?: string;
  /** Variables de entorno base para el subproceso (antes de sumar PLAYPRESS_MODE). */
  env?: NodeJS.ProcessEnv;
}

function runOnce(
  testFile: string,
  testTitle: string,
  mode: string,
  opts: DiagnoseOptions,
  extraArgs: string[] = []
): boolean {
  const [cmd, ...baseArgs] = opts.playwrightCommand;
  const result = spawnSync(cmd, [...baseArgs, testFile, '-g', testTitle, '--reporter=line', ...extraArgs], {
    env: { ...(opts.env ?? process.env), PLAYPRESS_MODE: mode },
    stdio: 'pipe',
    shell: true,
    cwd: opts.cwd,
  });
  return result.status === 0;
}

/**
 * El detector heuristico de causa de flakiness.
 *
 * No adivina "por arte de magia": re-ejecuta el mismo test variando UNA
 * dimension a la vez respecto a la corrida grabada, y correlaciona si eso
 * cambia el resultado. Es exactamente lo que haria un humano investigando
 * un flaky a mano, pero automatizado.
 *
 * `latencyProbe` viene de `determinism.network.latencyProbe` en
 * playpress.config.ts: los dos extremos que de verdad separan "pasa" de
 * "no pasa" para ESE proyecto, no un valor fijo inventado por el core.
 */
export function diagnose(
  testFile: string,
  testTitle: string,
  opts: DiagnoseOptions
): DiagnosisResult {
  const runs: DiagnosisRun[] = [
    {
      mode: 'replay-exact',
      label: 'Replica exacta (misma semilla, misma latencia grabadas)',
      passed: runOnce(testFile, testTitle, 'replay-exact', opts),
    },
    {
      mode: 'inject-latency-low',
      label: 'Misma semilla, pero con el extremo bajo de latencia de red',
      passed: runOnce(testFile, testTitle, 'inject-latency-low', opts),
    },
    {
      mode: 'inject-latency-high',
      label: 'Misma semilla, pero con el extremo alto de latencia de red',
      passed: runOnce(testFile, testTitle, 'inject-latency-high', opts),
    },
    {
      mode: 'vary-seed',
      label: 'Misma latencia, pero con semilla de aleatoriedad distinta',
      passed: runOnce(testFile, testTitle, 'vary-seed', opts),
    },
    {
      mode: 'isolated',
      label: 'Corrida aislada (1 solo worker, sin otros tests en paralelo)',
      passed: runOnce(testFile, testTitle, 'replay-exact', opts, ['--workers=1']),
    },
  ];

  const [replay, latencyLow, latencyHigh, seedRun, isolatedRun] = runs;
  const notes: string[] = [];

  if (!replay.passed && isolatedRun.passed) {
    notes.push(
      'falla con paralelismo normal pero pasa aislado (--workers=1) -> dependencia de orden o estado compartido entre tests.'
    );
  } else if (replay.passed && isolatedRun.passed) {
    notes.push(
      'el test paso al re-ejecutarlo aislado con la misma semilla y latencia -> posible dependencia del orden de ejecucion, estado compartido con otro test o carrera al limite de timing.'
    );
  } else if (!replay.passed) {
    notes.push(
      'el fallo se reproduce incluso bajo determinismo total: no es "flaky" en sentido clasico, algo falla de forma consistente bajo esas condiciones exactas.'
    );
  }
  // Probamos los dos extremos (no solo "mas latencia"), porque si el fallo
  // original fue POR exceso de latencia, inyectar aun mas nunca lo revierte.
  if (replay.passed !== latencyLow.passed || replay.passed !== latencyHigh.passed) {
    notes.push('el resultado cambia al variar la latencia de red -> el test es sensible a tiempos de red.');
  }
  if (replay.passed !== seedRun.passed) {
    notes.push('el resultado cambia al variar la semilla -> el test depende de datos o estado aleatorio.');
  }
  if (notes.length === 0) {
    notes.push(
      'no se detecto sensibilidad a red ni a aleatoriedad en estas corridas; podria depender de un factor externo no controlado todavia por el framework.'
    );
  }

  return { testFile, testTitle, runs, verdict: notes.join(' ') };
}
