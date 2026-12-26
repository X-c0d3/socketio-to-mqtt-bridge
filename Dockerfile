FROM node:20-alpine AS builder

WORKDIR /app

RUN apk add openssl busybox-extras curl

COPY package*.json ./
RUN npm install
COPY . .
RUN npm run build

FROM node:20-alpine

WORKDIR /app
ENV NODE_ENV=production
ENV TZ=Asia/Bangkok

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json

CMD ["node", "dist/src/index.js"]
