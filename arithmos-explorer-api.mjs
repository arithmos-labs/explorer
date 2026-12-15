function sendJson(res, status, payload) {
  res.writeHead(status, {
    "cache-control": "no-store",
    "content-type": "application/json; charset=utf-8",
    "x-content-type-options": "nosniff",
  });
  res.end(JSON.stringify(payload));
}

function isAddress(value) {
  return /^0x[0-9a-f]{40}$/i.test(value);
}

export async function serveArithmosExplorerApi(req, res, explorerData) {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (!url.pathname.startsWith("/api/")) return false;
  if (req.method !== "GET") {
    sendJson(res, 405, { message: "Only GET requests are supported." });
    return true;
  }

  try {
    if (url.pathname === "/api/dashboard") {
      sendJson(res, 200, explorerData.getDashboard());
      return true;
    }
    if (url.pathname === "/api/transactions") {
      const offsetText = url.searchParams.get("offset") ?? "0";
      const limitText = url.searchParams.get("limit") ?? "10";
      const offset = Number(offsetText);
      const limit = Number(limitText);
      if (
        !/^\d+$/.test(offsetText) ||
        !/^\d+$/.test(limitText) ||
        !Number.isSafeInteger(offset) ||
        offset > 10_000 ||
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > 10
      ) {
        sendJson(res, 400, {
          message: "Transaction pages accept an offset up to 10000 and a page size from 1 to 10.",
        });
        return true;
      }
      sendJson(res, 200, await explorerData.getTransactionPage({ offset, limit }));
      return true;
    }
    if (url.pathname === "/api/tokens") {
      sendJson(res, 200, explorerData.getMarketTokens({
        offset: url.searchParams.get("offset"),
        limit: url.searchParams.get("limit"),
      }));
      return true;
    }

    const tokenPath = url.pathname.match(/^\/api\/tokens\/([^/]+)$/);
    if (tokenPath) {
      const address = decodeURIComponent(tokenPath[1]);
      if (!isAddress(address)) {
        sendJson(res, 400, { message: "Enter a valid market-token contract address." });
        return true;
      }
      const details = explorerData.getTokenDetails(address, {
        offset: url.searchParams.get("offset"),
        limit: url.searchParams.get("limit"),
      });
      if (!details) {
        sendJson(res, 404, { message: "This address is not a registered Arithmos market token." });
        return true;
      }
      sendJson(res, 200, details);
      return true;
    }

    const addressPath = url.pathname.match(/^\/api\/addresses\/([^/]+)$/);
    if (addressPath) {
      const address = decodeURIComponent(addressPath[1]);
      if (!isAddress(address)) {
        sendJson(res, 400, { message: "Enter a valid EVM address." });
        return true;
      }
      sendJson(res, 200, await explorerData.getAddressDetails(address));
      return true;
    }

    sendJson(res, 404, { message: "Explorer API route not found." });
    return true;
  } catch (error) {
    sendJson(res, 503, {
      message: error instanceof Error ? error.message : "Explorer data is temporarily unavailable.",
    });
    return true;
  }
}
