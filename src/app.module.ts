import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TelegrafModule } from 'nestjs-telegraf';
import configuration from './config/configuration';
import { validate } from './config/validation';
import { AppController } from './app.controller';
import { BotUpdate } from './handlers/bot.update';
import { TiktokService } from './services/tiktok.service';
import { BotHealthService } from './services/bot-health.service';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      validate,
    }),
    TelegrafModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => ({
        // getOrThrow returns a non-nullable string and fails fast if the token
        // is missing. Read the same camelCase key the config factory exposes
        // (consistent with how main.ts reads 'port').
        token: configService.getOrThrow<string>('botToken'),
      }),
      inject: [ConfigService],
    }),
  ],
  controllers: [AppController],
  providers: [BotUpdate, TiktokService, BotHealthService],
})
export class AppModule {}
