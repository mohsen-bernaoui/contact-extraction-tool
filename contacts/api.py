"""The web API over the extractor. A local, single-user tool: see the two checks in create_app."""
import io
import os
import re
import tempfile
from pathlib import Path
from typing import Annotated, Literal

from fastapi import FastAPI, HTTPException, Query, Request, Response, UploadFile
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, field_validator
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .extract import EMAIL, READERS, extract, write_csv
from .store import Store

MAX_FILES = 20
SAMPLE = Path(__file__).resolve().parent.parent / "sample"
MAX_BYTES = 10 * 1024 * 1024
DOMAIN = re.compile(r"(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,24}")


class Suppression(BaseModel):
    value: str

    @field_validator("value")
    @classmethod
    def address_or_domain(cls, value):
        value = value.strip().lower()
        if len(value) > 254 or not (EMAIL.fullmatch(value) or DOMAIN.fullmatch(value)):
            raise ValueError("Enter an email address or a domain such as example.com")
        return value


def _name(upload):
    return Path((upload.filename or "").replace("\\", "/")).name[:120] or "unnamed"


def read_uploads(uploads):
    """Saves the uploads to a temporary folder, extracts, and deletes them."""
    failed, paths = [], []
    with tempfile.TemporaryDirectory() as folder:
        for number, upload in enumerate(uploads):
            name = _name(upload)
            content = upload.file.read(MAX_BYTES + 1)
            if len(content) > MAX_BYTES:
                failed.append({"file": name, "reason": "larger than 10 MB"})
            elif Path(name).suffix.lower() not in READERS:
                failed.append({"file": name, "reason": "unsupported file type"})
            else:
                path = Path(folder, str(number), name)
                path.parent.mkdir()
                path.write_bytes(content)
                paths.append(path)
        contacts, unread = extract(paths) if paths else ({}, [])
    failed += [{"file": path.name, "reason": reason[:200]} for path, reason in unread]
    return named(contacts), len(paths) - len(unread), sorted(failed, key=lambda f: f["file"])


def named(contacts):
    """Where each address was found, by file name alone."""
    return {email: sorted({Path(source).name for source in sources}) for email, sources in contacts.items()}


def create_app(database=None):
    app = FastAPI(title="Contact extraction", docs_url="/api/docs", openapi_url="/api/openapi.json")
    store = Store(database or os.environ.get("CONTACTS_DB", "contacts.duckdb"))
    hosts = os.environ.get("ALLOWED_HOSTS", "localhost,127.0.0.1,testserver").split(",")

    @app.middleware("http")
    async def same_site_only(request: Request, call_next):
        # There is no sign-in. A custom header forces a browser to ask first, and we never say yes,
        # so another website cannot upload or delete through the visitor's browser.
        if request.method not in ("GET", "HEAD") and "x-requested-with" not in request.headers:
            return JSONResponse({"detail": "Missing X-Requested-With header"}, status_code=403)
        return await call_next(request)

    # Stops a website that points its own domain name at this machine from reading the data.
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=hosts)

    @app.post("/api/runs/sample", status_code=201)
    def add_sample():
        """Reads the invented documents that ship with the app, so there is something to look at."""
        paths = sorted(SAMPLE.iterdir())
        contacts, unread = extract(paths)
        return store.add_run(named(contacts), len(paths) - len(unread), [])

    @app.post("/api/runs", status_code=201)
    def add_run(files: list[UploadFile]):
        if len(files) > MAX_FILES:
            raise HTTPException(413, f"Upload at most {MAX_FILES} files at a time")
        found, files_read, failed = read_uploads(files)
        return store.add_run(found, files_read, failed)

    @app.get("/api/runs")
    def runs():
        return store.runs()

    @app.delete("/api/runs/{run_id}", status_code=204)
    def delete_run(run_id: int):
        if not store.delete_run(run_id):
            raise HTTPException(404, "No such run")

    @app.get("/api/contacts")
    def contacts(q: str = "", domain: str = "",
                 flag: Literal["", "company", "free", "role", "repeated"] = "",
                 sort: Literal["email", "domain", "files"] = "email", order: Literal["asc", "desc"] = "asc",
                 page: Annotated[int, Query(ge=1, le=1_000_000)] = 1, size: Annotated[int, Query(ge=1, le=200)] = 25):
        filters = {"q": q, "domain": domain, "flag": flag}
        return {
            "total": store.count(**filters),
            "items": store.contacts(sort, order == "desc", size, (page - 1) * size, **filters),
        }

    @app.get("/api/domains")
    def domains():
        return store.domains()

    @app.get("/api/stats")
    def stats():
        return store.stats()

    @app.get("/api/suppressions")
    def suppressions():
        return store.suppressions()

    @app.post("/api/suppressions", status_code=201)
    def suppress(entry: Suppression):
        store.suppress(entry.value)
        return {"value": entry.value}

    @app.delete("/api/suppressions/{value}", status_code=204)
    def unsuppress(value: str):
        store.unsuppress(value)

    @app.get("/api/export.csv")
    def export(q: str = "", domain: str = "",
               flag: Literal["", "company", "free", "role", "repeated"] = "",
               email: Annotated[list[str], Query(max_length=500)] = []):
        rows = store.contacts(q=q, domain=domain, flag=flag, emails=email)
        out = io.StringIO()
        write_csv({row["email"]: [row["first_file"]] * row["files"] for row in rows}, out)
        return StreamingResponse(
            iter([out.getvalue()]), media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="contacts.csv"'})

    web = Path(os.environ.get("WEB_DIR", "web/dist/web/browser"))
    if web.is_dir():
        files = StaticFiles(directory=web, html=True)

        @app.get("/{path:path}", include_in_schema=False)
        async def page(path: str, request: Request) -> Response:
            # Unknown paths are the single-page app's own routes.
            target = path if path and (web / path).is_file() and ".." not in path else "index.html"
            return await files.get_response(target, request.scope)

    return app
