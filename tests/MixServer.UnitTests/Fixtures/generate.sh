#!/usr/bin/env bash
# Regenerates the mp3 fixtures used by the tag-writing tests.
#
# Both files are ~1 second, mono, 32 kbps sine tones synthesised by ffmpeg's
# lavfi "sine" source, so they contain no third-party audio. Metadata and
# encoder fingerprints are stripped (-map_metadata -1, -fflags +bitexact,
# -flags:a +bitexact) so reruns with the same ffmpeg produce the same bytes.
#
#   plain.mp3  - no ID3 tags at all and no Xing header, so the first save has
#                to create the ID3v2 tag.
#   tagged.mp3 - ID3v2 title "Fixture Title" and artist "Fixture Artist".
#
# Requires ffmpeg built with libmp3lame. The committed files are what the tests
# use; tests never run ffmpeg.
set -euo pipefail

cd "$(dirname "$0")"

common=(
    -hide_banner -loglevel error -y
    -f lavfi -i "sine=frequency=440:sample_rate=22050:duration=1"
    -map_metadata -1 -fflags +bitexact -flags:a +bitexact
    -ac 1 -c:a libmp3lame -b:a 32k
)

ffmpeg "${common[@]}" -id3v2_version 0 -write_xing 0 plain.mp3

ffmpeg "${common[@]}" -id3v2_version 3 -write_xing 0 \
    -metadata title="Fixture Title" -metadata artist="Fixture Artist" \
    tagged.mp3
