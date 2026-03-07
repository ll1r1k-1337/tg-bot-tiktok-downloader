import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(3000),
  BOT_TOKEN: z.string().min(1, 'BOT_TOKEN is required'),
  TIKTOK_API_KEY: z.string().min(1, 'TIKTOK_API_KEY is required'),
});

export function validate(config: Record<string, unknown>) {
  return envSchema.parse(config);
}
