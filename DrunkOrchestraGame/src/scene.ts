import { GlowFilter } from "pixi-filters";
import { Container, Sprite, AnimatedSprite, Assets, type Application, Text, TextStyle, Graphics, type Ticker, type Texture } from "pixi.js";
import gsap from "gsap";
import * as Tone from "tone";
import { RetentionMeter, GameOverScreen, WinScreen, DEFAULT_DRAIN_RATE, DEFAULT_FILL_RATE, DEFAULT_CLEAR_BONUS } from "./retention.ts";
import {
  OrchestraAudioEngine,
  SONGS,
  type DriftParameter,
  type FixResult,
  type SongInfo,
} from "./audioEngine.ts";
import { PauseOverlay, SongMenu, HowToPlayScreen } from "./overlays.ts";

const GESTURE_TO_PARAM: Record<string, DriftParameter> = {
  palm: "pitch",
  thumbsUp: "tempo",
  peace: "volume",
};

const ISSUE_DISPLAY: Record<DriftParameter, { text: string; color: number }> = {
  pitch: { text: "✋ PITCH!", color: 0xfbbf24 },
  tempo: { text: "👍 TEMPO!", color: 0x38bdf8 },
  volume: { text: "✌️ VOLUME!", color: 0xf472b6 },
};

const SECTION_INSTRUMENTS = [
  { name: "Brass", instrument: "Trumpet" },
  { name: "Strings", instrument: "Violin" },
  { name: "Woodwinds", instrument: "Flute" },
  { name: "Piano", instrument: "Piano" },
  { name: "Percussion", instrument: "Xylophone" },
] as const;

export interface OrchestraUI {
  sectionDisplay: Text;
  gestureDisplay: Text;
  updateSection: (section: number) => void;
  updateGesture: (gesture: string) => void;
  onSectionChange?: (section: number) => void;
  onGestureChange?: (gesture: string) => void;
}

function createOrchestraUI(app: Application): OrchestraUI {
  const container = new Container();
  container.zIndex = 1000;

  // Section display (left hand) - top center
  const sectionStyle = new TextStyle({
    fontFamily: '"Geist Pixel", monospace',
    fontSize: 48,
    fontWeight: "bold",
    fill: 0x4ade80,
    stroke: { color: 0x000000, width: 4 },
    align: "center",
  });

  const sectionLabelStyle = new TextStyle({
    fontFamily: '"Geist Pixel", monospace',
    fontSize: 18,
    fontWeight: "bold",
    fill: 0xffffff,
    stroke: { color: 0x000000, width: 2 },
    align: "center",
  });

  const sectionLabel = new Text({ text: "SECTION", style: sectionLabelStyle });
  sectionLabel.anchor.set(0.5);
  sectionLabel.x = app.screen.width / 2;
  sectionLabel.y = 40;
  sectionLabel.roundPixels = true;
  container.addChild(sectionLabel);

  const sectionDisplay = new Text({ text: "1", style: sectionStyle });
  sectionDisplay.anchor.set(0.5);
  sectionDisplay.x = app.screen.width / 2;
  sectionDisplay.y = 80;
  sectionDisplay.roundPixels = true;
  container.addChild(sectionDisplay);

  // Section indicator bar (5 sections)
  const sectionBar = new Graphics();
  const barWidth = 300;
  const barHeight = 8;
  const barX = app.screen.width / 2 - barWidth / 2;
  const barY = 120;
  sectionBar.roundRect(barX, barY, barWidth, barHeight, 4);
  sectionBar.fill({ color: 0x1a1a2e, alpha: 0.9 });
  sectionBar.stroke({ width: 2, color: 0x4a4a6a, alpha: 0.8 });
  container.addChild(sectionBar);

  const sectionFill = new Graphics();
  container.addChild(sectionFill);

  // Gesture display (right hand) - top right
  const gestureStyle = new TextStyle({
    fontFamily: '"Geist Pixel", monospace',
    fontSize: 38,
    fontWeight: "bold",
    fill: 0xf87171,
    stroke: { color: 0x000000, width: 4 },
    align: "right",
  });

  const gestureLabelStyle = new TextStyle({
    fontFamily: '"Geist Pixel", monospace',
    fontSize: 16,
    fontWeight: "bold",
    fill: 0xffffff,
    stroke: { color: 0x000000, width: 2 },
    align: "right",
  });

  const gestureLabel = new Text({ text: "RIGHT HAND MODE", style: gestureLabelStyle });
  gestureLabel.anchor.set(1, 0);
  gestureLabel.x = app.screen.width - 20;
  gestureLabel.y = 40;
  gestureLabel.roundPixels = true;
  container.addChild(gestureLabel);

  const gestureDisplay = new Text({ text: "—", style: gestureStyle });
  gestureDisplay.anchor.set(1, 0);
  gestureDisplay.x = app.screen.width - 20;
  gestureDisplay.y = 70;
  gestureDisplay.roundPixels = true;
  container.addChild(gestureDisplay);

  // Gesture legend
  const legendStyle = new TextStyle({
    fontFamily: '"Geist Pixel", monospace',
    fontSize: 19,
    fill: 0xaaaaaa,
    stroke: { color: 0x000000, width: 2 },
    align: "right",
  });

  const legendText = "✋ Palm = Pitch  👍 Thumbs Up = Tempo  ✌️ Peace = Volume";
  const legendDisplay = new Text({ text: legendText, style: legendStyle });
  legendDisplay.anchor.set(1, 0);
  legendDisplay.x = app.screen.width - 20;
  legendDisplay.y = 130;
  legendDisplay.roundPixels = true;
  container.addChild(legendDisplay);

  function updateSection(section: number): void {
    const clampedSection = Math.min(Math.max(section, 1), 5);
    const info = SECTION_INSTRUMENTS[clampedSection - 1];
    sectionDisplay.text = info ? `${clampedSection} · ${info.name}` : clampedSection.toString();

    // Update section fill bar
    sectionFill.clear();
    const fillWidth = (clampedSection / 5) * barWidth;
    sectionFill.roundRect(barX, barY, fillWidth, barHeight, 4);
    const hue = ((clampedSection - 1) / 5) * 120; // Green to yellow
    sectionFill.fill({ color: `hsl(${hue}, 80%, 50%)`, alpha: 0.9 });

    ui.onSectionChange?.(clampedSection);
  }

  function updateGesture(gesture: string): void {
    const gestureNames: Record<string, string> = {
      'palm': '✋ PITCH',
      'thumbsUp': '👍 TEMPO',
      'peace': '✌️ VOLUME',
      'unknown': '—'
    };
    gestureDisplay.text = gestureNames[gesture] || gesture;
    ui.onGestureChange?.(gesture);
  }

  const ui: OrchestraUI = {
    sectionDisplay,
    gestureDisplay,
    updateSection,
    updateGesture,
  };

  // Initial update
  updateSection(1);
  updateGesture('unknown');

  // Handle resize
  const handleResize = () => {
    sectionLabel.x = app.screen.width / 2;
    sectionLabel.y = 40;
    sectionDisplay.x = app.screen.width / 2;
    sectionDisplay.y = 80;

    const newBarWidth = Math.min(300, app.screen.width - 40);
    const newBarX = app.screen.width / 2 - newBarWidth / 2;
    sectionBar.clear();
    sectionBar.roundRect(newBarX, barY, newBarWidth, barHeight, 4);
    sectionBar.fill({ color: 0x1a1a2e, alpha: 0.9 });
    sectionBar.stroke({ width: 2, color: 0x4a4a6a, alpha: 0.8 });
    updateSection(parseInt(sectionDisplay.text) || 1);

    gestureLabel.x = app.screen.width - 20;
    gestureDisplay.x = app.screen.width - 20;
    legendDisplay.x = app.screen.width - 20;
  };

  app.renderer.on("resize", handleResize);

  return ui;
}

export function createScene(app: Application): Container {
  const scene = new Container();

  // Background
  const bg = Sprite.from(Assets.get("background"));
  bg.width = app.screen.width;
  bg.height = app.screen.height;
  bg.texture.source.scaleMode = "nearest";

  // let crowd_sprites = ["crowd-center", "crowd-left", "crowd-right"];
  // for (const sprite of crowd_sprite) {
    
  // }
  const center = Sprite.from(Assets.get("crowd-center"));
  center.width = app.screen.width;
  center.height = app.screen.height;
  center.texture.source.scaleMode = "nearest";

  const right = Sprite.from(Assets.get("crowd-right"));
  right.width = app.screen.width;
  right.height = app.screen.height;
  right.texture.source.scaleMode = "nearest";
  
  const left = Sprite.from(Assets.get("crowd-left"));
  left.width = app.screen.width;
  left.height = app.screen.height;
  left.texture.source.scaleMode = "nearest";

  let elapsed = 0;
  
  app.ticker.add((ticker) => {
    const dt = ticker.deltaTime / 60; // Frame delta in seconds
    elapsed += dt;

    right.y = Math.sin(elapsed * 1.8) * 20 + 20;
    center.y = Math.sin(elapsed * 2) * 20 + 20;
    left.y = Math.sin(elapsed * 2.2) * 20 + 20;
  });


  scene.addChild(bg, center, right, left);

  // Orchestra UI (section + gesture displays)
  const orchestraUI = createOrchestraUI(app);
  scene.addChild(orchestraUI.sectionDisplay.parent!); // Add the container

  // Audience Retention Meter - positioned on right side
  const meterWidth = 60;
  const meterHeight = 400;
  const meterX = app.screen.width - meterWidth - 40;
  const meterY = (app.screen.height - meterHeight) / 2;

  const retentionMeter = new RetentionMeter({
    x: meterX,
    y: meterY,
    width: meterWidth,
    height: meterHeight,
    initialValue: 100,
    minValue: 0,
    maxValue: 100,
    drainRate: DEFAULT_DRAIN_RATE,
    fillRate: DEFAULT_FILL_RATE,
  });

  scene.addChild(retentionMeter);

  // Audio engine (5 sections = Brass, Strings, Woodwinds, Piano, Percussion).
  // The song itself is chosen on the start menu; see onSongSelected below.
  const audioEngine = new OrchestraAudioEngine();
  let audioStarted = false;
  let audioDisposed = false;
  let currentSong: SongInfo | null = null;
  let inMenu = true; // song-selection screen is up
  let paused = false; // Esc pause is active

  // --- Song timer & high scores -----------------------------------------------
  // Bottom right shows "MM:SS (PP%)": time survived this run and how far through the
  // song it is. Each song's best time survived is kept in localStorage. The timer turns
  // green once this run beats the song's previous best.
  const HIGH_SCORE_STORAGE_KEY = "drunkOrchestra.highScores";
  const TIMER_COLOR = 0xffffff;
  const TIMER_HIGH_SCORE_COLOR = 0x4ade80;

  /** songId -> best time survived, in whole seconds. */
  const highScores: Record<string, number> = (() => {
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem(HIGH_SCORE_STORAGE_KEY) ?? "{}");
      return parsed && typeof parsed === "object" ? (parsed as Record<string, number>) : {};
    } catch {
      return {}; // storage blocked or corrupt: start fresh
    }
  })();

  const getHighScore = (songId: string): number => {
    const best = highScores[songId];
    return typeof best === "number" && Number.isFinite(best) && best > 0 ? best : 0;
  };

  const saveHighScore = (songId: string, seconds: number) => {
    highScores[songId] = seconds;
    try {
      localStorage.setItem(HIGH_SCORE_STORAGE_KEY, JSON.stringify(highScores));
    } catch {
      // Storage unavailable (e.g. private mode): the score still counts for this session.
    }
  };

  /** Whole seconds as MM:SS (minutes keep counting past 59, e.g. 61:05). */
  const formatTime = (seconds: number): string => {
    const total = Math.max(0, Math.floor(seconds));
    const mm = String(Math.floor(total / 60)).padStart(2, "0");
    const ss = String(total % 60).padStart(2, "0");
    return `${mm}:${ss}`;
  };

  /** Percentage through the song, rounded down. */
  const formatProgress = (progress: number): string =>
    `${Math.floor(Math.min(1, Math.max(0, progress)) * 100)}%`;

  let runActive = false; // a run is being timed (from song start until game over / song end)
  let runPreviousBest = 0; // the song's best before this run started (0 = none yet)
  let runBeatBest = false; // this run has beaten runPreviousBest
  let lastRunNewHighScore = false; // the run that just ended set a new high score
  let lastRunResult: { survived: string; newHighScore: boolean; best: string } | null = null;

  const timerStyle = new TextStyle({
    fontFamily: '"Geist Pixel", monospace',
    fontSize: 20,
    fontWeight: "bold",
    fill: TIMER_COLOR,
    stroke: { color: 0x000000, width: 4 },
    align: "right",
  });
  const timerText = new Text({ text: "00:00 (0%)", style: timerStyle });
  timerText.anchor.set(1, 0.5);
  timerText.zIndex = 1000;
  timerText.visible = false;
  scene.addChild(timerText);

  const bestTimeText = new Text({
    text: "",
    style: new TextStyle({
      fontFamily: '"Geist Pixel", monospace',
      fontSize: 13,
      fontWeight: "bold",
      fill: 0xaaaaaa,
      stroke: { color: 0x000000, width: 3 },
      align: "right",
    }),
  });
  bestTimeText.anchor.set(1, 0.5);
  bestTimeText.zIndex = 1000;
  bestTimeText.visible = false;
  scene.addChild(bestTimeText);

  const positionTimer = () => {
    timerText.position.set(app.screen.width - 20, app.screen.height - 32);
    bestTimeText.position.set(app.screen.width - 20, app.screen.height - 56);
  };
  positionTimer();

  /** Refreshes the timer; runs every frame (see app.ticker below). */
  const updateTimer = () => {
    if (!currentSong || inMenu) {
      timerText.visible = false;
      bestTimeText.visible = false;
      return;
    }
    // Before this song's first start (e.g. while it loads) the engine still holds the
    // previous run's frozen values, so show a fresh 00:00 (0%) instead.
    const elapsed = audioStarted ? audioEngine.getElapsedSeconds() : 0;
    const progress = audioStarted ? audioEngine.getProgress() : 0;
    if (runActive && !runBeatBest && runPreviousBest > 0 && Math.floor(elapsed) > runPreviousBest) {
      runBeatBest = true;
    }

    const text = `${formatTime(elapsed)} (${formatProgress(progress)})`;
    if (timerText.text !== text) timerText.text = text;
    const color = runBeatBest ? TIMER_HIGH_SCORE_COLOR : TIMER_COLOR;
    if (timerText.style.fill !== color) timerText.style.fill = color;

    const best = getHighScore(currentSong.id);
    const bestText = `BEST ${best > 0 ? formatTime(best) : "--:--"}`;
    if (bestTimeText.text !== bestText) bestTimeText.text = bestText;

    timerText.visible = true;
    bestTimeText.visible = true;
  };
  app.ticker.add(updateTimer);

  /** Starts timing a run of the current song (call right after the song starts). */
  const beginRun = () => {
    runActive = !!currentSong;
    runPreviousBest = currentSong ? getHighScore(currentSong.id) : 0;
    runBeatBest = false;
    lastRunNewHighScore = false;
    lastRunResult = null;
  };

  /**
   * Ends the run (on game over or when the song finishes): saves a new best for the
   * song if this run lasted longer, and returns the summary for the game over screen.
   * Call after audioEngine.stop() so the time and progress are frozen.
   */
  const finishRun = () => {
    if (!runActive || !currentSong) return lastRunResult;
    runActive = false;

    const survivedSeconds = Math.floor(audioEngine.getElapsedSeconds());
    const previousBest = getHighScore(currentSong.id);
    if (survivedSeconds > previousBest) {
      saveHighScore(currentSong.id, survivedSeconds);
    }
    // Only counts as "reached" when there was an earlier best to beat.
    const newHighScore = previousBest > 0 && survivedSeconds > previousBest;
    runBeatBest = newHighScore; // keep the timer green/white consistent with the result
    lastRunNewHighScore = newHighScore;
    lastRunResult = {
      survived: `${formatTime(survivedSeconds)} (${formatProgress(audioEngine.getProgress())})`,
      newHighScore,
      best: formatTime(getHighScore(currentSong.id)),
    };
    updateTimer();
    return lastRunResult;
  };

  // Audio status bar at bottom center
  const audioStatusStyle = new TextStyle({
    fontFamily: '"Geist Pixel", monospace',
    fontSize: 15,
    fontWeight: "bold",
    fill: 0xffffff,
    stroke: { color: 0x000000, width: 3 },
    align: "center",
  });
  const audioStatusText = new Text({
    text: "Choose a song to begin",
    style: audioStatusStyle,
  });
  audioStatusText.anchor.set(0.5);
  audioStatusText.x = app.screen.width / 2;
  audioStatusText.y = app.screen.height - 32;
  audioStatusText.zIndex = 1000;
  audioStatusText.eventMode = "static";
  audioStatusText.cursor = "pointer";
  scene.addChild(audioStatusText);

  const updateAudioStatus = () => {
    const title = currentSong?.title;
    if (!title) {
      audioStatusText.text = "Choose a song to begin";
    } else if (!audioEngine.isLoaded()) {
      audioStatusText.text = `Loading ${title}...`;
    } else if (paused) {
      audioStatusText.text = `❚❚ ${title} paused (press any key to resume)`;
    } else if (audioEngine.isPlaying()) {
      audioStatusText.text = `♪ Playing: ${title} (click or Esc to pause)`;
    } else if (retentionMeter.isGameOver()) {
      audioStatusText.text = `■ ${title} — the show's over`;
    } else if (audioStarted) {
      audioStatusText.text = lastRunNewHighScore
        ? `■ ${title} finished — HIGH SCORE REACHED! (click to replay)`
        : `■ ${title} finished (click to replay)`;
    } else {
      audioStatusText.text = `♪ ${title} ready — click anywhere to start`;
    }
  };

  const tryStartAudio = async () => {
    if (audioDisposed || inMenu || paused || retentionMeter.isGameOver()) return;
    if (!audioEngine.isLoaded()) return;
    try {
      await audioEngine.start(false);
      audioStarted = true;
      beginRun();
      audienceTimer = AUDIENCE_START_DELAY; // give the crowd a moment before it reacts
      happySeconds = 0; // good items wait GOOD_PROJECTILE_DELAY seconds into each song
      updateAudioStatus();
    } catch (err) {
      console.warn("Waiting for user gesture to start audio:", err);
      updateAudioStatus();
    }
  };

  const onFirstGesture = () => {
    if (inMenu || paused) return;
    if (!audioEngine.isPlaying() && !audioStarted) {
      void tryStartAudio();
    }
  };

  window.addEventListener("pointerdown", onFirstGesture);
  window.addEventListener("keydown", onFirstGesture);

  audioStatusText.on("pointerdown", (e) => {
    e.stopPropagation();
    if (!audioEngine.isLoaded()) return;
    if (audioEngine.isPlaying()) {
      pauseGame();
    } else {
      void tryStartAudio();
    }
  });

  // Create 5 orchestra section groups of musicians arranged in a stage arc
  // Piano: 1 solo pianist | Percussion: 1 solo drummer | Woodwinds: 5 flautists | Strings: 5 violists | Brass: 5 trumpeters
  const BUNNY_BASE_SCALE = 3;

  // Per-section musician configuration
  interface SectionConfig {
    instrument: string;      // asset key (e.g., "piano", "oboe", "trumpet", "viola", "drum")
    count: number;           // number of musicians in this section
    offsets: { dx: number; dy: number }[];  // positions relative to group center
    // Animation behavior
    loopAnim?: string;       // animation to loop continuously (e.g., "play")
    cycleAnims?: string[];   // animations to cycle through (e.g., ["cymbal", "hand", "foot"])
  }

  const SECTION_CONFIGS: SectionConfig[] = [
    // Brass (index 0) - 5 trumpeters: loop "play"
    {
      instrument: "trumpet",
      count: 5,
      loopAnim: "play",
      offsets: [
        { dx: -52, dy: -20 },
        { dx: -26, dy: -20 },
        { dx: 0, dy: -20 },
        { dx: 26, dy: -20 },
        { dx: 52, dy: -20 },
      ],
    },
    // Strings (index 1) - 5 violists: cycle "upstroke" <-> "downstroke"
    {
      instrument: "viola",
      count: 5,
      cycleAnims: ["upstroke", "downstroke"],
      offsets: [
        { dx: -52, dy: -10 },
        { dx: -26, dy: -10 },
        { dx: 0, dy: -10 },
        { dx: 26, dy: -10 },
        { dx: 52, dy: -10 },
      ],
    },
    // Woodwinds (index 2) - 5 oboists: loop "play"
    {
      instrument: "oboe",
      count: 5,
      loopAnim: "play",
      offsets: [
        { dx: -52, dy: 0 },
        { dx: -26, dy: 0 },
        { dx: 0, dy: 0 },
        { dx: 26, dy: 0 },
        { dx: 52, dy: 0 },
      ],
    },
    // Piano (index 3) - 1 solo pianist: loop "play"
    {
      instrument: "piano",
      count: 1,
      loopAnim: "play",
      offsets: [
        { dx: 0, dy: 0 },
      ],
    },
    // Percussion (index 4) - 1 solo drummer: cycle "cymbal" -> "hand" -> "foot"
    {
      instrument: "drum",
      count: 1,
      cycleAnims: ["cymbal", "hand", "foot"],
      offsets: [
        { dx: 0, dy: 0 },
      ],
    },
  ];

  const getGroupCenter = (index: number, width: number, height: number) => {
    const stageHalfWidth = Math.min(340, Math.max(190, (width - 480) / 2));
    const centerX = width / 2 + 35;
    const centerY = height * 0.56;
    const t = (index - 2) / 2; // -1 .. 1
    return {
      x: centerX + t * stageHalfWidth,
      y: centerY - (1 - t * t) * 52,
    };
  };

  interface BunnyMember {
    sprite: AnimatedSprite;
    glow: GlowFilter;
    dx: number;
    dy: number;
    // Animation cycling state
    cycleIndex?: number;
    cycleAnims?: string[];
  }

  const bunnyGroups: BunnyMember[][] = [];
  const allBunnies: AnimatedSprite[] = [];

  const bounceGroup = (groupIndex: number, scaleMult = 1.28, durationMs = 150) => {
    const group = bunnyGroups[groupIndex];
    if (!group) return;
    group.forEach(({ sprite }) => sprite.scale.set(BUNNY_BASE_SCALE * scaleMult));
    setTimeout(() => {
      if (audioDisposed) return;
      group.forEach(({ sprite }) => sprite.scale.set(BUNNY_BASE_SCALE));
    }, durationMs);
  };

  // Build groups with per-section musician counts and instruments
  for (let i = 0; i < 5; i++) {
    const groupCenter = getGroupCenter(i, app.screen.width, app.screen.height);
    const group: BunnyMember[] = [];
    const config = SECTION_CONFIGS[i];

    for (let j = 0; j < config.count; j++) {
      const offset = config.offsets[j] ?? { dx: 0, dy: 0 };

      // Determine which animation to start with
      let initialAnimFrames: Texture[];
      let initialLoop = false;
      let cycleAnims: string[] | undefined;

      if (config.loopAnim) {
        // Loop a specific animation (trumpet, oboe, piano)
        initialAnimFrames = Assets.get(config.instrument).animations[config.loopAnim];
        initialLoop = true;
      } else if (config.cycleAnims && config.cycleAnims.length > 0) {
        // Start with first animation in cycle (viola, drum)
        initialAnimFrames = Assets.get(config.instrument).animations[config.cycleAnims[0]];
        initialLoop = false;
        cycleAnims = config.cycleAnims;
      } else {
        // Fallback to idle
        initialAnimFrames = Assets.get(config.instrument).animations["idle"];
        initialLoop = true;
      }

      // Create animated sprite with nearest-neighbor
      const bunny = new AnimatedSprite(initialAnimFrames);
      bunny.anchor.set(0.5);
      bunny.texture.source.scaleMode = "nearest";
      bunny.x = groupCenter.x + offset.dx;
      bunny.y = groupCenter.y + offset.dy;
      bunny.scale.set(BUNNY_BASE_SCALE);
      bunny.eventMode = "static";
      bunny.cursor = "pointer";

      // Configure animation
      bunny.animationSpeed = 0.15;
      bunny.loop = initialLoop;
      bunny.play();

      // Store cycle info for cycling animations
      if (cycleAnims) {
        (bunny as any)._cycleAnims = cycleAnims;
        (bunny as any)._cycleIndex = 0;
      }

      const glowFilter = new GlowFilter();
      glowFilter.outerStrength = 0;
      bunny.filters = [glowFilter];

      bunny.on("pointerover", () => {
        group.forEach((m) => {
          m.glow.outerStrength = 6;
          m.sprite.tint = 0xffff00;
        });
      });

      bunny.on("pointerout", () => {
        const hasIssue = audioEngine.getSectionIssues(i).length > 0;
        group.forEach((m) => {
          m.glow.outerStrength = 0;
          m.sprite.tint = hasIssue ? 0xffb4a2 : 0xffffff;
        });
      });

      bunny.on("pointerdown", () => {
        if (retentionMeter.isGameOver() || inMenu || paused) return;
        if (!audioEngine.hasSection(i)) return; // this song has no part for this section
        orchestraUI.updateSection(i + 1);
        bounceGroup(i, 1.28, 150);
        retentionMeter.setValue(retentionMeter.getValue() + 8);
      });

      scene.addChild(bunny);
      group.push({ sprite: bunny, glow: glowFilter, dx: offset.dx, dy: offset.dy });
      allBunnies.push(bunny);
    }

    bunnyGroups.push(group);
  }

  // Section labels under each group & issue badges above each group
  const sectionLabelStyle = new TextStyle({
    fontFamily: '"Geist Pixel", monospace',
    fontSize: 24,
    fontWeight: "bold",
    fill: 0xffffff,
    stroke: { color: 0x000000, width: 4 },
    align: "center",
  });

  const sectionLabels: Text[] = [];
  const issueBadges: Text[] = [];
  const fixedTimers: Array<ReturnType<typeof setTimeout> | null> = [null, null, null, null, null];
  const previousIssueCounts: number[] = [0, 0, 0, 0, 0]; // Track previous issue count per section

  const issueBadgeStyle = new TextStyle({
    fontFamily: '"Geist Pixel", monospace',
    fontSize: 20,
    fontWeight: "bold",
    fill: 0xfbbf24,
    stroke: { color: 0x000000, width: 3 },
    align: "center",
  });

  for (let i = 0; i < 5; i++) {
    const info = SECTION_INSTRUMENTS[i];
    const groupCenter = getGroupCenter(i, app.screen.width, app.screen.height);

    const label = new Text({
      text: `${info.name}`,
      style: sectionLabelStyle.clone(),
    });
    label.anchor.set(0.5);
    label.x = groupCenter.x;
    label.y = groupCenter.y + 56;
    scene.addChild(label);
    sectionLabels.push(label);

    const badge = new Text({
      text: "",
      style: issueBadgeStyle.clone(),
    });
    badge.anchor.set(0.5, 1);
    badge.x = groupCenter.x;
    badge.y = groupCenter.y - 46;
    badge.visible = false;
    scene.addChild(badge);
    issueBadges.push(badge);
  }

  let currentSection = 1;
  let currentGesture = "unknown";

  const highlightActiveSection = (section: number) => {
    currentSection = section;
    sectionLabels.forEach((label, idx) => {
      label.style.fill = idx + 1 === section ? 0x4ade80 : 0xffffff;
    });
  };

  const BUBBLE_BORDER_COLOR = 0x111827;
  const BUBBLE_SPARK_COLOR = 0xfde047;

  const pickShoutPhrase = (fix: FixResult): string => {
    if (fix.param === "tempo") {
      return fix.direction === "high"
        ? Math.random() < 0.5
          ? "NOT QUITE MY TEMPO!"
          : "SLOW DOWN!"
        : Math.random() < 0.5
          ? "NOT QUITE MY TEMPO!"
          : "HURRY UP!";
    }
    if (fix.param === "pitch") {
      return Math.random() < 0.5 ? "WRONG KEY, STUPID!" : "ARE YOU DEAF?";
    }
    return fix.direction === "low" ? "I CAN'T HEAR YOU!" : "QUIETEN DOWN!";
  };

  const spawnShoutBubble = (fix: FixResult) => {
    const phrase = pickShoutPhrase(fix);

    const bubble = new Container();
    bubble.zIndex = 950;

    const baseAngle = -0.06 - Math.random() * 0.08;
    bubble.rotation = baseAngle;

    const shoutText = new Text({
      text: phrase,
      style: new TextStyle({
        fontFamily: '"Geist Pixel", monospace',
        fontSize: 22,
        fontWeight: "bold",
        fill: 0x111827,
        align: "center",
        wordWrap: true,
        wordWrapWidth: 250,
      }),
    });
    shoutText.anchor.set(0.5);

    const padX = 22;
    const padY = 14;
    const boxW = Math.max(170, shoutText.width + padX * 2);
    const boxH = Math.max(54, shoutText.height + padY * 2);

    // Position next to the top-left camera preview (which ends at x=256, y=196)
    const x = 282 + boxW / 2 + Math.random() * 12;
    const y = 78 + Math.random() * 42;
    bubble.x = x;
    bubble.y = y;

    const bgShape = new Graphics();
    // Drop shadow
    bgShape.roundRect(-boxW / 2 + 5, -boxH / 2 + 6, boxW, boxH, 14);
    bgShape.fill({ color: 0x000000, alpha: 0.55 });

    // Speech bubble body
    bgShape.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, 14);
    bgShape.fill({ color: 0xfffbeb, alpha: 0.98 });
    bgShape.stroke({ width: 4, color: BUBBLE_BORDER_COLOR });

    // Comic tail on the left edge pointing top-left toward the camera preview
    bgShape.poly([
      { x: -boxW / 2 + 2, y: -boxH * 0.05 },
      { x: -boxW / 2 - 24, y: -boxH * 0.28 },
      { x: -boxW / 2 + 2, y: boxH * 0.2 },
    ]);
    bgShape.fill({ color: 0xfffbeb, alpha: 0.98 });
    bgShape.stroke({ width: 4, color: BUBBLE_BORDER_COLOR });

    bubble.addChild(bgShape);
    bubble.addChild(shoutText);

    // Sparkle burst around the bubble
    const sparks = new Graphics();
    for (let s = 0; s < 8; s++) {
      const a = (s / 8) * Math.PI * 2;
      const r1 = Math.max(boxW, boxH) * 0.45;
      const r2 = r1 + 14 + Math.random() * 12;
      sparks.moveTo(Math.cos(a) * r1, Math.sin(a) * r1);
      sparks.lineTo(Math.cos(a) * r2, Math.sin(a) * r2);
    }
    sparks.stroke({ width: 3, color: BUBBLE_SPARK_COLOR, alpha: 0.9 });
    bubble.addChildAt(sparks, 0);

    scene.addChild(bubble);

    bubble.scale.set(0.2);
    bubble.alpha = 0;

    gsap
      .timeline({
        onComplete: () => {
          if (!bubble.destroyed) {
            bubble.destroy({ children: true });
          }
        },
      })
      .to(bubble, { alpha: 1, duration: 0.1 })
      .to(bubble.scale, { x: 1.12, y: 1.12, duration: 0.16, ease: "back.out(2.5)" }, "<")
      .to(bubble.scale, { x: 1, y: 1, duration: 0.1, ease: "power2.out" })
      .to(bubble, { rotation: baseAngle + 0.04, duration: 0.12, yoyo: true, repeat: 1 }, "<")
      .to(sparks, { alpha: 0, duration: 0.25 }, "<")
      .to(sparks.scale, { x: 1.35, y: 1.35, duration: 0.25 }, "<")
      .to(bubble, { alpha: 0, y: y - 18, duration: 0.28, ease: "power2.in" }, "+=0.75")
      .to(bubble.scale, { x: 0.85, y: 0.85, duration: 0.28, ease: "power2.in" }, "<");
  };

  // --- Audience reactions -----------------------------------------------------
  // While a song plays, the crowd heckles from the bottom of the screen: praise when
  // the satisfaction meter is high, boos when it is low, and nothing in between.
  const AUDIENCE_PRAISE_AT = 65; // meter value at or above which the crowd cheers
  const AUDIENCE_BOO_AT = 40; // meter value at or below which the crowd boos
  const AUDIENCE_START_DELAY = 3; // seconds of quiet after a song starts
  const AUDIENCE_MAX_BUBBLES = 3;

  const PRAISE_PHRASES = [
    "BRAVO!",
    "ENCORE!",
    "MAGNIFICENT!",
    "BRAVISSIMO!",
    "WHAT A SHOW!",
    "*CLAP CLAP CLAP*",
    "SUBLIME!",
    "I'M IN TEARS!",
    "THIS IS MY TEMPO!"
  ];
  const BOO_PHRASES = [
    "BOOOO!",
    "GET OFF THE STAGE!",
    "MY EARS!",
    "I WANT A REFUND!",
    "ARE THEY DRUNK?!",
    "BOO! HISS!",
    "MY CAT PLAYS BETTER!",
    "IS THIS JAZZ?",
    "THIS IS *NOT* MY TEMPO!"
  ];

  const AUDIENCE_STYLE = {
    praise: { fill: 0xecfdf5, text: 0x166534 },
    boo: { fill: 0xfee2e2, text: 0x991b1b },
  } as const;

  interface AudienceBubble {
    bubble: Container;
    halfWidth: number;
    timeline: ReturnType<typeof gsap.timeline>;
  }
  const audienceBubbles: AudienceBubble[] = [];
  let audienceTimer = AUDIENCE_START_DELAY;

  const pickRandom = <T,>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)];

  const removeAudienceBubble = (entry: AudienceBubble) => {
    const idx = audienceBubbles.indexOf(entry);
    if (idx !== -1) audienceBubbles.splice(idx, 1);
    entry.timeline.kill();
    if (!entry.bubble.destroyed) entry.bubble.destroy({ children: true });
  };

  const clearAudienceBubbles = () => {
    [...audienceBubbles].forEach(removeAudienceBubble);
  };

  /** Finds a spot along the bottom of the screen that doesn't overlap another crowd bubble. */
  const findAudienceSlot = (halfWidth: number): number | null => {
    const minX = 40 + halfWidth;
    // Keep clear of the satisfaction meter on the right.
    const maxX = app.screen.width - 170 - halfWidth;
    if (maxX < minX) return null;
    for (let attempt = 0; attempt < 8; attempt++) {
      const x = minX + Math.random() * (maxX - minX);
      const overlaps = audienceBubbles.some(
        (other) => Math.abs(other.bubble.x - x) < other.halfWidth + halfWidth + 12
      );
      if (!overlaps) return x;
    }
    return null;
  };

  const spawnAudienceBubble = (kind: "praise" | "boo"): boolean => {
    if (audienceBubbles.length >= AUDIENCE_MAX_BUBBLES) return false;
    const colors = AUDIENCE_STYLE[kind];

    const reactionText = new Text({
      text: pickRandom(kind === "praise" ? PRAISE_PHRASES : BOO_PHRASES),
      style: new TextStyle({
        fontFamily: '"Geist Pixel", monospace',
        fontSize: 20,
        fontWeight: "bold",
        fill: colors.text,
        align: "center",
        wordWrap: true,
        wordWrapWidth: 220,
      }),
    });
    reactionText.anchor.set(0.5);

    const padX = 18;
    const padY = 12;
    const boxW = Math.max(130, reactionText.width + padX * 2);
    const boxH = Math.max(46, reactionText.height + padY * 2);
    const tailH = 20;

    const x = findAudienceSlot(boxW / 2);
    if (x === null) {
      reactionText.destroy();
      return false;
    }

    const bubble = new Container();
    bubble.zIndex = 950;

    const shape = new Graphics();
    // Drop shadow
    shape.roundRect(-boxW / 2 + 5, -boxH / 2 + 6, boxW, boxH, 14);
    shape.fill({ color: 0x000000, alpha: 0.55 });

    // Speech bubble body
    shape.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, 14);
    shape.fill({ color: colors.fill, alpha: 0.98 });
    shape.stroke({ width: 4, color: BUBBLE_BORDER_COLOR });

    // Tail on the bottom edge, pointing down at the crowd below the screen
    const tailSide = Math.random() < 0.5 ? -1 : 1;
    const tailX = tailSide * boxW * 0.18;
    shape.poly([
      { x: tailX - 12, y: boxH / 2 - 2 },
      { x: tailX + tailSide * 10, y: boxH / 2 + tailH },
      { x: tailX + 12, y: boxH / 2 - 2 },
    ]);
    shape.fill({ color: colors.fill, alpha: 0.98 });
    shape.stroke({ width: 4, color: BUBBLE_BORDER_COLOR });

    bubble.addChild(shape, reactionText);

    // Sit above the audio status line at the bottom of the screen.
    const y = app.screen.height - 60 - tailH - boxH / 2 - Math.random() * 24;
    const baseAngle = (Math.random() - 0.5) * 0.12;
    bubble.position.set(x, y + 50);
    bubble.rotation = baseAngle;
    bubble.scale.set(0.6);
    bubble.alpha = 0;
    scene.addChild(bubble);

    const entry: AudienceBubble = { bubble, halfWidth: boxW / 2, timeline: gsap.timeline() };
    audienceBubbles.push(entry);

    entry.timeline
      .eventCallback("onComplete", () => removeAudienceBubble(entry))
      // Pop up from the bottom of the screen
      .to(bubble, { alpha: 1, y, duration: 0.22, ease: "back.out(2)" })
      .to(bubble.scale, { x: 1, y: 1, duration: 0.22, ease: "back.out(2)" }, "<")
      .to(bubble, {
        rotation: baseAngle + (kind === "boo" ? 0.06 : -0.05),
        duration: 0.12,
        yoyo: true,
        repeat: 1,
      })
      // Hold, then drift up and fade away
      .to(bubble, { alpha: 0, y: y - 22, duration: 0.35, ease: "power2.in" }, "+=1.3")
      .to(bubble.scale, { x: 0.85, y: 0.85, duration: 0.35, ease: "power2.in" }, "<");

    return true;
  };

  /** Called while a song plays; returns the seconds until the crowd may react again. */
  const updateAudienceReaction = (): number => {
    const satisfaction = retentionMeter.getValue();
    if (satisfaction >= AUDIENCE_PRAISE_AT) {
      return spawnAudienceBubble("praise") ? 2 + Math.random() * 2.5 : 0.5;
    }
    if (satisfaction <= AUDIENCE_BOO_AT) {
      // The angrier the crowd, the more often it boos.
      const anger = 1 - satisfaction / AUDIENCE_BOO_AT; // 0..1
      const delay = 3.5 - anger * 2 + Math.random() * 1.5;
      return spawnAudienceBubble("boo") ? delay : 0.5;
    }
    return 1; // lukewarm crowd stays quiet; check again shortly
  };

  // --- Audience thrown items (flowers/money when happy, tomatoes/chairs when angry) ---
  // Items are thrown from the bottom of the screen at one musician of a section that is
  // playing in the current song, and land on the lower part of that musician (the top
  // part is kept clear because the section's issue text sits there). They shrink out on impact.
  const AUDIENCE_THROW_HAPPY_AT = 75; // meter value at or above which crowd throws flowers/money
  const AUDIENCE_THROW_ANGRY_AT = 25; // meter value at or below which crowd throws tomatoes/chairs
  // Seconds the crowd must stay happy (at or above AUDIENCE_THROW_HAPPY_AT) before it starts
  // throwing "good" items (flowers/money). Counted only while a song plays; restarts at 0
  // whenever a song starts or the crowd drops below the happy threshold. Bad items
  // (tomatoes/chairs) are not delayed.
  const GOOD_PROJECTILE_DELAY = 5;
  const AUDIENCE_MAX_THROWN_ITEMS = 8; // max concurrent thrown items
  const CHAIR_SIZE_MULT = 1.35; // chairs are drawn a bit bigger than the other items

  // Where on the target musician an item may land, as fractions of the sprite's size
  // measured from its centre (the sprites use anchor 0.5). x: -0.3..0.3 keeps it on the
  // body; y: 0.05..0.35 is the lower half, below the issue text above each section and
  // (even for a big chair) clear of the section name underneath.
  const HIT_X_RANGE = 0.3;
  const HIT_Y_MIN = 0.05;
  const HIT_Y_MAX = 0.35;

  type ThrowKind = "flowers" | "money" | "tomato" | "chair";

  interface ThrownItem {
    sprite: Sprite;
    timeline: ReturnType<typeof gsap.timeline>;
    /** The musician this item is aimed at. */
    target: AnimatedSprite;
    /** Landing point on the target, as fractions of its base size from its centre. */
    hitFx: number;
    hitFy: number;
  }
  const thrownItems: ThrownItem[] = [];
  let throwTimer = 0;
  let happySeconds = 0; // how long the crowd has been happy without a break (see GOOD_PROJECTILE_DELAY)

  const pickThrowKind = (happy: boolean): ThrowKind => {
    if (happy) {
      return Math.random() < 0.5 ? "flowers" : "money";
    }
    return Math.random() < 0.5 ? "tomato" : "chair";
  };

  /** Picks a random musician from a section the current song actually uses, or null if none. */
  const pickThrowTarget = (): AnimatedSprite | null => {
    // Musicians of each section the current song uses (a section that sits out, e.g. no
    // piano in this song, is never aimed at).
    const sections = bunnyGroups
      .map((group, sectionIndex) =>
        audioEngine.hasSection(sectionIndex)
          ? group.map(({ sprite }) => sprite).filter((sprite) => !sprite.destroyed)
          : []
      )
      .filter((musicians) => musicians.length > 0);
    if (sections.length === 0) return null;
    // Pick a section first so a solo pianist/drummer is as likely a target as a group of 5.
    const musicians = sections[Math.floor(Math.random() * sections.length)];
    return musicians[Math.floor(Math.random() * musicians.length)];
  };

  /**
   * Current landing point on a musician. Uses the base scale (not the live scale, which
   * briefly grows when a section bounces) and the live position, so the item still hits
   * while the musician wobbles or the window is resized mid-flight.
   */
  const hitPoint = (entry: ThrownItem): { x: number; y: number } => {
    const { target } = entry;
    const w = target.texture.width * BUNNY_BASE_SCALE;
    const h = target.texture.height * BUNNY_BASE_SCALE;
    return { x: target.x + entry.hitFx * w, y: target.y + entry.hitFy * h };
  };

  const removeThrownItem = (entry: ThrownItem) => {
    const idx = thrownItems.indexOf(entry);
    if (idx !== -1) thrownItems.splice(idx, 1);
    entry.timeline.kill();
    if (!entry.sprite.destroyed) entry.sprite.destroy();
  };

  const clearThrownItems = () => {
    [...thrownItems].forEach(removeThrownItem);
  };

  const spawnThrownItem = (happy: boolean): boolean => {
    if (thrownItems.length >= AUDIENCE_MAX_THROWN_ITEMS) return false;

    const target = pickThrowTarget();
    if (!target) return false;

    const kind = pickThrowKind(happy);
    const sprite = new Sprite(Assets.get<Texture>(kind));
    sprite.anchor.set(0.5);
    sprite.texture.source.scaleMode = "nearest";
    sprite.zIndex = 900; // Below speech bubbles but above orchestra

    const entry: ThrownItem = {
      sprite,
      timeline: gsap.timeline(),
      target,
      hitFx: (Math.random() * 2 - 1) * HIT_X_RANGE,
      hitFy: HIT_Y_MIN + Math.random() * (HIT_Y_MAX - HIT_Y_MIN),
    };
    const landing = hitPoint(entry);

    // Start below the bottom of the screen, roughly between the centre and the target
    // so items aimed at the outer sections come in at an angle rather than sideways.
    const centerX = app.screen.width / 2;
    const spreadX = 280;
    const startX = (centerX + landing.x) / 2 + (Math.random() - 0.5) * spreadX;
    const startY = app.screen.height + 50; // Below screen

    // Start large, will shrink during flight (chairs stay a bit bigger throughout)
    const sizeMult = kind === "chair" ? CHAIR_SIZE_MULT : 1;
    const startScale = (2.4 + Math.random() * 1.2) * sizeMult; // 2.4-3.6
    const endScale = (0.8 + Math.random() * 0.4) * sizeMult; // 0.8-1.2 at landing

    sprite.position.set(startX, startY);
    sprite.scale.set(startScale);
    sprite.rotation = (Math.random() - 0.5) * 0.5; // Slight random rotation

    scene.addChild(sprite);
    thrownItems.push(entry);

    // Calculate flight duration based on distance
    const distance = Math.hypot(landing.x - startX, landing.y - startY);
    const flightDuration = 0.6 + distance / 1200; // 0.6s to ~1.2s

    // Fly along a progress value and re-read the landing point every frame, so the item
    // follows the musician if it wobbles, bounces or the window is resized mid-flight.
    const flight = { t: 0 };

    entry.timeline
      .eventCallback("onComplete", () => removeThrownItem(entry))
      // Fly toward the target, shrinking as it approaches
      .to(flight, {
        t: 1,
        duration: flightDuration,
        ease: "power2.out",
        onUpdate: () => {
          if (sprite.destroyed || target.destroyed) return;
          const { x, y } = hitPoint(entry);
          sprite.position.set(startX + (x - startX) * flight.t, startY + (y - startY) * flight.t);
        },
      })
      .to(sprite, {
        rotation: sprite.rotation + (Math.random() - 0.5) * 2, // Tumble in air
        duration: flightDuration,
        ease: "power2.out",
      }, "<")
      .to(sprite.scale, {
        x: endScale,
        y: endScale,
        duration: flightDuration,
        ease: "power2.out",
      }, "<")
      // Impact: shrink to nothing and fade out
      .to(sprite.scale, {
        x: 0,
        y: 0,
        duration: 0.18,
        ease: "back.in(2)",
      })
      .to(sprite, {
        alpha: 0,
        duration: 0.12,
        ease: "power2.in",
      }, "<");

    return true;
  };

  /** Called each frame while a song plays; spawns thrown items based on audience mood. */
  const updateThrownItems = (dt: number): void => {
    const satisfaction = retentionMeter.getValue();

    // Track how long the crowd has been happy without a break.
    happySeconds = satisfaction >= AUDIENCE_THROW_HAPPY_AT ? happySeconds + dt : 0;

    throwTimer -= dt;
    if (throwTimer <= 0) {
      if (satisfaction >= AUDIENCE_THROW_HAPPY_AT) {
        if (happySeconds < GOOD_PROJECTILE_DELAY) {
          // Happy, but not for long enough yet; check again shortly.
          throwTimer = 0.3;
          return;
        }
        // Happy crowd throws flowers/money - more often when very happy
        const joy = (satisfaction - AUDIENCE_THROW_HAPPY_AT) / (100 - AUDIENCE_THROW_HAPPY_AT); // 0..1
        const delay = 1.5 - joy * 1.0 + Math.random() * 0.8; // 0.5s to 1.5s
        if (spawnThrownItem(true)) {
          throwTimer = delay;
        } else {
          throwTimer = 0.3;
        }
      } else if (satisfaction <= AUDIENCE_THROW_ANGRY_AT) {
        // Angry crowd throws tomatoes/chairs - more often when very angry
        const anger = 1 - satisfaction / AUDIENCE_THROW_ANGRY_AT; // 0..1
        const delay = 1.5 - anger * 1.0 + Math.random() * 0.8; // 0.5s to 1.5s
        if (spawnThrownItem(false)) {
          throwTimer = delay;
        } else {
          throwTimer = 0.3;
        }
      } else {
        // Neutral crowd doesn't throw things
        throwTimer = 1;
      }
    }
  };

  const tryFixActiveSection = () => {
    if (retentionMeter.isGameOver() || inMenu || paused) return;
    const param = GESTURE_TO_PARAM[currentGesture];
    if (!param) return;

    const idx = currentSection - 1;
    const fixResult = audioEngine.fixSectionIssue(idx, param);
    if (fixResult) {
      retentionMeter.setValue(retentionMeter.getValue() + 12);
      bounceGroup(idx, 1.3, 180);
      spawnShoutBubble(fixResult);

      const badge = issueBadges[idx];
      if (badge) {
        if (fixedTimers[idx]) clearTimeout(fixedTimers[idx]!);
        const remaining = audioEngine.getSectionIssues(idx);
        if (remaining.length > 0) {
          badge.text = remaining.map((r) => ISSUE_DISPLAY[r].text).join("\n");
          badge.style.fill = ISSUE_DISPLAY[remaining[0]].color;
          badge.visible = true;
        } else {
          badge.text = "✓ FIXED!";
          badge.style.fill = 0x4ade80;
          badge.visible = true;
          fixedTimers[idx] = setTimeout(() => {
            if (!audioDisposed && audioEngine.getSectionIssues(idx).length === 0) {
              badge.visible = false;
            }
            fixedTimers[idx] = null;
          }, 700);
        }
      }
    }
  };

  audioEngine.onIssueChange = (sectionIndex, issues) => {
    const badge = issueBadges[sectionIndex];
    const group = bunnyGroups[sectionIndex];
    if (!badge || !group) return;

    const prevCount = previousIssueCounts[sectionIndex];
    const currentCount = issues.length;

    // If issues were present and now cleared, add retention bonus instantly
    if (prevCount > 0 && currentCount === 0) {
      retentionMeter.addRetention(DEFAULT_CLEAR_BONUS);
    }
    previousIssueCounts[sectionIndex] = currentCount;

    if (issues.length > 0) {
      if (fixedTimers[sectionIndex]) {
        clearTimeout(fixedTimers[sectionIndex]!);
        fixedTimers[sectionIndex] = null;
      }
      badge.text = issues.map((issue) => ISSUE_DISPLAY[issue].text).join("\n");
      badge.style.fill = ISSUE_DISPLAY[issues[0]].color;
      badge.visible = true;
      group.forEach(({ sprite }) => {
        sprite.tint = 0xffb4a2;
      });
    } else {
      group.forEach(({ sprite }) => {
        sprite.tint = 0xffffff;
        sprite.rotation = 0;
      });
      if (!fixedTimers[sectionIndex]) {
        badge.visible = false;
      }
    }
  };

  orchestraUI.onSectionChange = (section) => {
    highlightActiveSection(section);
    tryFixActiveSection();
  };
  orchestraUI.onGestureChange = (gesture) => {
    currentGesture = gesture;
    tryFixActiveSection();
  };
  highlightActiveSection(1);

  // Keyboard shortcuts for section (1-5) and gesture (P=pitch, T=tempo, V=volume)
  const onKeyDown = (e: KeyboardEvent) => {
    if (retentionMeter.isGameOver() || inMenu || paused) return;
    if (e.key >= "1" && e.key <= "5") {
      orchestraUI.updateSection(Number(e.key));
    } else if (e.key === "p" || e.key === "P") {
      orchestraUI.updateGesture("palm");
    } else if (e.key === "t" || e.key === "T") {
      orchestraUI.updateGesture("thumbsUp");
    } else if (e.key === "v" || e.key === "V") {
      orchestraUI.updateGesture("peace");
    }
  };
  window.addEventListener("keydown", onKeyDown);

  // Per-frame animation for drunk bunnies and retention drain/recovery
  let wobbleTime = 0;
  const onTick = (ticker: Ticker) => {
    if (retentionMeter.isGameOver() || paused) return;
    const dt = ticker.deltaTime / 60;
    wobbleTime += dt;

    // Handle animation cycling for instruments that cycle
    for (const group of bunnyGroups) {
      for (const member of group) {
        const sprite = member.sprite;
        const cycleAnims = (sprite as any)._cycleAnims as string[] | undefined;
        const cycleIndex = (sprite as any)._cycleIndex as number | undefined;

        if (cycleAnims && cycleIndex !== undefined && !sprite.loop) {
          // Check if animation has finished (currentFrame is at the last frame)
          if (sprite.currentFrame >= sprite.totalFrames - 1) {
            // Move to next animation in cycle
            const nextIndex = (cycleIndex + 1) % cycleAnims.length;
            (sprite as any)._cycleIndex = nextIndex;
            const nextAnim = cycleAnims[nextIndex];
            const frames = Assets.get(SECTION_CONFIGS[bunnyGroups.indexOf(group)].instrument).animations[nextAnim];
            sprite.textures = frames;
            sprite.currentFrame = 0;
            sprite.play();
          }
        }
      }
    }

    for (let i = 0; i < bunnyGroups.length; i++) {
      const group = bunnyGroups[i];
      const groupCenter = getGroupCenter(i, app.screen.width, app.screen.height);
      const issues = audioEngine.getSectionIssues(i);

      if (issues.length > 0) {
        const amp = 1 + (issues.length - 1) * 0.35;
        group.forEach((m, bIdx) => {
          const phase = i * 1.7 + bIdx * 0.9;
          m.sprite.rotation = Math.sin(wobbleTime * 10 + phase) * 0.14 * amp;
          m.sprite.x = groupCenter.x + m.dx + Math.sin(wobbleTime * 14 + phase) * 3.5 * amp;
        });
      } else {
        group.forEach((m) => {
          m.sprite.rotation = 0;
          m.sprite.x = groupCenter.x + m.dx;
        });
      }
    }

    if (audioEngine.isPlaying()) {
      const issueCount = audioEngine.getActiveIssueCount();
      if (issueCount > 0) {
        retentionMeter.setValue(retentionMeter.getValue() - issueCount * 3.5 * dt);
      } else {
        retentionMeter.setValue(retentionMeter.getValue() + 2.0 * dt);
      }

      audienceTimer -= dt;
      if (audienceTimer <= 0) {
        audienceTimer = updateAudienceReaction();
      }

      // Update thrown items (flowers/money/tomatoes/chairs)
      updateThrownItems(dt);
    }
  };
  app.ticker.add(onTick);

  const repositionStage = () => {
    for (let i = 0; i < bunnyGroups.length; i++) {
      const groupCenter = getGroupCenter(i, app.screen.width, app.screen.height);
      bunnyGroups[i].forEach((m) => {
        m.sprite.x = groupCenter.x + m.dx;
        m.sprite.y = groupCenter.y + m.dy;
      });
      sectionLabels[i].x = groupCenter.x;
      sectionLabels[i].y = groupCenter.y + 56;
      issueBadges[i].x = groupCenter.x;
      issueBadges[i].y = groupCenter.y - 46;
    }
  };

  // Game Over Screen - added LAST so it renders on top of everything.
  // Its button resets the stage and returns to the song menu.
  const returnToSongMenu = () => {
    // Reset game state
    audioEngine.stop();
    retentionMeter.reset();
    gameOverScreen.hide();
    winScreen.hide();
    clearAudienceBubbles();
    clearThrownItems();
    audienceTimer = AUDIENCE_START_DELAY;
    throwTimer = 0;
    happySeconds = 0;

    // Re-enable bunnies and reset positions
    repositionStage();
    allBunnies.forEach((bunny) => {
      bunny.eventMode = "static"; // Re-enable
      bunny.cursor = "pointer";
      bunny.tint = 0xffffff;
      bunny.rotation = 0;
    });

    // Back to the song menu; picking a song (even the same one) starts it from the top.
    audioStarted = false;
    currentSong = null;
    inMenu = true;
    scene.addChild(songMenu); // bring to front
    songMenu.show();
    updateAudioStatus();
  };

  let gameOverScreen = new GameOverScreen(app.screen.width, app.screen.height, returnToSongMenu);
  scene.addChild(gameOverScreen);

  // Song played through to the end: that's the longest possible run for this song.
  audioEngine.onSongEnd = () => {
    if (audioDisposed) return;
    finishRun();
    updateAudioStatus();
  };

  retentionMeter.setGameOverCallback(() => {
    audioEngine.stop(); // freezes the run's time and progress
    const result = finishRun();
    if (result) gameOverScreen.setResult(result.survived, result.newHighScore, result.best);
    updateAudioStatus();
    gameOverScreen.show();
    clearThrownItems();

    // Disable bunnies during game over
    allBunnies.forEach((bunny) => {
      bunny.eventMode = "none";
      bunny.cursor = "default";
    });
  });

  // Win Screen - added after GameOverScreen so it renders on top
  let winScreen = new WinScreen(app.screen.width, app.screen.height, returnToSongMenu);
  scene.addChild(winScreen);

  // Set up win callback when song ends successfully
  audioEngine.onSongEnd = () => {
    // Only show win screen if not already game over
    if (!retentionMeter.isGameOver()) {
      updateAudioStatus();
      winScreen.show();
      clearThrownItems();

      // Disable bunnies during win
      allBunnies.forEach((bunny) => {
        bunny.eventMode = "none";
        bunny.cursor = "default";
      });
    }
  };

  // --- Song selection ---------------------------------------------------------
  // The menu sits on top of the stage until a song is picked.
  const songMenu = new SongMenu(app.screen.width, app.screen.height, SONGS, (song) =>
    onSongSelected(song)
  );
  scene.addChild(songMenu);

  // How to play screen
  const showHowToPlay = () => {
    songMenu.hide();
    howToPlayScreen.show();
  };
  const hideHowToPlay = () => {
    howToPlayScreen.hide();
    if (inMenu) {
      songMenu.show();
    }
  };
  songMenu.setOnHowToPlay(showHowToPlay);

  let howToPlayScreen = new HowToPlayScreen(app.screen.width, app.screen.height, hideHowToPlay);
  scene.addChild(howToPlayScreen);

  // Songs without a part for a section (e.g. no piano) leave that section's bunnies idle.
  const applyAvailableSections = () => {
    for (let i = 0; i < SECTION_INSTRUMENTS.length; i++) {
      const present = audioEngine.hasSection(i);
      bunnyGroups[i].forEach(({ sprite }) => {
        sprite.alpha = present ? 1 : 0.3;
      });
      sectionLabels[i].text = present
        ? SECTION_INSTRUMENTS[i].name
        : `${SECTION_INSTRUMENTS[i].name} (sits out)`;
    }
  };

  const onSongSelected = (song: SongInfo) => {
    if (!inMenu) return;
    inMenu = false;
    currentSong = song;
    songMenu.hide();

    // Unlock audio now, inside the click / key press that picked the song.
    void Tone.start().catch((err) => console.warn("Could not unlock audio yet:", err));

    updateAudioStatus();
    audioEngine
      .load(song.id)
      .then(() => {
        if (audioDisposed) return;
        applyAvailableSections();
        updateAudioStatus();
        if (Tone.getContext().state === "running") {
          void tryStartAudio();
        }
      })
      .catch((err) => {
        console.error(`Failed to load ${song.title}:`, err);
        audioStatusText.text = `Failed to load ${song.title} audio`;
      });
  };

  // --- Pause ------------------------------------------------------------------
  // Esc pauses; any key (or a click) resumes. Pausing suspends the audio clock, so
  // the music holds mid-note and carries on from the same spot.
  const pauseOverlay = new PauseOverlay(app.screen.width, app.screen.height, () => resumeGame());
  scene.addChild(pauseOverlay);

  function pauseGame(): void {
    if (paused || inMenu || !audioStarted || retentionMeter.isGameOver()) return;
    paused = true;
    retentionMeter.setPaused(true);
    gsap.globalTimeline.pause(); // speech bubbles
    audioEngine.pause().catch((err) => console.warn("Could not pause audio:", err));
    scene.addChild(pauseOverlay); // bring to front
    pauseOverlay.show();
    updateAudioStatus();
  }

  function resumeGame(): void {
    if (!paused) return;
    paused = false;
    retentionMeter.setPaused(false);
    gsap.globalTimeline.resume();
    audioEngine.resume().catch((err) => console.warn("Could not resume audio:", err));
    pauseOverlay.hide();
    updateAudioStatus();
  }

  // Capture phase so that, while paused, the key that resumes is swallowed instead of
  // also triggering a section / gesture shortcut. (No preventDefault: browser
  // shortcuts like F5 or Ctrl+R keep working.)
  const onPauseKey = (e: KeyboardEvent) => {
    if (inMenu) return;
    if (paused) {
      e.stopImmediatePropagation();
      // A held-down Esc auto-repeats; don't let that instantly un-pause.
      if (!e.repeat) resumeGame();
    } else if (e.key === "Escape" && !e.repeat) {
      pauseGame();
    }
  };
  window.addEventListener("keydown", onPauseKey, true);

  updateAudioStatus();

  // Handle resize
  const resize = () => {
    bg.width = app.screen.width;
    bg.height = app.screen.height;

    right.width = app.screen.width;
    right.height = app.screen.height;
    center.width = app.screen.width;
    center.height = app.screen.height;
    left.width = app.screen.width;
    left.height = app.screen.height;

   
    audioStatusText.x = app.screen.width / 2;
    audioStatusText.y = app.screen.height - 32;
    positionTimer();

    repositionStage();

    // Reposition retention meter
    const newMeterX = app.screen.width - meterWidth - 40;
    const newMeterY = (app.screen.height - meterHeight) / 2;
    retentionMeter.position.set(newMeterX, newMeterY);

    songMenu.resize(app.screen.width, app.screen.height);
    pauseOverlay.resize(app.screen.width, app.screen.height);
    howToPlayScreen.resize(app.screen.width, app.screen.height);

    // Recreate game over screen for new dimensions
    gameOverScreen.destroy();
    gameOverScreen = new GameOverScreen(app.screen.width, app.screen.height, returnToSongMenu);
    scene.addChild(gameOverScreen);
    // Resizing during game over must not lose the game over screen or its result.
    if (retentionMeter.isGameOver()) {
      if (lastRunResult) {
        gameOverScreen.setResult(lastRunResult.survived, lastRunResult.newHighScore, lastRunResult.best);
      }
      gameOverScreen.show();
    }

    // Recreate win screen for new dimensions
    winScreen.destroy();
    winScreen = new WinScreen(app.screen.width, app.screen.height, returnToSongMenu);
    scene.addChild(winScreen);

    // Recreate how to play screen for new dimensions
    howToPlayScreen.destroy();
    howToPlayScreen = new HowToPlayScreen(app.screen.width, app.screen.height, hideHowToPlay);
    scene.addChild(howToPlayScreen);
  };

  app.renderer.on("resize", resize);

  // Cleanup on destroy
  scene.destroy = () => {
    audioDisposed = true;
    app.ticker.remove(onTick);
    app.ticker.remove(updateTimer);
    audioEngine.onSongEnd = undefined;
    window.removeEventListener("pointerdown", onFirstGesture);
    window.removeEventListener("keydown", onFirstGesture);
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keydown", onPauseKey, true);
    if (paused) gsap.globalTimeline.resume();
    fixedTimers.forEach((t) => {
      if (t) clearTimeout(t);
    });
    clearAudienceBubbles();
    clearThrownItems();
    audioEngine.dispose();
    app.renderer.off("resize", resize);
    retentionMeter.destroy();
    gameOverScreen.destroy();
    winScreen.destroy();
    howToPlayScreen.destroy();
    songMenu.destroy();
    pauseOverlay.destroy({ children: true });
    Container.prototype.destroy.call(scene);
  };

  // Attach orchestraUI and audioEngine to scene for access from main.ts
  (scene as any).orchestraUI = orchestraUI;
  (scene as any).audioEngine = audioEngine;

  return scene;
} 

