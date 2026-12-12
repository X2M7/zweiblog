FROM node:22-alpine AS admin_builder
ENV NODE_OPTIONS='--max_old_space_size=4096 --openssl-legacy-provider'
ENV EEE=production
# Umi 3's legacy V8 hook cannot load the ESM CSS parser via Node's require().
ENV DISABLE_V8_COMPILE_CACHE=1
WORKDIR /repo
RUN apk add --no-cache python3 make g++
COPY ./package.json ./pnpm-lock.yaml ./pnpm-workspace.yaml ./.pnpmfile.cjs ./
COPY ./patches/ ./patches/
COPY ./packages/admin/ ./packages/admin/
RUN corepack enable
RUN corepack prepare pnpm@8.11.0 --activate
RUN pnpm config set network-timeout 600000 -g
RUN pnpm config set registry https://registry.npmjs.org -g
RUN pnpm config set fetch-retries 20 -g
RUN pnpm config set fetch-timeout 600000 -g
RUN pnpm install --frozen-lockfile --filter @zweiblog/admin...
RUN pnpm --filter @zweiblog/admin exec cross-env NODE_OPTIONS='--max-old-space-size=1536 --openssl-legacy-provider' umi build

FROM node:22-alpine AS server_builder
ENV NODE_OPTIONS=--max_old_space_size=4096
WORKDIR /repo
RUN apk add --no-cache python3 make g++
COPY ./package.json ./pnpm-lock.yaml ./pnpm-workspace.yaml ./.pnpmfile.cjs ./
COPY ./patches/ ./patches/
COPY ./packages/server/ ./packages/server/
RUN corepack enable
RUN corepack prepare pnpm@8.11.0 --activate
RUN pnpm config set network-timeout 600000 -g
RUN pnpm config set registry https://registry.npmjs.org -g
RUN pnpm config set fetch-retries 20 -g
RUN pnpm config set fetch-timeout 600000 -g
RUN pnpm install --frozen-lockfile --filter @zweiblog/server...
RUN pnpm --filter @zweiblog/server build
# pnpm 8 deploy forces dependency resolution, including the development graph.
# Install the locked production graph into a self-contained virtual store instead.
# Keep /repo/out separate from the root importer's /out to avoid concurrent bin writes.
RUN pnpm --filter @zweiblog/server install --prod --frozen-lockfile --offline \
  --modules-dir ../../out/server/node_modules \
  --virtual-store-dir /repo/out/server/node_modules/.pnpm

FROM node:22-alpine AS runtime_deps_builder
WORKDIR /repo
RUN apk add --no-cache python3 make g++
COPY ./package.json ./pnpm-lock.yaml ./pnpm-workspace.yaml ./.pnpmfile.cjs ./
COPY ./patches/ ./patches/
COPY ./packages/cli/ ./packages/cli/
RUN corepack enable
RUN corepack prepare pnpm@8.11.0 --activate
RUN pnpm config set network-timeout 600000 -g
RUN pnpm config set registry https://registry.npmjs.org -g
RUN pnpm config set fetch-retries 20 -g
RUN pnpm config set fetch-timeout 600000 -g
RUN pnpm install --frozen-lockfile --filter zweiblog-cli...
RUN pnpm --filter zweiblog-cli install --prod --frozen-lockfile --offline \
  --modules-dir ../../out/cli/node_modules \
  --virtual-store-dir /repo/out/cli/node_modules/.pnpm \
  && cp packages/cli/package.json packages/cli/resetHttps.js /repo/out/cli/

FROM node:22-alpine AS website_builder
WORKDIR /repo
RUN apk add --no-cache python3 make g++
COPY ./package.json ./pnpm-lock.yaml ./pnpm-workspace.yaml ./.pnpmfile.cjs ./tsconfig.base.json ./
COPY ./patches/ ./patches/
COPY ./packages/website ./packages/website
ENV isBuild=t
ARG ZWEI_BLOG_ALLOW_DOMAINS=""
ENV ZWEI_BLOG_ALLOW_DOMAINS=${ZWEI_BLOG_ALLOW_DOMAINS}
ARG ZWEI_BLOG_BUILD_SERVER=http://127.0.0.1:3000
ENV ZWEI_BLOG_SERVER_URL=${ZWEI_BLOG_BUILD_SERVER}
ARG ZWEI_BLOG_VERSIONS=dev
ENV ZWEI_BLOG_VERSION=${ZWEI_BLOG_VERSIONS}
RUN corepack enable
RUN corepack prepare pnpm@8.11.0 --activate
RUN pnpm config set network-timeout 600000 -g
RUN pnpm config set registry https://registry.npmjs.org -g
RUN pnpm config set fetch-retries 20 -g
RUN pnpm config set fetch-timeout 600000 -g
RUN pnpm install --frozen-lockfile --filter @zweiblog/theme-default...
RUN CIRCLE_NODE_TOTAL=2 NODE_OPTIONS=--max-old-space-size=1536 pnpm --filter @zweiblog/theme-default build

FROM node:22-alpine AS runner
LABEL org.opencontainers.image.source="https://github.com/X2M7/zweiblog" \
  org.opencontainers.image.title="ZweiBlog" \
  org.opencontainers.image.description="A self-hosted bilingual blog platform based on VanBlog"
WORKDIR /app
RUN apk add --no-cache tzdata caddy nss-tools libwebp-tools libcap \
  && cp /usr/share/zoneinfo/Asia/Shanghai /etc/localtime \
  && echo "Asia/Shanghai" > /etc/timezone \
  && apk del tzdata \
  && setcap cap_net_bind_service=+ep "$(command -v caddy)"

WORKDIR /app/cli
COPY --chown=10001:10001 --from=runtime_deps_builder /repo/out/cli/ ./

WORKDIR /app/server
COPY --chown=10001:10001 --from=server_builder /repo/out/server/node_modules ./node_modules
COPY --chown=10001:10001 --from=server_builder /repo/packages/server/dist/src/ ./

WORKDIR /app/website
COPY --chown=10001:10001 --from=website_builder /repo/packages/website/.next/standalone/ ./
COPY --chown=10001:10001 --from=website_builder /repo/packages/website/next.config.js ./packages/website/next.config.js
COPY --chown=10001:10001 --from=website_builder /repo/packages/website/public ./packages/website/public
COPY --chown=10001:10001 --from=website_builder /repo/packages/website/package.json ./packages/website/package.json
COPY --chown=10001:10001 --from=website_builder /repo/packages/website/.next/static ./packages/website/.next/static

ENV NODE_ENV=production
ENV HOME=/home/zweiblog
ENV ZWEI_BLOG_SERVER_URL="http://127.0.0.1:3000"
ENV ZWEI_BLOG_ALLOW_DOMAINS=""
ENV EMAIL=""
ENV ZWEI_BLOG_LEGACY_WALINE_DB="waline"
ENV ZWEI_BLOG_ALLOW_TRUSTED_CUSTOM_CODE="false"

WORKDIR /app/admin
COPY --chown=10001:10001 --from=admin_builder /repo/packages/admin/dist/ ./
COPY caddyTemplate.json /app/caddyTemplate.json
COPY ./scripts/render-caddy-config.js /app/render-caddy-config.js
RUN ZWEI_BLOG_CADDY_HTTPS=off ZWEI_BLOG_CADDY_TRUSTED_PROXIES=127.0.0.1/32 \
  node /app/render-caddy-config.js /app/caddyTemplate.json /app/caddy-build-check.json \
  && caddy validate --config /app/caddy-build-check.json \
  && EMAIL=build@example.com ZWEI_BLOG_CADDY_HTTPS=on-demand \
  node /app/render-caddy-config.js /app/caddyTemplate.json /app/caddy-build-check.json \
  && caddy validate --config /app/caddy-build-check.json \
  && rm -f /app/caddy-build-check.json

WORKDIR /app
COPY ./scripts/start.js ./
COPY ./entrypoint.sh ./
ENV PORT=3001
ARG ZWEI_BLOG_VERSIONS=dev
ENV ZWEI_BLOG_VERSION=${ZWEI_BLOG_VERSIONS}
RUN addgroup -S -g 10001 zweiblog \
  && adduser -S -D -u 10001 -G zweiblog -h /home/zweiblog zweiblog \
  && mkdir -p /app/static /var/log /home/zweiblog/.config/caddy /home/zweiblog/.local/share/caddy \
  && chown zweiblog:zweiblog /app /app/cli /app/server /app/website /app/admin /app/static /var/log \
  && chown -R zweiblog:zweiblog /home/zweiblog

VOLUME /app/static
VOLUME /var/log
VOLUME /home/zweiblog/.config/caddy
VOLUME /home/zweiblog/.local/share/caddy

EXPOSE 80
EXPOSE 443
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=30s --timeout=10s --start-period=90s --retries=5 \
  CMD ["node", "-e", "Promise.all(['http://127.0.0.1:3000/','http://127.0.0.1:3001/','http://127.0.0.1/'].map((url)=>fetch(url,{redirect:'manual'}))).then((responses)=>process.exit(responses.every((response)=>response.status<500)?0:1)).catch(()=>process.exit(1))"]
USER zweiblog
ENTRYPOINT ["sh", "entrypoint.sh"]
