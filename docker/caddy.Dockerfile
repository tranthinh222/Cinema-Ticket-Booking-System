# Production web entry point: builds the React SPA, then serves it with Caddy, which also
# terminates HTTPS and proxies /api, the mock payment gateway and the Mailpit UI.
# Build from the repository root so npm workspaces and package-lock.json are available.

FROM node:22-alpine AS client-build
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY services/api/package.json services/api/
COPY services/payment/package.json services/payment/
COPY services/notification/package.json services/notification/
COPY client/package.json client/
RUN npm ci --workspace=client --include-workspace-root=false --ignore-scripts

COPY packages/shared packages/shared
COPY client client
COPY scripts/scan-dist-secrets.sh scripts/
# The SPA and the API share one origin, so the client calls the relative /api path.
ENV VITE_API_BASE_URL=/api
# Public Google Sign-In web client ID (not a secret: it is visible in the browser anyway).
# Empty means the Google button stays hidden.
ARG VITE_GOOGLE_CLIENT_ID=""
ENV VITE_GOOGLE_CLIENT_ID=${VITE_GOOGLE_CLIENT_ID}
RUN npm run build --workspace=client
# Fail the image build if a secret ended up in the public bundle (spec 3.1).
RUN apk add --no-cache bash grep && bash scripts/scan-dist-secrets.sh client/dist

FROM caddy:2-alpine
COPY docker/Caddyfile /etc/caddy/Caddyfile
COPY --from=client-build /app/client/dist /srv
