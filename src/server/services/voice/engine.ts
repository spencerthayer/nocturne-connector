/**
 * Speech-to-text engine abstraction.
 *
 * The connector ships with whisper.cpp (tiny.en) as the default engine.
 * Alternative engines (Vosk, faster-whisper, etc.) can be swapped in
 * by implementing this interface.
 *
 * Engine selection rationale — see docs/voice-engine.md for the full
 * decision record. Summary:
 *
 * - whisper.cpp tiny.en: ~75 MiB model, <300 MiB RSS on Pi 3/Zero 2 W,
 *   English-only but highest accuracy for short commands. Chosen as the
 *   default because the intent vocabulary is fixed English phrases.
 * - Vosk: smaller models available (~50 MiB), lower latency, but
 *   reduced accuracy on short utterances in informal testing.
 *
 * The acceptance budget (Gate D) requires validation on Pi Zero 2 W:
 *   p95 ≤4 s after recording stops, ≤300 MiB RSS, ≤2% idle CPU,
 *   ≤75 MiB compressed model, ≥90% intent accuracy on the fixture suite.
 *   This budget CANNOT be verified on macOS — it requires Pi hardware.
 */

export interface AudioParams {
  sampleRate: number;
  channels: number;
  frameMs: number;
}

export interface TranscriptionResult {
  text: string;
  confidence?: number;
  durationMs?: number;
}

export interface SpeechEngine {
  readonly name: string;
  readonly available: boolean;

  initialize(): Promise<void>;

  /**
   * Transcribe a sequence of Opus-encoded audio frames.
   * The engine is responsible for decoding Opus → PCM internally.
   */
  transcribe(opusFrames: Buffer[], params: AudioParams): Promise<TranscriptionResult>;

  dispose(): void;
}
