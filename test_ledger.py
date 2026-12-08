import unittest

from ledger import connect, data, ingest, overlap_export, sample_export, seed


class ImportTests(unittest.TestCase):
    def setUp(self):
        self.db = connect(":memory:")
        seed(self.db)

    def tearDown(self):
        self.db.close()

    def test_overlap_preserves_two_real_coffee_purchases(self):
        before = data(self.db)["transactions"]
        self.assertEqual(ingest(self.db, "same-file.csv", overlap_export()),
                         {"added": 0, "duplicate": 3, "review": 1})
        self.assertEqual(data(self.db)["transactions"], before)
        coffee = [row for row in before if row["merchant"] == "Coffee Corner"]
        self.assertEqual(len(coffee), 2)
        self.assertEqual(sum(row["amount"] for row in coffee), -900)

    def test_changed_reference_is_held_for_review(self):
        original = data(self.db)["transactions"][0]
        record = tuple(original[key] for key in
                       ("account", "reference", "date", "merchant", "category", "amount", "kind", "related"))
        changed = record[:3] + ("Different merchant",) + record[4:]
        result = ingest(self.db, "conflict.csv", sample_export([changed]))
        self.assertEqual(result["review"], 1)
        self.assertEqual(data(self.db)["transactions"][0], original)

    def test_reconciliation_and_late_refund(self):
        snapshot = data(self.db)
        rows = snapshot["transactions"]
        for statement in snapshot["statements"]:
            movement = sum(row["amount"] for row in rows if row["account"] == statement["account"]
                           and row["date"].startswith(statement["month"]))
            self.assertEqual(statement["opening"] + movement, statement["closing"])
        refund = next(row for row in rows if row["kind"] == "refund")
        purchase = next(row for row in rows if row["reference"] == refund["related"])
        self.assertEqual(refund["amount"], -purchase["amount"])
        self.assertNotEqual(refund["date"][:7], purchase["date"][:7])

    def test_bad_header_has_no_side_effects(self):
        before = data(self.db)
        with self.assertRaises(ValueError):
            ingest(self.db, "changed-format.csv", "merchant,currency\ntest,RON")
        self.assertEqual(data(self.db), before)


if __name__ == "__main__":
    unittest.main()
