# Bundled files, built by deploy.sh
FROM docker.io/library/node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY *.mjs ./
RUN mkdir -p data && chown node data
USER node
ENTRYPOINT ["node", "cron.mjs"]
