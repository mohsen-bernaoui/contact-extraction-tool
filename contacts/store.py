"""Runs, sightings and suppressions in DuckDB. Contacts are derived from them, never stored."""
import json
import threading

import duckdb

ROLES = ("info", "contact", "hr", "rh", "jobs", "careers", "recruitment", "recrutement", "admin",
         "sales", "support", "office", "hello", "team", "marketing")
FREE = ("gmail.com", "yahoo.com", "yahoo.fr", "hotmail.com", "hotmail.fr", "outlook.com", "live.com",
        "icloud.com", "proton.me", "protonmail.com")
SORTS = {"email": "email", "domain": "domain", "files": "files"}


def _quoted(values):
    return ", ".join(f"'{v}'" for v in values)  # only the constants above


SCHEMA = f"""
CREATE SEQUENCE IF NOT EXISTS run_id;
CREATE TABLE IF NOT EXISTS runs (
    id INTEGER PRIMARY KEY DEFAULT nextval('run_id'),
    created_at TIMESTAMP DEFAULT current_timestamp,
    files_read INTEGER NOT NULL, found INTEGER NOT NULL, new INTEGER NOT NULL, failed VARCHAR NOT NULL);
CREATE TABLE IF NOT EXISTS sightings (run_id INTEGER NOT NULL, email VARCHAR NOT NULL, file VARCHAR NOT NULL);
CREATE TABLE IF NOT EXISTS suppressions (value VARCHAR PRIMARY KEY, created_at TIMESTAMP DEFAULT current_timestamp);
CREATE OR REPLACE VIEW contacts AS
    SELECT email, split_part(email, '@', 2) AS domain, count(DISTINCT file) AS files,
           arg_min(file, run_id) AS first_file,
           split_part(email, '@', 1) IN ({_quoted(ROLES)}) AS role,
           split_part(email, '@', 2) IN ({_quoted(FREE)}) AS free
    FROM sightings
    WHERE email NOT IN (SELECT value FROM suppressions)
      AND split_part(email, '@', 2) NOT IN (SELECT value FROM suppressions)
    GROUP BY email;
"""


class Store:
    def __init__(self, path):
        self._db = duckdb.connect(path)
        self._db.execute(SCHEMA)
        # DuckDB connections are not thread safe and the API serves requests from several threads.
        self._lock = threading.RLock()

    def _rows(self, sql, params=()):
        with self._lock:
            cursor = self._db.execute(sql, list(params))
            names = [column[0] for column in cursor.description]
            return [dict(zip(names, row)) for row in cursor.fetchall()]

    def add_run(self, found, files_read, failed):
        """found maps each address to the names of the files it appeared in."""
        with self._lock:
            known = {r["email"] for r in self._rows("SELECT DISTINCT email FROM sightings")}
            self._db.begin()
            try:
                run = self._rows(
                    "INSERT INTO runs (files_read, found, new, failed) VALUES (?, ?, ?, ?) RETURNING id",
                    [files_read, len(found), len(set(found) - known), json.dumps(failed)])[0]["id"]
                rows = [(run, email, file) for email, files in found.items() for file in files]
                if rows:
                    self._db.executemany("INSERT INTO sightings VALUES (?, ?, ?)", rows)
                self._db.commit()
            except Exception:
                self._db.rollback()
                raise
        return self.run(run)

    def run(self, run_id):
        return next(iter(self.runs(run_id)), None)

    def runs(self, run_id=None):
        rows = self._rows("SELECT * FROM runs WHERE ? IS NULL OR id = ? ORDER BY id DESC", [run_id, run_id])
        for row in rows:
            row["failed"] = json.loads(row["failed"])
        return rows

    def delete_run(self, run_id):
        with self._lock:
            if not self.run(run_id):
                return False
            self._db.execute("DELETE FROM sightings WHERE run_id = ?", [run_id])
            self._db.execute("DELETE FROM runs WHERE id = ?", [run_id])
        return True

    @staticmethod
    def _where(q="", domain="", flag="", emails=()):
        clauses, params = ["true"], []
        if q:
            clauses.append("contains(email, ?)")  # not LIKE: % and _ are ordinary characters here
            params.append(q.lower())
        if domain:
            clauses.append("domain = ?")
            params.append(domain.lower())
        if flag == "company":
            clauses.append("NOT free")
        elif flag in ("free", "role"):
            clauses.append(flag)
        elif flag == "repeated":
            clauses.append("files > 1")
        if emails:
            clauses.append(f"email IN ({', '.join('?' * len(emails))})")
            params.extend(e.lower() for e in emails)
        return " AND ".join(clauses), params

    def contacts(self, sort="email", descending=False, limit=None, offset=0, **filters):
        where, params = self._where(**filters)
        order = f"{SORTS[sort]} {'DESC' if descending else 'ASC'}, email"
        page = "" if limit is None else f" LIMIT {int(limit)} OFFSET {int(offset)}"
        return self._rows(f"SELECT * FROM contacts WHERE {where} ORDER BY {order}{page}", params)

    def count(self, **filters):
        where, params = self._where(**filters)
        return self._rows(f"SELECT count(*) AS n FROM contacts WHERE {where}", params)[0]["n"]

    def domains(self, limit=200):
        return self._rows("SELECT domain, count(*) AS contacts FROM contacts GROUP BY domain"
                          " ORDER BY contacts DESC, domain LIMIT ?", [limit])

    def stats(self):
        return self._rows(
            "SELECT count(*) AS contacts, count(DISTINCT domain) AS domains,"
            " count(*) FILTER (WHERE role) AS role, count(*) FILTER (WHERE free) AS free,"
            " count(*) FILTER (WHERE files > 1) AS repeated FROM contacts")[0]

    def suppressions(self):
        return self._rows("SELECT value, created_at FROM suppressions ORDER BY created_at DESC, value")

    def suppress(self, value):
        with self._lock:
            self._db.execute("INSERT OR IGNORE INTO suppressions (value) VALUES (?)", [value])

    def unsuppress(self, value):
        with self._lock:
            self._db.execute("DELETE FROM suppressions WHERE value = ?", [value.lower()])
