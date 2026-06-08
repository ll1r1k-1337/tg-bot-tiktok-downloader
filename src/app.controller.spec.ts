import { AppController } from './app.controller';

describe('AppController', () => {
  it('returns a health-check string', () => {
    const controller = new AppController();
    expect(controller.getHealthCheck()).toBe('Bot is running');
  });
});
