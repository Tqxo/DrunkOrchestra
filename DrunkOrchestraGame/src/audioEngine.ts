import * as Tone from "tone";
import { Midi, type MidiJSON } from "@tonejs/midi";

// --- Song & Part Configuration --------------------------------------------------
// Every MIDI file at tracks/<song_folder>/<part>.mid is one part of that song.
const midiUrls = import.meta.glob("./tracks/*/*.mid", {
  eager: true,
  query: "?url",
  import: "default",
}) as Record<string, string>;

export const PART_ORDER = ["brass", "strings", "woodwinds", "piano", "percussion"] as const;
export type PartId = (typeof PART_ORDER)[number];

export interface SongInfo {
  id: string;
  title: string;
  /** Parts this song has MIDI for. Some songs have no piano, for example. */
  parts: PartId[];
}

// Display names for the song folders. Anything not listed falls back to a
// title-cased version of the folder name.
const SONG_TITLES: Record<string, string> = {
  choral_fantasy: "Choral Fantasy",
  howls_moving_castle: "Howl's Moving Castle",
  flight_of_the_bumblebee: "Flight of the Bumblebee",
  swan_lake: "Swan Lake",
  symphony_no_5: "Symphony No. 5",
};

function titleFromId(id: string): string {
  return (
    SONG_TITLES[id] ??
    id
      .split(/[_\s-]+/)
      .filter(Boolean)
      .map((w) => w[0].toUpperCase() + w.slice(1))
      .join(" ")
  );
}

/** songId -> (partId -> MIDI url) */
const songUrls = new Map<string, Map<string, string>>();
for (const [path, url] of Object.entries(midiUrls)) {
  const match = path.match(/^\.\/tracks\/([^/]+)\/([^/]+)\.mid$/);
  if (!match) continue;
  const [, songId, partId] = match;
  if (!songUrls.has(songId)) songUrls.set(songId, new Map());
  songUrls.get(songId)!.set(partId, url);
}

/** Every playable song, sorted by title. */
export const SONGS: SongInfo[] = [...songUrls.entries()]
  .map(([id, parts]) => ({
    id,
    title: titleFromId(id),
    parts: PART_ORDER.filter((p) => parts.has(p)),
  }))
  .filter((song) => song.parts.length > 0)
  .sort((a, b) => a.title.localeCompare(b.title));

// --- Scheduler ------------------------------------------------------------------
const LOOKAHEAD = 0.12;
const TICK_MS = 25;

// --- Simulation: tempo, pitch, and volume drift ---------------------------------
const SIM_RETARGET_MIN = 2;
const SIM_RETARGET_MAX = 5;
const SIM_SMOOTHING = 1.2;
const SIM_PITCH_RETARGET_MIN = 1.5;
const SIM_PITCH_RETARGET_MAX = 4;
const SIM_PITCH_SMOOTHING = 0.8;
const SIM_VOLUME_SMOOTHING = 0.9;

// Tweak how often random issues appear (lower = faster)
export const DRIFT_INTERVAL_MIN = 0.3; // Min seconds between random section drifts (lower = faster)
export const DRIFT_INTERVAL_MAX = 0.8; // Max seconds between random section drifts (lower = faster)
export const INITIAL_DRIFT_DELAY = 0.2; // Seconds after playback starts before first drift
export const MAX_CONCURRENT_ISSUES = 5;

// Tweak how strong pitch, tempo, and volume drifts are
export const DRIFT_STRENGTH = {
  pitchCentsMin: 200,
  pitchCentsMax: 400,
  tempoDeltaMin: 0.4, // e.g. 0.4 -> 60% or 140% speed
  tempoDeltaMax: 0.7, // e.g. 0.7 -> 30% or 170% speed
  volumeQuietMinDb: -15,
  volumeQuietMaxDb: -10,
  volumeLoudMinDb: 6,
  volumeLoudMaxDb: 8,
};

export type DriftParameter = "pitch" | "tempo" | "volume";

export interface FixResult {
  param: DriftParameter;
  direction: "high" | "low";
}

const MIN_PERCENT = 6.25;

// --- Humanize -------------------------------------------------------------------
const HUMAN_TIME_JITTER = 0.012;
const HUMAN_VELOCITY_JITTER = 0.12;
const HUMAN_DURATION_JITTER = 0.05;
const HUMAN_WANDER_TAU = 1.5;
const HUMAN_TIME_WANDER = 0.006;
const HUMAN_PITCH_WANDER = 4;

// --- Expressive performance -----------------------------------------------------
const PHRASE_PERIOD = 16;
const PHRASE_RUBATO = 0.025;
const VELOCITY_CURVE = 1.5;
const CHORD_WINDOW = 0.02;
const SOFT_QUANTISE = 0.5;

// --- Sampler definitions --------------------------------------------------------
interface SamplerConfig {
  instrument: string;
  label: string;
  urls: Record<string, string>;
  trimDb: number;
  swell: number;
  strum: number;
}

const PART_SAMPLER_CONFIGS: Record<string, SamplerConfig> = {
  brass: {
    instrument: "trumpet",
    label: "Brass",
    urls: {
      A3: "A3.mp3",
      A5: "A5.mp3",
      "A#4": "As4.mp3",
      C4: "C4.mp3",
      C6: "C6.mp3",
      D5: "D5.mp3",
      "D#4": "Ds4.mp3",
      F3: "F3.mp3",
      F4: "F4.mp3",
      F5: "F5.mp3",
      G4: "G4.mp3",
    },
    trimDb: -4,
    swell: 0.07,
    strum: 0.006,
  },
  strings: {
    instrument: "violin",
    label: "Strings",
    urls: {
      A3: "A3.mp3",
      A4: "A4.mp3",
      A5: "A5.mp3",
      A6: "A6.mp3",
      C4: "C4.mp3",
      C5: "C5.mp3",
      C6: "C6.mp3",
      C7: "C7.mp3",
      E4: "E4.mp3",
      E5: "E5.mp3",
      E6: "E6.mp3",
      G3: "G3.mp3",
      G4: "G4.mp3",
      G5: "G5.mp3",
      G6: "G6.mp3",
    },
    trimDb: -3,
    swell: 0.18,
    strum: 0.012,
  },
  woodwinds: {
    instrument: "flute",
    label: "Woodwinds",
    urls: {
      A4: "A4.mp3",
      A5: "A5.mp3",
      A6: "A6.mp3",
      C4: "C4.mp3",
      C5: "C5.mp3",
      C6: "C6.mp3",
      C7: "C7.mp3",
      E4: "E4.mp3",
      E5: "E5.mp3",
      E6: "E6.mp3",
    },
    trimDb: -3,
    swell: 0.14,
    strum: 0.008,
  },
  piano: {
    instrument: "piano",
    label: "Piano",
    urls: {
      A1: "A1.mp3",
      A2: "A2.mp3",
      A3: "A3.mp3",
      A4: "A4.mp3",
      A5: "A5.mp3",
      A6: "A6.mp3",
      A7: "A7.mp3",
      C1: "C1.mp3",
      C2: "C2.mp3",
      C3: "C3.mp3",
      C4: "C4.mp3",
      C5: "C5.mp3",
      C6: "C6.mp3",
      C7: "C7.mp3",
      C8: "C8.mp3",
      "D#1": "Ds1.mp3",
      "D#2": "Ds2.mp3",
      "D#3": "Ds3.mp3",
      "D#4": "Ds4.mp3",
      "D#5": "Ds5.mp3",
      "D#6": "Ds6.mp3",
      "D#7": "Ds7.mp3",
      "F#1": "Fs1.mp3",
      "F#2": "Fs2.mp3",
      "F#3": "Fs3.mp3",
      "F#4": "Fs4.mp3",
      "F#5": "Fs5.mp3",
      "F#6": "Fs6.mp3",
      "F#7": "Fs7.mp3",
    },
    trimDb: -3,
    swell: 0.04,
    strum: 0.004,
  },
  percussion: {
    instrument: "xylophone",
    label: "Percussion",
    urls: {
      C5: "C5.mp3",
      C6: "C6.mp3",
      C7: "C7.mp3",
      C8: "C8.mp3",
      G4: "G4.mp3",
      G5: "G5.mp3",
      G6: "G6.mp3",
      G7: "G7.mp3",
    },
    trimDb: -2,
    swell: 0.03,
    strum: 0,
  },
};

const DEFAULT_SAMPLER_CONFIG = PART_SAMPLER_CONFIGS.piano;

// --- Preloading -----------------------------------------------------------------
// Anchor to Vite's base path. A page-relative "./samples/" breaks when the page is
// opened as /DrunkOrchestra (no trailing slash), because it resolves to /samples/.
const SAMPLES_ROOT = `${import.meta.env.BASE_URL.replace(/\/?$/, "/")}samples/`;

function sampleBaseUrl(cfg: SamplerConfig): string {
  return `${SAMPLES_ROOT}${cfg.instrument}/`;
}

/** Raw MIDI file bytes by url, filled by preloadAudio(). */
const midiBytesCache = new Map<string, ArrayBuffer>();
/** Decoded instrument samples by full url, filled by preloadAudio(). */
const sampleCache = new Map<string, AudioBuffer>();
let preloadPromise: Promise<void> | null = null;

/**
 * Downloads every song's MIDI and decodes every instrument sample up front, so a
 * song starts almost instantly once it is picked. Never rejects: a file that fails
 * here is simply fetched again (and reported) when a song needs it.
 * @param onProgress called with 0..1 as files finish
 */
export function preloadAudio(onProgress?: (progress: number) => void): Promise<void> {
  if (preloadPromise) return preloadPromise;

  const midiJobs = [...new Set(Object.values(midiUrls))].map((url) => async () => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not load ${url} (HTTP ${response.status})`);
    midiBytesCache.set(url, await response.arrayBuffer());
  });

  const sampleUrls = new Set<string>();
  for (const cfg of Object.values(PART_SAMPLER_CONFIGS)) {
    for (const file of Object.values(cfg.urls)) {
      sampleUrls.add(sampleBaseUrl(cfg) + file);
    }
  }
  const sampleJobs = [...sampleUrls].map((url) => async () => {
    sampleCache.set(url, await Tone.ToneAudioBuffer.load(url));
  });

  const jobs = [...midiJobs, ...sampleJobs];
  let done = 0;
  onProgress?.(0);

  preloadPromise = Promise.all(
    jobs.map(async (job) => {
      try {
        await job();
      } catch (err) {
        console.warn("Preload failed, will retry when the song loads:", err);
      } finally {
        done++;
        onProgress?.(done / jobs.length);
      }
    })
  ).then(() => undefined);

  return preloadPromise;
}

interface PreparedNoteEvent {
  time: number;
  playTime: number;
  duration: number;
  velocity: number;
  midi?: number;
  name?: string;
}

interface OrchestraTrack {
  partId: string;
  /** Index into PART_ORDER, i.e. which of the 5 on-screen sections this is. */
  sectionIndex: number;
  label: string;
  instrument: string;
  sampler: Tone.Sampler;
  dyn: Tone.Gain;
  trim: Tone.Volume;
  gate: Tone.Gain;
  trimDb: number;
  swell: number;
  events: PreparedNoteEvent[];
  lastEnd: number;
  baseBpm: number;
  volumeDb: number;
  tempoPct: number;
  pitchPct: number;
  muted: boolean;
  editRatio: number;
  editCents: number;
  factor: number;
  targetFactor: number;
  nextRetargetAt: number;
  simCents: number;
  targetCents: number;
  nextPitchRetargetAt: number;
  volumeDriftDb: number;
  targetVolumeDriftDb: number;
  activeIssues: Set<DriftParameter>;
  simActive: boolean;
  idx: number;
  origPos: number;
  lastReal: number;
  rate: number;
  done: boolean;
  timeWander: number;
  pitchWander: number;
  phraseOffset: number;
}

export interface SectionAudioInfo {
  sectionIndex: number;
  partId: string;
  label: string;
  instrument: string;
  baseBpm: number;
  volumeDb: number;
  tempoPct: number;
  pitchPct: number;
  muted: boolean;
  liveBpm: number;
  liveCents: number;
  activeIssues: DriftParameter[];
}

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

const rand = (min: number, max: number) => min + Math.random() * (max - min);
const bell = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;

function centsFromPercent(pct: number): number {
  return 1200 * Math.log2(Math.max(pct, MIN_PERCENT) / 100);
}

function chooseDrifting(n: number): boolean[] {
  const order = [...Array(n).keys()].sort(() => Math.random() - 0.5);
  const minCount = Math.ceil(n / 2);
  const count = minCount + Math.floor(Math.random() * (n - minCount + 1));
  const chosen = Array<boolean>(n).fill(false);
  order.slice(0, count).forEach((i) => {
    chosen[i] = true;
  });
  return chosen;
}

function midiToNoteName(midiNum: number): string {
  const octave = Math.floor(midiNum / 12) - 1;
  const name = NOTE_NAMES[midiNum % 12];
  return `${name}${octave}`;
}

function noteNameFromEvent(ev: PreparedNoteEvent): string {
  const midi = ev.midi ?? Tone.Frequency(ev.name ?? "C4").toMidi();
  return midiToNoteName(midi);
}

function setSamplerDetune(sampler: Tone.Sampler, cents: number): void {
  (sampler as unknown as { detune: number }).detune = cents;
}

function prepareEvents(
  rawEvents: Array<{ time: number; duration: number; velocity?: number; midi?: number; name?: string }>,
  strumSec: number
): PreparedNoteEvent[] {
  const events: PreparedNoteEvent[] = rawEvents.map((e) => ({
    time: e.time,
    playTime: e.time,
    duration: e.duration,
    velocity: e.velocity ?? 0.8,
    midi: e.midi,
    name: e.name,
  }));
  events.sort((a, b) => a.time - b.time);

  let i = 0;
  while (i < events.length) {
    let j = i + 1;
    while (j < events.length && events[j].time - events[i].time < CHORD_WINDOW) j++;
    const group = events.slice(i, j);
    if (group.length > 1) {
      const centre = group.reduce((sum, e) => sum + e.time, 0) / group.length;
      group.sort((a, b) => (a.midi ?? 0) - (b.midi ?? 0));
      group.forEach((e, k) => {
        e.playTime = e.time + SOFT_QUANTISE * (centre - e.time) + k * strumSec;
      });
    }
    i = j;
  }
  events.sort((a, b) => a.playTime - b.playTime);
  return events;
}

async function readMidi(url: string): Promise<MidiJSON> {
  let bytes = midiBytesCache.get(url);
  if (!bytes) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not load ${url} (HTTP ${response.status})`);
    bytes = await response.arrayBuffer();
    midiBytesCache.set(url, bytes);
  }
  // Parse a fresh copy every time so a song can never see another load's edits.
  return new Midi(bytes).toJSON();
}

export class OrchestraAudioEngine {
  private reverb: Tone.Reverb | null = null;
  private master: Tone.Compressor | null = null;
  private tracks: OrchestraTrack[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastTick = 0;
  private loaded = false;
  private loading = false;
  private playing = false;
  private paused = false;
  private songId: string | null = null;
  private simulating = false;
  private autoRandomize = true;
  private nextDriftAt = 0;
  private humanize = true;
  private driftStrength = { ...DRIFT_STRENGTH };
  public onIssueChange?: (sectionIndex: number, issues: DriftParameter[]) => void;
  /** Called once when the song plays through to the end on its own (not on stop()). */
  public onSongEnd?: () => void;
  /** Audio-clock time the current run started. The clock freezes while paused. */
  private startedAt = 0;
  /** Elapsed time / progress frozen at the moment playback last stopped. */
  private elapsedAtStop = 0;
  private progressAtStop = 0;

  public async load(songId: string): Promise<void> {
    if (this.loading) return;
    if (this.loaded && this.songId === songId) return;

    const partUrls = songUrls.get(songId);
    if (!partUrls) throw new Error(`Unknown song: ${songId}`);

    this.loading = true;

    try {
      this.unloadSong();
      this.songId = songId;

      if (!this.reverb || !this.master) {
        this.reverb = new Tone.Reverb({ decay: 1.6, preDelay: 0.02, wet: 0.1 });
        this.master = new Tone.Compressor({
          threshold: -14,
          ratio: 2.5,
          attack: 0.03,
          release: 0.25,
        }).toDestination();
        this.reverb.connect(this.master);
      }

      const orderedParts = PART_ORDER.filter((id) => partUrls.has(id));
      const loadedMidis = await Promise.all(
        orderedParts.map(async (partId) => ({
          partId,
          data: await readMidi(partUrls.get(partId)!),
        }))
      );

      for (const { partId, data } of loadedMidis) {
        this.tracks.push(this.createTrack(partId, data));
      }

      await Tone.loaded();
      this.loaded = true;
    } finally {
      this.loading = false;
    }
  }

  /** Stops playback and frees the current song's samplers (the reverb and master bus are kept). */
  private unloadSong(): void {
    this.stop();
    for (const t of this.tracks) {
      t.sampler.dispose();
      t.dyn.dispose();
      t.trim.dispose();
      t.gate.dispose();
    }
    this.tracks.length = 0;
    this.loaded = false;
    this.songId = null;
  }

  private createTrack(partId: string, data: MidiJSON): OrchestraTrack {
    const cfg = PART_SAMPLER_CONFIGS[partId] ?? DEFAULT_SAMPLER_CONFIG;
    const baseUrl = sampleBaseUrl(cfg);
    // Use the preloaded audio where we have it; anything missing is downloaded as before.
    const urls: Record<string, AudioBuffer | string> = {};
    for (const [note, file] of Object.entries(cfg.urls)) {
      urls[note] = sampleCache.get(baseUrl + file) ?? file;
    }
    const sampler = new Tone.Sampler({ urls, baseUrl });

    const dyn = new Tone.Gain(1);
    const trim = new Tone.Volume(cfg.trimDb);
    const gate = new Tone.Gain(1);

    sampler.connect(dyn);
    dyn.connect(trim);
    trim.connect(gate);
    if (this.reverb) {
      gate.connect(this.reverb);
    }

    const baseBpm = Math.round(data.header?.tempos?.[0]?.bpm ?? 120);
    const events = prepareEvents(
      data.tracks.flatMap((track) => track.notes),
      cfg.strum
    );
    const lastEnd = events.reduce((max, e) => Math.max(max, e.time + e.duration), 0);

    return {
      partId,
      sectionIndex: PART_ORDER.indexOf(partId as PartId),
      label: cfg.label,
      instrument: cfg.instrument,
      sampler,
      dyn,
      trim,
      gate,
      trimDb: cfg.trimDb,
      swell: cfg.swell,
      events,
      lastEnd,
      baseBpm,
      volumeDb: 0,
      tempoPct: 100,
      pitchPct: 100,
      muted: false,
      editRatio: 1,
      editCents: 0,
      factor: 1,
      targetFactor: 1,
      nextRetargetAt: 0,
      simCents: 0,
      targetCents: 0,
      nextPitchRetargetAt: 0,
      volumeDriftDb: 0,
      targetVolumeDriftDb: 0,
      activeIssues: new Set<DriftParameter>(),
      simActive: false,
      idx: 0,
      origPos: 0,
      lastReal: 0,
      rate: 1,
      done: false,
      timeWander: 0,
      pitchWander: 0,
      phraseOffset: 0,
    };
  }

  public isLoaded(): boolean {
    return this.loaded;
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  public isPaused(): boolean {
    return this.paused;
  }

  /**
   * Seconds the current run has been playing. Uses the audio clock, so time spent
   * paused (the audio context is suspended) is not counted. After the song stops this
   * keeps returning the time it stopped at, until the next start().
   */
  public getElapsedSeconds(): number {
    if (!this.playing) return this.elapsedAtStop;
    return Math.max(0, Tone.now() - this.startedAt);
  }

  /**
   * How far through the song playback is, 0..1. Parts drift in tempo independently, and
   * the song ends when the last part finishes, so this follows the part that is furthest
   * behind (relative to its own length). After the song stops it keeps returning the
   * value it stopped at, until the next start().
   */
  public getProgress(): number {
    if (!this.playing) return this.progressAtStop;
    return this.currentProgress();
  }

  private currentProgress(): number {
    if (this.tracks.length === 0) return 0;
    let progress = 1;
    for (const t of this.tracks) {
      const part = t.done || t.lastEnd <= 0 ? 1 : Math.min(1, Math.max(0, t.origPos / t.lastEnd));
      progress = Math.min(progress, part);
    }
    return progress;
  }

  public getSongId(): string | null {
    return this.songId;
  }

  /** Whether the loaded song has a part for this on-screen section (0-4). */
  public hasSection(sectionIndex: number): boolean {
    return this.tracks.some((t) => t.sectionIndex === sectionIndex);
  }

  private trackFor(sectionIndex: number): OrchestraTrack | undefined {
    return this.tracks.find((t) => t.sectionIndex === sectionIndex);
  }

  private audioContext(): AudioContext {
    return Tone.getContext().rawContext as unknown as AudioContext;
  }

  /**
   * Freezes everything audible. Suspending the audio context stops its clock,
   * so held notes, reverb tails and the scheduler's timeline (which is all
   * derived from Tone.now()) stand still and carry on exactly where they were.
   */
  public async pause(): Promise<void> {
    if (this.paused) return;
    this.paused = true;
    await this.audioContext().suspend();
  }

  public async resume(): Promise<void> {
    if (!this.paused) return;
    await this.audioContext().resume();
    this.paused = false;
  }

  public isSimulating(): boolean {
    return this.simulating;
  }

  public setHumanize(enabled: boolean): void {
    this.humanize = enabled;
  }

  public setSimulating(enabled: boolean): void {
    this.simulating = enabled;
    const now = Tone.now();
    if (enabled) {
      const chosen = chooseDrifting(this.tracks.length);
      this.tracks.forEach((t, i) => {
        t.simActive = chosen[i];
        t.nextRetargetAt = now;
        t.nextPitchRetargetAt = now;
      });
    } else {
      this.tracks.forEach((t) => {
        t.simActive = false;
        t.factor = 1;
        t.targetFactor = 1;
        t.simCents = 0;
        t.targetCents = 0;
      });
    }
  }

  public async start(simulate = false): Promise<void> {
    if (!this.loaded && this.songId) {
      await this.load(this.songId);
    }
    if (this.tracks.length === 0) return;

    await Tone.start();
    if (this.reverb) {
      await this.reverb.ready;
    }

    this.stop();

    const now = Tone.now();
    this.simulating = simulate;
    this.playing = true;
    this.startedAt = now;
    this.elapsedAtStop = 0;
    this.progressAtStop = 0;
    this.nextDriftAt = now + INITIAL_DRIFT_DELAY;

    const sharedPhase = rand(0, 2 * Math.PI);
    const chosen = simulate ? chooseDrifting(this.tracks.length) : this.tracks.map(() => false);

    this.tracks.forEach((t, i) => {
      t.editRatio = Math.max(t.tempoPct, MIN_PERCENT) / 100;
      t.editCents = centsFromPercent(t.pitchPct);
      t.simActive = chosen[i];
      t.factor = 1;
      t.targetFactor = 1;
      t.nextRetargetAt = now;
      t.simCents = 0;
      t.targetCents = 0;
      t.nextPitchRetargetAt = now;
      t.volumeDriftDb = 0;
      t.targetVolumeDriftDb = 0;
      t.activeIssues.clear();
      this.onIssueChange?.(t.sectionIndex, []);
      t.timeWander = 0;
      t.pitchWander = 0;
      t.phraseOffset = sharedPhase + rand(-0.35, 0.35);
      t.idx = 0;
      t.origPos = 0;
      t.lastReal = now;
      t.rate = this.trackRate(t);
      t.done = false;
      t.dyn.gain.cancelScheduledValues(now);
      t.dyn.gain.setValueAtTime(1, now);
      this.setGate(t, 1, now);
    });

    this.lastTick = now;
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.tick();
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    // Freeze the run's time and progress before the tracks are reset below.
    if (this.playing) {
      this.elapsedAtStop = Math.max(0, Tone.now() - this.startedAt);
      this.progressAtStop = this.currentProgress();
    }
    this.playing = false;
    this.simulating = false;

    const now = Tone.now();
    this.tracks.forEach((t) => {
      this.setGate(t, 0, now);
      t.sampler.releaseAll();
      t.idx = 0;
      t.origPos = 0;
      t.done = false;
      t.simActive = false;
      t.factor = 1;
      t.targetFactor = 1;
      t.simCents = 0;
      t.targetCents = 0;
      t.volumeDriftDb = 0;
      t.targetVolumeDriftDb = 0;
      if (t.activeIssues.size > 0) {
        t.activeIssues.clear();
        this.onIssueChange?.(t.sectionIndex, []);
      }
      t.trim.volume.value = t.volumeDb <= -40 ? -Infinity : t.volumeDb + t.trimDb;
      t.timeWander = 0;
      t.pitchWander = 0;
      t.rate = this.trackRate(t);
      setSamplerDetune(t.sampler, t.editCents);
    });
  }

  public setSectionVolume(sectionIndex: number, db: number): void {
    const t = this.trackFor(sectionIndex);
    if (!t) return;
    t.volumeDb = db;
    this.applyTrackVolume(t);
  }

  private applyTrackVolume(t: OrchestraTrack): void {
    t.trim.volume.value = t.volumeDb <= -40 ? -Infinity : t.volumeDb + t.trimDb + t.volumeDriftDb;
  }

  public setAutoRandomize(enabled: boolean): void {
    this.autoRandomize = enabled;
  }

  public setDriftStrength(partial: Partial<typeof DRIFT_STRENGTH>): void {
    this.driftStrength = { ...this.driftStrength, ...partial };
  }

  public getDriftStrength(): typeof DRIFT_STRENGTH {
    return { ...this.driftStrength };
  }

  public getSectionIssues(sectionIndex: number): DriftParameter[] {
    const t = this.trackFor(sectionIndex);
    return t ? [...t.activeIssues] : [];
  }

  public getActiveIssueCount(): number {
    return this.tracks.reduce((count, t) => count + t.activeIssues.size, 0);
  }

  public clearAllIssues(): void {
    this.tracks.forEach((t) => {
      t.targetFactor = 1;
      t.targetCents = 0;
      t.targetVolumeDriftDb = 0;
      if (t.activeIssues.size > 0) {
        t.activeIssues.clear();
        this.onIssueChange?.(t.sectionIndex, []);
      }
    });
  }

  public triggerRandomDrift(
    sectionIndex?: number,
    param?: DriftParameter
  ): { sectionIndex: number; param: DriftParameter } | null {
    const params: DriftParameter[] = ["pitch", "tempo", "volume"];
    const candidates: Array<{ sectionIndex: number; param: DriftParameter }> = [];

    const eligible = this.tracks.filter(
      (t) => !t.done && (sectionIndex === undefined || t.sectionIndex === sectionIndex)
    );

    for (const t of eligible) {
      const allowedParams = param ? [param] : params;
      for (const p of allowedParams) {
        if (!t.activeIssues.has(p)) {
          candidates.push({ sectionIndex: t.sectionIndex, param: p });
        }
      }
    }

    if (candidates.length === 0) return null;

    const chosen = candidates[Math.floor(Math.random() * candidates.length)];
    const t = this.trackFor(chosen.sectionIndex)!;
    t.activeIssues.add(chosen.param);

    if (chosen.param === "pitch") {
      const sign = Math.random() < 0.5 ? -1 : 1;
      t.targetCents =
        sign * rand(this.driftStrength.pitchCentsMin, this.driftStrength.pitchCentsMax);
      t.nextPitchRetargetAt = Tone.now() + rand(SIM_PITCH_RETARGET_MIN, SIM_PITCH_RETARGET_MAX);
    } else if (chosen.param === "tempo") {
      const delta = rand(this.driftStrength.tempoDeltaMin, this.driftStrength.tempoDeltaMax);
      t.targetFactor = Math.max(0.25, Math.random() < 0.5 ? 1 - delta : 1 + delta);
      t.nextRetargetAt = Tone.now() + rand(SIM_RETARGET_MIN, SIM_RETARGET_MAX);
    } else {
      t.targetVolumeDriftDb =
        Math.random() < 0.5
          ? rand(this.driftStrength.volumeQuietMinDb, this.driftStrength.volumeQuietMaxDb)
          : rand(this.driftStrength.volumeLoudMinDb, this.driftStrength.volumeLoudMaxDb);
    }

    this.onIssueChange?.(chosen.sectionIndex, [...t.activeIssues]);
    return chosen;
  }

  public fixSectionIssue(sectionIndex: number, param: DriftParameter): FixResult | null {
    const t = this.trackFor(sectionIndex);
    if (!t || !t.activeIssues.has(param)) return null;

    let direction: "high" | "low" = "high";
    if (param === "pitch") {
      direction = t.targetCents >= 0 ? "high" : "low";
    } else if (param === "tempo") {
      direction = t.targetFactor >= 1 ? "high" : "low";
    } else {
      direction = t.targetVolumeDriftDb >= 0 ? "high" : "low";
    }

    t.activeIssues.delete(param);
    if (param === "pitch") {
      t.targetCents = 0;
      t.simCents = 0;
      setSamplerDetune(t.sampler, this.trackPitchCents(t));
    } else if (param === "tempo") {
      t.targetFactor = 1;
      t.factor = 1;
    } else {
      t.targetVolumeDriftDb = 0;
      t.volumeDriftDb = 0;
      this.applyTrackVolume(t);
    }

    this.onIssueChange?.(sectionIndex, [...t.activeIssues]);
    return { param, direction };
  }

  public setSectionTempo(sectionIndex: number, pct: number): void {
    const t = this.trackFor(sectionIndex);
    if (!t) return;
    t.tempoPct = pct;
    t.editRatio = Math.max(pct, MIN_PERCENT) / 100;
  }

  public setSectionPitch(sectionIndex: number, pct: number): void {
    const t = this.trackFor(sectionIndex);
    if (!t) return;
    t.pitchPct = pct;
    t.editCents = centsFromPercent(pct);
    setSamplerDetune(t.sampler, this.trackPitchCents(t));
  }

  public setSectionMuted(sectionIndex: number, muted: boolean): void {
    const t = this.trackFor(sectionIndex);
    if (!t) return;
    t.muted = muted;
    t.gate.gain.value = muted ? 0 : 1;
  }

  public getSections(): SectionAudioInfo[] {
    return this.tracks.map((t) => ({
      sectionIndex: t.sectionIndex,
      partId: t.partId,
      label: t.label,
      instrument: t.instrument,
      baseBpm: t.baseBpm,
      volumeDb: t.volumeDb,
      tempoPct: t.tempoPct,
      pitchPct: t.pitchPct,
      muted: t.muted,
      liveBpm: Math.round(t.baseBpm * t.editRatio * t.factor),
      liveCents: this.trackPitchCents(t),
      activeIssues: [...t.activeIssues],
    }));
  }

  private trackRate(t: OrchestraTrack): number {
    return t.editRatio * t.factor;
  }

  private trackPitchCents(t: OrchestraTrack): number {
    return t.editCents + t.simCents;
  }

  private setGate(t: OrchestraTrack, value: number, when: number): void {
    t.gate.gain.cancelScheduledValues(when);
    const actual = value === 0 ? 0 : t.muted ? 0 : 1;
    t.gate.gain.setValueAtTime(actual, when);
  }

  private rubato(t: OrchestraTrack, pos: number): number {
    return 1 + PHRASE_RUBATO * Math.sin((2 * Math.PI * pos) / PHRASE_PERIOD + t.phraseOffset);
  }

  private phraseDynamics(t: OrchestraTrack, pos: number): number {
    const w = (2 * Math.PI * pos) / PHRASE_PERIOD + t.phraseOffset;
    const shape = 0.75 * Math.sin(w) + 0.25 * Math.sin(w / 2 + 1.3);
    return 1 + t.swell * shape;
  }

  private updateWander(t: OrchestraTrack, dt: number): void {
    const a = Math.exp(-dt / HUMAN_WANDER_TAU);
    const s = Math.sqrt(1 - a * a);
    t.timeWander = t.timeWander * a + HUMAN_TIME_WANDER * s * bell();
    t.pitchWander = t.pitchWander * a + HUMAN_PITCH_WANDER * s * bell();
  }

  private updateDrift(dt: number, now: number): void {
    const kTempo = 1 - Math.exp(-dt / SIM_SMOOTHING);
    const kPitch = 1 - Math.exp(-dt / SIM_PITCH_SMOOTHING);
    const kVol = 1 - Math.exp(-dt / SIM_VOLUME_SMOOTHING);

    if (this.autoRandomize && now >= this.nextDriftAt) {
      if (this.getActiveIssueCount() < MAX_CONCURRENT_ISSUES) {
        this.triggerRandomDrift();
      }
      this.nextDriftAt = now + rand(DRIFT_INTERVAL_MIN, DRIFT_INTERVAL_MAX);
    }

    for (const t of this.tracks) {
      if (this.simulating && t.simActive) {
        if (now >= t.nextRetargetAt) {
          const delta = rand(this.driftStrength.tempoDeltaMin, this.driftStrength.tempoDeltaMax);
          t.targetFactor = Math.max(0.25, Math.random() < 0.5 ? 1 - delta : 1 + delta);
          t.nextRetargetAt = now + rand(SIM_RETARGET_MIN, SIM_RETARGET_MAX);
        }
        if (now >= t.nextPitchRetargetAt) {
          t.targetCents = rand(-this.driftStrength.pitchCentsMax, this.driftStrength.pitchCentsMax);
          t.nextPitchRetargetAt = now + rand(SIM_PITCH_RETARGET_MIN, SIM_PITCH_RETARGET_MAX);
        }
      } else {
        if (t.activeIssues.has("tempo") && now >= t.nextRetargetAt) {
          const delta = rand(this.driftStrength.tempoDeltaMin, this.driftStrength.tempoDeltaMax);
          t.targetFactor = Math.max(0.25, Math.random() < 0.5 ? 1 - delta : 1 + delta);
          t.nextRetargetAt = now + rand(SIM_RETARGET_MIN, SIM_RETARGET_MAX);
        }
        if (t.activeIssues.has("pitch") && now >= t.nextPitchRetargetAt) {
          const sign = t.targetCents >= 0 ? 1 : -1;
          t.targetCents =
            sign * rand(this.driftStrength.pitchCentsMin, this.driftStrength.pitchCentsMax);
          t.nextPitchRetargetAt = now + rand(SIM_PITCH_RETARGET_MIN, SIM_PITCH_RETARGET_MAX);
        }
      }

      t.factor += (t.targetFactor - t.factor) * kTempo;
      t.simCents += (t.targetCents - t.simCents) * kPitch;
      t.volumeDriftDb += (t.targetVolumeDriftDb - t.volumeDriftDb) * kVol;
      this.applyTrackVolume(t);
    }
  }

  private tick(): void {
    try {
      this.scheduleTick();
    } catch (err) {
      console.error("Audio scheduler error:", err);
      this.stop();
    }
  }

  private scheduleTick(): void {
    const now = Tone.now();
    const dt = Math.max(0, now - this.lastTick);

    this.updateDrift(dt, now);
    this.lastTick = now;

    let anyPlaying = false;

    for (const t of this.tracks) {
      if (t.done) continue;

      const origNow = t.origPos + t.rate * (now - t.lastReal);
      t.rate = this.trackRate(t) * (this.humanize ? this.rubato(t, origNow) : 1);
      t.origPos = origNow;
      t.lastReal = now;

      if (this.humanize) {
        this.updateWander(t, dt);
      }
      const level = this.humanize ? this.phraseDynamics(t, origNow) : 1;
      t.dyn.gain.cancelScheduledValues(now);
      t.dyn.gain.setValueAtTime(level, now);

      setSamplerDetune(t.sampler, this.trackPitchCents(t));

      const horizon = origNow + LOOKAHEAD * t.rate;

      while (t.idx < t.events.length && t.events[t.idx].playTime < horizon) {
        const ev = t.events[t.idx++];
        const idealWhen = now + Math.max(0, ev.playTime - origNow) / t.rate;
        const idealDuration = ev.duration / t.rate;
        const curvedVelocity = Math.pow(ev.velocity ?? 0.8, VELOCITY_CURVE);
        const noteName = noteNameFromEvent(ev);

        if (this.humanize) {
          const timeJitter = t.timeWander + bell() * HUMAN_TIME_JITTER;
          const when = Math.max(now, idealWhen + timeJitter);
          const velocity = Math.min(
            1,
            Math.max(0.05, curvedVelocity * (1 + bell() * HUMAN_VELOCITY_JITTER))
          );
          const duration = Math.max(0.01, idealDuration * (1 + bell() * HUMAN_DURATION_JITTER));
          t.sampler.triggerAttackRelease(noteName, duration, when, velocity);
        } else {
          t.sampler.triggerAttackRelease(
            noteName,
            idealDuration,
            Math.max(now, idealWhen),
            curvedVelocity
          );
        }
      }

      if (t.idx >= t.events.length && origNow > t.lastEnd) {
        t.done = true;
      } else {
        anyPlaying = true;
      }
    }

    if (!anyPlaying) {
      this.stop();
      this.onSongEnd?.();
    }
  }

  public dispose(): void {
    if (this.paused) void this.resume();
    this.unloadSong();
    this.reverb?.dispose();
    this.master?.dispose();
    this.reverb = null;
    this.master = null;
  }
}
