import { Logger } from '@nestjs/common';
import { Update, Ctx, Start, Help, On, Message } from 'nestjs-telegraf';
import { Context } from 'telegraf';
import { TiktokService, VideoFailureReason } from '../services/tiktok.service';
import { isValidTiktokUrl } from '../utils/validation';

interface MessageEntity {
  type: string;
  offset: number;
  length: number;
  url?: string;
}

@Update()
export class BotUpdate {
  private readonly logger = new Logger(BotUpdate.name);
  // Per-user in-flight guard: stops one user from triggering several concurrent
  // downloads (and hammering the tikwm API) by spamming links.
  private readonly inFlight = new Set<number>();

  constructor(private readonly tiktokService: TiktokService) {}

  @Start()
  async onStart(@Ctx() ctx: Context) {
    await this.safeReply(
      ctx,
      'Привет! 👋 Отправь мне ссылку на видео из TikTok, и я скачаю его для тебя без водяных знаков.',
      'start',
    );
  }

  @Help()
  async onHelp(@Ctx() ctx: Context) {
    await this.safeReply(
      ctx,
      'Отправь мне ссылку на видео из TikTok (например, https://vm.tiktok.com/...), и я пришлю тебе его без водяных знаков.',
      'help',
    );
  }

  @On('text')
  async onMessage(@Message('text') text: string, @Ctx() ctx: Context) {
    const url = this.extractTiktokUrl(text, ctx);

    if (!url) {
      await ctx.reply('❌ Пожалуйста, отправьте корректную ссылку на TikTok.');
      return;
    }

    const userId = ctx.from?.id;
    if (userId !== undefined && this.inFlight.has(userId)) {
      await ctx.reply(
        '⏳ Подождите, пожалуйста — я ещё обрабатываю предыдущее видео.',
      );
      return;
    }
    if (userId !== undefined) {
      this.inFlight.add(userId);
    }

    let keepAlive: ReturnType<typeof setInterval> | undefined;
    try {
      await ctx.reply('⏳ Скачиваю видео...');
      await ctx.sendChatAction('upload_video');
      // The chat action expires after ~5s; refresh it while the download runs.
      keepAlive = setInterval(() => {
        void ctx.sendChatAction('upload_video').catch(() => undefined);
      }, 4000);

      const result = await this.tiktokService.resolveVideo(url);

      if (result.status === 'ok') {
        await ctx.replyWithVideo({ url: result.url });
      } else {
        await ctx.reply(this.failureMessage(result.reason));
      }
    } catch (error) {
      this.logger.error(
        'Failed to send video',
        error instanceof Error ? error.stack : String(error),
      );
      await ctx.reply(
        '❌ Произошла непредвиденная ошибка при отправке видео. Попробуйте позже.',
      );
    } finally {
      if (keepAlive) {
        clearInterval(keepAlive);
      }
      if (userId !== undefined) {
        this.inFlight.delete(userId);
      }
    }
  }

  private async safeReply(ctx: Context, text: string, context: string) {
    try {
      await ctx.reply(text);
    } catch (error) {
      this.logger.error(
        `Failed to reply (${context})`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  // Real-world shares wrap the link in extra text. Pull URL candidates from
  // Telegram message entities first (exact offsets / hyperlink targets), then
  // fall back to scanning the raw text, and validate each against the
  // anti-look-alike check. Only the first valid TikTok URL is used.
  private extractTiktokUrl(text: string, ctx: Context): string | null {
    const safeText = typeof text === 'string' ? text : '';
    const candidates: string[] = [];

    const message = ctx.message as { entities?: MessageEntity[] } | undefined;
    for (const entity of message?.entities ?? []) {
      if (entity.type === 'url') {
        candidates.push(
          safeText.slice(entity.offset, entity.offset + entity.length),
        );
      } else if (entity.type === 'text_link' && entity.url) {
        candidates.push(entity.url);
      }
    }

    const matches = safeText.match(/https?:\/\/[^\s]+/g);
    if (matches) {
      // Strip trailing punctuation the greedy scan may have swallowed
      // (e.g. "...abc)." or "...abc,"). Entity candidates above are already
      // clean, so this only touches raw-text matches.
      candidates.push(...matches.map((m) => m.replace(/[).,!?;:'"\]]+$/, '')));
    }
    candidates.push(safeText.trim());

    for (const candidate of candidates) {
      if (isValidTiktokUrl(candidate)) {
        return candidate;
      }
    }
    return null;
  }

  private failureMessage(reason: VideoFailureReason): string {
    switch (reason) {
      case 'RATE_LIMITED':
        return '⏳ Сервис временно перегружен. Пожалуйста, попробуйте через минуту.';
      case 'TIMEOUT':
      case 'NETWORK':
        return '❌ Сервис не отвечает. Пожалуйста, попробуйте позже.';
      case 'TOO_LARGE':
        return '❌ Видео слишком большое для отправки через Telegram (более 20 МБ).';
      case 'SERVICE_UNAVAILABLE':
        return '❌ Сервис временно недоступен. Пожалуйста, попробуйте позже.';
      case 'NOT_FOUND':
      case 'UNKNOWN':
      default:
        return '❌ Не удалось получить видео. Возможно, оно удалено, аккаунт приватный или ссылка недействительна.';
    }
  }
}
