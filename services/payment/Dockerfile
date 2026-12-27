# Build from the repository root so npm workspaces and package-lock.json are available:
#   docker build -f services/payment/Dockerfile -t cinema-payment .

FROM node:22-alpine AS deps
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY services/api/package.json services/api/
COPY services/payment/package.json services/payment/
COPY services/notification/package.json services/notification/
COPY client/package.json client/

RUN npm ci --omit=dev --workspace=@cinema/payment --include-workspace-root=false --ignore-scripts

FROM node:22-alpine AS runtime
ENV NODE_ENV=production \
    PORT=3001
WORKDIR /app

COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node packages/shared packages/shared
COPY --chown=node:node services/payment services/payment

USER node
EXPOSE 3001

HEALTHCHECK --interval=10s --timeout=5s --retries=5 --start-period=15s \
  CMD node -e "fetch('http://localhost:' + process.env.PORT + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["npm", "start", "--workspace=@cinema/payment"]
