import { Telegraf } from 'telegraf';
import { BotHealthService } from './bot-health.service';

type MockBot = {
  telegram: { getMe: jest.Mock };
};

function makeBot(getMe: jest.Mock): MockBot {
  return { telegram: { getMe } };
}

function makeService(getMe: jest.Mock): {
  service: BotHealthService;
  warn: jest.SpyInstance;
} {
  const bot = makeBot(getMe) as unknown as Telegraf;
  const service = new BotHealthService(bot);
  const warn = jest
    .spyOn(service['logger'], 'warn')
    .mockImplementation(() => undefined);
  return { service, warn };
}

describe('BotHealthService', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('reports healthy during the startup grace window before any pulse', () => {
    const { service } = makeService(jest.fn());
    // No pulse has landed yet, but we just constructed it — within grace.
    expect(service.isHealthy()).toBe(true);
  });

  it('reports unhealthy once the startup grace window elapses with no pulse', () => {
    jest.useFakeTimers();
    const { service } = makeService(jest.fn());

    // Advance past the 60s grace window without a successful pulse.
    jest.advanceTimersByTime(61_000);
    expect(service.isHealthy()).toBe(false);
  });

  it('reports unhealthy within the grace window once the first pulse has failed', async () => {
    jest.useFakeTimers();
    const getMe = jest.fn().mockRejectedValue(new Error('401: Unauthorized'));
    const { service } = makeService(getMe);

    service.onApplicationBootstrap();
    // Let the immediate pulse settle (reject). We are still well inside the 60s
    // startup grace, but a heartbeat has now completed without success — a
    // revoked token must not be reported as healthy just because we booted.
    await jest.advanceTimersByTimeAsync(0);

    expect(getMe).toHaveBeenCalledTimes(1);
    expect(service.isHealthy()).toBe(false);

    service.onModuleDestroy();
  });

  it('becomes healthy after a successful heartbeat and stale afterwards', async () => {
    jest.useFakeTimers();
    const getMe = jest.fn().mockResolvedValue({ id: 1, is_bot: true });
    const { service } = makeService(getMe);

    service.onApplicationBootstrap();
    // Flush microtasks so the immediate pulse resolves and sets lastHealthyAt.
    await jest.advanceTimersByTimeAsync(0);

    expect(getMe).toHaveBeenCalledTimes(1);
    expect(service.isHealthy()).toBe(true);

    // Past the 60s startup grace, isHealthy() can only be true if the interval
    // kept landing real pulses — this is the assertion that proves a pulse
    // actually advanced lastHealthyAt.
    await jest.advanceTimersByTimeAsync(80_000);
    expect(service.isHealthy()).toBe(true);

    service.onModuleDestroy();
    // With no further pulses, the last one goes stale after the threshold.
    await jest.advanceTimersByTimeAsync(91_000);
    expect(service.isHealthy()).toBe(false);
  });

  it('does not throw and stays unadvanced when getMe rejects', async () => {
    jest.useFakeTimers();
    const getMe = jest.fn().mockRejectedValue(new Error('Unauthorized'));
    const { service, warn } = makeService(getMe);

    service.onApplicationBootstrap();
    // Flush microtasks so the rejected getMe propagates into the catch/warn.
    await jest.advanceTimersByTimeAsync(0);

    expect(getMe).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalled();

    // No successful pulse ever landed, so after grace it is unhealthy.
    service.onModuleDestroy();
    await jest.advanceTimersByTimeAsync(61_000);
    expect(service.isHealthy()).toBe(false);
  });

  it('treats a hung getMe as a timeout (no successful pulse)', async () => {
    jest.useFakeTimers();
    // getMe never resolves — simulates a network partition to Telegram.
    const getMe = jest.fn().mockReturnValue(new Promise(() => undefined));
    const { service, warn } = makeService(getMe);

    service.onApplicationBootstrap();
    // Drive the timeout race forward and let the rejection propagate.
    await jest.advanceTimersByTimeAsync(11_000);

    expect(warn).toHaveBeenCalled();
    expect(getMe).toHaveBeenCalledTimes(1);

    service.onModuleDestroy();
  });

  it('clears the heartbeat interval on destroy', async () => {
    jest.useFakeTimers();
    const getMe = jest.fn().mockResolvedValue({ id: 1 });
    const { service } = makeService(getMe);

    service.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(0);
    expect(getMe).toHaveBeenCalledTimes(1); // immediate pulse

    // One interval tick fires another pulse.
    await jest.advanceTimersByTimeAsync(30_000);
    expect(getMe).toHaveBeenCalledTimes(2);

    service.onModuleDestroy();

    // After destroy, advancing time must not fire further pulses.
    await jest.advanceTimersByTimeAsync(120_000);
    expect(getMe).toHaveBeenCalledTimes(2);
  });
});
