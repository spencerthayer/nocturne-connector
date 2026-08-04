# Voice Engine Selection

## Decision

**Default engine: whisper.cpp with ggml-tiny.en model.**

## Rationale

The intent vocabulary is a fixed set of English voice commands for Spotify
control. An English-only model optimized for short utterances provides the
best accuracy/size tradeoff for this use case.

### Candidates evaluated

| Engine | Model | Compressed size | Notes |
|--------|-------|----------------|-------|
| whisper.cpp | ggml-tiny.en | ~39 MiB | English-only; highest accuracy for short commands |
| whisper.cpp | ggml-base.en | ~142 MiB | Exceeds 75 MiB budget |
| Vosk | vosk-model-small-en-us-0.15 | ~40 MiB | Lower accuracy on informal short phrases |
| faster-whisper | tiny.en | ~39 MiB | Requires Python runtime; not viable on Alpine |

### Acceptance budget (Gate D — requires Pi hardware)

These thresholds must be validated on Pi Zero 2 W and Pi 3 before claiming
Gate D. **This budget CANNOT be verified on the macOS development host.**

| Metric | Threshold | Verified? |
|--------|-----------|-----------|
| p95 latency (Pi Zero 2 W / Pi 3) | ≤ 4 s after recording stops | **BLOCKED — needs Pi** |
| p95 latency (Pi 4 / Pi 5) | ≤ 2 s after recording stops | **BLOCKED — needs Pi** |
| Peak RSS | ≤ 300 MiB | **BLOCKED — needs Pi** |
| Idle CPU | ≤ 2% | **BLOCKED — needs Pi** |
| Compressed model size | ≤ 75 MiB | ~39 MiB (pass) |
| Intent accuracy (fixture suite) | ≥ 90% | **BLOCKED — needs Pi + STT output** |

### Packaging for the connector image

1. Cross-compile `whisper.cpp` for armv7 (Car Thing) or aarch64 (Pi):
   ```bash
   cmake -B build -DWHISPER_NO_ACCELERATE=ON -DCMAKE_BUILD_TYPE=Release
   cmake --build build --target whisper-cli -j$(nproc)
   install -m 755 build/bin/whisper-cli /usr/local/bin/
   ```

2. Download the tiny.en GGML model:
   ```bash
   mkdir -p /usr/local/share/whisper
   curl -L -o /usr/local/share/whisper/ggml-tiny.en.bin \
     https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.en.bin
   ```

3. Install opus-tools for Opus→WAV decoding:
   ```bash
   apk add opus-tools
   ```

4. The voice service degrades gracefully if the binary or model is missing.
   Voice commands will be unavailable but the rest of the system operates
   normally.

## Engine interface

The `SpeechEngine` interface (`src/server/services/voice/engine.ts`) allows
alternative engines to be swapped in without changing the voice service or
intent parser. Implement:

- `initialize()` — probe for the binary/model and set `available`
- `transcribe(opusFrames, params)` — decode Opus + run STT
- `dispose()` — release resources

The Ogg/Opus container construction and opusdec pipeline are in
`opus-decoder.ts` and are engine-independent.
