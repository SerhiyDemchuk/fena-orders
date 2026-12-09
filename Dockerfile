FROM node:24-slim
WORKDIR /app

# openssl is needed by Prisma tooling / openssl нужен инструментам Prisma
RUN apt-get update && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm ci

COPY . .
RUN npx prisma generate