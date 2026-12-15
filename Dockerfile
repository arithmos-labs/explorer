FROM node:24-bookworm-slim

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080 \
    ARITHMOS_RPC_URL=https://rpc.arithmos.fun \
    ARITHMOS_EXPLORER_DATA_DIR=/var/lib/arithmos/explorer-index

WORKDIR /app

COPY arithmos-explorer.mjs ./arithmos-explorer.mjs
COPY arithmos-explorer-data.mjs ./arithmos-explorer-data.mjs
COPY arithmos-explorer-storage.mjs ./arithmos-explorer-storage.mjs
COPY arithmos-explorer-api.mjs ./arithmos-explorer-api.mjs
COPY arithmos-explorer-service.mjs ./arithmos-explorer-service.mjs
COPY arithmos-logo.png ./arithmos-logo.png
COPY favicon.png favicon-dark.png ./

RUN mkdir -p /var/lib/arithmos/explorer-index && chown node:node /var/lib/arithmos/explorer-index
EXPOSE 8080
CMD ["node", "arithmos-explorer-service.mjs"]
