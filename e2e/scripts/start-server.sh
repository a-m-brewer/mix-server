#!/bin/sh
# Entrypoint of the mix-server container in docker-compose.yml: writes the e2e
# fixture tracks (sine tones, generated with the image's own ffmpeg, so no mp3 is
# tracked by git) into the /media tmpfs, then starts the API.
set -eu

tone() {
    mkdir -p "$(dirname "$1")"
    ffmpeg -nostdin -loglevel error -f lavfi -i "sine=frequency=$2:duration=60" \
        -metadata title="$3" -c:a libmp3lame -b:a 64k "$1"
}

tone "/media/E2E Album/01 Low Tone.mp3" 220 "Low Tone"
tone "/media/E2E Album/02 Mid Tone.mp3" 440 "Mid Tone"
tone "/media/E2E Album/03 High Tone.mp3" 880 "High Tone"
tone "/media/E2E Singles/Single Tone.mp3" 660 "Single Tone"

exec dotnet MixServer.dll
