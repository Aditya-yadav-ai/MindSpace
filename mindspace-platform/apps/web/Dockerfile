FROM node:22-alpine AS base
WORKDIR /app

COPY package.json turbo.json tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY packages/db/package.json ./packages/db/package.json
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY apps/extension/package.json ./apps/extension/package.json

RUN npm install --workspace=@mindspace/shared --workspace=@mindspace/web

COPY packages/shared ./packages/shared
COPY apps/web ./apps/web

RUN npm --workspace=@mindspace/shared run build && npm --workspace=@mindspace/web run build

EXPOSE 3000
CMD ["npm", "--workspace=@mindspace/web", "run", "start"]
