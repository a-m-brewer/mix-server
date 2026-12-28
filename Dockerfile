FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS base

# Optional amd64 apt mirror for CI when archive/security.ubuntu.com are down
# (e.g. http://azure.archive.ubuntu.com/ubuntu). Empty keeps the stock sources;
# arm64 uses ports.ubuntu.com and is never rewritten.
ARG APT_MIRROR=""
RUN if [ -n "$APT_MIRROR" ] && [ "$(dpkg --print-architecture)" = "amd64" ]; then \
        sed -i -E "s#http://(archive|security)\.ubuntu\.com/ubuntu/?#${APT_MIRROR%/}/#" /etc/apt/sources.list.d/ubuntu.sources; \
    fi && \
    apt-get -o Acquire::Retries=3 update && \
    apt-get -o Acquire::Retries=3 install -y ffmpeg

WORKDIR /app
EXPOSE 5225

FROM --platform=$BUILDPLATFORM mcr.microsoft.com/dotnet/sdk:10.0 AS build
ARG TARGETARCH
WORKDIR /src
COPY ["Directory.Build.props", "Directory.Build.props"]
COPY ["src/api/MixServer/MixServer.csproj", "src/api/MixServer/"]
COPY ["src/api/MixServer.Application/MixServer.Application.csproj", "src/api/MixServer.Application/"]
COPY ["src/api/MixServer.Domain/MixServer.Domain.csproj", "src/api/MixServer.Domain/"]
COPY ["src/api/MixServer.Infrastructure/MixServer.Infrastructure.csproj", "src/api/MixServer.Infrastructure/"]

RUN dotnet restore "src/api/MixServer/MixServer.csproj" -a "$TARGETARCH"

COPY ["src/api/MixServer/.", "src/api/MixServer/"]
COPY ["src/api/MixServer.Application/.", "src/api/MixServer.Application/"]
COPY ["src/api/MixServer.Domain/.", "src/api/MixServer.Domain/"]
COPY ["src/api/MixServer.Infrastructure/.", "src/api/MixServer.Infrastructure/"]

RUN dotnet build "src/api/MixServer/MixServer.csproj" -c Release -o /app/build -a "$TARGETARCH"

FROM build AS publish
RUN dotnet publish "src/api/MixServer/MixServer.csproj" -c Release -o /app/publish -a "$TARGETARCH"

# Built on the native platform: the output is static files, and npm hangs under QEMU emulation
FROM --platform=$BUILDPLATFORM node:22-alpine AS build_client

# Set the working directory
WORKDIR /usr/local/app

# Add the source code to app
COPY src/clients/mix-server-client/ /usr/local/app/

# Install all the dependencies
RUN npm install -g @angular/cli
RUN npm ci --omit=peer

# Generate the build of the application
RUN npx ng build --configuration production

FROM base AS final
WORKDIR /app
COPY --from=publish /app/publish .
COPY --from=build_client /usr/local/app/dist/mix-server-client/browser ./wwwroot
ENTRYPOINT ["dotnet", "MixServer.dll"]
