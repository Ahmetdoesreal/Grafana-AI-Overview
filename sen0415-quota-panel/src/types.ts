export type DisplayMode = 'used' | 'remaining';

export interface QuotaOptions {
  /** Show used or remaining percentage on the bars. */
  displayMode: DisplayMode;
  /** Used % at which a bar turns orange / red. */
  warningThreshold: number;
  criticalThreshold: number;
  /** Show the burn-rate forecast under each bar. */
  showForecast: boolean;
  /** Antigravity group selected when the panel opens (id or name); empty = first group. */
  defaultAntigravityGroup: string;
}
