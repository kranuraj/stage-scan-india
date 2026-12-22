"""Email stage-change alerts for the stocks in watchlist.txt.

Runs after build.py. Compares each stock's current stage with the stage last
alerted (kept in data/raw/alert_state.json, so a change is mailed once) and
sends one email listing every change. Optionally also includes the new Stage 2
breakouts and Stage 4 breakdowns from the scans.

Settings come from environment variables (Vercel project or GitHub Actions secrets):
    SMTP_HOST, SMTP_PORT (default 587), SMTP_USER, SMTP_PASS, ALERT_TO
    ALERT_FROM (default SMTP_USER), ALERT_SCANS ("breakouts,breakdowns" or empty)
    SITE_URL (optional, adds links to stock pages)

    python pipeline/alerts.py --dry-run   # print the email instead of sending it
"""
from __future__ import annotations

import argparse
import html
import json
import os
import smtplib
import ssl
from email.message import EmailMessage
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "site" / "data"
STATE = Path(os.environ.get("ALERT_STATE") or ROOT / "data" / "raw" / "alert_state.json")
# the owner's synced site watchlists when available (see scripts/alert-store.mjs), else watchlist.txt
WATCHLIST = Path(os.environ.get("ALERT_WATCHLIST") or ROOT / "watchlist.txt")
NAMES = {0: "n/a", 1: "Stage 1 Basing", 2: "Stage 2 Advancing", 3: "Stage 3 Topping", 4: "Stage 4 Declining"}
COLORS = {0: "#8b98a5", 1: "#7aa2c8", 2: "#2fbf71", 3: "#f5a524", 4: "#ef5350"}


def unpack(p) -> list[dict]:
    """stocks.json is stored by column (see pack() in build.py)."""
    return [dict(zip(p["k"], v)) for v in zip(*p["c"])]


def read_watchlist() -> list[str]:
    if not WATCHLIST.exists():
        return []
    out = []
    for line in WATCHLIST.read_text().splitlines():
        s = line.split("#", 1)[0].strip().upper()
        if s:
            out.append(s)
    return list(dict.fromkeys(out))


def find_changes(rows: dict, watch: list[str], state: dict) -> tuple[list[dict], dict]:
    changes, new_state = [], dict(state)
    for s in watch:
        x = rows.get(s)
        if not x or not x["st"]:
            continue
        old = state.get(s)
        if old is not None and old != x["st"]:
            changes.append({**x, "from": old})
        new_state[s] = x["st"]
    return changes, new_state


def _row(x: dict, url: str, frm: int | None = None) -> str:
    name = html.escape(x["s"])
    if url:
        name = f'<a href="{url}#/stock/{html.escape(x["s"])}" style="color:#e6edf3">{name}</a>'
    stage = f'<span style="background:{COLORS[x["st"]]};color:#0f1419;padding:1px 6px;border-radius:3px;font-weight:600">{html.escape(x["sub"])}</span>'
    if frm is not None:
        stage = f'<span style="background:{COLORS[frm]};color:#0f1419;padding:1px 6px;border-radius:3px">{frm}</span> → {stage}'
    td = 'style="padding:6px 10px;border-bottom:1px solid #26313c"'
    return (f"<tr><td {td}><b>{name}</b><br><span style='color:#8b98a5;font-size:12px'>{html.escape(x['n'][:40])}</span></td>"
            f"<td {td}>{stage}</td><td {td}>₹{x['c']:,.2f}</td><td {td}>{x['mrs'] if x['mrs'] is not None else '–'}</td>"
            f"<td {td}>{x.get('sc', '–')}</td></tr>")


def _table(title: str, rows: list[str]) -> str:
    th = 'style="text-align:left;padding:6px 10px;color:#8b98a5;font-weight:500"'
    return (f"<h3 style='margin:20px 0 8px'>{title}</h3><table style='border-collapse:collapse;width:100%;font-size:14px'>"
            f"<tr><th {th}>Stock</th><th {th}>Stage</th><th {th}>Close</th><th {th}>Mansfield RS</th><th {th}>Score</th></tr>"
            + "".join(rows) + "</table>")


def compose(changes, scans, rows, asof, url) -> tuple[str, str, str]:
    parts, text = [], []
    if changes:
        parts.append(_table("Watchlist stage changes", [_row(x, url, x["from"]) for x in changes]))
        text += ["Watchlist stage changes:"] + [f"  {x['s']}: Stage {x['from']} -> {x['sub']} ({NAMES[x['st']]}), close {x['c']}" for x in changes]
    labels = {"breakouts": "New Stage 2 breakouts", "breakdowns": "New Stage 4 breakdowns"}
    for k, syms in scans.items():
        xs = [rows[s] for s in syms if s in rows][:25]
        if xs:
            parts.append(_table(labels.get(k, k), [_row(x, url) for x in xs]))
            text += ["", labels.get(k, k) + ":"] + [f"  {x['s']} ({x['sub']}), close {x['c']}" for x in xs]
    n = len(changes)
    subject = f"Stage Scan India: {n} stage change{'s' if n != 1 else ''} ({asof})" if n else f"Stage Scan India: scan alerts ({asof})"
    body = (f"<div style='font-family:system-ui,sans-serif;background:#0f1419;color:#e6edf3;padding:20px'>"
            f"<h2 style='margin:0'>Stage Scan India</h2><div style='color:#8b98a5'>Data for {asof}</div>"
            + "".join(parts) +
            "<p style='color:#8b98a5;font-size:12px;margin-top:24px'>Edit watchlist.txt in the repo to change which stocks are watched. For personal research, not advice.</p></div>")
    return subject, "\n".join(text), body


def send(subject: str, text: str, body: str) -> None:
    host, user, pw, to = (os.environ.get(k) for k in ("SMTP_HOST", "SMTP_USER", "SMTP_PASS", "ALERT_TO"))
    if not all((host, user, pw, to)):
        raise SystemExit("Email not sent: set SMTP_HOST, SMTP_USER, SMTP_PASS and ALERT_TO.")
    msg = EmailMessage()
    msg["Subject"], msg["From"], msg["To"] = subject, os.environ.get("ALERT_FROM") or user, to
    msg.set_content(text)
    msg.add_alternative(body, subtype="html")
    port = int(os.environ.get("SMTP_PORT") or 587)
    ctx = ssl.create_default_context()
    if port == 465:
        with smtplib.SMTP_SSL(host, port, context=ctx, timeout=30) as s:
            s.login(user, pw); s.send_message(msg)
    else:
        with smtplib.SMTP(host, port, timeout=30) as s:
            s.starttls(context=ctx); s.login(user, pw); s.send_message(msg)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()

    rows = {x["s"]: x for x in unpack(json.loads((DATA / "stocks.json").read_text()))}
    asof = json.loads((DATA / "meta.json").read_text())["asof"]
    watch = read_watchlist()
    unknown = [s for s in watch if s not in rows]
    if unknown:
        print("not found, ignored:", ", ".join(unknown))

    state = json.loads(STATE.read_text()) if STATE.exists() else {}
    first_run = not state
    changes, new_state = find_changes(rows, watch, state)

    # scan alerts: only once per data date, so daily runs on the same week don't repeat
    scans = {}
    wanted = [k.strip() for k in os.environ.get("ALERT_SCANS", "").split(",") if k.strip()]
    if wanted and state.get("_scans_asof") != asof:
        all_scans = json.loads((DATA / "scans.json").read_text())
        sent = set(state.get("_scans_sent", []))
        scans = {k: [s for s in all_scans.get(k, []) if f"{k}:{s}" not in sent] for k in wanted}
        new_state["_scans_asof"] = asof
        new_state["_scans_sent"] = sorted({f"{k}:{s}" for k in wanted for s in all_scans.get(k, [])})

    if first_run:
        print(f"first run: recorded stages for {len(watch)} stocks; alerts start from the next change")
    elif not changes and not any(scans.values()):
        print("no stage changes")
    else:
        subject, text, body = compose(changes, scans, rows, asof, os.environ.get("SITE_URL", "").rstrip("/"))
        if a.dry_run:
            print(subject + "\n\n" + text)
        else:
            send(subject, text, body)
            print("sent:", subject)

    if not a.dry_run:
        STATE.parent.mkdir(parents=True, exist_ok=True)
        STATE.write_text(json.dumps(new_state))


if __name__ == "__main__":
    main()
