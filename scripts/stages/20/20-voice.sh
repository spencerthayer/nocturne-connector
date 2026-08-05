#!/bin/sh
#
# Stage 20/20 — Local voice runtime (whisper.cpp + opus-tools)
#
# Installs the binaries and model needed for on-device speech recognition:
#   - opus-tools  → provides `opusdec` for Opus→WAV decoding
#   - whisper-cli → whisper.cpp main binary (aarch64-musl static build)
#   - ggml-tiny.en.bin → English-only tiny model (~75 MiB)
#
# Expected layout on the image:
#   /usr/local/bin/whisper-cli
#   /usr/local/share/whisper/ggml-tiny.en.bin
#   opusdec available via PATH (apk)
#
# Artifacts must be placed locally under resources/voice/ before building.
# See resources/voice/README.md — nothing is downloaded during image build.

LOCAL_RESOURCES="$CONNECTOR_PATH/resources/voice"
VOICE_DIR="$ROOTFS_PATH/usr/local/share/whisper"
VOICE_BIN="$ROOTFS_PATH/usr/local/bin/whisper-cli"
VOICE_MODEL="$VOICE_DIR/ggml-tiny.en.bin"

"$HELPERS_PATH"/chroot_exec.sh apk add opus-tools

MISSING=""
[ -f "$LOCAL_RESOURCES/whisper-cli" ] || MISSING="$MISSING whisper-cli"
[ -f "$LOCAL_RESOURCES/ggml-tiny.en.bin" ] || MISSING="$MISSING ggml-tiny.en.bin"
[ -f "$LOCAL_RESOURCES/SHA256SUMS" ] || MISSING="$MISSING SHA256SUMS"

if [ -n "$MISSING" ]; then
  echo "ERROR: missing local voice artifacts:$MISSING"
  echo "       Place aarch64-musl whisper-cli, ggml-tiny.en.bin, and SHA256SUMS"
  echo "       under resources/voice/. See resources/voice/README.md"
  exit 1
fi

(
  cd "$LOCAL_RESOURCES"
  sha256sum -c SHA256SUMS
) || {
  echo "ERROR: SHA256SUMS verification failed for resources/voice/"
  echo "       Regenerate with: cd resources/voice && sha256sum whisper-cli ggml-tiny.en.bin > SHA256SUMS"
  exit 1
}

file_info="$(file -b "$LOCAL_RESOURCES/whisper-cli")"
case "$file_info" in
  *"ELF 64-bit"*"ARM aarch64"*) ;;
  *)
    echo "ERROR: whisper-cli must be ELF 64-bit ARM aarch64 (Alpine aarch64-musl build)"
    echo "       Got: $file_info"
    echo "       See resources/voice/README.md"
    exit 1
    ;;
esac

mkdir -p "$VOICE_DIR"
install -m 755 "$LOCAL_RESOURCES/whisper-cli" "$VOICE_BIN"
install -m 644 "$LOCAL_RESOURCES/ggml-tiny.en.bin" "$VOICE_MODEL"
color_echo "  whisper-cli: installed from local resources (verified)" -Green
color_echo "  ggml-tiny.en.bin: installed from local resources (verified)" -Green

MISSING=""
"$HELPERS_PATH"/chroot_exec.sh which opusdec >/dev/null 2>&1 || MISSING="$MISSING opusdec"
[ -f "$VOICE_BIN" ]   || MISSING="$MISSING whisper-cli"
[ -f "$VOICE_MODEL" ] || MISSING="$MISSING ggml-tiny.en.bin"

if [ -n "$MISSING" ]; then
  echo "ERROR: voice runtime missing:$MISSING"
  exit 1
fi

color_echo "  Voice runtime ready (whisper.cpp tiny.en + opus-tools)" -Green
