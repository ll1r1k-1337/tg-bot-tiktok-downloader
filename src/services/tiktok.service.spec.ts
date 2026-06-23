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

  it('returns NOT_FOUND when the response body is empty', async () => {
    mockedAxios.post.mockResolvedValue({});

    await expect(service.resolveVideo('https://vm.tiktok.com/x')).resolves.toEqual({ status: 'error', reason: 'NOT_FOUND',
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

  describe('global concurrency cap', () => {
    it('rejects with BUSY (and skips axios) once MAX_CONCURRENT calls are in flight', async () => {
      // Hold the first 4 calls open: axios.post never resolves, so each keeps
      // its concurrency slot. The 5th must fail fast without touching axios.
      let releaseCount = 0;
      const releasers: Array<(value: unknown) => void> = [];
      mockedAxios.post.mockImplementation(
        () =>
          new Promise((resolve) => {
            releaseCount++;
            releasers.push(resolve);
          }) as any,
      );

      const inFlight = [
        service.resolveVideo('https://vm.tiktok.com/1'),
        service.resolveVideo('https://vm.tiktok.com/2'),
        service.resolveVideo('https://vm.tiktok.com/3'),
        service.resolveVideo('https://vm.tiktok.com/4'),
      ];
      // Let the four calls reach axios and occupy their slots.
      await Promise.resolve();
      expect(mockedAxios.post).toHaveBeenCalledTimes(4);

      // 5th call over the ceiling: immediate BUSY, no extra axios call.
      await expect(
        service.resolveVideo('https://vm.tiktok.com/5'),
      ).resolves.toEqual({ status: 'error', reason: 'BUSY' });
      expect(mockedAxios.post).toHaveBeenCalledTimes(4);

      // Release the held calls so a freed slot lets a new request through again.
      releasers.forEach((resolve) =>
        resolve({ data: { code: 0, data: { play: 'https://cdn.tikwm.com/v.mp4' } } }),
      );
      await Promise.all(inFlight);
      expect(releaseCount).toBe(4);

      // Swap the mock to a resolved value so the recovery call actually settles
      // (the pending-promise mock above would otherwise hang it forever).
      mockedAxios.post.mockResolvedValue({
        data: { code: 0, data: { play: 'https://cdn.tikwm.com/v.mp4' } },
      });
      await expect(
        service.resolveVideo('https://vm.tiktok.com/6'),
      ).resolves.toEqual({ status: 'ok', url: 'https://cdn.tikwm.com/v.mp4' });
      expect(mockedAxios.post).toHaveBeenCalledTimes(5);
    });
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
});
