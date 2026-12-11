import { PanelPlugin } from '@grafana/data';
import { QuotaOptions } from './types';
import { QuotaPanel } from './components/QuotaPanel';

export const plugin = new PanelPlugin<QuotaOptions>(QuotaPanel).setPanelOptions((builder) =>
  builder
    .addRadio({
      path: 'displayMode',
      name: 'Gösterim',
      description: 'Çubuklarda kullanılan ya da kalan yüzde',
      defaultValue: 'used',
      settings: {
        options: [
          { value: 'used', label: 'Kullanılan' },
          { value: 'remaining', label: 'Kalan' },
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
);
