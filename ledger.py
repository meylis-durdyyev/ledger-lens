"""SQLite storage, strict CSV import, and repeatable demonstration data."""
import csv
import io
import re
import sqlite3
from datetime import date

HEADER = ["account", "reference", "date", "merchant", "category", "amount", "kind", "related"]
KINDS = {"purchase", "income", "transfer", "refund"}
BILLS = [
    (1, "Apartment rent", "Housing", -145000),
    (3, "Delgaz Grid", "Utilities", -12840),
    (8, "Digi Romania", "Utilities", -6200),
    (12, "Orange Romania", "Utilities", -3900),
    (19, "Spotify", "Subscriptions", -2900),
]
GROCERIES = ["Lidl", "Kaufland", "Carrefour Market", "Penny"]
FOOD = ["Maison Delice", "Sakura", "Mado", "La Fierarie"]
CENTS = re.compile(r"-?\d{1,9}\.\d{2}\Z")


def connect(path):
    db = sqlite3.connect(path)
    db.row_factory = sqlite3.Row
    db.executescript("""
        CREATE TABLE IF NOT EXISTS import_run (
            id INTEGER PRIMARY KEY, source TEXT NOT NULL, created TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS transaction_row (
            account TEXT NOT NULL, reference TEXT NOT NULL, date TEXT NOT NULL,
            merchant TEXT NOT NULL, category TEXT NOT NULL, amount INTEGER NOT NULL,
            kind TEXT NOT NULL CHECK(kind IN ('purchase','income','transfer','refund')),
            related TEXT NOT NULL, run_id INTEGER NOT NULL REFERENCES import_run(id),
            PRIMARY KEY(account, reference)
        );
        CREATE TABLE IF NOT EXISTS import_event (
            id INTEGER PRIMARY KEY, run_id INTEGER NOT NULL REFERENCES import_run(id),
            line INTEGER NOT NULL, status TEXT NOT NULL, message TEXT NOT NULL, raw TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS statement (
            account TEXT, month TEXT, opening INTEGER, closing INTEGER,
            PRIMARY KEY(account, month)
        );
    """)
    return db


def ingest(db, source, body):
    reader = csv.reader(io.StringIO(body.removeprefix("\ufeff"), newline=""), strict=True)
    records = list(reader)
    if not records or records[0] != HEADER:
        raise ValueError("CSV headers must match the sample export. File skipped without changing the ledger.")
    if len(records) > 5001:
        raise ValueError("Import up to 5,000 rows per file.")
    counts = dict(added=0, duplicate=0, review=0)
    with db:
        run = db.execute("INSERT INTO import_run(source) VALUES (?)", (source,)).lastrowid
        for line, raw in enumerate(records[1:], 2):
            try:
                account, reference, day, merchant, category, amount, kind, related = clean(raw)
                values = (account, reference, day, merchant, category, amount, kind, related)
                prior = db.execute(
                    "SELECT account,reference,date,merchant,category,amount,kind,related "
                    "FROM transaction_row WHERE account=? AND reference=?", (account, reference)
                ).fetchone()
                if prior is None:
                    db.execute("INSERT INTO transaction_row VALUES (?,?,?,?,?,?,?,?,?)", (*values, run))
                    status, message = "added", f"{merchant} · {reference}"
                elif tuple(prior) == values:
                    status, message = "duplicate", f"{merchant} · reference {reference} already imported"
                else:
                    status, message = "review", f"Reference {reference} conflicts with an existing transaction"
            except ValueError as exc:
                status, message = "review", str(exc)
            counts[status] += 1
            db.execute("INSERT INTO import_event(run_id,line,status,message,raw) VALUES (?,?,?,?,?)",
                       (run, line, status, message, ",".join(raw)))
    return counts


def clean(raw):
    if len(raw) != len(HEADER):
        raise ValueError("Unexpected number of columns")
    account, reference, day, merchant, category, amount, kind, related = map(str.strip, raw)
    if not all((account, reference, merchant, category)):
        raise ValueError("Account, reference, merchant and category are required")
    if len(day) != 10 or date.fromisoformat(day).isoformat() != day:
        raise ValueError("Date must use YYYY-MM-DD")
    if not CENTS.fullmatch(amount):
        raise ValueError("Amount must use a decimal point and two digits")
    cents = int(amount.replace(".", ""))
    if kind not in KINDS or cents == 0:
        raise ValueError("Unknown transaction kind or zero amount")
    if (kind == "purchase" and cents > 0) or (kind in {"refund", "income"} and cents < 0):
        raise ValueError("Amount sign does not match the transaction kind")
    return account, reference, day, merchant, category, cents, kind, related


def fixture():
    rows = []

    def add(month, day, merchant, category, amount, kind="purchase", account="Everyday", related=""):
        reference = f"LN-{len(rows) + 1:04}"
        rows.append((account, reference, f"2026-{month:02}-{day:02}", merchant, category,
                     amount, kind, related))
        return reference

    for month in (9, 10, 11):
        for day, merchant, category, amount in BILLS:
            add(month, day, merchant, category, amount)
        add(month, 5, "Monthly payroll", "Salary", 485000, "income")
        add(month, 6, "Transfer to savings", "Transfer", -45000, "transfer", related=f"TR-{month}")
        add(month, 6, "Transfer from everyday", "Transfer", 45000, "transfer", "Savings", f"TR-{month}")
        for index, day in enumerate((2, 6, 9, 13, 16, 20, 24, 28)):
            add(month, day, GROCERIES[(index + month) % 4], "Groceries",
                -(4600 + (index * 1703 + month * 743) % 9700))
        for index, day in enumerate((4, 10, 15, 21, 26)):
            add(month, day, FOOD[(index + month) % 4], "Dining",
                -(2300 + (index * 881 + month * 1093) % 5200))
        for day in (2, 11, 18, 27):
            add(month, day, "Suceava public transport", "Transport", -1000)
        add(month, 22, "Dr. Max", "Health", -(3800 + (month * 519) % 5200))
        add(month, 25, "Cărturești", "Shopping", -(4700 + (month * 719) % 4100))

    order = add(10, 29, "eMAG", "Shopping", -18990)
    add(11, 4, "eMAG refund", "Shopping", 18990, "refund", related=order)
    add(11, 16, "Coffee Corner", "Dining", -450)
    add(11, 16, "Coffee Corner", "Dining", -450)
    return rows


def sample_export(rows):
    out = io.StringIO(newline="")
    writer = csv.writer(out)
    writer.writerow(HEADER)
    for account, ref, day, merchant, category, amount, kind, related in rows:
        writer.writerow((account, ref, day, merchant, category,
                         f"{'-' if amount < 0 else ''}{abs(amount)//100}.{abs(amount)%100:02}", kind, related))
    return out.getvalue()


def overlap_export():
    rows = fixture()
    return sample_export([rows[-1], rows[-2], rows[-3]]) + (
        "Everyday,LN-0999,2026-11-18,Local market,Groceries,unknown,purchase,\n"
    )


def seed(db):
    if db.execute("SELECT COUNT(*) FROM import_run").fetchone()[0]:
        return
    rows = fixture()
    ingest(db, "Everyday account.csv", sample_export(row for row in rows if row[0] == "Everyday"))
    ingest(db, "Savings account.csv", sample_export(row for row in rows if row[0] == "Savings"))
    ingest(db, "November overlap.csv", overlap_export())
    # Fixture balances represent the external statement against which imports are checked.
    with db:
        balances = {"Everyday": 213455, "Savings": 156000}
        for month in ("2026-09", "2026-10", "2026-11"):
            for account, opening in balances.items():
                movement = sum(row[5] for row in rows if row[0] == account and row[2].startswith(month))
                closing = opening + movement
                db.execute("INSERT INTO statement VALUES (?,?,?,?)", (account, month, opening, closing))
                balances[account] = closing


def data(db):
    def records(sql):
        return [dict(row) for row in db.execute(sql)]
    return {
        "transactions": records("""
            SELECT t.*, r.source FROM transaction_row t JOIN import_run r ON t.run_id=r.id
            ORDER BY t.date DESC, t.reference DESC
        """),
        "events": records("""
            SELECT e.*, r.source, r.created FROM import_event e JOIN import_run r ON e.run_id=r.id
            WHERE e.status != 'added' ORDER BY e.id DESC
        """),
        "statements": records("SELECT * FROM statement ORDER BY month DESC, account"),
    }
