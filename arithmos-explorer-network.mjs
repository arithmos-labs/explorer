// Which Arithmos network this explorer serves. Mainnet unless ARITHMOS_NETWORK=testnet.
export const ARITHMOS_NETWORKS = {
  mainnet: {
    id: "mainnet",
    name: "Mainnet",
    chainId: 7777002,
    chainIdHex: "0x76aaea",
    symbol: "ARITHM",
    explorerUrl: "https://explorer.arithmos.fun",
    rpcUrl: "https://rpc.arithmos.fun",
  },
  testnet: {
    id: "testnet",
    name: "Testnet",
    chainId: 7777001,
    chainIdHex: "0x76aae9",
    symbol: "tARITHM",
    explorerUrl: "https://testnet-explorer.arithmos.fun",
    rpcUrl: "https://testnet-rpc.arithmos.fun",
  },
};

export function explorerNetwork(env = process.env) {
  const id = (env.ARITHMOS_NETWORK || "mainnet").trim().toLowerCase();
  const network = ARITHMOS_NETWORKS[id];
  if (!network) throw new Error("ARITHMOS_NETWORK must be mainnet or testnet.");
  return network;
}

/** Rewrites the mainnet page text for the network being served and adds the network switch. */
export function applyNetworkToHtml(html, network) {
  const switcher =
    `<nav class="net-switch" aria-label="Network">` +
    `<a href="${ARITHMOS_NETWORKS.mainnet.explorerUrl}"${network.id === "mainnet" ? ' aria-current="page"' : ""}>Mainnet</a>` +
    `<a href="${ARITHMOS_NETWORKS.testnet.explorerUrl}"${network.id === "testnet" ? ' aria-current="page"' : ""}>Testnet</a>` +
    `</nav>`;
  let out = html
    .replace('<span id="network-status"', `${switcher}<span id="network-status"`)
    .replace(
      "</style>",
      ".net-switch{display:inline-flex;margin-left:auto;margin-right:12px;border:1px solid var(--line,#d9d4c7);border-radius:999px;padding:2px;font-size:12px}" +
        ".net-switch a{padding:4px 10px;border-radius:999px;color:inherit;text-decoration:none;opacity:.7}" +
        ".net-switch a[aria-current]{opacity:1;background:var(--panel,rgba(127,127,127,.15));font-weight:600}" +
        ".net-switch a:focus-visible{outline:2px solid currentColor}</style>",
    );
  if (network.id === "mainnet") return out;
  out = out
    .replaceAll("MAINNET · CHAIN 7777002 · ARITHM", `TESTNET · CHAIN ${network.chainId} · ${network.symbol}`)
    .replaceAll('d.chainId!=="0x76aaea"', `d.chainId!=="${network.chainIdHex}"`)
    .replaceAll('fmtAmount(wei,18,"ARITHM")', `fmtAmount(wei,18,"${network.symbol}")`)
    .replaceAll("Connecting to mainnet", "Connecting to testnet")
    .replaceAll("Loading live mainnet data", "Loading live testnet data")
    .replaceAll("Mainnet live", "Testnet live")
    .replaceAll("Mainnet unavailable", "Testnet unavailable");
  return out;
}
