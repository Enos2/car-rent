# Project: Via Nostra
# File: backend/Dockerfile
# Purpose: Builds a small production image of the Via Nostra API. Build it from the
#          backend folder: docker build -t vianostra-api .
#          It runs as a normal user, not as the administrator, and the host checks
#          /api/v1/ready to know when it can receive customers.

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY migrations ./migrations
RUN mkdir -p uploads && chown -R node:node /app
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3001/api/v1/ready || exit 1
CMD ["node", "dist/server.js"]

# File: backend/Dockerfile
# END OF FILE