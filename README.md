# Arithmos Explorer

The block explorer for Arithmos (chain `7777002`), live at https://explorer.arithmos.fun. It reads the chain through the public JSON-RPC and has no write access.

| | |
| --- | --- |
| Chain ID | `7777002` (`0x76aaea`) |
| Native coin | `ARITHMOS` (`ARITHM`), 18 decimals |
| Default RPC | https://rpc.arithmos.fun |

## What it shows

- Blocks, with the proposer, the block reward at that height, tips and the base fee burned
- Transactions, with the transaction fee split into the burned base fee and the tip paid to the validator
- Addresses and their activity
- Market tokens from every version of Markets (V1, V2 and V3), Ledgers and backing positions. Tokens from the retired V1 and V2 factories are marked as retired

Deep links follow EIP-3091: `/tx/<hash>`, `/address/<address>`, `/block/<number>` and `/token/<address>`.

## Block reward

The reward starts at 1.268391679350583460 ARITHM per block and halves every 15,768,000 blocks (one year at 2-second blocks) for 20 years. From block 315,360,001 the reward is zero. The explorer computes the reward for any block from this schedule.

## Run it

Requires Node.js 22 or newer. There are no npm dependencies.

```bash
node arithmos-explorer-service.mjs
```

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8080` | HTTP port |
| `ARITHMOS_RPC_URL` | `https://rpc.arithmos.fun` | JSON-RPC endpoint |
| `ARITHMOS_RPC_KEY` | none | Optional gateway access key so indexing is not rate limited. Keep it out of Git |
| `ARITHMOS_EXPLORER_DATA_DIR` | `./explorer-data` (`/var/lib/arithmos/explorer-index` in Docker) | Where the index is stored. Mount a volume here |

Optional contract overrides: `ARITHMOS_MARKET_TOKEN_FACTORY_ADDRESS`, `ARITHMOS_USER_VAULT_FACTORY_ADDRESS`, `ARITHMOS_BACKING_VAULT_ADDRESS`, `ARITHMOS_TOKEN_INDEX_START_BLOCK`. When these contracts change, token data from the previous contracts is dropped and indexed again; block and transaction statistics are kept.

Retired market-token factories: on mainnet the V1 (`0xDf22Bc6D7CDcCB546A67855DbCDc5c38Ea328202`) and V2 (`0x1568A6b89559f6a6D761Fa4ebf8a26cccb218773`) factories are read too, so token and volume totals cover every version. Their transfers from before the index start are filled in from block 0 a few log ranges at a time. Set `ARITHMOS_LEGACY_MARKET_TOKEN_FACTORIES` to a comma-separated list to change them, or to `none` to turn this off.

`ARITHMOS_NETWORK` selects `mainnet` (default) or `testnet`; the header has a switch between the two explorers.

Health check: `GET /healthz`.

## Docker

```bash
docker build -t arithmos-explorer .
docker run -p 8080:8080 -v explorer-index:/var/lib/arithmos arithmos-explorer
```

## Tests

```bash
node --test
```

## License

Apache License 2.0. See [LICENSE](LICENSE).
