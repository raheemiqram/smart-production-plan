# syntax=docker/dockerfile:1.7
# FastAPI API + Celery worker image (same image, different command).
# Targets: "dev" (hot reload, test tools) and "runtime" (slim, non-root, production).
ARG PYTHON_VERSION=3.13

FROM python:${PYTHON_VERSION}-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /app

# ---- resolve wheels once (all deps ship binary wheels: no compiler needed) --
FROM base AS builder
COPY requirements/ requirements/
# Optional corporate/proxy CA (build secret "ca_bundle"; empty by default, never stored in a layer).
RUN --mount=type=secret,id=ca_bundle,required=false \
    if [ -s /run/secrets/ca_bundle ]; then export PIP_CERT=/run/secrets/ca_bundle; fi; \
    pip wheel --wheel-dir /wheels -r requirements/base.txt

# ---- local development: deps + test tools, code bind-mounted -------------
FROM base AS dev
COPY requirements/ requirements/
RUN --mount=type=bind,from=builder,source=/wheels,target=/wheels \
    --mount=type=secret,id=ca_bundle,required=false \
    if [ -s /run/secrets/ca_bundle ]; then export PIP_CERT=/run/secrets/ca_bundle; fi; \
    pip install --no-index --find-links /wheels -r requirements/base.txt && pip install -r requirements/dev.txt
COPY . .
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--reload"]

# ---- production / staging -------------------------------------------------
FROM base AS runtime
COPY requirements/base.txt requirements/base.txt
# Wheels are bind-mounted, not copied, so they never become an image layer.
RUN --mount=type=bind,from=builder,source=/wheels,target=/wheels \
    pip install --no-index --find-links /wheels -r requirements/base.txt \
    && useradd --system --uid 10001 --home /app devplanner
COPY --chown=devplanner:devplanner alembic.ini ./
COPY --chown=devplanner:devplanner alembic/ alembic/
COPY --chown=devplanner:devplanner app/ app/
USER devplanner
EXPOSE 8000
ENV WEB_CONCURRENCY=2
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
    CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=4).status == 200 else 1)"
CMD ["sh", "-c", "exec gunicorn app.main:app -k uvicorn.workers.UvicornWorker -w ${WEB_CONCURRENCY} -b 0.0.0.0:8000 --access-logfile - --graceful-timeout 30 --timeout 120"]
