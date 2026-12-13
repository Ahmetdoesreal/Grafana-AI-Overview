# Quota service with the three CLIs it reads. Logins are made inside the container and kept in the
# /home/node volume (see the README's "Docker ile çalıştırma" section).
FROM node:24-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl git python3 procps \
  && rm -rf /var/lib/apt/lists/*

RUN npm install -g @anthropic-ai/claude-code @openai/codex && npm cache clean --force

# Antigravity CLI from its official installer. It updates itself, so it lives in a folder the
# service user owns, outside the /home/node volume (a rebuilt image would otherwise keep the old one).
RUN mkdir /opt/agy && chown node:node /opt/agy
USER node
RUN curl -fsSL https://antigravity.google/cli/install.sh | bash -s -- --dir /opt/agy
ENV PATH=/opt/agy:$PATH

WORKDIR /app
COPY --chown=node:node package.json ./
COPY --chown=node:node src ./src
COPY --chown=node:node docker ./docker
RUN mkdir -p /app/data /home/node/workspace

ENV QUOTA_HOST=0.0.0.0 \
    QUOTA_DB=/app/data/quota.sqlite \
    CLAUDE_USAGE_CWD=/home/node/workspace \
    TERM=xterm-256color

EXPOSE 8787
CMD ["node", "--disable-warning=ExperimentalWarning", "docker/start.mjs"]
