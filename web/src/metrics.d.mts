export declare function percentile(values: number[], p: number): number | null;
export declare function average(values: number[]): number | null;
export interface Verdict {
  status: 'medindo' | 'aprovado' | 'reprovado';
  label: string;
  detail: string;
}
export declare function evaluateVerdict(input: {
  durationSeconds: number;
  frames: number;
  sustainedFps: number | null;
  p95Ms: number | null;
  wristVisiblePercent: number | null;
}): Verdict;
export declare function formatNumber(value: number | null | undefined, digits?: number): string;
export declare function formatDuration(totalSeconds: number): string;
