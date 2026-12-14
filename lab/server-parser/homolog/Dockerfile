# CS2 PRO Server Parser Lab 1.1 — temporary homologation image (Railway service `parser-homolog`).
# LAB ONLY: never the production Dockerfile, never deployed to `cs2-demo-parser`.
# Build context: repository root.
#
# Reproducible dependency set:
# - the base image is pinned by digest (the same digest as the production build, PR #619);
# - every package comes from the 30-package production lock, each with its sha256, installed
#   with --no-deps --require-hashes, and `pip check` must pass.
FROM docker.io/library/python:3.12-slim@sha256:191083cdf6c7bda8c76158983163ead5d5cf7b77cf3033e805bb0f5296f51b4b

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    ENVIRONMENT=production \
    TMPDIR=/tmp/parser \
    HOMOLOG_DATA_DIR=/data

WORKDIR /lab

COPY lab/server-parser/homolog/requirements.lock.txt /lab/server-parser/homolog/requirements.lock.txt
RUN pip install --no-cache-dir --no-deps --require-hashes -r /lab/server-parser/homolog/requirements.lock.txt \
    && pip check

# Only the two lab engines, the measuring tools and the harness. Nothing from services/ or the app.
COPY lab/server-parser/engine_a /lab/server-parser/engine_a
COPY lab/server-parser/engine_b /lab/server-parser/engine_b
COPY lab/server-parser/tools /lab/server-parser/tools
COPY lab/server-parser/homolog/server.py /lab/server-parser/homolog/server.py

RUN mkdir -p /tmp/parser && python -c "import demoparser2, pandas, numpy; print(pandas.__version__, numpy.__version__)"

# Runs as root: the Railway volume mounted at /data is owned by root. The container holds no
# credential of the platform; the only secret is HOMOLOG_TOKEN for its own endpoints.
CMD ["python", "/lab/server-parser/homolog/server.py"]
