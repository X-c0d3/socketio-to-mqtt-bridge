export type AutoPhase = 'sampling' | 'delay' | 'ready' | 'at-min' | 'at-max' | 'held' | 'quota' | 'outside' | 'idle' | 'low' | 'no-sun';
// What Auto is waiting for; shown in the web UI and never used for decisions.
export interface AutoState {
  phase: AutoPhase;
  samples: number;
  needed: number;
  readyAt: number | null; // estimate, from the recent sampling pace; null until the pace is known
  limitAmps: number | null;
  raisePausedUntil: number;
  at: number;
}
