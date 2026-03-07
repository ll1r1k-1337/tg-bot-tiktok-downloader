import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  // Optional, but allows to expose healthchecks or other http endpoints if needed
  await app.listen(process.env.PORT ?? 3000);
  console.log('Bot is running');
}
bootstrap();
