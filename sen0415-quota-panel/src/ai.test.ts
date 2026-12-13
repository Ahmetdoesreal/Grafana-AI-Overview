import { buildAdvicePrompt } from './ai';
import { ProviderView, WindowView } from './model';

const now = Date.parse('2026-12-11T02:00:00Z');
const quota = (values: Partial<WindowView>): WindowView => ({
  id: '5h',
  title: '5 saatlik',
  usedPercent: null,
  resetsAt: null,
  availability: 'ok',
  averageRatePerHour: null,
  recentRatePerHour: null,
  forecastBasis: null,
  exhaustsAt: null,
  willExhaustBeforeReset: null,
  ...values,
});

const providers: ProviderView[] = [
  {
    provider: 'claude',
    title: 'Claude',
    status: 'error',
    error: 'x',
    plan: null,
    lastSuccessAt: null,
    refreshIntervalSeconds: 900,
    groups: [],
  },
  {
    provider: 'codex',
    title: 'ChatGPT / Codex',
    status: 'ok',
    error: null,
    plan: 'plus',
    lastSuccessAt: now,
    refreshIntervalSeconds: 300,
    groups: [
      {
        id: 'codex',
        name: 'Codex',
        windows: [
          quota({
            id: 'weekly',
            title: 'Haftalık',
            usedPercent: 52,
            resetsAt: now + 3 * 86400000,
            averageRatePerHour: 0.7,
            willExhaustBeforeReset: true,
            exhaustsAt: now + 2 * 86400000,
          }),
        ],
      },
    ],
  },
  {
    provider: 'antigravity',
    title: 'Antigravity',
    status: 'ok',
    error: null,
    plan: null,
    lastSuccessAt: now,
    refreshIntervalSeconds: 600,
    groups: [{ id: 'claude-gpt', name: 'Claude/GPT', windows: [quota({ availability: 'not_in_plan' })] }],
  },
];

describe('buildAdvicePrompt', () => {
  const text = buildAdvicePrompt(providers, now);

  it('says when a provider has no data', () => {
    expect(text).toContain('Claude: veri alınamadı');
  });

  it('includes used %, time to reset, pace and forecast', () => {
    expect(text).toContain('ChatGPT / Codex, plan: plus');
    expect(text).toContain('Haftalık: %52 kullanıldı, Sıfırlanmaya 3 g, hız saatte %0.7, tahmin:');
    expect(text).toContain('civarı biter');
  });

  it('labels groups and unavailable windows', () => {
    expect(text).toContain('[Claude/GPT] 5 saatlik: Bu planda yok');
  });

  it('marks expired data as a previous reading and leaves out its forecast', () => {
    const afterReset = buildAdvicePrompt(providers, now + 4 * 86400000);
    expect(afterReset).toContain('Haftalık: son ölçümde %52 kullanıldı, Sıfırlanma saati geçti, yeni ölçüm bekleniyor');
    expect(afterReset).not.toContain('hız saatte');
    expect(afterReset).not.toContain('tahmin:');
  });
});
