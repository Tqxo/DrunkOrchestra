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

const players = [];
const controlsContainer = document.getElementById("controls");

// 1. Setup synths, parts, and UI sliders for each file
files.forEach((file) => {
  const synth = new Tone.PolySynth(Tone.Synth, { maxPolyphony: 64 }).toDestination();
  const baseBpm = Math.round(file.data.header?.tempos?.[0]?.bpm ?? 120);
  const allNotes = file.data.tracks.flatMap((track) => track.notes);

  const part = new Tone.Part((time, event) => {
    // Scale note duration so notes don't overlap when sped up or cut short when slowed down
    const scaledDuration = event.duration / part.playbackRate;
    synth.triggerAttackRelease(
      event.name,
      scaledDuration,
      time,
      event.velocity ?? 0.8
    );
  }, allNotes);

  part.loop = false;
  players.push({ synth, part, baseBpm });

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

  // Update the BPM text immediately while dragging, 
  // but only recalculate Tone.Part when the user releases the slider
  const tempoSlider = div.querySelector(".tempo-slider");
  const tempoVal = div.querySelector(".tempo-val");

  tempoSlider.addEventListener("input", (e) => {
    tempoVal.textContent = `${e.target.value} BPM`;
  });

  tempoSlider.addEventListener("change", (e) => {
    const targetBpm = Number(e.target.value);
    part.playbackRate = targetBpm / baseBpm;
  });

  controlsContainer.appendChild(div);
});

// 2. Global Play / Stop
document.getElementById("playBtn").addEventListener("click", async () => {
  await Tone.start();
  const transport = Tone.getTransport();
  transport.stop();

  // Start all 4 parts at timestamp 0
  players.forEach(({ part }) => {
    part.stop();
    part.start(0);
  });

  transport.start();
});

document.getElementById("stopBtn").addEventListener("click", () => {
  const transport = Tone.getTransport();
  transport.stop();
  players.forEach(({ synth, part }) => {
    part.stop();
    synth.releaseAll(); // Immediately silence any ringing notes
  });
});