# Development image mirrors the .NET and ffmpeg production toolchain.
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS base

RUN apt-get update && \
    apt-get install -y --no-install-recommends \
        ffmpeg \
        git \
        make \
    && rm -rf /var/lib/apt/lists/*

# Node 24 satisfies the client's package.json engines range.
FROM node:24-bookworm-slim AS node

FROM base
COPY --from=node /usr/local /usr/local

VOLUME /root/.nuget/packages
WORKDIR /workspace
