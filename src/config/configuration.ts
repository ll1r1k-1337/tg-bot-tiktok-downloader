import { envSchema } from './validation';

export default () => {
  // Reuse the zod schema as the single source of truth for parsing/coercion
  // (number coercion, defaults) instead of re-parsing env vars by hand.
  const env = envSchema.parse(process.env);

  return {
    port: env.PORT,
    botToken: env.BOT_TOKEN,
    nodeEnv: env.NODE_ENV,
  };
};
