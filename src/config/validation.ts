import * as Joi from 'joi';

export const validationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),
  PORT: Joi.number().default(3000),
  BOT_TOKEN: Joi.string().required(),
  TIKTOK_API_KEY: Joi.string().required(),
});
