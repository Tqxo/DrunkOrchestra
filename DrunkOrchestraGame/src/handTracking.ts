import { FilesetResolver, HandLandmarker, type HandLandmarkerResult, type NormalizedLandmark } from '@mediapipe/tasks-vision';

// MediaPipe hand landmark indices
// 0=wrist, 1-4=thumb, 5-8=index, 9-12=middle, 13-16=ring, 17-20=pinky
const FINGER_TIPS = [4, 8, 12, 16, 20];
const FINGER_PIPS = [3, 6, 10, 14, 18];
const FINGER_NAMES = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const;

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],      // thumb
  [0, 5], [5, 6], [6, 7], [7, 8],      // index
  [5, 9], [9, 10], [10, 11], [11, 12], // middle
  [9, 13], [13, 14], [14, 15], [15, 16], // ring
  [13, 17], [17, 18], [18, 19], [19, 20], // pinky
  [0, 17]                               // wrist to pinky base
];

export type FingerName = typeof FINGER_NAMES[number];
export type Handedness = 'Left' | 'Right';

export interface FingerStates {
  thumb: boolean;
  index: boolean;
  middle: boolean;
  ring: boolean;
  pinky: boolean;
}

export interface Landmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
  presence?: number;
}

export interface HandPose {
  // Finger states (true = extended/open, false = curled/closed)
  fingers: FingerStates;

  // Overall clench: 0 = fully open, 1 = fully closed
  clench: number;

  // Wrist orientation in degrees
  // Roll: rotation around wrist-forward axis (-180 to 180, positive = thumb up)
  wristRoll: number;
  // Yaw: rotation up/down (-90 to 90, positive = wrist bent back)
  wristYaw: number;

  // Raw wrist direction vector (normalized)
  wristDirection: { x: number; y: number; z: number };

  // Palm normal vector (pointing out of palm)
  palmNormal: { x: number; y: number; z: number };

  // Confidence of handedness classification
  handednessConfidence: number;

  // Raw landmarks
  landmarks: Landmark[];

  // Timestamp
  timestamp: number;
}

export interface HandTrackingResult {
  leftHand: HandPose | null;
  rightHand: HandPose | null;
  timestamp: number;
}

export interface HandTrackingConfig {
  videoElement: HTMLVideoElement;
  canvasElement?: HTMLCanvasElement;
  onResult?: (result: HandTrackingResult) => void;
  onNoHands?: () => void;
  onError?: (error: Error) => void;
  onPermissionChange?: (granted: boolean) => void;
  onVideoReady?: () => void;
  // Smoothing factor for pose (0 = no smoothing, 1 = max smoothing)
  smoothing?: number;
  // Flip output coordinates to match mirrored display (CSS transform: scaleX(-1))
  // When true, landmarks.x and vector x-components are mirrored (x -> 1 - x)
  flipOutput?: boolean;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpVec(a: {x: number; y: number; z: number}, b: {x: number; y: number; z: number}, t: number): {x: number; y: number; z: number} {
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    z: lerp(a.z, b.z, t)
  };
}

function vecLength(v: {x: number; y: number; z: number}): number {
  return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
}

function vecNormalize(v: {x: number; y: number; z: number}): {x: number; y: number; z: number} {
  const len = vecLength(v);
  if (len === 0) return { x: 0, y: 0, z: 0 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function vecSub(a: {x: number; y: number; z: number}, b: {x: number; y: number; z: number}): {x: number; y: number; z: number} {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function vecCross(a: {x: number; y: number; z: number}, b: {x: number; y: number; z: number}): {x: number; y: number; z: number} {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x
  };
}

function vecDot(a: {x: number; y: number; z: number}, b: {x: number; y: number; z: number}): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function angleBetween(v1: {x: number; y: number; z: number}, v2: {x: number; y: number; z: number}): number {
  const dot = vecDot(vecNormalize(v1), vecNormalize(v2));
  return Math.acos(Math.max(-1, Math.min(1, dot))) * 180 / Math.PI;
}

export class HandTracker {
  private handLandmarker: HandLandmarker | null = null;
  private config: Required<HandTrackingConfig>;
  private animationFrameId: number | null = null;
  private isRunning = false;
  private videoReady = false;
  private currentStream: MediaStream | null = null;

  // Smoothing state
  private prevLeftPose: HandPose | null = null;
  private prevRightPose: HandPose | null = null;

  // Temporal landmark filtering (3-frame weighted average for motion blur reduction)
  private leftLandmarkHistory: NormalizedLandmark[][] = [];
  private rightLandmarkHistory: NormalizedLandmark[][] = [];
  private readonly LANDMARK_HISTORY_MAX = 3;

  // Hand identity tracking for temporal consistency (prevents left/right swap)
  private lastLeftWristX: number | null = null;   // In CAMERA coordinates (0-1, left side = smaller X)
  private lastRightWristX: number | null = null;
  private readonly HAND_SWAP_THRESHOLD = 0.30;    // Min X separation to trust spatial ordering
  private readonly MIN_HANDEDNESS_CONFIDENCE = 0.7; // Below this, use spatial fallback

  constructor(config: HandTrackingConfig) {
    this.config = {
      videoElement: config.videoElement,
      canvasElement: config.canvasElement || document.createElement('canvas'),
      onResult: config.onResult || (() => {}),
      onNoHands: config.onNoHands || (() => {}),
      onError: config.onError || (() => {}),
      onPermissionChange: config.onPermissionChange || (() => {}),
      onVideoReady: config.onVideoReady || (() => {}),
      smoothing: config.smoothing ?? 0.3,
      flipOutput: config.flipOutput ?? false
    };
    this.setupVideoListeners();
  }

  private setupVideoListeners(): void {
    const { videoElement } = this.config;

    videoElement.addEventListener('loadedmetadata', () => {
      this.videoReady = true;
      this.resizeCanvas();
      this.config.onVideoReady?.();
      // Start detection loop once video metadata is loaded and video is playing
      if (!videoElement.paused && !this.isRunning) {
        this.startDetectionLoop();
      }
    });

    videoElement.addEventListener('resize', () => this.resizeCanvas());
    videoElement.addEventListener('play', () => {
      // Only start if video is ready (has metadata)
      if (this.videoReady && !this.isRunning) {
        this.startDetectionLoop();
      }
    });
    videoElement.addEventListener('pause', () => this.stopDetectionLoop());
  }

  private resizeCanvas(): void {
    const { videoElement, canvasElement } = this.config;
    if (videoElement.videoWidth > 0 && videoElement.videoHeight > 0) {
      canvasElement.width = videoElement.videoWidth;
      canvasElement.height = videoElement.videoHeight;
    }
  }

  async initialize(): Promise<void> {
    try {
      this.currentStream = await this.requestCameraPermission();

      const vision = await FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm'
      );

      this.handLandmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
          delegate: 'GPU'
        },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.05,
        minHandPresenceConfidence: 0.3,
        minTrackingConfidence: 0.4,
      });

      this.config.onPermissionChange?.(true);

      // Start detection loop if video is already ready and playing
      if (this.videoReady && !this.config.videoElement.paused && !this.isRunning) {
        this.startDetectionLoop();
      }
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      this.config.onError?.(err);
      this.config.onPermissionChange?.(false);
      throw err;
    }
  }

  private async requestCameraPermission(): Promise<MediaStream> {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 60 }
        }
      });

      this.config.videoElement.srcObject = stream;
      await this.config.videoElement.play();
      return stream;
    } catch (error) {
      if (error instanceof DOMException) {
        switch (error.name) {
          case 'NotAllowedError':
            throw new Error('Camera permission denied. Please allow camera access in your browser settings and reload.');
          case 'NotFoundError':
            throw new Error('No camera found. Please connect a camera and reload.');
          case 'NotReadableError':
            throw new Error('Camera is already in use by another application.');
          case 'OverconstrainedError':
            throw new Error('Camera does not support the requested resolution.');
          default:
            throw new Error(`Camera error: ${error.message}`);
        }
      }
      throw error;
    }
  }

  startDetectionLoop(): void {
    if (this.isRunning || !this.handLandmarker || !this.videoReady) return;
    this.isRunning = true;
    this.detectLoop();
  }

  stopDetectionLoop(): void {
    this.isRunning = false;
    if (this.animationFrameId !== null) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
  }

  private detectLoop = (): void => {
    if (!this.isRunning || !this.handLandmarker || this.config.videoElement.paused || this.config.videoElement.ended) {
      if (this.isRunning) {
        this.animationFrameId = requestAnimationFrame(this.detectLoop);
      }
      return;
    }

    try {
      const results = this.handLandmarker.detectForVideo(this.config.videoElement, performance.now());
      this.processResults(results);
    } catch (error) {
      console.error('Detection error:', error);
    }

    this.animationFrameId = requestAnimationFrame(this.detectLoop);
  };

  private processResults(results: HandLandmarkerResult): void {
    const { landmarks, handedness } = results;

    if (landmarks.length === 0) {
      this.clearOverlay();
      this.config.onNoHands?.();
      this.prevLeftPose = null;
      this.prevRightPose = null;
      this.leftLandmarkHistory = [];
      this.rightLandmarkHistory = [];
      this.lastLeftWristX = null;
      this.lastRightWristX = null;
      return;
    }

    // Robust hand separation: combine MediaPipe handedness + spatial reasoning + temporal consistency
    const { leftLandmarks, leftHandedness, rightLandmarks, rightHandedness } = this.separateHands(landmarks, handedness);

    // Apply temporal landmark filtering to reduce motion blur jitter
    const filteredLeftLandmarks = leftLandmarks ? this.filterLandmarks(leftLandmarks, true) : null;
    const filteredRightLandmarks = rightLandmarks ? this.filterLandmarks(rightLandmarks, false) : null;

    // Process each hand with filtered landmarks
    const leftPose = filteredLeftLandmarks ? this.computeHandPose(filteredLeftLandmarks, leftHandedness!, true) : null;
    const rightPose = filteredRightLandmarks ? this.computeHandPose(filteredRightLandmarks, rightHandedness!, false) : null;

    // Apply adaptive smoothing
    const smoothedLeft = leftPose ? this.smoothPose(this.prevLeftPose, leftPose) : null;
    const smoothedRight = rightPose ? this.smoothPose(this.prevRightPose, rightPose) : null;

    this.prevLeftPose = smoothedLeft;
    this.prevRightPose = smoothedRight;

    // Update wrist X positions for temporal consistency
    if (smoothedLeft) this.lastLeftWristX = smoothedLeft.landmarks[0].x;
    if (smoothedRight) this.lastRightWristX = smoothedRight.landmarks[0].x;

    const result: HandTrackingResult = {
      leftHand: smoothedLeft,
      rightHand: smoothedRight,
      timestamp: performance.now()
    };

    this.drawLandmarks(landmarks, handedness);
    this.config.onResult?.(result);
  }

  /**
   * Robust hand separation using multiple signals:
   * 1. MediaPipe handedness classification (when confidence is high)
   * 2. Spatial reasoning: left hand = left side of frame (camera coordinates)
   * 3. Temporal consistency: hands don't swap sides between frames
   */
  private separateHands(
    landmarks: NormalizedLandmark[][],
    handedness: HandLandmarkerResult['handedness']
  ): {
    leftLandmarks: NormalizedLandmark[] | null;
    leftHandedness: HandLandmarkerResult['handedness'][0] | null;
    rightLandmarks: NormalizedLandmark[] | null;
    rightHandedness: HandLandmarkerResult['handedness'][0] | null;
  } {
    // Single hand: trust MediaPipe handedness (with spatial sanity check)
    if (landmarks.length === 1) {
      const h = handedness[0][0];
      const lm = landmarks[0];
      const wristX = lm[0].x; // Camera coordinates: left side = smaller X
      const isLeftBySpace = wristX < 0.5;

      // If MediaPipe confidence is high, trust it; otherwise use spatial
      const useMediaPipe = h.score >= this.MIN_HANDEDNESS_CONFIDENCE;
      const isLeft = useMediaPipe ? (h.categoryName === 'Left') : isLeftBySpace;

      if (isLeft) {
        return { leftLandmarks: lm, leftHandedness: handedness[0], rightLandmarks: null, rightHandedness: null };
      } else {
        return { leftLandmarks: null, leftHandedness: null, rightLandmarks: lm, rightHandedness: handedness[0] };
      }
    }

    // Two hands: use spatial ordering as primary, MediaPipe as tiebreaker
    const hand0 = { landmarks: landmarks[0], handedness: handedness[0][0], wristX: landmarks[0][0].x };
    const hand1 = { landmarks: landmarks[1], handedness: handedness[1][0], wristX: landmarks[1][0].x };

    // Sort by wrist X (camera coordinates: smaller X = left side of frame)
    const [leftCandidate, rightCandidate] = hand0.wristX < hand1.wristX ? [hand0, hand1] : [hand1, hand0];
    const spatialSeparation = rightCandidate.wristX - leftCandidate.wristX;

    // Check if MediaPipe agrees with spatial ordering
    const mpAgrees = (leftCandidate.handedness.categoryName === 'Left' && rightCandidate.handedness.categoryName === 'Right');
    const mpLeftConf = leftCandidate.handedness.score;
    const mpRightConf = rightCandidate.handedness.score;
    const mpBothConfident = mpLeftConf >= this.MIN_HANDEDNESS_CONFIDENCE && mpRightConf >= this.MIN_HANDEDNESS_CONFIDENCE;

    // Check temporal consistency (did hands swap sides since last frame?)
    let temporalAgrees = true;
    if (this.lastLeftWristX !== null && this.lastRightWristX !== null) {
      const leftMovedToRight = leftCandidate.wristX > this.lastRightWristX - this.HAND_SWAP_THRESHOLD;
      const rightMovedToLeft = rightCandidate.wristX < this.lastLeftWristX + this.HAND_SWAP_THRESHOLD;
      temporalAgrees = !leftMovedToRight && !rightMovedToLeft;
    }

    // Decision logic:
    // - If spatial separation is clear AND temporal consistent -> trust spatial
    // - If MediaPipe confident AND agrees with spatial -> trust MediaPipe
    // - If MediaPipe confident but disagrees -> trust spatial (more reliable in low light)
    // - Fallback to spatial

    const trustSpatial = spatialSeparation > this.HAND_SWAP_THRESHOLD && temporalAgrees;
    const trustMediaPipe = mpBothConfident && mpAgrees;

    let finalLeft = leftCandidate;
    let finalRight = rightCandidate;

    if (trustMediaPipe && !trustSpatial) {
      // MediaPipe confident but spatial unclear - use MediaPipe ordering
      finalLeft = leftCandidate.handedness.categoryName === 'Left' ? leftCandidate : rightCandidate;
      finalRight = finalLeft === leftCandidate ? rightCandidate : leftCandidate;
    } else if (!trustSpatial && !trustMediaPipe) {
      // Both unclear - use spatial as last resort
      finalLeft = leftCandidate;
      finalRight = rightCandidate;
    }
    // Otherwise trustSpatial wins (default)

    return {
      leftLandmarks: finalLeft.landmarks,
      leftHandedness: [{ categoryName: 'Left', score: finalLeft.handedness.score }] as HandLandmarkerResult['handedness'][0],
      rightLandmarks: finalRight.landmarks,
      rightHandedness: [{ categoryName: 'Right', score: finalRight.handedness.score }] as HandLandmarkerResult['handedness'][0]
    };
  }

  /**
   * Temporal landmark filtering: 3-frame weighted average
   * Reduces motion blur jitter by smoothing raw landmark positions over time
   * Weights: current=0.6, previous=0.3, older=0.1
   */
  private filterLandmarks(landmarks: NormalizedLandmark[], isLeft: boolean): NormalizedLandmark[] {
    const history = isLeft ? this.leftLandmarkHistory : this.rightLandmarkHistory;
    history.push(landmarks);
    if (history.length > this.LANDMARK_HISTORY_MAX) history.shift();

    // Weighted average: newest frame gets 0.6, previous 0.3, older 0.1
    return landmarks.map((_, i) => {
      const curr = landmarks[i];
      const prev1 = history[history.length - 2]?.[i];
      const prev2 = history[history.length - 3]?.[i];

      const weightCurr = 0.6;
      const weightPrev1 = prev1 ? 0.3 : 0;
      const weightPrev2 = prev2 ? 0.1 : 0;
      const totalWeight = weightCurr + weightPrev1 + weightPrev2;

      return {
        x: (curr.x * weightCurr + (prev1?.x ?? curr.x) * weightPrev1 + (prev2?.x ?? curr.x) * weightPrev2) / totalWeight,
        y: (curr.y * weightCurr + (prev1?.y ?? curr.y) * weightPrev1 + (prev2?.y ?? curr.y) * weightPrev2) / totalWeight,
        z: (curr.z * weightCurr + (prev1?.z ?? curr.z) * weightPrev1 + (prev2?.z ?? curr.z) * weightPrev2) / totalWeight,
        visibility: curr.visibility,
        presence: curr.presence
      } as NormalizedLandmark;
    });
  }

  private smoothPose(prev: HandPose | null, current: HandPose): HandPose {
    if (!prev) return current;

    // Adaptive smoothing: less smoothing when moving fast, more when slow
    // Calculate movement velocity from wrist direction change
    const dx = current.wristDirection.x - prev.wristDirection.x;
    const dy = current.wristDirection.y - prev.wristDirection.y;
    const dz = current.wristDirection.z - prev.wristDirection.z;
    const velocity = Math.sqrt(dx * dx + dy * dy + dz * dz);

    // Base smoothing from config (default 0.3)
    // Reduce smoothing proportionally to velocity (fast movement = less smoothing = more responsive)
    // Clamp between 0.05 (min) and base smoothing (max)
    const baseSmoothing = this.config.smoothing;
    const adaptiveSmoothing = Math.max(0.05, baseSmoothing - velocity * 3);

    const t = adaptiveSmoothing;
    return {
      ...current,
      clench: lerp(prev.clench, current.clench, t),
      wristRoll: lerp(prev.wristRoll, current.wristRoll, t),
      wristYaw: lerp(prev.wristYaw, current.wristYaw, t),
      wristDirection: lerpVec(prev.wristDirection, current.wristDirection, t),
      palmNormal: lerpVec(prev.palmNormal, current.palmNormal, t),
      fingers: {
        thumb: current.fingers.thumb,
        index: current.fingers.index,
        middle: current.fingers.middle,
        ring: current.fingers.ring,
        pinky: current.fingers.pinky
      }
    };
  }

  /**
   * Compute complete hand pose from landmarks
   */
  private computeHandPose(
    landmarks: NormalizedLandmark[],
    handedness: HandLandmarkerResult['handedness'][0],
    isLeft: boolean
  ): HandPose {
    // Finger extension states
    const fingers = this.getFingerStates(landmarks, !isLeft); // MediaPipe: Left hand in camera = user's right

    // Overall clench (0 = open, 1 = closed)
    const extendedCount = Object.values(fingers).filter(v => v).length;
    const clench = 1 - extendedCount / 5;

    // Wrist direction: from wrist (0) to middle finger MCP (9)
    const wrist = landmarks[0];
    const middleMcp = landmarks[9];
    const wristDirection = vecNormalize(vecSub(middleMcp, wrist));

    // Palm normal: cross product of index MCP->pinky MCP and wrist->middle MCP
    const indexMcp = landmarks[5];
    const pinkyMcp = landmarks[17];
    const palmX = vecNormalize(vecSub(pinkyMcp, indexMcp)); // Points from index to pinky
    const palmNormal = vecNormalize(vecCross(palmX, wristDirection));

    // Wrist roll: angle between palm X axis and horizontal plane
    // Project palmX onto horizontal plane (y=0)
    const palmXHorizontal = vecNormalize({ x: palmX.x, y: 0, z: palmX.z });
    const rollAngle = angleBetween(palmXHorizontal, { x: 1, y: 0, z: 0 });
    // Determine sign: if palm normal Y is positive (pointing up), roll is positive (thumb up)
    const wristRoll = palmNormal.y > 0 ? rollAngle : -rollAngle;

    // Wrist yaw: angle between wrist direction and horizontal plane
    // Positive = wrist bent back (palm facing up), negative = wrist bent forward
    const wristDirHorizontal = vecNormalize({ x: wristDirection.x, y: 0, z: wristDirection.z });
    const yawAngle = angleBetween(wristDirection, wristDirHorizontal);
    const wristYaw = wristDirection.y > 0 ? yawAngle : -yawAngle;

    return {
      fingers,
      clench,
      wristRoll,
      wristYaw,
      wristDirection,
      palmNormal,
      handednessConfidence: handedness[0].score,
      landmarks: landmarks.map(lm => ({ x: lm.x, y: lm.y, z: lm.z, visibility: lm.visibility, presence: lm.presence })),
      timestamp: performance.now()
    };
  }

  /**
   * Determine if each finger is extended
   * Uses raw MediaPipe coordinates (not mirrored)
   * For right hand (camera view): thumb extended = tip.x > pip.x
   * For left hand (camera view): thumb extended = tip.x < pip.x
   * Other fingers: extended = tip.y < pip.y (tip higher than PIP)
   */
  private getFingerStates(landmarks: NormalizedLandmark[], isRightHand: boolean): FingerStates {
    const states: Partial<FingerStates> = {};

    for (let i = 0; i < 5; i++) {
      const tip = landmarks[FINGER_TIPS[i]];
      const pip = landmarks[FINGER_PIPS[i]];
      const name = FINGER_NAMES[i];

      let isExtended: boolean;

      if (i === 0) { // Thumb
        // In RAW camera coordinates:
        // Right hand (user's left): thumb extended = tip.x > pip.x
        // Left hand (user's right): thumb extended = tip.x < pip.x
        isExtended = isRightHand ? tip.x > pip.x : tip.x < pip.x;
      } else {
        // Other fingers: extended = tip higher (smaller Y) than PIP
        isExtended = tip.y < pip.y;
      }

      states[name] = isExtended;
    }

    return states as FingerStates;
  }

  private drawLandmarks(landmarksArray: NormalizedLandmark[][], handedness: HandLandmarkerResult['handedness']): void {
    const { canvasElement } = this.config;
    const ctx = canvasElement.getContext('2d');
    if (!ctx) return;

    const w = canvasElement.width;
    const h = canvasElement.height;

    ctx.clearRect(0, 0, w, h);
    ctx.save();
    // Mirror the canvas to match the flipped video display
    ctx.translate(w, 0);
    ctx.scale(-1, 1);

    // Draw each hand
    for (let i = 0; i < landmarksArray.length; i++) {
      const landmarks = landmarksArray[i];
      const handType = handedness[i]?.[0]?.categoryName || 'Unknown';
      const color = handType === 'Right' ? '#667eea' : '#f87171';

      // Draw connections
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (const [a, b] of HAND_CONNECTIONS) {
        const pa = landmarks[a];
        const pb = landmarks[b];
        ctx.moveTo(pa.x * w, pa.y * h);
        ctx.lineTo(pb.x * w, pb.y * h);
      }
      ctx.stroke();

      // Draw landmarks
      ctx.fillStyle = handType === 'Right' ? '#4ade80' : '#fca5a5';
      for (const lm of landmarks) {
        ctx.beginPath();
        ctx.arc(lm.x * w, lm.y * h, 4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Highlight finger tips
      ctx.fillStyle = '#fbbf24';
      for (const tipIdx of FINGER_TIPS) {
        const lm = landmarks[tipIdx];
        ctx.beginPath();
        ctx.arc(lm.x * w, lm.y * h, 6, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw handedness label
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 14px sans-serif';
      ctx.fillText(`Hand: ${handType} (${handedness[i][0].score.toFixed(2)})`, 10, 30 + i * 25);
    }

    ctx.restore();
  }

  private clearOverlay(): void {
    const { canvasElement } = this.config;
    const ctx = canvasElement.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvasElement.width, canvasElement.height);
    }
  }

  /**
   * Force re-request camera permission by stopping current stream and getting a new one
   */
  async resetCamera(): Promise<void> {
    this.stopDetectionLoop();
    if (this.currentStream) {
      this.currentStream.getTracks().forEach(track => track.stop());
      this.currentStream = null;
    }
    this.config.videoElement.srcObject = null;
    this.videoReady = false;
    this.prevLeftPose = null;
    this.prevRightPose = null;
    await this.initialize();
    this.startDetectionLoop();
  }

  dispose(): void {
    this.stopDetectionLoop();
    if (this.handLandmarker) {
      this.handLandmarker.close();
      this.handLandmarker = null;
    }
    if (this.currentStream) {
      this.currentStream.getTracks().forEach(track => track.stop());
      this.currentStream = null;
    }
    this.config.videoElement.srcObject = null;
  }
}

export async function createHandTracker(config: HandTrackingConfig): Promise<HandTracker> {
  const tracker = new HandTracker(config);
  await tracker.initialize();
  return tracker;
}