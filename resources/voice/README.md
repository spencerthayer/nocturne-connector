# Local voice artifacts (whisper.cpp)

The connector image stage `scripts/stages/20/20-voice.sh` installs on-device speech
recognition binaries from this directory. **Nothing is downloaded during the image
build** — all three files below must exist before running stage 20.

## Required files

| File | Description |
|------|-------------|
| `whisper-cli` | whisper.cpp `main` binary, **ELF 64-bit ARM aarch64**, statically linked against **musl** (Alpine Pi image target) |
| `ggml-tiny.en.bin` | English-only tiny quantized model (~75 MiB) |
| `SHA256SUMS` | Checksums for both files (see below) |

Large binaries are gitignored. Commit this README and `.gitignore` only.

## Build whisper-cli (Alpine aarch64-musl)

Use an Alpine aarch64 environment so the binary matches the connector rootfs (musl, not glibc).

**Docker (recommended on macOS or x86_64 Linux hosts):**

```sh
docker run --rm -v "$PWD:/out" -w /src alpine:3.21 sh -ec '
  apk add --no-cache build-base cmake git
  git clone --depth 1 --branch v1.7.5 https://github.com/ggerganov/whisper.cpp.git .
  cmake -B build -DCMAKE_BUILD_TYPE=Release
  cmake --build build --config Release -j"$(nproc)"
  install -m 755 build/bin/whisper-cli /out/whisper-cli
'
mv whisper-cli resources/voice/
```

Verify before copying:

```sh
file resources/voice/whisper-cli
# Expect: ELF 64-bit LSB executable, ARM aarch64, ...
```

Reject Mach-O (macOS) or x86_64 builds — the stage script will fail the ABI check.

## Model

Download `ggml-tiny.en.bin` from the [whisper.cpp HuggingFace collection](https://huggingface.co/ggerganov/whisper.cpp/tree/main)
or copy from a whisper.cpp checkout:

```sh
curl -fL -o resources/voice/ggml-tiny.en.bin \
  https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.en.bin
```

Model fetch is a **one-time developer setup step**, not part of the image build.

## Checksums

After both artifacts are in place:

```sh
cd resources/voice
sha256sum whisper-cli ggml-tiny.en.bin > SHA256SUMS
sha256sum -c SHA256SUMS
```

Commit `SHA256SUMS` when adding or updating artifacts (do not commit the binaries).
