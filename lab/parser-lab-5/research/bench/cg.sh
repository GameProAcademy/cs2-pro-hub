#!/bin/bash
# usage: cg.sh <limitMiB> <label> <cmd...>  -- runs cmd inside a v1 memory cgroup (container only)
LIM=$1; L=$2; shift 2; CG=/sys/fs/cgroup/memory/l5_$L
mkdir -p $CG; echo $((LIM*1024*1024)) > $CG/memory.limit_in_bytes; echo $((LIM*1024*1024)) > $CG/memory.memsw.limit_in_bytes 2>/dev/null
echo 0 > $CG/memory.max_usage_in_bytes 2>/dev/null
sh -c "echo \$\$ > $CG/cgroup.procs; exec \"\$@\"" _ "$@"
echo "CG $L limitMiB=$LIM maxUsageMiB=$(( $(cat $CG/memory.max_usage_in_bytes)/1048576 )) failcnt=$(cat $CG/memory.failcnt) oom=$(grep oom_kill $CG/memory.oom_control | awk '{print $2}')"
