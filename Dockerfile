# syntax=docker/dockerfile:1
FROM node:26.13.1-bookworm-slim AS frontend
RUN npm install --global npm@12.2.3
WORKDIR /build
COPY src/frontend/package.json src/frontend/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY src/frontend/ ./
# Both clients append /api/...; browsers normalize /./api/... to /api/....
RUN VITE_API_BASE_URL=/. npm run build

FROM ghcr.io/astral-sh/uv:0.13.10 AS uv
FROM python:3.15.2-slim-bookworm AS python

FROM python AS dependencies
COPY --from=uv /uv /usr/local/bin/uv
ENV UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never UV_PYTHON=python3.15.2
WORKDIR /app
COPY pyproject.toml uv.lock README.md ./
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-dev

FROM python AS runtime
ENV PATH="/app/.venv/bin:$PATH" \
    PYTHONPATH=/app/src \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    DATABASE_URL=sqlite:////data/careerconnect.db \
    UPLOAD_DIR=/data/uploads \
    AI_MOCK_MODE=true
WORKDIR /app
RUN groupadd --gid 10001 app \
    && useradd --uid 10001 --gid 10001 --no-create-home app \
    && install -d -m 0700 -o app -g app /data /data/uploads
COPY --from=dependencies /app/.venv ./.venv
COPY --from=frontend /build/dist ./web
COPY src/backend ./src/backend
COPY deploy/app.py deploy/verify_ai.py ./deploy/
USER 10001:10001
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=4s --start-period=15s --retries=3 \
    CMD ["python", "-c", "from urllib.request import urlopen; urlopen('http://127.0.0.1:8080/healthz', timeout=3).close()"]
CMD ["uvicorn", "deploy.app:app", "--host", "0.0.0.0", "--port", "8080"]
