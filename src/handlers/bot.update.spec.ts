import { BotUpdate } from './bot.update';
import { TiktokService } from '../services/tiktok.service';

type MockCtx = {
  reply: jest.Mock;
  sendChatAction: jest.Mock;
  replyWithVideo: jest.Mock;
  from?: { id: number };
  message?: any;
};

function makeCtx(overrides: Partial<MockCtx> = {}): MockCtx {
  return {
    reply: jest.fn().mockResolvedValue(undefined),
    sendChatAction: jest.fn().mockResolvedValue(undefined),
    replyWithVideo: jest.fn().mockResolvedValue(undefined),
    from: { id: 42 },
    message: { text: '', entities: [] },
    ...overrides,
  };
}

function repliesOf(ctx: MockCtx): string {
  return ctx.reply.mock.calls.map((c) => c[0]).join(' | ');
}

describe('BotUpdate', () => {
  let handler: BotUpdate;
  let service: { resolveVideo: jest.Mock };
  let loggerError: jest.SpyInstance;

  beforeEach(() => {
    service = { resolveVideo: jest.fn() };
    handler = new BotUpdate(service as unknown as TiktokService);
    loggerError = jest
      .spyOn(handler['logger'], 'error')
      .mockImplementation(() => undefined);
  });

  describe('onMessage', () => {
    it('rejects a message with no TikTok URL and does not call the service', async () => {
      const ctx = makeCtx({ message: { text: 'просто текст', entities: [] } });
      await handler.onMessage('просто текст', ctx as any);

      expect(repliesOf(ctx)).toContain('корректную ссылку');
      expect(service.resolveVideo).not.toHaveBeenCalled();
    });

    it('resolves a bare URL and sends the video', async () => {
      service.resolveVideo.mockResolvedValue({ status: 'ok', url: 'https://cdn/x.mp4' });
      const ctx = makeCtx({
        message: { text: 'https://vm.tiktok.com/abc', entities: [] },
      });

      await handler.onMessage('https://vm.tiktok.com/abc', ctx as any);

      expect(service.resolveVideo).toHaveBeenCalledWith('https://vm.tiktok.com/abc');
      expect(ctx.sendChatAction).toHaveBeenCalledWith('upload_video');
      expect(ctx.replyWithVideo).toHaveBeenCalledWith({ url: 'https://cdn/x.mp4' });
    });

    it('extracts the URL when surrounded by other text', async () => {
      service.resolveVideo.mockResolvedValue({ status: 'ok', url: 'x' });
      const text = 'смотри это https://vm.tiktok.com/abc круто';
      const ctx = makeCtx({ message: { text, entities: [] } });

      await handler.onMessage(text, ctx as any);

      expect(service.resolveVideo).toHaveBeenCalledWith('https://vm.tiktok.com/abc');
    });

    it('extracts the URL from a Telegram "url" entity', async () => {
      service.resolveVideo.mockResolvedValue({ status: 'ok', url: 'x' });
      const link = 'https://vm.tiktok.com/abc';
      // Wrap in parens so the entity slice (clean) differs from what the
      // greedy regex fallback would capture ("...abc)") — proving the entity
      // branch, not the fallback, produced the result.
      const text = `(${link})`;
      const entities = [
        { type: 'url', offset: text.indexOf(link), length: link.length },
      ];
      const ctx = makeCtx({ message: { text, entities } });

      await handler.onMessage(text, ctx as any);

      expect(service.resolveVideo).toHaveBeenCalledWith(link);
    });

    it('strips trailing punctuation when scanning raw text', async () => {
      service.resolveVideo.mockResolvedValue({ status: 'ok', url: 'x' });
      const text = 'смотри https://vm.tiktok.com/abc).';
      const ctx = makeCtx({ message: { text, entities: [] } });

      await handler.onMessage(text, ctx as any);

      expect(service.resolveVideo).toHaveBeenCalledWith('https://vm.tiktok.com/abc');
    });

    it('still sends the video when the message has no user id', async () => {
      service.resolveVideo.mockResolvedValue({ status: 'ok', url: 'x' });
      const ctx = makeCtx({
        from: undefined,
        message: { text: 'https://vm.tiktok.com/abc', entities: [] },
      });

      await handler.onMessage('https://vm.tiktok.com/abc', ctx as any);

      expect(ctx.replyWithVideo).toHaveBeenCalledWith({ url: 'x' });
    });

    it('keeps the chat action alive while a download is in flight', async () => {
      jest.useFakeTimers();
      try {
        let resolveVideo!: (value: unknown) => void;
        service.resolveVideo.mockReturnValue(
          new Promise((resolve) => {
            resolveVideo = resolve;
          }),
        );
        const ctx = makeCtx({
          message: { text: 'https://vm.tiktok.com/abc', entities: [] },
        });

        const inFlight = handler.onMessage('https://vm.tiktok.com/abc', ctx as any);
        // Let the initial reply + sendChatAction settle and the interval arm.
        await Promise.resolve();
        await Promise.resolve();
        const initialCalls = ctx.sendChatAction.mock.calls.length;

        await jest.advanceTimersByTimeAsync(4000);
        expect(ctx.sendChatAction.mock.calls.length).toBeGreaterThan(initialCalls);
        expect(ctx.sendChatAction).toHaveBeenLastCalledWith('upload_video');

        resolveVideo({ status: 'ok', url: 'x' });
        await inFlight;

        // finally{} cleared the interval — no further refreshes.
        const callsAfterDone = ctx.sendChatAction.mock.calls.length;
        await jest.advanceTimersByTimeAsync(8000);
        expect(ctx.sendChatAction.mock.calls.length).toBe(callsAfterDone);
      } finally {
        jest.useRealTimers();
      }
    });

    it('extracts the hyperlink target from a "text_link" entity', async () => {
      service.resolveVideo.mockResolvedValue({ status: 'ok', url: 'x' });
      const text = 'клик';
      const entities = [
        { type: 'text_link', offset: 0, length: 4, url: 'https://vm.tiktok.com/abc' },
      ];
      const ctx = makeCtx({ message: { text, entities } });

      await handler.onMessage(text, ctx as any);

      expect(service.resolveVideo).toHaveBeenCalledWith('https://vm.tiktok.com/abc');
    });

    it.each([
      ['RATE_LIMITED', 'перегружен'],
      ['TIMEOUT', 'не отвечает'],
      ['NETWORK', 'не отвечает'],
      ['TOO_LARGE', 'слишком большое'],
      ['NOT_FOUND', 'удалено'],
      ['UNKNOWN', 'удалено'],
    ])('maps failure %s to a tailored message', async (reason, fragment) => {
      service.resolveVideo.mockResolvedValue({ status: 'error', reason });
      const ctx = makeCtx({
        message: { text: 'https://vm.tiktok.com/abc', entities: [] },
      });

      await handler.onMessage('https://vm.tiktok.com/abc', ctx as any);

      expect(ctx.replyWithVideo).not.toHaveBeenCalled();
      expect(repliesOf(ctx)).toContain(fragment);
    });

    it('handles a thrown send error gracefully and logs it', async () => {
      service.resolveVideo.mockResolvedValue({ status: 'ok', url: 'x' });
      const ctx = makeCtx({
        message: { text: 'https://vm.tiktok.com/abc', entities: [] },
        replyWithVideo: jest.fn().mockRejectedValue(new Error('telegram down')),
      });

      await handler.onMessage('https://vm.tiktok.com/abc', ctx as any);

      expect(repliesOf(ctx)).toContain('непредвиденная ошибка');
      expect(loggerError).toHaveBeenCalled();
    });

    it('blocks a concurrent request from the same user', async () => {
      let resolveFirst!: (value: unknown) => void;
      service.resolveVideo.mockReturnValue(
        new Promise((resolve) => {
          resolveFirst = resolve;
        }),
      );
      const ctx = makeCtx();

      const first = handler.onMessage('https://vm.tiktok.com/a', ctx as any);
      const second = handler.onMessage('https://vm.tiktok.com/b', ctx as any);

      await second;
      expect(repliesOf(ctx)).toContain('Подождите');
      expect(service.resolveVideo).toHaveBeenCalledTimes(1);

      resolveFirst({ status: 'ok', url: 'x' });
      await first;
    });

    it('blocks a second request from the same user within the cooldown window', async () => {
      jest.useFakeTimers();
      try {
        service.resolveVideo.mockResolvedValue({ status: 'ok', url: 'x' });
        const ctx = makeCtx();

        // First request completes (in-flight clears), so the second is gated by
        // cooldown — not the in-flight guard.
        await handler.onMessage('https://vm.tiktok.com/a', ctx as any);
        expect(service.resolveVideo).toHaveBeenCalledTimes(1);

        // Second request 1s later: still inside the 3s window -> blocked.
        await jest.advanceTimersByTimeAsync(1000);
        await handler.onMessage('https://vm.tiktok.com/b', ctx as any);
        expect(repliesOf(ctx)).toContain('Слишком часто');
        expect(service.resolveVideo).toHaveBeenCalledTimes(1);

        // After the full interval has elapsed, the next request goes through.
        await jest.advanceTimersByTimeAsync(3000);
        await handler.onMessage('https://vm.tiktok.com/c', ctx as any);
        expect(service.resolveVideo).toHaveBeenCalledTimes(2);
        expect(service.resolveVideo).toHaveBeenLastCalledWith('https://vm.tiktok.com/c');
      } finally {
        jest.useRealTimers();
      }
    });

    it('prunes a stale cooldown entry when another user sends a request', async () => {
      jest.useFakeTimers();
      try {
        service.resolveVideo.mockResolvedValue({ status: 'ok', url: 'x' });
        const userA = makeCtx({
          from: { id: 1 },
          message: { text: 'https://vm.tiktok.com/a', entities: [] },
        });
        const userB = makeCtx({
          from: { id: 2 },
          message: { text: 'https://vm.tiktok.com/b', entities: [] },
        });

        await handler.onMessage('https://vm.tiktok.com/a', userA as any);
        expect(handler['lastRequestAt'].has(1)).toBe(true);

        // Let user A's entry age past the interval, then user B sends a request:
        // the prune on B's request must evict the now-meaningless A entry.
        await jest.advanceTimersByTimeAsync(3000);
        await handler.onMessage('https://vm.tiktok.com/b', userB as any);

        expect(handler['lastRequestAt'].has(1)).toBe(false);
        expect(handler['lastRequestAt'].has(2)).toBe(true);
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe('command handlers', () => {
    it('does not throw when /start reply fails', async () => {
      const ctx = makeCtx({ reply: jest.fn().mockRejectedValue(new Error('blocked')) });

      await expect(handler.onStart(ctx as any)).resolves.toBeUndefined();
      expect(loggerError).toHaveBeenCalled();
    });

    it('does not throw when /help reply fails', async () => {
      const ctx = makeCtx({ reply: jest.fn().mockRejectedValue(new Error('blocked')) });

      await expect(handler.onHelp(ctx as any)).resolves.toBeUndefined();
      expect(loggerError).toHaveBeenCalled();
    });
  });
});
