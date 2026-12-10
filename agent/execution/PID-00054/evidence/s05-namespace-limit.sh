#!/usr/bin/env bash
# SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0
set -euo pipefail
cd -- "$(dirname -- "$0")/../../../.."
fixture="$PWD/apps/sandbox-runner/sandbox/mermaid/fixtures/flowchart.mmd"
image=sires-sandbox-mermaid:mermaid11.12.0-1
template=
container=
cleanup() {
    if [[ -n $container ]]; then docker rm -f "$container" >/dev/null 2>&1 || true; fi
    if [[ -n $template ]]; then docker rm "$template" >/dev/null 2>&1 || true; fi
}
trap cleanup EXIT

# Only this container initializes the gVisor guest user namespace limit.
# Drop the initialization credentials before giving Chromium the fixture.
command=$(cat <<'SH'
set -eu
printf '0\n' >/proc/sys/user/max_user_namespaces
exec setpriv --reuid=65532 --regid=65532 --clear-groups --bounding-set=-all \
    --inh-caps=-all --ambient-caps=-all --no-new-privs /bin/sh -ec '
        test "$(id -u):$(id -g)" = 65532:65532
        test "$(cat /proc/sys/user/max_user_namespaces)" = 0
        grep -E "^Cap|^NoNewPrivs" /proc/self/status
        if grep -Eq "^Cap[^:]*:[[:space:]]*[0-9a-f]*[1-9a-f]" /proc/self/status; then exit 1; fi
        test "$(sed -n "s/^NoNewPrivs:[[:space:]]*//p" /proc/self/status)" = 1
        if unshare --user true; then exit 1; fi
        cp /input/source.mmd input.mmd
        case "$1" in
            with-flag)
                mermaid_render
                test -s output.svg
                test "$(head -c5 output.pdf)" = "%PDF-"
                echo "PASS render with --no-sandbox"
                ;;
            without-flag)
                status=0
                mermaid_render --chromium-sandbox-probe >probe.log 2>&1 || status=$?
                cat probe.log
                test "$status" = 3
                grep -Fq "Failed to launch the browser process" probe.log
                grep -Eiq "no usable sandbox|failed to move to new namespace|failed to unshare|No space left on device|operation not permitted" probe.log
                test ! -e output.pdf && test ! -e output.svg
                echo "PASS startup failure without --no-sandbox"
                ;;
        esac
    ' sh "$1"
SH
)

runsc --version
docker image inspect "$image" --format '{{.Id}}'
for mode in with-flag without-flag; do
    printf '\n=== %s: runsc / user.max_user_namespaces=0 ===\n' "$mode"
    template=$(docker create --runtime runsc --network=none --read-only --user 0:0 \
        --cap-drop=ALL --cap-add SYS_RESOURCE --cap-add SETUID --cap-add SETGID --cap-add SETPCAP \
        --security-opt=no-new-privileges --memory=2g --memory-swap=2g --cpus=2 --pids-limit=256 \
        --tmpfs /tmp:ro,nosuid,nodev,noexec,size=1048576,mode=1777 \
        --tmpfs /work:rw,noexec,nosuid,nodev,size=500000000,uid=65532,gid=65532,mode=0700 \
        --mount "type=bind,src=$fixture,dst=/input/source.mmd,readonly" \
        --entrypoint /bin/sh "$image" -ec "$command" sh "$mode")

    # Preserve Docker's masked paths and keep the other /proc/sys trees read-only.
    container=$(docker inspect "$template" | python3 -c '
import json
import sys

info = json.load(sys.stdin)[0]
host = info["HostConfig"]
host["ReadonlyPaths"].remove("/proc/sys")
host["ReadonlyPaths"].extend("/proc/sys/" + group for group in ("fs", "kernel", "net", "vm"))
payload = info["Config"]
payload["HostConfig"] = host
print(json.dumps(payload))
' | curl --unix-socket /var/run/docker.sock -fsS -X POST \
        -H 'Content-Type: application/json' --data-binary @- http://localhost/containers/create \
        | python3 -c 'import json, sys; print(json.load(sys.stdin)["Id"])')
    docker rm "$template" >/dev/null
    template=
    docker inspect --format 'runtime={{.HostConfig.Runtime}} network={{.HostConfig.NetworkMode}} readonly={{.HostConfig.ReadonlyRootfs}} readonly_paths={{json .HostConfig.ReadonlyPaths}}' "$container"
    docker start --attach "$container"
    docker rm "$container" >/dev/null
    container=
done
