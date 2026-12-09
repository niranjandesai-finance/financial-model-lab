// Financial Model Lab — frontend.
//
// This page talks only to our own backend (API_BASE_URL). The visitor's
// optional FinancialModelingPrep key, if they paste one, is held in a
// plain in-memory variable (fmpKeyValue below) — never localStorage,
// never sessionStorage, never a cookie — so it cannot persist past this
// tab, matching exactly what the "Advanced" panel promises.

const API_BASE_URL = "https://financial-model-lab-api.onrender.com"; // TODO: confirm after Render deploy

const TICKER_RE = /^[A-Za-z0-9.\-]{1,15}$/;
const COLD_START_MS = 7000;

let fmpKeyValue = "";
let activeController = null;

const el = (id) => document.getElementById(id);

const form = el("lab-form");
const tickerInput = el("ticker-input");
const fmpKeyInput = el("fmp-key-input");
const runBtn = el("run-btn");
const statusLine = el("status-line");
const resultsSection = el("results");
const errorCard = el("error-card");
const errorMessage = el("error-message");

let valuationChart = null;

fmpKeyInput.addEventListener("input", () => {
  fmpKeyValue = fmpKeyInput.value;
});

window.addEventListener("pagehide", () => {
  fmpKeyValue = "";
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const ticker = tickerInput.value.trim().toUpperCase();
  if (!TICKER_RE.test(ticker)) {
    showStatus("Enter a valid ticker: letters, numbers, '.' or '-' only (max 15 characters).", true);
    tickerInput.focus();
    return;
  }
  runModel(ticker);
});

function showStatus(message, isWarning = false) {
  statusLine.textContent = message;
  statusLine.classList.toggle("warn", isWarning);
}

function setLoading(isLoading) {
  runBtn.classList.toggle("loading", isLoading);
  runBtn.disabled = isLoading;
  tickerInput.disabled = isLoading;
}

function hideError() {
  errorCard.hidden = true;
  errorMessage.textContent = "";
}

function showError(message) {
  errorCard.hidden = false;
  errorMessage.textContent = message;
  resultsSection.hidden = true;
}

async function fetchJson(path, { timeoutMs = 25000 } = {}) {
  const headers = {};
  if (fmpKeyValue.trim()) headers["X-FMP-Key"] = fmpKeyValue.trim();

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(`${API_BASE_URL}${path}`, { headers, signal: controller.signal });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(body.detail || `Request failed (${resp.status}).`);
    }
    return body;
  } finally {
    clearTimeout(timeout);
  }
}

async function runModel(ticker) {
  hideError();
  setLoading(true);
  resultsSection.hidden = true;
  showStatus(`Fetching ${ticker}…`);

  const coldStartTimer = setTimeout(() => {
    showStatus(
      "Still working — the free backend may be waking up from idle. This can take up to ~50 seconds on the first request in a while.",
      true
    );
  }, COLD_START_MS);

  try {
    const [quoteResult, modelResult, sentimentResult] = await Promise.allSettled([
      fetchJson(`/api/quote/${encodeURIComponent(ticker)}`),
      fetchJson(`/api/model/${encodeURIComponent(ticker)}`),
      fetchJson(`/api/sentiment/${encodeURIComponent(ticker)}`),
    ]);

    clearTimeout(coldStartTimer);

    if (quoteResult.status === "rejected" && modelResult.status === "rejected") {
      throw new Error(quoteResult.reason?.message || "Could not load data for this ticker.");
    }

    resultsSection.hidden = false;
    showStatus("");

    renderSnapshot(quoteResult.status === "fulfilled" ? quoteResult.value : null, ticker);

    if (modelResult.status === "fulfilled") {
      renderValuation(modelResult.value.model);
      renderRatios(modelResult.value.ratios);
    } else {
      renderValuationError(modelResult.reason?.message);
    }

    if (sentimentResult.status === "fulfilled") {
      renderSentiment(sentimentResult.value);
    } else {
      renderSentimentError(sentimentResult.reason?.message);
    }

    resultsSection.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (err) {
    clearTimeout(coldStartTimer);
    showStatus("");
    showError(err.message || "Something went wrong. Please try again in a moment.");
  } finally {
    setLoading(false);
  }
}

// ---------- formatting helpers ----------

function fmtCurrency(value, currency = "USD") {
  if (value === null || value === undefined) return "—";
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency}`;
  }
}

function fmtLarge(value) {
  if (value === null || value === undefined) return "—";
  const abs = Math.abs(value);
  if (abs >= 1e12) return `${(value / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
  return value.toFixed(2);
}

function fmtPercent(value) {
  if (value === null || value === undefined) return "—";
  return `${(value * 100).toFixed(1)}%`;
}

// ---------- snapshot ----------

function renderSnapshot(quote, tickerFallback) {
  const name = el("snapshot-name");
  const tickerBadge = el("snapshot-ticker");
  const stats = el("snapshot-stats");
  stats.innerHTML = "";

  if (!quote) {
    name.textContent = tickerFallback;
    tickerBadge.textContent = "";
    const note = document.createElement("p");
    note.className = "panel-explainer";
    note.textContent = "Live quote unavailable right now, but the model and sentiment below use statement data directly.";
    stats.appendChild(note);
    return;
  }

  name.textContent = quote.name || tickerFallback;
  tickerBadge.textContent = `${quote.ticker} · ${quote.source === "financialmodelingprep" ? "FMP" : "Yahoo Finance"}`;

  const changePct =
    quote.price != null && quote.previous_close
      ? (quote.price - quote.previous_close) / quote.previous_close
      : null;

  const items = [
    { label: "Price", value: fmtCurrency(quote.price, quote.currency), cls: "" },
    {
      label: "Change",
      value: changePct != null ? `${changePct >= 0 ? "+" : ""}${fmtPercent(changePct)}` : "—",
      cls: changePct != null ? (changePct >= 0 ? "pos" : "neg") : "",
    },
    { label: "Market cap", value: fmtLarge(quote.market_cap), cls: "" },
    { label: "P/E ratio", value: quote.pe_ratio != null ? quote.pe_ratio.toFixed(1) : "—", cls: "" },
    { label: "Sector", value: quote.sector || "—", cls: "" },
  ];

  for (const item of items) {
    const wrap = document.createElement("div");
    wrap.className = "snap-stat";
    const value = document.createElement("span");
    value.className = `snap-value ${item.cls}`;
    value.textContent = item.value;
    const label = document.createElement("span");
    label.className = "snap-label";
    label.textContent = item.label;
    wrap.append(value, label);
    stats.appendChild(wrap);
  }
}

// ---------- valuation tab ----------

function renderValuation(model) {
  const assumptionList = el("assumption-list");
  assumptionList.innerHTML = "";

  const a = model.assumptions;
  const rows = [
    ["Base growth rate", fmtPercent(a.base_growth_rate)],
    ["Terminal growth", fmtPercent(a.terminal_growth)],
    ["Estimated WACC", fmtPercent(a.wacc)],
    ["Projection horizon", `${a.projection_years} years`],
    ["Risk-free rate", fmtPercent(a.risk_free_rate)],
  ];
  if (model.implied_upside_vs_market != null) {
    rows.push([
      "Base case vs. market price",
      `${model.implied_upside_vs_market >= 0 ? "+" : ""}${fmtPercent(model.implied_upside_vs_market)}`,
    ]);
  }
  for (const [k, v] of rows) {
    const row = document.createElement("div");
    const dt = document.createElement("dt");
    dt.textContent = k;
    const dd = document.createElement("dd");
    dd.textContent = v;
    row.append(dt, dd);
    assumptionList.appendChild(row);
  }

  const scenarios = model.scenarios;
  const labels = ["Bear", "Base", "Bull"];
  const values = [
    scenarios.bear.intrinsic_value_per_share,
    scenarios.base.intrinsic_value_per_share,
    scenarios.bull.intrinsic_value_per_share,
  ];

  const ctx = el("valuation-chart");
  const currentPriceLine = model.current_price
    ? { type: "line", label: "Current price", data: labels.map(() => model.current_price), borderColor: "#ffb347", borderDash: [6, 4], pointRadius: 0, borderWidth: 2 }
    : null;

  const datasets = [
    {
      type: "bar",
      label: "Intrinsic value / share",
      data: values,
      backgroundColor: ["rgba(255, 92, 115, 0.55)", "rgba(0, 240, 255, 0.55)", "rgba(46, 204, 113, 0.55)"],
      borderRadius: 8,
      borderSkipped: false,
    },
  ];
  if (currentPriceLine) datasets.push(currentPriceLine);

  if (valuationChart) valuationChart.destroy();
  valuationChart = new Chart(ctx, {
    type: "bar",
    data: { labels, datasets },
    options: {
      responsive: true,
      plugins: {
        legend: { labels: { color: "#9fb0c3" } },
        tooltip: {
          callbacks: {
            label: (c) => `${c.dataset.label}: ${fmtCurrency(c.raw, model.currency)}`,
          },
        },
      },
      scales: {
        x: { ticks: { color: "#9fb0c3" }, grid: { color: "rgba(255,255,255,0.05)" } },
        y: { ticks: { color: "#9fb0c3" }, grid: { color: "rgba(255,255,255,0.05)" } },
      },
    },
  });
}

function renderValuationError(message) {
  const assumptionList = el("assumption-list");
  assumptionList.innerHTML = "";
  const note = document.createElement("p");
  note.className = "panel-explainer";
  note.textContent = message || "The valuation model could not be built for this ticker.";
  el("panel-valuation").querySelector(".panel-main").appendChild(note);
}

// ---------- ratios tab ----------

const RATIO_META = [
  { key: "pe_ratio", label: "P/E ratio", fmt: (v) => v?.toFixed(1), note: "Price relative to trailing earnings." },
  { key: "profit_margin", label: "Net margin", fmt: fmtPercent, note: "Net income as a share of revenue." },
  { key: "operating_margin", label: "Operating margin", fmt: fmtPercent, note: "Operating income as a share of revenue." },
  { key: "return_on_equity", label: "Return on equity", fmt: fmtPercent, note: "Net income relative to shareholder equity." },
  { key: "debt_to_equity", label: "Debt / equity", fmt: (v) => v?.toFixed(2), note: "Total liabilities relative to equity." },
  { key: "revenue_growth_yoy", label: "Revenue growth (YoY)", fmt: fmtPercent, note: "Latest reported year-over-year change." },
];

function renderRatios(ratios) {
  const grid = el("ratio-grid");
  grid.innerHTML = "";
  for (const meta of RATIO_META) {
    const raw = ratios[meta.key];
    const tile = document.createElement("div");
    tile.className = "ratio-tile";
    const value = document.createElement("div");
    value.className = "ratio-value";
    value.textContent = raw == null ? "—" : meta.fmt(raw);
    const label = document.createElement("div");
    label.className = "ratio-label";
    label.textContent = meta.label;
    const note = document.createElement("div");
    note.className = "ratio-note";
    note.textContent = meta.note;
    tile.append(value, label, note);
    grid.appendChild(tile);
  }
}

// ---------- sentiment tab ----------

function renderSentiment(data) {
  const list = el("headline-list");
  list.innerHTML = "";

  if (!data.items || data.items.length === 0) {
    const li = document.createElement("li");
    li.textContent = "No recent headlines were available for this ticker.";
    list.appendChild(li);
  } else {
    for (const item of data.items) {
      const li = document.createElement("li");
      const tag = document.createElement("span");
      tag.className = `sentiment-tag ${item.label}`;
      tag.textContent = item.label;
      const text = document.createElement("span");
      text.textContent = item.headline;
      li.append(tag, text);
      list.appendChild(li);
    }
  }

  updateGauge(data.aggregate_score, data.aggregate_label);
}

function renderSentimentError(message) {
  const list = el("headline-list");
  list.innerHTML = "";
  const li = document.createElement("li");
  li.textContent = message || "Sentiment could not be loaded for this ticker.";
  list.appendChild(li);
  updateGauge(null, "no_data");
}

function updateGauge(score, label) {
  const fill = el("gauge-fill");
  const needle = el("gauge-needle");
  const gaugeLabel = el("gauge-label");

  const clamped = score == null ? 0 : Math.max(-1, Math.min(1, score));
  const fraction = (clamped + 1) / 2; // 0..1
  const dashLength = 251.2;
  const offset = dashLength * (1 - fraction);

  let color = "#9fb0c3";
  if (label === "positive") color = "#2ecc71";
  else if (label === "negative") color = "#ff5c73";

  fill.style.stroke = color;
  fill.style.strokeDashoffset = offset;

  const angle = -90 + fraction * 180;
  needle.style.transform = `rotate(${angle}deg) translate(0, -78px)`;

  gaugeLabel.textContent = label === "no_data" ? "No data" : `${label} (${score != null ? score.toFixed(2) : "—"})`;
  gaugeLabel.style.color = color;
}

// ---------- tabs ----------

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => {
      b.classList.toggle("active", b === btn);
      b.setAttribute("aria-selected", b === btn ? "true" : "false");
    });
    document.querySelectorAll(".tab-panel").forEach((panel) => {
      panel.hidden = panel.id !== `panel-${btn.dataset.tab}`;
      panel.classList.toggle("active", panel.id === `panel-${btn.dataset.tab}`);
    });
  });
});
