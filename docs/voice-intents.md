# Voice Intent Fixtures

Phrase→intent test fixtures for the local voice command system.
Each row documents an example phrase, the expected intent action,
the Spotify RPC command dispatched, and the parameters sent.

## Playback control

| Phrase | Intent | Spotify RPC | Params |
|--------|--------|-------------|--------|
| "play" | play | spotify.player.play | `{}` |
| "resume" | play | spotify.player.play | `{}` |
| "resume music" | play | spotify.player.play | `{}` |
| "unpause" | play | spotify.player.play | `{}` |
| "pause" | pause | spotify.player.pause | `{}` |
| "stop music" | pause | spotify.player.pause | `{}` |
| "next" | next | spotify.player.next | `{}` |
| "skip" | next | spotify.player.next | `{}` |
| "skip track" | next | spotify.player.next | `{}` |
| "previous" | previous | spotify.player.previous | `{}` |
| "go back" | previous | spotify.player.previous | `{}` |
| "last song" | previous | spotify.player.previous | `{}` |

## Volume

| Phrase | Intent | Spotify RPC | Params |
|--------|--------|-------------|--------|
| "volume up" | volume_up | spotify.player.volume | `{ volumeDelta: 10 }` |
| "louder" | volume_up | spotify.player.volume | `{ volumeDelta: 10 }` |
| "turn it up" | volume_up | spotify.player.volume | `{ volumeDelta: 10 }` |
| "volume down" | volume_down | spotify.player.volume | `{ volumeDelta: -10 }` |
| "quieter" | volume_down | spotify.player.volume | `{ volumeDelta: -10 }` |
| "softer" | volume_down | spotify.player.volume | `{ volumeDelta: -10 }` |
| "volume to 50" | volume_set | spotify.player.volume | `{ volumePercent: 50 }` |
| "set volume 80 percent" | volume_set | spotify.player.volume | `{ volumePercent: 80 }` |
| "mute" | volume_set | spotify.player.volume | `{ volumePercent: 0 }` |

## Shuffle

| Phrase | Intent | Spotify RPC | Params |
|--------|--------|-------------|--------|
| "shuffle on" | shuffle_on | spotify.player.shuffle | `{ state: true }` |
| "enable shuffle" | shuffle_on | spotify.player.shuffle | `{ state: true }` |
| "shuffle off" | shuffle_off | spotify.player.shuffle | `{ state: false }` |
| "disable shuffle" | shuffle_off | spotify.player.shuffle | `{ state: false }` |

## Repeat

| Phrase | Intent | Spotify RPC | Params |
|--------|--------|-------------|--------|
| "repeat track" | repeat_track | spotify.player.repeat | `{ state: "track" }` |
| "repeat this" | repeat_track | spotify.player.repeat | `{ state: "track" }` |
| "repeat song" | repeat_track | spotify.player.repeat | `{ state: "track" }` |
| "repeat all" | repeat_context | spotify.player.repeat | `{ state: "context" }` |
| "repeat on" | repeat_context | spotify.player.repeat | `{ state: "context" }` |
| "enable repeat" | repeat_context | spotify.player.repeat | `{ state: "context" }` |
| "repeat off" | repeat_off | spotify.player.repeat | `{ state: "off" }` |
| "stop repeating" | repeat_off | spotify.player.repeat | `{ state: "off" }` |

## Content search & play

| Phrase | Intent | Spotify RPC | Params |
|--------|--------|-------------|--------|
| "play song Bohemian Rhapsody" | play_track | spotify.search | `{ query: "Bohemian Rhapsody", type: "track", autoPlay: true }` |
| "play track Blinding Lights" | play_track | spotify.search | `{ query: "Blinding Lights", type: "track", autoPlay: true }` |
| "play album Abbey Road" | play_album | spotify.search | `{ query: "Abbey Road", type: "album", autoPlay: true }` |
| "play artist Radiohead" | play_artist | spotify.search | `{ query: "Radiohead", type: "artist", autoPlay: true }` |
| "play music by Taylor Swift" | play_artist | spotify.search | `{ query: "Taylor Swift", type: "artist", autoPlay: true }` |
| "play something by Daft Punk" | play_artist | spotify.search | `{ query: "Daft Punk", type: "artist", autoPlay: true }` |
| "play playlist Discover Weekly" | play_playlist | spotify.search | `{ query: "Discover Weekly", type: "playlist", autoPlay: true }` |
| "play Bohemian Rhapsody" | play_query | spotify.search | `{ query: "Bohemian Rhapsody", type: "track", autoPlay: true }` |

## Unsupported / Ambiguous

| Phrase | Intent | Spotify RPC | Params |
|--------|--------|-------------|--------|
| "what's the weather" | unsupported | — | — |
| "set a timer" | unsupported | — | — |
| "tell me a joke" | unsupported | — | — |
| "" (empty) | ambiguous | — | — |
| "um" | unsupported | — | — |

## RPC event flow

```
Daemon → Connector (audio events via MsgPack peer session):
  audio.recording.started  { sampleRate, channels, frameMs }
  audio.data               { seq, opus (base64), ts }
  audio.recording.stopped  { reason, totalFrames }

Connector → Daemon (voice result via MsgPack):
  voice.transcription      { transcript, is_final, status }

Daemon → UI (forwarded via WebSocket):
  voice.transcription      { transcript, is_final, status }

UI → Daemon → Connector (cancel via MsgPack RPC call):
  voice.cancel             {}
  audio.record.stop        {}
```
