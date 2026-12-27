# Contact finder

[![CI](https://github.com/mohsen-bernaoui/contact-extraction-tool/actions/workflows/ci.yml/badge.svg)](https://github.com/mohsen-bernaoui/contact-extraction-tool/actions/workflows/ci.yml)

**Drop in your documents, get one clean contact list.** It reads PDF, Excel, CSV, JSON and text files,
repairs the addresses PDF text tends to break, and keeps everything on your own machine.

Angular 22, FastAPI, DuckDB, Python.

![The contacts table](docs/contacts.png)

## What you can do

- **Import** by drag and drop, with upload progress. A file that cannot be read is named, with the reason,
  and the others still go through.
- **Search and filter** by domain or kind: company domains, free mail, role addresses (`info@`, `jobs@`),
  seen in several files.
- **Export** everything, the filtered list, or only the rows you ticked. Cells a spreadsheet would run as
  formulas are neutralised.
- **Never list** an address or a whole domain. It stays out of old and new imports: use it when someone
  asks not to be contacted.
- **Delete an import** and everything only it brought in.

![Importing files](docs/import.png)

## Run it

```bash
docker compose up --build      # http://localhost:8097
```

On an empty app, **Try it with sample files** reads the invented documents in [`sample/`](sample). API documentation is at `/api/docs`.

The command line still works:

```bash
pip install -r requirements.txt
python -m contacts path/to/folder -o contacts.csv
```

## How it is built

| Part | Notes |
| --- | --- |
| [`contacts/extract.py`](contacts/extract.py) | Readers per format and the repair of broken addresses |
| [`contacts/store.py`](contacts/store.py) | DuckDB. Contacts are a view over what each import saw, so deleting an import just works |
| [`contacts/api.py`](contacts/api.py) | FastAPI; serves the built Angular app too, so there is one container |
| [`web/`](web) | Angular 22: zoneless standalone components, signals and `linkedSignal`, `httpResource`, signal forms, lazy routes, Vitest |

## Safety

The files you upload are read and then deleted. There is no sign-in, so the app listens only on your
machine, checks the `Host` header, and refuses changes that another website could trigger.

Email addresses are personal data: collect and use them only as your local law allows. To send job
applications with a daily limit and an opt-out link, see
[job-outreach-tracker](https://github.com/mohsen-bernaoui/job-outreach-tracker).

Scanned PDFs without a text layer give no results, because there is no OCR.

## Test

```bash
pip install -r requirements-dev.txt && python -m unittest   # extraction and API
cd web && npm ci && npx ng test --watch=false               # Angular
docker compose up -d --build && cd e2e && npm ci && npx playwright install chromium && npx playwright test
```
