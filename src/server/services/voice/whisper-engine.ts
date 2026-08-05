import { existsSync } from "fs";
import { join } from "path";
import type { SpeechEngine, AudioParams, TranscriptionResult } from "./engine";
import { decodeOpusFramesToWav } from "./opus-decoder";
import { createLogger } from "../../utils/logger";

const log = createLogger("WhisperEngine");

/**
 * whisper.cpp speech-to-text engine.
 *
 * Expects the `whisper-cpp` binary and a GGML model file to be installed
 * on the Pi image. The connector image build should:
 *
 *   1. Cross-compile whisper.cpp for armv7/aarch64:
 *      ```
 *      cmake -B build -DWHISPER_NO_ACCELERATE=ON -DCMAKE_BUILD_TYPE=Release
 *      cmake --build build --target whisper-cli -j$(nproc)
 *      ```
 *   2. Install the binary to /usr/local/bin/whisper-cli
 *   3. Download the tiny.en model:
 *      ```
 *      curl -L -o /usr/local/share/whisper/ggml-tiny.en.bin \
 *        https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.en.bin
 *      ```
 *
 * On macOS development hosts, install via `brew install whisper-cpp` or
 * build from source. The engine gracefully degrades if the binary or
 * model is missing.
 */

const WHISPER_BIN_PATHS = [
  "/usr/local/bin/whisper-cli",
  "/usr/bin/whisper-cli",
  "/usr/local/bin/whisper",
];

const MODEL_PATHS = [
  "/usr/local/share/whisper/ggml-tiny.en.bin",
  "/usr/share/whisper/ggml-tiny.en.bin",
];

export class WhisperCppEngine implements SpeechEngine {
  readonly name = "whisper.cpp (tiny.en)";
  private whisperBin: string | null = null;
  private modelPath: string | null = null;
  private _available = false;

  get available(): boolean {
    return this._available;
  }

  async initialize(): Promise<void> {
    this.whisperBin = WHISPER_BIN_PATHS.find(existsSync) ?? null;
    this.modelPath = MODEL_PATHS.find(existsSync) ?? null;

    if (!this.whisperBin) {
      log.warn(
        `whisper-cli binary not found at ${WHISPER_BIN_PATHS.join(", ")}. ` +
        "Voice commands will be unavailable. See docs/voice-engine.md for install instructions."
      );
      return;
    }

    if (!this.modelPath) {
      log.warn(
        `whisper model not found at ${MODEL_PATHS.join(", ")}. ` +
        "Voice commands will be unavailable."
      );
      return;
    }

    this._available = true;
    log.info(`Engine ready: binary=${this.whisperBin}, model=${this.modelPath}`);
  }

  async transcribe(opusFrames: Buffer[], params: AudioParams): Promise<TranscriptionResult> {
    if (!this._available || !this.whisperBin || !this.modelPath) {
      throw new Error("whisper.cpp engine not available");
    }

    const startMs = Date.now();

    const wavPath = await decodeOpusFramesToWav(opusFrames, params);

    try {
      const result = await this.runWhisper(wavPath);
      const durationMs = Date.now() - startMs;
      log.info(`Transcription completed in ${durationMs}ms: "${result.text}"`);
      return { ...result, durationMs };
    } finally {
      try {
        const { unlink } = await import("fs/promises");
        await unlink(wavPath);
      } catch {
        // best-effort cleanup
      }
    }
  }

  private async runWhisper(wavPath: string): Promise<TranscriptionResult> {
    const args = [
      "--model", this.modelPath!,
      "--file", wavPath,
      "--language", "en",
      "--no-timestamps",
      "--threads", "2",
      "--output-txt",
    ];

    const proc = Bun.spawn([this.whisperBin!, ...args], {
      stdout: "pipe",
      stderr: "pipe",
    });

    const [stdout, stderr] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ]);

    const exitCode = await proc.exited;

    if (exitCode !== 0) {
      log.error(`whisper-cli exited ${exitCode}: ${stderr.trim()}`);
      throw new Error(`whisper-cli failed (exit ${exitCode})`);
    }

    const text = stdout
      .trim()
      .replace(/^\[.*?\]\s*/gm, "")
      .trim();

    return { text, confidence: undefined };
  }

  dispose(): void {
    this._available = false;
  }
}
