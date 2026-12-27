import io
import unittest

from fastapi.testclient import TestClient
from openpyxl import Workbook

from contacts.api import create_app

HEADERS = {"X-Requested-With": "test"}


def xlsx(*cells):
    book = Workbook()
    for cell in cells:
        book.active.append([cell])
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()


class Api(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(create_app(":memory:"), headers=HEADERS)

    def upload(self, *files):
        return self.client.post("/api/runs", files=[("files", f) for f in files])

    def contacts(self, **params):
        return self.client.get("/api/contacts", params=params).json()

    def emails(self, **params):
        return [c["email"] for c in self.contacts(**params)["items"]]

    def test_a_run_reads_every_file_and_names_the_ones_it_could_not(self):
        run = self.upload(("a.txt", b"jobs@acme.example.com"), ("bad.pdf", b"not a pdf"),
                          ("tool.exe", b"MZ"), ("b.xlsx", xlsx("Jo jo@beta.example.org"))).json()
        self.assertEqual((run["files_read"], run["found"], run["new"]), (2, 2, 2))
        self.assertEqual([f["file"] for f in run["failed"]], ["bad.pdf", "tool.exe"])
        self.assertEqual(self.emails(), ["jo@beta.example.org", "jobs@acme.example.com"])

    def test_contacts_merge_across_runs_and_carry_flags(self):
        self.upload(("a.txt", b"info@acme.example.com nour@gmail.com"))
        second = self.upload(("b.txt", b"INFO@acme.example.com")).json()
        self.assertEqual((second["found"], second["new"]), (1, 0))
        info = self.contacts(q="info")["items"][0]
        self.assertEqual((info["files"], info["role"], info["free"]), (2, True, False))
        self.assertEqual(self.emails(flag="free"), ["nour@gmail.com"])
        self.assertEqual(self.emails(flag="repeated"), ["info@acme.example.com"])
        self.assertEqual(self.emails(domain="gmail.com"), ["nour@gmail.com"])
        self.assertEqual(self.client.get("/api/domains").json()[0], {"domain": "acme.example.com", "contacts": 1})

    def test_the_sample_files_can_be_read_without_uploading_anything(self):
        run = self.client.post("/api/runs/sample").json()
        self.assertEqual((run["files_read"], run["found"], run["failed"]), (4, 12, []))

    def test_a_page_number_beyond_reason_is_refused(self):
        self.assertEqual(self.client.get("/api/contacts", params={"page": 10**20}).status_code, 422)

    def test_search_sort_and_pages(self):
        self.upload(("a.txt", " ".join(f"p{i:02}@x.example.com" for i in range(30)).encode()))
        page = self.contacts(size=10, page=2, sort="email", order="desc")
        self.assertEqual((page["total"], page["items"][0]["email"]), (30, "p19@x.example.com"))
        self.assertEqual(self.contacts(q="%")["total"], 0)
        self.assertEqual(self.client.get("/api/contacts", params={"sort": "email; drop table runs"}).status_code, 422)

    def test_suppressed_addresses_and_domains_never_come_back(self):
        self.upload(("a.txt", b"a@one.example.com b@two.example.com c@two.example.com"))
        for value in ("A@One.example.com", "two.example.com"):
            self.assertEqual(self.client.post("/api/suppressions", json={"value": value}).status_code, 201)
        self.assertEqual(self.emails(), [])
        self.upload(("again.txt", b"a@one.example.com d@two.example.com"))
        self.assertEqual(self.emails(), [])
        self.client.delete("/api/suppressions/two.example.com")
        self.assertEqual(len(self.emails()), 3)
        self.assertEqual(self.client.post("/api/suppressions", json={"value": "nonsense"}).status_code, 422)

    def test_deleting_a_run_removes_only_what_it_alone_brought(self):
        first = self.upload(("a.txt", b"keep@x.example.com gone@x.example.com")).json()
        self.upload(("b.txt", b"keep@x.example.com"))
        self.assertEqual(self.client.delete(f"/api/runs/{first['id']}").status_code, 204)
        self.assertEqual(self.emails(), ["keep@x.example.com"])
        self.assertEqual(len(self.client.get("/api/runs").json()), 1)
        self.assertEqual(self.client.delete("/api/runs/999").status_code, 404)

    def test_export_takes_the_filters_or_a_selection_and_cannot_run_formulas(self):
        self.upload(("=cmd.txt", b"a@x.example.com b@y.example.com"))
        text = self.client.get("/api/export.csv", params={"q": "a@"}).text
        self.assertIn("a@x.example.com", text)
        self.assertNotIn("b@y.example.com", text)
        self.assertIn("'=cmd.txt", text)
        picked = self.client.get("/api/export.csv", params={"email": ["b@y.example.com"]}).text
        self.assertNotIn("a@x.example.com", picked)

    def test_file_names_cannot_leave_the_upload_folder(self):
        run = self.upload(("../../evil.txt", b"a@x.example.com")).json()
        self.assertEqual(run["files_read"], 1)
        self.assertEqual(self.contacts()["items"][0]["first_file"], "evil.txt")

    def test_too_large_and_too_many_files_are_refused(self):
        self.assertEqual(self.upload(*[(f"{i}.txt", b"x") for i in range(21)]).status_code, 413)
        run = self.upload(("big.txt", b"x" * (10 * 1024 * 1024 + 1))).json()
        self.assertEqual(run["failed"][0]["reason"], "larger than 10 MB")

    def test_other_websites_cannot_change_anything(self):
        stranger = TestClient(create_app(":memory:"))
        response = stranger.post("/api/runs", files=[("files", ("a.txt", b"a@x.example.com"))])
        self.assertEqual(response.status_code, 403)
        self.assertEqual(self.client.get("/api/contacts", headers={"Host": "evil.test"}).status_code, 400)


if __name__ == "__main__":
    unittest.main()
