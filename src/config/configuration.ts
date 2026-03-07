export default () => ({
  port: parseInt(process.env.PORT || '3000', 10),
  botToken: process.env.BOT_TOKEN,
  tiktokApiKey: process.env.TIKTOK_API_KEY,
  nodeEnv: process.env.NODE_ENV || 'development',
});
