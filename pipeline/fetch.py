"""Download the NSE universe, sector map and daily price history.

Prices come from Yahoo Finance (SYMBOL.NS) and are cached in data/raw as
parquet, so later runs only fetch the most recent weeks.
"""
from __future__ import annotations

import io
import os
import threading
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import pandas as pd
import requests

import nse_live

ROOT = Path(__file__).resolve().parent.parent
# PRICE_CACHE points at a folder that survives between builds (see build.sh)
RAW = Path(os.environ.get("PRICE_CACHE") or ROOT / "data" / "raw")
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


PER_SECOND = 20  # Yahoo answers 429 to faster bursts
_local, _pace = threading.local(), threading.Lock()
_next = 0.0
refused = 0  # how many times Yahoo said "too many requests"


def _wait_turn() -> None:
    """Space requests out evenly across all threads."""
    global _next
    with _pace:
        at = max(_next, time.monotonic())
        _next = at + 1 / PER_SECOND
    time.sleep(max(0.0, at - time.monotonic()))


def _hold(seconds: float) -> None:
    """After a 429 every thread waits, not only the one that was refused."""
    global _next
    with _pace:
        _next = max(_next, time.monotonic() + seconds)


def _get(url: str, tries: int = 6) -> requests.Response:
    global refused
    for i in range(tries):
        try:
            if not hasattr(_local, "s"):
                _local.s = requests.Session()  # reuse connections
                _local.s.headers.update(UA)
            _wait_turn()
            r = _local.s.get(url, timeout=30)
            if r.status_code == 200:
                return r
            if r.status_code == 404:
                r.raise_for_status()
            if r.status_code == 429:
                refused += 1
                _local.s.close()  # a refused connection tends to stay refused
                del _local.s
                _hold(min(2 ** i / 2, 8))
                continue
        except requests.HTTPError:
            raise
        except requests.RequestException:
            pass
        time.sleep(2 ** i)
    raise RuntimeError(f"failed: {url}")


BSE = "https://www.bseindia.com/download/BhavCopy/Equity"
# BSE groups that are shares; leaves out debt (F, G), preference (P), ETFs/funds (E, IF)
BSE_EQUITY_GROUPS = {"A", "B", "T", "X", "XT", "M", "MT", "Z", "MS", "R", "ZP"}


# Yahoo ticker -> official daily bars from the NSE and BSE bhavcopies, oldest first
# Vercel keeps a separate cache in each build region, so the restored one can be
# days old; this many sessions can be caught up without Yahoo
SESSIONS = 10
official: dict[str, list[tuple]] = {}
stats = {"official": 0}


def _from_official(ticker: str, old: pd.DataFrame | None) -> pd.DataFrame | None:
    """Extend cached prices with the official exchange bars, without asking Yahoo (which
    blocks a server after about 4,000 requests). Every bar's stated previous close must
    match the bar before it, so a gap in the cache is noticed. The exchanges don't adjust
    that number for splits or bonuses; those show as an opening jump, so any jump over
    5% also goes to Yahoo, which re-adjusts the history."""
    bars = official.get(ticker)
    if old is None or not bars:
        return None
    # replace at least the last five sessions (so a split Yahoo was late to adjust is
    # checked again), and more if the cache is older than that
    first = next((i for i, b in enumerate(bars) if b[0] >= old.index[-1]), len(bars))
    bars = bars[max(0, min(first, len(bars) - 5)):]
    df = old[old.index < bars[0][0]]
    if df.empty:
        return None
    prev = df["close"].iloc[-1]
    for _, op, _, _, close, _, before in bars:
        if not before or not op or abs(before / prev - 1) > 0.01 or abs(op / before - 1) > 0.05:
            return None
        prev = close
    new = pd.DataFrame([b[1:6] for b in bars], columns=["open", "high", "low", "close", "volume"],
                       index=pd.DatetimeIndex([b[0] for b in bars]))
    return pd.concat([df, new])


def bse_only(nse_isins: set[str]) -> pd.DataFrame:
    """Shares listed on BSE but not on NSE, matched by ISIN, from the last few BSE bhavcopies.
    A bhavcopy holds only what traded that day, so one file would miss thinly traded shares."""
    hdr = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", "Referer": "https://www.bseindia.com/"}
    day = pd.Timestamp.today().normalize()
    got = []
    for _ in range(SESSIONS * 2 + 5):  # walk back over weekends and holidays
        url = f"{BSE}/BhavCopy_BSE_CM_0_0_0_{day:%Y%m%d}_F_0000.CSV"
        try:
            r = requests.get(url, headers=hdr, timeout=30)
            if r.status_code == 200 and r.text.startswith("TradDt"):
                b = pd.read_csv(io.StringIO(r.text))
                b = b[b["SctySrs"].isin(BSE_EQUITY_GROUPS) & b["ISIN"].str.startswith("INE") & ~b["ISIN"].isin(nse_isins)]
                print(f"BSE bhavcopy {day:%Y-%m-%d}: {len(b)} BSE-only shares")
                _add_official(day, b, ".BO")
                got.append(b)
                if len(got) == SESSIONS:
                    break
        except requests.RequestException as e:
            print("BSE bhavcopy failed", day.date(), e)
        day -= pd.Timedelta(days=1)
    if got:
        b = pd.concat(got).drop_duplicates("ISIN")  # newest first, so a renamed share keeps its new symbol
        print(f"BSE-only shares over {len(got)} sessions: {len(b)}")
        return pd.DataFrame({"symbol": b["TckrSymb"].str.strip(), "name": b["FinInstrmNm"].str.strip(),
                             "code": b["FinInstrmId"].astype(str), "ex": "BSE",
                             "ticker": b["TckrSymb"].str.strip() + ".BO"})
    print("BSE bhavcopy not available; continuing with NSE only")
    return pd.DataFrame(columns=["symbol", "name", "code", "ex", "ticker"])


def _add_official(day, b: pd.DataFrame, suffix: str) -> None:
    for x in b.itertuples():
        official.setdefault(x.TckrSymb.strip() + suffix, []).insert(
            0, (day, x.OpnPric, x.HghPric, x.LwPric, x.ClsPric, x.TtlTradgVol, x.PrvsClsgPric))


def nse_official() -> None:
    """Official NSE bars for the last ten sessions, plus today's live prices when the
    closing file is not out yet. Without those, NSE stocks are left to Yahoo, so the
    site never shows yesterday's prices during market hours."""
    now = pd.Timestamp.now(tz="Asia/Kolkata").tz_localize(None)
    day, days = now.normalize(), []
    for _ in range(SESSIONS * 2 + 5):
        try:
            res = requests.get(f"{NSE}/content/cm/BhavCopy_NSE_CM_0_0_0_{day:%Y%m%d}_F_0000.csv.zip",
                               headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"}, timeout=30)
            if res.status_code == 200:
                z = zipfile.ZipFile(io.BytesIO(res.content))
                b = pd.read_csv(z.open(z.namelist()[0]))
                b = b[b["SctySrs"].isin(["EQ", "BE", "BZ"])].drop_duplicates("TckrSymb")
                _add_official(day, b, ".NS")
                days.append(day)
                if len(days) == SESSIONS:
                    break
        except (requests.RequestException, zipfile.BadZipFile, KeyError) as e:
            print("NSE bhavcopy failed", day.date(), type(e).__name__)
        day -= pd.Timedelta(days=1)
    print("NSE bhavcopies:", ", ".join(f"{d:%d %b}" for d in days) or "none")
    today = now.normalize()
    if days and days[0] < today and now.weekday() < 5 and now.hour * 60 + now.minute >= 9 * 60 + 20:
        newest, live = nse_live.quotes(f"{today:%Y-%m-%d}")
        for s, q in live.items():
            if s + ".NS" in official:
                official[s + ".NS"].append((today, *q))
        # a holiday: the live server has nothing newer than the last closing file
        if len(live) < 1000 and newest != f"{days[0]:%Y-%m-%d}":
            days = []
    if not days:
        for t in [t for t in official if t.endswith(".NS")]:
            del official[t]


def universe(include_bse: bool = True) -> pd.DataFrame:
    """All NSE equities in EQ/BE/BZ series, plus BSE-only shares, with NSE sector where published."""
    eq = pd.read_csv(io.StringIO(_get(f"{NSE}/content/equities/EQUITY_L.csv").text))
    eq.columns = [c.strip() for c in eq.columns]
    all_isins = set(eq["ISIN NUMBER"].str.strip())
    eq = eq[eq["SERIES"].str.strip().isin(["EQ", "BE", "BZ"])]
    df = pd.DataFrame({"symbol": eq["SYMBOL"].str.strip(), "name": eq["NAME OF COMPANY"].str.strip(),
                       "code": "", "ex": "NSE", "ticker": eq["SYMBOL"].str.strip() + ".NS"})
    if include_bse:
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
    df = _fill_last(df[~df.index.duplicated(keep="last")], r.get("meta") or {})
    return df.dropna(subset=["close"])


def _fill_last(df: pd.DataFrame, meta: dict) -> pd.DataFrame:
    """Yahoo sometimes leaves the newest daily bar empty or out for hours after the
    close, while its quote already has the day's numbers. Build the bar from those."""
    ts, px = meta.get("regularMarketTime"), meta.get("regularMarketPrice")
    if not ts or not px or df.empty:
        return df
    day = pd.Timestamp(ts, unit="s", tz="UTC").tz_convert("Asia/Kolkata").tz_localize(None).normalize()
    have = df["close"].dropna()
    if have.empty or day <= have.index[-1]:
        return df
    hi, lo = meta.get("regularMarketDayHigh") or px, meta.get("regularMarketDayLow") or px
    op = df["open"].get(day)
    if op is None or pd.isna(op):
        op = min(max(have.iloc[-1], lo), hi)
    df.loc[day, ["open", "high", "low", "close", "volume"]] = [op, max(hi, px), min(lo, px), px, meta.get("regularMarketVolume") or 0]
    return df.sort_index()


def history(ticker: str, years: int = 6) -> pd.DataFrame | None:
    """Cached daily OHLCV; refreshes only the tail when a cache exists."""
    RAW.mkdir(parents=True, exist_ok=True)
    path = RAW / f"{ticker.replace('^', '_')}.parquet"
    old = pd.read_parquet(path) if path.exists() else None
    if old is not None and len(old):
        df = _from_official(ticker, old)
        if df is not None:
            stats["official"] += 1
            df.to_parquet(path)
            return df
        age = (pd.Timestamp.today().normalize() - old.index[-1]).days
        new = _yahoo(ticker, "3mo" if age < 60 else f"{years}y")
        if new is None:
            return old
        # a split or bonus makes Yahoo re-adjust all history: if the overlap
        # disagrees with the cache, download the full history again
        # (the last cached bar is left out: it may be from a half-finished day)
        both = old["close"].iloc[:-1].reindex(new.index).dropna()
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


def fetch_all(tickers: dict[str, str], workers: int = 8, on_data=lambda sym, df: None) -> dict[str, pd.DataFrame]:
    """symbol -> Yahoo ticker (SYMBOL.NS or SYMBOL.BO); returns symbol -> daily prices.
    on_data runs as each stock arrives, so analysis can overlap the downloads."""
    nse_official()
    out: dict[str, pd.DataFrame] = {}
    with ThreadPoolExecutor(workers) as ex:
        futs = {ex.submit(history, t): sym for sym, t in tickers.items()}
        for i, f in enumerate(as_completed(futs), 1):
            df = f.result()
            if df is not None and len(df) >= 5:  # a week of trading is enough to list it
                out[futs[f]] = df
                on_data(futs[f], df)
            if i % 200 == 0:
                print(f"  fetched {i}/{len(tickers)} ({refused} refused)", flush=True)
    return out
