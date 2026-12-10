# SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
# Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
# SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md
FROM debian:bookworm-slim@sha256:734a72b3d6142a71993b4bc580ca01d8ca687f77a2c422d96a961d3376b179bc

ARG IMAGE_VERSION=texlive2022-1
LABEL org.opencontainers.image.version=${IMAGE_VERSION}
COPY packages.txt /opt/sires/packages.txt
RUN rm /etc/apt/sources.list.d/debian.sources \
    && printf 'deb [check-valid-until=no] http://snapshot.debian.org/archive/debian/20261119T000000Z bookworm main\ndeb [check-valid-until=no] http://snapshot.debian.org/archive/debian-security/20261119T000000Z bookworm-security main\n' > /etc/apt/sources.list \
    && apt-get update --error-on=any \
    && sed '/^#/d; /^$/d' /opt/sires/packages.txt | xargs apt-get install -y --no-install-recommends \
    && groupadd --gid 65532 sandbox \
    && useradd --uid 65532 --gid 65532 --home-dir /work --no-create-home sandbox \
    && mkdir /work /input \
    && printf '%s\n' "$IMAGE_VERSION" > /opt/sires/image-version \
    && dpkg-query -W > /opt/sires/packages.tsv \
    && rm -rf /var/lib/apt/lists/*

COPY texmf.cnf /etc/texmf/texmf.d/99sires.cnf
RUN update-texmf && fmtutil-sys --byfmt pdflatex && fmtutil-sys --byfmt xelatex && fc-cache -f
COPY --chmod=755 latex_build /usr/local/bin/latex_build
ENV HOME=/work TMPDIR=/work/tmp XDG_CACHE_HOME=/work/cache \
    TEXMFVAR=/work/texmf-var TEXMFCONFIG=/work/texmf-config
USER 65532:65532
WORKDIR /work
ENTRYPOINT ["latex_build"]
