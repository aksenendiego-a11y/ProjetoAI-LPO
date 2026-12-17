// Métricas puras da prova de conceito (sem DOM), testáveis em Node.

export function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return sorted[index];
}

export function average(values) {
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/**
 * Critérios do estudo de viabilidade:
 * - amostra suficiente: >= 30 s e >= 300 quadros analisados;
 * - aprovado: fps efetivo sustentado >= 24, p95 <= 50 ms e
 *   punhos visíveis em >= 90% dos quadros;
 * - ideal: fps sustentado >= 30.
 */
export function evaluateVerdict({ durationSeconds, frames, sustainedFps, p95Ms, wristVisiblePercent }) {
  if (durationSeconds < 30 || frames < 300) {
    return {
      status: 'medindo',
      label: 'Ainda medindo',
      detail: 'Amostra mínima: 30 segundos e 300 quadros analisados. A meta completa é 3 minutos.',
    };
  }
  const checks = [
    { ok: sustainedFps !== null && sustainedFps >= 24, label: `fps sustentado ${formatNumber(sustainedFps)} (mínimo 24)` },
    { ok: p95Ms !== null && p95Ms <= 50, label: `p95 de inferência ${formatNumber(p95Ms)} ms (máximo 50 ms)` },
    { ok: wristVisiblePercent !== null && wristVisiblePercent >= 90, label: `punhos visíveis ${formatNumber(wristVisiblePercent)}% (mínimo 90%)` },
  ];
  const failed = checks.filter((check) => !check.ok);
  if (!failed.length) {
    const ideal = sustainedFps !== null && sustainedFps >= 30;
    return {
      status: 'aprovado',
      label: ideal ? 'Aprovado (nível ideal)' : 'Aprovado',
      detail: checks.map((check) => check.label).join(' · '),
    };
  }
  return {
    status: 'reprovado',
    label: 'Não aprovou nesta medição',
    detail: `Fora do critério: ${failed.map((check) => check.label).join(' · ')}`,
  };
}

export function formatNumber(value, digits = 1) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return value.toFixed(digits).replace('.', ',');
}

export function formatDuration(totalSeconds) {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}
