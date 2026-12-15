# Runner único da migração CS2 PRO: Lovable Cloud -> Supabase `cs2pro` (ver README.md).
FROM postgres:17-bookworm
RUN apt-get update \
 && apt-get install -y --no-install-recommends age ca-certificates curl jq \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/cs2pro-migration
COPY lib.sh migrate.sh scratch-presql.sql scratch-prepare.sql ./
RUN chmod 0755 ./*.sh
USER postgres
ENTRYPOINT ["/opt/cs2pro-migration/migrate.sh"]
