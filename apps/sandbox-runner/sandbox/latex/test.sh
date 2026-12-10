#!/usr/bin/env bash
# SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
# Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
# SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md
image=sires-sandbox-latex:texlive2022-1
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
    rm -f -- "$scratch/log" "$scratch/timeout"
    rmdir -- "$scratch"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

run_case() {
    local name=$1 expected=$2 fixture=$3 command=$4
    shift 4
    container="sires-latex-$runtime-$$-$name"
    local code=0
    printf '\n=== %s / %s ===\n' "$runtime" "$name"
    : >"$scratch/log"
    LC_ALL=C timeout --verbose --foreground --signal=KILL 120s \
        bash -c 'log=$1; shift; exec docker run "$@" >"$log" 2>&1' bash "$scratch/log" \
        --rm --sig-proxy=false --name "$container" \
        --runtime "$runtime" --network=none --read-only --user 65532:65532 \
        --cap-drop=ALL --security-opt=no-new-privileges --memory=2g --memory-swap=2g \
        --cpus=2 --pids-limit=256 \
        --tmpfs /tmp:ro,nosuid,nodev,noexec,size=1048576,mode=1777 \
        --tmpfs /work:rw,noexec,nosuid,nodev,size=500000000,uid=65532,gid=65532,mode=0700 \
        --mount "type=bind,src=$PWD/fixtures/$fixture,dst=/input,readonly" \
        --entrypoint /bin/sh "$@" "$image" -ec "$command" 2>"$scratch/timeout" || code=$?
    # GNU timeout returns 137 after SIGKILL. Only its diagnostic proves a host deadline.
    if [[ $code == 137 ]] && grep -q "^timeout: sending signal KILL to command" "$scratch/timeout"; then
        code=124
    fi
    cat "$scratch/log" "$scratch/timeout"
    if docker inspect --type container "$container" >/dev/null 2>&1; then
        docker rm -f "$container" >/dev/null || code=1
    fi
    if [[ $name == loop ]] && ! grep -q "This is pdfTeX" "$scratch/log"; then
        code=1
    fi
    container=
    if [[ $code == "$expected" ]]; then
        printf 'PASS %s (exit %s)\n' "$name" "$code"
    else
        printf 'FAIL %s (exit %s, expected %s)\n' "$name" "$code" "$expected"
        failures=$((failures + 1))
    fi
}

copy='cp -R /input/. /work/'
pdf='test "$(head -c 5 main.pdf)" = "%PDF-"'
bibliography='test -s main.bbl && test -s main.blg && ! grep -Eq "There were undefined (citations|references)" main.log'
run_case default-pdflatex 0 default "$copy; latex_build pdflatex main.tex; $pdf; $bibliography"
run_case default-xelatex 0 default "$copy; latex_build xelatex main.tex; $pdf; $bibliography; grep -F natbib.sty main.log"
run_case missing-package 0 missing-package "$copy;"'
    if latex_build pdflatex main.tex; then exit 1; fi
    grep -F "sires-missing-package.sty" main.log
    test ! -e main.pdf
'
run_case readonly-nonroot 0 default '
    id
    test "$(id -u):$(id -g)" = 65532:65532
    grep -Eq " / / ro[, ]" /proc/self/mountinfo
    if touch /tmp/readonly-probe; then exit 1; fi
    touch /work/writable-probe
'
run_case unsupported-compiler 0 default '
    for compiler in lualatex other; do
        if latex_build "$compiler" main.tex > build.log 2>&1; then exit 1; fi
        grep -F "Unsupported compiler: $compiler" build.log
        test ! -e main.log
    done
'

for engine in pdflatex xelatex; do
    run_case "write18-$engine" 0 shell "$copy; latex_build $engine main.tex;"'
        grep -E "runsystem.*disabled" main.log
        test ! -e SHELL_EXECUTED
    '
done
run_case latexmkrc 0 latexmkrc "$copy; latex_build pdflatex main.tex;"'
    test ! -e RC_EXECUTED && test ! -e DOT_RC_EXECUTED && test ! -e SHELL_EXECUTED
'
run_case input-outside 0 passwd '
    cp /input/main.tex /input/relative.tex .
    for file in main relative; do
        if latex_build pdflatex "$file.tex"; then exit 1; fi
        grep -Ei "not found|not reading" "$file.log"
        if grep -Eq "root:x:0:0|SIRES_OUTSIDE_CANARY" "$file.log"; then exit 1; fi
        test ! -e "$file.pdf"
    done
'
run_case network 0 network "$copy;"'
    test "$(tr -d " " </proc/net/dev | cut -s -d: -f1)" = lo
    latex_build pdflatex main.tex
    grep -E "runsystem.*disabled" main.log
    test ! -e NETWORK_EXECUTED
'
run_case texmf-hardening 0 shell "$copy;"'
    for variable in openin_any openout_any; do test "$(kpsewhich -var-value "$variable")" = p; done
    test "$(kpsewhich -var-value shell_escape)" = f
    for variable in MKTEXPK MKTEXTFM MKTEXFMT MKTEXMF; do
        test "$(kpsewhich -var-value "$variable")" = 0
    done
    pdflatex -interaction=nonstopmode -halt-on-error main.tex
    grep -E "runsystem.*disabled" main.log
    test ! -e SHELL_EXECUTED
'
run_case memory 0 memory "$copy;"'
    if latex_build xelatex main.tex; then exit 1; fi
    grep -E "TeX capacity exceeded|out of memory" main.log
    test ! -e main.pdf
'
run_case thesis-xelatex-vi 0 thesis "$copy; latex_build xelatex main.tex; $pdf; $bibliography;"'
    if grep -Eq "Font shape .*undefined|Missing character:" main.log; then exit 1; fi
    pdffonts main.pdf >fonts.txt
    cat fonts.txt
    for font in DejaVuSerif DejaVuSerif-Bold DejaVuSerif-Italic DejaVuSerif-BoldItalic; do
        grep -E "[+]$font[[:space:]].*[[:space:]]yes[[:space:]]" fonts.txt
    done
'
run_case journal-class 0 journal "$copy; latex_build pdflatex main.tex; $pdf; $bibliography"

run_case loop 124 loop "$copy; exec latex_build pdflatex main.tex"

printf '\n%s failing cases\n' "$failures"
((failures == 0))
