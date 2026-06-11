# TikTok Downloader Telegram Bot

## 🎯 Обзор проекта

Telegram-бот для скачивания видео из TikTok **без водяных знаков**. Пользователь
отправляет боту ссылку на видео; бот валидирует URL, обращается к публичному API
[tikwm](https://www.tikwm.com) для получения прямой ссылки на медиафайл и
присылает видео обратно в чат.

Бот работает в режиме **long-polling** (через `nestjs-telegraf`) и дополнительно
поднимает небольшой HTTP-сервер (по умолчанию порт `3000`) с health-check
эндпоинтом — он нужен для проверок работоспособности на платформах вроде Koyeb.

Сообщения бота — на **русском языке**.

## 🛠 Технологический стек

* **Язык:** TypeScript (CommonJS, target ES2021)
* **Фреймворк:** [NestJS](https://nestjs.com) v11
* **Telegram:** `telegraf` v4 через `nestjs-telegraf`
* **HTTP-клиент:** `axios`
* **Валидация конфигурации:** `zod`
* **Тесты:** Jest + ts-jest
* **Линтинг и форматирование:** ESLint (flat config) + Prettier
* **Runtime:** Node.js >= 18

## 📁 Структура проекта

```
src/
├── main.ts                  # Bootstrap: создаёт Nest-приложение, поднимает HTTP-сервер
├── app.module.ts            # Корневой модуль: ConfigModule + TelegrafModule
├── app.controller.ts        # GET / — health-check ("Bot is running")
├── config/
│   ├── configuration.ts     # Маппинг env-переменных в типизированный конфиг
│   └── validation.ts        # zod-схема и validate() для env-переменных
├── handlers/
│   └── bot.update.ts        # Telegraf-хендлер: /start, /help, текстовые сообщения
├── services/
│   └── tiktok.service.ts    # Вызов tikwm API, возвращает прямую ссылку на видео
└── utils/
    └── validation.ts        # isValidTiktokUrl() — проверка URL/домена
```

## ⚙️ Локальный запуск

### 1. Переменные окружения

Скопируйте `.env.example` в `.env`:

```env
BOT_TOKEN=your_telegram_bot_token_here   # обязательно; получите у @BotFather
NODE_ENV=development                      # development | production | test
PORT=3000                                 # опционально, по умолчанию 3000
```

> Env-переменные валидируются при старте zod-схемой (`src/config/validation.ts`).
> Пустой или отсутствующий `BOT_TOKEN` приведёт к падению при загрузке — это
> ожидаемое поведение.

### 2. Установка и запуск

```bash
npm install          # установка зависимостей
npm run start:dev    # запуск в watch-режиме (разработка)
npm run start        # обычный запуск
npm run build        # сборка в dist/
npm run start:prod   # запуск собранного кода: node dist/main
npm run lint         # ESLint с --fix
npm test             # запуск тестов (Jest)
npm run test:cov     # тесты с покрытием
```

## 🚀 Запуск через pm2

Для запуска на VPS/сервере без Docker удобно использовать [pm2](https://pm2.keymetrics.io)
(автоперезапуск при падении, логи, автостарт после перезагрузки). Конфигурация —
в `ecosystem.config.js` (приложение `tiktok-bot`).

```bash
npm install -g pm2             # pm2 ставится глобально, в зависимостях проекта его нет
npm ci && npm run build        # перед запуском нужен собранный dist/
npm run start:pm2              # эквивалент: pm2 start ecosystem.config.js
pm2 logs tiktok-bot            # логи
pm2 restart tiktok-bot         # перезапуск (например, после нового билда)
npm run stop:pm2               # остановка
npm run delete:pm2             # убрать бота из pm2 (см. нюанс про автостарт ниже)
```

Автостарт после перезагрузки сервера:

```bash
pm2 startup                    # печатает команду для настройки автозапуска — выполните её
pm2 save                       # сохранить текущий список процессов
```

> **Нюанс:** `pm2 stop` не убирает бота из списка, сохранённого `pm2 save`, —
> после перезагрузки сервера `pm2 resurrect` снова запустит «остановленного»
> бота. Для long-polling-бота это второй потребитель `getUpdates` и тот самый
> конфликт `409`, если бот к тому времени переехал в Docker/k8s. Чтобы убрать
> бота из pm2 насовсем: `npm run delete:pm2`, затем `pm2 save --force`
> (обычный `pm2 save` отказывается сохранять пустой список).

> На Windows `pm2 startup` не работает (`Init system not found`) — используйте
> [pm2-installer](https://github.com/jessety/pm2-installer) или настройте
> автозапуск средствами системы.

> **Важно:** бот работает в режиме long-polling, поэтому в конфиге жёстко задан
> **один** инстанс в `fork`-режиме. Не переводите его в `cluster` и не
> увеличивайте `instances` — второй экземпляр вызовет конфликт
> `409 getUpdates` у Telegram.

> `.env` подхватывается автоматически (`@nestjs/config`) из корня проекта —
> отдельно передавать переменные в pm2 не нужно. `NODE_ENV=production`
> выставляется самим конфигом pm2 и имеет приоритет над значением из `.env`.

## 🐳 Docker / деплой

```bash
docker compose up --build      # сборка и запуск локально через Docker
```

* `Dockerfile` — многоступенчатая сборка (Node 18 Alpine), запуск от
  непривилегированного пользователя `node`, `HEALTHCHECK` на health-эндпоинт.
* `docker-compose.yml` — собирает образ, пробрасывает `3000:3000`, загружает
  `.env`, `restart: unless-stopped`.
* Проект рассчитан на деплой в **Koyeb**; HTTP health-check эндпоинт нужен прежде
  всего для проверок платформы.

## 🤖 Поведение бота

1. **`/start`** — приветствие и просьба отправить ссылку на TikTok.
2. **`/help`** — краткая подсказка по использованию.
3. **Текстовое сообщение:**
   * URL проверяется через `isValidTiktokUrl()` (хосты `tiktok.com` и любые его
     поддомены: `www.`, `vm.`, `vt.`, `m.` и т.д.).
   * При невалидной ссылке — сообщение об ошибке.
   * При валидной — статус *«⏳ Скачиваю видео…»*, затем запрос к tikwm и отправка
     видео через `ctx.replyWithVideo()`.
   * При ошибке API (видео удалено, приватный аккаунт, лимиты, таймаут) —
     понятное сообщение об ошибке.
