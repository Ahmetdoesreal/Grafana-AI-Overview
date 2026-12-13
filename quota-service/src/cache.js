function readingStatus({ error, reading }) {
  if (error) {
    return reading ? 'stale' : 'error';
  }
  return reading ? 'ok' : 'pending';
}

/**
 * Per-provider cache with its own refresh interval.
 *
 * Nothing runs on a timer: a provider's CLI runs only when a request arrives and its last
 * attempt is older than its interval (or its error back-off after a failure). Concurrent
 * requests share the one in-flight run. When Grafana stops asking, no new reads start.
 */
export class ProviderCache {
  constructor({
    providers,
    store,
    now = () => new Date(),
    errorBackoffMs = 60000,
    onError = () => {},
    onRead = () => {},
  }) {
    this.providers = providers; // { name: { read: () => Promise<reading>, ttlMs } }
    this.store = store;
    this.now = now;
    this.errorBackoffMs = errorBackoffMs;
    this.onError = onError;
    this.onRead = onRead; // (name, ms) after each successful CLI read
    this.state = new Map(); // name -> { reading, lastSuccessAt, lastAttemptAt, error, inflight }
  }

  names() {
    return Object.keys(this.providers);
  }

  /** Current entry for a provider, refreshing first if it is due. */
  async get(name, refreshMs) {
    const provider = this.providers[name];
    if (!provider) {
      throw new Error(`Bilinmeyen sağlayıcı: ${name}`);
    }
    const entry = this.state.get(name) ?? {};
    const intervalMs = refreshMs ?? provider.ttlMs;
    this.state.set(name, entry);

    if (!entry.inflight && this.isDue(entry, intervalMs)) {
      entry.inflight = this.refreshOnce(name, provider, entry);
    }
    if (entry.inflight) {
      await entry.inflight;
    }
    return this.snapshot(name, intervalMs);
  }

  isDue(entry, intervalMs) {
    if (!entry.lastAttemptAt) {
      return true;
    }
    const ageMs = this.now().getTime() - Date.parse(entry.lastAttemptAt);
    let waitMs = intervalMs;
    if (entry.error) {
      // After a failure, retry sooner (but never later than the normal interval).
      waitMs = Math.min(this.errorBackoffMs, intervalMs);
    }
    return ageMs >= waitMs;
  }

  /** One read, shared by every request that arrives while it runs. */
  async refreshOnce(name, provider, entry) {
    try {
      await this.refresh(name, provider, entry);
    } finally {
      entry.inflight = null;
    }
  }

  async refresh(name, provider, entry) {
    const startedAt = this.now().toISOString();
    entry.lastAttemptAt = startedAt;
    const startMs = Date.now();
    try {
      const reading = await provider.read();
      entry.reading = reading;
      entry.lastSuccessAt = startedAt;
      entry.error = null;
      this.store?.record(name, reading, startedAt);
      this.onRead(name, Date.now() - startMs);
    } catch (err) {
      entry.error = err.message;
      this.onError(name, err);
    }
  }

  snapshot(name, intervalMs = this.providers[name].ttlMs) {
    const entry = this.state.get(name) ?? {};
    return {
      provider: name,
      status: readingStatus(entry),
      error: entry.error ?? null,
      lastAttemptAt: entry.lastAttemptAt ?? null,
      lastSuccessAt: entry.lastSuccessAt ?? null,
      refreshIntervalSeconds: intervalMs / 1000,
      plan: entry.reading?.plan ?? null,
      cliVersion: entry.reading?.cliVersion ?? null,
      groups: entry.reading?.groups ?? [],
    };
  }
}
