import axios from 'axios';
import { TiktokService } from './tiktok.service';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('TiktokService', () => {
  let service: TiktokService;

  beforeEach(() => {
    service = new TiktokService();
    jest.clearAllMocks();
    // Silence Nest Logger output during tests.
    jest.spyOn(service['logger'], 'error').mockImplementation(() => undefined);
    jest.spyOn(service['logger'], 'warn').mockImplementation(() => undefined);
  });

  it('returns the absolute play URL as-is', async () => {
    mockedAxios.post.mockResolvedValue({
      data: { code: 0, data: { play: 'https://cdn.tikwm.com/video.mp4' } },
    });

    await expect(service.resolveVideo('https://vm.tiktok.com/x')).resolves.toEqual({ status: 'ok', url: 'https://cdn.tikwm.com/video.mp4',
    });
  });

  it('prefixes the tikwm host for a relative play path', async () => {
    mockedAxios.post.mockResolvedValue({
      data: { code: 0, data: { play: '/video/123.mp4' } },
    });

    await expect(service.resolveVideo('https://vm.tiktok.com/x')).resolves.toEqual({ status: 'ok', url: 'https://www.tikwm.com/video/123.mp4',
    });
  });

  it('posts the url form-encoded, without an hd flag, with a timeout', async () => {
    mockedAxios.post.mockResolvedValue({
      data: { code: 0, data: { play: 'https://cdn.tikwm.com/v.mp4' } },
    });

    await service.resolveVideo('https://vm.tiktok.com/x');

    expect(mockedAxios.post).toHaveBeenCalledTimes(1);
    const [calledUrl, body, config] = mockedAxios.post.mock.calls[0];
    expect(calledUrl).toBe('https://www.tikwm.com/api/');
    expect(body).toBeInstanceOf(URLSearchParams);
    expect((body as URLSearchParams).get('url')).toBe('https://vm.tiktok.com/x');
    expect((body as URLSearchParams).has('hd')).toBe(false);
    expect(config).toEqual({ timeout: 7000 });
  });

  it('classifies a rate-limit message as RATE_LIMITED', async () => {
    mockedAxios.post.mockResolvedValue({
      data: { code: -1, msg: 'Free Api Limit, please try again later.' },
    });

    await expect(service.resolveVideo('https://vm.tiktok.com/x')).resolves.toEqual({ status: 'error', reason: 'RATE_LIMITED',
    });
  });

  it('classifies a non-limit error code as NOT_FOUND', async () => {
    mockedAxios.post.mockResolvedValue({
      data: { code: -1, msg: 'Url parsing is failed.' },
    });

    await expect(service.resolveVideo('https://vm.tiktok.com/x')).resolves.toEqual({ status: 'error', reason: 'NOT_FOUND',
    });
  });

  it('returns NOT_FOUND when play is missing', async () => {
    mockedAxios.post.mockResolvedValue({ data: { code: 0, data: {} } });

    await expect(service.resolveVideo('https://vm.tiktok.com/x')).resolves.toEqual({ status: 'error', reason: 'NOT_FOUND',
    });
  });

  it('returns NOT_FOUND when play is an empty string', async () => {
    mockedAxios.post.mockResolvedValue({ data: { code: 0, data: { play: '' } } });

    await expect(service.resolveVideo('https://vm.tiktok.com/x')).resolves.toEqual({ status: 'error', reason: 'NOT_FOUND',
    });
  });

  it('returns SERVICE_UNAVAILABLE when the response body is empty (no numeric code)', async () => {
    mockedAxios.post.mockResolvedValue({});

    await expect(service.resolveVideo('https://vm.tiktok.com/x')).resolves.toEqual({ status: 'error', reason: 'SERVICE_UNAVAILABLE',
    });
  });

  it('returns SERVICE_UNAVAILABLE for an HTML / non-JSON body (Cloudflare challenge), not NOT_FOUND', async () => {
    mockedAxios.post.mockResolvedValue({
      data: '<!DOCTYPE html><html><body>Just a moment...</body></html>',
      headers: { 'content-type': 'text/html' },
    });

    await expect(service.resolveVideo('https://vm.tiktok.com/x')).resolves.toEqual({ status: 'error', reason: 'SERVICE_UNAVAILABLE',
    });
  });

  it('returns TOO_LARGE when the reported size exceeds the Telegram URL limit', async () => {
    mockedAxios.post.mockResolvedValue({
      data: {
        code: 0,
        data: { play: 'https://cdn.tikwm.com/big.mp4', size: 25 * 1024 * 1024 },
      },
    });

    await expect(service.resolveVideo('https://vm.tiktok.com/x')).resolves.toEqual({ status: 'error', reason: 'TOO_LARGE',
    });
  });

  it('allows a video whose size is within the Telegram URL limit', async () => {
    mockedAxios.post.mockResolvedValue({
      data: {
        code: 0,
        data: { play: 'https://cdn.tikwm.com/ok.mp4', size: 5 * 1024 * 1024 },
      },
    });

    await expect(service.resolveVideo('https://vm.tiktok.com/x')).resolves.toEqual({ status: 'ok', url: 'https://cdn.tikwm.com/ok.mp4',
    });
  });

  it('rejects a non-http(s) play URL from the API as UNKNOWN', async () => {
    mockedAxios.post.mockResolvedValue({
      data: { code: 0, data: { play: 'ftp://evil.example/x.mp4' } },
    });

    await expect(service.resolveVideo('https://vm.tiktok.com/x')).resolves.toEqual({ status: 'error', reason: 'UNKNOWN',
    });
  });

  it('rejects an unparseable play value from the API as UNKNOWN', async () => {
    mockedAxios.post.mockResolvedValue({
      data: { code: 0, data: { play: 'not a url' } },
    });

    await expect(service.resolveVideo('https://vm.tiktok.com/x')).resolves.toEqual({
      status: 'error',
      reason: 'UNKNOWN',
    });
  });

  it('does not retry a non-transient error and returns UNKNOWN', async () => {
    mockedAxios.post.mockRejectedValue(new Error('boom'));

    await expect(service.resolveVideo('https://vm.tiktok.com/x')).resolves.toEqual({ status: 'error', reason: 'UNKNOWN',
    });
    expect(mockedAxios.post).toHaveBeenCalledTimes(1);
  });

  describe('transient failures (fake timers)', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('retries a timeout and then returns TIMEOUT', async () => {
      mockedAxios.post.mockRejectedValue({ code: 'ECONNABORTED', message: 'timeout' });

      const promise = service.resolveVideo('https://vm.tiktok.com/x');
      await jest.runAllTimersAsync();

      await expect(promise).resolves.toEqual({ status: 'error', reason: 'TIMEOUT' });
      expect(mockedAxios.post).toHaveBeenCalledTimes(3); // 1 + 2 retries
    });

    it('retries a network error and then returns NETWORK', async () => {
      mockedAxios.post.mockRejectedValue({ code: 'ECONNRESET', message: 'socket hang up' });

      const promise = service.resolveVideo('https://vm.tiktok.com/x');
      await jest.runAllTimersAsync();

      await expect(promise).resolves.toEqual({ status: 'error', reason: 'NETWORK' });
      expect(mockedAxios.post).toHaveBeenCalledTimes(3);
    });

    it('retries a 5xx response and then returns NETWORK', async () => {
      mockedAxios.post.mockRejectedValue({
        response: { status: 503 },
        message: 'Service Unavailable',
      });

      const promise = service.resolveVideo('https://vm.tiktok.com/x');
      await jest.runAllTimersAsync();

      await expect(promise).resolves.toEqual({ status: 'error', reason: 'NETWORK' });
      expect(mockedAxios.post).toHaveBeenCalledTimes(3);
    });

    it('maps a 429 response to RATE_LIMITED after retrying', async () => {
      mockedAxios.post.mockRejectedValue({
        response: { status: 429 },
        message: 'Too Many Requests',
      });

      const promise = service.resolveVideo('https://vm.tiktok.com/x');
      await jest.runAllTimersAsync();

      await expect(promise).resolves.toEqual({ status: 'error', reason: 'RATE_LIMITED' });
      expect(mockedAxios.post).toHaveBeenCalledTimes(3);
    });

    it('recovers when a transient failure is followed by success', async () => {
      mockedAxios.post
        .mockRejectedValueOnce({ code: 'ECONNRESET', message: 'reset' })
        .mockResolvedValueOnce({
          data: { code: 0, data: { play: 'https://cdn.tikwm.com/v.mp4' } },
        });

      const promise = service.resolveVideo('https://vm.tiktok.com/x');
      await jest.runAllTimersAsync();

      await expect(promise).resolves.toEqual({ status: 'ok', url: 'https://cdn.tikwm.com/v.mp4',
      });
      expect(mockedAxios.post).toHaveBeenCalledTimes(2);
    });
  });

  describe('circuit breaker', () => {
    const htmlResponse = {
      data: '<!DOCTYPE html>Just a moment...',
      headers: { 'content-type': 'text/html' },
    };
    const okResponse = {
      data: { code: 0, data: { play: 'https://cdn.tikwm.com/v.mp4' } },
    };

    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    // Drive N back-to-back infrastructure failures (HTML bodies: HTTP 200, so
    // no retry backoff to juggle) to trip the breaker OPEN.
    async function failNTimes(n: number) {
      mockedAxios.post.mockResolvedValue(htmlResponse);
      for (let i = 0; i < n; i++) {
        await service.resolveVideo('https://vm.tiktok.com/x');
      }
    }

    it('opens after 5 consecutive failures and short-circuits without calling axios', async () => {
      await failNTimes(5);
      expect(mockedAxios.post).toHaveBeenCalledTimes(5);

      mockedAxios.post.mockClear();
      // 6th request: breaker is OPEN, so axios must NOT be called.
      await expect(
        service.resolveVideo('https://vm.tiktok.com/x'),
      ).resolves.toEqual({ status: 'error', reason: 'SERVICE_UNAVAILABLE' });
      expect(mockedAxios.post).not.toHaveBeenCalled();
    });

    it('recovers after the cooldown: HALF_OPEN probe succeeds and closes the breaker', async () => {
      await failNTimes(5);
      mockedAxios.post.mockClear();

      // Still OPEN before the cooldown elapses — no axios call.
      await service.resolveVideo('https://vm.tiktok.com/x');
      expect(mockedAxios.post).not.toHaveBeenCalled();

      // After the 30s cooldown a single probe is admitted (HALF_OPEN).
      jest.advanceTimersByTime(30_000);
      mockedAxios.post.mockResolvedValue(okResponse);
      await expect(
        service.resolveVideo('https://vm.tiktok.com/x'),
      ).resolves.toEqual({ status: 'ok', url: 'https://cdn.tikwm.com/v.mp4' });
      expect(mockedAxios.post).toHaveBeenCalledTimes(1);

      // Probe succeeded → CLOSED again: subsequent requests flow normally.
      mockedAxios.post.mockClear();
      await service.resolveVideo('https://vm.tiktok.com/x');
      expect(mockedAxios.post).toHaveBeenCalledTimes(1);
    });

    it('re-opens when the HALF_OPEN probe fails', async () => {
      await failNTimes(5);
      jest.advanceTimersByTime(30_000);
      mockedAxios.post.mockClear();

      // Probe is admitted but fails again → straight back to OPEN.
      mockedAxios.post.mockResolvedValue(htmlResponse);
      await service.resolveVideo('https://vm.tiktok.com/x');
      expect(mockedAxios.post).toHaveBeenCalledTimes(1);

      mockedAxios.post.mockClear();
      await expect(
        service.resolveVideo('https://vm.tiktok.com/x'),
      ).resolves.toEqual({ status: 'error', reason: 'SERVICE_UNAVAILABLE' });
      expect(mockedAxios.post).not.toHaveBeenCalled();
    });

    it('does NOT open on valid application-level NOT_FOUND responses', async () => {
      mockedAxios.post.mockResolvedValue({
        data: { code: -1, msg: 'Url parsing is failed.' },
      });

      for (let i = 0; i < 10; i++) {
        await expect(
          service.resolveVideo('https://vm.tiktok.com/x'),
        ).resolves.toEqual({ status: 'error', reason: 'NOT_FOUND' });
      }
      // Every request reached axios — a valid JSON answer never trips the breaker.
      expect(mockedAxios.post).toHaveBeenCalledTimes(10);
    });
  });
});
