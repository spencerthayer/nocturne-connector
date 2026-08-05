import { tmpdir } from "os";
import { join } from "path";
import { randomUUID } from "crypto";
import { writeFileSync, unlinkSync } from "fs";
import type { AudioParams } from "./engine";
import { createLogger } from "../../utils/logger";

const log = createLogger("OpusDecoder");

/**
 * Decode a sequence of Opus frames to a WAV file on disk.
 *
 * Uses `opusdec` (from the opus-tools package) to convert Opus → WAV.
 * The connector image should include `opus-tools` (`apk add opus-tools`).
 *
 * Falls back to writing raw Opus and letting whisper.cpp handle it if
 * opusdec is not available (whisper.cpp can read Ogg/Opus directly
 * when compiled with ffmpeg support).
 */
export async function decodeOpusFramesToWav(
  opusFrames: Buffer[],
  params: AudioParams
): Promise<string> {
  const tmpBase = join(tmpdir(), `nocturne-voice-${randomUUID()}`);
  const rawOpusPath = `${tmpBase}.opus`;
  const wavPath = `${tmpBase}.wav`;

  const oggOpus = buildOggOpusStream(opusFrames, params);
  writeFileSync(rawOpusPath, oggOpus);

  try {
    const proc = Bun.spawn(["opusdec", "--rate", String(params.sampleRate), rawOpusPath, wavPath], {
      stdout: "pipe",
      stderr: "pipe",
    });

    const stderr = await new Response(proc.stderr).text();
    const exitCode = await proc.exited;

    if (exitCode !== 0) {
      log.warn(`opusdec failed (exit ${exitCode}): ${stderr.trim()}`);
      log.info("Falling back to raw file for whisper.cpp (requires ffmpeg support)");
      return rawOpusPath;
    }

    try {
      unlinkSync(rawOpusPath);
    } catch {
      // best-effort
    }

    return wavPath;
  } catch (err) {
    log.warn(`opusdec not available: ${err}`);
    return rawOpusPath;
  }
}

/**
 * Build a minimal Ogg/Opus stream from raw Opus frames.
 * This produces a valid Ogg container so opusdec can process it.
 */
function buildOggOpusStream(frames: Buffer[], params: AudioParams): Buffer {
  const pages: Buffer[] = [];
  let granulePos = 0n;
  const serialNo = (Math.random() * 0xffffffff) >>> 0;
  let pageSeqNo = 0;

  const opusHead = buildOpusHead(params.channels, params.sampleRate);
  pages.push(buildOggPage(opusHead, serialNo, pageSeqNo++, 0n, 0x02));

  const opusTags = buildOpusTags();
  pages.push(buildOggPage(opusTags, serialNo, pageSeqNo++, 0n, 0x00));

  const samplesPerFrame = BigInt(Math.floor(params.sampleRate * params.frameMs / 1000));

  for (let i = 0; i < frames.length; i++) {
    granulePos += samplesPerFrame;
    const isLast = i === frames.length - 1;
    const flags = isLast ? 0x04 : 0x00;
    pages.push(buildOggPage(frames[i], serialNo, pageSeqNo++, granulePos, flags));
  }

  return Buffer.concat(pages);
}

function buildOpusHead(channels: number, sampleRate: number): Buffer {
  const buf = Buffer.alloc(19);
  buf.write("OpusHead", 0, "ascii");
  buf.writeUInt8(1, 8);              // version
  buf.writeUInt8(channels, 9);       // channel count
  buf.writeUInt16LE(0, 10);          // pre-skip
  buf.writeUInt32LE(sampleRate, 12); // input sample rate
  buf.writeInt16LE(0, 16);           // output gain
  buf.writeUInt8(0, 18);             // channel mapping family
  return buf;
}

function buildOpusTags(): Buffer {
  const vendor = "nocturne-connector";
  const buf = Buffer.alloc(8 + 4 + vendor.length + 4);
  let offset = 0;
  buf.write("OpusTags", offset, "ascii"); offset += 8;
  buf.writeUInt32LE(vendor.length, offset); offset += 4;
  buf.write(vendor, offset, "ascii"); offset += vendor.length;
  buf.writeUInt32LE(0, offset); // no user comments
  return buf;
}

function buildOggPage(
  data: Buffer,
  serialNo: number,
  pageSeqNo: number,
  granulePos: bigint,
  flags: number
): Buffer {
  const numSegments = Math.max(1, Math.ceil(data.length / 255));
  const headerSize = 27 + numSegments;
  const page = Buffer.alloc(headerSize + data.length);

  let offset = 0;
  page.write("OggS", offset, "ascii"); offset += 4;
  page.writeUInt8(0, offset); offset += 1;    // version
  page.writeUInt8(flags, offset); offset += 1; // header type
  page.writeBigUInt64LE(granulePos, offset); offset += 8;
  page.writeUInt32LE(serialNo, offset); offset += 4;
  page.writeUInt32LE(pageSeqNo, offset); offset += 4;
  page.writeUInt32LE(0, offset); offset += 4; // CRC placeholder
  page.writeUInt8(numSegments, offset); offset += 1;

  let remaining = data.length;
  for (let i = 0; i < numSegments; i++) {
    const segSize = Math.min(remaining, 255);
    page.writeUInt8(segSize, offset); offset += 1;
    remaining -= segSize;
  }

  data.copy(page, offset);

  const crc = oggCrc32(page);
  page.writeUInt32LE(crc, 22);

  return page;
}

function oggCrc32(data: Buffer): number {
  const CRC_LOOKUP = getOggCrcTable();
  let crc = 0;
  for (let i = 0; i < data.length; i++) {
    crc = ((crc << 8) ^ CRC_LOOKUP[((crc >>> 24) ^ data[i]) & 0xff]) >>> 0;
  }
  return crc;
}

let _crcTable: Uint32Array | null = null;
function getOggCrcTable(): Uint32Array {
  if (_crcTable) return _crcTable;
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let r = i << 24;
    for (let j = 0; j < 8; j++) {
      r = (r & 0x80000000) ? ((r << 1) ^ 0x04c11db7) >>> 0 : (r << 1) >>> 0;
    }
    table[i] = r;
  }
  _crcTable = table;
  return table;
}
