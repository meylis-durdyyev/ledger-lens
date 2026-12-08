"use strict";

const byId = (id) => document.getElementById(id);
const money = new Intl.NumberFormat("en-IE", { style: "currency", currency: "RON" });
const monthName = new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" });
const fmt = (cents) => money.format(cents / 100);
const total = (rows) => rows.reduce((amount, row) => amount + row.amount, 0);
const isSpending = (row) => row.kind === "purchase" || row.kind === "refund";
const prettyMonth = (month) => monthName.format(new Date(month + "-01T00:00:00Z"));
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
  const points = [...periods].sort(([a], [b]) => a.localeCompare(b)).slice(-6);
  const ceiling = Math.max(1, ...points.flatMap(([, item]) => [item.income, Math.abs(item.spend)]));
  const signed = points.some(([, item]) => item.spend < 0);
  byId("trend").classList.toggle("signed-trend", signed);
  byId("trend").replaceChildren(...points.map(([key, sums]) => {
    const button = element("button");
    button.className = "trend-month";
    button.setAttribute("aria-pressed", String(key === month));
    const details = `${prettyMonth(key)} · Income ${fmt(sums.income)} · Net spending ${fmt(sums.spend)}`;
    button.setAttribute("aria-label", details);
    button.title = details;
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
  const change = spend + total(prior.filter(isSpending));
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

  const totals = new Map();
  for (const row of rows.filter(isSpending)) {
    totals.set(row.category, (totals.get(row.category) || 0) - row.amount);
  }
  const categories = [...totals].sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...categories.map(([, amount]) => Math.abs(amount)));
  byId("categories").replaceChildren(...categories.map(([category, amount]) => {
    const bar = element("button");
    bar.className = "bar";
    const track = element("span");
    track.className = "track";
    track.setAttribute("aria-hidden", "true");
    const fill = element("span");
    fill.style.width = `${Math.abs(amount) / max * 100}%`;
    track.append(fill);
    bar.append(element("span", category), element("strong", fmt(amount)), track);
    bar.addEventListener("click", () => {
      byId("filter").value = category;
      render();
      byId("filter").focus();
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
  byId("ledger-note").textContent = `${visible.length} transactions · ${prettyMonth(month)}`;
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
  const fields = {
    "Merchant": row.merchant, "Reference": row.reference, "Date": row.date, "Account": row.account,
    "Amount": fmt(row.amount), "Type": row.kind, "Source file": row.source,
    "Spending total": isSpending(row) ? "Included" : "Excluded",
  };
  if (row.related) fields["Related transaction"] = linked ?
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
