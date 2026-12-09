# Financial Model Lab — frontend

Public, static frontend for the Financial Model Lab tool on
[nnd1106.github.io](https://nnd1106.github.io). Deployed via GitHub Pages.

This repo intentionally contains **no secrets and no modeling logic** — it's
just the UI. All the real work (DCF math, financial statement parsing, news
sentiment) happens in a separate **private** backend repo
(`financial-model-lab-api`) and is never shipped to the browser.

## What it does

- Takes a stock ticker, optionally a visitor's own FinancialModelingPrep.com
  API key (used once, held only in a JS variable, never persisted).
- Calls the backend's `/api/quote`, `/api/model`, `/api/sentiment` endpoints.
- Renders a snapshot, a bear/base/bull DCF chart (Chart.js), a ratio grid, and
  a sentiment gauge with recent headlines.

## Local development

```powershell
python -m http.server 5500
```

Open `http://localhost:5500`. Point `API_BASE_URL` in
`assets/js/main.js` at your local backend (`http://127.0.0.1:8000`) while
developing, and back at the production Render URL before deploying.

## Deployment

GitHub Pages, served from this repo's `main` branch root. No build step.
