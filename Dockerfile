# Этап 1: Сборка
FROM node:22-alpine AS builder

WORKDIR /usr/src/app

# Копируем файлы для установки зависимостей
COPY package*.json ./

# Устанавливаем все зависимости (включая devDependencies для сборки)
RUN npm ci

# Копируем исходный код
COPY . .

# Собираем приложение
RUN npm run build

# Этап 2: Продакшен
FROM node:22-alpine

WORKDIR /usr/src/app

# Устанавливаем production-зависимости (игнорируя devDependencies)
COPY package*.json ./
RUN npm ci --omit=dev

# Копируем собранный проект из первого этапа
COPY --from=builder /usr/src/app/dist ./dist

# Указываем порт для Koyeb healthchecks
EXPOSE 3000

# Проверка работоспособности через health-check эндпоинт.
# GET / отвечает 503, если бот потерял связь с Telegram (отозван токен /
# сетевой раздел). На Kubernetes/Koyeb это проваливает liveness-пробу и
# перезапускает под; под голым `docker compose` (restart: unless-stopped)
# HEALTHCHECK лишь помечает контейнер unhealthy в `docker ps` — авто-рестарта
# по статусу здоровья нет (только по выходу процесса).
# Используем тот же порт, что и приложение (PORT), с дефолтом 3000.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider "http://localhost:${PORT:-3000}/" || exit 1

# Запускаем от непривилегированного пользователя (есть в образе node:alpine)
USER node

# Запускаем node напрямую, чтобы он был PID 1 и получал SIGTERM/SIGINT
# (npm не пробрасывает сигналы в дочерний процесс, мешая graceful shutdown).
CMD ["node", "dist/main"]
