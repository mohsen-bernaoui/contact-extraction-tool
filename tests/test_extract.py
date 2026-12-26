import io
import json
import tempfile
import unittest
from pathlib import Path

from openpyxl import Workbook

from contacts.extract import extract, find_emails, write_csv


class FindEmails(unittest.TestCase):
    def test_reads_addresses_out_of_prose(self):
        text = "Write to Jobs@Example.com, or (hr.team@example.co.uk). Thanks!"
        self.assertEqual(find_emails(text), ["jobs@example.com", "hr.team@example.co.uk"])

    def test_repairs_addresses_broken_by_pdf_text(self):
        self.assertEqual(find_emails("jobs @\nacme.com"), ["jobs@acme.com"])
        self.assertEqual(find_emails("hr@acme . tn and it@acme.\ncom"), ["hr@acme.tn", "it@acme.com"])
        self.assertEqual(find_emails("+21671234567contact@acme.com"), ["contact@acme.com"])
        self.assertEqual(find_emails("2024team@acme.com"), ["2024team@acme.com"])

    def test_ignores_lookalikes(self):
        self.assertEqual(find_emails("logo@2x.png  user@localhost  @handle  a@-bad.com"), [])


class Extract(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.dir = Path(self.folder.name)
        self.addCleanup(self.folder.cleanup)

    def test_merges_formats_and_counts_each_file_once(self):
        (self.dir / "a.txt").write_text("one@example.com ONE@example.com", encoding="utf-8")
        (self.dir / "b.json").write_text(json.dumps({"list": [{"mail": "one@example.com"}, "two@example.org"]}))
        book = Workbook()
        book.active.append(["Company", "three@example.net"])
        book.save(self.dir / "c.xlsx")

        contacts, failed = extract([self.dir])

        self.assertEqual(sorted(contacts), ["one@example.com", "three@example.net", "two@example.org"])
        self.assertEqual(len(contacts["one@example.com"]), 2)
        self.assertEqual(failed, [])

    def test_a_broken_file_is_reported_and_the_rest_still_read(self):
        (self.dir / "bad.pdf").write_bytes(b"not a pdf")
        (self.dir / "good.csv").write_text("name,email\nAcme,jobs@acme.example.com\n", encoding="utf-8")

        contacts, failed = extract([self.dir], exclude_domains=["other.example.com"])

        self.assertEqual(list(contacts), ["jobs@acme.example.com"])
        self.assertEqual([path.name for path, _ in failed], ["bad.pdf"])

    def test_csv_cells_cannot_run_as_formulas(self):
        out = io.StringIO()
        write_csv({"a@example.com": ["=HYPERLINK.txt"]}, out)
        self.assertIn("'=HYPERLINK.txt", out.getvalue())


if __name__ == "__main__":
    unittest.main()
