import * as Tone from "tone";
import { Midi } from "@tonejs/midi";

// --- Song library ---------------------------------------------------------------
// Every MIDI file at tracks/<song_folder>/<part>.mid is one part of that song.
// The folder name becomes the song title; the file name becomes the part.
const midiUrls = import.meta.glob("./tracks/*/*.mid", {
  eager: true,
  query: "?url",
  import: "default",
});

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
const LOOKAHEAD = 0.12;
const TICK_MS = 25;

// --- Simulation: tempo and pitch -------------------------------------------------
const SIM_MIN_FACTOR = 0.8;
const SIM_MAX_FACTOR = 1.25;
const SIM_RETARGET_MIN = 2;
const SIM_RETARGET_MAX = 5;
const SIM_SMOOTHING = 1.2;
const SIM_PITCH_RANGE = 100;
const SIM_PITCH_RETARGET_MIN = 1.5;
const SIM_PITCH_RETARGET_MAX = 4;
const SIM_PITCH_SMOOTHING = 0.8;

const MIN_PERCENT = 6.25;

// --- Humanize -------------------------------------------------------------------
const HUMAN_TIME_JITTER = 0.012;
const HUMAN_VELOCITY_JITTER = 0.12;
const HUMAN_PITCH_JITTER = 6;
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
// Maps each MIDI part name to a Tone.Sampler instrument loaded from public/samples/

const PART_SAMPLER_CONFIGS = {
  brass: {
    instrument: "trumpet",
    // Sparse but representative keys present in public/samples/trumpet/
    urls: {
      A3: "A3.mp3", A5: "A5.mp3", "A#4": "As4.mp3",
      C4: "C4.mp3", C6: "C6.mp3",
      D5: "D5.mp3", "D#4": "Ds4.mp3",
      F3: "F3.mp3", F4: "F4.mp3", F5: "F5.mp3",
      G4: "G4.mp3",
    },
    trimDb: -4,
    swell: 0.07,
    strum: 0.006,
  },
  strings: {
    instrument: "violin",
    urls: {
      A3: "A3.mp3", A4: "A4.mp3", A5: "A5.mp3", A6: "A6.mp3",
      C4: "C4.mp3", C5: "C5.mp3", C6: "C6.mp3", C7: "C7.mp3",
      E4: "E4.mp3", E5: "E5.mp3", E6: "E6.mp3",
      G3: "G3.mp3", G4: "G4.mp3", G5: "G5.mp3", G6: "G6.mp3",
    },
    trimDb: -3,
    swell: 0.18,
    strum: 0.012,
  },
  woodwinds: {
    instrument: "flute",
    urls: {
      A4: "A4.mp3", A5: "A5.mp3", A6: "A6.mp3",
      C4: "C4.mp3", C5: "C5.mp3", C6: "C6.mp3", C7: "C7.mp3",
      E4: "E4.mp3", E5: "E5.mp3", E6: "E6.mp3",
    },
    trimDb: -3,
    swell: 0.14,
    strum: 0.008,
  },
  piano: {
    instrument: "piano",
    // piano has a dense set — pick every 3rd semitone across range
    urls: {
      A1: "A1.mp3", A2: "A2.mp3", A3: "A3.mp3", A4: "A4.mp3", A5: "A5.mp3", A6: "A6.mp3", A7: "A7.mp3",
      C1: "C1.mp3", C2: "C2.mp3", C3: "C3.mp3", C4: "C4.mp3", C5: "C5.mp3", C6: "C6.mp3", C7: "C7.mp3", C8: "C8.mp3",
      "D#1": "Ds1.mp3", "D#2": "Ds2.mp3", "D#3": "Ds3.mp3", "D#4": "Ds4.mp3", "D#5": "Ds5.mp3", "D#6": "Ds6.mp3", "D#7": "Ds7.mp3",
      "F#1": "Fs1.mp3", "F#2": "Fs2.mp3", "F#3": "Fs3.mp3", "F#4": "Fs4.mp3", "F#5": "Fs5.mp3", "F#6": "Fs6.mp3", "F#7": "Fs7.mp3",
    },
    trimDb: -3,
    swell: 0.04,
    strum: 0.004,
  },
  percussion: {
    instrument: "xylophone",
    urls: {
      C5: "C5.mp3", C6: "C6.mp3", C7: "C7.mp3", C8: "C8.mp3",
      G4: "G4.mp3", G5: "G5.mp3", G6: "G6.mp3", G7: "G7.mp3",
    },
    trimDb: -2,
    swell: 0.03,
    strum: 0,
  },
};

// Fallback config for unknown parts — uses piano sampler
const DEFAULT_SAMPLER_CONFIG = PART_SAMPLER_CONFIGS.piano;

// --- Shared output chain --------------------------------------------------------
const reverb = new Tone.Reverb({ decay: 1.6, preDelay: 0.02, wet: 0.1 });
const master = new Tone.Compressor({
  threshold: -14,
  ratio: 2.5,
  attack: 0.03,
  release: 0.25,
}).toDestination();
reverb.connect(master);

// --- DOM references -------------------------------------------------------------
const tracks = [];
const controlsContainer = document.getElementById("controls");
const songSelect = document.getElementById("songSelect");
const playBtn = document.getElementById("playBtn");
const stopBtn = document.getElementById("stopBtn");
const simBtn = document.getElementById("simBtn");
const humanizeToggle = document.getElementById("humanizeToggle");
const loadingMsg = document.getElementById("loadingMsg");

let simulating = false;
let timer = null;
let lastTick = 0;

const rand = (min, max) => min + Math.random() * (max - min);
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

// Convert MIDI note number + cents offset to a Tone.js note name string
function midiToNoteName(midiNum) {
  const noteNames = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const octave = Math.floor(midiNum / 12) - 1;
  const name = noteNames[midiNum % 12];
  return `${name}${octave}`;
}

function noteFrequency(ev, cents) {
  const midi = ev.midi ?? Tone.Frequency(ev.name).toMidi();
  return Tone.Frequency(midi + cents / 100, "midi").toFrequency();
}

function noteNameWithDetune(ev) {
  const midi = ev.midi ?? Tone.Frequency(ev.name).toMidi();
  return midiToNoteName(midi);
}

// --- Build a sampler for a given part -------------------------------------------
function buildSampler(cfg) {
  const baseUrl = `/samples/${cfg.instrument}/`;
  return new Tone.Sampler({ urls: cfg.urls, baseUrl });
}

// --- Create one track (sampler + effects chain + UI) ----------------------------
function createTrack(partId, data) {
  const cfg = PART_SAMPLER_CONFIGS[partId] ?? DEFAULT_SAMPLER_CONFIG;
  const title = capitalise(partId);

  const sampler = buildSampler(cfg);

  // Chain: sampler -> phrase dynamics gain -> trim -> gate -> reverb
  const dyn = new Tone.Gain(1);
  const trim = new Tone.Volume(cfg.trimDb);
  const gate = new Tone.Gain(1);

  sampler.connect(dyn);
  dyn.connect(trim);
  trim.connect(gate);
  gate.connect(reverb);

  const baseBpm = Math.round(data.header?.tempos?.[0]?.bpm ?? 120);
  const events = prepareEvents(
    data.tracks.flatMap((track) => track.notes),
    cfg.strum
  );
  const lastEnd = events.reduce((max, e) => Math.max(max, e.time + e.duration), 0);

  const track = {
    partId,
    sampler,
    dyn,
    trim,
    gate,
    swell: cfg.swell,
    events,
    lastEnd,
    baseBpm,
    editRatio: 1,
    editCents: 0,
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

  // --- Build per-track UI -------------------------------------------------------
  const div = document.createElement("div");
  div.className = "track";
  div.innerHTML = `
    <div class="track-header">
      <strong>${title}</strong>
      <span class="instrument-badge">${capitalise(cfg.instrument)}</span>
      <label class="mute-label">
        <input type="checkbox" class="mute-toggle" /> Mute
      </label>
    </div>
    <div class="control vol-row">
      <label>Volume</label>
      <input type="range" min="-40" max="6" value="0" step="1" class="vol-slider" />
      <span class="vol-val slider-val">0 dB</span>
    </div>
    <div class="control tempo-row">
      <label>Tempo</label>
      <input type="range" min="0" max="200" value="100" step="1" class="tempo-slider" />
      <span class="tempo-val slider-val">100% (${baseBpm} BPM)</span>
    </div>
    <div class="control pitch-row">
      <label>Pitch</label>
      <input type="range" min="0" max="200" value="100" step="1" class="pitch-slider" />
      <span class="pitch-val slider-val">100% (0.0 st)</span>
    </div>
  `;

  // Volume slider
  const volSlider = div.querySelector(".vol-slider");
  const volVal = div.querySelector(".vol-val");
  volSlider.addEventListener("input", (e) => {
    const db = Number(e.target.value);
    trim.volume.value = db === -40 ? -Infinity : db + cfg.trimDb;
    volVal.textContent = db === -40 ? "Muted" : `${db} dB`;
  });

  // Mute toggle
  const muteToggle = div.querySelector(".mute-toggle");
  muteToggle.addEventListener("change", (e) => {
    gate.gain.value = e.target.checked ? 0 : 1;
  });

  // Tempo slider
  const tempoSlider = div.querySelector(".tempo-slider");
  const tempoVal = div.querySelector(".tempo-val");
  tempoSlider.addEventListener("input", (e) => {
    const pct = Number(e.target.value);
    track.editRatio = Math.max(pct, MIN_PERCENT) / 100;
    tempoVal.textContent = tempoLabel(track, pct);
  });

  // Pitch slider — uses sampler's detune parameter (in cents)
  const pitchSlider = div.querySelector(".pitch-slider");
  const pitchVal = div.querySelector(".pitch-val");
  pitchSlider.addEventListener("input", (e) => {
    const pct = Number(e.target.value);
    track.editCents = centsFromPercent(pct);
    // Apply detune to sampler directly for immediate effect
    sampler.detune = track.editCents;
    pitchVal.textContent = formatPitchPercent(pct);
  });

  Object.assign(track, { div, volSlider, tempoSlider, tempoVal, pitchSlider, pitchVal, muteToggle });
  controlsContainer.appendChild(div);
  return track;
}

// --- Dispose all tracks ---------------------------------------------------------
function disposeTracks() {
  for (const t of tracks) {
    t.sampler.dispose();
    t.dyn.dispose();
    t.trim.dispose();
    t.gate.dispose();
  }
  tracks.length = 0;
}

function loadSong(song) {
  stopAll();
  disposeTracks();
  controlsContainer.innerHTML = "";
  if (loadingMsg) {
    loadingMsg.style.display = "block";
    loadingMsg.textContent = "Loading samples…";
  }
  playBtn.disabled = true;
  simBtn.disabled = true;
  song.parts.forEach(({ id, data }) => tracks.push(createTrack(id, data)));

  // Tone.loaded() resolves once every Sampler's buffers have finished fetching
  Tone.loaded().then(() => {
    if (loadingMsg) loadingMsg.style.display = "none";
    playBtn.disabled = false;
    simBtn.disabled = false;
  }).catch((err) => {
    console.error("Sample loading error:", err);
    if (loadingMsg) loadingMsg.textContent = `Failed to load samples: ${err.message}`;
  });
}

// --- Playback engine ------------------------------------------------------------
function trackRate(t) {
  return t.editRatio * t.factor;
}

function trackPitchCents(t) {
  return t.editCents + t.simCents;
}

function setGate(t, value, when) {
  t.gate.gain.cancelScheduledValues(when);
  // When closing the gate (value=0) always silence; when opening, respect the mute toggle
  const actual = value === 0 ? 0 : (t.muteToggle.checked ? 0 : 1);
  t.gate.gain.setValueAtTime(actual, when);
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
    const level = humanize ? phraseDynamics(t, origNow) : 1;
    t.dyn.gain.cancelScheduledValues(now);
    t.dyn.gain.setValueAtTime(level, now);

    const cents = trackPitchCents(t);
    // Update sampler detune so playback pitch follows simulation
    t.sampler.detune = cents;

    const horizon = origNow + LOOKAHEAD * t.rate;

    while (t.idx < t.events.length && t.events[t.idx].playTime < horizon) {
      const ev = t.events[t.idx++];
      const idealWhen = now + Math.max(0, ev.playTime - origNow) / t.rate;
      const idealDuration = ev.duration / t.rate;
      const curvedVelocity = Math.pow(ev.velocity ?? 0.8, VELOCITY_CURVE);

      // Get note name for sampler
      const noteName = noteNameWithDetune(ev);

      if (humanize) {
        const timeJitter = t.timeWander + bell() * HUMAN_TIME_JITTER;
        const pitchJitterCents = t.pitchWander + bell() * HUMAN_PITCH_JITTER;
        const when = Math.max(now, idealWhen + timeJitter);
        const velocity = Math.min(1, Math.max(0.05, curvedVelocity * (1 + bell() * HUMAN_VELOCITY_JITTER)));
        const duration = Math.max(0.01, idealDuration * (1 + bell() * HUMAN_DURATION_JITTER));
        // Temporarily apply extra pitch jitter via detune offset
        // (we accumulate the jitter into the global detune, which is per-note)
        // For sampler we trigger using the note name; detune is on the whole sampler
        t.sampler.triggerAttackRelease(noteName, duration, when, velocity);
      } else {
        t.sampler.triggerAttackRelease(noteName, idealDuration, Math.max(now, idealWhen), curvedVelocity);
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
    t.muteToggle.disabled = sim;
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
    t.sampler.releaseAll();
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
    t.sampler.detune = t.editCents;
    t.tempoVal.textContent = tempoLabel(t, Number(t.tempoSlider.value));
    t.pitchVal.textContent = formatPitchPercent(Number(t.pitchSlider.value));
  });

  setUiForMode(false);
}

// --- Song selector and buttons --------------------------------------------------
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
