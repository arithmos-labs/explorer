import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import test from "node:test";
import {
  getArithmosTransactionAmount,
  getArithmosTransfersFromReceipt,
  getErc20TransfersFromReceipt,
  serveArithmosExplorer,
} from "./arithmos-explorer.mjs";

test("Explorer prefers confirmed transfer amounts over zero outer transaction values", () => {
  assert.deepEqual(getArithmosTransactionAmount({
    value: "0x0",
    receiptChecked: true,
    rewardPaid: { amountWei: "6000000000000000000" },
  }), {
    kind: "transfer",
    amountWei: "6000000000000000000",
  });
});

test("Explorer shows native call value when a checked receipt has no transfer", () => {
  assert.deepEqual(getArithmosTransactionAmount({
    value: "0x0",
    receiptChecked: true,
    rewardPaid: null,
  }), {
    kind: "native",
    amountWei: "0",
  });
});

test("Explorer does not report zero transfer when a receipt is unavailable", () => {
  assert.deepEqual(getArithmosTransactionAmount({
    value: "0x0",
    receiptChecked: false,
    rewardPaid: null,
  }), {
    kind: "pending",
    amountWei: null,
  });
});

test("Explorer decodes confirmed ARITHM transfers from transaction receipts", () => {
  const receipt = {
    logs: [{
      address: "0xed78fe0fba94b0b9820ba5748eb791765bc95081",
      topics: [
        "0x6a1c9812f6d42eaf5c00058b4fc1d00233e24805a4965009d650401f50adc53e",
        "0x000000000000000000000000c553751533d82c7e96ec339088e262b4bee38647",
      ],
      data: `0x${[
        8n * 10n ** 18n,
        8n * 10n ** 18n,
        16n * 10n ** 18n,
        3n,
        4n,
      ].map((value) => value.toString(16).padStart(64, "0")).join("")}`,
    }],
  };
  assert.deepEqual(getArithmosTransfersFromReceipt(receipt), [{
    from: "0xed78fe0fba94b0b9820ba5748eb791765bc95081",
    recipient: "0xc553751533d82c7e96ec339088e262b4bee38647",
    amountWei: "8000000000000000000",
  }]);
  assert.deepEqual(getArithmosTransfersFromReceipt({ logs: [] }), []);
  assert.deepEqual(getArithmosTransfersFromReceipt(null), []);
});

test("Explorer decodes standard ERC-20 transfers without a token registry filter", () => {
  const receipt = {
    logs: [{
      address: "0x3333333333333333333333333333333333333333",
      topics: [
        "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",
        "0x0000000000000000000000004444444444444444444444444444444444444444",
        "0x0000000000000000000000005555555555555555555555555555555555555555",
      ],
      data: "0x" + (123n).toString(16).padStart(64, "0"),
      logIndex: "0x2",
    }],
  };
  assert.deepEqual(getErc20TransfersFromReceipt(receipt), [{
    tokenAddress: "0x3333333333333333333333333333333333333333",
    from: "0x4444444444444444444444444444444444444444",
    to: "0x5555555555555555555555555555555555555555",
    amountRaw: "123",
    logIndex: "2",
  }]);
  assert.deepEqual(getErc20TransfersFromReceipt({ logs: [] }), []);
});

test("explorer serves the Arithmos live overview and configured RPC", async (t) => {
  const server = createServer((req, res) => serveArithmosExplorer(req, res, {
    rpcUrl: "https://rpc.arithmos.fun/rpc",
  }));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const response = await fetch(`http://127.0.0.1:${address.port}/`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-security-policy"), /connect-src 'self' https:\/\/rpc\.arithmos\.fun/);
  const html = await response.text();
  assert.match(html, /Arithmos Explorer/);
  assert.match(html, /const rpcUrl\s*=\s*"https:\/\/rpc\.arithmos\.fun\/rpc"/);
  for (const section of [
    "Latest block",
    "Median gas price",
    "Market tokens",
    "Recent blocks",
    "Recent transactions",
    "Address ledger",
    "ERC-20 ledger balances",
    "BackingVault positions",
    "Native balance · ARITHM",
  ]) assert.ok(html.includes(section), `missing overview section: ${section}`);
  assert.match(html, /CHAIN 7777002/);
  assert.match(html, /ARITHM/);
  assert.match(html, /BigInt\(d\.chainId\)\.toString\(\)/);
  assert.doesNotMatch(html, /7,777,002/);
  assert.match(html, /href="https:\/\/x\.com\/arithmosfun"/);
  assert.match(html, /href="https:\/\/arithmos\.fun"/);
  assert.match(html, /viewBox="0 0 24 24"/);
  assert.doesNotMatch(html, /Network intelligence|Mainnet overview|Native ARITHM and ERC-20 holdings are tracked as distinct assets/i);
  assert.doesNotMatch(html, /Read-only Arithmos mainnet explorer|Index coverage is shown where available|not full-chain history/i);
  assert.doesNotMatch(html, /History completeness|Partial \/ not asserted|Transfer rows cover only the range|complete token history/i);
  assert.doesNotMatch(html, /Ethereum|Ether price|Market cap/i);
  assert.doesNotMatch(html, /Last safe block|id="safe"|sampled|Daily counts are not available/i);
  assert.match(html, /"\.\/api\/dashboard"/);
  assert.match(html, /api\/tokens/);
  assert.match(html, /api\/addresses\//);
  assert.match(html, /token\/"\+value/);
  assert.match(html, /address\/"\+value/);
  assert.match(html, /tx\/"\+value/);
  assert.match(html, /block\/"\+value/);
  assert.match(html, /arithmos-logo\.png/);
  assert.match(html, /eth_getBlockByNumber/);
  assert.match(html, /Latest committed blocks/);
  assert.match(html, /Indexed from block/);
  assert.match(html, /Indexed through block/);
  assert.doesNotMatch(html, /eth_getBlockByNumber", \["(?:safe|finalized)"/);
  assert.match(html, /Timestamp/);
  assert.match(html, /timeZone:"UTC"/);
  assert.match(html, /Timestamp \(UTC\)/);
  assert.match(html, /textContent/);
  assert.match(html, /setInterval\(\(\)=>\{if\(!document\.hidden\)void loadDashboard\(\)\},10000\)/);
  assert.match(html, /\.className="overview-layout"/);
  assert.match(html, /\.className="grid recent-activity-grid"/);
  assert.match(html, /\.classList\.add\("transactions-panel"\)/);
  assert.match(html, /location\.pathname\.endsWith\("\/"\)\?location\.pathname:location\.pathname\+"\/"/);
  assert.match(html, /new URL\(url,location\.origin\+explorerBasePath\)/);
  assert.match(html, /api\/transactions\?offset=/);
  assert.match(html, /limit=10/);
  assert.match(html, /getErc20TransfersFromReceipt/);
  assert.doesNotMatch(html, /__ERC20_TRANSFER_DECODER__/);
  assert.match(html, /recentBlocks/);
  assert.match(html, /function loadTransactionPage/);
  assert.match(html, /function updateHomeDashboard/);
  assert.match(html, /updateTransactionRows\(body,items\)/);
  assert.match(html, /auto-updates every 10 seconds/);
  assert.match(html, /Recent ARITHM transfers/);
  assert.match(html, /Arithmos transactions, including native and ERC-20 transfers/);
  assert.doesNotMatch(html, /Robinhood market tokens|ERC-20 contracts indexed on Arithmos/);
  assert.match(html, /Transfer details not indexed/);
  assert.match(html, /ARITHM transfers/);
  assert.match(html, /getArithmosTransfersFromReceipt/);
  assert.doesNotMatch(html, /__ARITHMOS_TRANSFER_DECODER__/);
  assert.doesNotMatch(html, /Current throughput|Observed network activity/);
  assert.doesNotMatch(html, /__ARITHMOS_TRANSACTION_AMOUNT_HELPER__/);
  assert.doesNotMatch(html, /Recent ARITHM payouts|payout events|Payout recipient/i);
  assert.match(html, /0x\[0-9a-fA-F\]\{64\}/);
  assert.match(html, /0x\[0-9a-fA-F\]\{40\}/);
});

test("explorer does not serve unsupported paths or methods", async () => {
  const server = createServer((req, res) => serveArithmosExplorer(req, res));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");

  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/private`, {
      method: "GET",
    });
    assert.equal(response.status, 404);
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("explorer serves EIP-3091 deep links as the explorer page", async () => {
  const server = createServer((req, res) => serveArithmosExplorer(req, res));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;
  const tx = `0x${"ab".repeat(32)}`;
  const account = `0x${"12".repeat(20)}`;

  try {
    for (const path of [`/tx/${tx}`, `/address/${account}`, `/token/${account}`, "/block/199075", "/block/latest", `/tx/${tx}?ref=wallet`]) {
      const response = await fetch(`${base}${path}`);
      assert.equal(response.status, 200, path);
      assert.match(await response.text(), /history\.replaceState/, path);
    }
    for (const path of ["/tx/0x1234", "/address/not-an-address", "/block/abc", "/tx/", "/tx/a/b"]) {
      const response = await fetch(`${base}${path}`);
      assert.equal(response.status, 404, path);
    }
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("explorer data service sends the RPC access key header only when configured", async () => {
  const { createArithmosExplorerDataService } = await import("./arithmos-explorer-data.mjs");
  const seen = [];
  const fetchImpl = async (_url, init) => {
    seen.push(init.headers);
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { message: "stop" } }), { status: 200 });
  };
  for (const rpcKey of ["secret-key", ""]) {
    const service = createArithmosExplorerDataService({
      rpcUrl: "https://rpc.example", rpcKey, fetchImpl, dataDir: "/tmp/arithmos-explorer-test",
      logger: { error() {}, warn() {}, info() {}, log() {} },
    });
    await service.start().catch(() => {});
    service.stop();
  }
  const withKey = seen.find((h) => h["x-arithmos-rpc-key"] === "secret-key");
  assert.ok(withKey, "key header sent");
  assert.ok(seen.some((h) => !("x-arithmos-rpc-key" in h)), "no header without key");
});
