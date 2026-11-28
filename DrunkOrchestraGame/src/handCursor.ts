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
  /** Smoothing factor (0 = no smoothing, 1 = max smoothing). Higher = smoother but more lag. */
  smoothing?: number;
}

/**
 * A reusable hand cursor that follows a hand landmark and changes color based on clench.
 * Can be used for left hand, right hand, or any tracked point.
 */
export class HandCursor extends Graphics {
  private options: Required<HandCursorOptions>;
  private smoothedX: number = 0;
  private smoothedY: number = 0;
  private hasPosition: boolean = false;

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
      smoothing: options.smoothing ?? 0.15,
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
    // If no pose, keep current state (position, color, visibility) unchanged
    if (!pose || !pose.landmarks || pose.landmarks.length === 0) {
      return;
    }

    const idx = this.options.landmarkIndex;
    if (idx >= pose.landmarks.length) {
      return;
    }

    this.visible = true;

    const lm = pose.landmarks[idx];
    const targetX = flipX ? (1 - lm.x) * screenWidth : lm.x * screenWidth;
    const targetY = lm.y * screenHeight;

    // Apply smoothing (lerp towards target)
    const smoothing = this.options.smoothing;
    if (!this.hasPosition) {
      this.smoothedX = targetX;
      this.smoothedY = targetY;
      this.hasPosition = true;
    } else {
      this.smoothedX += (targetX - this.smoothedX) * smoothing;
      this.smoothedY += (targetY - this.smoothedY) * smoothing;
    }

    this.position.set(this.smoothedX, this.smoothedY);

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

  /** Reset smoothing (call when hand reappears after being lost) */
  resetSmoothing(): void {
    this.hasPosition = false;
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