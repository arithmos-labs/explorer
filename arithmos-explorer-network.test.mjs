import test from "node:test";
import assert from "node:assert/strict";
import { ARITHMOS_NETWORKS, applyNetworkToHtml, explorerNetwork } from "./arithmos-explorer-network.mjs";
import { ARITHMOS_EXPLORER_HTML } from "./arithmos-explorer.mjs";

test("mainnet is the default and testnet is opt-in", () => {
  assert.equal(explorerNetwork({}).chainIdHex, "0x76aaea");
  assert.equal(explorerNetwork({ ARITHMOS_NETWORK: "testnet" }).chainIdHex, "0x76aae9");
  assert.throws(() => explorerNetwork({ ARITHMOS_NETWORK: "devnet" }), /mainnet or testnet/);
});

test("mainnet page keeps its text and gains the network switch", () => {
  const html = applyNetworkToHtml(ARITHMOS_EXPLORER_HTML, ARITHMOS_NETWORKS.mainnet);
  assert.match(html, /MAINNET · CHAIN 7777002 · ARITHM/);
  assert.match(html, /<a href="https:\/\/explorer.arithmos.fun" aria-current="page">Mainnet<\/a>/);
  assert.match(html, /<a href="https:\/\/testnet-explorer.arithmos.fun">Testnet<\/a>/);
});

test("testnet page names the testnet, its chain and tARITHM", () => {
  const html = applyNetworkToHtml(ARITHMOS_EXPLORER_HTML, ARITHMOS_NETWORKS.testnet);
  assert.match(html, /TESTNET · CHAIN 7777001 · tARITHM/);
  assert.match(html, /d\.chainId!=="0x76aae9"/);
  assert.match(html, /fmtAmount\(wei,18,"tARITHM"\)/);
  assert.doesNotMatch(html, /Mainnet live|Connecting to mainnet|0x76aaea/);
  assert.match(html, /testnet-explorer.arithmos.fun" aria-current="page">Testnet/);
});
