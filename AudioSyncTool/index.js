import * as Tone from "tone";

// Import your 4 MIDI JSON files
import brassData from "./beethoven_molto_vivace/brass.json";
import stringsData from "./beethoven_molto_vivace/strings.json";
import woodwindsData from "./beethoven_molto_vivace/woodwinds.json";
import percussionData from "./beethoven_molto_vivace/percussion.json";

const files = [
  { name: "Brass", data: brassData },
  { name: "Strings", data: stringsData },
  { name: "Woodwinds", data: woodwindsData },
  { name: "Percussion", data: percussionData },
];

// --- Scheduler settings -----------------------------------------------------
const LOOKAHEAD = 0.12;        // seconds of audio scheduled ahead of the playhead
const TICK_MS = 25;            // how often the scheduler runs
const SIM_MIN_FACTOR = 0.8;    // simulated tempo can drift to 80% ...
const SIM_MAX_FACTOR = 1.25;   // ... up to 125% of the current tempo
const SIM_RETARGET_MIN = 2;    // seconds between new random tempo targets
const SIM_RETARGET_MAX = 5;
const SIM_SMOOTHING = 1.2;     // seconds for a part's tempo to move toward its target

const tracks = [];
const controlsContainer = document.getElementById("controls");
const playBtn = document.getElementById("playBtn");
const stopBtn = document.getElementById("stopBtn");
const simBtn = document.getElementById("simBtn");

let simulating = false;
let timer = null;
let lastTick = 0;

// --- 1. Build synths, note lists, and UI for each file ----------------------
files.forEach((file) => {
  const synth = new Tone.PolySynth(Tone.Synth, { maxPolyphony: 64 });
  // Gate sits between the synth and the speakers so pending notes can be
  // silenced instantly when playback stops.
  const gate = new Tone.Gain(1).toDestination();
  synth.connect(gate);

  const baseBpm = Math.round(file.data.header?.tempos?.[0]?.bpm ?? 120);

  // Notes use absolute times (seconds) from the MIDI tempo map.
  const events = file.data.tracks
    .flatMap((track) => track.notes)
    .sort((a, b) => a.time - b.time);
  const lastEnd = events.reduce((max, e) => Math.max(max, e.time + e.duration), 0);

  const track = {
    synth,
    gate,
    events,
    lastEnd,
    baseBpm,
    editBpm: baseBpm,   // tempo from the slider (edit mode)
    factor: 1,          // simulation multiplier (1 = unchanged)
    targetFactor: 1,
    nextRetargetAt: 0,
    simActive: false,   // whether this part is drifting during simulation
    // playhead state
    idx: 0,
    origPos: 0,         // position in the song (seconds of original timeline)
    lastReal: 0,        // audio-clock time at which origPos was measured
    rate: 1,            // current playback rate
    done: false,
  };
  tracks.push(track);

  // Build UI for this track
  const div = document.createElement("div");
  div.className = "track";
  div.innerHTML = `
    <strong>${file.name}</strong>
    <div class="control">
      <label>Volume:</label>
      <input type="range" min="-40" max="6" value="0" step="1" class="vol-slider" />
      <span class="vol-val">0 dB</span>
    </div>
    <div class="control">
      <label>Tempo:</label>
      <input type="range" min="40" max="240" value="${baseBpm}" step="1" class="tempo-slider" />
      <span class="tempo-val">${baseBpm} BPM</span>
    </div>
  `;

  // Volume listener (in decibels)
  const volSlider = div.querySelector(".vol-slider");
  const volVal = div.querySelector(".vol-val");
  volSlider.addEventListener("input", (e) => {
    const db = Number(e.target.value);
    // Mute completely if dragged all the way left
    synth.volume.value = db === -40 ? -Infinity : db;
    volVal.textContent = db === -40 ? "Muted" : `${db} dB`;
  });

  // Tempo listener: the playhead re-reads the rate on every tick, so changes
  // take effect smoothly during edit-mode playback.
  const tempoSlider = div.querySelector(".tempo-slider");
  const tempoVal = div.querySelector(".tempo-val");
  tempoSlider.addEventListener("input", (e) => {
    track.editBpm = Number(e.target.value);
    tempoVal.textContent = `${e.target.value} BPM`;
  });

  Object.assign(track, { volSlider, tempoSlider, tempoVal });
  controlsContainer.appendChild(div);
});

// --- 2. Playback engine ------------------------------------------------------

function trackRate(t) {
  return (t.editBpm / t.baseBpm) * t.factor;
}

function setGate(t, value, when) {
  t.gate.gain.cancelScheduledValues(when);
  t.gate.gain.setValueAtTime(value, when);
}

// Each part keeps its own playhead. Every tick we advance the playhead by the
// current rate and schedule any notes that fall inside the lookahead window.
// Because the rate is re-read every tick, tempo changes are continuous.
function tick() {
  const now = Tone.now();

  if (simulating) updateSimulation(now - lastTick, now);
  lastTick = now;

  let anyPlaying = false;

  for (const t of tracks) {
    if (t.done) continue;

    const origNow = t.origPos + t.rate * (now - t.lastReal);
    t.rate = trackRate(t);
    t.origPos = origNow;
    t.lastReal = now;

    const horizon = origNow + LOOKAHEAD * t.rate;
    while (t.idx < t.events.length && t.events[t.idx].time < horizon) {
      const ev = t.events[t.idx++];
      const when = now + Math.max(0, ev.time - origNow) / t.rate;
      // Scale note duration so notes don't overlap when sped up or cut short when slowed down
      t.synth.triggerAttackRelease(
        ev.name,
        ev.duration / t.rate,
        when,
        ev.velocity ?? 0.8
      );
    }

    if (t.idx >= t.events.length && origNow > t.lastEnd) {
      t.done = true;
    } else {
      anyPlaying = true;
    }

    if (simulating) {
      t.tempoVal.textContent = `${Math.round(t.editBpm * t.factor)} BPM`;
    }
  }

  if (!anyPlaying) stopAll();
}

// Smoothly move each simulated part's tempo factor toward a random target.
// Targets are re-rolled every few seconds, and exponential easing keeps the
// change continuous, so there are no jumps in pitch or timing.
function updateSimulation(dt, now) {
  const k = 1 - Math.exp(-dt / SIM_SMOOTHING);
  for (const t of tracks) {
    if (!t.simActive) continue;
    if (now >= t.nextRetargetAt) {
      t.targetFactor = SIM_MIN_FACTOR + Math.random() * (SIM_MAX_FACTOR - SIM_MIN_FACTOR);
      t.nextRetargetAt =
        now + SIM_RETARGET_MIN + Math.random() * (SIM_RETARGET_MAX - SIM_RETARGET_MIN);
    }
    t.factor += (t.targetFactor - t.factor) * k;
  }
}

function setUiForMode(sim) {
  playBtn.disabled = sim;
  simBtn.textContent = sim ? "Stop Simulation" : "Simulate";
  tracks.forEach((t) => {
    t.volSlider.disabled = sim;
    t.tempoSlider.disabled = sim;
  });
}

async function startPlayback(sim) {
  await Tone.start();
  stopAll();

  const now = Tone.now();
  simulating = sim;

  // For simulation, choose which parts drift. At least one part always does.
  const chosen = tracks.map(() => sim && Math.random() < 0.6);
  if (sim && !chosen.includes(true)) {
    chosen[Math.floor(Math.random() * tracks.length)] = true;
  }

  tracks.forEach((t, i) => {
    t.editBpm = Number(t.tempoSlider.value);
    t.simActive = chosen[i];
    t.factor = 1;
    t.targetFactor = 1;
    t.nextRetargetAt = now;
    t.idx = 0;
    t.origPos = 0;
    t.lastReal = now;
    t.rate = trackRate(t);
    t.done = false;
    setGate(t, 1, now);
  });

  setUiForMode(sim);

  lastTick = now;
  timer = setInterval(tick, TICK_MS);
  tick();
}

// Stops playback or simulation and resets the song to the beginning.
function stopAll() {
  if (timer) clearInterval(timer);
  timer = null;
  simulating = false;

  const now = Tone.now();
  tracks.forEach((t) => {
    setGate(t, 0, now);      // silence anything already scheduled
    t.synth.releaseAll();    // stop notes that are ringing
    t.idx = 0;
    t.origPos = 0;
    t.done = false;
    t.simActive = false;
    t.factor = 1;
    t.rate = trackRate(t);
    t.tempoVal.textContent = `${t.tempoSlider.value} BPM`;
  });

  setUiForMode(false);
}

// --- 3. Buttons ----------------------------------------------------------------

playBtn.addEventListener("click", () => startPlayback(false));

stopBtn.addEventListener("click", () => stopAll());

simBtn.addEventListener("click", () => {
  if (simulating) stopAll();
  else startPlayback(true);
});
