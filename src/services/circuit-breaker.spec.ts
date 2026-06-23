import { CircuitBreaker } from './circuit-breaker';

describe('CircuitBreaker', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  function tripOpen(breaker: CircuitBreaker, threshold = 3) {
    for (let i = 0; i < threshold; i++) {
      expect(breaker.canRequest()).toBe(true);
      breaker.onFailure();
    }
  }

  it('starts CLOSED and admits requests', () => {
    const breaker = new CircuitBreaker();
    expect(breaker.getState()).toBe('CLOSED');
    expect(breaker.canRequest()).toBe(true);
  });

  it('does not open before the failure threshold is reached', () => {
    const breaker = new CircuitBreaker({ failureThreshold: 3, cooldownMs: 1000 });
    breaker.onFailure();
    breaker.onFailure();
    expect(breaker.getState()).toBe('CLOSED');
    expect(breaker.canRequest()).toBe(true);
  });

  it('opens after the threshold of consecutive failures and short-circuits', () => {
    const breaker = new CircuitBreaker({ failureThreshold: 3, cooldownMs: 1000 });
    tripOpen(breaker, 3);
    expect(breaker.getState()).toBe('OPEN');
    expect(breaker.canRequest()).toBe(false);
  });

  it('resets the consecutive-failure count on success', () => {
    const breaker = new CircuitBreaker({ failureThreshold: 3, cooldownMs: 1000 });
    breaker.onFailure();
    breaker.onFailure();
    breaker.onSuccess(); // resets the streak
    breaker.onFailure();
    breaker.onFailure();
    expect(breaker.getState()).toBe('CLOSED');
    expect(breaker.canRequest()).toBe(true);
  });

  it('stays OPEN until the cooldown elapses, then admits one HALF_OPEN probe', () => {
    const breaker = new CircuitBreaker({ failureThreshold: 3, cooldownMs: 30_000 });
    tripOpen(breaker, 3);

    // Before cooldown: still short-circuiting.
    jest.advanceTimersByTime(29_999);
    expect(breaker.canRequest()).toBe(false);
    expect(breaker.getState()).toBe('OPEN');

    // After cooldown: exactly one probe is admitted (HALF_OPEN).
    jest.advanceTimersByTime(1);
    expect(breaker.canRequest()).toBe(true);
    expect(breaker.getState()).toBe('HALF_OPEN');

    // No second probe while the first is in flight.
    expect(breaker.canRequest()).toBe(false);
  });

  it('closes when the HALF_OPEN probe succeeds', () => {
    const breaker = new CircuitBreaker({ failureThreshold: 3, cooldownMs: 30_000 });
    tripOpen(breaker, 3);
    jest.advanceTimersByTime(30_000);

    expect(breaker.canRequest()).toBe(true); // probe admitted
    breaker.onSuccess();

    expect(breaker.getState()).toBe('CLOSED');
    expect(breaker.canRequest()).toBe(true);
  });

  it('re-opens immediately when the HALF_OPEN probe fails', () => {
    const breaker = new CircuitBreaker({ failureThreshold: 3, cooldownMs: 30_000 });
    tripOpen(breaker, 3);
    jest.advanceTimersByTime(30_000);

    expect(breaker.canRequest()).toBe(true); // probe admitted
    breaker.onFailure(); // probe failed

    expect(breaker.getState()).toBe('OPEN');
    expect(breaker.canRequest()).toBe(false);

    // And it honours the cooldown again from the moment it re-opened.
    jest.advanceTimersByTime(30_000);
    expect(breaker.canRequest()).toBe(true);
    expect(breaker.getState()).toBe('HALF_OPEN');
  });

  it('uses sane defaults (threshold 5, cooldown 30s)', () => {
    const breaker = new CircuitBreaker();
    for (let i = 0; i < 4; i++) breaker.onFailure();
    expect(breaker.getState()).toBe('CLOSED'); // not yet
    breaker.onFailure();
    expect(breaker.getState()).toBe('OPEN'); // 5th failure trips it

    jest.advanceTimersByTime(29_999);
    expect(breaker.canRequest()).toBe(false);
    jest.advanceTimersByTime(1);
    expect(breaker.canRequest()).toBe(true);
  });
});
