#!/usr/bin/env bash
# SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0
set -euo pipefail

if [[ $(basename -- "$0") == docker ]]; then
    if [[ $1 != run ]]; then exec "$SIRES_S05_DOCKER" "$@"; fi

    # Both test suites use this fixed prefix. Keep the requested name so their
    # timeout cleanup can remove the container while its command is attached.
    [[ $# -ge 7 && $2 == --rm && $3 == --sig-proxy=false && $4 == --name &&
        $6 == --runtime && $7 == runsc ]]
    name=$5
    shift 5
    template=
    container=
    cleanup() {
        if [[ -n $container ]]; then "$SIRES_S05_DOCKER" rm -f "$container" >/dev/null 2>&1 || true; fi
        if [[ -n $template ]]; then "$SIRES_S05_DOCKER" rm "$template" >/dev/null 2>&1 || true; fi
    }
    trap cleanup EXIT
    template=$("$SIRES_S05_DOCKER" create "$@")
    container=$("$SIRES_S05_DOCKER" inspect "$template" | python3 -c '
import json
import sys

info = json.load(sys.stdin)[0]
host = info["HostConfig"]
config = info["Config"]
assert host["Runtime"] == "runsc" and host["NetworkMode"] == "none" and host["ReadonlyRootfs"]
assert config["User"] == "65532:65532" and config["Entrypoint"] == ["/bin/sh"]
assert {cap.upper() for cap in host["CapDrop"]} == {"ALL"} and not host["CapAdd"]
host["ReadonlyPaths"].remove("/proc/sys")
host["ReadonlyPaths"].extend("/proc/sys/" + name for name in ("fs", "kernel", "net", "vm"))
host["CapAdd"] = ["SYS_RESOURCE", "SETUID", "SETGID", "SETPCAP"]

init = r"""set -eu
echo 0 >/proc/sys/user/max_user_namespaces
exec setpriv --reuid=65532 --regid=65532 --clear-groups --bounding-set=-all \
    --inh-caps=-all --ambient-caps=-all --no-new-privs /bin/sh -ec "
    test \"\$(id -u):\$(id -g)\" = 65532:65532
    test \"\$(cat /proc/sys/user/max_user_namespaces)\" = 0
    if grep -Eq \"^Cap[^:]*:[[:space:]]*[0-9a-f]*[1-9a-f]\" /proc/self/status; then exit 1; fi
    if unshare --user true 2>/dev/null; then exit 1; fi
    echo \"namespace limit=0, uid=65532, capabilities=0\"
    exec /bin/sh \"\$@\"
" sh "$@"
"""
config["User"] = "0:0"
config["Cmd"] = ["-ec", init, "sh", *config["Cmd"]]
config["HostConfig"] = host
print(json.dumps(config))
' | curl --unix-socket /var/run/docker.sock -fsS -X POST \
        -H 'Content-Type: application/json' --data-binary @- \
        "http://localhost/containers/create?name=$name" |
        python3 -c 'import json, sys; print(json.load(sys.stdin)["Id"])')
    "$SIRES_S05_DOCKER" rm "$template" >/dev/null
    template=
    "$SIRES_S05_DOCKER" start --attach "$container"
    exit
fi

if [[ $# != 1 || ! $1 =~ ^(latex|mermaid)$ ]]; then
    echo "Usage: bash $0 latex|mermaid" >&2
    exit 2
fi

launcher=$(realpath -- "$0")
cd -- "$(dirname -- "$launcher")/../../../.."
shim=$(mktemp -d)
trap 'rm -f -- "$shim/docker"; rmdir -- "$shim"' EXIT
install -m 700 -- "$launcher" "$shim/docker"
export SIRES_S05_DOCKER="$(command -v docker)"
export PATH="$shim:$PATH"
runsc --version
printf 'Acceptance profile: user.max_user_namespaces=0 for every runsc test container\n'
bash "apps/sandbox-runner/sandbox/$1/test.sh" --runtime runsc
