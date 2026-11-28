import { createHandTracker } from '/src/handTracking.ts';

// DOM Elements
const video = document.getElementById('video');
const overlay = document.getElementById('overlay');
const loading = document.getElementById('loading');
const loadingText = document.getElementById('loading-text');
const errorEl = document.getElementById('error');
const permissionPrompt = document.getElementById('permission-prompt');
const permissionBtn = document.getElementById('permission-btn');
const resetCameraBtn = document.getElementById('reset-camera-btn');
const resetCameraBtnVisible = document.getElementById('reset-camera-btn-visible');
const permissionInfo = document.getElementById('permission-info');
const permissionMessage = document.getElementById('permission-message');

const cameraStatus = document.getElementById('camera-status');
const fpsEl = document.getElementById('fps');

// Left hand elements
const leftHandCard = document.getElementById('left-hand-card');
const leftConfidence = document.getElementById('left-confidence');
const leftClenchBar = document.getElementById('left-clench-bar');
const leftClenchValue = document.getElementById('left-clench-value');
const leftRollBar = document.getElementById('left-roll-bar');
const leftRollValue = document.getElementById('left-roll-value');
const leftYawBar = document.getElementById('left-yaw-bar');
const leftYawValue = document.getElementById('left-yaw-value');
const leftFingers = document.getElementById('left-fingers');
const leftVectors = document.getElementById('left-vectors');

// Right hand elements
const rightHandCard = document.getElementById('right-hand-card');
const rightConfidence = document.getElementById('right-confidence');
const rightClenchBar = document.getElementById('right-clench-bar');
const rightClenchValue = document.getElementById('right-clench-value');
const rightRollBar = document.getElementById('right-roll-bar');
const rightRollValue = document.getElementById('right-roll-value');
const rightYawBar = document.getElementById('right-yaw-bar');
const rightYawValue = document.getElementById('right-yaw-value');
const rightFingers = document.getElementById('right-fingers');
const rightVectors = document.getElementById('right-vectors');

let tracker = null;
let frameCount = 0;
let lastFpsTime = performance.now();
let isInitialized = false;

// Finger names for display
const FINGER_NAMES = ['thumb', 'index', 'middle', 'ring', 'pinky'];

function showLoading(text = 'Loading...') {
  loading.classList.remove('hidden');
  loadingText.textContent = text;
  video.classList.add('hidden');
  overlay.classList.add('hidden');
}

function hideLoading() {
  loading.classList.add('hidden');
  video.classList.remove('hidden');
  overlay.classList.remove('hidden');
}

function showError(message) {
  errorEl.textContent = message;
  errorEl.classList.remove('hidden');
  hideLoading();
}

function hideError() {
  errorEl.classList.add('hidden');
  errorEl.textContent = '';
}

function showPermissionPrompt(message = 'Camera access is required for hand tracking.') {
  permissionPrompt.classList.remove('hidden');
  permissionMessage.textContent = message;
  permissionBtn.disabled = false;
}

function hidePermissionPrompt() {
  permissionPrompt.classList.add('hidden');
}

function updateCameraStatus(status, className = '') {
  cameraStatus.textContent = status;
  cameraStatus.className = 'status-value ' + className;
}

function updateFps() {
  frameCount++;
  const now = performance.now();
  if (now - lastFpsTime >= 1000) {
    fpsEl.textContent = frameCount.toString();
    frameCount = 0;
    lastFpsTime = now;
  }
}

function createFingerElements(container, handPose, _prefix) {
  container.innerHTML = '';
  FINGER_NAMES.forEach(name => {
    const isExtended = handPose.fingers[name];
    const div = document.createElement('div');
    div.className = `finger ${isExtended ? 'open' : 'closed'}`;
    div.innerHTML = `
      <span class="finger-name">${name.charAt(0).toUpperCase() + name.slice(1)}</span>
      <span class="finger-state ${isExtended ? 'open' : 'closed'}">${isExtended ? 'Extended' : 'Curled'}</span>
    `;
    container.appendChild(div);
  });
}

function createVectorDisplay(container, handPose, _prefix) {
  container.innerHTML = `
    <div class="vector-item">
      <div class="vector-label">Wrist Direction</div>
      <div class="vector-values">(${handPose.wristDirection.x.toFixed(2)}, ${handPose.wristDirection.y.toFixed(2)}, ${handPose.wristDirection.z.toFixed(2)})</div>
    </div>
    <div class="vector-item">
      <div class="vector-label">Palm Normal</div>
      <div class="vector-values">(${handPose.palmNormal.x.toFixed(2)}, ${handPose.palmNormal.y.toFixed(2)}, ${handPose.palmNormal.z.toFixed(2)})</div>
    </div>
  `;
}

function updateHandDisplay(handPose, isLeft) {
  if (!handPose) {
    // Hand not detected - dim the card
    if (isLeft) {
      leftHandCard.style.opacity = '0.4';
      leftConfidence.textContent = '—';
    } else {
      rightHandCard.style.opacity = '0.4';
      rightConfidence.textContent = '—';
    }
    return;
  }

  // Restore opacity
  if (isLeft) {
    leftHandCard.style.opacity = '1';
  } else {
    rightHandCard.style.opacity = '1';
  }

  // Confidence
  const confidence = (handPose.handednessConfidence * 100).toFixed(0);
  if (isLeft) {
    leftConfidence.textContent = `${confidence}%`;
  } else {
    rightConfidence.textContent = `${confidence}%`;
  }

  // Clench (0-1 -> 0-100%)
  const clenchPercent = Math.round(handPose.clench * 100);
  // Roll (-180 to 180)
  const rollDeg = Math.round(handPose.wristRoll);
  // Yaw (-90 to 90)
  const yawDeg = Math.round(handPose.wristYaw);

  if (isLeft) {
    leftClenchBar.style.width = `${clenchPercent}%`;
    leftClenchValue.textContent = `${clenchPercent}%`;
    leftRollBar.style.width = `${Math.min(100, Math.abs(rollDeg) / 180 * 100)}%`;
    leftRollValue.textContent = `${rollDeg >= 0 ? '+' : ''}${rollDeg}°`;
    leftYawBar.style.width = `${Math.min(100, Math.abs(yawDeg) / 90 * 100)}%`;
    leftYawValue.textContent = `${yawDeg >= 0 ? '+' : ''}${yawDeg}°`;
    createFingerElements(leftFingers, handPose, 'left');
    createVectorDisplay(leftVectors, handPose, 'left');
  } else {
    rightClenchBar.style.width = `${clenchPercent}%`;
    rightClenchValue.textContent = `${clenchPercent}%`;
    rightRollBar.style.width = `${Math.min(100, Math.abs(rollDeg) / 180 * 100)}%`;
    rightRollValue.textContent = `${rollDeg >= 0 ? '+' : ''}${rollDeg}°`;
    rightYawBar.style.width = `${Math.min(100, Math.abs(yawDeg) / 90 * 100)}%`;
    rightYawValue.textContent = `${yawDeg >= 0 ? '+' : ''}${yawDeg}°`;
    createFingerElements(rightFingers, handPose, 'right');
    createVectorDisplay(rightVectors, handPose, 'right');
  }
}

async function initializeTracker() {
  if (isInitialized) return;

  showLoading('Initializing MediaPipe Hand Landmarker...');
  updateCameraStatus('Initializing...', 'detecting');
  hideError();
  hidePermissionPrompt();

  try {
    tracker = await createHandTracker({
      videoElement: video,
      canvasElement: overlay,
      smoothing: 0.3,
      onResult: (result) => {
        updateFps();
        updateHandDisplay(result.leftHand, true);
        updateHandDisplay(result.rightHand, false);

        if (result.leftHand || result.rightHand) {
          updateCameraStatus('Tracking', 'active');
        } else {
          updateCameraStatus('No Hands Detected', 'detecting');
        }
      },
      onNoHands: () => {
        updateCameraStatus('No Hands Detected', 'detecting');
        updateHandDisplay(null, true);
        updateHandDisplay(null, false);
      },
      onError: (error) => {
        showError(error.message);
        updateCameraStatus('Error', 'detecting');
        console.error('Hand tracking error:', error);
      },
      onPermissionChange: (granted) => {
        if (granted) {
          hidePermissionPrompt();
          permissionInfo.style.display = 'none';
        } else {
          showPermissionPrompt('Camera permission denied. Click "Request Camera Access" to try again.');
          permissionInfo.style.display = 'block';
        }
      },
      onVideoReady: () => {
        hideLoading();
        updateCameraStatus('Ready', 'active');
        tracker.startDetectionLoop();
      }
    });

    isInitialized = true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    showError(message);

    if (message.includes('permission denied') || message.includes('NotAllowedError')) {
      showPermissionPrompt(message);
      permissionInfo.style.display = 'block';
    } else if (message.includes('No camera found') || message.includes('NotFoundError')) {
      permissionBtn.style.display = 'none';
      permissionMessage.textContent = message;
    }
    updateCameraStatus('Error', 'detecting');
  }
}

async function resetCamera() {
  if (!tracker) return;

  showLoading('Resetting camera...');
  resetCameraBtn.disabled = true;
  resetCameraBtnVisible.disabled = true;
  permissionBtn.disabled = true;

  try {
    await tracker.resetCamera();
    resetCameraBtn.disabled = false;
    resetCameraBtnVisible.disabled = false;
    permissionBtn.disabled = false;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    showError(message);
    resetCameraBtn.disabled = false;
    resetCameraBtnVisible.disabled = false;
    permissionBtn.disabled = false;
  }
}

// Event Listeners
permissionBtn.addEventListener('click', async () => {
  permissionBtn.disabled = true;
  permissionBtn.textContent = 'Requesting...';
  try {
    await tracker.resetCamera();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    showError(message);
    permissionBtn.disabled = false;
    permissionBtn.textContent = 'Request Camera Access';
  }
});

resetCameraBtn.addEventListener('click', resetCamera);
resetCameraBtnVisible.addEventListener('click', resetCamera);

// Handle page visibility changes
document.addEventListener('visibilitychange', () => {
  if (document.hidden && tracker) {
    tracker.stopDetectionLoop();
  } else if (!document.hidden && tracker && videoReady) {
    tracker.startDetectionLoop();
  }
});

// Track video ready state
let videoReady = false;
video.addEventListener('loadedmetadata', () => {
  videoReady = true;
});

video.addEventListener('play', () => {
  if (tracker && videoReady) {
    tracker.startDetectionLoop();
  }
});

video.addEventListener('pause', () => {
  if (tracker) {
    tracker.stopDetectionLoop();
  }
});

// Initialize on load
initializeTracker();

// Cleanup on unload
window.addEventListener('beforeunload', () => {
  if (tracker) {
    tracker.dispose();
  }
});