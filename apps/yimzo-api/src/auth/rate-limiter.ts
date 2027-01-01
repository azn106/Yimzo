export class LoginRateLimiter {
  private readonly attempts = new Map<string, number[]>();

  constructor(private readonly limit = 10, private readonly windowMs = 300_000) {}

  retryAfter(key: string, now = Date.now()): number {
    const recent = (this.attempts.get(key) ?? []).filter(at => at > now - this.windowMs);
    if (recent.length) this.attempts.set(key, recent);
    else this.attempts.delete(key);
    if (recent.length < this.limit) return 0;
    return Math.max(1, Math.ceil((recent[0]! + this.windowMs - now) / 1000));
  }

  fail(key: string, now = Date.now()): void {
    const recent = (this.attempts.get(key) ?? []).filter(at => at > now - this.windowMs);
    recent.push(now);
    this.attempts.set(key, recent);
    if (this.attempts.size > 4096) {
      for (const [candidate, values] of this.attempts) {
        if (!values.some(at => at > now - this.windowMs)) this.attempts.delete(candidate);
      }
    }
  }

  reset(key: string): void {
    this.attempts.delete(key);
  }
}
