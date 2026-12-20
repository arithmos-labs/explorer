import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { explorerNetwork } from "./arithmos-explorer-network.mjs";

const EXPECTED_CHAIN_ID = explorerNetwork().chainIdHex;
const MAX_BATCH_SIZE = 20;
const MAX_LOG_BLOCK_SPAN = 4096n;
// System B (multichain) contracts on Arithmos. System A contracts are not read.
export const DEFAULT_EXPLORER_CONTRACTS = Object.freeze({
  marketTokenFactory: "0x1568a6b89559f6a6d761fa4ebf8a26cccb218773",
  userVaultFactory: "0xec77b401d07a95632becb2842dd7e82fe90bbdd1",
  backingVault: "0xf3bf81ebddb4e1b8c8724422447044087b4df422",
  tokenIndexStartBlock: "214361",
});
const MAX_MARKET_TOKENS = 2_000;
// Retired market-token factories on Arithmos mainnet (V1, then V2). Their tokens and transfers are
// still indexed so totals cover every version of Markets. Other networks have none.
const MAINNET_LEGACY_MARKET_TOKEN_FACTORIES = Object.freeze([
  "0xdf22bc6d7cdccb546a67855dbcdc5c38ea328202",
  "0x1568a6b89559f6a6d761fa4ebf8a26cccb218773",
]);
// Older history is filled in several log ranges per cycle so it catches up quickly.
const BACKFILL_SPANS_PER_CYCLE = 8;
const NATIVE_SOURCE_TOKEN = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
// Names and block explorers of the source chains that can be active on Arithmos.
const SOURCE_CHAINS = {
  1: ["Ethereum", "https://etherscan.io"],
  4663: ["Robinhood Chain", "https://robinhoodchain.blockscout.com"],
  56: ["BNB Smart Chain", "https://bscscan.com"],
  8453: ["Base", "https://basescan.org"],
  42161: ["Arbitrum One", "https://arbiscan.io"],
  137: ["Polygon", "https://polygonscan.com"],
  43114: ["Avalanche C-Chain", "https://snowtrace.io"],
  10: ["OP Mainnet", "https://optimistic.etherscan.io"],
  999: ["HyperEVM", "https://hyperevmscan.io"],
  99901: ["Elysium", "https://elysium.kinetiq.xyz"],
  143: ["Monad", "https://monadvision.com"],
  5000: ["Mantle", "https://mantlescan.xyz"],
  59144: ["Linea", "https://lineascan.build"],
  534352: ["Scroll", "https://scrollscan.com"],
  100: ["Gnosis", "https://gnosisscan.io"],
  25: ["Cronos", "https://cronoscan.com"],
  98866: ["Plume", "https://explorer.plume.org"],
  34443: ["Mode", "https://modescan.io"],
};

export function describeSourceChain(chainId, sourceToken) {
  const chain = SOURCE_CHAINS[String(chainId ?? "")];
  const nativeSource = String(sourceToken || "").toLowerCase() === NATIVE_SOURCE_TOKEN;
  return {
    sourceChainName: chain?.[0] ?? null,
    nativeSource,
    sourceTokenUrl: chain && sourceToken && !nativeSource ? `${chain[1]}/token/${sourceToken}` : null,
  };
}
const MAX_TOKEN_TRANSFERS = 25_000;
const MAX_BACKING_POSITIONS = 10_000;
const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const BACKING_POSITION_CREATED_TOPIC = "0xb2d05dc912fd1af56f780da922a8f812e59048e326e9cf2b13cb70f6c1388cf2";
const BACKING_EXIT_REQUESTED_TOPIC = "0xa2a7a3232ee70997830e0a33aea708dfdc80f420ad534565c9aab284adbfb9ca";
const BACKING_EXIT_RESTORED_TOPIC = "0x47ef65beb13ef511863207f1ed3da4ed1f0a4255c1cffd6c2f5055d490776fbc";
const ARITHMOS_DISTRIBUTION_ADDRESS = "0xed78fe0fba94b0b9820ba5748eb791765bc95081";
const REWARD_PAID_TOPIC = "0x6a1c9812f6d42eaf5c00058b4fc1d00233e24805a4965009d650401f50adc53e";
const SELECTORS = {
  marketCount: "0xec979082",
  marketIdAt: "0x173d38f6",
  marketTokenById: "0xeeda379a",
  name: "0x06fdde03",
  symbol: "0x95d89b41",
  decimals: "0x313ce567",
  totalSupply: "0x18160ddd",
  sourceToken: "0x5f8aaa69",
  sourceChainId: "0x1544298e",
  marketId: "0x6ed71ede",
  vaultOf: "0x0709df45",
  ownerOfVault: "0x2724fe09",
  positions: "0x514ea4bf",
};
const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

function hexQuantity(value) {
  return `0x${BigInt(value).toString(16)}`;
}

function word(value) {
  return BigInt(value).toString(16).padStart(64, "0");
}

function addressWord(value) {
  return value.slice(2).toLowerCase().padStart(64, "0");
}

function wordAt(value, index = 0) {
  const data = value.startsWith("0x") ? value.slice(2) : value;
  const start = index * 64;
  if (data.length < start + 64) throw new Error("RPC returned incomplete ABI data.");
  return data.slice(start, start + 64);
}

function decodeUint(value, index = 0) {
  return BigInt(`0x${wordAt(value, index)}`);
}

function decodeAddress(value, index = 0) {
  return `0x${wordAt(value, index).slice(-40)}`.toLowerCase();
}

function decodeBytes32String(value) {
  const hex = value.startsWith("0x") ? value.slice(2) : value;
  const bytes = Buffer.from(hex.slice(0, 64), "hex");
  const end = bytes.indexOf(0);
  return bytes.subarray(0, end < 0 ? bytes.length : end).toString("utf8");
}

function decodeString(value) {
  const data = value.startsWith("0x") ? value.slice(2) : value;
  if (data.length < 128) return decodeBytes32String(data);
  const offset = Number(BigInt(`0x${data.slice(0, 64)}`)) * 2;
  if (!Number.isSafeInteger(offset) || offset < 0 || data.length < offset + 64) {
    return decodeBytes32String(data);
  }
  const length = Number(BigInt(`0x${data.slice(offset, offset + 64)}`));
  const start = offset + 64;
  if (!Number.isSafeInteger(length) || length < 0 || data.length < start + length * 2) {
    return decodeBytes32String(data);
  }
  return Buffer.from(data.slice(start, start + length * 2), "hex").toString("utf8");
}

function decodeTopicAddress(value) {
  if (typeof value !== "string" || !/^0x[0-9a-f]{64}$/i.test(value)) {
    throw new Error("RPC returned an invalid indexed address.");
  }
  return `0x${value.slice(-40)}`.toLowerCase();
}

function apiPage(value, defaultValue, maximum) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? Math.min(parsed, maximum) : defaultValue;
}

function emptyState() {
  return {
    schemaVersion: 2,
    chainId: EXPECTED_CHAIN_ID,
    nextBlock: "0",
    indexedThroughBlock: null,
    indexedThroughTimestamp: null,
    genesisTimestamp: null,
    totalTransactions: "0",
    dailyTransactions: {},
    marketTokens: [],
    tokenTransfers: [],
    backingPositionEvents: [],
    tokenIndexNextBlock: null,
    tokenIndexFromBlock: null,
    tokenIndexThroughBlock: null,
    marketIdList: [],
    legacyMarketIdLists: {},
    backfillNextBlock: null,
    contractsKey: null,
    updatedAt: null,
  };
}

function normalizeExplorerContracts(input = {}) {
  const merged = { ...DEFAULT_EXPLORER_CONTRACTS, ...Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined && value !== "")) };
  for (const key of ["marketTokenFactory", "userVaultFactory", "backingVault"]) {
    if (!/^0x[0-9a-fA-F]{40}$/.test(String(merged[key]))) throw new Error(`Explorer ${key} must be a contract address.`);
    merged[key] = String(merged[key]).toLowerCase();
  }
  if (!/^\d+$/.test(String(merged.tokenIndexStartBlock))) throw new Error("Explorer token index start block must be a block number.");
  merged.tokenIndexStartBlock = String(merged.tokenIndexStartBlock);
  const legacyInput = merged.legacyMarketTokenFactories ?? (EXPECTED_CHAIN_ID === "0x76aaea" ? MAINNET_LEGACY_MARKET_TOKEN_FACTORIES : []);
  const legacyList = Array.isArray(legacyInput) ? legacyInput : String(legacyInput).split(",").map((item) => item.trim()).filter(Boolean);
  if (legacyList.length === 1 && legacyList[0].toLowerCase() === "none") legacyList.length = 0;
  for (const address of legacyList) {
    if (!/^0x[0-9a-fA-F]{40}$/.test(address)) throw new Error("Explorer legacy market token factories must be contract addresses.");
  }
  merged.legacyMarketTokenFactories = [...new Set(legacyList.map((address) => address.toLowerCase()))]
    .filter((address) => address !== merged.marketTokenFactory);
  return merged;
}

function utcDate(timestamp) {
  return new Date(Number(timestamp) * 1000).toISOString().slice(0, 10);
}

function medianBigInt(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2n;
}

export function decodeArithmosRewardPaid(receipt) {
  const log = receipt?.logs?.find((entry) =>
    entry.address?.toLowerCase() === ARITHMOS_DISTRIBUTION_ADDRESS &&
    entry.topics?.[0]?.toLowerCase() === REWARD_PAID_TOPIC
  );
  if (!log || !/^0x[0-9a-fA-F]{320}$/.test(log.data || "") || !/^0x[0-9a-fA-F]{64}$/.test(log.topics?.[1] || "")) {
    return null;
  }
  const dataWord = (index) => BigInt(`0x${log.data.slice(2 + index * 64, 2 + (index + 1) * 64)}`).toString();
  return {
    recipient: `0x${log.topics[1].slice(-40)}`,
    amountWei: dataWord(0),
    recipientTotalWei: dataWord(1),
    programTotalWei: dataWord(2),
  };
}

export function decodeArithmosErc20Transfers(receipt) {
  return (receipt?.logs || []).flatMap((log, index) => {
    const topics = log?.topics;
    if (
      !/^0x[0-9a-f]{40}$/i.test(log?.address || "") ||
      topics?.length !== 3 ||
      topics[0]?.toLowerCase() !== TRANSFER_TOPIC ||
      !/^0x[0-9a-f]{64}$/i.test(topics[1] || "") ||
      !/^0x[0-9a-f]{64}$/i.test(topics[2] || "") ||
      !/^0x[0-9a-f]{64}$/i.test(log.data || "")
    ) return [];
    return [{
      tokenAddress: log.address.toLowerCase(),
      from: `0x${topics[1].slice(-40)}`.toLowerCase(),
      to: `0x${topics[2].slice(-40)}`.toLowerCase(),
      amountRaw: BigInt(log.data).toString(),
      logIndex: log.logIndex === undefined ? String(index) : BigInt(log.logIndex).toString(),
    }];
  });
}

export function createArithmosExplorerDataService({
  rpcUrl = "https://rpc.arithmos.fun",
  rpcKey = "",
  dataDir = "./explorer-data",
  fetchImpl = fetch,
  now = () => Date.now(),
  indexBatchSize = 8,
  indexIntervalMs = 10_000,
  liveIntervalMs = 10_000,
  feeIntervalMs = 60_000,
  logger = console,
  contracts = {},
} = {}) {
  const explorerContracts = normalizeExplorerContracts(contracts);
  const MARKET_TOKEN_FACTORY = explorerContracts.marketTokenFactory;
  const LEGACY_MARKET_TOKEN_FACTORIES = explorerContracts.legacyMarketTokenFactories;
  const USER_VAULT_FACTORY = explorerContracts.userVaultFactory;
  const BACKING_VAULT = explorerContracts.backingVault;
  const TOKEN_INDEX_START_BLOCK = BigInt(explorerContracts.tokenIndexStartBlock);
  const contractsKey = [MARKET_TOKEN_FACTORY, USER_VAULT_FACTORY, BACKING_VAULT, explorerContracts.tokenIndexStartBlock].join(":");
  if (!/^https?:\/\//i.test(rpcUrl)) throw new Error("Explorer RPC URL must use HTTP(S).");
  if (!Number.isInteger(indexBatchSize) || indexBatchSize < 1 || indexBatchSize >= MAX_BATCH_SIZE) {
    throw new Error(`Explorer index batch size must be between 1 and ${MAX_BATCH_SIZE - 1}.`);
  }

  const statePath = join(dataDir, "index.json");
  let state = emptyState();
  let headBlock = null;
  let liveBlocks = [];
  let olderTransactionBlocks = [];
  let olderTransactionCursor = null;
  const receiptCache = new Map();
  let medianGasPriceWei = null;
  let liveRate = { transactions: 0, tps: 0, windowSeconds: 0 };
  let latestLiveAt = 0;
  let latestFeeAt = 0;
  let latestTransactionFillAt = 0;
  let transactionHistoryFillPromise = null;
  let lastError = null;
  let timer = null;
  let cyclePromise = null;
  let latestMarketTokensAt = 0;
  let marketTokensPromise = null;
  let tokenIndexPromise = null;

  async function post(payload) {
    const response = await fetchImpl(rpcUrl, {
      method: "POST",
      headers: rpcKey
        ? { "content-type": "application/json", "x-arithmos-rpc-key": rpcKey }
        : { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`RPC returned HTTP ${response.status}.`);
    return response.json();
  }

  async function rpc(method, params = []) {
    const response = await post({ jsonrpc: "2.0", id: 1, method, params });
    if (response.error) throw new Error(response.error.message || `${method} failed.`);
    return response.result;
  }

  async function rpcBatch(calls) {
    const results = [];
    for (let offset = 0; offset < calls.length; offset += MAX_BATCH_SIZE) {
      const chunk = calls.slice(offset, offset + MAX_BATCH_SIZE);
      const requests = chunk.map((call, index) => ({
        jsonrpc: "2.0",
        id: index + 1,
        method: call.method,
        params: call.params,
      }));
      const responses = await post(requests);
      if (!Array.isArray(responses)) throw new Error("RPC did not return a call batch.");
      const byId = new Map(responses.map((item) => [item.id, item]));
      for (const request of requests) {
        const response = byId.get(request.id);
        if (!response || response.error) {
          throw new Error(response?.error?.message || "RPC omitted a requested call.");
        }
        results.push(response.result);
      }
    }
    return results;
  }

  async function callContract(address, data) {
    return rpc("eth_call", [{ to: address, data }, "latest"]);
  }

  async function rpcBlocks(heights, includeTransactions) {
    const blocks = [];
    for (let offset = 0; offset < heights.length; offset += MAX_BATCH_SIZE) {
      const chunk = heights.slice(offset, offset + MAX_BATCH_SIZE);
      const requests = chunk.map((height, index) => ({
        jsonrpc: "2.0",
        id: offset + index + 1,
        method: "eth_getBlockByNumber",
        params: [hexQuantity(height), includeTransactions],
      }));
      const responses = await post(requests);
      if (!Array.isArray(responses)) throw new Error("RPC did not return a block batch.");
      const byId = new Map(responses.map((item) => [item.id, item]));
      for (const request of requests) {
        const response = byId.get(request.id);
        if (!response || response.error) {
          throw new Error(response?.error?.message || "RPC omitted a requested block.");
        }
        if (!response.result) throw new Error(`RPC returned no block at ${request.params[0]}.`);
        blocks.push(response.result);
      }
    }
    return blocks;
  }

  async function loadState() {
    await mkdir(dataDir, { recursive: true });
    try {
      const parsed = JSON.parse(await readFile(statePath, "utf8"));
      if (
        ![1, 2].includes(parsed?.schemaVersion) ||
        parsed?.chainId?.toLowerCase() !== EXPECTED_CHAIN_ID ||
        typeof parsed.nextBlock !== "string" ||
        typeof parsed.totalTransactions !== "string" ||
        !parsed.dailyTransactions ||
        typeof parsed.dailyTransactions !== "object" ||
        Array.isArray(parsed.dailyTransactions)
      ) {
        throw new Error("Explorer index state has an unsupported format or chain ID.");
      }
      // Token data indexed from other contracts (for example System A) is dropped;
      // block and transaction statistics are kept.
      if (parsed.contractsKey !== contractsKey) {
        logger.info?.("Explorer contracts changed; re-indexing market tokens and backing positions.");
        Object.assign(parsed, {
          marketTokens: [],
          tokenTransfers: [],
          backingPositionEvents: [],
          tokenIndexNextBlock: null,
          tokenIndexFromBlock: null,
          tokenIndexThroughBlock: null,
          marketIdList: [],
          legacyMarketIdLists: {},
          backfillNextBlock: null,
          contractsKey,
        });
      }
      state = {
        ...emptyState(),
        ...parsed,
        schemaVersion: 2,
        marketTokens: Array.isArray(parsed.marketTokens) ? parsed.marketTokens : [],
        tokenTransfers: Array.isArray(parsed.tokenTransfers) ? parsed.tokenTransfers : [],
        backingPositionEvents: Array.isArray(parsed.backingPositionEvents) ? parsed.backingPositionEvents : [],
        tokenIndexNextBlock: typeof parsed.tokenIndexNextBlock === "string" ? parsed.tokenIndexNextBlock : null,
        tokenIndexFromBlock: typeof parsed.tokenIndexFromBlock === "string" ? parsed.tokenIndexFromBlock : null,
        tokenIndexThroughBlock: typeof parsed.tokenIndexThroughBlock === "string" ? parsed.tokenIndexThroughBlock : null,
        legacyMarketIdLists: parsed.legacyMarketIdLists && typeof parsed.legacyMarketIdLists === "object" && !Array.isArray(parsed.legacyMarketIdLists)
          ? parsed.legacyMarketIdLists : {},
        backfillNextBlock: typeof parsed.backfillNextBlock === "string" ? parsed.backfillNextBlock : null,
      };
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
      state = { ...emptyState(), contractsKey };
    }
  }

  async function saveState() {
    const temporaryPath = `${statePath}.${process.pid}.tmp`;
    await writeFile(temporaryPath, JSON.stringify(state), { mode: 0o600 });
    await rename(temporaryPath, statePath);
  }

  async function refreshMarketTokens(force = false) {
    if (!force && now() - latestMarketTokensAt < 60_000) return;
    if (marketTokensPromise) return marketTokensPromise;
    marketTokensPromise = (async () => {
      // Market IDs are append-only and each maps to one token for good, so only markets added
      // since the last refresh are read from each factory. The same market ID can exist in more
      // than one factory version, so tokens are matched per factory.
      const knownByFactoryId = new Map(state.marketTokens.map((token) => [`${token.factory ?? MARKET_TOKEN_FACTORY}:${token.marketId}`, token.address]));
      async function readFactory(factory, cachedList) {
        const rawCount = await callContract(factory, SELECTORS.marketCount);
        // "0x" means no contract at that address (e.g. the testnet before Markets is deployed): no market tokens yet.
        const count = rawCount === "0x" ? 0 : Number(rawCount);
        if (!Number.isSafeInteger(count) || count < 0 || count > MAX_MARKET_TOKENS) {
          throw new Error("Market token registry returned an unsupported market count.");
        }
        const cachedIds = Array.isArray(cachedList) ? cachedList.slice(0, count) : [];
        const newIds = await rpcBatch(Array.from({ length: count - cachedIds.length }, (_, index) => ({
          method: "eth_call",
          params: [{
            to: factory,
            data: `${SELECTORS.marketIdAt}${word(cachedIds.length + index)}`,
          }, "latest"],
        })));
        const ids = [...cachedIds, ...newIds.map((id) => id.toLowerCase())];
        const unresolved = ids.filter((marketId) => !knownByFactoryId.has(`${factory}:${marketId}`));
        const resolved = await rpcBatch(unresolved.map((marketId) => ({
          method: "eth_call",
          params: [{
            to: factory,
            data: `${SELECTORS.marketTokenById}${marketId.slice(2).padStart(64, "0")}`,
          }, "latest"],
        })));
        unresolved.forEach((marketId, index) => knownByFactoryId.set(`${factory}:${marketId}`, decodeAddress(resolved[index])));
        const found = [];
        for (const marketId of ids) {
          const address = knownByFactoryId.get(`${factory}:${marketId}`);
          if (!address || address === ZERO_ADDRESS) continue;
          found.push({ address, marketId, factory, legacy: factory !== MARKET_TOKEN_FACTORY });
        }
        return { ids, found };
      }

      const current = await readFactory(MARKET_TOKEN_FACTORY, state.marketIdList);
      const marketIds = current.ids;
      const entries = [...current.found];
      const legacyLists = {};
      for (const factory of LEGACY_MARKET_TOKEN_FACTORIES) {
        const legacy = await readFactory(factory, state.legacyMarketIdLists?.[factory]);
        legacyLists[factory] = legacy.ids;
        entries.push(...legacy.found);
      }
      state.legacyMarketIdLists = legacyLists;
      state.marketIdList = marketIds;

      // Name, symbol, decimals and source are immutable: read them once per token.
      const known = new Map(state.marketTokens.map((token) => [token.address, token]));
      const fresh = entries.filter(({ address }) => !known.has(address));
      const supplies = await rpcBatch(entries.map(({ address }) => (
        { method: "eth_call", params: [{ to: address, data: SELECTORS.totalSupply }, "latest"] }
      )));
      const metadataCalls = fresh.flatMap(({ address }) => [
        { method: "eth_call", params: [{ to: address, data: SELECTORS.name }, "latest"] },
        { method: "eth_call", params: [{ to: address, data: SELECTORS.symbol }, "latest"] },
        { method: "eth_call", params: [{ to: address, data: SELECTORS.decimals }, "latest"] },
        { method: "eth_call", params: [{ to: address, data: SELECTORS.totalSupply }, "latest"] },
        { method: "eth_call", params: [{ to: address, data: SELECTORS.sourceToken }, "latest"] },
        { method: "eth_call", params: [{ to: address, data: SELECTORS.sourceChainId }, "latest"] },
        { method: "eth_call", params: [{ to: address, data: SELECTORS.marketId }, "latest"] },
      ]);
      const metadata = await rpcBatch(metadataCalls);
      const freshTokens = new Map(fresh.map((entry, index) => {
        const values = metadata.slice(index * 7, index * 7 + 7);
        const tokenMarketId = values[6].toLowerCase();
        if (tokenMarketId !== entry.marketId) {
          throw new Error(`Market token ${entry.address} returned a mismatched market ID.`);
        }
        const decimals = Number(decodeUint(values[2]));
        if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
          throw new Error(`Market token ${entry.address} returned invalid decimals.`);
        }
        return {
          ...entry,
          name: decodeString(values[0]),
          symbol: decodeString(values[1]),
          decimals,
          totalSupply: decodeUint(values[3]).toString(),
          sourceToken: decodeAddress(values[4]),
          sourceChainId: decodeUint(values[5]).toString(),
        };
      }).map((token) => [token.address, token]));
      const tokens = entries.map((entry, index) => ({
        ...(known.get(entry.address) ?? freshTokens.get(entry.address)),
        factory: entry.factory,
        legacy: entry.legacy,
        totalSupply: decodeUint(supplies[index]).toString(),
      }));


      state.marketTokens = tokens;
      state.contractsKey = contractsKey;
      if (state.tokenIndexNextBlock === null && headBlock !== null) {
        const startBlock = headBlock > TOKEN_INDEX_START_BLOCK ? TOKEN_INDEX_START_BLOCK : headBlock;
        state.tokenIndexNextBlock = startBlock.toString();
        state.tokenIndexFromBlock = startBlock.toString();
      }
      // Tokens from retired factories were minted before this index started: fill in their
      // older transfers from block 0 up to where the index began.
      if (
        tokens.some((token) => token.legacy) && state.backfillNextBlock === null &&
        state.tokenIndexFromBlock !== null && state.tokenIndexFromBlock !== "0"
      ) {
        state.backfillNextBlock = "0";
      }
      latestMarketTokensAt = now();
      await saveState();
    })().finally(() => { marketTokensPromise = null; });
    return marketTokensPromise;
  }

  function mergeTransferLogs(transferLogs, tokenAddresses) {
    const transfersById = new Map(state.tokenTransfers.map((item) => [
      `${item.transactionHash.toLowerCase()}:${item.logIndex}`,
      item,
    ]));
    for (const log of transferLogs) {
      if (
        !log || typeof log.transactionHash !== "string" ||
        !/^0x[0-9a-f]{64}$/i.test(log.transactionHash) ||
        !Array.isArray(log.topics) || log.topics.length < 3 ||
        log.topics[0]?.toLowerCase() !== TRANSFER_TOPIC
      ) continue;
      const tokenAddress = String(log.address || "").toLowerCase();
      if (!tokenAddresses.includes(tokenAddress)) continue;
      const item = {
        tokenAddress,
        transactionHash: log.transactionHash.toLowerCase(),
        blockNumber: BigInt(log.blockNumber).toString(),
        logIndex: BigInt(log.logIndex).toString(),
        from: decodeTopicAddress(log.topics[1]),
        to: decodeTopicAddress(log.topics[2]),
        value: decodeUint(log.data).toString(),
      };
      transfersById.set(`${item.transactionHash}:${item.logIndex}`, item);
    }
    state.tokenTransfers = [...transfersById.values()]
      .sort((a, b) => BigInt(a.blockNumber) > BigInt(b.blockNumber) ? -1 : 1)
      .slice(0, MAX_TOKEN_TRANSFERS);
  }

  /** Fills token transfers older than the forward index (retired-factory tokens), a few ranges per call. */
  async function backfillTokenEvents() {
    if (state.backfillNextBlock === null || state.tokenIndexFromBlock === null) return;
    const until = BigInt(state.tokenIndexFromBlock);
    const tokenAddresses = state.marketTokens.map((token) => token.address);
    let next = BigInt(state.backfillNextBlock);
    for (let span = 0; span < BACKFILL_SPANS_PER_CYCLE && next < until; span += 1) {
      const end = next + MAX_LOG_BLOCK_SPAN - 1n < until ? next + MAX_LOG_BLOCK_SPAN - 1n : until - 1n;
      const logs = tokenAddresses.length
        ? await rpc("eth_getLogs", [{ fromBlock: hexQuantity(next), toBlock: hexQuantity(end), topics: [TRANSFER_TOPIC], address: tokenAddresses }])
        : [];
      if (!Array.isArray(logs)) throw new Error("RPC returned an invalid token event result.");
      mergeTransferLogs(logs, tokenAddresses);
      next = end + 1n;
      state.backfillNextBlock = next.toString();
    }
    if (next >= until) {
      state.tokenIndexFromBlock = "0";
      state.backfillNextBlock = null;
      logger.info?.("Explorer filled older market token transfers from block 0.");
    }
    await saveState();
  }

  async function indexTokenEvents() {
    if (tokenIndexPromise) return tokenIndexPromise;
    tokenIndexPromise = (async () => {
      if (headBlock === null || state.tokenIndexNextBlock === null) return;
      const start = BigInt(state.tokenIndexNextBlock);
      if (start > headBlock) return;
      const end = start + MAX_LOG_BLOCK_SPAN - 1n > headBlock
        ? headBlock
        : start + MAX_LOG_BLOCK_SPAN - 1n;
      const filter = {
        fromBlock: hexQuantity(start),
        toBlock: hexQuantity(end),
        topics: [TRANSFER_TOPIC],
      };
      const tokenAddresses = state.marketTokens.map((token) => token.address);
      const [transferLogs, backingLogs] = await Promise.all([
        tokenAddresses.length
          ? rpc("eth_getLogs", [{ ...filter, address: tokenAddresses }])
          : Promise.resolve([]),
        rpc("eth_getLogs", [{
          ...filter,
          address: BACKING_VAULT,
          topics: [[BACKING_POSITION_CREATED_TOPIC, BACKING_EXIT_REQUESTED_TOPIC, BACKING_EXIT_RESTORED_TOPIC]],
        }]),
      ]);
      if (!Array.isArray(transferLogs) || !Array.isArray(backingLogs)) {
        throw new Error("RPC returned an invalid token event result.");
      }
      mergeTransferLogs(transferLogs, tokenAddresses);

      const positionsById = new Map(state.backingPositionEvents.map((item) => [
        item.positionId.toLowerCase(),
        item,
      ]));
      for (const log of backingLogs) {
        if (
          !log || !Array.isArray(log.topics) ||
          typeof log.transactionHash !== "string" ||
          !/^0x[0-9a-f]{64}$/i.test(log.transactionHash)
        ) continue;
        const eventTopic = log.topics[0]?.toLowerCase();
        if (eventTopic !== BACKING_POSITION_CREATED_TOPIC || log.topics.length < 4) continue;
        const positionId = log.topics[1].toLowerCase();
        const marketId = log.topics[2].toLowerCase();
        const data = log.data;
        const position = {
          positionId,
          marketId,
          owner: decodeTopicAddress(log.topics[3]),
          userVault: decodeAddress(`0x${wordAt(data, 0)}`),
          amount: decodeUint(data, 1).toString(),
          unlockAt: decodeUint(data, 2).toString(),
          blockNumber: BigInt(log.blockNumber).toString(),
          transactionHash: log.transactionHash.toLowerCase(),
        };
        positionsById.set(positionId, position);
      }
      state.backingPositionEvents = [...positionsById.values()]
        .sort((a, b) => BigInt(a.blockNumber) > BigInt(b.blockNumber) ? -1 : 1)
        .slice(0, MAX_BACKING_POSITIONS);
      state.tokenIndexNextBlock = (end + 1n).toString();
      state.tokenIndexThroughBlock = end.toString();
      await saveState();
    })().finally(() => { tokenIndexPromise = null; });
    return tokenIndexPromise;
  }

  function marketTokenWithIndex(token) {
    return {
      ...token,
      ...describeSourceChain(token.sourceChainId, token.sourceToken),
      indexedFromBlock: state.tokenIndexFromBlock,
      indexedThroughBlock: state.tokenIndexThroughBlock,
      transferCount: state.tokenTransfers.filter((entry) =>
        entry.tokenAddress === token.address,
      ).length,
    };
  }

  function getMarketTokens({ offset = 0, limit = 25 } = {}) {
    const safeOffset = apiPage(offset, 0, 1_000_000);
    const safeLimit = apiPage(limit, 25, 100) || 25;
    const items = [...state.marketTokens]
      .sort((a, b) => a.symbol.localeCompare(b.symbol) || a.address.localeCompare(b.address))
      .map(marketTokenWithIndex);
    return {
      chainId: EXPECTED_CHAIN_ID,
      headBlock: headBlock?.toString() ?? null,
      items: items.slice(safeOffset, safeOffset + safeLimit),
      totalCount: items.length,
      offset: safeOffset,
      limit: safeLimit,
    };
  }

  function getTokenDetails(address, { offset = 0, limit = 25 } = {}) {
    const normalized = String(address || "").toLowerCase();
    const token = state.marketTokens.find((item) => item.address === normalized);
    if (!token) return null;
    const safeOffset = apiPage(offset, 0, 1_000_000);
    const safeLimit = apiPage(limit, 25, 100) || 25;
    const transfers = state.tokenTransfers
      .filter((item) => item.tokenAddress === normalized)
      .sort((a, b) => BigInt(a.blockNumber) > BigInt(b.blockNumber)
        ? -1
        : BigInt(a.blockNumber) < BigInt(b.blockNumber) ? 1 : BigInt(a.logIndex) > BigInt(b.logIndex) ? -1 : 1);
    return {
      chainId: EXPECTED_CHAIN_ID,
      headBlock: headBlock?.toString() ?? null,
      token: marketTokenWithIndex(token),
      transfers: transfers.slice(safeOffset, safeOffset + safeLimit),
      totalCount: transfers.length,
      offset: safeOffset,
      limit: safeLimit,
      indexedFromBlock: state.tokenIndexFromBlock,
      indexedThroughBlock: state.tokenIndexThroughBlock,
      historyComplete: state.tokenIndexFromBlock === "0" &&
        headBlock !== null &&
        state.tokenIndexThroughBlock !== null &&
        BigInt(state.tokenIndexThroughBlock) >= headBlock,
    };
  }

  async function getAddressDetails(address) {
    const normalized = String(address || "").toLowerCase();
    if (!/^0x[0-9a-f]{40}$/.test(normalized)) throw new Error("Enter a valid EVM address.");
    const [nativeBalanceWei, nonce, code] = await rpcBatch([
      { method: "eth_getBalance", params: [normalized, "latest"] },
      { method: "eth_getTransactionCount", params: [normalized, "latest"] },
      { method: "eth_getCode", params: [normalized, "latest"] },
    ]);
    const accountType = code === "0x" ? "EOA" : "Contract";
    let userVault = null;
    if (accountType === "EOA") {
      const vaultResult = await callContract(
        USER_VAULT_FACTORY,
        `${SELECTORS.vaultOf}${addressWord(normalized)}`,
      );
      const vaultAddress = decodeAddress(vaultResult);
      if (vaultAddress !== ZERO_ADDRESS) {
        const ownerResult = await callContract(
          USER_VAULT_FACTORY,
          `${SELECTORS.ownerOfVault}${addressWord(vaultAddress)}`,
        );
        const owner = decodeAddress(ownerResult);
        if (owner === normalized) userVault = { address: vaultAddress, owner };
      }
    } else {
      const ownerResult = await callContract(
        USER_VAULT_FACTORY,
        `${SELECTORS.ownerOfVault}${addressWord(normalized)}`,
      );
      const owner = decodeAddress(ownerResult);
      if (owner !== ZERO_ADDRESS) userVault = { address: normalized, owner };
    }

    const holderAddress = userVault?.address ?? normalized;
    const balances = await rpcBatch(state.marketTokens.map((token) => ({
      method: "eth_call",
      params: [{
        to: token.address,
        data: `0x70a08231${addressWord(holderAddress)}`,
      }, "latest"],
    })));
    const marketTokenBalances = balances.flatMap((balance, index) => {
      const balanceRaw = decodeUint(balance).toString();
      if (balanceRaw === "0") return [];
      const token = state.marketTokens[index];
      return [{
        address: token.address,
        name: token.name,
        symbol: token.symbol,
        decimals: token.decimals,
        balanceRaw,
        holderAddress,
      }];
    });

    const owner = userVault?.owner ?? (accountType === "EOA" ? normalized : null);
    const positionEvents = owner
      ? state.backingPositionEvents
        .filter((position) => position.owner === owner)
        .slice(0, 100)
      : [];
    const positionResults = await rpcBatch(positionEvents.map((position) => ({
      method: "eth_call",
      params: [{
        to: BACKING_VAULT,
        data: `${SELECTORS.positions}${position.positionId.slice(2)}`,
      }, "latest"],
    })));
    const tokensByMarketId = new Map(state.marketTokens.map((token) => [token.marketId, token]));
    const backingPositions = positionEvents.map((event, index) => {
      const result = positionResults[index];
      const positionOwner = decodeAddress(`0x${wordAt(result, 1)}`);
      const amountRaw = decodeUint(result, 3).toString();
      const token = tokensByMarketId.get(event.marketId);
      return {
        positionId: event.positionId,
        marketId: event.marketId,
        tokenAddress: token?.address ?? null,
        symbol: token?.symbol ?? "Unknown market",
        decimals: token?.decimals ?? 18,
        amountRaw,
        unlockAt: decodeUint(result, 4).toString(),
        active: positionOwner !== ZERO_ADDRESS && amountRaw !== "0",
        transactionHash: event.transactionHash,
        blockNumber: event.blockNumber,
      };
    });
    return {
      chainId: EXPECTED_CHAIN_ID,
      headBlock: headBlock?.toString() ?? null,
      address: normalized,
      nativeBalanceWei: BigInt(nativeBalanceWei).toString(),
      nonce: BigInt(nonce).toString(),
      accountType,
      userVault,
      marketTokenBalances,
      backingPositions,
      indexedFromBlock: state.tokenIndexFromBlock,
      indexedThroughBlock: state.tokenIndexThroughBlock,
    };
  }

  function updateRate() {
    const ordered = [...liveBlocks].sort((a, b) => Number(BigInt(a.timestamp) - BigInt(b.timestamp)));
    if (!ordered.length) {
      liveRate = { transactions: 0, tps: 0, windowSeconds: 0 };
      return;
    }
    const latestTimestamp = BigInt(ordered[ordered.length - 1].timestamp);
    const oldestCachedTimestamp = BigInt(ordered[0].timestamp);
    const windowStart = latestTimestamp - 60n > oldestCachedTimestamp
      ? latestTimestamp - 60n
      : oldestCachedTimestamp;
    const blocksInWindow = ordered.filter((block) => BigInt(block.timestamp) >= windowStart);
    const transactions = blocksInWindow.reduce((total, block) => total + block.transactions.length, 0);
    const elapsed = Number(latestTimestamp - windowStart);
    liveRate = {
      transactions,
      tps: elapsed > 0 ? transactions / elapsed : 0,
      windowSeconds: Math.max(0, Math.min(60, elapsed)),
    };
  }

  async function updateLiveData(force = false) {
    if (!force && now() - latestLiveAt < liveIntervalMs) return;
    const [chainId, latestHex] = await Promise.all([
      rpc("eth_chainId"),
      rpc("eth_blockNumber"),
    ]);
    if (typeof chainId !== "string" || chainId.toLowerCase() !== EXPECTED_CHAIN_ID) {
      throw new Error("RPC returned an unexpected Arithmos chain ID.");
    }

    const latest = BigInt(latestHex);
    headBlock = latest;
    const lastCached = liveBlocks.length
      ? BigInt(liveBlocks.reduce((max, block) => BigInt(block.number) > max ? block.number : max, 0n).toString())
      : null;
    let firstHeight;
    if (lastCached === null || latest - lastCached > 40n) {
      firstHeight = latest > 26n ? latest - 26n : 0n;
      liveBlocks = [];
      olderTransactionBlocks = [];
      olderTransactionCursor = firstHeight - 1n;
    } else {
      firstHeight = lastCached + 1n;
    }

    if (firstHeight <= latest) {
      const heights = [];
      for (let height = firstHeight; height <= latest; height += 1n) heights.push(height);
      liveBlocks.push(...await rpcBlocks(heights, true));
    }

    const latestTimestamp = liveBlocks.length
      ? BigInt(liveBlocks.reduce((newest, block) => BigInt(block.timestamp) > newest ? block.timestamp : newest, 0n).toString())
      : 0n;
    liveBlocks = liveBlocks
      .filter((block) => BigInt(block.timestamp) >= latestTimestamp - 120n)
      .sort((a, b) => BigInt(a.number) > BigInt(b.number) ? -1 : 1)
      .slice(0, 80);
    updateRate();
    latestLiveAt = now();
  }

  async function updateMedianGasPrice(force = false) {
    if (!force && now() - latestFeeAt < feeIntervalMs) return;
    const history = await rpc("eth_feeHistory", ["0xc", "latest", [50]]);
    const baseFees = history?.baseFeePerGas || [];
    const rewards = history?.reward || [];
    const prices = rewards.map((reward, index) => {
      if (!reward?.[0] || !baseFees[index]) return null;
      return BigInt(reward[0]) + BigInt(baseFees[index]);
    }).filter((value) => value !== null);
    medianGasPriceWei = medianBigInt(prices);
    latestFeeAt = now();
  }

  async function indexNextBatch() {
    if (headBlock === null) return;
    const start = BigInt(state.nextBlock);
    if (start > headBlock) return;
    const end = start + BigInt(indexBatchSize) - 1n > headBlock
      ? headBlock
      : start + BigInt(indexBatchSize) - 1n;
    const heights = [];
    for (let height = start; height <= end; height += 1n) heights.push(height);
    const blocks = await rpcBlocks(heights, false);

    for (const block of blocks) {
      const number = BigInt(block.number);
      const timestamp = BigInt(block.timestamp);
      const transactionCount = BigInt(block.transactions.length);
      const date = utcDate(timestamp);
      state.dailyTransactions[date] = (
        BigInt(state.dailyTransactions[date] || "0") + transactionCount
      ).toString();
      state.totalTransactions = (BigInt(state.totalTransactions) + transactionCount).toString();
      if (state.genesisTimestamp === null) state.genesisTimestamp = timestamp.toString();
      state.indexedThroughBlock = number.toString();
      state.indexedThroughTimestamp = timestamp.toString();
      state.nextBlock = (number + 1n).toString();
    }
    state.updatedAt = new Date(now()).toISOString();
    await saveState();
  }

  function getTransactionsFromBlocks(blocks) {
    const marketTokensByAddress = new Map(state.marketTokens.map((token) => [
      token.address.toLowerCase(),
      token,
    ]));
    return [...blocks]
      .sort((a, b) => BigInt(a.number) > BigInt(b.number) ? -1 : 1)
      .flatMap((block) => [...block.transactions].reverse().map((transaction) => {
        const cachedReceipt = receiptCache.get(transaction.hash);
        const erc20Transfers = (cachedReceipt?.erc20Transfers || []).map((transfer) => {
          const token = marketTokensByAddress.get(transfer.tokenAddress);
          return {
            ...transfer,
            symbol: token?.symbol ?? null,
            decimals: token?.decimals ?? null,
          };
        });
        return {
          hash: transaction.hash,
          from: transaction.from,
          to: transaction.to,
          value: transaction.value,
          blockNumber: BigInt(block.number).toString(),
          timestamp: block.timestamp,
          receiptChecked: receiptCache.has(transaction.hash),
          rewardPaid: cachedReceipt?.rewardPaid ?? null,
          erc20Transfers,
        };
      }));
  }

  function getRecentTransactions() {
    return getTransactionsFromBlocks([...liveBlocks, ...olderTransactionBlocks]).slice(0, 10);
  }

  async function fillOlderTransactionBlocks(blockCount) {
    if (transactionHistoryFillPromise) {
      await transactionHistoryFillPromise;
      return;
    }
    if (olderTransactionCursor === null || olderTransactionCursor < 0n) return;
    transactionHistoryFillPromise = (async () => {
      const heights = [];
      let cursor = olderTransactionCursor;
      while (heights.length < blockCount && cursor >= 0n) {
        heights.push(cursor);
        cursor -= 1n;
      }
      if (!heights.length) return;
      const blocks = await rpcBlocks(heights, true);
      olderTransactionBlocks.push(...blocks);
      olderTransactionCursor = cursor;
    })().finally(() => { transactionHistoryFillPromise = null; });
    await transactionHistoryFillPromise;
  }

  async function fillRecentTransactions(force = false) {
    if (
      getRecentTransactions().length >= 10 ||
      olderTransactionCursor === null ||
      olderTransactionCursor < 0n ||
      olderTransactionBlocks.length >= 400 ||
      (!force && now() - latestTransactionFillAt < 30_000)
    ) return;
    await fillOlderTransactionBlocks(5);
    latestTransactionFillAt = now();
  }

  async function updateTransactionReceipts(transactions) {
    const missing = transactions
      .filter((transaction) => !receiptCache.has(transaction.hash))
      .slice(0, 10);
    if (!missing.length) return;
    const requests = missing.map((transaction, index) => ({
      jsonrpc: "2.0",
      id: index + 1,
      method: "eth_getTransactionReceipt",
      params: [transaction.hash],
    }));
    const responses = await post(requests);
    if (!Array.isArray(responses)) throw new Error("RPC did not return transaction receipt results.");
    const byId = new Map(responses.map((response) => [response.id, response]));
    for (let index = 0; index < missing.length; index += 1) {
      const response = byId.get(index + 1);
      if (!response || response.error || !response.result) continue;
      receiptCache.set(missing[index].hash, {
        rewardPaid: decodeArithmosRewardPaid(response.result),
        erc20Transfers: decodeArithmosErc20Transfers(response.result),
      });
    }
    while (receiptCache.size > 200) {
      receiptCache.delete(receiptCache.keys().next().value);
    }
  }

  async function updateRecentReceipts() {
    await updateTransactionReceipts(getRecentTransactions());
  }

  async function getTransactionPage({ offset = 0, limit = 10 } = {}) {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10_000) {
      throw new RangeError("Transaction page offset must be between 0 and 10000.");
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > 10) {
      throw new RangeError("Transaction page size must be between 1 and 10.");
    }
    const requiredCount = offset + limit + 1;
    while (
      getTransactionsFromBlocks([...liveBlocks, ...olderTransactionBlocks]).length < requiredCount &&
      olderTransactionCursor !== null &&
      olderTransactionCursor >= 0n
    ) {
      const previousBlockCount = olderTransactionBlocks.length;
      await fillOlderTransactionBlocks(20);
      if (olderTransactionBlocks.length === previousBlockCount) break;
    }
    let transactions = getTransactionsFromBlocks([...liveBlocks, ...olderTransactionBlocks]);
    const page = transactions.slice(offset, offset + limit);
    await updateTransactionReceipts(page);
    transactions = getTransactionsFromBlocks([...liveBlocks, ...olderTransactionBlocks]);
    return {
      items: transactions.slice(offset, offset + limit),
      offset,
      limit,
      hasPreviousPage: offset > 0,
      hasNextPage: offset < 10_000 && transactions.length > offset + limit,
    };
  }

  async function runCycle() {
    if (cyclePromise) return cyclePromise;
    cyclePromise = (async () => {
      try {
        await updateLiveData();
        lastError = null;
      } catch (error) {
        lastError = error instanceof Error ? error.message : "Live RPC refresh failed.";
        logger.warn?.(`Explorer live refresh failed: ${lastError}`);
      }
      try {
        await updateMedianGasPrice();
      } catch (error) {
        const message = error instanceof Error ? error.message : "Gas history refresh failed.";
        if (!lastError) lastError = message;
        logger.warn?.(`Explorer fee history refresh failed: ${message}`);
      }
      try {
        await indexNextBatch();
      } catch (error) {
        const message = error instanceof Error ? error.message : "History indexing failed.";
        if (!lastError) lastError = message;
        logger.warn?.(`Explorer history indexing failed: ${message}`);
      }
      try {
        await fillRecentTransactions();
      } catch (error) {
        const message = error instanceof Error ? error.message : "Recent transactions refresh failed.";
        if (!lastError) lastError = message;
        logger.warn?.(`Explorer latest transactions refresh failed: ${message}`);
      }
      try {
        await updateRecentReceipts();
      } catch (error) {
        const message = error instanceof Error ? error.message : "Transaction receipt lookup failed.";
        if (!lastError) lastError = message;
        logger.warn?.(`Explorer transaction receipt lookup failed: ${message}`);
      }
      try {
        await refreshMarketTokens();
      } catch (error) {
        const message = error instanceof Error ? error.message : "Market token registry refresh failed.";
        if (!lastError) lastError = message;
        logger.warn?.(`Explorer market token refresh failed: ${message}`);
      }
      try {
        await indexTokenEvents();
      } catch (error) {
        const message = error instanceof Error ? error.message : "Token event indexing failed.";
        if (!lastError) lastError = message;
        logger.warn?.(`Explorer token event indexing failed: ${message}`);
      }
      try {
        await backfillTokenEvents();
      } catch (error) {
        const message = error instanceof Error ? error.message : "Older token event indexing failed.";
        if (!lastError) lastError = message;
        logger.warn?.(`Explorer older token event indexing failed: ${message}`);
      }
    })().finally(() => { cyclePromise = null; });
    return cyclePromise;
  }

  function getHistory() {
    const today = utcDate(BigInt(Math.floor(now() / 1000)));
    const dates = Array.from({ length: 14 }, (_, index) => {
      const date = new Date(`${today}T00:00:00.000Z`);
      date.setUTCDate(date.getUTCDate() - (13 - index));
      return date.toISOString().slice(0, 10);
    });
    const genesisDate = state.genesisTimestamp === null ? null : utcDate(BigInt(state.genesisTimestamp));
    const indexedDate = state.indexedThroughTimestamp === null
      ? null
      : utcDate(BigInt(state.indexedThroughTimestamp));
    const dailyTransactions = { ...state.dailyTransactions };
    const liveDates = new Set();
    const indexedThroughBlock = state.indexedThroughBlock === null
      ? null
      : BigInt(state.indexedThroughBlock);
    for (const block of liveBlocks) {
      if (indexedThroughBlock !== null && BigInt(block.number) <= indexedThroughBlock) continue;
      const date = utcDate(BigInt(block.timestamp));
      liveDates.add(date);
      dailyTransactions[date] = (
        BigInt(dailyTransactions[date] || "0") + BigInt(block.transactions.length)
      ).toString();
    }
    const days = dates.map((date) => {
      if (genesisDate && date < genesisDate) return { date, transactions: 0 };
      if ((!indexedDate || date > indexedDate) && !liveDates.has(date)) {
        return { date, transactions: null };
      }
      return { date, transactions: Number(dailyTransactions[date] || "0") };
    });
    const indexedThrough = indexedThroughBlock;
    const totalBlocks = headBlock === null ? null : headBlock + 1n;
    const completedBlocks = indexedThrough === null ? 0n : indexedThrough + 1n;
    const progressPercent = totalBlocks === null || totalBlocks === 0n
      ? 0
      : Math.min(100, Number((completedBlocks * 10_000n) / totalBlocks) / 100);
    return {
      days,
      genesisTimestamp: state.genesisTimestamp,
      totalTransactions: state.totalTransactions,
      indexedThroughBlock: state.indexedThroughBlock,
      indexedThroughTimestamp: state.indexedThroughTimestamp,
      headBlock: headBlock?.toString() ?? null,
      progressPercent,
      caughtUp: headBlock !== null && BigInt(state.nextBlock) > headBlock,
      updatedAt: state.updatedAt,
    };
  }

  function getDashboard() {
    const history = getHistory();
    const blocks = [...liveBlocks].sort((a, b) => BigInt(a.number) > BigInt(b.number) ? -1 : 1);
    const indexedThrough = state.indexedThroughBlock === null
      ? null
      : BigInt(state.indexedThroughBlock);
    const liveTransactionsBeyondIndex = liveBlocks.reduce((total, block) => {
      if (indexedThrough !== null && BigInt(block.number) <= indexedThrough) return total;
      return total + BigInt(block.transactions.length);
    }, 0n);
    const knownTransactionCount = BigInt(state.totalTransactions) + liveTransactionsBeyondIndex;
    const recentBlocks = blocks.slice(0, 10).map((block) => ({
      number: BigInt(block.number).toString(),
      numberHex: block.number,
      hash: block.hash,
      timestamp: block.timestamp,
      transactions: block.transactions.length,
      gasUsed: block.gasUsed,
      producer: block.miner || block.author || "",
    }));
    const recentTransactions = getRecentTransactions();
    const recentPayoutActivity = recentTransactions
      .filter((transaction) => transaction.rewardPaid)
      .reverse()
      .map((transaction) => ({
        blockNumber: transaction.blockNumber,
        timestamp: transaction.timestamp,
        amountWei: transaction.rewardPaid.amountWei,
      }));
    return {
      chainId: EXPECTED_CHAIN_ID,
      latestBlock: headBlock?.toString() ?? null,
      finalizedBlock: headBlock?.toString() ?? null,
      transactions: knownTransactionCount.toString(),
      transactionsComplete: history.caughtUp,
      transactionProgress: {
        indexedThroughBlock: history.indexedThroughBlock,
        headBlock: history.headBlock,
        progressPercent: history.progressPercent,
        caughtUp: history.caughtUp,
        lastUpdated: history.updatedAt,
      },
      tps: liveRate,
      medianGasPriceWei: medianGasPriceWei?.toString() ?? null,
      recentBlocks,
      recentTransactions,
      recentPayoutActivity,
      marketTokenCount: state.marketTokens.length,
      marketTokenIndex: {
        fromBlock: state.tokenIndexFromBlock,
        throughBlock: state.tokenIndexThroughBlock,
        nextBlock: state.tokenIndexNextBlock,
        transferCount: state.tokenTransfers.length,
      },
      history,
      error: lastError,
    };
  }

  async function start() {
    await loadState();
    await Promise.all([
      updateLiveData(true),
      updateMedianGasPrice(true),
    ]);
    try {
      await refreshMarketTokens(true);
      await indexTokenEvents();
    } catch (error) {
      lastError = error instanceof Error ? error.message : "Market token index is unavailable.";
      logger.warn?.(`Explorer market token startup failed: ${lastError}`);
    }
    latestTransactionFillAt = now() - 20_000;
    timer = setInterval(() => { void runCycle(); }, indexIntervalMs);
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  return {
    start,
    stop,
    runCycle,
    indexNextBatch,
    refreshMarketTokens,
    indexTokenEvents,
    getMarketTokens,
    getTokenDetails,
    getAddressDetails,
    getTransactionPage,
    getDashboard,
    getHistory,
  };
}
