"""Today's prices for every NSE equity from NSE's own live market data server.

NSE publishes it as an MCP server (JSON-RPC over HTTP, no sign-in), refreshed
every minute in market hours. One call returns at most 500 stocks by symbol
prefix, so all of them take about 40 calls. Any problem returns no prices and
the caller uses Yahoo instead.
"""
from __future__ import annotations

import json
import string
import time

import requests

URL = "https://mcp.nseindia.in/cmmkt/mcp"
LIMIT = 500


class _Client:
    def __init__(self) -> None:
        self.s = requests.Session()
        self.s.headers.update({"Accept": "application/json, text/event-stream", "User-Agent": "stage-scan-india/1.0"})
        self.n = 0
        self._rpc("initialize", {"protocolVersion": "2025-03-26", "capabilities": {},
                                 "clientInfo": {"name": "stage-scan-india", "version": "1.0"}})
        self._post({"jsonrpc": "2.0", "method": "notifications/initialized"})

    def _post(self, body: dict) -> requests.Response:
        r = self.s.post(URL, json=body, timeout=20)
        r.raise_for_status()
        if r.headers.get("Mcp-Session-Id"):
            self.s.headers["Mcp-Session-Id"] = r.headers["Mcp-Session-Id"]
        return r

    def _rpc(self, method: str, params: dict) -> dict:
        self.n += 1
        r = self._post({"jsonrpc": "2.0", "id": self.n, "method": method, "params": params})
        r.encoding = "utf-8"
        if "text/event-stream" in r.headers.get("Content-Type", ""):
            msgs = [json.loads(x[5:]) for x in r.text.splitlines() if x.startswith("data:") and x[5:].strip()]
            msg = next(m for m in msgs if m.get("id") == self.n)
        else:
            msg = r.json()
        if "error" in msg:
            raise RuntimeError(msg["error"])
        return msg["result"]

    def stocks(self, prefix: str) -> list[dict]:
        res = self._rpc("tools/call", {"name": "cm_get_equity_stocks", "arguments": {"limit": LIMIT, "symbolFilter": prefix}})
        if res.get("isError"):
            raise RuntimeError(str(res.get("content"))[:200])
        time.sleep(0.2)  # be gentle: about five calls a second
        return json.loads(res["content"][0]["text"])["stocks"]


def quotes(day: str) -> tuple[str, dict[str, tuple]]:
    """(newest trading date on the server, symbol -> (open, high, low, last, volume, previous
    close)), only quotes from `day` (YYYY-MM-DD). The date is "" if the server failed."""
    try:
        c, out, newest = _Client(), {}, ""
        todo = list(string.ascii_uppercase + string.digits)
        while todo:
            p = todo.pop(0)
            rows = c.stocks(p)
            if len(rows) >= LIMIT:  # cut off: ask again by two letters
                todo += [p + x for x in string.ascii_uppercase + string.digits + "&-"]
            for x in rows:
                newest = max(newest, x["latestTimestamp"][:10])
                if x["latestTimestamp"][:10] == day and x["lastTradedPrice"] and x["openPrice"] and x["series"] in ("EQ", "BE", "BZ"):
                    out[x["symbol"]] = (x["openPrice"], x["highPrice"], x["lowPrice"], x["lastTradedPrice"], x["volume"], x["preClosePrice"])
        print(f"NSE live: {len(out)} stocks for {day} in {c.n} calls, newest prices from {newest or 'none'}")
        return newest, out
    except Exception as e:  # noqa: BLE001 - live prices are optional
        print("NSE live prices not available:", type(e).__name__, str(e)[:150])
        return "", {}


if __name__ == "__main__":
    _, q = quotes(time.strftime("%Y-%m-%d", time.gmtime(time.time() + 19800)))
    print({s: q.get(s) for s in ("RELIANCE", "M&M", "TCS")})
