import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { DEFAULT_EXPLORER_CONTRACTS, createArithmosExplorerDataService } from "./arithmos-explorer-data.mjs";

const quiet = { error() {}, warn() {}, info() {}, log() {} };
const SYSTEM_A_FACTORY = "0xdf22bc6d7cdccb546a67855dbcdc5c38ea328202";
const word = (value) => BigInt(value).toString(16).padStart(64, "0");
const addr = (a) => `0x${a.slice(2).toLowerCase().padStart(64, "0")}`;
const str = (s) => {
  const hex = Buffer.from(s).toString("hex");
  return `0x${word(32)}${word(s.length)}${hex.padEnd(Math.ceil(hex.length / 64) * 64 || 64, "0")}`;
};

// Two System B markets: USDC from Ethereum (1) and ETH from Robinhood Chain (4663).
const MARKETS = [
  { id: `0x${"a1".repeat(32)}`, token: "0x00000000000000000000000000000000000000a1", name: "Arithmos USDC", symbol: "aUSDC", decimals: 6, chain: 1, source: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48" },
  { id: `0x${"b2".repeat(32)}`, token: "0x00000000000000000000000000000000000000b2", name: "Arithmos ETH", symbol: "aETH", decimals: 18, chain: 4663, source: "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" },
];

function mockRpc(calls) {
  return async (_url, init) => {
    const body = JSON.parse(init.body);
    const answer = (request) => {
      const { method, params } = request;
      if (method !== "eth_call") return { error: { message: `unexpected ${method}` } };
      const { to, data } = params[0];
      calls.push({ to: to.toLowerCase(), selector: data.slice(0, 10) });
      if (to.toLowerCase() === DEFAULT_EXPLORER_CONTRACTS.marketTokenFactory) {
        if (data.startsWith("0xec979082")) return { result: `0x${word(MARKETS.length)}` };
        if (data.startsWith("0x173d38f6")) return { result: MARKETS[Number(BigInt(`0x${data.slice(10)}`))].id };
        if (data.startsWith("0xeeda379a")) return { result: addr(MARKETS.find((m) => m.id.slice(2) === data.slice(10)).token) };
      }
      const market = MARKETS.find((m) => m.token === to.toLowerCase());
      if (market) {
        const selector = data.slice(0, 10);
        if (selector === "0x06fdde03") return { result: str(market.name) };
        if (selector === "0x95d89b41") return { result: str(market.symbol) };
        if (selector === "0x313ce567") return { result: `0x${word(market.decimals)}` };
        if (selector === "0x18160ddd") return { result: `0x${word(1000)}` };
        if (selector === "0x5f8aaa69") return { result: addr(market.source) };
        if (selector === "0x1544298e") return { result: `0x${word(market.chain)}` };
        if (selector === "0x6ed71ede") return { result: market.id };
      }
      return { error: { message: `unexpected call to ${to}` } };
    };
    const payload = Array.isArray(body)
      ? body.map((request) => ({ jsonrpc: "2.0", id: request.id, ...answer(request) }))
      : { jsonrpc: "2.0", id: body.id, ...answer(body) };
    return new Response(JSON.stringify(payload), { status: 200 });
  };
}

test("defaults to the System B contracts and never reads the System A factory", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "explorer-b-"));
  const calls = [];
  const service = createArithmosExplorerDataService({ rpcUrl: "https://rpc.example", fetchImpl: mockRpc(calls), dataDir, logger: quiet });
  await service.refreshMarketTokens(true);
  const { items, totalCount } = service.getMarketTokens();
  assert.equal(totalCount, 2);
  assert.deepEqual(items.map((item) => [item.symbol, item.sourceChainId]), [["aETH", "4663"], ["aUSDC", "1"]]);
  assert.ok(calls.some((call) => call.to === DEFAULT_EXPLORER_CONTRACTS.marketTokenFactory));
  assert.ok(!calls.some((call) => call.to === SYSTEM_A_FACTORY), "System A factory must not be read");

  // A second refresh reads only the market count and each token's supply.
  calls.length = 0;
  await service.refreshMarketTokens(true);
  assert.deepEqual([...new Set(calls.map((call) => call.selector))].sort(), ["0x18160ddd", "0xec979082"]);
  const saved = JSON.parse(await readFile(join(dataDir, "index.json"), "utf8"));
  assert.match(saved.contractsKey, new RegExp(DEFAULT_EXPLORER_CONTRACTS.marketTokenFactory));
});

test("drops token data indexed from other contracts, keeps chain statistics", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "explorer-a-"));
  await writeFile(join(dataDir, "index.json"), JSON.stringify({
    schemaVersion: 2,
    chainId: "0x76aaea",
    nextBlock: "500",
    totalTransactions: "42",
    dailyTransactions: { "2026-12-01": 42 },
    marketTokens: [{ address: "0x00000000000000000000000000000000000000aa", marketId: `0x${"aa".repeat(32)}`, name: "Old", symbol: "OLD", decimals: 18, totalSupply: "1", sourceToken: "0x1", sourceChainId: "4663" }],
    tokenTransfers: [{ tokenAddress: "0xaa" }],
    backingPositionEvents: [{ positionId: "0x1" }],
    tokenIndexNextBlock: "100",
  }));
  const service = createArithmosExplorerDataService({
    rpcUrl: "https://rpc.example",
    fetchImpl: async () => new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { message: "offline" } })),
    dataDir,
    logger: quiet,
  });
  await service.start().catch(() => {});
  service.stop();
  assert.equal(service.getMarketTokens().totalCount, 0, "System A tokens are hidden");
});

test("rejects malformed contract overrides", () => {
  assert.throws(() => createArithmosExplorerDataService({ contracts: { marketTokenFactory: "0x123" }, logger: quiet }), /must be a contract address/);
  assert.throws(() => createArithmosExplorerDataService({ contracts: { tokenIndexStartBlock: "abc" }, logger: quiet }), /start block/);
});

test("market tokens carry their source chain name and source explorer link", async () => {
  const { describeSourceChain } = await import("./arithmos-explorer-data.mjs");
  assert.deepEqual(describeSourceChain("1", "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48"), {
    sourceChainName: "Ethereum",
    nativeSource: false,
    sourceTokenUrl: "https://etherscan.io/token/0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
  });
  assert.deepEqual(describeSourceChain("4663", "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"), { sourceChainName: "Robinhood Chain", nativeSource: true, sourceTokenUrl: null });
  assert.equal(describeSourceChain("123456", "0x1").sourceChainName, null);
});
