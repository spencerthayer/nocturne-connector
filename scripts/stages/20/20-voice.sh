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
# The voice-engine.ts service probes these paths at startup. If any are
# missing, voice commands gracefully degrade (mic unlock is gated in the
# UI by MIC_REQUIRES_LOCAL_VOICE=true — that gate lives in nocturne-ui,
# not here).

# --- Known-good release URLs (update when upgrading) ---
# whisper.cpp v1.7.5 aarch64-musl static: built from source or CI artifact
WHISPER_CLI_URL="https://github.com/ggerganov/whisper.cpp/releases/download/v1.7.5/whisper-cli-aarch64-linux-musl"
# ggml-tiny.en quantized model from whisper.cpp HuggingFace mirror
WHISPER_MODEL_URL="https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.en.bin"

VOICE_DIR="$ROOTFS_PATH/usr/local/share/whisper"
VOICE_BIN="$ROOTFS_PATH/usr/local/bin/whisper-cli"
VOICE_MODEL="$VOICE_DIR/ggml-tiny.en.bin"

# opus-tools provides opusdec for Opus→WAV decoding
"$HELPERS_PATH"/chroot_exec.sh apk add opus-tools

mkdir -p "$VOICE_DIR"

# Prefer local resources bundled during development/CI build
LOCAL_RESOURCES="$CONNECTOR_PATH/resources/voice"

if [ -f "$LOCAL_RESOURCES/whisper-cli" ]; then
  install -m 755 "$LOCAL_RESOURCES/whisper-cli" "$VOICE_BIN"
  color_echo "  whisper-cli: installed from local resources" -Green
else
  curl -fL "$WHISPER_CLI_URL" -o "$VOICE_BIN"
  chmod 755 "$VOICE_BIN"
  color_echo "  whisper-cli: downloaded from release" -Green
fi

if [ -f "$LOCAL_RESOURCES/ggml-tiny.en.bin" ]; then
  install -m 644 "$LOCAL_RESOURCES/ggml-tiny.en.bin" "$VOICE_MODEL"
  color_echo "  ggml-tiny.en.bin: installed from local resources" -Green
else
  curl -fL "$WHISPER_MODEL_URL" -o "$VOICE_MODEL"
  chmod 644 "$VOICE_MODEL"
  color_echo "  ggml-tiny.en.bin: downloaded from HuggingFace" -Green
fi

# Gate: all three must exist
MISSING=""
command -v opusdec >/dev/null 2>&1 || {
  "$HELPERS_PATH"/chroot_exec.sh which opusdec >/dev/null 2>&1 || MISSING="$MISSING opusdec"
}
[ -f "$VOICE_BIN" ]   || MISSING="$MISSING whisper-cli"
[ -f "$VOICE_MODEL" ] || MISSING="$MISSING ggml-tiny.en.bin"

if [ -n "$MISSING" ]; then
  echo "ERROR: voice runtime missing:$MISSING"
  exit 1
fi

color_echo "  Voice runtime ready (whisper.cpp tiny.en + opus-tools)" -Green
