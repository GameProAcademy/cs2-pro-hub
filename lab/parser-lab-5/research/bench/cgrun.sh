cd /home/claude/cs2-pro-hub
export PLAYWRIGHT_CORE=/opt/node-tools/node_modules/playwright-core/index.mjs OUT_DIR=/tmp/l5/chrome
for lim in 4096 2048; do
 for q in "accel=1&prefetch=1&preimport=1:lab" ":base"; do Q=${q%%:*}; L=${q##*:}
  LAB_QUERY="$Q" /tmp/l5/cg.sh $lim cg${lim}_$L timeout 600 node scripts/browser-official/lab/chrome-driver.mjs /tmp/l3/test60.dem cg${lim}_$L http://127.0.0.1:4181 0 2>&1 | grep -E '^\{|^CG' | cut -c1-300
 done
 /tmp/l5/cg.sh $lim cg${lim}_cs2p timeout 200 node /home/claude/research/bench/driver.mjs /tmp/l3/test60.dem worker /home/claude/research/bench/out/ticks.json cg${lim}_cs2p 2>&1 | grep -E '^\{|^CG' | cut -c1-300
done
/tmp/l5/cg.sh 1024 cg1024_cs2p timeout 200 node /home/claude/research/bench/driver.mjs /tmp/l3/test60.dem worker /home/claude/research/bench/out/ticks.json cg1024_cs2p 2>&1 | grep -E '^\{|^CG' | cut -c1-300
LAB_QUERY="accel=1&prefetch=1&preimport=1" /tmp/l5/cg.sh 1536 cg1536_lab timeout 600 node scripts/browser-official/lab/chrome-driver.mjs /tmp/l3/test60.dem cg1536_lab http://127.0.0.1:4181 0 2>&1 | grep -E '^\{|^CG' | cut -c1-300
echo ALLDONE
