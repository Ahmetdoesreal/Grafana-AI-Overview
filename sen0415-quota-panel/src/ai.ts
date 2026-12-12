import { formatClock, formatDuration, formatResetStatus, ProviderView, windowMessage } from './model';

export type AiBackend = 'codex' | 'ollama';

export const AI_BACKEND_LABELS: Record<AiBackend, string> = {
  codex: 'Codex',
  ollama: 'Ollama (yerel)',
};

export interface AdviceResult {
  backend: string;
  model: string;
  text: string;
  createdAt: string;
  durationMs: number;
  cached: boolean;
}

/**
 * Build the question for the model from the data this panel received from Grafana.
 * Only what the cards show goes in: used %, time to reset, pace and the forecast.
 */
export function buildAdvicePrompt(providers: ProviderView[], now: number): string {
  const lines: string[] = [`Şu an: ${formatClock(now, now + 86400000)} (yerel saat)`, ''];

  for (const p of providers) {
    const head = [`${p.title}`];
    if (p.plan) {
      head.push(`plan: ${p.plan}`);
    }
    if (p.status === 'stale' && p.lastSuccessAt) {
      head.push(`veri ${formatDuration(now - p.lastSuccessAt)} önceki`);
    }
    if (p.status === 'error' || p.status === 'missing' || p.groups.length === 0) {
      lines.push(`${head.join(', ')}: veri alınamadı`);
      continue;
    }
    lines.push(head.join(', '));

    for (const g of p.groups) {
      const prefix = p.groups.length > 1 || p.provider === 'antigravity' ? `  [${g.name}] ` : '  ';
      for (const w of g.windows) {
        const msg = windowMessage(w);
        if (msg) {
          lines.push(`${prefix}${w.title}: ${msg}`);
          continue;
        }
        const parts = [`%${w.usedPercent} kullanıldı`];
        if (w.resetsAt !== null) {
          if (w.resetsAt <= now) {
            lines.push(`${prefix}${w.title}: son ölçümde ${parts[0]}, ${formatResetStatus(w.resetsAt, now)}, yeni ölçüm bekleniyor`);
            continue;
          }
          parts.push(formatResetStatus(w.resetsAt, now));
        }
        const rate = w.recentRatePerHour ?? w.averageRatePerHour;
        if (rate !== null) {
          parts.push(`hız saatte %${rate}`);
        }
        if (w.willExhaustBeforeReset && w.exhaustsAt) {
          parts.push(`tahmin: ${formatClock(w.exhaustsAt, now)} civarı biter`);
        } else if (w.willExhaustBeforeReset === false) {
          parts.push('tahmin: sıfırlanmaya kadar yeter');
        }
        lines.push(`${prefix}${w.title}: ${parts.join(', ')}`);
      }
    }
  }
  return lines.join('\n');
}

/** POST the question to the quota-service, which hands it to Codex or Ollama. */
export async function requestAdvice(serviceUrl: string, prompt: string, backend: AiBackend): Promise<AdviceResult> {
  let res: Response;
  try {
    res = await fetch(`${serviceUrl.replace(/\/+$/, '')}/api/ai/advise`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, backend }),
    });
  } catch {
    throw new Error(`Kota servisine ulaşılamadı (${serviceUrl})`);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body.error ?? `Servis ${res.status} döndürdü`);
  }
  return body as AdviceResult;
}
