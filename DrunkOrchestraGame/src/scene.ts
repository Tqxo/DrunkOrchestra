import { GlowFilter } from "pixi-filters";
import { Container, Sprite, Assets, type Application, Text, TextStyle, Graphics } from "pixi.js";
import { RetentionMeter, DebugSliders, GameOverScreen } from "./retention.ts";

export interface OrchestraUI {
  sectionDisplay: Text;
  gestureDisplay: Text;
  updateSection: (section: number) => void;
  updateGesture: (gesture: string) => void;
}

function createOrchestraUI(app: Application): OrchestraUI {
  const container = new Container();
  container.zIndex = 1000;

  // Section display (left hand) - top center
  const sectionStyle = new TextStyle({
    fontFamily: "Arial, sans-serif",
    fontSize: 48,
    fontWeight: "bold",
    fill: 0x4ade80,
    stroke: { color: 0x000000, width: 4 },
    align: "center",
  });

  const sectionLabelStyle = new TextStyle({
    fontFamily: "Arial, sans-serif",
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
    fontFamily: "Arial, sans-serif",
    fontSize: 32,
    fontWeight: "bold",
    fill: 0xf87171,
    stroke: { color: 0x000000, width: 4 },
    align: "right",
  });

  const gestureLabelStyle = new TextStyle({
    fontFamily: "Arial, sans-serif",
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
    fontFamily: "Arial, sans-serif",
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
    sectionDisplay.text = clampedSection.toString();

    // Update section fill bar
    sectionFill.clear();
    const fillWidth = (clampedSection / 5) * barWidth;
    sectionFill.roundRect(barX, barY, fillWidth, barHeight, 4);
    const hue = (clampedSection - 1) / 5 * 120; // Green to yellow
    sectionFill.fill({ color: `hsl(${hue}, 80%, 50%)`, alpha: 0.9 });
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
    updateSection(parseInt(sectionDisplay.text));

    gestureLabel.x = app.screen.width - 20;
    gestureDisplay.x = app.screen.width - 20;
    legendDisplay.x = app.screen.width - 20;
  };

  app.renderer.on("resize", handleResize);

  return {
    sectionDisplay,
    gestureDisplay,
    updateSection,
    updateGesture,
  };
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

    // Click handler - bounce animation + boost retention
    bunny.on("pointerdown", () => {
      if (retentionMeter.isGameOver()) return; // Don't allow clicks during game over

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

  // Section labels under bunnies
  const sectionLabelStyle = new TextStyle({
    fontFamily: "Arial, sans-serif",
    fontSize: 16,
    fontWeight: "bold",
    fill: 0xffffff,
    stroke: { color: 0x000000, width: 3 },
    align: "center",
  });

  const sectionLabels: Text[] = [];
  for (let i = 0; i < 5; i++) {
    const label = new Text({ text: `Section ${i + 1}`, style: sectionLabelStyle });
    label.anchor.set(0.5);
    label.x = startX + i * spacing;
    label.y = y + 80;
    scene.addChild(label);
    sectionLabels.push(label);
  }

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
  let gameOverScreen = new GameOverScreen(app.screen.width, app.screen.height, () => {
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
      label.y = app.screen.height / 2 + 80;
    });

    // Reset debug sliders to match
    debugSliders.setSliderValue("retention", 100);
    debugSliders.setSliderValue("drainRate", 8);
    debugSliders.setSliderValue("fillRate", 20);
  });
  scene.addChild(gameOverScreen);

  retentionMeter.setGameOverCallback(() => {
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

    const newStartX = app.screen.width / 2 - (spacing * 4) / 2;
    const newY = app.screen.height / 2;
    bunnies.forEach((bunny, i) => {
      bunny.x = newStartX + i * spacing;
      bunny.y = newY;
    });

    sectionLabels.forEach((label, i) => {
      label.x = newStartX + i * spacing;
      label.y = newY + 80;
    });

    // Reposition retention meter
    const newMeterX = app.screen.width - meterWidth - 40;
    const newMeterY = (app.screen.height - meterHeight) / 2;
    retentionMeter.position.set(newMeterX, newMeterY);

    // Reposition debug sliders
    debugSliders.position.set(40, (app.screen.height - 250) / 2);

    // Recreate game over screen for new dimensions
    gameOverScreen.destroy();
    gameOverScreen = new GameOverScreen(app.screen.width, app.screen.height, () => {
      retentionMeter.reset();
      gameOverScreen.hide();
      const newStartX2 = app.screen.width / 2 - (spacing * 4) / 2;
      bunnies.forEach((bunny, i) => {
        bunny.x = newStartX2 + i * spacing;
        bunny.y = app.screen.height / 2;
        bunny.eventMode = "static";
        bunny.cursor = "pointer";
      });
      sectionLabels.forEach((label, i) => {
        label.x = newStartX2 + i * spacing;
        label.y = app.screen.height / 2 + 80;
      });
      debugSliders.setSliderValue("retention", 100);
      debugSliders.setSliderValue("drainRate", 8);
      debugSliders.setSliderValue("fillRate", 20);
    });
    scene.addChild(gameOverScreen);
  };

  app.renderer.on("resize", resize);

  // Cleanup on destroy
  scene.destroy = () => {
    app.renderer.off("resize", resize);
    retentionMeter.destroy();
    debugSliders.destroy();
    gameOverScreen.destroy();
    Container.prototype.destroy.call(scene);
  };

  // Attach orchestraUI to scene for access from main.ts
  (scene as any).orchestraUI = orchestraUI;

  return scene;
}