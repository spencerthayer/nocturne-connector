/**
 * Voice intent parser — maps transcribed text to Spotify commands.
 *
 * This is a deterministic pattern-matching parser, not a ML model.
 * The supported intent vocabulary is documented in docs/voice-intents.md
 * alongside the phrase→intent test fixtures.
 */

export interface VoiceIntent {
  action: string;
  spotifyCommand?: string;
  params?: Record<string, unknown>;
  confidence: number;
}

type IntentRule = {
  patterns: RegExp[];
  action: string;
  spotifyCommand?: string;
  params?: Record<string, unknown> | ((match: RegExpMatchArray) => Record<string, unknown>);
};

const INTENT_RULES: IntentRule[] = [
  // --- Playback control ---
  {
    patterns: [
      /^(?:play|resume|start|continue|unpause)\s*(?:music|song|playback)?$/i,
    ],
    action: "play",
    spotifyCommand: "spotify.player.play",
    params: {},
  },
  {
    patterns: [/^pause\s*(?:music|song|playback)?$/i, /^stop\s*(?:music|song|playback)?$/i],
    action: "pause",
    spotifyCommand: "spotify.player.pause",
  },
  {
    patterns: [
      /^(?:next|skip)\s*(?:track|song)?$/i,
      /^skip\s*(?:this|it)?$/i,
    ],
    action: "next",
    spotifyCommand: "spotify.player.next",
    params: {},
  },
  {
    patterns: [
      /^(?:previous|prev|back|go back)\s*(?:track|song)?$/i,
      /^(?:last|prior)\s+(?:track|song)$/i,
    ],
    action: "previous",
    spotifyCommand: "spotify.player.previous",
  },

  // --- Volume ---
  {
    patterns: [/^volume\s+up$/i, /^(?:turn|crank|bump)\s+(?:it\s+)?up$/i, /^louder$/i],
    action: "volume_up",
    spotifyCommand: "spotify.player.volume",
    params: { volumeDelta: 10 },
  },
  {
    patterns: [/^volume\s+down$/i, /^(?:turn|bring)\s+(?:it\s+)?down$/i, /^quieter$/i, /^softer$/i],
    action: "volume_down",
    spotifyCommand: "spotify.player.volume",
    params: { volumeDelta: -10 },
  },
  {
    patterns: [/^(?:set\s+)?volume\s+(?:to\s+)?(\d{1,3})\s*(?:percent)?$/i],
    action: "volume_set",
    spotifyCommand: "spotify.player.volume",
    params: (m) => ({ volumePercent: Math.min(100, Math.max(0, parseInt(m[1], 10))) }),
  },
  {
    patterns: [/^mute$/i],
    action: "volume_set",
    spotifyCommand: "spotify.player.volume",
    params: { volumePercent: 0 },
  },

  // --- Shuffle ---
  {
    patterns: [/^shuffle\s+on$/i, /^(?:turn|enable)\s+shuffle$/i],
    action: "shuffle_on",
    spotifyCommand: "spotify.player.shuffle",
    params: { state: true },
  },
  {
    patterns: [/^shuffle\s+off$/i, /^(?:turn\s+off|disable)\s+shuffle$/i],
    action: "shuffle_off",
    spotifyCommand: "spotify.player.shuffle",
    params: { state: false },
  },

  // --- Repeat ---
  {
    patterns: [/^repeat\s+(?:track|song|one|this)$/i],
    action: "repeat_track",
    spotifyCommand: "spotify.player.repeat",
    params: { state: "track" },
  },
  {
    patterns: [/^repeat\s+(?:all|on|playlist|album|context)$/i, /^(?:turn|enable)\s+repeat$/i],
    action: "repeat_context",
    spotifyCommand: "spotify.player.repeat",
    params: { state: "context" },
  },
  {
    patterns: [/^repeat\s+off$/i, /^(?:turn\s+off|disable|stop)\s+repeat(?:ing)?$/i],
    action: "repeat_off",
    spotifyCommand: "spotify.player.repeat",
    params: { state: "off" },
  },

  // --- Content search / play ---
  {
    patterns: [
      /^play\s+(?:the\s+)?song\s+(.+)$/i,
      /^play\s+(?:the\s+)?track\s+(.+)$/i,
    ],
    action: "play_track",
    spotifyCommand: "spotify.search",
    params: (m) => ({ query: m[1].trim(), type: "track", autoPlay: true }),
  },
  {
    patterns: [
      /^play\s+(?:the\s+)?album\s+(.+)$/i,
    ],
    action: "play_album",
    spotifyCommand: "spotify.search",
    params: (m) => ({ query: m[1].trim(), type: "album", autoPlay: true }),
  },
  {
    patterns: [
      /^play\s+(?:some\s+)?(?:music\s+by|something\s+by|songs?\s+by|artist)\s+(.+)$/i,
      /^play\s+(?:the\s+)?artist\s+(.+)$/i,
    ],
    action: "play_artist",
    spotifyCommand: "spotify.search",
    params: (m) => ({ query: m[1].trim(), type: "artist", autoPlay: true }),
  },
  {
    patterns: [
      /^play\s+(?:the\s+)?playlist\s+(.+)$/i,
      /^play\s+(?:my\s+)?playlist\s+(.+)$/i,
    ],
    action: "play_playlist",
    spotifyCommand: "spotify.search",
    params: (m) => ({ query: m[1].trim(), type: "playlist", autoPlay: true }),
  },
  {
    patterns: [/^play\s+(.+)$/i],
    action: "play_query",
    spotifyCommand: "spotify.search",
    params: (m) => ({ query: m[1].trim(), type: "track", autoPlay: true }),
  },
];

export function parseIntent(text: string): VoiceIntent {
  const normalized = text
    .replace(/[^\w\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!normalized) {
    return { action: "ambiguous", confidence: 0 };
  }

  for (const rule of INTENT_RULES) {
    for (const pattern of rule.patterns) {
      const match = normalized.match(pattern);
      if (match) {
        const params = typeof rule.params === "function"
          ? rule.params(match)
          : rule.params;
        return {
          action: rule.action,
          spotifyCommand: rule.spotifyCommand,
          params,
          confidence: 1.0,
        };
      }
    }
  }

  return { action: "unsupported", confidence: 0 };
}

export function getSupportedIntents(): string[] {
  return [...new Set(INTENT_RULES.map((r) => r.action))];
}
