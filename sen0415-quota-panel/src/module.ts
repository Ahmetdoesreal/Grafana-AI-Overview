import { PanelPlugin } from '@grafana/data';
import { QuotaOptions } from './types';
import { QuotaPanel } from './components/QuotaPanel';

export const plugin = new PanelPlugin<QuotaOptions>(QuotaPanel).setPanelOptions((builder) =>
  builder
    .addRadio({
      path: 'displayMode',
      name: 'Gösterim',
      description: 'Çubuklarda kullanılan ya da kalan yüzde',
      defaultValue: 'remaining',
      settings: {
        options: [
          { value: 'remaining', label: 'Kalan' },
          { value: 'used', label: 'Kullanılan' },
        ],
      },
    })
    .addSliderInput({
      path: 'warningThreshold',
      name: 'Uyarı eşiği (%)',
      description: 'Kullanım bu değeri geçince çubuk turuncu olur',
      defaultValue: 70,
      settings: { min: 0, max: 100, step: 5 },
    })
    .addSliderInput({
      path: 'criticalThreshold',
      name: 'Kritik eşik (%)',
      description: 'Kullanım bu değeri geçince çubuk kırmızı olur',
      defaultValue: 90,
      settings: { min: 0, max: 100, step: 5 },
    })
    .addBooleanSwitch({
      path: 'showForecast',
      name: 'Tükenme tahminini göster',
      defaultValue: true,
    })
    .addTextInput({
      path: 'defaultAntigravityGroup',
      name: 'Varsayılan Antigravity grubu',
      description: 'Grup kimliği veya adı (ör. gemini-models). Boşsa ilk grup seçilir.',
      defaultValue: '',
    })
    .addBooleanSwitch({
      path: 'showAiAdvice',
      name: 'AI yorumunu göster',
      category: ['Yapay zekâ'],
      defaultValue: true,
    })
    .addRadio({
      path: 'aiBackend',
      name: 'AI motoru',
      description: 'Codex, izlenen Codex kotasından harcar; Ollama yerel modelle çalışır.',
      category: ['Yapay zekâ'],
      defaultValue: 'codex',
      settings: {
        options: [
          { value: 'codex', label: 'Codex' },
          { value: 'ollama', label: 'Ollama (yerel)' },
        ],
      },
      showIf: (o) => o.showAiAdvice,
    })
);
