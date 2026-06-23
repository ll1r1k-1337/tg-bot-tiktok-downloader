import {
  Controller,
  Get,
  ServiceUnavailableException,
} from '@nestjs/common';
import { BotHealthService } from './services/bot-health.service';

@Controller()
export class AppController {
  constructor(private readonly botHealth: BotHealthService) {}

  @Get()
  getHealthCheck(): string {
    // Surface a real liveness signal: if the bot can no longer reach Telegram
    // (revoked token, network partition), report 503 so the Kubernetes liveness
    // probe / Docker HEALTHCHECK restarts the single-replica pod. The process
    // being up is not enough — long polling can be silently dead.
    if (!this.botHealth.isHealthy()) {
      throw new ServiceUnavailableException('Bot is not reaching Telegram');
    }
    return 'Bot is running';
  }
}
