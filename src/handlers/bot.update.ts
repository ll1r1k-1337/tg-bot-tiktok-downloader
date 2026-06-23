import { Logger } from '@nestjs/common';
import { Update, Ctx, Start, Help, On, Message } from 'nestjs-telegraf';
import { Context } from 'telegraf';
import { TiktokService, VideoFailureReason } from '../services/tiktok.service';
import { extractTiktokUrl, MessageEntityLike } from '../utils/validation';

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
    const message = ctx.message as
      | { entities?: MessageEntityLike[] }
      | undefined;
    const url = extractTiktokUrl(text, message?.entities);

    if (!url) {
      await this.safeReply(
        ctx,
        '❌ Пожалуйста, отправьте корректную ссылку на TikTok.',
        'invalid-url',
      );
      return;
    }

    const userId = ctx.from?.id;
    if (userId !== undefined && this.inFlight.has(userId)) {
      await this.safeReply(
        ctx,
        '⏳ Подождите, пожалуйста — я ещё обрабатываю предыдущее видео.',
        'in-flight',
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

  private failureMessage(reason: VideoFailureReason): string {
    switch (reason) {
      case 'RATE_LIMITED':
        return '⏳ Сервис временно перегружен. Пожалуйста, попробуйте через минуту.';
      case 'TIMEOUT':
      case 'NETWORK':
        return '❌ Сервис не отвечает. Пожалуйста, попробуйте позже.';
      case 'TOO_LARGE':
        return '❌ Видео слишком большое для отправки через Telegram (более 20 МБ).';
      case 'NOT_FOUND':
      case 'UNKNOWN':
      default:
        return '❌ Не удалось получить видео. Возможно, оно удалено, аккаунт приватный или ссылка недействительна.';
    }
  }
}
