import { Container, Sprite, Assets } from "pixi.js";

export interface HandCursorOptions {
  /** Sprite scale factor */
  scale?: number;
  /** Z-index for rendering order */
  zIndex?: number;
  /** Landmark index to track (default: 9 = middle finger MCP) */
  landmarkIndex?: number;
  /** Smoothing factor (0 = no smoothing, 1 = max smoothing). Higher = smoother but more lag. */
  smoothing?: number;
  /** Whether this is a left hand cursor (flips horizontally) */
  isLeftHand?: boolean;
}

/**
 * A reusable hand cursor that follows a hand landmark using a hand.png sprite.
 * The left hand cursor is horizontally flipped since the asset is a right hand.
 */
export class HandCursor extends Container {
  private sprite: Sprite;
  private options: Required<HandCursorOptions>;
  private smoothedX: number = 0;
  private smoothedY: number = 0;
  private hasPosition: boolean = false;

  constructor(options: HandCursorOptions = {}) {
    super();

    this.options = {
      scale: options.scale ?? 1.5,
      zIndex: options.zIndex ?? 1000,
      landmarkIndex: options.landmarkIndex ?? 9,
      smoothing: options.smoothing ?? 0.15,
      isLeftHand: options.isLeftHand ?? false,
    };

    this.zIndex = this.options.zIndex;
    this.visible = false;

    // Create sprite from hand.png asset
    this.sprite = new Sprite(Assets.get("hand"));
    this.sprite.anchor.set(0.5, 0.5);
    this.sprite.scale.set(this.options.scale);

    // Flip horizontally for left hand (since asset is a right hand)
    if (this.options.isLeftHand) {
      this.sprite.scale.x = -this.options.scale;
    }

    this.addChild(this.sprite);
  }

  /**
   * Update cursor position from a hand pose.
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
    // If no pose, keep current state (position, visibility) unchanged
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
  }

  /** Set visibility directly */
  setVisible(visible: boolean): void {
    this.visible = visible;
  }

  /** Update options at runtime */
  setOptions(options: Partial<HandCursorOptions>): void {
    this.options = { ...this.options, ...options };
    if (options.zIndex !== undefined) this.zIndex = options.zIndex;
    if (options.scale !== undefined) {
      this.sprite.scale.set(this.options.scale);
      if (this.options.isLeftHand) {
        this.sprite.scale.x = -this.options.scale;
      }
    }
    if (options.isLeftHand !== undefined) {
      this.sprite.scale.x = this.options.isLeftHand ? -this.options.scale : this.options.scale;
    }
  }

  /** Reset smoothing (call when hand reappears after being lost) */
  resetSmoothing(): void {
    this.hasPosition = false;
  }
}

/** Create a cursor for the right hand (uses hand.png as-is) */
export function createRightHandCursor(options: HandCursorOptions = {}): HandCursor {
  return new HandCursor({
    isLeftHand: false,
    ...options,
  });
}

/** Create a cursor for the left hand (flips hand.png horizontally) */
export function createLeftHandCursor(options: HandCursorOptions = {}): HandCursor {
  return new HandCursor({
    isLeftHand: true,
    ...options,
  });
}