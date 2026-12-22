"""Sector and sub-industry for every NSE stock.

NSE publishes a sector ("Industry") only for stocks in its indices. Yahoo's
search lookup gives a sector and industry for nearly every NSE symbol; that
industry is used as the sub-industry for all stocks.

Stocks without an NSE sector get one inferred from their Yahoo industry: the
NSE sector most common among classified stocks with the same Yahoo industry
(falling back to the same Yahoo sector).

Lookups are saved in data/classification.csv, which is committed to the repo,
so builds only look up symbols that are new.
"""
from __future__ import annotations

import csv
import os
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
FILE = ROOT / "data" / "classification.csv"
# lookups made during a Vercel build are kept here for the next build
CACHE = Path(os.environ["PRICE_CACHE"]) / "classification.csv" if os.environ.get("PRICE_CACHE") else None
UA = {"User-Agent": "Mozilla/5.0 (stage-scan-india)"}
SEARCH = "https://query1.finance.yahoo.com/v1/finance/search"


def _lookup(sym: str, ticker: str | None = None) -> tuple[str, str, str]:
    ticker = ticker or f"{sym}.NS"
    try:
        r = requests.get(SEARCH, params={"q": ticker, "quotesCount": 3, "newsCount": 0}, headers=UA, timeout=20)
        for q in r.json().get("quotes", []):
            if q.get("symbol") == ticker:
                return sym, q.get("sector") or "", q.get("industry") or ""
    except Exception:  # noqa: BLE001
        pass
    return sym, "", ""


def load() -> dict[str, tuple[str, str]]:
    out: dict[str, tuple[str, str]] = {}
    for p in (FILE, CACHE):
        if p and p.exists():
            with p.open() as f:
                for r in csv.DictReader(f):
                    if r["yahoo_industry"] or r["symbol"] not in out:
                        out[r["symbol"]] = (r["yahoo_sector"], r["yahoo_industry"])
    return out


def save(data: dict[str, tuple[str, str]]) -> None:
    path = CACHE or FILE
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["symbol", "yahoo_sector", "yahoo_industry"])
        for s in sorted(data):
            w.writerow([s, *data[s]])


def update(symbols, workers: int = 4, retry: int = 200) -> dict[str, tuple[str, str]]:
    """Look up symbols not seen before, then retry some that came back blank.
    symbols: a list of NSE symbols, or a dict of symbol -> Yahoo ticker."""
    tick = symbols if isinstance(symbols, dict) else {s: f"{s}.NS" for s in symbols}
    symbols = list(tick)
    data = load()
    missing = [s for s in symbols if s not in data]
    if missing:
        print(f"classifying {len(missing)} new symbols")
        with ThreadPoolExecutor(workers) as ex:
            for sym, sec, ind in ex.map(lambda s: _lookup(s, tick[s]), missing):
                data[sym] = (sec, ind)
        save(data)
    # Yahoo rate-limits bursts: retry earlier blanks slowly, a limited number per build
    blanks = [s for s in symbols if not data.get(s, ("", ""))[1]][:retry]
    if blanks:
        found = 0
        for s in blanks:
            sym, sec, ind = _lookup(s, tick[s])
            if ind:
                data[s] = (sec, ind); found += 1
            time.sleep(0.35)
        print(f"retried {len(blanks)} unclassified symbols, found {found}")
        save(data)
    return data


def apply(uni, data: dict[str, tuple[str, str]]):
    """Add `sub` (sub-industry) and fill `industry` for Unclassified stocks. Returns the DataFrame."""
    uni = uni.copy()
    uni["ysec"] = uni["symbol"].map(lambda s: data.get(s, ("", ""))[0])
    uni["sub"] = uni["symbol"].map(lambda s: data.get(s, ("", ""))[1])

    by_ind, by_sec = defaultdict(Counter), defaultdict(Counter)
    for nse, ysec, yind in zip(uni["industry"], uni["ysec"], uni["sub"]):
        if nse != "Unclassified":
            if yind:
                by_ind[yind][nse] += 1
            if ysec:
                by_sec[ysec][nse] += 1

    def infer(row):
        if row["industry"] != "Unclassified":
            return row["industry"]
        if row["sub"] in by_ind:
            return by_ind[row["sub"]].most_common(1)[0][0]
        if row["ysec"] in by_sec:
            return by_sec[row["ysec"]].most_common(1)[0][0]
        return "Unclassified"

    uni["industry"] = uni.apply(infer, axis=1)
    uni["sub"] = uni["sub"].replace("", "Unclassified")
    return uni.drop(columns="ysec")
