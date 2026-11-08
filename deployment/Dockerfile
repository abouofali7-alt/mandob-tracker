# Multi-stage Dockerfile for Mandob Tracker System
FROM node:20-alpine AS builder

WORKDIR /app/client
COPY client/package*.json ./
RUN npm install
COPY client/ ./
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app

COPY server/package*.json ./server/
WORKDIR /app/server
RUN npm install --production

COPY server/ ./
COPY --from=builder /app/client/dist /app/client/dist

ENV PORT=5000
ENV NODE_ENV=production
EXPOSE 5000

CMD ["node", "src/server.js"]
