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
