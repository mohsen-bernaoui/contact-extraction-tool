import csv
import json
import re
from pathlib import Path

# Labels may not start or end with a hyphen, and the ending must be letters.
EMAIL = re.compile(
    r"(?<![\w.+-])[A-Za-z0-9][A-Za-z0-9._%+-]*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,24}(?![\w-])"
)
# Image names such as logo@2x.png look like addresses.
NOT_DOMAINS = {"png", "jpg", "jpeg", "gif", "svg", "webp", "css", "js"}
# PDF text often arrives with gaps inside an address, or a phone number glued to its front.
SPACED_AT = re.compile(r"(?<=[A-Za-z0-9])\s*@\s*(?=[A-Za-z0-9-]+\s?\.)")
SPLIT_ENDING = re.compile(r"(@[A-Za-z0-9.-]+?)(?:\s+\.\s*|\.\s+)(com|net|org|tn|fr|io)(?![\w-])")
GLUED_PHONE = re.compile(r"(?<![\w.-])\+?\d{8,}[.-]?(?=[A-Za-z][\w.-]*@)")


def repair(text):
    return SPLIT_ENDING.sub(r"\1.\2", SPACED_AT.sub("@", GLUED_PHONE.sub(" ", text)))


def find_emails(text):
    """Every address in a piece of text, lower-cased, in order of appearance."""
    found = (match.group(0).lower() for match in EMAIL.finditer(repair(text)))
    return [email for email in found if email.rsplit(".", 1)[1] not in NOT_DOMAINS]


def _pdf(path):
    from pypdf import PdfReader

    return (page.extract_text() or "" for page in PdfReader(path).pages)


def _xlsx(path):
    from openpyxl import load_workbook

    book = load_workbook(path, read_only=True, data_only=True)
    try:
        for sheet in book.worksheets:
            for row in sheet.iter_rows(values_only=True):
                yield " ".join(str(cell) for cell in row if cell is not None)
    finally:
        book.close()


def _text(path):
    yield path.read_text(encoding="utf-8-sig", errors="replace")


def _json(path):
    def strings(value):
        if isinstance(value, str):
            yield value
        elif isinstance(value, dict):
            for item in value.values():
                yield from strings(item)
        elif isinstance(value, list):
            for item in value:
                yield from strings(item)

    return strings(json.loads(path.read_text(encoding="utf-8-sig")))


READERS = {".pdf": _pdf, ".xlsx": _xlsx, ".csv": _text, ".txt": _text, ".md": _text, ".json": _json}


def files_in(paths):
    for path in map(Path, paths):
        if path.is_dir():
            yield from sorted(p for p in path.rglob("*") if p.is_file() and p.suffix.lower() in READERS)
        else:
            yield path


def extract(paths, exclude_domains=()):
    """Returns ({email: [files it appears in]}, [(file, why it could not be read)])."""
    excluded = {domain.lower() for domain in exclude_domains}
    contacts, failed = {}, []
    for path in files_in(paths):
        reader = READERS.get(path.suffix.lower())
        if reader is None:
            failed.append((path, "unsupported file type"))
            continue
        try:
            emails = [email for chunk in reader(path) for email in find_emails(chunk)]
        except Exception as error:  # one broken file must not stop the run
            failed.append((path, str(error) or type(error).__name__))
            continue
        for email in emails:
            if email.split("@")[1] in excluded:
                continue
            sources = contacts.setdefault(email, [])
            if str(path) not in sources:
                sources.append(str(path))
    return contacts, failed


def _cell(value):
    # A spreadsheet would run a cell starting with these as a formula.
    return "'" + value if value[:1] in "=+-@" else value


def write_csv(contacts, stream):
    writer = csv.writer(stream, lineterminator="\n")
    writer.writerow(["email", "domain", "files", "first_seen_in"])
    for email in sorted(contacts, key=lambda e: (e.split("@")[1], e)):
        sources = contacts[email]
        writer.writerow([_cell(email), email.split("@")[1], len(sources), _cell(Path(sources[0]).name)])
