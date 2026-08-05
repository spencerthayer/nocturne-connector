import type { SpeechEngine, TranscriptionResult } from "./voice/engine";
import { WhisperCppEngine } from "./voice/whisper-engine";
import { parseIntent, type VoiceIntent } from "./voice/intent-parser";
import type { SpotifyCommandDispatcher } from "./spotify-commands";
import { createLogger } from "../utils/logger";

const log = createLogger("VoiceService");

export interface VoiceServiceDelegate {
  sendVoiceEvent(topic: string, data: unknown): Promise<void>;
  broadcastToWebSocket(type: string, data: unknown): void;
}

interface RecordingSession {
  opusFrames: Buffer[];
  sampleRate: number;
  channels: number;
  frameMs: number;
  startedAt: number;
}

export class VoiceService {
  private engine: SpeechEngine;
  private commands: SpotifyCommandDispatcher;
  private delegate: VoiceServiceDelegate | null = null;
  private session: RecordingSession | null = null;
  private cancelled = false;

  constructor(commands: SpotifyCommandDispatcher) {
    this.engine = new WhisperCppEngine();
    this.commands = commands;
  }

  setDelegate(delegate: VoiceServiceDelegate): void {
    this.delegate = delegate;
  }

  async initialize(): Promise<void> {
    try {
      await this.engine.initialize();
      log.info(`Voice engine initialized: ${this.engine.name}`);
    } catch (err) {
      log.warn(`Voice engine init failed (voice commands unavailable until resolved): ${err}`);
    }
  }

  onAudioRecordingStarted(data: Record<string, unknown>): void {
    this.session = {
      opusFrames: [],
      sampleRate: (data.sampleRate as number) ?? 16000,
      channels: (data.channels as number) ?? 1,
      frameMs: (data.frameMs as number) ?? 60,
      startedAt: Date.now(),
    };
    this.cancelled = false;
    log.info("Voice recording started");
  }

  onAudioData(data: Record<string, unknown>): void {
    if (!this.session || this.cancelled) return;

    const opusB64 = data.opus as string | undefined;
    if (!opusB64) return;

    this.session.opusFrames.push(Buffer.from(opusB64, "base64"));
  }

  async onAudioRecordingStopped(data: Record<string, unknown>): Promise<void> {
    const session = this.session;
    this.session = null;

    if (this.cancelled) {
      log.info("Voice recording stopped (cancelled)");
      return;
    }

    if (!session || session.opusFrames.length === 0) {
      log.info(`Voice recording stopped: ${data.reason ?? "unknown"} (no frames)`);
      await this.emitTranscription("", true, "no_audio");
      return;
    }

    const elapsed = Date.now() - session.startedAt;
    log.info(
      `Voice recording stopped: ${data.reason ?? "unknown"}, ` +
      `${session.opusFrames.length} frames, ${elapsed}ms`
    );

    await this.emitTranscription("", false, "processing");
    await this.processRecording(session);
  }

  onCancel(): void {
    this.cancelled = true;
    this.session = null;
    log.info("Voice cancelled");
    void this.emitTranscription("", true, "cancelled");
  }

  private async processRecording(session: RecordingSession): Promise<void> {
    if (!this.engine.available) {
      log.warn("Voice engine not available; cannot transcribe");
      await this.emitTranscription("Voice commands not available", true, "engine_unavailable");
      return;
    }

    let result: TranscriptionResult;
    try {
      result = await this.engine.transcribe(session.opusFrames, {
        sampleRate: session.sampleRate,
        channels: session.channels,
        frameMs: session.frameMs,
      });
    } catch (err) {
      log.error(`Transcription failed: ${err}`);
      await this.emitTranscription("", true, "transcription_error");
      return;
    }

    const text = result.text.trim();
    if (!text) {
      log.info("Transcription returned empty text");
      await this.emitTranscription("", true, "empty");
      return;
    }

    log.info(`Transcription: "${text}" (confidence=${result.confidence?.toFixed(2) ?? "?"})`);
    await this.emitTranscription(text, false, "transcribed");

    const intent = parseIntent(text);
    log.info(`Intent: ${intent.action} ${intent.spotifyCommand ?? "(none)"}`);

    await this.executeIntent(intent, text);
  }

  private async executeIntent(intent: VoiceIntent, transcript: string): Promise<void> {
    if (intent.action === "unsupported" || intent.action === "ambiguous") {
      const reason = intent.action === "ambiguous"
        ? "I didn't understand that command"
        : `"${transcript}" is not a supported voice command`;
      await this.emitTranscription(transcript, true, intent.action);
      this.delegate?.broadcastToWebSocket("voice.intent.result", {
        transcript,
        intent: intent.action,
        success: false,
        reason,
      });
      return;
    }

    if (!intent.spotifyCommand) {
      await this.emitTranscription(transcript, true, "no_command");
      return;
    }

    try {
      const result = await this.commands.dispatch(intent.spotifyCommand, intent.params ?? {});
      log.info(`Voice command executed: ${intent.spotifyCommand}`);
      await this.emitTranscription(transcript, true, "executed");
      this.delegate?.broadcastToWebSocket("voice.intent.result", {
        transcript,
        intent: intent.action,
        spotifyCommand: intent.spotifyCommand,
        success: true,
        result,
      });
    } catch (err: any) {
      log.error(`Voice command ${intent.spotifyCommand} failed: ${err.message}`);
      await this.emitTranscription(transcript, true, "command_error");
      this.delegate?.broadcastToWebSocket("voice.intent.result", {
        transcript,
        intent: intent.action,
        spotifyCommand: intent.spotifyCommand,
        success: false,
        reason: err.message,
      });
    }
  }

  private async emitTranscription(
    transcript: string,
    isFinal: boolean,
    status: string
  ): Promise<void> {
    const payload = { transcript, is_final: isFinal, status };
    try {
      await this.delegate?.sendVoiceEvent("voice.transcription", payload);
    } catch (err) {
      log.warn(`Failed to emit voice.transcription: ${err}`);
    }
  }
}
