FROM node:22-bookworm-slim
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm install --no-audit --no-fund --legacy-peer-deps
COPY backend/ ./
RUN export DATABASE_URL="postgresql://build:build@127.0.0.1:5432/build?schema=public" && npx prisma generate && npm run build && npm prune --omit=dev
COPY frontend/ /app/frontend/
RUN mkdir -p /app/backend/storage && chown -R node:node /app/backend/storage
USER node
ENV NODE_ENV=production
EXPOSE 8000
CMD ["npm", "start"]
