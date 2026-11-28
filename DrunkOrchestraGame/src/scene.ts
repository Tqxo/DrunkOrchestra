import { GlowFilter } from "pixi-filters";
import { Container, Sprite, Assets, type Application } from "pixi.js";
import { RetentionMeter, DebugSliders, GameOverScreen } from "./retention.ts";

export function createScene(app: Application): Container {
  const scene = new Container();

  // Background
  const bg = Sprite.from(Assets.get("background"));
  bg.width = app.screen.width;
  bg.height = app.screen.height;
  bg.texture.source.scaleMode = "nearest";
  scene.addChild(bg);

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

  // Create 4 bunnies in a line
  const bunnies: Sprite[] = [];
  const bunnyTexture = Assets.get("bunny");
  bunnyTexture.scaleMode = "nearest";
  const spacing = 100;
  const startX = app.screen.width / 2 - (spacing * 3) / 2;
  const y = app.screen.height / 2;

  for (let i = 0; i < 4; i++) {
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
    const newStartX = app.screen.width / 2 - (spacing * 3) / 2;
    bunnies.forEach((bunny, i) => {
      bunny.x = newStartX + i * spacing;
      bunny.y = app.screen.height / 2;
      bunny.eventMode = "static"; // Re-enable
      bunny.cursor = "pointer";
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

    const newStartX = app.screen.width / 2 - (spacing * 3) / 2;
    const newY = app.screen.height / 2;
    bunnies.forEach((bunny, i) => {
      bunny.x = newStartX + i * spacing;
      bunny.y = newY;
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
      const newStartX2 = app.screen.width / 2 - (spacing * 3) / 2;
      bunnies.forEach((bunny, i) => {
        bunny.x = newStartX2 + i * spacing;
        bunny.y = app.screen.height / 2;
        bunny.eventMode = "static";
        bunny.cursor = "pointer";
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

  return scene;
}