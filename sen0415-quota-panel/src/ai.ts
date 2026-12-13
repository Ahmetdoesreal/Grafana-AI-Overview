import { formatClock, formatDuration, formatResetStatus, ProviderView, WindowView, windowMessage } from './model';

export type AiBackend = 'codex' | 'ollama';
export type OllamaConnection = { url?: string; model?: string };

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

function providerSummary(provider: ProviderView, now: number): string {
  const parts = [provider.title];
  if (provider.plan) {
    parts.push(`plan: ${provider.plan}`);
  }
  if (provider.status === 'stale' && provider.lastSuccessAt) {
    parts.push(`veri ${formatDuration(now - provider.lastSuccessAt)} önceki`);
  }
  return parts.join(', ');
}

function windowSummary(quota: WindowView, now: number): string {
  const message = windowMessage(quota);
  if (message) {
    return message;
  }

  const usage = `%${quota.usedPercent} kullanıldı`;
  if (quota.resetsAt !== null && quota.resetsAt <= now) {
    return `son ölçümde ${usage}, ${formatResetStatus(quota.resetsAt, now)}, yeni ölçüm bekleniyor`;
  }

  const parts = [usage];
  if (quota.resetsAt !== null) {
    parts.push(formatResetStatus(quota.resetsAt, now));
  }

  const rate = quota.recentRatePerHour ?? quota.averageRatePerHour;
  if (rate !== null) {
    parts.push(`hız saatte %${rate}`);
  }
  if (quota.willExhaustBeforeReset && quota.exhaustsAt) {
    parts.push(`tahmin: ${formatClock(quota.exhaustsAt, now)} civarı biter`);
  } else if (quota.willExhaustBeforeReset === false) {
    parts.push('tahmin: sıfırlanmaya kadar yeter');
  }
  return parts.join(', ');
}

/** Build the AI question from the current quota table, without sending raw CLI output. */
export function buildAdvicePrompt(providers: ProviderView[], now: number): string {
  const lines = [`Şu an: ${formatClock(now)} (yerel saat)`, ''];

  for (const provider of providers) {
    const header = providerSummary(provider, now);
    if (provider.status === 'error' || provider.status === 'missing' || provider.groups.length === 0) {
      lines.push(`${header}: veri alınamadı`);
      continue;
    }

    lines.push(header);
    const showGroup = provider.groups.length > 1 || provider.provider === 'antigravity';
    for (const group of provider.groups) {
      const prefix = showGroup ? `  [${group.name}] ` : '  ';
      for (const quota of group.windows) {
        lines.push(`${prefix}${quota.title}: ${windowSummary(quota, now)}`);
      }
    }
  }
  return lines.join('\n');
}

/** POST the question to the quota-service, which hands it to Codex or Ollama. */
export async function requestAdvice(
  serviceUrl: string,
  prompt: string,
  backend: AiBackend,
  ollama?: OllamaConnection
): Promise<AdviceResult> {
  let response: Response;
  try {
    response = await fetch(`${serviceUrl.replace(/\/+$/, '')}/api/ai/advise`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, backend, ollama: backend === 'ollama' ? ollama : undefined }),
    });
  } catch {
    throw new Error(`Kota servisine ulaşılamadı (${serviceUrl})`);
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(body.error ?? `Servis ${response.status} döndürdü`);
  }
  return body as AdviceResult;
}
