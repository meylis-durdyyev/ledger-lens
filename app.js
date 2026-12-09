"use strict";

const byId = (id) => document.getElementById(id);
const money = new Intl.NumberFormat("en-IE", { style: "currency", currency: "RON" });
const monthName = new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" });
const fmt = (cents) => money.format(cents / 100);
const total = (rows) => rows.reduce((amount, row) => amount + row.amount, 0);
const isSpending = (row) => row.kind === "purchase" || row.kind === "refund";
const prettyMonth = (month) => monthName.format(new Date(month + "-01T00:00:00Z"));
const shortDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
let renderedMonth = "";
let ledger = { transactions: [], statements: [], events: [] };

function element(tag, value) {
  const node = document.createElement(tag);
  if (value !== undefined) node.textContent = value;
  return node;
}

function renderTrend(month) {
  const periods = new Map();
  for (const row of ledger.transactions) {
    const key = row.date.slice(0, 7);
    if (!periods.has(key)) periods.set(key, { income: 0, spend: 0 });
    const sums = periods.get(key);
    if (row.kind === "income") sums.income += row.amount;
    if (isSpending(row)) sums.spend -= row.amount;
  }
  const ordered = [...periods].sort(([a], [b]) => a.localeCompare(b));
  const start = Math.min(ordered.findIndex(([key]) => key === month), Math.max(0, ordered.length - 6));
  const points = ordered.slice(start, start + 6);
  const maximum = Math.max(1, ...points.flatMap(([, item]) => [item.income, Math.abs(item.spend)]));
  const signed = points.some(([, item]) => item.spend < 0);
  const unit = 10 ** Math.floor(Math.log10(maximum));
  const ceiling = Math.ceil(maximum / unit) * unit;
  const ticks = signed ? [ceiling, 0, -ceiling] : [ceiling, ceiling / 2, 0];
  byId("ticks").replaceChildren(...ticks.map(value => element("span", (value / 100).toLocaleString("en-IE", { maximumFractionDigits: 3 }))));
  const description = (key, sums) => `${prettyMonth(key)} · Income ${fmt(sums.income)} · Net spending ${fmt(sums.spend)}`;
  const selectedDetails = description(month, periods.get(month));
  const detail = byId("trend-detail");
  detail.textContent = selectedDetails;
  byId("trend").style.setProperty("--months", points.length);
  byId("trend").style.setProperty("--selected", points.findIndex(([key]) => key === month));
  byId("trend").classList.toggle("signed-trend", signed);
  byId("trend").replaceChildren(...points.map(([key, sums]) => {
    const button = element("button");
    button.className = "trend-month";
    button.setAttribute("aria-pressed", String(key === month));
    const details = description(key, sums);
    button.setAttribute("aria-label", details);
    button.addEventListener("pointerenter", () => { detail.textContent = details; });
    button.addEventListener("pointerleave", () => {
      detail.textContent = byId("trend").querySelector(":focus")?.getAttribute("aria-label") || selectedDetails;
    });
    button.addEventListener("focus", () => { detail.textContent = details; });
    button.addEventListener("blur", () => { detail.textContent = selectedDetails; });
    const plot = element("span");
    plot.className = "plot";
    for (const [type, value] of Object.entries(sums)) {
      const bar = element("span");
      bar.className = `column ${type}${value < 0 ? " negative" : ""}`;
      bar.style.setProperty("--size", `${Math.abs(value) / ceiling * 100}%`);
      plot.append(bar);
    }
    const label = element("span", prettyMonth(key).slice(0, 3));
    label.className = "month-label";
    button.append(plot, label);
    button.addEventListener("click", () => {
      byId("month").value = key;
      render();
      byId("trend").querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
    });
    return button;
  }));
}

function render() {
  const month = byId("month").value;
  if (!month) return;
  renderTrend(month);
  const rows = ledger.transactions.filter((item) => item.date.startsWith(month));
  const spend = -total(rows.filter(isSpending));
  const earlier = new Date(month + "-01T00:00:00Z");
  earlier.setUTCMonth(earlier.getUTCMonth() - 1);
  const priorMonth = earlier.toISOString().slice(0, 7);
  const prior = ledger.transactions.filter((item) => item.date.startsWith(priorMonth));
  const priorSpend = -total(prior.filter(isSpending));
  const change = spend - priorSpend;
  const delta = byId("delta");
  delta.hidden = priorSpend <= 0;
  delta.textContent = priorSpend > 0
    ? `${change < 0 ? "↓ " : change > 0 ? "↑ " : ""}${(100 * Math.abs(change) / priorSpend).toFixed(1)}%`
    : "";
  const statements = ledger.statements.filter((item) => item.month === month);
  const gaps = statements.map((statement) => {
    const movement = total(rows.filter((item) => item.account === statement.account));
    return { ...statement, movement, gap: statement.opening + movement - statement.closing };
  });

  byId("spending").textContent = fmt(spend);
  byId("income").textContent = fmt(total(rows.filter((item) => item.kind === "income")));
  byId("comparison").textContent = prior.length ?
    `${fmt(Math.abs(change))} ${change === 0 ? "change" : change > 0 ? "more" : "less"} vs. ${prettyMonth(priorMonth)}` :
    "No previous month in the ledger";
  byId("difference").textContent = gaps.length ? fmt(gaps.reduce((sum, item) => sum + Math.abs(item.gap), 0)) : "—";
  byId("matched").textContent = gaps.length ?
    `${gaps.filter((item) => item.gap === 0).length} of ${gaps.length} accounts reconciled` : "No statement balances for this month";

  if (renderedMonth && renderedMonth !== month && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    document.querySelectorAll(".metrics strong, #comparison, #delta").forEach(node => {
      node.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 180 });
    });
  }
  renderedMonth = month;
  const totals = new Map();
  for (const row of rows.filter(isSpending)) {
    totals.set(row.category, (totals.get(row.category) || 0) - row.amount);
  }
  const categories = [...totals].sort((a, b) => b[1] - a[1]);
  const amounts = categories.map(([, amount]) => amount);
  const minimum = Math.min(0, ...amounts);
  const range = Math.max(1, Math.max(0, ...amounts) - minimum);
  const zero = -minimum / range * 100;
  byId("categories").style.setProperty("--zero", `${zero}%`);
  byId("categories").replaceChildren(...categories.map(([category, amount]) => {
    const bar = element("button");
    bar.className = amount < 0 ? "bar refund" : "bar";
    const track = element("span");
    track.className = "track";
    track.setAttribute("aria-hidden", "true");
    const fill = element("span");
    fill.style.width = `${Math.abs(amount) / range * 100}%`;
    fill.style.left = `${zero + Math.min(0, amount) / range * 100}%`;
    track.append(fill);
    bar.append(element("span", category), element("strong", amount < 0 ? `${fmt(-amount)} net refund` : fmt(amount)), track);
    bar.addEventListener("click", () => {
      byId("filter").value = category;
      render();
      byId("ledger-heading").focus({ preventScroll: true });
      byId("ledger").scrollIntoView({ block: "start" });
      selectSection("#ledger");
    });
    return bar;
  }));
  byId("balances").replaceChildren(...gaps.map((item) => {
    const card = element("div");
    card.className = "statement";
    const title = element("p");
    title.append(element("strong", item.account + " · "), element("span", item.gap === 0 ? "Matched" : `Difference ${fmt(item.gap)}`));
    const details = element("small", `Opening ${fmt(item.opening)} · Movement ${fmt(item.movement)} · Closing ${fmt(item.closing)}`);
    card.append(title, details);
    return card;
  }));
  const lastFilter = byId("filter").value;
  const filterOptions = [...new Set(rows.map((item) => item.category))].sort();
  byId("filter").replaceChildren(new Option("All categories", ""), ...filterOptions.map((item) => new Option(item, item)));
  byId("filter").value = filterOptions.includes(lastFilter) ? lastFilter : "";
  const visible = rows.filter((item) => !byId("filter").value || item.category === byId("filter").value);
  const filter = byId("filter").value;
  byId("clear-filter").hidden = !filter;
  byId("ledger-note").textContent = [filter, `${visible.length} transaction${visible.length === 1 ? "" : "s"}`, prettyMonth(month)].filter(Boolean).join(" · ");
  byId("rows").replaceChildren(...visible.map((row) => {
    const tr = element("tr");
    for (const value of [row.date, row.merchant, row.category, row.account, fmt(row.amount)]) tr.append(element("td", value));
    const button = element("button", "Inspect");
    button.setAttribute("aria-label", `Inspect ${row.merchant}, ${row.reference}`);
    button.addEventListener("click", () => showDetail(row));
    tr.append(element("td"));
    tr.lastChild.append(button);
    return tr;
  }));
  byId("events").replaceChildren(...ledger.events.map((event) => {
    const tr = element("tr");
    for (const value of [event.source, event.line, event.status === "duplicate" ? "Duplicate skipped" : "Needs review", event.message]) {
      tr.append(element("td", value));
    }
    return tr;
  }));
}

function showDetail(row) {
  const linked = row.kind === "refund"
    ? ledger.transactions.find((item) => item.account === row.account && item.reference === row.related)
    : row.kind === "transfer" && row.related
      ? ledger.transactions.find((item) => item.kind === "transfer" && item.related === row.related && item.account !== row.account)
      : null;
  byId("detail-title").textContent = row.merchant;
  byId("detail-amount").textContent = fmt(row.amount);
  const history = byId("refund-history");
  const pair = row.kind === "refund" && linked?.kind === "purchase";
  history.hidden = !pair;
  history.replaceChildren();
  if (pair) {
    for (const item of [linked, row]) {
      const entry = element("li");
      const date = element("time", shortDate.format(new Date(item.date + "T00:00:00Z")));
      date.dateTime = item.date;
      const label = element("span", item.kind === "purchase" ? "Purchase" : "Refund");
      label.append(element("small", item.merchant));
      entry.append(date, label, element("strong", fmt(item.amount)));
      history.append(entry);
    }
  }
  const fields = {
    "Reference": row.reference, "Date": row.date, "Account": row.account,
    "Type": row.kind, "Source file": row.source,
    "Spending total": isSpending(row) ? "Included" : "Excluded",
  };
  if (pair) fields["Purchase reference"] = linked.reference;
  else if (row.related) fields["Related transaction"] = linked ?
    `${linked.merchant} · ${linked.date} · ${fmt(linked.amount)}` : row.related;
  byId("detail-fields").replaceChildren(...Object.entries(fields).flatMap(([key, value]) => [element("dt", key), element("dd", value)]));
  byId("detail").showModal();
}

async function load() {
  let response = await fetch("./api/ledger");
  let local = response.ok && response.headers.get("content-type")?.includes("application/json");
  if (!local) response = await fetch("./demo.json");
  if (!response.ok) throw new Error("Unable to load the ledger.");
  ledger = await response.json();
  const previous = byId("month").value;
  const months = [...new Set(ledger.transactions.map((item) => item.date.slice(0, 7)))].sort().reverse();
  byId("month").replaceChildren(...months.map((month) => new Option(prettyMonth(month), month)));
  if (months.includes(previous)) byId("month").value = previous;
  byId("dataset").textContent = local ? "Local SQLite ledger · RON" : "Fictional demo ledger · RON";
  byId("import-button").hidden = !local;
  render();
}

const navLinks = [...document.querySelectorAll(".sidebar nav a")];
function setCurrentSection(hash) {
  for (const link of navLinks) {
    if (link.hash === hash) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  }
}

let selectedSection = "";
function selectSection(hash) {
  selectedSection = hash;
  setCurrentSection(hash);
}
function syncSection() {
  if (selectedSection) {
    const target = document.querySelector(selectedSection);
    const top = window.scrollY + target.getBoundingClientRect().top - (parseFloat(getComputedStyle(target).scrollMarginTop) || 0);
    const limit = document.documentElement.scrollHeight - window.innerHeight;
    if (Math.abs(window.scrollY - Math.max(0, Math.min(top, limit))) <= 2) return;
    selectedSection = "";
  }
  const marker = window.innerHeight * 0.25;
  const atBottom = Math.ceil(window.scrollY + window.innerHeight) >= document.documentElement.scrollHeight;
  const auditActive = byId("audit").getBoundingClientRect().top <= marker || atBottom;
  setCurrentSection(auditActive ? "#audit" : byId("ledger").getBoundingClientRect().top <= marker ? "#ledger" : "#main");
}
window.addEventListener("scroll", syncSection, { passive: true });
window.addEventListener("resize", syncSection);
for (const link of navLinks) link.addEventListener("click", () => selectSection(link.hash));
byId("clear-filter").addEventListener("click", () => {
  byId("filter").value = "";
  render();
  byId("filter").focus({ preventScroll: true });
});
byId("month").addEventListener("change", render);
byId("filter").addEventListener("change", render);
byId("import-button").addEventListener("click", () => byId("file").click());
byId("file").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  const button = byId("import-button");
  button.disabled = true;
  try {
    if (file.size > 1_900_000) throw new Error("Choose a CSV smaller than 1.9 MB.");
    const response = await fetch("./api/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: file.name, csv: await file.text() }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    byId("import-note").textContent = `${result.added} added · ${result.duplicate} duplicates skipped · ${result.review} need review`;
    await load();
  } catch (error) {
    byId("import-note").textContent = error.message;
  } finally {
    button.disabled = false;
    event.target.value = "";
  }
});
load().catch((error) => { byId("status").textContent = error.message; });
