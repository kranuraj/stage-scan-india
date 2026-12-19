"""Weinstein stage analysis on weekly bars.

Stage 1 basing, 2 advancing, 3 topping, 4 declining. The rules use the
30-week simple moving average, its slope and where price sits against it,
plus the previous stage, so a flat MA after an uptrend reads as Stage 3 and
after a downtrend as Stage 1. A new stage needs two weeks in a row to stick.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

MA_WEEKS = 30
SLOPE_WEEKS = 5
FLAT = 0.01  # MA change under ±1% over SLOPE_WEEKS counts as flat
RS_WEEKS = 52


def weekly(daily: pd.DataFrame) -> pd.DataFrame:
    w = daily.resample("W-FRI").agg(
        {"open": "first", "high": "max", "low": "min", "close": "last", "volume": "sum"}
    )
    return w.dropna(subset=["close"])


def _raw_stage(close: float, ma: float, slope: float, prev: int) -> int:
    if np.isnan(ma) or np.isnan(slope):
        return 0
    up, down = slope > FLAT, slope < -FLAT
    above = close > ma
    topping_side = prev in (2, 3)
    if above and up:
        return 2
    if not above and down:
        return 4
    if up:  # below a rising MA: Stage 2 pullback or early top
        return 3 if topping_side else 1
    if down:  # above a falling MA: bear rally or early base
        return 1 if not topping_side else 3
    # flat MA
    if topping_side:
        return 3
    return 1 if prev in (4, 1, 0) else prev


def analyse(daily: pd.DataFrame, bench_weekly: pd.Series | None) -> pd.DataFrame:
    w = weekly(daily)
    w["ma30"] = w["close"].rolling(MA_WEEKS, min_periods=MA_WEEKS).mean()
    w["ma10"] = w["close"].rolling(10, min_periods=10).mean()
    w["ma40"] = w["close"].rolling(40, min_periods=40).mean()  # chart overlay only
    w["slope"] = w["ma30"] / w["ma30"].shift(SLOPE_WEEKS) - 1
    w["vol10"] = w["volume"].rolling(10, min_periods=5).mean().shift(1)
    w["hi52"] = w["high"].rolling(52, min_periods=20).max()
    w["lo52"] = w["low"].rolling(52, min_periods=20).min()
    # resistance/support: the previous 26-week range, excluding this week
    w["res"] = w["high"].rolling(26, min_periods=10).max().shift(1)
    w["sup"] = w["low"].rolling(26, min_periods=10).min().shift(1)

    if bench_weekly is not None:
        b = bench_weekly.reindex(w.index, method="ffill")
        rs = w["close"] / b
        w["mrs"] = (rs / rs.rolling(RS_WEEKS, min_periods=26).mean() - 1) * 100
        w["rs_line"] = rs / rs.dropna().iloc[0] * 100 if rs.notna().any() else np.nan
    else:
        w["mrs"] = np.nan
        w["rs_line"] = np.nan
    w["mrs_ma"] = w["mrs"].rolling(10, min_periods=5).mean()
    # high-volume weeks: 2x the 10-week average, up (1) or down (-1)
    hv = w["volume"] > 2 * w["vol10"]
    w["hv"] = np.where(hv & (w["close"] >= w["open"]), 1, np.where(hv, -1, 0))
    w["score"] = trend_score(w)

    stages, prev, confirmed, pending = [], 0, 0, (0, 0)
    for c, m, s in zip(w["close"], w["ma30"], w["slope"]):
        raw = _raw_stage(c, m, s, confirmed)
        if raw == confirmed or confirmed == 0:
            confirmed, pending = raw, (0, 0)
        else:
            cnt = pending[1] + 1 if pending[0] == raw else 1
            pending = (raw, cnt)
            # a close back across the MA with volume can flip immediately later;
            # here require two consecutive weeks
            if cnt >= 2:
                confirmed, pending = raw, (0, 0)
        stages.append(confirmed)
        prev = confirmed
    w["stage"] = stages
    run = (w["stage"] != w["stage"].shift()).cumsum()
    w["weeks_in_stage"] = w.groupby(run).cumcount() + 1
    return w


def substage(stage: int, weeks: int, close: float, ma: float) -> str:
    if stage == 0:
        return "–"
    if stage == 2:
        ext = close / ma - 1 if ma else 0
        if weeks <= 6:
            return "2A"
        return "2B" if ext > 0.25 or weeks > 40 else "2"
    if stage == 4:
        return "4A" if weeks <= 6 else ("4B" if weeks > 30 else "4")
    return str(stage)


def trend_score(w: pd.DataFrame) -> pd.Series:
    """Trend Score, 0-10: one point for each technical attribute that holds."""
    up = w["close"] > w["close"].shift(1)
    upvol = (w["volume"].where(up, 0)).rolling(10, min_periods=5).sum()
    dnvol = (w["volume"].where(~up, 0)).rolling(10, min_periods=5).sum()
    lo13 = w["low"].rolling(13, min_periods=8).min()
    rs = w["rs_line"]
    pts = [
        w["close"] > w["ma30"],                       # 1 above 30-week MA
        w["slope"] > 0,                               # 2 30-week MA rising
        w["close"] > w["ma10"],                       # 3 above 10-week MA
        w["ma10"] > w["ma30"],                        # 4 10-week above 30-week
        w["mrs"] > 0,                                 # 5 outperforming Nifty 500
        w["mrs"] > w["mrs"].shift(4),                 # 6 relative strength improving
        rs > rs.rolling(13, min_periods=8).mean(),    # 7 RS line above its 13-week average
        w["close"] >= 0.75 * w["hi52"],               # 8 within 25% of 52-week high
        upvol > dnvol,                                # 9 more volume on up weeks
        lo13 > lo13.shift(13),                        # 10 higher 13-week low
    ]
    score = sum(p.fillna(False).astype(int) for p in pts)
    return score.where(w["ma30"].notna())
