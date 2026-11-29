// Registers PixiJS 3D, so app.init loads its WebGL or WebGPU code. Keep this
// import here even if your 3D code moves to a lazily loaded file.
import "@pixi/3d";
// Registers the asset loader for sound files
import "@pixi/sound";
import { Application, Assets, TextStyle, TextureStyle } from "pixi.js";

const PIXEL_FONT_FAMILY = '"Geist Pixel", monospace';
TextureStyle.defaultOptions.scaleMode = "nearest";
TextStyle.defaultTextStyle.fontFamily = PIXEL_FONT_FAMILY;

import { assets } from "./assets.ts";
import { gameReady, initPlatform, setLoadingProgress } from "./platform.ts";
import { createScene } from "./scene.ts";
import { createHandTracker, type HandTrackingResult } from "./handTracking.ts";
import { createLeftHandCursor, createRightHandCursor } from "./handCursor.ts";
import { preloadAudio } from "./audioEngine.ts";
import { createLoadingScreen } from "./loadingScreen.ts";

// The loading screen covers everything until the song menu is ready to use.
const loadingScreen = createLoadingScreen();
const rendererProgress = loadingScreen.addTask("Starting renderer", 1);
const cameraProgress = loadingScreen.addTask("Starting camera & hand tracking", 4);
const artProgress = loadingScreen.addTask("Loading art & fonts", 2);
const audioProgress = loadingScreen.addTask("Loading instruments & songs", 10);

await initPlatform();

// Instruments and songs download in the background while everything else starts up.
const audioReady = preloadAudio(audioProgress);

const app = new Application();

await app.init({
  background: "#1099bb",
  resizeTo: window,
  resolution: Math.min(window.devicePixelRatio, 2),
  autoDensity: true,
  antialias: true,
});
rendererProgress(1);

document.getElementById("pixi-container")!.appendChild(app.canvas);

// --- Camera preview in top-left corner ---
const PREVIEW_WIDTH = 240;
const PREVIEW_HEIGHT = 180; // 4:3 aspect ratio

// Video element for hand tracking (also used for preview)
const video = document.createElement("video");
video.setAttribute("autoplay", "true");
video.setAttribute("playsinline", "true");
video.setAttribute("muted", "true");
video.style.position = "absolute";
video.style.top = "16px";
video.style.left = "16px";
video.style.width = `${PREVIEW_WIDTH}px`;
video.style.height = `${PREVIEW_HEIGHT}px`;
video.style.borderRadius = "8px";
video.style.border = "2px solid rgba(255,255,255,0.3)";
video.style.boxShadow = "0 4px 12px rgba(0,0,0,0.4)";
video.style.zIndex = "100";
video.style.transform = "scaleX(-1)"; // Mirror to match user's view
document.getElementById("pixi-container")!.appendChild(video);

// Canvas overlay for drawing hand landmarks on preview
const previewCanvas = document.createElement("canvas");
previewCanvas.width = PREVIEW_WIDTH;
previewCanvas.height = PREVIEW_HEIGHT;
previewCanvas.style.position = "absolute";
previewCanvas.style.top = "16px";
previewCanvas.style.left = "16px";
previewCanvas.style.width = `${PREVIEW_WIDTH}px`;
previewCanvas.style.height = `${PREVIEW_HEIGHT}px`;
previewCanvas.style.pointerEvents = "none";
previewCanvas.style.zIndex = "101";
previewCanvas.style.borderRadius = "8px";
document.getElementById("pixi-container")!.appendChild(previewCanvas);
const previewCtx = previewCanvas.getContext("2d")!;

// Label for the preview
const previewLabel = document.createElement("div");
previewLabel.textContent = "Camera Preview";
previewLabel.style.position = "absolute";
previewLabel.style.top = "4px";
previewLabel.style.left = "16px";
previewLabel.style.color = "rgba(255,255,255,0.7)";
previewLabel.style.fontSize = "11px";
previewLabel.style.fontFamily = PIXEL_FONT_FAMILY;
previewLabel.style.zIndex = "102";
previewLabel.style.pointerEvents = "none";
document.getElementById("pixi-container")!.appendChild(previewLabel);

// Create hand tracker with flipOutput: false (raw camera coordinates)
const tracker = await createHandTracker({
  videoElement: video,
  flipOutput: false,
  onResult: (result: HandTrackingResult) => {
    drawPreviewLandmarks(result);
    // Call global callback to update cursors
    if ((window as any).onHandTrackingResult) {
      (window as any).onHandTrackingResult(result);
    }
  },
  onError: (err) => console.error("Hand tracking error:", err),
  onPermissionChange: (granted) => console.log("Camera permission:", granted),
});
cameraProgress(1);

// MediaPipe hand connections for preview drawing
const CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],      // thumb
  [0, 5], [5, 6], [6, 7], [7, 8],      // index
  [5, 9], [9, 10], [10, 11], [11, 12], // middle
  [9, 13], [13, 14], [14, 15], [15, 16], // ring
  [13, 17], [17, 18], [18, 19], [19, 20], // pinky
  [0, 17]                               // wrist to pinky base
];

const TIP_INDICES = [4, 8, 12, 16, 20];

// Draw hand landmarks on the preview canvas
function drawPreviewLandmarks(result: HandTrackingResult) {
  const ctx = previewCtx;
  const w = PREVIEW_WIDTH;
  const h = PREVIEW_HEIGHT;

  // Flip x to match mirrored video display (since flipOutput: false gives camera coordinates)
  const flipX = (x: number) => 1 - x;

  ctx.clearRect(0, 0, w, h);

  const hands = [
    { pose: result.leftHand, color: "#667eea", label: "L" },
    { pose: result.rightHand, color: "#f87171", label: "R" },
  ];

  for (const { pose, color, label } of hands) {
    if (!pose) continue;

    const landmarks = pose.landmarks;
    if (!landmarks || landmarks.length === 0) continue;

    // Draw connections
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const [a, b] of CONNECTIONS) {
      const pa = landmarks[a];
      const pb = landmarks[b];
      if (pa && pb) {
        ctx.moveTo(flipX(pa.x) * w, pa.y * h);
        ctx.lineTo(flipX(pb.x) * w, pb.y * h);
      }
    }
    ctx.stroke();

    // Draw landmarks
    ctx.fillStyle = color;
    for (const lm of landmarks) {
      ctx.beginPath();
      ctx.arc(flipX(lm.x) * w, lm.y * h, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw finger tips
    ctx.fillStyle = "#fbbf24";
    for (const tipIdx of TIP_INDICES) {
      const lm = landmarks[tipIdx];
      if (lm) {
        ctx.beginPath();
        ctx.arc(flipX(lm.x) * w, lm.y * h, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Draw handedness label near wrist
    const wrist = landmarks[0];
    if (wrist) {
      const wx = flipX(wrist.x) * w;
      const wy = wrist.y * h;
      ctx.fillStyle = "#fff";
      ctx.font = 'bold 11px "Geist Pixel", monospace';
      ctx.fillText(`${label} (${pose.handednessConfidence.toFixed(2)})`, wx + 8, wy - 8);

      // Draw extended finger count and gesture
      ctx.fillStyle = "#4ade80";
      ctx.font = '10px "Geist Pixel", monospace';
      ctx.fillText(`Fingers: ${pose.extendedFingerCount}`, wx + 8, wy + 8);

      if (pose.gesture) {
        ctx.fillStyle = "#f87171";
        ctx.fillText(`Gesture: ${pose.gesture}`, wx + 8, wy + 20);
      }
    }
  }
}

await Promise.all([
  Assets.load(assets, (progress) => {
    setLoadingProgress(progress);
    // Leave the last bit of this task for the fonts below.
    artProgress(progress * 0.9);
  }),
  document.fonts.load('16px "Geist Pixel"'),
  document.fonts.load('bold 16px "Geist Pixel"'),
  document.fonts.ready,
]);
artProgress(1);

await audioReady;

const scene = createScene(app);
app.stage.addChild(scene);
loadingScreen.hide();

// Get orchestra UI from scene
const orchestraUI = (scene as any).orchestraUI;

// Create generalized hand cursors for both hands (landmark 9 = middle finger MCP)
const rightCursor = createRightHandCursor({ radius: 30, zIndex: 1000, landmarkIndex: 9, smoothing: 0.3 });
const leftCursor = createLeftHandCursor({ radius: 30, zIndex: 1000, landmarkIndex: 9, smoothing: 0.3 });

app.stage.addChild(rightCursor, leftCursor);

// Store references for cleanup
(window as any).handTracker = tracker;
(window as any).rightCursor = rightCursor;
(window as any).leftCursor = leftCursor;

// Track previous hand state to reset smoothing on re-detection
let prevRightHand: HandTrackingResult["rightHand"] = null;
let prevLeftHand: HandTrackingResult["leftHand"] = null;

// Hand tracking callback - update both cursors and UI
(window as any).onHandTrackingResult = (result: HandTrackingResult) => {
  // Reset smoothing when hand is newly detected
  if (result.rightHand && !prevRightHand) {
    rightCursor.resetSmoothing();
  }
  if (result.leftHand && !prevLeftHand) {
    leftCursor.resetSmoothing();
  }
  prevRightHand = result.rightHand;
  prevLeftHand = result.leftHand;

  // Update right hand cursor (uses middle finger MCP, landmark 9)
  rightCursor.updateFromPose(result.rightHand, app.screen.width, app.screen.height, true);

  // Update left hand cursor
  leftCursor.updateFromPose(result.leftHand, app.screen.width, app.screen.height, true);

  // Update orchestra UI based on hand tracking
  if (orchestraUI) {
    // Left hand: section controlled by number of extended fingers (1-5)
    if (result.leftHand) {
      const section = Math.max(1, result.leftHand.extendedFingerCount);
      orchestraUI.updateSection(section);
    }

    // Right hand: gesture controls parameter (pitch, tempo, volume)
    if (result.rightHand && result.rightHand.gesture) {
      orchestraUI.updateGesture(result.rightHand.gesture);
    } else {
      orchestraUI.updateGesture("unknown");
    }
  }
};

gameReady(app);
