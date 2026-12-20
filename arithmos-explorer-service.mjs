import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { serveArithmosExplorerApi } from "./arithmos-explorer-api.mjs";
import { explorerNetwork } from "./arithmos-explorer-network.mjs";
import { serveArithmosExplorer } from "./arithmos-explorer.mjs";
import { createArithmosExplorerDataService } from "./arithmos-explorer-data.mjs";
import { prepareExplorerStorage } from "./arithmos-explorer-storage.mjs";

const host = process.env.HOST?.trim() || "0.0.0.0";
const port = Number(process.env.PORT || 8080);
const network = explorerNetwork();
const rpcUrl = process.env.ARITHMOS_RPC_URL?.trim() || network.rpcUrl;
const rpcKey = process.env.ARITHMOS_RPC_KEY?.trim() || "";
const dataDir = process.env.ARITHMOS_EXPLORER_DATA_DIR?.trim() || "./explorer-data";
const logo = await readFile(new URL("./arithmos-logo.png", import.meta.url));
const favicons = {
  "/favicon.png": await readFile(new URL("./favicon.png", import.meta.url)),
  "/favicon-dark.png": await readFile(new URL("./favicon-dark.png", import.meta.url)),
};
const explorerData = createArithmosExplorerDataService({
  rpcUrl,
  rpcKey,
  dataDir,
  // Optional overrides; the defaults are the System B contracts.
  contracts: {
    marketTokenFactory: process.env.ARITHMOS_MARKET_TOKEN_FACTORY_ADDRESS?.trim(),
    userVaultFactory: process.env.ARITHMOS_USER_VAULT_FACTORY_ADDRESS?.trim(),
    backingVault: process.env.ARITHMOS_BACKING_VAULT_ADDRESS?.trim(),
    tokenIndexStartBlock: process.env.ARITHMOS_TOKEN_INDEX_START_BLOCK?.trim(),
    // Comma-separated retired factories, or "none". Mainnet defaults to the V1 and V2 factories.
    legacyMarketTokenFactories: process.env.ARITHMOS_LEGACY_MARKET_TOKEN_FACTORIES?.trim(),
  },
});

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be between 1 and 65535.");
}
if (!/^https?:\/\//i.test(rpcUrl)) {
  throw new Error("ARITHMOS_RPC_URL must be an HTTP(S) URL.");
}

await prepareExplorerStorage({ dataDir });
await explorerData.start();

const server = createServer(async (req, res) => {
  if (req.url === "/healthz" && req.method === "GET") {
    res.writeHead(200, {
      "cache-control": "no-store",
      "content-type": "application/json; charset=utf-8",
      "x-content-type-options": "nosniff",
    });
    res.end(JSON.stringify({
      status: "ok",
      network: `Arithmos ${network.name} Explorer`,
      chainId: String(network.chainId),
      blockNumber: explorerData.getDashboard().latestBlock,
    }));
    return;
  }
  if (await serveArithmosExplorerApi(req, res, explorerData)) return;
  if (req.method === "GET" && Object.hasOwn(favicons, req.url)) {
    res.writeHead(200, {
      "cache-control": "public, max-age=3600",
      "content-type": "image/png",
      "x-content-type-options": "nosniff",
    });
    res.end(favicons[req.url]);
    return;
  }
  if (req.url === "/arithmos-logo.png" && req.method === "GET") {
    res.writeHead(200, {
      "cache-control": "public, max-age=3600",
      "content-type": "image/png",
      "x-content-type-options": "nosniff",
    });
    res.end(logo);
    return;
  }
  serveArithmosExplorer(req, res, { rpcUrl, network });
});

server.once("error", (error) => {
  process.stderr.write(`Arithmos explorer failed: ${error.message}\n`);
  process.exitCode = 1;
});
server.listen(port, host, () => {
  process.stdout.write(`Arithmos explorer listening on ${host}:${port}.\n`);
});

const shutdown = () => {
  explorerData.stop();
  server.close(() => process.exit(0));
};
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
