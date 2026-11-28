import { GlowFilter } from "pixi-filters";
import { Container, Sprite, Assets, Application} from "pixi.js";

export function createScene(app: Application): Container {
  const scene = new Container();

  // Background
  const bg = Sprite.from(Assets.get("background"));
  bg.width = app.screen.width;
  bg.height = app.screen.height;
  bg.texture.source.scaleMode = "nearest";
  scene.addChild(bg);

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

    // Click handler - bounce animation
    bunny.on("pointerdown", () => {
      bunny.scale.set(originalScale * 1.3);
      setTimeout(() => {
        bunny.scale.set(originalScale);
      }, 150);
    });

    scene.addChild(bunny);
    bunnies.push(bunny);
  }

  // Handle resize
  const resize = () => {
    bg.width = app.screen.width;
    bg.height = app.screen.height;

    const startX = app.screen.width / 2 - (spacing * 3) / 2;
    const y = app.screen.height / 2;
    bunnies.forEach((bunny, i) => {
      bunny.x = startX + i * spacing;
      bunny.y = y;
    });
  };

  app.renderer.on("resize", resize);

  // Cleanup on destroy
  scene.destroy = () => {
    app.renderer.off("resize", resize);
    Container.prototype.destroy.call(scene);
  };

  return scene;
}