import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const configService = app.get(ConfigService);
  const port = configService.get<number>('port') ?? 3000;

  // Enable lifecycle hooks so SIGTERM/SIGINT trigger a graceful shutdown.
  // nestjs-telegraf stops long polling (bot.stop()) on application shutdown,
  // which avoids a 409 getUpdates Conflict when the next instance starts.
  app.enableShutdownHooks();

  // Optional HTTP server, exposes the health-check endpoint for platform probes.
  await app.listen(port);
  Logger.log(`Bot is running on port ${port}`, 'Bootstrap');
}

bootstrap().catch((error) => {
  Logger.error(error, 'Bootstrap');
  process.exit(1);
});
