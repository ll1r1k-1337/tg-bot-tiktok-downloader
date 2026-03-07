# Этап 1: Сборка
FROM node:18-alpine AS builder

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
FROM node:18-alpine

WORKDIR /usr/src/app

# Устанавливаем production-зависимости (игнорируя devDependencies)
COPY package*.json ./
RUN npm ci --omit=dev

# Копируем собранный проект из первого этапа
COPY --from=builder /usr/src/app/dist ./dist

# Указываем порт для Koyeb healthchecks
EXPOSE 3000

# Запускаем приложение
CMD ["npm", "run", "start:prod"]
