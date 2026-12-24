# One bundled file, built by deploy.sh
FROM docker.io/library/node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY cron.mjs .
RUN mkdir -p data && chown node data
USER node
ENTRYPOINT ["node", "cron.mjs"]
