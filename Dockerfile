FROM node:24-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web ./
RUN npx ng build

FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 CONTACTS_DB=/data/contacts.duckdb WEB_DIR=/app/web
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY sample ./sample
COPY contacts ./contacts
COPY --from=web /web/dist/web/browser ./web
RUN useradd --system --create-home --uid 1000 app && mkdir /data && chown app /data
USER app
EXPOSE 8000
# One worker: DuckDB allows a single process to write.
CMD ["uvicorn", "contacts.server:app", "--host", "0.0.0.0", "--port", "8000"]
