// Sound effects (files in public/sounds/).
//
// Web Audio rather than <audio> elements: decoded buffers start with no
// noticeable delay, which matters when painting walls by dragging.
//
// The AudioContext is created on the first play, which always happens inside
// a click/drag handler, because browsers block audio that starts without a
// user gesture (and warn if a context is created before one).

export type Sound =
  | "agent-place"
  | "block-place"
  | "block-place-error"
  | "button-select"
  | "portal-place";
const ALL: Sound[] = ["agent-place", "block-place", "block-place-error", "button-select", "portal-place"];

let ctx: AudioContext | null = null;
const files = new Map<Sound, Promise<ArrayBuffer | null>>(); // raw bytes, fetched early
const decoded = new Map<Sound, Promise<AudioBuffer | null>>();
const playing = new Map<Sound, AudioBufferSourceNode>();

// --- mute (saved in localStorage, shared by every component) ----------------

const MUTE_KEY = "muted";
let muted: boolean | null = null; // null = not read from storage yet
const listeners = new Set<() => void>();

export function isMuted(): boolean {
  if (muted === null) {
    try {
      muted = localStorage.getItem(MUTE_KEY) === "1";
    } catch {
      muted = false;
    }
  }
  return muted;
}

export function setMuted(value: boolean) {
  muted = value;
  try {
    localStorage.setItem(MUTE_KEY, value ? "1" : "0");
  } catch {
    // storage unavailable: still muted for this page
  }
  if (value) playing.forEach((src) => src.stop()); // silence what's playing now
  listeners.forEach((l) => l());
}

/** For useSyncExternalStore: re-render when mute changes. */
export function subscribeMuted(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// --- loading ----------------------------------------------------------------

function fetchFile(name: Sound) {
  let p = files.get(name);
  if (!p) {
    p = fetch(`/sounds/${name}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .catch(() => null); // a missing sound should never break the app
    files.set(name, p);
  }
  return p;
}

/** Download the files ahead of time (no AudioContext needed yet). */
export function preloadSounds() {
  ALL.forEach(fetchFile);
}

function buffer(c: AudioContext, name: Sound) {
  let p = decoded.get(name);
  if (!p) {
    p = fetchFile(name).then((bytes) =>
      bytes ? c.decodeAudioData(bytes.slice(0)).catch(() => null) : null,
    );
    decoded.set(name, p);
  }
  return p;
}

// --- playing ----------------------------------------------------------------

type Options = {
  volume?: number; // 0..1
  rate?: number; // playback speed; also shifts pitch (0.8 = lower)
  vary?: number; // random +/- spread on rate and volume, e.g. 0.08 = +/-8%
};

/**
 * Play a sound. Each sound plays one copy at a time: playing it again cuts
 * the previous copy off, so a fast drag across many cells doesn't pile up
 * into noise.
 */
export async function playSound(name: Sound, { volume = 1, rate = 1, vary = 0 }: Options = {}) {
  if (typeof window === "undefined" || isMuted()) return;
  ctx ??= new AudioContext();
  const c = ctx;
  // resume() must run synchronously inside the gesture, before any await.
  if (c.state === "suspended") void c.resume();
  const buf = await buffer(c, name);
  if (!buf || isMuted()) return;

  // Variation: the same thud at slightly different pitch/loudness each time
  // sounds natural; identical repeats sound robotic.
  const jitter = () => 1 + (Math.random() * 2 - 1) * vary;

  playing.get(name)?.stop();
  const src = c.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = rate * jitter();
  const gain = c.createGain();
  gain.gain.value = Math.min(1, volume * jitter());
  src.connect(gain).connect(c.destination);
  src.onended = () => {
    if (playing.get(name) === src) playing.delete(name);
  };
  playing.set(name, src);
  src.start();
}
