# Project: Via Nostra
# File: backend/Dockerfile
# Purpose: Builds a small production image of the Via Nostra API. Build it from the
#          backend folder: docker build -t vianostra-api .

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
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY migrations ./migrations
RUN mkdir -p uploads && chown -R node:node /app
USER node
EXPOSE 3001
CMD ["node", "dist/server.js"]

# File: backend/Dockerfile
# END OF FILE