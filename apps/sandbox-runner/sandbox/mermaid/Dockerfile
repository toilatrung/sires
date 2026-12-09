# SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
# Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
# SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md
FROM node:22-bookworm-slim@sha256:e9f565d32859f0cbfb52125eafe8be39390f24dac302dc3cdf566e8ba3ab21ee

ARG IMAGE_VERSION=mermaid11.12.0-1
LABEL org.opencontainers.image.version=${IMAGE_VERSION}
RUN mkdir -p /opt/sires /work /input
RUN rm /etc/apt/sources.list.d/debian.sources \
    && printf 'deb [check-valid-until=no] http://snapshot.debian.org/archive/debian/20261119T000000Z bookworm main\ndeb [check-valid-until=no] http://snapshot.debian.org/archive/debian-security/20261119T000000Z bookworm-security main\n' > /etc/apt/sources.list \
    && apt-get update --error-on=any \
    && apt-get install -y --no-install-recommends chromium librsvg2-bin fonts-dejavu-core fonts-noto-core \
    && groupadd --gid 65532 sandbox \
    && useradd --uid 65532 --gid 65532 --home-dir /work --no-create-home sandbox \
    && fc-cache -f \
    && printf '%s\n' "$IMAGE_VERSION" > /opt/sires/image-version \
    && dpkg-query -W > /opt/sires/packages.tsv \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /opt/sires
ENV PUPPETEER_SKIP_DOWNLOAD=true
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY --chmod=755 parse.mjs /opt/sires/parse.mjs
COPY --chmod=755 render.mjs /opt/sires/render.mjs
RUN ln -s /opt/sires/parse.mjs /usr/local/bin/mermaid_validate \
    && ln -s /opt/sires/render.mjs /usr/local/bin/mermaid_render
ENV HOME=/work TMPDIR=/work/tmp XDG_CACHE_HOME=/work/cache XDG_CONFIG_HOME=/work/config
USER 65532:65532
WORKDIR /work
ENTRYPOINT ["mermaid_render"]
