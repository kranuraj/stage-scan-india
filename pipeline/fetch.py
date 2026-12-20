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


BSE = "https://www.bseindia.com/download/BhavCopy/Equity"
# BSE groups that are shares; leaves out debt (F, G), preference (P), ETFs/funds (E, IF)
BSE_EQUITY_GROUPS = {"A", "B", "T", "X", "XT", "M", "MT", "Z", "MS", "R", "ZP"}


def bse_only(nse_isins: set[str]) -> pd.DataFrame:
    """Shares listed on BSE but not on NSE, from the latest BSE bhavcopy (matched by ISIN)."""
    hdr = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", "Referer": "https://www.bseindia.com/"}
    day = pd.Timestamp.today().normalize()
    for _ in range(10):  # walk back over weekends and holidays
        url = f"{BSE}/BhavCopy_BSE_CM_0_0_0_{day:%Y%m%d}_F_0000.CSV"
        try:
            r = requests.get(url, headers=hdr, timeout=30)
            if r.status_code == 200 and r.text.startswith("TradDt"):
                b = pd.read_csv(io.StringIO(r.text))
                b = b[b["SctySrs"].isin(BSE_EQUITY_GROUPS) & b["ISIN"].str.startswith("INE") & ~b["ISIN"].isin(nse_isins)]
                print(f"BSE bhavcopy {day:%Y-%m-%d}: {len(b)} BSE-only shares")
                return pd.DataFrame({"symbol": b["TckrSymb"].str.strip(), "name": b["FinInstrmNm"].str.strip(),
                                     "code": b["FinInstrmId"].astype(str), "ex": "BSE",
                                     "ticker": b["TckrSymb"].str.strip() + ".BO"})
        except requests.RequestException as e:
            print("BSE bhavcopy failed", day.date(), e)
        day -= pd.Timedelta(days=1)
    print("BSE bhavcopy not available; continuing with NSE only")
    return pd.DataFrame(columns=["symbol", "name", "code", "ex", "ticker"])


def universe(include_bse: bool = True) -> pd.DataFrame:
    """All NSE equities in EQ/BE/BZ series, plus BSE-only shares, with NSE sector where published."""
    eq = pd.read_csv(io.StringIO(_get(f"{NSE}/content/equities/EQUITY_L.csv").text))
    eq.columns = [c.strip() for c in eq.columns]
    eq = eq[eq["SERIES"].str.strip().isin(["EQ", "BE", "BZ"])]
    df = pd.DataFrame({"symbol": eq["SYMBOL"].str.strip(), "name": eq["NAME OF COMPANY"].str.strip(),
                       "code": "", "ex": "NSE", "ticker": eq["SYMBOL"].str.strip() + ".NS"})
    if include_bse:
        all_isins = set(pd.read_csv(io.StringIO(_get(f"{NSE}/content/equities/EQUITY_L.csv").text))
                        .rename(columns=lambda c: c.strip())["ISIN NUMBER"].str.strip())
        bse = bse_only(all_isins)
        bse = bse[~bse["symbol"].isin(set(df["symbol"]))]  # a BSE ticker that clashes with an NSE symbol is skipped
        df = pd.concat([df, bse], ignore_index=True)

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


def fetch_all(tickers: dict[str, str], workers: int = 8) -> dict[str, pd.DataFrame]:
    """symbol -> Yahoo ticker (SYMBOL.NS or SYMBOL.BO); returns symbol -> daily prices."""
    out: dict[str, pd.DataFrame] = {}
    with ThreadPoolExecutor(workers) as ex:
        futs = {ex.submit(history, t): sym for sym, t in tickers.items()}
        for i, f in enumerate(as_completed(futs), 1):
            df = f.result()
            if df is not None and len(df) >= 5:  # a week of trading is enough to list it
                out[futs[f]] = df
            if i % 200 == 0:
                print(f"  fetched {i}/{len(tickers)}")
    return out
