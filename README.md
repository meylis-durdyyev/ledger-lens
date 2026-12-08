# Ledger Lens

A personal spending dashboard and SQLite import pipeline with a transaction-level audit trail. The sample ledger contains three months of fictional RON activity, including rent, utilities, a savings transfer, and a refund received the month after the purchase.

## Run locally

Requires Python 3.9 or later. No third-party packages are needed.

```sh
python3 serve.py
```

Open [the local dashboard](http://127.0.0.1:8765). The first run seeds a SQLite database. Use `--database /path/to/ledger.sqlite3` to choose another file. Imported rows stay in that local database. Use the included fictional data for demonstrations.

## Try the audit

1. Select November 2026 and filter the ledger to Dining.
2. Inspect the two Coffee Corner purchases for RON 4.50 each. They have distinct references, so both count.
3. Download and import the sample overlap CSV. The import skips three records whose account and reference already exist, and flags one row with an invalid amount. November spending stays the same.
4. Inspect the eMAG refund to see its October purchase reference. The dashboard records both in the months they cleared.
5. Check Statement reconciliation to compare opening balance plus ledger movement with the recorded closing balance. Transfers affect account balances while staying out of spending and income.

## How it works

The importer validates file headers and row values before storing transactions. Amounts are represented as integer cents. The account and reference form the transaction key. An identical record with that key is skipped. A changed record with the same key is routed to the import audit and leaves the original intact. The browser renders ledger totals, category breakdowns and statement comparisons from the SQLite-backed API.

CSV columns are `account,reference,date,merchant,category,amount,kind,related`. Dates use YYYY-MM-DD. Amounts use a decimal point and two digits. Supported kinds are purchase, refund, income and transfer. Purchases are negative, refunds and income are positive, and transfers can have either sign. Related references connect refunds to purchases or pair transfers across accounts. This version supports one normalized CSV schema and one currency (RON).

The static files can also serve a read-only demo from `demo.json`. CSV imports require the local Python server.

## Checks

```sh
python3 -m unittest -v
node --check app.js
```
