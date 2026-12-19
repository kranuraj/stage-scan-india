"""Download the NSE universe, sector map and daily price history.

Prices come from Yahoo Finance (SYMBOL.NS) and are cached in data/raw as
parquet, so later runs only fetch the most recent weeks.
"""
from __future__ import annotations

import io
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import pandas as pd
import requests

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
UA = {"User-Agent": "Mozilla/5.0 (stage-scan-india)"}
NSE = "https://nsearchives.nseindia.com"
YAHOO = "https://query1.finance.yahoo.com/v8/finance/chart/"

BENCHMARK = "^CRSLDX"  # Nifty 500
INDICES = {
    "^NSEI": "Nifty 50",
    "^CRSLDX": "Nifty 500",
    "^NSEBANK": "Nifty Bank",
    "^CNXIT": "Nifty IT",
    "^CNXAUTO": "Nifty Auto",
    "^CNXPHARMA": "Nifty Pharma",
    "^CNXFMCG": "Nifty FMCG",
    "^CNXMETAL": "Nifty Metal",
    "^CNXREALTY": "Nifty Realty",
    "^CNXENERGY": "Nifty Energy",
    "^CNXMEDIA": "Nifty Media",
    "^CNXPSUBANK": "Nifty PSU Bank",
    "^CNXINFRA": "Nifty Infra",
}
SECTOR_LISTS = [
    "ind_niftytotalmarket_list.csv",
    "ind_nifty500list.csv",
    "ind_niftymicrocap250_list.csv",
]


def _get(url: str, tries: int = 4) -> requests.Response:
    for i in range(tries):
        try:
            r = requests.get(url, headers=UA, timeout=30)
            if r.status_code == 200:
                return r
            if r.status_code == 404:
                r.raise_for_status()
        except requests.HTTPError:
            raise
        except requests.RequestException:
            pass
        time.sleep(2 ** i)
    raise RuntimeError(f"failed: {url}")


def universe() -> pd.DataFrame:
    """All NSE equities in EQ/BE/BZ series, with industry where NSE publishes one."""
    eq = pd.read_csv(io.StringIO(_get(f"{NSE}/content/equities/EQUITY_L.csv").text))
    eq.columns = [c.strip() for c in eq.columns]
    eq = eq[eq["SERIES"].str.strip().isin(["EQ", "BE", "BZ"])]
    df = pd.DataFrame({"symbol": eq["SYMBOL"].str.strip(), "name": eq["NAME OF COMPANY"].str.strip()})

    sectors: dict[str, str] = {}
    for f in SECTOR_LISTS:
        try:
            s = pd.read_csv(io.StringIO(_get(f"{NSE}/content/indices/{f}").text))
            for sym, ind in zip(s["Symbol"], s["Industry"]):
                sectors.setdefault(sym.strip(), ind.strip())
        except Exception as e:  # noqa: BLE001
            print("sector list failed", f, e)
    df["industry"] = df["symbol"].map(sectors).fillna("Unclassified")
    return df.drop_duplicates("symbol").reset_index(drop=True)


def _yahoo(ticker: str, rng: str) -> pd.DataFrame | None:
    try:
        j = _get(f"{YAHOO}{requests.utils.quote(ticker)}?range={rng}&interval=1d").json()
    except Exception:  # noqa: BLE001
        return None
    res = (j.get("chart") or {}).get("result")
    if not res or "timestamp" not in res[0]:
        return None
    r = res[0]
    q = r["indicators"]["quote"][0]
    df = pd.DataFrame(
        {k: q.get(k) for k in ("open", "high", "low", "close", "volume")},
        index=pd.to_datetime(r["timestamp"], unit="s", utc=True)
        .tz_convert("Asia/Kolkata")
        .tz_localize(None)
        .normalize(),
    )
    df = df.dropna(subset=["close"])
    return df[~df.index.duplicated(keep="last")]


def history(ticker: str, years: int = 6) -> pd.DataFrame | None:
    """Cached daily OHLCV; refreshes only the tail when a cache exists."""
    RAW.mkdir(parents=True, exist_ok=True)
    path = RAW / f"{ticker.replace('^', '_')}.parquet"
    old = pd.read_parquet(path) if path.exists() else None
    if old is not None and len(old):
        age = (pd.Timestamp.today().normalize() - old.index[-1]).days
        new = _yahoo(ticker, "3mo" if age < 60 else f"{years}y")
        if new is None:
            return old
        # a split or bonus makes Yahoo re-adjust all history: if the overlap
        # disagrees with the cache, download the full history again
        both = old["close"].reindex(new.index).dropna()
        if len(both) and ((new["close"].reindex(both.index) / both - 1).abs() > 0.01).any():
            new = _yahoo(ticker, f"{years}y")
            if new is None:
                return old
            old = old.iloc[0:0]
        df = pd.concat([old[old.index < new.index[0]], new])
    else:
        df = _yahoo(ticker, f"{years}y")
        if df is None:
            return None
    df.to_parquet(path)
    return df


def fetch_all(symbols: list[str], workers: int = 8) -> dict[str, pd.DataFrame]:
    out: dict[str, pd.DataFrame] = {}
    tickers = [f"{s}.NS" for s in symbols]
    with ThreadPoolExecutor(workers) as ex:
        futs = {ex.submit(history, t): t for t in tickers}
        for i, f in enumerate(as_completed(futs), 1):
            df = f.result()
            if df is not None and len(df) > 60:
                out[futs[f][:-3]] = df
            if i % 200 == 0:
                print(f"  fetched {i}/{len(tickers)}")
    return out
