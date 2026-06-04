import { Logger } from '@nestjs/common';
import { Update, Ctx, Start, Help, On, Message } from 'nestjs-telegraf';
import { Context } from 'telegraf';
import { TiktokService } from '../services/tiktok.service';
import { isValidTiktokUrl } from '../utils/validation';

@Update()
export class BotUpdate {
  private readonly logger = new Logger(BotUpdate.name);

  constructor(private readonly tiktokService: TiktokService) {}

  @Start()
  async onStart(@Ctx() ctx: Context) {
    await ctx.reply('Привет! 👋 Отправь мне ссылку на видео из TikTok, и я скачаю его для тебя без водяных знаков.');
  }

  @Help()
  async onHelp(@Ctx() ctx: Context) {
    await ctx.reply('Отправь мне ссылку на видео из TikTok (например, https://vm.tiktok.com/...), и я пришлю тебе его без водяных знаков.');
  }

  @On('text')
  async onMessage(@Message('text') text: string, @Ctx() ctx: Context) {
    const url = text.trim();

    if (!isValidTiktokUrl(url)) {
      await ctx.reply('❌ Пожалуйста, отправьте корректную ссылку на TikTok.');
      return;
    }

    try {
      await ctx.reply('⏳ Скачиваю видео...');
      await ctx.sendChatAction('upload_video');

      const videoUrl = await this.tiktokService.getVideoUrl(url);

      if (!videoUrl) {
        await ctx.reply('❌ Произошла ошибка при получении видео. Возможно, видео удалено, аккаунт приватный или ссылка недействительна.');
        return;
      }

      await ctx.replyWithVideo({ url: videoUrl });
    } catch (error) {
      this.logger.error(
        'Failed to send video',
        error instanceof Error ? error.stack : String(error),
      );
      await ctx.reply('❌ Произошла непредвиденная ошибка при отправке видео. Попробуйте позже.');
    }
  }
}
