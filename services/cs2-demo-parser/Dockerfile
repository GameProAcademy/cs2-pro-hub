# CS2 demo parser worker (Railway service: cs2-demo-parser)
# Root directory: services/cs2-demo-parser
# Base image pinned by digest: the same python:3.12-slim image the R5.8.32 build (c372485e) used
# and the one Server Parser 2.0 was homologated on (Python 3.12.16). A tag alone can move.
FROM docker.io/library/python:3.12-slim@sha256:191083cdf6c7bda8c76158983163ead5d5cf7b77cf3033e805bb0f5296f51b4b

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    ENVIRONMENT=production \
    TMPDIR=/tmp/parser

WORKDIR /app

# Reproducible dependency set (Server Parser 2.0): every distribution comes from the lock, pinned and
# verified by sha256, without resolving anything else (--no-deps --require-hashes). The build then
# fails unless the installed set is EXACTLY the lock (no extra, missing or different version) and
# every pin of requirements.txt is in it. The optimized code paths in parser.py are proven only for
# these versions and turn themselves off with any other.
COPY requirements.txt requirements.lock.txt ./
RUN pip install --no-cache-dir --no-deps --require-hashes -r requirements.lock.txt \
    && pip check \
    && python -c "import re,importlib.metadata as m; n=lambda s: re.sub(r'[-_.]+','-',s).lower(); pins=lambda f: {n(a): b for a, b in re.findall(r'^([A-Za-z0-9_.-]+)(?:\[[^]]*\])?==([^\s;]+)', open(f).read(), re.M)}; lock=pins('requirements.lock.txt'); req=pins('requirements.txt'); inst={n(d.metadata['Name']): d.version for d in m.distributions()}; extra=sorted(set(inst)-set(lock)-{'pip','setuptools','wheel'}); bad=sorted(k for k, v in lock.items() if inst.get(k) != v); drift=sorted(k for k, v in req.items() if lock.get(k) != v); assert len(lock) == 30 and not (extra or bad or drift), (extra, bad, drift); print('lock verified:', len(lock), 'distributions')"

# Runtime allowlist: never place reference CLI, tests, development scripts or
# documentation in the production image. Keep this list in sync with the
# production-import and image-isolation checks in the quality gate.
COPY adapter.py app.py capability_catalog.py demo_integrity.py errors.py forensic_audit.py h3e91_execution.py hot_payload.py parser.py parser_child.py parser_isolated.py raw_artifact.py raw_evidence.py runtime_evidence.py settings.py trajectory.py worker.py ./

# Immutable build identity. The commit the image was built from is written INTO
# the image, so /version can report what was compiled instead of repeating a
# variable someone typed. Railway supplies RAILWAY_GIT_COMMIT_SHA to the build;
# CI passes BUILD_COMMIT_SHA. Anything that is not a full commit id is recorded
# as unknown, never guessed.
ARG RAILWAY_GIT_COMMIT_SHA=""
ARG BUILD_COMMIT_SHA=""
RUN python -c "import json,re,sys; a,b=sys.argv[1:3]; s=b or a; ok=bool(re.fullmatch(r'[0-9a-f]{40}', s)); json.dump({'commit': s if ok else None, 'source': ('build-arg' if b else 'railway') if ok else None}, open('BUILD_INFO.json','w'))" "$RAILWAY_GIT_COMMIT_SHA" "$BUILD_COMMIT_SHA"

# Non-root runtime: the worker only needs to read /app and write the temporary
# demo file it deletes right after parsing. UID is stable so a mounted volume
# keeps working across deployments.
RUN useradd --uid 10001 --create-home --shell /usr/sbin/nologin parser \
    && mkdir -p /tmp/parser \
    && chown -R 10001:10001 /app /tmp/parser \
    && chmod 700 /tmp/parser

USER 10001

# PARSER_REVISION must be provided by the deployment (git:<full-commit-sha>).
# There is no fallback: without it the process fails closed at startup.
EXPOSE 8080
CMD ["sh", "-c", "uvicorn app:app --host 0.0.0.0 --port ${PORT:-8080}"]
