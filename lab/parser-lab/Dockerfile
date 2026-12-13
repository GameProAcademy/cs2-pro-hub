# CS2 PRO PARSER LAB — one experimental service (API + queue + engine A + comparator + frontend).
# Build context: the REPOSITORY ROOT (Railway: root directory "/", RAILWAY_DOCKERFILE_PATH =
# lab/parser-lab/Dockerfile). Nothing here is used by the production worker image, which is
# built from services/cs2-demo-parser/Dockerfile.

# ---------- stage 1: frontend (engine B) and the contract-chain bundle
FROM node:22-bookworm-slim AS web
WORKDIR /repo
RUN echo '{"name":"parser-lab-build","private":true,"type":"module"}' > package.json \
 && npm install --no-audit --no-fund vite@8.1.5 esbuild@0.28.2 pyodide@314.0.8 zod@3.25.76
COPY src ./src
COPY services/cs2-demo-parser ./services/cs2-demo-parser
COPY scripts/browser-official/artifact ./scripts/browser-official/artifact
COPY scripts/browser-official/contractAdapter.ts ./scripts/browser-official/contractAdapter.ts
COPY lab/parser-lab ./lab/parser-lab
RUN rm -rf lab/parser-lab/frontend/dist lab/parser-lab/comparator/dist \
 && NODE_ENV=development node_modules/.bin/vite build --config lab/parser-lab/frontend/vite.config.mjs \
 && node lab/parser-lab/comparator/build.mjs

# ---------- stage 2: runtime = the exact production base image + the exact production packages
FROM docker.io/library/python:3.12-slim@sha256:191083cdf6c7bda8c76158983163ead5d5cf7b77cf3033e805bb0f5296f51b4b
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 LAB_DATA_DIR=/data TMPDIR=/data/tmp
# libstdc++ for the Node runtime that runs the comparator's contract chain (not used by engine A).
RUN apt-get update && apt-get install -y --no-install-recommends libstdc++6 \
 && rm -rf /var/lib/apt/lists/*
COPY --from=web /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
COPY lab/parser-lab/requirements.lock.txt lab/parser-lab/requirements.lock.txt
# --no-deps: the lock IS the full resolved set of the production deployment (Railway build log).
RUN pip install --no-cache-dir --no-deps -r lab/parser-lab/requirements.lock.txt
COPY src/lib/browser-official/python/cs2pro_browser_runner.py src/lib/browser-official/python/cs2pro_browser_runner.py
COPY src/lib/browser-official/browserOfficial.constants.ts src/lib/browser-official/browserOfficial.constants.ts
COPY lab/parser-lab/engine_a lab/parser-lab/engine_a
COPY lab/parser-lab/server lab/parser-lab/server
COPY lab/parser-lab/tools lab/parser-lab/tools
COPY lab/parser-lab/docker-entrypoint.sh lab/parser-lab/docker-entrypoint.sh
COPY --from=web /repo/lab/parser-lab/frontend/dist lab/parser-lab/frontend/dist
COPY --from=web /repo/lab/parser-lab/comparator/dist lab/parser-lab/comparator/dist
ARG RAILWAY_GIT_COMMIT_SHA=""
RUN python lab/parser-lab/tools/make_manifest.py --check \
 && python lab/parser-lab/tools/verify_frontend_assets.py /app lab/parser-lab/frontend/dist \
 && python -c "import json,re,sys; s=sys.argv[1]; json.dump({'commit': s if re.fullmatch(r'[0-9a-f]{40}', s) else None}, open('lab/parser-lab/BUILD_INFO.json','w'))" "$RAILWAY_GIT_COMMIT_SHA" \
 && python -c "import demoparser2, numpy, polars, pandas; print('engine A runtime ok', numpy.__version__, polars.__version__, pandas.__version__)" \
 && useradd --uid 10001 --create-home --shell /usr/sbin/nologin lab \
 && chmod +x lab/parser-lab/docker-entrypoint.sh
EXPOSE 8080
ENTRYPOINT ["/app/lab/parser-lab/docker-entrypoint.sh"]
