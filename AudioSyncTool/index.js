import * as Tone from "tone";
import { Midi } from "@tonejs/midi";

// --- Song library ---------------------------------------------------------------
// Every MIDI file at tracks/<song_folder>/<part>.mid is one part of that song.
//   tracks/tchaikovsky_swan_lake/brass.mid
// The folder name becomes the song title; the file name becomes the part.
// Adding a song only needs a new folder of .mid files; no code changes.
// Vite gives us a URL for each file, which we then fetch and parse.
const midiUrls = import.meta.glob("./tracks/*/*.mid", {
  eager: true,
  query: "?url",
  import: "default",
});

// Parts play in this order when present. Any other part name is still played,
// after these, with the default voice.
const PART_ORDER = ["brass", "strings", "woodwinds", "piano", "percussion"];

function titleFromId(id) {
  return id
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");
}

function partSort(a, b) {
  const ia = PART_ORDER.indexOf(a.id);
  const ib = PART_ORDER.indexOf(b.id);
  if (ia !== -1 || ib !== -1) return (ia === -1 ? Infinity : ia) - (ib === -1 ? Infinity : ib);
  return a.id.localeCompare(b.id);
}

// Parse a .mid file. Midi.toJSON() gives plain objects with the fields the
// engine uses: header.tempos[].bpm and tracks[].notes[] with time, duration,
// midi, name and velocity (times are in seconds, with tempo changes included).
async function readMidi(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${url} (HTTP ${response.status})`);
  const bytes = await response.arrayBuffer();
  return new Midi(bytes).toJSON();
}

async function loadLibrary(urls) {
  const songMap = new Map();
  for (const [path, url] of Object.entries(urls)) {
    const match = path.match(/^\.\/tracks\/([^/]+)\/([^/]+)\.mid$/);
    if (!match) continue;
    const [, songId, partId] = match;

    if (!songMap.has(songId)) {
      songMap.set(songId, { id: songId, title: titleFromId(songId), parts: [] });
    }
    songMap.get(songId).parts.push({ id: partId, data: await readMidi(url) });
  }
  for (const song of songMap.values()) song.parts.sort(partSort);
  return [...songMap.values()]
    .filter((song) => song.parts.length > 0)
    .sort((a, b) => a.title.localeCompare(b.title));
}

let songs = [];

// --- Scheduler ------------------------------------------------------------------
const LOOKAHEAD = 0.12;        // seconds of audio scheduled ahead of the playhead
const TICK_MS = 25;            // how often the scheduler runs

// --- Simulation: tempo and pitch -------------------------------------------------
const SIM_MIN_FACTOR = 0.8;
const SIM_MAX_FACTOR = 1.25;
const SIM_RETARGET_MIN = 2;
const SIM_RETARGET_MAX = 5;
const SIM_SMOOTHING = 1.2;
const SIM_PITCH_RANGE = 100;   // cents
const SIM_PITCH_RETARGET_MIN = 1.5;
const SIM_PITCH_RETARGET_MAX = 4;
const SIM_PITCH_SMOOTHING = 0.8;

// Tempo and pitch sliders are percentages of the song's original values:
// 0% is the low end, 100% (centre) is the original, 200% is the top end.
// A true 0% can't be played (0 BPM or 0 Hz), so the engine stops at 1/16 of the original.
const MIN_PERCENT = 6.25;

// --- Humanize: random per-note jitter -------------------------------------------
const HUMAN_TIME_JITTER = 0.012;     // seconds
const HUMAN_VELOCITY_JITTER = 0.12;  // relative
const HUMAN_PITCH_JITTER = 6;        // cents
const HUMAN_DURATION_JITTER = 0.05;  // relative
const HUMAN_WANDER_TAU = 1.5;        // seconds
const HUMAN_TIME_WANDER = 0.006;     // seconds
const HUMAN_PITCH_WANDER = 4;        // cents

// --- Expressive performance -----------------------------------------------------
const PHRASE_PERIOD = 16;      // seconds of score time per phrase swell
const PHRASE_RUBATO = 0.025;   // tempo breathes ±2.5% with each phrase
const VELOCITY_CURVE = 1.5;    // velocity^1.5
const CHORD_WINDOW = 0.02;     // notes starting within 20 ms count as one chord
const SOFT_QUANTISE = 0.5;     // chord notes pulled 50% toward their shared onset

const MAX_VOICES = 24;         // per part; keeps the CPU load steady

// Voice design per part, keyed by part file name. Parts with other names use DEFAULT_PROFILE.
// Filters are set high enough to keep the brightness of the waveforms; trims are small
// so the parts sit together without the mix being pushed into a dark, thick range.
const VOICE_PROFILES = {
  brass: {
    oscillator: { type: "sawtooth" },
    envelope: { attack: 0.05, decay: 0.15, sustain: 0.7, release: 0.3 },
    filterHz: 5000,
    vibrato: { frequency: 4.6, depth: 0.04 },
    swell: 0.08,
    strum: 0.006,
    trimDb: -5,
  },
  strings: {
    oscillator: { type: "fatsawtooth", count: 2, spread: 6 },
    envelope: { attack: 0.14, decay: 0.25, sustain: 0.8, release: 1.0 },
    filterHz: 5500,
    vibrato: { frequency: 5.2, depth: 0.08 },
    swell: 0.18,
    strum: 0.012,
    trimDb: -4,
  },
  woodwinds: {
    oscillator: { type: "triangle" },
    envelope: { attack: 0.07, decay: 0.12, sustain: 0.85, release: 0.4 },
    filterHz: 7000,
    vibrato: { frequency: 5.6, depth: 0.1 },
    swell: 0.14,
    strum: 0.008,
    trimDb: -3,
  },
  // Piano: struck strings, so a fast hammer attack with a long, decaying tail.
  // Chords are spread very slightly, and the part doesn't swell with the phrase.
  piano: {
    oscillator: { type: "triangle" },
    envelope: { attack: 0.005, decay: 0.8, sustain: 0.15, release: 0.8 },
    filterHz: 6500,
    vibrato: null,
    swell: 0.04,
    strum: 0.004,
    trimDb: -3,
  },
  percussion: {
    oscillator: { type: "triangle" },
    envelope: { attack: 0.002, decay: 0.3, sustain: 0, release: 0.2 },
    filterHz: 9000,
    vibrato: null,
    swell: 0.03,
    strum: 0,
    trimDb: -2,
  },
};

const DEFAULT_PROFILE = {
  oscillator: { type: "triangle" },
  envelope: { attack: 0.05, decay: 0.2, sustain: 0.8, release: 0.3 },
  filterHz: 6000,
  vibrato: null,
  swell: 0.05,
  strum: 0.006,
  trimDb: -3,
};

// --- Shared output chain: reverb into a gentle compressor --------------------------
const reverb = new Tone.Reverb({ decay: 1.6, preDelay: 0.02, wet: 0.1 });
const master = new Tone.Compressor({
  threshold: -14,
  ratio: 2.5,
  attack: 0.03,
  release: 0.25,
}).toDestination();
reverb.connect(master);

const tracks = [];
const controlsContainer = document.getElementById("controls");
const songSelect = document.getElementById("songSelect");
const playBtn = document.getElementById("playBtn");
const stopBtn = document.getElementById("stopBtn");
const simBtn = document.getElementById("simBtn");
const humanizeToggle = document.getElementById("humanizeToggle");

let simulating = false;
let timer = null;
let lastTick = 0;

const rand = (min, max) => min + Math.random() * (max - min);
// Bell-shaped random value in [-1, 1]
const bell = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;

function centsFromPercent(pct) {
  return 1200 * Math.log2(Math.max(pct, MIN_PERCENT) / 100);
}

function formatPitchPercent(pct) {
  const st = centsFromPercent(pct) / 100;
  return `${pct}% (${st > 0 ? "+" : ""}${st.toFixed(1)} st)`;
}

function tempoLabel(t, pct) {
  return `${pct}% (${Math.round((t.baseBpm * Math.max(pct, MIN_PERCENT)) / 100)} BPM)`;
}

// Picks which parts drift in a simulation: at least half, and never always the same ones
function chooseDrifting(n) {
  const order = [...Array(n).keys()].sort(() => Math.random() - 0.5);
  const minCount = Math.ceil(n / 2);
  const count = minCount + Math.floor(Math.random() * (n - minCount + 1));
  const chosen = Array(n).fill(false);
  order.slice(0, count).forEach((i) => (chosen[i] = true));
  return chosen;
}

function formatPitchLive(cents) {
  const st = cents / 100;
  return `${st > 0 ? "+" : ""}${st.toFixed(2)} st`;
}

function capitalise(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// Soft quantisation and chord strum. Notes that start together in a part are
// pulled partly toward a shared onset, then spread slightly from low to high.
function prepareEvents(rawEvents, strumSec) {
  const events = rawEvents.map((e) => ({ ...e, playTime: e.time }));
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

// --- 1. Build one part (voice, effects, note list, and UI) -----------------------

function createTrack(partId, data) {
  const profile = VOICE_PROFILES[partId] ?? DEFAULT_PROFILE;
  const title = capitalise(partId);

  const synth = new Tone.PolySynth({
    voice: Tone.Synth,
    maxPolyphony: MAX_VOICES,
    options: { oscillator: profile.oscillator, envelope: profile.envelope },
  });

  // Chain: synth -> tone filter -> vibrato -> phrase dynamics -> trim -> gate -> reverb
  const filter = new Tone.Filter({ type: "lowpass", frequency: profile.filterHz, rolloff: -12 });
  const vibrato = profile.vibrato
    ? new Tone.Vibrato({ frequency: profile.vibrato.frequency, depth: profile.vibrato.depth, wet: 1 })
    : null;
  const dyn = new Tone.Gain(1);
  const trim = new Tone.Volume(profile.trimDb);
  const gate = new Tone.Gain(1);

  synth.connect(filter);
  if (vibrato) {
    filter.connect(vibrato);
    vibrato.connect(dyn);
  } else {
    filter.connect(dyn);
  }
  dyn.connect(trim);
  trim.connect(gate);
  gate.connect(reverb);

  const baseBpm = Math.round(data.header?.tempos?.[0]?.bpm ?? 120);
  const events = prepareEvents(
    data.tracks.flatMap((track) => track.notes),
    profile.strum
  );
  const lastEnd = events.reduce((max, e) => Math.max(max, e.time + e.duration), 0);

  const track = {
    partId,
    synth, filter, vibrato, dyn, trim, gate,
    swell: profile.swell,
    events,
    lastEnd,
    baseBpm,
    editRatio: 1,        // tempo as a ratio of the original (1 = 100%)
    editCents: 0,        // pitch offset in cents from the original
    factor: 1,
    targetFactor: 1,
    nextRetargetAt: 0,
    simCents: 0,
    targetCents: 0,
    nextPitchRetargetAt: 0,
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

  // Build UI for this part
  const div = document.createElement("div");
  div.className = "track";
  div.innerHTML = `
    <strong>${title}</strong>
    <div class="control">
      <label>Volume:</label>
      <input type="range" min="-40" max="6" value="0" step="1" class="vol-slider" />
      <span class="vol-val">0 dB</span>
    </div>
    <div class="control">
      <label>Tempo:</label>
      <input type="range" min="0" max="200" value="100" step="1" class="tempo-slider" />
      <span class="tempo-val">100% (${baseBpm} BPM)</span>
    </div>
    <div class="control">
      <label>Pitch:</label>
      <input type="range" min="0" max="200" value="100" step="1" class="pitch-slider" />
      <span class="pitch-val">100% (0.0 st)</span>
    </div>
  `;

  const volSlider = div.querySelector(".vol-slider");
  const volVal = div.querySelector(".vol-val");
  volSlider.addEventListener("input", (e) => {
    const db = Number(e.target.value);
    synth.volume.value = db === -40 ? -Infinity : db;
    volVal.textContent = db === -40 ? "Muted" : `${db} dB`;
  });

  const tempoSlider = div.querySelector(".tempo-slider");
  const tempoVal = div.querySelector(".tempo-val");
  tempoSlider.addEventListener("input", (e) => {
    const pct = Number(e.target.value);
    track.editRatio = Math.max(pct, MIN_PERCENT) / 100;
    tempoVal.textContent = tempoLabel(track, pct);
  });

  const pitchSlider = div.querySelector(".pitch-slider");
  const pitchVal = div.querySelector(".pitch-val");
  pitchSlider.addEventListener("input", (e) => {
    const pct = Number(e.target.value);
    track.editCents = centsFromPercent(pct);
    pitchVal.textContent = formatPitchPercent(pct);
  });

  Object.assign(track, { volSlider, tempoSlider, tempoVal, pitchSlider, pitchVal });
  controlsContainer.appendChild(div);
  return track;
}

// Remove all parts of the current song and free their audio nodes
function disposeTracks() {
  for (const t of tracks) {
    t.synth.dispose();
    t.filter.dispose();
    if (t.vibrato) t.vibrato.dispose();
    t.dyn.dispose();
    t.trim.dispose();
    t.gate.dispose();
  }
  tracks.length = 0;
}

// Switch to a song: stop anything playing, rebuild the parts and controls
function loadSong(song) {
  stopAll();
  disposeTracks();
  controlsContainer.innerHTML = "";
  song.parts.forEach(({ id, data }) => tracks.push(createTrack(id, data)));
}

// --- 2. Playback engine ---------------------------------------------------------

function trackRate(t) {
  return t.editRatio * t.factor;
}

function trackPitchCents(t) {
  return t.editCents + t.simCents;
}

function noteFrequency(ev, cents) {
  const midi = ev.midi ?? Tone.Frequency(ev.name).toMidi();
  return 440 * 2 ** ((midi - 69 + cents / 100) / 12);
}

function setGate(t, value, when) {
  t.gate.gain.cancelScheduledValues(when);
  t.gate.gain.setValueAtTime(value, when);
}

function rubato(t, pos) {
  return 1 + PHRASE_RUBATO * Math.sin((2 * Math.PI * pos) / PHRASE_PERIOD + t.phraseOffset);
}

function phraseDynamics(t, pos) {
  const w = (2 * Math.PI * pos) / PHRASE_PERIOD + t.phraseOffset;
  const shape = 0.75 * Math.sin(w) + 0.25 * Math.sin(w / 2 + 1.3);
  return 1 + t.swell * shape;
}

function tick() {
  try {
    scheduleTick();
  } catch (err) {
    console.error("Scheduler error:", err);
    stopAll();
  }
}

function scheduleTick() {
  const now = Tone.now();
  const dt = now - lastTick;
  const humanize = humanizeToggle.checked;

  if (simulating) updateSimulation(dt, now);
  lastTick = now;

  let anyPlaying = false;

  for (const t of tracks) {
    if (t.done) continue;

    const origNow = t.origPos + t.rate * (now - t.lastReal);
    t.rate = trackRate(t) * (humanize ? rubato(t, origNow) : 1);
    t.origPos = origNow;
    t.lastReal = now;

    if (humanize) updateWander(t, dt);
    // Set the level directly and clear pending automation, so the audio timeline stays bounded
    const level = humanize ? phraseDynamics(t, origNow) : 1;
    t.dyn.gain.cancelScheduledValues(now);
    t.dyn.gain.setValueAtTime(level, now);

    const cents = trackPitchCents(t);
    const horizon = origNow + LOOKAHEAD * t.rate;

    while (t.idx < t.events.length && t.events[t.idx].playTime < horizon) {
      const ev = t.events[t.idx++];
      const idealWhen = now + Math.max(0, ev.playTime - origNow) / t.rate;
      const idealDuration = ev.duration / t.rate;
      const curvedVelocity = Math.pow(ev.velocity ?? 0.8, VELOCITY_CURVE);

      if (humanize) {
        const when = Math.max(now, idealWhen + t.timeWander + bell() * HUMAN_TIME_JITTER);
        const noteCents = cents + t.pitchWander + bell() * HUMAN_PITCH_JITTER;
        const velocity = Math.min(
          1,
          Math.max(0.05, curvedVelocity * (1 + bell() * HUMAN_VELOCITY_JITTER))
        );
        const duration = Math.max(0.01, idealDuration * (1 + bell() * HUMAN_DURATION_JITTER));
        t.synth.triggerAttackRelease(noteFrequency(ev, noteCents), duration, when, velocity);
      } else {
        t.synth.triggerAttackRelease(
          noteFrequency(ev, cents),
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

    if (simulating) {
      t.tempoVal.textContent = `${Math.round(t.baseBpm * t.editRatio * t.factor)} BPM`;
      t.pitchVal.textContent = formatPitchLive(cents);
    }
  }

  if (!anyPlaying) stopAll();
}

function updateWander(t, dt) {
  const a = Math.exp(-dt / HUMAN_WANDER_TAU);
  const s = Math.sqrt(1 - a * a);
  t.timeWander = t.timeWander * a + HUMAN_TIME_WANDER * s * bell();
  t.pitchWander = t.pitchWander * a + HUMAN_PITCH_WANDER * s * bell();
}

function updateSimulation(dt, now) {
  const kTempo = 1 - Math.exp(-dt / SIM_SMOOTHING);
  const kPitch = 1 - Math.exp(-dt / SIM_PITCH_SMOOTHING);

  for (const t of tracks) {
    if (!t.simActive) continue;

    if (now >= t.nextRetargetAt) {
      t.targetFactor = rand(SIM_MIN_FACTOR, SIM_MAX_FACTOR);
      t.nextRetargetAt = now + rand(SIM_RETARGET_MIN, SIM_RETARGET_MAX);
    }
    t.factor += (t.targetFactor - t.factor) * kTempo;

    if (now >= t.nextPitchRetargetAt) {
      t.targetCents = rand(-SIM_PITCH_RANGE, SIM_PITCH_RANGE);
      t.nextPitchRetargetAt = now + rand(SIM_PITCH_RETARGET_MIN, SIM_PITCH_RETARGET_MAX);
    }
    t.simCents += (t.targetCents - t.simCents) * kPitch;
  }
}

function setUiForMode(sim) {
  playBtn.disabled = sim;
  songSelect.disabled = sim;
  simBtn.textContent = sim ? "Stop Simulation" : "Simulate";
  tracks.forEach((t) => {
    t.volSlider.disabled = sim;
    t.tempoSlider.disabled = sim;
    t.pitchSlider.disabled = sim;
  });
}

async function startPlayback(sim) {
  if (tracks.length === 0) return;
  await Tone.start();
  await reverb.ready;
  stopAll();

  const now = Tone.now();
  simulating = sim;

  const sharedPhase = rand(0, 2 * Math.PI);

  const chosen = sim ? chooseDrifting(tracks.length) : tracks.map(() => false);

  tracks.forEach((t, i) => {
    t.editRatio = Math.max(Number(t.tempoSlider.value), MIN_PERCENT) / 100;
    t.editCents = centsFromPercent(Number(t.pitchSlider.value));
    t.simActive = chosen[i];
    t.factor = 1;
    t.targetFactor = 1;
    t.nextRetargetAt = now;
    t.simCents = 0;
    t.targetCents = 0;
    t.nextPitchRetargetAt = now;
    t.timeWander = 0;
    t.pitchWander = 0;
    t.phraseOffset = sharedPhase + rand(-0.35, 0.35);
    t.idx = 0;
    t.origPos = 0;
    t.lastReal = now;
    t.rate = trackRate(t);
    t.done = false;
    t.dyn.gain.cancelScheduledValues(now);
    t.dyn.gain.setValueAtTime(1, now);
    setGate(t, 1, now);
  });

  setUiForMode(sim);

  lastTick = now;
  timer = setInterval(tick, TICK_MS);
  tick();
}

function stopAll() {
  if (timer) clearInterval(timer);
  timer = null;
  simulating = false;

  const now = Tone.now();
  tracks.forEach((t) => {
    setGate(t, 0, now);
    t.synth.releaseAll();
    t.idx = 0;
    t.origPos = 0;
    t.done = false;
    t.simActive = false;
    t.factor = 1;
    t.simCents = 0;
    t.targetCents = 0;
    t.timeWander = 0;
    t.pitchWander = 0;
    t.rate = trackRate(t);
    t.tempoVal.textContent = tempoLabel(t, Number(t.tempoSlider.value));
    t.pitchVal.textContent = formatPitchPercent(Number(t.pitchSlider.value));
  });

  setUiForMode(false);
}

// --- 3. Song selector and buttons -------------------------------------------------

function showSongs(loaded) {
  songs = loaded;
  if (songs.length === 0) {
    controlsContainer.textContent = "No songs found. Add a folder of .mid files under tracks/.";
    songSelect.disabled = true;
    return;
  }
  songs.forEach((song) => songSelect.add(new Option(song.title, song.id)));
  songSelect.addEventListener("change", () => {
    const song = songs.find((s) => s.id === songSelect.value);
    if (song) loadSong(song);
  });
  loadSong(songs[0]);
}

loadLibrary(midiUrls)
  .then(showSongs)
  .catch((err) => {
    console.error("Song loading failed:", err);
    controlsContainer.textContent = `Could not load songs: ${err.message}`;
    songSelect.disabled = true;
  });

playBtn.addEventListener("click", () => startPlayback(false));
stopBtn.addEventListener("click", () => stopAll());
simBtn.addEventListener("click", () => {
  if (simulating) stopAll();
  else startPlayback(true);
});