# CS2 PRO Backup & Recovery 1.0 — action A5, Railway isolated recovery drill (temporary branch only).
# Build context: repository root at the backup commit restored from br1-20261211-4f7466ec.
# NOT the production Dockerfile and never deployed to the production service.
FROM docker.io/library/python:3.12-slim@sha256:191083cdf6c7bda8c76158983163ead5d5cf7b77cf3033e805bb0f5296f51b4b

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    ENVIRONMENT=production \
    TMPDIR=/tmp/parser

WORKDIR /app

# Dependencies: exactly the backed-up lock; every wheel must match the backup's sha256.
COPY tools/backup-recovery/railway-drill/requirements.lock.txt /drill/requirements.lock.txt
RUN pip install --no-cache-dir --no-deps --require-hashes -r /drill/requirements.lock.txt && pip check

COPY services/cs2-demo-parser/requirements.txt ./
COPY services/cs2-demo-parser/adapter.py services/cs2-demo-parser/app.py services/cs2-demo-parser/capability_catalog.py services/cs2-demo-parser/demo_integrity.py services/cs2-demo-parser/errors.py services/cs2-demo-parser/forensic_audit.py services/cs2-demo-parser/h3e91_execution.py services/cs2-demo-parser/hot_payload.py services/cs2-demo-parser/parser.py services/cs2-demo-parser/parser_child.py services/cs2-demo-parser/parser_isolated.py services/cs2-demo-parser/raw_artifact.py services/cs2-demo-parser/raw_evidence.py services/cs2-demo-parser/runtime_evidence.py services/cs2-demo-parser/settings.py services/cs2-demo-parser/trajectory.py services/cs2-demo-parser/worker.py ./

# Build identity = the BACKUP commit (not the drill branch commit Railway would supply).
ARG BUILD_COMMIT_SHA=4f7466ec448ed5736ca337224890cd56aae10b85
RUN python -c "import json,re,sys; s=sys.argv[1]; ok=bool(re.fullmatch(r'[0-9a-f]{40}', s)); json.dump({'commit': s if ok else None, 'source': 'build-arg' if ok else None}, open('BUILD_INFO.json','w'))" "$BUILD_COMMIT_SHA"

COPY tools/backup-recovery/railway-drill/selfcheck.py tools/backup-recovery/railway-drill/code-manifest.json tools/backup-recovery/railway-drill/backup-manifest.json /drill/

RUN useradd --uid 10001 --create-home --shell /usr/sbin/nologin parser \
    && mkdir -p /tmp/parser \
    && chown -R 10001:10001 /app /tmp/parser \
    && chmod 700 /tmp/parser

USER 10001
EXPOSE 8080
# The self-check starts the worker exactly as production does (uvicorn app:app on $PORT) with a
# random token generated inside the container, validates it, logs one result line, keeps serving.
CMD ["python", "/drill/selfcheck.py"]
