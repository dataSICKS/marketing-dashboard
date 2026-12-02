/**
 * Small, short-lived result cache. Source identity is part of the key: replacing
 * a purchase/source snapshot invalidates results immediately, even inside TTL.
 * Only completed, validated results belong here; callers never cache failures.
 */
export class AnalysisResultCache<T> {
  private readonly entries = new Map<string, { sources: readonly object[]; value: T; expires: number }>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly now: () => number;

  constructor(ttlMs = 60_000, maxEntries = 16, now = Date.now) {
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
    this.now = now;
  }

  get(key: string, sources: readonly object[]): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expires <= this.now() || entry.sources.length !== sources.length ||
      entry.sources.some((source, index) => source !== sources[index])) {
      this.entries.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, sources: readonly object[], value: T): void {
    this.entries.delete(key);
    this.entries.set(key, { sources: [...sources], value, expires: this.now() + this.ttlMs });
    while (this.entries.size > this.maxEntries) this.entries.delete(this.entries.keys().next().value!);
  }

  clear(): void {
    this.entries.clear();
  }
}
