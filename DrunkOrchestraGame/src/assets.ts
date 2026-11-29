/**
 * The files in public/assets that load before the game starts. Each alias is
 * the name the rest of the code uses for its file.
 *
 * Paths are anchored to Vite's base path ("/" in dev, "/DrunkOrchestra/" in the
 * build) rather than relative to the page. A page-relative path breaks whenever
 * the page URL doesn't match the base, e.g. opening /DrunkOrchestra/ against a dev
 * server that serves from "/", or /DrunkOrchestra without the trailing slash; the
 * server then answers with index.html and loading fails with
 * `Unexpected token '<', "<!doctype "... is not valid JSON`.
 * Sprite sheet images are resolved relative to their .json, so they follow along.
 */
const BASE = import.meta.env.BASE_URL.replace(/\/?$/, "/");

export const assets = [
  { alias: "bunny", src: "assets/bunny.png" },
  { alias: "button", src: "assets/button.png" },
  { alias: "sfx-press", src: "assets/sounds/sfx-press.wav" },
  { alias: "background", src: "assets/art/background.png"},
  { alias: "crowd-center", src: "assets/art/crowd-center.png"},
  { alias: "crowd-right", src: "assets/art/crowd-right.png"},
  { alias: "crowd-left", src: "assets/art/crowd-left.png"},
  { alias: "viola", src: "assets/art/viola.json" },
  { alias: "oboe", src: "assets/art/oboe.json" },
  { alias: "drum", src: "assets/art/drum.json" },
  { alias: "piano", src: "assets/art/piano.json" },
  { alias: "trumpet", src: "assets/art/trumpet.json" },
  { alias: "hand", src: "assets/art/hand.png" },
  { alias: "flowers", src: "assets/art/flowers.png" },
  { alias: "money", src: "assets/art/money.png" },
  { alias: "tomato", src: "assets/art/tomato.png" },
  { alias: "chair", src: "assets/art/chair.png" },
].map((asset) => ({ ...asset, src: BASE + asset.src }));
