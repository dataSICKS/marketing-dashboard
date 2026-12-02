/**
 * Return a recent complete snapshot while refreshing it in the background.
 * Expired/missing snapshots and explicit refreshes always wait and report errors.
 * Failed loads have a short cooldown; concurrent requests share the same load.
 */
export class RefreshingSnapshot<T> {
  private cached: { value: T; loadedAt: number } | null = null;
  private inFlight: Promise<T> | null = null;
  private retryAt = 0;
  private failure: unknown;
  private readonly load: () => Promise<T>;
  private readonly options: {
    freshMs: number; maxAgeMs: number; retryMs: number; now: () => number;
    accept: (value: T, previous: T | undefined) => boolean;
    onBackgroundError: (error: unknown) => void;
  };

  constructor(load: () => Promise<T>, options: Partial<RefreshingSnapshot<T>["options"]> = {}) {
    this.load = load;
    this.options = {
      freshMs: 600_000, maxAgeMs: 3_600_000, retryMs: 60_000, now: Date.now,
      accept: () => true, onBackgroundError: () => {}, ...options,
    };
  }

  async get(force = false): Promise<T> {
    const age = this.cached ? this.options.now() - this.cached.loadedAt : Infinity;
    if (!force && this.cached && age < this.options.maxAgeMs) {
      if (age >= this.options.freshMs && !this.inFlight && this.options.now() >= this.retryAt) {
        void this.refresh().catch(this.options.onBackgroundError);
      }
      return this.cached.value;
    }
    if (this.inFlight) return this.inFlight;
    if (this.options.now() < this.retryAt) throw this.failure;
    return this.refresh();
  }

  private refresh(): Promise<T> {
    if (this.inFlight) return this.inFlight;
    const request = Promise.resolve().then(this.load).then((value) => {
      if (!this.options.accept(value, this.cached?.value)) throw new Error("取得結果が不完全なため前回のデータを保持しました");
      this.cached = { value, loadedAt: this.options.now() };
      this.retryAt = 0;
      this.failure = undefined;
      return value;
    }).catch((error: unknown) => {
      this.failure = error;
      this.retryAt = this.options.now() + this.options.retryMs;
      throw error;
    }).finally(() => { this.inFlight = null; });
    this.inFlight = request;
    return request;
  }
}
