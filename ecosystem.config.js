module.exports = {
  apps: [
    {
      name: 'tiktok-bot',
      script: 'dist/main.js',
      // Resolve relative to this file so the app finds .env in the project
      // root no matter which directory `pm2 start` is invoked from
      // (@nestjs/config loads .env from process.cwd()).
      cwd: __dirname,
      // A long-polling bot must run as a single instance: a second getUpdates
      // consumer makes Telegram answer 409 Conflict. Do not switch to cluster
      // mode or raise instances (same constraint as replicas: 1 in the Helm
      // chart).
      instances: 1,
      exec_mode: 'fork',
      // pm2 defaults to 1.6s between SIGINT and SIGKILL; give the Nest
      // shutdown hooks time to stop long polling gracefully so the next
      // instance does not hit a 409 getUpdates conflict.
      kill_timeout: 10000,
      max_memory_restart: '300M',
      env: {
        // Takes precedence over NODE_ENV in .env (dotenv never overrides
        // variables already present in the environment).
        NODE_ENV: 'production',
      },
    },
  ],
};
