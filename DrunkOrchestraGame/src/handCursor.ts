import { Graphics } from "pixi.js";

export interface HandCursorOptions {
  /** Circle radius in pixels */
  radius?: number;
  /** Stroke width */
  strokeWidth?: number;
  /** Stroke color (hex) */
  strokeColor?: number;
  /** Color function: receives clench (0-1), returns hex color */
  colorFn?: (clench: number) => number;
  /** Z-index for rendering order */
  zIndex?: number;
  /** Landmark index to track (default: 9 = middle finger MCP) */
  landmarkIndex?: number;
}

/**
 * A reusable hand cursor that follows a hand landmark and changes color based on clench.
 * Can be used for left hand, right hand, or any tracked point.
 */
export class HandCursor extends Graphics {
  private options: Required<HandCursorOptions>;

  constructor(options: HandCursorOptions = {}) {
    super();

    this.options = {
      radius: options.radius ?? 30,
      strokeWidth: options.strokeWidth ?? 4,
      strokeColor: options.strokeColor ?? 0xffffff,
      colorFn: options.colorFn ?? ((clench) => {
        const r = Math.round(255 * clench);
        const g = Math.round(255 * (1 - clench));
        return (r << 16) | (g << 8);
      }),
      zIndex: options.zIndex ?? 1000,
      landmarkIndex: options.landmarkIndex ?? 9,
    };

    this.zIndex = this.options.zIndex;
    this.visible = false;
  }

  /**
   * Update cursor position and appearance from a hand pose.
   * @param pose - Hand pose from hand tracking (can be null to hide)
   * @param screenWidth - Screen width in pixels
   * @param screenHeight - Screen height in pixels
   * @param flipX - Whether to flip X coordinate (for mirrored display)
   */
  updateFromPose(
    pose: { landmarks: { x: number; y: number }[]; clench: number } | null,
    screenWidth: number,
    screenHeight: number,
    flipX: boolean = false
  ): void {
    if (!pose || !pose.landmarks || pose.landmarks.length === 0) {
      this.visible = false;
      return;
    }

    const idx = this.options.landmarkIndex;
    if (idx >= pose.landmarks.length) {
      this.visible = false;
      return;
    }

    this.visible = true;

    const lm = pose.landmarks[idx];
    const x = flipX ? (1 - lm.x) * screenWidth : lm.x * screenWidth;
    const y = lm.y * screenHeight;

    this.position.set(x, y);

    const color = this.options.colorFn(pose.clench);

    this.clear();
    this.circle(0, 0, this.options.radius);
    this.fill(color);
    this.stroke({ width: this.options.strokeWidth, color: this.options.strokeColor });
  }

  /** Set visibility directly */
  setVisible(visible: boolean): void {
    this.visible = visible;
  }

  /** Update options at runtime */
  setOptions(options: Partial<HandCursorOptions>): void {
    this.options = { ...this.options, ...options };
    if (options.zIndex !== undefined) this.zIndex = options.zIndex;
  }
}

/** Create a cursor for the right hand (green→red) */
export function createRightHandCursor(options: HandCursorOptions = {}): HandCursor {
  return new HandCursor({
    colorFn: (clench) => {
      const r = Math.round(255 * clench);
      const g = Math.round(255 * (1 - clench));
      return (r << 16) | (g << 8);
    },
    ...options,
  });
}

/** Create a cursor for the left hand (blue→purple) */
export function createLeftHandCursor(options: HandCursorOptions = {}): HandCursor {
  return new HandCursor({
    colorFn: (clench) => {
      const r = Math.round(128 + 127 * clench);
      const g = Math.round(255 * (1 - clench));
      const b = Math.round(255 * clench);
      return (r << 16) | (g << 8) | b;
    },
    ...options,
  });
}