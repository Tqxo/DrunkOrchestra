import { Container, Graphics, Rectangle, Text, TextStyle } from "pixi.js";

import type { SongInfo } from "./audioEngine.ts";

const FONT = '"Geist Pixel", monospace';

// The scene sorts by zIndex and the HUD / status text use 1000, so sit above all of it.
const OVERLAY_Z = 2000;

/** Dims the whole screen while the game is paused. Click (or any key, handled in scene.ts) resumes. */
export class PauseOverlay extends Container {
  private bg = new Graphics();
  private title: Text;
  private hint: Text;

  constructor(
    private screenW: number,
    private screenH: number,
    onResume: () => void,
  ) {
    super();

    this.title = new Text({
      text: "PAUSED",
      style: new TextStyle({
        fontFamily: FONT,
        fontSize: 72,
        fontWeight: "bold",
        fill: 0xffffff,
        stroke: { color: 0x000000, width: 6 },
        align: "center",
      }),
    });
    this.title.anchor.set(0.5);

    this.hint = new Text({
      text: "Press any key to resume",
      style: new TextStyle({
        fontFamily: FONT,
        fontSize: 24,
        fill: 0xcccccc,
        stroke: { color: 0x000000, width: 3 },
        align: "center",
      }),
    });
    this.hint.anchor.set(0.5);

    this.addChild(this.bg, this.title, this.hint);
    this.zIndex = OVERLAY_Z;
    this.on("pointerdown", onResume);
    this.visible = false;
    this.layout();
  }

  public show(): void {
    this.visible = true;
    // A full-screen target so clicks can't fall through to the bunnies underneath.
    this.eventMode = "static";
  }

  public hide(): void {
    this.visible = false;
    this.eventMode = "none";
  }

  public resize(w: number, h: number): void {
    this.screenW = w;
    this.screenH = h;
    this.layout();
  }

  private layout(): void {
    this.bg.clear();
    this.bg.rect(0, 0, this.screenW, this.screenH);
    this.bg.fill({ color: 0x000000, alpha: 0.7 });
    this.hitArea = new Rectangle(0, 0, this.screenW, this.screenH);
    this.title.position.set(this.screenW / 2, this.screenH / 2 - 30);
    this.hint.position.set(this.screenW / 2, this.screenH / 2 + 40);
  }
}

interface SongRow {
  container: Container;
  bg: Graphics;
  label: Text;
  badge: Text;
}

const ROW_H = 56;
const ROW_GAP = 14;

/**
 * Start screen listing every song. Pick with the mouse (hover + click) or the
 * keyboard (up/down + Enter, or a number key).
 */
export class SongMenu extends Container {
  private bg = new Graphics();
  private title: Text;
  private subtitle: Text;
  private hint: Text;
  private rows: SongRow[] = [];
  private selected = 0;
  private done = false;
  private readonly onKeyDown = (e: KeyboardEvent) => this.handleKey(e);

  constructor(
    private screenW: number,
    private screenH: number,
    private songs: SongInfo[],
    private onSelect: (song: SongInfo) => void,
  ) {
    super();

    this.title = new Text({
      text: "DRUNK ORCHESTRA",
      style: new TextStyle({
        fontFamily: FONT,
        fontSize: 56,
        fontWeight: "bold",
        fill: 0xfbbf24,
        stroke: { color: 0x000000, width: 6 },
        align: "center",
      }),
    });
    this.title.anchor.set(0.5);

    this.subtitle = new Text({
      text: this.songs.length > 0 ? "Choose your concerto" : "No songs found",
      style: new TextStyle({
        fontFamily: FONT,
        fontSize: 24,
        fill: 0xffffff,
        stroke: { color: 0x000000, width: 3 },
        align: "center",
      }),
    });
    this.subtitle.anchor.set(0.5);

    this.hint = new Text({
      text: "↑ / ↓ to choose  ·  Enter or click to start",
      style: new TextStyle({
        fontFamily: FONT,
        fontSize: 16,
        fill: 0xaaaaaa,
        stroke: { color: 0x000000, width: 2 },
        align: "center",
      }),
    });
    this.hint.anchor.set(0.5);

    this.addChild(this.bg, this.title, this.subtitle, this.hint);

    this.songs.forEach((song, i) => {
      const container = new Container();
      container.eventMode = "static";
      container.cursor = "pointer";

      const rowBg = new Graphics();
      const badge = new Text({
        text: String(i + 1),
        style: new TextStyle({
          fontFamily: FONT,
          fontSize: 22,
          fontWeight: "bold",
          fill: 0x9ca3af,
        }),
      });
      badge.anchor.set(0.5);
      const label = new Text({
        text: song.title,
        style: new TextStyle({
          fontFamily: FONT,
          fontSize: 22,
          fontWeight: "bold",
          fill: 0xffffff,
          stroke: { color: 0x000000, width: 3 },
        }),
      });
      label.anchor.set(0, 0.5);

      container.addChild(rowBg, badge, label);
      container.on("pointerover", () => this.select(i));
      container.on("pointerdown", () => this.confirm(i));

      this.addChild(container);
      this.rows.push({ container, bg: rowBg, label, badge });
    });

    this.zIndex = OVERLAY_Z;
    this.eventMode = "static"; // swallow clicks so the bunnies behind can't be hit
    window.addEventListener("keydown", this.onKeyDown, true);
    this.layout();
  }

  public resize(w: number, h: number): void {
    this.screenW = w;
    this.screenH = h;
    this.layout();
  }

  public hide(): void {
    this.visible = false;
    this.eventMode = "none";
    window.removeEventListener("keydown", this.onKeyDown, true);
  }

  /** Brings the menu back (e.g. after a game over). The last song played stays highlighted. */
  public show(): void {
    this.done = false;
    this.visible = true;
    this.eventMode = "static";
    // Re-adding the same listener is a no-op, so this is safe even if it's still attached.
    window.addEventListener("keydown", this.onKeyDown, true);
    this.drawRows();
  }

  public override destroy(): void {
    window.removeEventListener("keydown", this.onKeyDown, true);
    super.destroy({ children: true });
  }

  private select(i: number): void {
    if (this.done || i === this.selected) return;
    this.selected = i;
    this.drawRows();
  }

  private confirm(i: number): void {
    const song = this.songs[i];
    if (this.done || !song) return;
    this.done = true;
    this.onSelect(song);
  }

  private handleKey(e: KeyboardEvent): void {
    if (this.done || this.songs.length === 0) return;
    const n = this.songs.length;
    if (e.key === "ArrowDown" || e.key === "s" || e.key === "S") {
      this.select((this.selected + 1) % n);
      e.preventDefault();
    } else if (e.key === "ArrowUp" || e.key === "w" || e.key === "W") {
      this.select((this.selected - 1 + n) % n);
      e.preventDefault();
    } else if (e.key === "Enter" || e.key === " ") {
      this.confirm(this.selected);
      e.preventDefault();
    } else if (e.key >= "1" && e.key <= "9" && Number(e.key) <= n) {
      this.confirm(Number(e.key) - 1);
    }
    // Menu keys never reach the in-game shortcuts behind it.
    e.stopImmediatePropagation();
  }

  private drawRows(): void {
    const rowW = Math.min(560, this.screenW - 80);
    this.rows.forEach((row, i) => {
      const active = i === this.selected;
      row.bg.clear();
      row.bg.roundRect(0, 0, rowW, ROW_H, 10);
      row.bg.fill({ color: active ? 0x14532d : 0x1a1a2e, alpha: 0.95 });
      row.bg.stroke({ width: 3, color: active ? 0x4ade80 : 0x4a4a6a });
      row.label.style.fill = active ? 0x4ade80 : 0xffffff;
      row.badge.style.fill = active ? 0x4ade80 : 0x9ca3af;
      row.badge.position.set(34, ROW_H / 2);
      row.label.position.set(66, ROW_H / 2);
    });
  }

  private layout(): void {
    this.bg.clear();
    this.bg.rect(0, 0, this.screenW, this.screenH);
    this.bg.fill({ color: 0x000000, alpha: 0.82 });
    this.hitArea = new Rectangle(0, 0, this.screenW, this.screenH);

    const rowW = Math.min(560, this.screenW - 80);
    const headerH = 120;
    const listH =
      this.rows.length * ROW_H + Math.max(0, this.rows.length - 1) * ROW_GAP;
    const totalH = headerH + listH + 50;
    const top = Math.max(24, (this.screenH - totalH) / 2);
    const cx = this.screenW / 2;

    this.title.position.set(cx, top + 30);
    this.subtitle.position.set(cx, top + 90);

    this.rows.forEach((row, i) => {
      row.container.position.set(
        cx - rowW / 2,
        top + headerH + i * (ROW_H + ROW_GAP),
      );
    });
    this.drawRows();

    this.hint.position.set(cx, top + headerH + listH + 36);
  }
}
