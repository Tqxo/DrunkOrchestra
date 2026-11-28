import { GlowFilter } from "pixi-filters";
import { Container, Sprite, Assets, type Application, Text, TextStyle, Graphics } from "pixi.js";
import * as Tone from "tone";
import { RetentionMeter, DebugSliders, GameOverScreen } from "./retention.ts";
import { OrchestraAudioEngine } from "./audioEngine.ts";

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
  container.addChild(sectionLabel);

  const sectionDisplay = new Text({ text: "1", style: sectionStyle });
  sectionDisplay.anchor.set(0.5);
  sectionDisplay.x = app.screen.width / 2;
  sectionDisplay.y = 80;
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
    fontSize: 32,
    fontWeight: "bold",
    fill: 0xf87171,
    stroke: { color: 0x000000, width: 4 },
    align: "right",
  });

  const gestureLabelStyle = new TextStyle({
    fontFamily: '"Geist Pixel", monospace',
    fontSize: 14,
    fontWeight: "bold",
    fill: 0xffffff,
    stroke: { color: 0x000000, width: 2 },
    align: "right",
  });

  const gestureLabel = new Text({ text: "RIGHT HAND MODE", style: gestureLabelStyle });
  gestureLabel.anchor.set(1, 0);
  gestureLabel.x = app.screen.width - 20;
  gestureLabel.y = 40;
  container.addChild(gestureLabel);

  const gestureDisplay = new Text({ text: "—", style: gestureStyle });
  gestureDisplay.anchor.set(1, 0);
  gestureDisplay.x = app.screen.width - 20;
  gestureDisplay.y = 70;
  container.addChild(gestureDisplay);

  // Gesture legend
  const legendStyle = new TextStyle({
    fontFamily: '"Geist Pixel", monospace',
    fontSize: 12,
    fill: 0xaaaaaa,
    stroke: { color: 0x000000, width: 2 },
    align: "right",
  });

  const legendText = "✋ Palm = Pitch  👍 Thumbs Up = Tempo  ✌️ Peace = Volume";
  const legendDisplay = new Text({ text: legendText, style: legendStyle });
  legendDisplay.anchor.set(1, 0);
  legendDisplay.x = app.screen.width - 20;
  legendDisplay.y = 110;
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
  scene.addChild(bg);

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
    drainRate: 8, // per second
    fillRate: 20, // per second
  });

  scene.addChild(retentionMeter);

  // Audio engine for Choral Fantasy (5 sections = Brass, Strings, Woodwinds, Piano, Percussion)
  const audioEngine = new OrchestraAudioEngine();
  let audioStarted = false;
  let audioDisposed = false;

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
    text: "Loading Choral Fantasy...",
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
    if (!audioEngine.isLoaded()) {
      audioStatusText.text = "Loading Choral Fantasy...";
    } else if (audioEngine.isPlaying()) {
      audioStatusText.text = "♪ Playing: Choral Fantasy (click to pause)";
    } else if (audioStarted) {
      audioStatusText.text = "❚❚ Choral Fantasy paused (click to resume)";
    } else {
      audioStatusText.text = "♪ Choral Fantasy ready — click anywhere to start";
    }
  };

  const tryStartAudio = async () => {
    if (audioDisposed || retentionMeter.isGameOver()) return;
    if (!audioEngine.isLoaded()) return;
    try {
      await audioEngine.start(false);
      audioStarted = true;
      updateAudioStatus();
    } catch (err) {
      console.warn("Waiting for user gesture to start audio:", err);
      updateAudioStatus();
    }
  };

  const onFirstGesture = () => {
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
      audioEngine.stop();
      updateAudioStatus();
    } else {
      void tryStartAudio();
    }
  });

  void audioEngine
    .load()
    .then(() => {
      if (audioDisposed) return;
      updateAudioStatus();
      if (Tone.getContext().state === "running") {
        void tryStartAudio();
      }
    })
    .catch((err) => {
      console.error("Failed to load Choral Fantasy:", err);
      audioStatusText.text = "Failed to load Choral Fantasy audio";
    });

  // Create 5 bunnies in a line (representing orchestra sections)
  const bunnies: Sprite[] = [];
  const bunnyTexture = Assets.get("bunny");
  bunnyTexture.scaleMode = "nearest";
  const spacing = 120;
  const startX = app.screen.width / 2 - (spacing * 4) / 2;
  const y = app.screen.height / 2;

  for (let i = 0; i < 5; i++) {
    const bunny = new Sprite(bunnyTexture);
    bunny.anchor.set(0.5);
    bunny.texture.source.scaleMode = "nearest";
    bunny.x = startX + i * spacing;
    bunny.y = y;
    bunny.scale.set(2);
    bunny.eventMode = "static";
    bunny.cursor = "pointer";

    // Original scale for reference
    const originalScale = 2;

    // Glow filter for hover effect
    const glowFilter = new GlowFilter();
    glowFilter.outerStrength = 0;
    bunny.filters = [glowFilter];

    // Hover handlers
    bunny.on("pointerover", () => {
      glowFilter.outerStrength = 8;
      bunny.tint = 0xffff00; // Yellow tint for glow
    });

    bunny.on("pointerout", () => {
      glowFilter.outerStrength = 0;
      bunny.tint = 0xffffff;
    });

    // Click handler - bounce animation + select section + boost retention
    bunny.on("pointerdown", () => {
      if (retentionMeter.isGameOver()) return; // Don't allow clicks during game over

      orchestraUI.updateSection(i + 1);

      bunny.scale.set(originalScale * 1.3);
      setTimeout(() => {
        bunny.scale.set(originalScale);
      }, 150);

      // Boost retention when clicking bunnies
      retentionMeter.setValue(retentionMeter.getValue() + 8);
    });

    scene.addChild(bunny);
    bunnies.push(bunny);
  }

  // Section labels under bunnies (each section corresponds to an instrument)
  const sectionLabelStyle = new TextStyle({
    fontFamily: '"Geist Pixel", monospace',
    fontSize: 15,
    fontWeight: "bold",
    fill: 0xffffff,
    stroke: { color: 0x000000, width: 3 },
    align: "center",
  });

  const sectionLabels: Text[] = [];
  for (let i = 0; i < 5; i++) {
    const info = SECTION_INSTRUMENTS[i];
    const label = new Text({
      text: `${info.name}`,
      style: sectionLabelStyle.clone(),
    });
    label.anchor.set(0.5);
    label.x = startX + i * spacing;
    label.y = y + 84;
    scene.addChild(label);
    sectionLabels.push(label);
  }

  const highlightActiveSection = (section: number) => {
    sectionLabels.forEach((label, idx) => {
      label.style.fill = idx + 1 === section ? 0x4ade80 : 0xffffff;
    });
  };
  orchestraUI.onSectionChange = highlightActiveSection;
  highlightActiveSection(1);

  // Debug Sliders - positioned on left side
  const debugSliders = new DebugSliders(40, (app.screen.height - 250) / 2, 200);

  debugSliders.addSlider("retention", "Retention", 0, 100, 100, (v) => {
    retentionMeter.setValue(v);
  });

  debugSliders.addSlider("drainRate", "Drain Rate", 0, 30, 8, (v) => {
    retentionMeter.setDrainRate(v);
  });

  debugSliders.addSlider("fillRate", "Fill Rate", 0, 50, 20, (v) => {
    retentionMeter.setFillRate(v);
  });

  scene.addChild(debugSliders);

  // Game Over Screen - added LAST so it renders on top of everything
  const resetGame = () => {
    // Reset game state
    retentionMeter.reset();
    gameOverScreen.hide();

    // Re-enable bunnies and reset positions
    const newStartX = app.screen.width / 2 - (spacing * 4) / 2;
    bunnies.forEach((bunny, i) => {
      bunny.x = newStartX + i * spacing;
      bunny.y = app.screen.height / 2;
      bunny.eventMode = "static"; // Re-enable
      bunny.cursor = "pointer";
    });

    sectionLabels.forEach((label, i) => {
      label.x = newStartX + i * spacing;
      label.y = app.screen.height / 2 + 84;
    });

    // Reset debug sliders to match
    debugSliders.setSliderValue("retention", 100);
    debugSliders.setSliderValue("drainRate", 8);
    debugSliders.setSliderValue("fillRate", 20);

    // Restart Choral Fantasy
    void tryStartAudio();
  };

  let gameOverScreen = new GameOverScreen(app.screen.width, app.screen.height, resetGame);
  scene.addChild(gameOverScreen);

  retentionMeter.setGameOverCallback(() => {
    audioEngine.stop();
    updateAudioStatus();
    gameOverScreen.show();

    // Disable bunnies during game over
    bunnies.forEach((bunny) => {
      bunny.eventMode = "none";
      bunny.cursor = "default";
    });
  });

  // Handle resize
  const resize = () => {
    bg.width = app.screen.width;
    bg.height = app.screen.height;

    audioStatusText.x = app.screen.width / 2;
    audioStatusText.y = app.screen.height - 32;

    const newStartX = app.screen.width / 2 - (spacing * 4) / 2;
    const newY = app.screen.height / 2;
    bunnies.forEach((bunny, i) => {
      bunny.x = newStartX + i * spacing;
      bunny.y = newY;
    });

    sectionLabels.forEach((label, i) => {
      label.x = newStartX + i * spacing;
      label.y = newY + 84;
    });

    // Reposition retention meter
    const newMeterX = app.screen.width - meterWidth - 40;
    const newMeterY = (app.screen.height - meterHeight) / 2;
    retentionMeter.position.set(newMeterX, newMeterY);

    // Reposition debug sliders
    debugSliders.position.set(40, (app.screen.height - 250) / 2);

    // Recreate game over screen for new dimensions
    gameOverScreen.destroy();
    gameOverScreen = new GameOverScreen(app.screen.width, app.screen.height, resetGame);
    scene.addChild(gameOverScreen);
  };

  app.renderer.on("resize", resize);

  // Cleanup on destroy
  scene.destroy = () => {
    audioDisposed = true;
    window.removeEventListener("pointerdown", onFirstGesture);
    window.removeEventListener("keydown", onFirstGesture);
    audioEngine.dispose();
    app.renderer.off("resize", resize);
    retentionMeter.destroy();
    debugSliders.destroy();
    gameOverScreen.destroy();
    Container.prototype.destroy.call(scene);
  };

  // Attach orchestraUI and audioEngine to scene for access from main.ts
  (scene as any).orchestraUI = orchestraUI;
  (scene as any).audioEngine = audioEngine;

  return scene;
}