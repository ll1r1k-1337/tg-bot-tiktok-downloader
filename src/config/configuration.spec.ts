import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import configuration from './configuration';
import { validate } from './validation';

describe('config wiring', () => {
  const ORIGINAL_ENV = process.env;

  afterEach(() => {
    process.env = ORIGINAL_ENV;
  });

  it('exposes botToken and a coerced numeric port from the factory', () => {
    process.env = { ...ORIGINAL_ENV, BOT_TOKEN: 'abc', PORT: '8080', NODE_ENV: 'test' };
    expect(configuration()).toEqual({
      botToken: 'abc',
      port: 8080,
      nodeEnv: 'test',
    });
  });

  it('fails fast at boot when BOT_TOKEN is missing', () => {
    const env = { ...ORIGINAL_ENV, NODE_ENV: 'test' };
    delete (env as Record<string, string>).BOT_TOKEN;
    process.env = env;
    // The config factory runs the same zod schema as validate(); a missing
    // token must throw and crash boot (documented intentional behaviour).
    expect(() => configuration()).toThrow();
  });

  it('resolves botToken (getOrThrow) and port the way app.module/main do', async () => {
    process.env = {
      ...ORIGINAL_ENV,
      BOT_TOKEN: 'test-token',
      PORT: '4321',
      NODE_ENV: 'test',
    };

    // Declared inside the test so ConfigModule.forRoot()'s eager validate()
    // runs after the env vars above are set.
    @Module({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, load: [configuration], validate }),
      ],
    })
    class TestConfigModule {}

    const app = await NestFactory.createApplicationContext(TestConfigModule, {
      logger: false,
      abortOnError: false,
    });

    const config = app.get(ConfigService);
    expect(config.getOrThrow<string>('botToken')).toBe('test-token');
    expect(config.get<number>('port')).toBe(4321);

    await app.close();
  });
});
