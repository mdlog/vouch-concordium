/** Tiny TTL cache with in-flight de-duplication, for the free read-only UI endpoints. Failures are not cached. */
export class TtlCache<T> {
  private entries = new Map<string, { at: number; value: Promise<T> }>();

  constructor(private ttlMs: number, private now: () => number = Date.now) {}

  get(key: string, load: () => Promise<T>): Promise<T> {
    const hit = this.entries.get(key);
    if (hit && this.now() - hit.at <= this.ttlMs) return hit.value;
    const value = load();
    this.entries.set(key, { at: this.now(), value });
    value.catch(() => { if (this.entries.get(key)?.value === value) this.entries.delete(key); });
    return value;
  }

  delete(key: string): void { this.entries.delete(key); }

  /** Background refresh: load a new value and swap it in only if loading succeeds. */
  async refresh(key: string, load: () => Promise<T>): Promise<void> {
    try {
      const v = await load();
      this.entries.set(key, { at: this.now(), value: Promise.resolve(v) });
    } catch { /* keep serving the previous value */ }
  }
}
