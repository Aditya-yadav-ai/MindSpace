FROM node:22-alpine AS base
WORKDIR /app

COPY package.json pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/db/package.json ./packages/db/
COPY apps/api/package.json ./apps/api/

RUN npm install --workspaces --include-workspace-root

COPY packages/shared ./packages/shared
COPY packages/db ./packages/db
COPY apps/api ./apps/api

RUN npm --workspace=@mindspace/shared run build && npm --workspace=@mindspace/db run build && npm --workspace=@mindspace/api run build

EXPOSE 4000
CMD ["node", "apps/api/dist/index.js"]
