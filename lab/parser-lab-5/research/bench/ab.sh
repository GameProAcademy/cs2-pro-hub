cd /home/claude/cs2-pro-hub
export PLAYWRIGHT_CORE=/opt/node-tools/node_modules/playwright-core/index.mjs OUT_DIR=/tmp/l5/chrome
for r in 1 2 3 4 5; do
  if [ $((r%2)) = 1 ]; then A="" ; B="accel=1&prefetch=1&preimport=1"; la=base; lb=lab; else A="accel=1&prefetch=1&preimport=1"; B=""; la=lab; lb=base; fi
  LAB_QUERY="$A" timeout 900 node scripts/browser-official/lab/chrome-driver.mjs /tmp/l3/test60.dem l5_${la}_$r http://127.0.0.1:4181 0 2>&1 | grep '^{' | cut -c1-400
  LAB_QUERY="$B" timeout 900 node scripts/browser-official/lab/chrome-driver.mjs /tmp/l3/test60.dem l5_${lb}_$r http://127.0.0.1:4181 0 2>&1 | grep '^{' | cut -c1-400
  LAB_QUERY="accel=1&prefetch=0&preimport=1" timeout 900 node scripts/browser-official/lab/chrome-driver.mjs /tmp/l3/test60.dem l5_noprefetch_$r http://127.0.0.1:4181 0 2>&1 | grep '^{' | cut -c1-400
done; echo ALLDONE
