# Stage Scan India

Personal Weinstein stage analysis for **every NSE-listed stock** (EQ, BE and BZ series, about 2,600 symbols).
A Python pipeline downloads prices, works out stages, scores, breadth, sector ranks and scans, and writes JSON.
A static web app in `site/` shows the results. It is hosted on Vercel and refreshed every weekday evening.

## Features

| Area | What it shows |
|---|---|
| **Market overview** | Market stage verdict; % of stocks above their 30-week MA; stage distribution over time; 52-week new highs vs new lows; daily advance/decline line; Nifty and sector index table |
| **Sectors** | Equal-weight index for each NSE industry, with its stage, Mansfield RS, % above the 30-week MA, % in Stage 2 and Stage 4, and strongest members; a drill-down page for each industry |
| **Scans** | Stage 2 breakouts, early Stage 2, Stage 2 continuation (pullback to the MA), near breakout, RS leaders, RS turning positive, volume spikes, new Stage 3, Stage 4 breakdowns, RS laggards |
| **Screener** | Filters on stage, weeks in stage, industry, Trend Score, Rating, Mansfield RS, distance from the MA and the 52-week high, volume and turnover. Filters are saved in the browser |
| **Results views** | Every scan and the screener switch between a sortable table and a grid of mini charts, and export to CSV |
| **Stock page** | Trend Score 0–10 with its weekly change; Rating, Sector and Stage tiles; weekly history table (Mansfield RS, score, stage); stage history. Weekly chart: candles coloured by stage, 30-week and 10-week MAs, volume, high-volume week markers, resistance and support lines, a Mansfield RS pane with its 10-week average, and a Trend Score pane. Daily chart: 150-day and 50-day MAs. A **Stages** switch (on by default) shades the chart background by stage. An optional **40W MA** switch (200-day on the daily chart) adds a slower trend line; it is not used for stages |
| **Watchlists** | Several named lists stored in the browser, with import and export; alerts when a watched stock changes stage |
| **iPhone / Android app** | On phones the site switches to an app layout: bottom tab bar, compact tables with the symbol pinned, the chart first on stock pages. In Safari, tap Share → **Add to Home Screen** to install it: it opens full screen with its own icon |
| **Weekly report** | Written automatically: market summary, leading and lagging industries, indices, new breakouts, breakdowns and RS leaders |

## Email alerts

After each daily update, `pipeline/alerts.py` emails you when a stock in **`watchlist.txt`** changes stage.
Each change is sent once.
It can also include each week's new Stage 2 breakouts and Stage 4 breakdowns.
The first run only records the current stages; alerts start from the next change.

1. Put your symbols in `watchlist.txt`, one per line. On the web app's Watchlist page, **Copy symbols** copies a list ready to paste.
2. In the repo, go to **Settings → Secrets and variables → Actions** and add these **secrets**:

   | Secret | Example |
   |---|---|
   | `SMTP_HOST` | `smtp.gmail.com` |
   | `SMTP_PORT` | `587` (or `465` for SSL) |
   | `SMTP_USER` | your email address |
   | `SMTP_PASS` | an *app password*. For Gmail: Google Account → Security → 2-Step Verification → App passwords |
   | `ALERT_TO` | the address that receives the alerts |

3. Optional, under the **Variables** tab:
   - `ALERT_SCANS` = `breakouts,breakdowns` adds the scan results.
   - `SITE_URL` = your site address, so the stock names in the email link to their pages. It defaults to the Vercel address.

To test without sending anything, run `python pipeline/alerts.py --dry-run` after a build.
If the secrets aren't set, the step is skipped.

## Method

- **Bars:** weekly, ending Friday, built from daily data.
- **Stage:** based on the 30-week SMA, its 5-week slope (within ±1% counts as flat), where price closes against it, and the previous stage.
  - Above a rising MA is Stage 2; below a falling MA is Stage 4.
  - A flat MA after an advance is Stage 3; a flat MA after a decline is Stage 1.
  - A new stage needs 2 weeks in a row to be confirmed.
  - Substages: **2A** means 6 weeks or less into Stage 2; **2B** means extended (more than 25% above the MA, or more than 40 weeks in). 4A and 4B work the same way for Stage 4.
- **Mansfield RS:** `(stock / Nifty 500) / 52-week average of that ratio − 1`, × 100.
- **Trend Score (0–10):** one point for each of these that holds:
  1. close above the 30-week MA
  2. 30-week MA rising
  3. close above the 10-week MA
  4. 10-week MA above the 30-week MA
  5. Mansfield RS above 0
  6. Mansfield RS higher than 4 weeks ago
  7. RS line above its 13-week average
  8. close within 25% of the 52-week high
  9. more volume on up weeks than down weeks over the last 10 weeks
  10. a higher 13-week low
- **Rating (1–99):** percentile rank of weighted 12-month performance (40% 3-month, 20% each for 6, 9 and 12 months).
- **Sector %:** percentile of the industry's average Rating. 60 or above is Strong, below 40 is Weak, and in between is Neutral.
- **Scans** only include liquid stocks: price ₹5 or more and average weekly turnover of ₹1 crore or more.

## Data sources

- Universe: NSE `EQUITY_L.csv`.
- Sectors: NSE index constituent files (Total Market and Microcap 250).
- Sub-industries: Yahoo Finance's industry for each symbol, saved in `data/classification.csv` (committed, so builds only look up new symbols).
  Stocks outside NSE's index files get the NSE sector most common among stocks in the same sub-industry.
- Prices: once a stock has cached history, new days come from the official NSE and BSE daily files. In market hours, today's NSE prices come from NSE's live market data server (`pipeline/nse_live.py`, free, no sign-in); BSE-only shares update after the close. Yahoo Finance supplies the first history, indices, stocks with a split, bonus or opening jump over 5%, and everything if the exchange sources fail. The cache is `data/raw/`, or `node_modules/.cache/stage-scan` on Vercel.

## Run locally

```bash
pip install -r requirements.txt
python pipeline/build.py            # the first full run takes about 10 minutes
python pipeline/build.py --limit 50 # quick test
cd site && python -m http.server 8000   # then open http://localhost:8000
```

## Publish (Vercel)

The site is hosted on Vercel as the project `stage-scan-india`, at https://stage-scan-india.vercel.app.
`vercel.json` makes Vercel run the pipeline as its build step and serve `site/`.
Every push to `main` redeploys.

**Daily refresh:** `.github/workflows/update.yml` runs Monday to Friday at 10:43, 12:43 and 14:43 IST during market hours and at 18:47 IST after the close, and calls a Vercel deploy hook, so Vercel rebuilds with the latest prices. To set it up once:

1. In Vercel, open the project, go to **Settings → Git → Deploy Hooks**, and create a hook named `daily` for branch `main`. Copy its URL.
2. In GitHub, go to **Settings → Secrets and variables → Actions → New repository secret**. Name it `VERCEL_DEPLOY_HOOK` and paste the URL as its value.
3. Test it: in the **Actions** tab, open **Daily update** and click **Run workflow**. A new deployment should appear in Vercel.

The same workflow also sends the email alerts, if they are set up.

*For personal research only. Not investment advice.*

## Access and security

- **Password screen.** Visitors see a blurred preview of the site, tick a short
  "learning only, not advice, no personal data" box and enter a password once;
  a signed HttpOnly cookie then remembers that browser for a year. Two passwords,
  both Vercel environment variables (never in the code):
  - `SITE_PASSWORD`: shared with users. Their watchlists and settings stay in
    their own browser. Users are signed out every Monday at 00:00 India time
    and enter the password again.
  - `ADMIN_PASSWORD`: owner only. Watchlists and settings sync to a private
    Vercel Blob store (`api/sync.js`) and follow the owner to every device.
  Changing a password signs out whoever used it and takes effect on the next
  deployment. "Sign out" is in the footer.
- **Bots.** `middleware.js` runs before every request and refuses AI crawlers,
  search bots, scrapers and command-line tools. `robots.txt`, a robots meta tag
  and an `X-Robots-Tag` header ask every crawler to stay away.
- **Code and data.** `app.js`, `style.css`, `vendor/` and `data/` are served only
  to the site's own pages: opening their URLs directly returns 404. The build
  obfuscates `app.js`. The Python pipeline is never deployed.
- **Headers.** Strict Content-Security-Policy, no framing, no MIME sniffing,
  HSTS, same-origin referrer and resource policies.

These raise the bar a lot, but anything a browser shows can, in the end, be read
by a determined person who has the password.

## Staying up to date

- Every build downloads the current NSE equity list and the latest BSE
  bhavcopy, so new listings and delistings follow automatically.
- Stocks with fewer than 35 weeks of prices (recent IPOs) are listed in the
  **New listings** scan with their chart, but get no stage until a 30-week MA
  exists; they are kept out of breadth, sector and scan statistics.
- `.github/workflows/update.yml` (GitHub Actions) rebuilds the site on
  weekdays at 10:43, 12:43, 14:43 and 18:47 IST (email alerts only outside market hours, so in practice the evening run). `api/refresh.js` can do the same from Vercel Cron if
  a `crons` entry and a `DEPLOY_HOOK_URL` are added; it is switched off now:
  through `VERCEL_DEPLOY_HOOK` if that secret exists, otherwise by committing
  `data/last_refresh.txt` to `main`.

## Email alerts on Vercel

Production builds send the stage-change email when these environment variables
are set in the Vercel project (Production): `SMTP_HOST`, `SMTP_PORT`,
`SMTP_USER`, `SMTP_PASS`, `ALERT_TO`, and optionally `ALERT_FROM`,
`ALERT_SCANS` (e.g. `breakouts,breakdowns`) and `SITE_URL`.
The watched stocks are the owner's synced site watchlists (sign in with the
owner password and star stocks); `watchlist.txt` is used if none are saved.
Alert state is kept in the private Blob store, so each change is mailed once.
