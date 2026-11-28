import { FilesetResolver, HandLandmarker, HandLandmarkerResult } from '@mediapipe/tasks-vision';

// Finger landmark indices for MediaPipe hand model
// Landmarks: 0=wrist, 1-4=thumb, 5-8=index, 9-12=middle, 13-16=ring, 17-20=pinky
const FINGER_TIPS = [4, 8, 12, 16, 20]; // thumb, index, middle, ring, pinky tips
const FINGER_PIPS = [3, 6, 10, 14, 18]; // thumb IP, index PIP, middle PIP, ring PIP, pinky PIP
const FINGER_NAMES = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const;

export type FingerName = typeof FINGER_NAMES[number];

export interface FingerStates {
  thumb: boolean;
  index: boolean;
  middle: boolean;
  ring: boolean;
  pinky: boolean;
}

export type HandState = 'open' | 'closed' | 'partial';

export interface HandTrackingResult {
  fingerStates: FingerStates;
  handState: HandState;
  confidence: number;
  handedness: 'Right' | 'Left';
  landmarks: NormalizedLandmark[];
}

export interface NormalizedLandmark {
  x: number;
  y: number;
  z: number;
}

export interface HandTrackingConfig {
  videoElement: HTMLVideoElement;
  canvasElement: HTMLCanvasElement;
  onResult?: (result: HandTrackingResult) => void;
  onError?: (error: Error) => void;
  onPermissionChange?: (granted: boolean) => void;
  onVideoReady?: () => void;
}

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4], // thumb
  [0, 5], [5, 6], [6, 7], [7, 8], // index
  [5, 9], [9, 10], [10, 11], [11, 12], // middle
  [9, 13], [13, 14], [14, 15], [15, 16], // ring
  [13, 17], [17, 18], [18, 19], [19, 20], // pinky
  [0, 17] // wrist to pinky base
];

export class HandTracker {
  private handLandmarker: HandLandmarker | null = null;
  private config: HandTrackingConfig;
  private animationFrameId: number | null = null;
  private lastFrameTime = performance.now();
  private isRunning = false;
  private videoReady = false;

  constructor(config: HandTrackingConfig) {
    this.config = config;
    this.setupVideoListeners();
  }

  private setupVideoListeners(): void {
    const { videoElement } = this.config;

    videoElement.addEventListener('loadedmetadata', () => {
      this.videoReady = true;
      this.resizeCanvas();
      this.config.onVideoReady?.();
    });

    videoElement.addEventListener('resize', () => this.resizeCanvas());
    videoElement.addEventListener('play', () => {
      if (!this.isRunning) this.startDetectionLoop();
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
      // Request camera permission first
      await this.requestCameraPermission();

      // Load MediaPipe HandLandmarker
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
        minHandDetectionConfidence: 0.5,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });

      this.config.onPermissionChange?.(true);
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
          width: { ideal: 640 },
          height: { ideal: 480 }
        }
      });

      this.config.videoElement.srcObject = stream;
      await this.config.videoElement.play();
      return stream;
    } catch (error) {
      // Provide specific error messages for common permission issues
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

    this.updateFPS();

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
      return;
    }

    // Find right hand (from camera perspective)
    let rightHandIndex = -1;
    for (let i = 0; i < handedness.length; i++) {
      if (handedness[i][0].categoryName === 'Right') {
        rightHandIndex = i;
        break;
      }
    }

    if (rightHandIndex === -1) {
      this.clearOverlay();
      return;
    }

    const handLandmarks = landmarks[rightHandIndex];
    const handHandedness = handedness[rightHandIndex];
    const confidence = handHandedness[0].score;

    const fingerStates = this.getFingerStates(handLandmarks, true);
    const handState = this.getOverallHandState(fingerStates);

    const result: HandTrackingResult = {
      fingerStates,
      handState,
      confidence,
      handedness: 'Right',
      landmarks: handLandmarks.map(lm => ({ x: lm.x, y: lm.y, z: lm.z }))
    };

    this.drawLandmarks(handLandmarks, handHandedness, true);
    this.config.onResult?.(result);
  }

  private getFingerStates(landmarks: NormalizedLandmark[], isRight: boolean): FingerStates {
    const states: Partial<FingerStates> = {};

    for (let i = 0; i < 5; i++) {
      const tip = landmarks[FINGER_TIPS[i]];
      const pip = landmarks[FINGER_PIPS[i]];
      const name = FINGER_NAMES[i];

      let isExtended: boolean;

      if (i === 0) { // Thumb
        // In RAW camera coordinates (not mirrored):
        // Right hand: thumb extended = tip.x > pip.x (tip further right)
        // Left hand: thumb extended = tip.x < pip.x (tip further left)
        isExtended = isRight ? tip.x > pip.x : tip.x < pip.x;
      } else {
        // Other fingers: extended = tip higher (smaller Y) than PIP
        isExtended = tip.y < pip.y;
      }

      states[name] = isExtended;
    }

    return states as FingerStates;
  }

  private getOverallHandState(fingerStates: FingerStates): HandState {
    const extendedCount = Object.values(fingerStates).filter(v => v).length;
    if (extendedCount >= 4) return 'open';
    if (extendedCount <= 1) return 'closed';
    return 'partial';
  }

  private drawLandmarks(
    landmarks: NormalizedLandmark[],
    handedness: HandLandmarkerResult['handedness'][0],
    isRight: boolean
  ): void {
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

    // Draw connections
    ctx.strokeStyle = '#667eea';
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
    ctx.fillStyle = '#4ade80';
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
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText(`Hand: ${handedness[0].categoryName} (${isRight ? 'Your Right' : 'Your Left'})`, 10, 30);
    ctx.fillText(`Score: ${(handedness[0].score * 100).toFixed(1)}%`, 10, 55);

    ctx.restore();
  }

  private clearOverlay(): void {
    const { canvasElement } = this.config;
    const ctx = canvasElement.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvasElement.width, canvasElement.height);
    }
  }

  private updateFPS(): void {
    const now = performance.now();
    const delta = now - this.lastFrameTime;
    this.lastFrameTime = now;
    // FPS available if needed: 1000 / delta
    void delta; // suppress unused warning
  }

  getFPS(): number {
    const now = performance.now();
    const delta = now - this.lastFrameTime;
    return delta > 0 ? 1000 / delta : 0;
  }

  dispose(): void {
    this.stopDetectionLoop();
    if (this.handLandmarker) {
      this.handLandmarker.close();
      this.handLandmarker = null;
    }
    const { videoElement } = this.config;
    if (videoElement.srcObject) {
      const stream = videoElement.srcObject as MediaStream;
      stream.getTracks().forEach(track => track.stop());
      videoElement.srcObject = null;
    }
  }
}

// Factory function for easy initialization
export async function createHandTracker(config: HandTrackingConfig): Promise<HandTracker> {
  const tracker = new HandTracker(config);
  await tracker.initialize();
  return tracker;
}