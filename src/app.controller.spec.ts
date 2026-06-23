import { ServiceUnavailableException } from '@nestjs/common';
import { AppController } from './app.controller';
import { BotHealthService } from './services/bot-health.service';

function makeController(isHealthy: boolean): AppController {
  const botHealth = { isHealthy: () => isHealthy } as unknown as BotHealthService;
  return new AppController(botHealth);
}

describe('AppController', () => {
  it('returns a health-check string when the bot is healthy', () => {
    const controller = makeController(true);
    expect(controller.getHealthCheck()).toBe('Bot is running');
  });

  it('throws 503 when the bot is not reaching Telegram', () => {
    const controller = makeController(false);
    expect(() => controller.getHealthCheck()).toThrow(
      ServiceUnavailableException,
    );
  });
});
