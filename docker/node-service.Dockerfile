# Shared image for the Node.js backend services (api, payment, notification).
# Build from the repository root so npm workspaces and package-lock.json are available:
#   docker build -f docker/node-service.Dockerfile \
#     --build-arg SERVICE_DIR=services/notification \
#     --build-arg WORKSPACE=@cinema/notification .

FROM node:22-alpine AS deps
ARG WORKSPACE
WORKDIR /app

# Copy only manifests first so the dependency layer is cached between code changes.
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY services/api/package.json services/api/
COPY services/payment/package.json services/payment/
COPY services/notification/package.json services/notification/
COPY client/package.json client/

RUN npm ci --omit=dev --workspace=${WORKSPACE} --include-workspace-root=false --ignore-scripts

FROM node:22-alpine AS runtime
ARG SERVICE_DIR
ARG WORKSPACE
ENV NODE_ENV=production \
    WORKSPACE=${WORKSPACE}
WORKDIR /app

COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node packages/shared packages/shared
COPY --chown=node:node ${SERVICE_DIR} ${SERVICE_DIR}

USER node

CMD ["sh", "-c", "npm start --workspace=${WORKSPACE}"]
