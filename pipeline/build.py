"""Run the whole pipeline and write JSON for the web app into site/data.

    python pipeline/build.py            # all NSE stocks
    python pipeline/build.py --limit 50 # quick test run
"""
from __future__ import annotations

import argparse
import json
import math
import multiprocessing
import os
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

import classify
import fetch
from stages import analyse, substage, weekly

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "site" / "data"
CHART_WEEKS = 260
MIN_PRICE = 5          # skip penny stocks in scans
MIN_TURNOVER = 1e7     # ₹1 crore average weekly traded value for scans


def r(x, n=2):
    if x is None or (isinstance(x, float) and (math.isnan(x) or math.isinf(x))):
        return None
    return round(float(x), n)


def write(path: Path, obj) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, separators=(",", ":")))


def pack(rows: list[dict]) -> dict:
    """Columns instead of repeated keys: about a third smaller to download.
    unpack() in alerts.py and app.js turns it back into rows."""
    ks = [k for k in dict.fromkeys(k for x in rows for k in x) if k not in ("perf", "pst", "mrs_prev", "code")]
    return {"k": ks, "c": [[x.get(k) for x in rows] for k in ks]}


def split_charts(groups: list[dict], kind: str) -> list[dict]:
    """Charts go in one file per group, read only when that group is opened."""
    out = []
    for i, g in enumerate(groups):
        write(OUT / "groups" / f"{kind}{i}.json", g["chart"])
        out.append({k: v for k, v in g.items() if k != "chart"} | {"f": f"{kind}{i}"})
    return out


KEEP = ["close", "high", "low", "ma30", "hi52", "lo52", "stage"]  # what breadth and sectors need


def one_stock(sym, meta, d, bench_w):
    """Runs in a worker process: analyse one stock and write its chart file."""
    w = analyse(d, bench_w)
    if len(w) < 2 or w.index[-1] < bench_w.index[-1] - pd.Timedelta(days=14):
        return sym, None, None  # not trading lately
    row = stock_row(sym, meta, w)
    write(OUT / "stocks" / f"{sym}.json", stock_chart(w, d))
    if len(w) < 35:
        # recent listing: too short for a 30-week MA, so no stage yet; listed
        # separately and left out of breadth, sector and scan statistics
        row.update(nw=len(w), listed=d.index[0].strftime("%Y-%m-%d"))
        return sym, row, None
    return sym, row, w[KEEP]


def stock_row(sym, meta, w) -> dict:
    last, prev = w.iloc[-1], w.iloc[-2] if len(w) > 1 else w.iloc[-1]
    vr = last["volume"] / last["vol10"] if last["vol10"] else None
    turnover = (w["close"] * w["volume"]).tail(10).mean()
    prev_stage = int(w["stage"].iloc[-1 - int(last["weeks_in_stage"])]) if len(w) > last["weeks_in_stage"] else 0
    return {
        "s": sym,
        "n": meta["name"],
        "ind": meta["industry"],
        "subi": meta.get("sub", ""),
        "ex": meta.get("ex", "NSE"),
        **({"code": meta["code"]} if meta.get("code") else {}),
        "c": r(last["close"]),
        "chg": r((last["close"] / prev["close"] - 1) * 100),
        "chg4": r((last["close"] / w["close"].iloc[-5] - 1) * 100) if len(w) > 5 else None,
        "chg52": r((last["close"] / w["close"].iloc[-53] - 1) * 100) if len(w) > 53 else None,
        "ma": r(last["ma30"]),
        "dma": r((last["close"] / last["ma30"] - 1) * 100) if last["ma30"] else None,
        "slope": r(last["slope"] * 100),
        "mrs": r(last["mrs"]),
        "mrs_prev": r(w["mrs"].iloc[-2]) if len(w) > 1 else None,
        "st": int(last["stage"]),
        "sub": substage(int(last["stage"]), int(last["weeks_in_stage"]), last["close"], last["ma30"]),
        "wk": int(last["weeks_in_stage"]),
        "pst": prev_stage,
        "vr": r(vr),
        "hi52": r(last["hi52"]),
        "off_hi": r((last["close"] / last["hi52"] - 1) * 100) if last["hi52"] else None,
        "res": r(last["res"]),
        "sup": r(last["sup"]),
        "to": r(turnover / 1e7, 1),  # ₹ crore
        "sc": None if pd.isna(last["score"]) else int(last["score"]),
        "sc_prev": None if len(w) < 2 or pd.isna(w["score"].iloc[-2]) else int(w["score"].iloc[-2]),
        # weighted 12-month performance, ranked into a 1-99 Rating later
        "perf": r(sum(wt * (last["close"] / w["close"].iloc[-1 - n] - 1) for wt, n in ((0.4, 13), (0.2, 26), (0.2, 39), (0.2, 52)))
                  if len(w) > 53 else None, 4),
    }


def stock_chart(w: pd.DataFrame, daily: pd.DataFrame) -> dict:
    t = w.tail(CHART_WEEKS)
    d = daily.copy()
    d["ma50"] = d["close"].rolling(50).mean()
    d["ma150"] = d["close"].rolling(150).mean()
    d["ma200"] = d["close"].rolling(200).mean()
    d = d.tail(300)
    return {
        "sub": [substage(int(s), int(k), c, m) for s, k, c, m in zip(t["stage"], t["weeks_in_stage"], t["close"], t["ma30"])],
        "ma10": [r(x) for x in t["ma10"]],
        "ma40": [r(x) for x in t["ma40"]],
        "mrs_ma": [r(x) for x in t["mrs_ma"]],
        "hv": [int(x) for x in t["hv"]],
        "sc": [None if pd.isna(x) else int(x) for x in t["score"]],
        "d": {"t": [x.strftime("%Y-%m-%d") for x in d.index],
              **{k: [r(x) for x in d[k]] for k in ("open", "high", "low", "close", "ma50", "ma150", "ma200")},
              "volume": [int(x) if not math.isnan(x) else 0 for x in d["volume"]]},
        "t": [d.strftime("%Y-%m-%d") for d in t.index],
        "o": [r(x) for x in t["open"]],
        "h": [r(x) for x in t["high"]],
        "l": [r(x) for x in t["low"]],
        "c": [r(x) for x in t["close"]],
        "v": [int(x) if not math.isnan(x) else 0 for x in t["volume"]],
        "ma": [r(x) for x in t["ma30"]],
        "mrs": [r(x) for x in t["mrs"]],
        "rs": [r(x) for x in t["rs_line"]],
        "st": [int(x) for x in t["stage"]],
    }


def rate(rows: list[dict]) -> None:
    """Rating: percentile (1-99) of weighted 12-month performance across all stocks.
    Sector: average Rating of the stock's industry, also as a percentile."""
    df = pd.DataFrame(rows)
    df["rating"] = (df["perf"].rank(pct=True) * 98 + 1).round(0)
    ind = df.groupby("ind")["rating"].mean()
    ind_pct = (ind.rank(pct=True) * 98 + 1).round(0)
    for row, rt in zip(rows, df["rating"]):
        row["rt"] = None if pd.isna(rt) else int(rt)
        v = ind_pct.get(row["ind"])
        row["sec"] = None if row["ind"] == "Unclassified" or v is None or pd.isna(v) else int(v)
    # Sub-industry: the same for sub-industries with at least 3 stocks
    sub = df[df["subi"] != "Unclassified"].groupby("subi")["rating"].agg(["mean", "size"])
    sub = sub[sub["size"] >= 3]["mean"]
    sub_pct = (sub.rank(pct=True) * 98 + 1).round(0)
    for row in rows:
        v = sub_pct.get(row["subi"])
        row["sbp"] = None if v is None or pd.isna(v) else int(v)


def scans(rows: list[dict]) -> dict:
    liq = [x for x in rows if (x["c"] or 0) >= MIN_PRICE and (x["to"] or 0) >= MIN_TURNOVER / 1e7]
    by = lambda k, rev=True: (lambda L: sorted(L, key=lambda x: (x[k] is None, -(x[k] or 0) if rev else (x[k] or 0))))
    pick = lambda L: [x["s"] for x in L]
    return {
        "breakouts": pick(by("vr")([x for x in liq if x["st"] == 2 and x["wk"] <= 2 and x["pst"] in (1, 0)])),
        "early2": pick(by("mrs")([x for x in liq if x["st"] == 2 and x["wk"] <= 8 and (x["mrs"] or -1) > 0])),
        "continuation": pick(by("mrs")([x for x in liq if x["st"] == 2 and x["wk"] > 8 and x["dma"] is not None and 0 <= x["dma"] <= 8 and (x["mrs"] or -1) > 0])),
        "rs_leaders": pick(by("mrs")([x for x in liq if x["mrs"] is not None]))[:100],
        "rs_turning": pick(by("mrs")([x for x in liq if x["mrs"] is not None and x["mrs_prev"] is not None and x["mrs"] > 0 >= x["mrs_prev"]])),
        "near_breakout": pick(by("mrs")([x for x in liq if x["st"] == 1 and x["res"] and x["c"] >= 0.95 * x["res"]])),
        "volume_spikes": pick(by("vr")([x for x in liq if (x["vr"] or 0) >= 2.5 and (x["chg"] or 0) > 0])),
        "topping": pick(by("mrs", False)([x for x in liq if x["st"] == 3 and x["wk"] <= 4])),
        "breakdowns": pick(by("vr")([x for x in liq if x["st"] == 4 and x["wk"] <= 2 and x["pst"] in (3, 2)])),
        "rs_laggards": pick(by("mrs", False)([x for x in liq if x["mrs"] is not None]))[:100],
    }


def breadth(weeklies: dict[str, pd.DataFrame], dailies: dict[str, pd.DataFrame]) -> dict:
    st = pd.DataFrame({s: w["stage"] for s, w in weeklies.items()})
    above = pd.DataFrame({s: (w["close"] > w["ma30"]).where(w["ma30"].notna()) for s, w in weeklies.items()})
    nh = pd.DataFrame({s: (w["high"] >= w["hi52"]).where(w["hi52"].notna()) for s, w in weeklies.items()})
    nl = pd.DataFrame({s: (w["low"] <= w["lo52"]).where(w["lo52"].notna()) for s, w in weeklies.items()})
    idx = st.index[-CHART_WEEKS:]
    st, above, nh, nl = st.loc[idx], above.loc[idx], nh.loc[idx], nl.loc[idx]
    valid = (st > 0).sum(axis=1).replace(0, np.nan)
    counts = {f"s{k}": [r(x, 1) for x in ((st == k).sum(axis=1) / valid * 100)] for k in (1, 2, 3, 4)}

    # daily advance/decline line over the last two years
    closes = pd.DataFrame({s: d["close"] for s, d in dailies.items()}).sort_index().tail(520)
    ch = closes.diff()
    adv, dec = (ch > 0).sum(axis=1), (ch < 0).sum(axis=1)
    ad = (adv - dec).iloc[1:]
    return {
        "t": [d.strftime("%Y-%m-%d") for d in idx],
        "pct_above": [r(x, 1) for x in (above.sum(axis=1) / above.notna().sum(axis=1).replace(0, np.nan) * 100)],
        "nh": [int(x) for x in nh.sum(axis=1)],
        "nl": [int(x) for x in nl.sum(axis=1)],
        **counts,
        "ad_t": [d.strftime("%Y-%m-%d") for d in ad.index],
        "ad_line": [int(x) for x in ad.cumsum()],
        "adv": [int(x) for x in adv.iloc[1:]],
        "dec": [int(x) for x in dec.iloc[1:]],
    }


def market_stage(b: dict, bench_row: dict) -> dict:
    pa = b["pct_above"][-1] or 0
    s2, s4 = b["s2"][-1] or 0, b["s4"][-1] or 0
    trend = (b["pct_above"][-1] or 0) - (b["pct_above"][-5] or 0)
    if bench_row["st"] == 2 and pa >= 50:
        verdict = "Bullish – Stage 2 market"
    elif bench_row["st"] == 4 and pa < 40:
        verdict = "Bearish – Stage 4 market"
    elif bench_row["st"] in (2, 3) and pa < 50:
        verdict = "Caution – breadth weakening"
    elif bench_row["st"] in (1, 4) and pa >= 40:
        verdict = "Improving – breadth recovering"
    else:
        verdict = "Neutral – range-bound"
    return {"verdict": verdict, "bench_stage": bench_row["st"], "pct_above": pa,
            "pct_above_4w_change": r(trend, 1), "pct_s2": s2, "pct_s4": s4}


def industries(rows: list[dict], weeklies: dict[str, pd.DataFrame], bench_w: pd.Series, key: str = "ind") -> list[dict]:
    """Equal-weight index per group (key "ind" = sector, "subi" = sub-industry), staged and ranked."""
    df = pd.DataFrame(rows)
    out = []
    for ind, g in df.groupby(key):
        if ind == "Unclassified" or len(g) < 3:
            continue
        # equal-weight industry index from weekly returns
        rets = pd.DataFrame({s: weeklies[s]["close"].pct_change() for s in g["s"]}).mean(axis=1).fillna(0)
        idx_close = (1 + rets).cumprod() * 100
        daily_like = pd.DataFrame({"open": idx_close, "high": idx_close, "low": idx_close, "close": idx_close, "volume": 0})
        w = analyse(daily_like, bench_w)
        last = w.iloc[-1]
        out.append({
            "ind": ind, "n": len(g),
            "sector": g["ind"].mode().iat[0],
            "st": int(last["stage"]), "wk": int(last["weeks_in_stage"]),
            "mrs": r(last["mrs"]),
            "chg4": r((idx_close.iloc[-1] / idx_close.iloc[-5] - 1) * 100) if len(idx_close) > 5 else None,
            "pct_s2": r((g["st"] == 2).mean() * 100, 1), "pct_s4": r((g["st"] == 4).mean() * 100, 1),
            "pct_above": r((g["dma"] > 0).mean() * 100, 1),
            "med_mrs": r(g["mrs"].median()),
            "top": list(g.sort_values("mrs", ascending=False)["s"].head(8)),
            "chart": {"t": [d.strftime("%Y-%m-%d") for d in w.index[-CHART_WEEKS:]],
                      "c": [r(x) for x in w["close"].tail(CHART_WEEKS)],
                      "ma": [r(x) for x in w["ma30"].tail(CHART_WEEKS)],
                      "mrs": [r(x) for x in w["mrs"].tail(CHART_WEEKS)]},
        })
    return sorted(out, key=lambda x: -(x["mrs"] or -999))


def report(mkt, rows, sc, inds, idx_rows, asof) -> dict:
    bysym = {x["s"]: x for x in rows}
    top = lambda key, n=10: [bysym[s] | {} for s in sc[key][:n]]
    lead = [i["ind"] for i in inds[:5]]
    lag = [i["ind"] for i in inds[-5:]][::-1]
    lines = [
        f"Market: {mkt['verdict']}. Nifty 500 is in Stage {mkt['bench_stage']}; "
        f"{mkt['pct_above']}% of NSE stocks are above their 30-week MA "
        f"({'+' if (mkt['pct_above_4w_change'] or 0) >= 0 else ''}{mkt['pct_above_4w_change']} pts in 4 weeks).",
        f"{mkt['pct_s2']}% of stocks are in Stage 2 and {mkt['pct_s4']}% in Stage 4.",
        f"Leading industries: {', '.join(lead)}.",
        f"Lagging industries: {', '.join(lag)}.",
        f"{len(sc['breakouts'])} new Stage 2 breakouts and {len(sc['breakdowns'])} new Stage 4 breakdowns this week.",
    ]
    return {"asof": asof, "summary": lines,
            "breakouts": [x["s"] for x in top("breakouts", 15)],
            "breakdowns": [x["s"] for x in top("breakdowns", 10)],
            "leaders": [x["s"] for x in top("rs_leaders", 15)],
            "indices": idx_rows}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=0)
    a = ap.parse_args()

    uni = fetch.universe()
    if a.limit:
        uni = uni.head(a.limit)
    uni = classify.apply(uni, classify.update(dict(zip(uni["symbol"], uni["ticker"]))))
    print(f"universe: {len(uni)} stocks, {(uni['industry'] == 'Unclassified').sum()} without a sector")
    meta = uni.set_index("symbol").to_dict("index")

    idx_daily = {t: fetch.history(t) for t in fetch.INDICES}
    bench_w = weekly(idx_daily[fetch.BENCHMARK])["close"]
    asof_date = bench_w.index[-1]
    # analysis runs in worker processes while the downloads are still going
    jobs = []
    with ProcessPoolExecutor(os.cpu_count(), mp_context=multiprocessing.get_context("spawn")) as pool:
        dailies = fetch.fetch_all(dict(zip(uni["symbol"], uni["ticker"])),
                                  on_data=lambda s, d: jobs.append(pool.submit(one_stock, s, meta[s], d, bench_w)))
        print(f"prices: {len(dailies)} of {len(uni)} stocks, {fetch.stats['official']} from the exchanges, the rest from Yahoo", flush=True)
        done = [j.result() for j in jobs]
    weeklies, rows, new_rows = {}, [], []
    for sym, row, w in sorted(done, key=lambda x: x[0]):
        if w is not None:
            weeklies[sym] = w
            rows.append(row)
        elif row:
            new_rows.append(row)
    # the day most stocks have prices up to, shown in the site footer
    prices_to = pd.Series([d.index[-1] for d in dailies.values()]).mode().iloc[-1]

    idx_rows = []
    for t, name in fetch.INDICES.items():
        d = idx_daily.get(t)
        if d is None:
            continue
        w = analyse(d, bench_w)
        row = stock_row(t, {"name": name, "industry": "Index"}, w)
        idx_rows.append(row)
        write(OUT / "stocks" / f"{t.replace('^', '_')}.json", stock_chart(w, d))

    rate(rows)
    nse = {s for s, m in meta.items() if m.get("ex", "NSE") == "NSE"}
    b = breadth({s: w for s, w in weeklies.items() if s in nse}, {s: d for s, d in dailies.items() if s in nse})
    bench_row = next(x for x in idx_rows if x["s"] == fetch.BENCHMARK)
    mkt = market_stage(b, bench_row)
    sc = scans(rows)
    inds = industries(rows, weeklies, bench_w)
    subs = industries(rows, weeklies, bench_w, "subi")
    asof = asof_date.strftime("%Y-%m-%d")
    sc["new_listings"] = [x["s"] for x in sorted(new_rows, key=lambda x: x["listed"], reverse=True)]
    print(f"new listings (under 35 weeks): {len(new_rows)}")
    staged, rows = rows, rows + new_rows

    write(OUT / "stocks.json", pack(rows))
    write(OUT / "indices.json", idx_rows)
    write(OUT / "breadth.json", b | {"market": mkt})
    write(OUT / "scans.json", sc)
    write(OUT / "industries.json", split_charts(inds, "ind"))
    write(OUT / "subindustries.json", split_charts(subs, "sub"))
    write(OUT / "report.json", report(mkt, staged, sc, inds, idx_rows, asof))
    # stage changes this week, used for watchlist alerts in the browser
    write(OUT / "changes.json", [{"s": x["s"], "from": x["pst"], "to": x["st"]} for x in staged if x["wk"] == 1])
    write(OUT / "meta.json", {"asof": asof, "built": datetime.now(timezone.utc).isoformat(timespec="minutes"),
                              "count": len(rows), "prices_to": prices_to.strftime("%Y-%m-%d")})
    print(f"done: {len(rows)} stocks, {len(inds)} sectors, {len(subs)} sub-industries, week ending {asof}, prices to {prices_to:%Y-%m-%d}")


if __name__ == "__main__":
    main()
