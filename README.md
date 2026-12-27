# Contact extraction tool

Collects the email addresses written in a folder of documents into one clean CSV.

```bash
pip install -r requirements.txt
python -m contacts path/to/folder -o contacts.csv
```

It reads PDF, Excel (`.xlsx`), CSV, JSON and text files, including subfolders.

Or build and run it as a container, with the folder mounted at `/data`:

```bash
docker build -t contacts .
docker run --rm -v "$PWD:/data" contacts /data -o /data/contacts.csv
```

```text
email,domain,files,first_seen_in
jobs@acme.example.com,acme.example.com,2,directory.pdf
```

- Repairs what PDF text does to addresses: gaps around `@` or before the ending, and phone numbers glued to the front.
- Addresses are lower-cased and listed once, with the number of files each appears in.
- A file that cannot be read is reported and skipped; the run carries on.
- `--exclude-domain example.com` leaves a domain out.
- Cells a spreadsheet would treat as formulas are neutralised.

Scanned PDFs without a text layer give no results, because there is no OCR.

Email addresses are personal data. Collect and use them only as your local law allows. To send job applications with a daily limit and an opt-out link, see [job-outreach-tracker](https://github.com/mohsen-bernaoui/job-outreach-tracker).

## Tests

```bash
python -m unittest
```
