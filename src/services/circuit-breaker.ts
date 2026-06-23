export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface CircuitBreakerOptions {
  // Consecutive infrastructure failures that trip the breaker OPEN.
  failureThreshold?: number;
  // How long the breaker stays OPEN before admitting a probe (ms).
  cooldownMs?: number;
}

const DEFAULT_FAILURE_THRESHOLD = 5;
const DEFAULT_COOLDOWN_MS = 30_000;

/**
 * Minimal, dependency-free circuit breaker tuned for a single-replica,
 * long-polling bot (in-memory state is correct here — one process owns it).
 *
 * States:
 *  - CLOSED:    requests flow; consecutive failures are counted.
 *  - OPEN:      requests are short-circuited until the cooldown elapses.
 *  - HALF_OPEN: a single probe request is admitted; its outcome decides
 *               whether to close (success) or re-open (failure).
 *
 * The OPEN→HALF_OPEN transition is computed lazily from `Date.now()` on each
 * `canRequest()` call rather than via a scheduled timer — simpler, and it makes
 * the breaker easy to test deterministically with fake timers.
 */
export class CircuitBreaker {
  private state: CircuitState = 'CLOSED';
  private consecutiveFailures = 0;
  private openedAt = 0;

  private readonly failureThreshold: number;
  private readonly cooldownMs: number;

  constructor(options: CircuitBreakerOptions = {}) {
    this.failureThreshold = options.failureThreshold ?? DEFAULT_FAILURE_THRESHOLD;
    this.cooldownMs = options.cooldownMs ?? DEFAULT_COOLDOWN_MS;
  }

  /**
   * Whether a request may proceed right now. Has a side effect: once the
   * cooldown has elapsed it flips OPEN→HALF_OPEN and admits exactly one probe.
   */
  canRequest(): boolean {
    if (this.state === 'OPEN') {
      if (Date.now() - this.openedAt >= this.cooldownMs) {
        // Cooldown elapsed: admit a single probe.
        this.state = 'HALF_OPEN';
        return true;
      }
      return false;
    }
    // While HALF_OPEN a probe is already in flight — admit nothing else until
    // its outcome (onSuccess/onFailure) resolves the state.
    if (this.state === 'HALF_OPEN') {
      return false;
    }
    return true;
  }

  // A successful infrastructure outcome: reset the breaker to CLOSED.
  onSuccess(): void {
    this.state = 'CLOSED';
    this.consecutiveFailures = 0;
  }

  // An infrastructure failure. From HALF_OPEN a single failure re-opens the
  // breaker; from CLOSED it trips once the threshold of consecutive failures
  // is reached.
  onFailure(): void {
    if (this.state === 'HALF_OPEN') {
      this.open();
      return;
    }
    this.consecutiveFailures += 1;
    if (this.consecutiveFailures >= this.failureThreshold) {
      this.open();
    }
  }

  getState(): CircuitState {
    return this.state;
  }

  private open(): void {
    this.state = 'OPEN';
    this.openedAt = Date.now();
    this.consecutiveFailures = 0;
  }
}
