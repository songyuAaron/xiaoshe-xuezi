#!/bin/sh
# Reinstall the pinned local edge-tts runtime (Python 3.8+).
# The server reads it from server/vendor/edge-tts (PYTHONPATH), no shell is
# involved when speaking; node spawns python3 with argv arrays.
set -eu

ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
PYTHON="${PYTHON:-python3}"
TARGET="$ROOT/server/vendor/edge-tts"
EDGE_TTS_VERSION="${EDGE_TTS_VERSION:-7.4.2}"

"$PYTHON" -m pip install --disable-pip-version-check --no-compile --upgrade \
  --target "$TARGET" "edge-tts==$EDGE_TTS_VERSION"

echo "edge-tts $EDGE_TTS_VERSION installed into $TARGET"
echo "Restart the server; /api/tts/health should report engine=edge-tts."
