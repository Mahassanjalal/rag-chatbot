FROM node:22-bookworm-slim AS base
WORKDIR /app/backend
ENV NODE_ENV=production
COPY backend/package*.json ./
RUN npm install --no-audit --no-fund
COPY backend/ ./
RUN npx prisma generate && npm run build
COPY frontend/ /app/frontend/
RUN mkdir -p /app/backend/storage
EXPOSE 8000
CMD ["npm", "start"]
