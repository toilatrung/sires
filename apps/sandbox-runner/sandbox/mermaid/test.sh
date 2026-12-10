#!/usr/bin/env bash
# SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
# Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
# SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md
image=sires-sandbox-mermaid:mermaid11.12.0-1
set -euo pipefail
cd -- "$(dirname -- "$0")"

if [[ $# != 2 || $1 != --runtime || ! $2 =~ ^(runc|runsc)$ ]]; then
    echo "Usage: bash $0 --runtime runc|runsc" >&2
    exit 2
fi
runtime=$2
docker image inspect "$image" >/dev/null 2>&1 || docker build -t "$image" .

failures=0
container=
scratch=$(mktemp -d)
cleanup() {
    if [[ -n $container ]]; then docker rm -f "$container" >/dev/null 2>&1 || true; fi
    rm -f -- "$scratch/log" "$scratch/fail-converter"
    rmdir -- "$scratch"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

run_case() {
    local name=$1 expected=$2 fixture=$3 command=$4
    shift 4
    container="sires-mermaid-$runtime-$$-$name"
    local code=0
    printf '\n=== %s / %s ===\n' "$runtime" "$name"
    timeout --kill-after=5s 120s docker run --rm --sig-proxy=false --name "$container" \
        --runtime "$runtime" --network=none --read-only --user 65532:65532 \
        --cap-drop=ALL --security-opt=no-new-privileges --memory=2g --memory-swap=2g \
        --cpus=2 --pids-limit=256 \
        --tmpfs /tmp:ro,nosuid,nodev,noexec,size=1048576,mode=1777 \
        --tmpfs /work:rw,noexec,nosuid,nodev,size=500000000,uid=65532,gid=65532,mode=0700 \
        --mount "type=bind,src=$PWD/fixtures/$fixture,dst=/input/source.mmd,readonly" \
        --entrypoint /bin/sh "$@" "$image" -ec "$command" >"$scratch/log" 2>&1 || code=$?
    cat "$scratch/log"
    docker rm -f "$container" >/dev/null 2>&1 || true
    container=
    if [[ $code == "$expected" ]]; then
        printf 'PASS %s (exit %s)\n' "$name" "$code"
    else
        printf 'FAIL %s (exit %s, expected %s)\n' "$name" "$code" "$expected"
        failures=$((failures + 1))
    fi
}

copy='cp /input/source.mmd /work/input.mmd'
pdf='test "$(head -c 5 output.pdf)" = "%PDF-"'
run_case flowchart 0 flowchart.mmd "$copy; mermaid_validate; mermaid_render; $pdf; grep -q '<svg' output.svg"
run_case readonly-nonroot 0 flowchart.mmd '
    id
    test "$(id -u):$(id -g)" = 65532:65532
    grep -Eq " / / ro[, ]" /proc/self/mountinfo
    if touch /tmp/readonly-probe; then exit 1; fi
    test "$(tr -d " " </proc/net/dev | cut -s -d: -f1)" = lo
    touch /work/writable-probe
'
run_case external-image 0 external-image.mmd "$copy;"'
    code=0
    mermaid_render > log 2>&1 || code=$?
    cat log
    test "$code" = 3
    grep -F network_blocked log
    grep -F https://example.com/spk07-canary.png log
    test ! -e output.svg && test ! -e output.pdf && test ! -e output.png
'
run_case external-link 0 external-link.mmd "$copy; mermaid_render; $pdf;"'
    grep -oF https://example.com/spk07-link output.svg
    grep -aoF "/URI (https://example.com/spk07-link)" output.pdf
'
run_case invalid-syntax 0 invalid-syntax.mmd "$copy;"'
    for command in mermaid_validate mermaid_render; do
        code=0
        "$command" > log 2>&1 || code=$?
        cat log
        test "$code" = 2
        grep -F "\"line\":3" log
        test ! -e output.svg
    done
'
run_case html-label 0 html-label.mmd "$copy;"'
    mermaid_render
    grep -oF "&lt;b&gt;" output.svg
    if grep -Eq "<foreignObject|<b>|<script" output.svg; then exit 1; fi
'
cp fixtures/fail-converter.sh "$scratch/fail-converter"
chmod a+rx "$scratch/fail-converter"
run_case pdf-fallback-png 0 flowchart.mmd "$copy;"'
    mermaid_render > log 2>&1
    cat log
    grep -F png_fallback log
    test -s output.svg && test ! -e output.pdf
    node -e "const b=require(\"node:fs\").readFileSync(\"output.png\");
        if(b.readUInt32BE(0)!==0x89504e47 || b.toString(\"ascii\",37,41)!==\"pHYs\" ||
          b.readUInt32BE(41)!==11811 || b.readUInt32BE(45)!==11811 || b[49]!==1) process.exit(1)"
' --mount "type=bind,src=$scratch/fail-converter,dst=/usr/bin/rsvg-convert,readonly"

# EC14, H10: hai ca bỏ --no-sandbox, cờ container như mọi ca khác. Dưới runsc,
# Chromium tự dựng sandbox và báo trạng thái; dưới runc thì không dựng được,
# lệnh render lỗi trước khi có artifact.
if [[ $runtime == runsc ]]; then
    run_case chromium-sandbox-probe 0 flowchart.mmd "$copy; mermaid_render --chromium-sandbox-probe; $pdf;"'
        grep -q "<svg" output.svg
        node /input/sandbox-status.mjs > status 2>&1 || { cat status; exit 1; }
        cat status
        grep -Eq "^Layer 1 Sandbox[[:space:]]+Namespace$" status
        grep -Eq "^Seccomp-BPF sandbox[[:space:]]+Yes$" status
    ' --mount "type=bind,src=$PWD/fixtures/sandbox-status.mjs,dst=/input/sandbox-status.mjs,readonly"
else
    run_case chromium-sandbox-control 0 flowchart.mmd "$copy;"'
        code=0
        mermaid_render --chromium-sandbox-probe > log 2>&1 || code=$?
        cat log
        test "$code" = 3
        grep -F "No usable sandbox" log
        test ! -e output.svg && test ! -e output.pdf && test ! -e output.png
    '
fi

printf '\n%s failing cases\n' "$failures"
((failures == 0))
