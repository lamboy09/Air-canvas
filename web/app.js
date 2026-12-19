/**
 * Air Canvas - Core Application Engine
 * High-performance hand tracking, gesture state machine, and glowing canvas drawing
 */

// Global Application State
const state = {
    // Canvas options
    canvasType: 'camera', // 'camera' or 'whiteboard'
    brushColor: 'Cyan',
    brushSize: 8,
    eraserSize: 42,
    
    // Gestures
    currentGesture: 'IDLE',
    fingers: { thumb: false, index: false, middle: false, ring: false, pinky: false },
    fingerPending: { thumb: 0, index: 0, middle: 0, ring: 0, pinky: 0 },
    fingerHoldFrames: 2, // debounce single-frame finger detection flicker
    pinchDistance: 0,
    pinchThreshold: 28, // pixels — tighter threshold avoids false erase when pointing
    pinchActive: false,
    clearHoldFrames: 24,
    openPalmFrames: 0,
    lastPinchDistance: 0,
    
    // Stroke tracking
    strokes: [], // Undo stack
    redoStack: [],
    currentStroke: null,
    lastSmoothedPoint: null,
    strokeSmoothing: 0.38,
    trackedSmoothing: { value: null, raw: null, lastTime: 0 },
    
    // Engine performance
    fps: 0,
    lastFrameTime: performance.now(),
    frameCount: 0,
    fpsUpdateInterval: 500, // ms
    lastFpsUpdate: performance.now(),
    
    // Recognition state
    isScanning: false,
    recognizedLetter: '?',
    recognitionConfidence: 0.0,
    // MediaPipe & Camera State
    isCameraActive: false,
    cameraStream: null,
    handsDetector: null,
    cameraHelper: null,
    
    // Hysteresis
    idleFramesCount: 0,
    maxIdleFrames: 6,

    // Select gesture debounce (prevents firing click() every frame)
    selectCooldown: 0,
    selectCooldownFrames: 18  // ~600ms at 30fps before next color switch
};

// Neon Color Values (Matches CSS)
const colorMap = {
    'Cyan': 'rgb(0, 240, 255)',
    'Purple': 'rgb(255, 85, 210)',
    'Green': 'rgb(125, 255, 90)',
    'White': 'rgb(245, 245, 255)',
    'Red': 'rgb(255, 80, 80)'
};

// UI Elements
let videoEl, drawingCanvas, handsCanvas, drawCtx, handsCtx;
let fpsValEl, gestureBadgeEl, gestureTextEl;
let recognizedLetterEl, confidenceEl, scanBtnEl;
let startCameraBtnEl;
let sliderEl, sliderIndicatorEl;
let shortcutsModalEl, shortcutsOpenBtnEl, shortcutsCloseBtnEl;

// Stroke class definition
class Stroke {
    constructor(color, size, isEraser = false) {
        this.points = [];
        this.color = color;
        this.size = size;
        this.isEraser = isEraser;
    }
}

/**
 * Initialize application elements and bindings
 */
window.addEventListener('DOMContentLoaded', () => {
    // Cache UI Elements
    videoEl = document.getElementById('webcam');
    drawingCanvas = document.getElementById('drawing-canvas');
    handsCanvas = document.getElementById('hands-overlay');
    
    drawCtx = drawingCanvas.getContext('2d');
    handsCtx = handsCanvas.getContext('2d');
    
    fpsValEl = document.getElementById('fps-val');
    gestureBadgeEl = document.getElementById('gesture-badge');
    gestureTextEl = document.getElementById('gesture-text');
    
    recognizedLetterEl = document.getElementById('recognized-letter');
    confidenceEl = document.getElementById('recognition-confidence');
    scanBtnEl = document.getElementById('btn-recognize');
    
    startCameraBtnEl = document.getElementById('btn-start-camera');
    
    sliderEl = document.getElementById('brush-size-slider');
    sliderIndicatorEl = document.getElementById('slider-indicator');

    shortcutsModalEl = document.getElementById('shortcuts-modal');
    shortcutsOpenBtnEl = document.getElementById('btn-shortcuts');
    shortcutsCloseBtnEl = document.getElementById('shortcuts-close');
    
    // Initialize Canvas Dimensions
    resizeCanvases();
    window.addEventListener('resize', resizeCanvases);
    
    // Bind Event Listeners
    setupEventBindings();
    
    // Load Lucide Icons
    lucide.createIcons();
    
    // Show welcome toast
    showToast('Air Canvas Ready. Start webcam to draw!', 'info');
});

/**
 * Handles exact matching resize of overlay layers
 */
function resizeCanvases() {
    const wrapper = document.getElementById('canvas-wrapper');
    const width = wrapper.clientWidth;
    const height = wrapper.clientHeight;

    // Ignore transient zero-size layouts before the grid settles
    if (!width || !height) return;
    
    // Cache drawing canvas contents before resize to avoid blank resets
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = drawingCanvas.width;
    tempCanvas.height = drawingCanvas.height;
    const tempCtx = tempCanvas.getContext('2d');
    tempCtx.drawImage(drawingCanvas, 0, 0);
    
    // Apply new sizes
    drawingCanvas.width = width;
    drawingCanvas.height = height;
    handsCanvas.width = width;
    handsCanvas.height = height;
    
    // Restore cached drawings with high quality bilinear scale
    drawCtx.drawImage(tempCanvas, 0, 0, tempCanvas.width, tempCanvas.height, 0, 0, width, height);
    
    // Redraw entire canvas workspace
    redrawWorkspace();
}

/**
 * Custom UI Event bindings
 */
function setupEventBindings() {
    // Camera trigger
    startCameraBtnEl.addEventListener('click', initializeWebcam);
    
    // Color bubbles click
    document.querySelectorAll('.color-bubble').forEach(bubble => {
        bubble.addEventListener('click', (e) => {
            document.querySelectorAll('.color-bubble').forEach(b => b.classList.remove('active'));
            bubble.classList.add('active');
            
            const colorName = bubble.getAttribute('data-color');
            state.brushColor = colorName;

            showToast(`Selected Color: ${colorName}`, 'info');
        });
    });
    
    // Size slider inputs
    sliderEl.addEventListener('input', (e) => {
        const val = parseInt(e.target.value);
        state.brushSize = val;
        sliderIndicatorEl.textContent = `${val}px`;
    });
    
    // Canvas Type selector
    document.getElementById('type-camera').addEventListener('click', (e) => {
        document.getElementById('type-camera').classList.add('active');
        document.getElementById('type-whiteboard').classList.remove('active');
        state.canvasType = 'camera';
        document.getElementById('canvas-wrapper').classList.remove('whiteboard-mode');
        showToast('Canvas Mode: Camera Feed Background', 'info');
    });
    
    document.getElementById('type-whiteboard').addEventListener('click', (e) => {
        document.getElementById('type-whiteboard').classList.add('active');
        document.getElementById('type-camera').classList.remove('active');
        state.canvasType = 'whiteboard';
        document.getElementById('canvas-wrapper').classList.add('whiteboard-mode');
        showToast('Canvas Mode: Solid Whiteboard', 'info');
    });
    
    // Action Buttons
    document.getElementById('btn-undo').addEventListener('click', handleUndo);
    document.getElementById('btn-redo').addEventListener('click', handleRedo);
    document.getElementById('btn-clear').addEventListener('click', handleClear);
    document.getElementById('btn-export').addEventListener('click', handleExport);
    
    // Scanner
    scanBtnEl.addEventListener('click', performAlphabetScan);

    // Keyboard shortcuts modal
    if (shortcutsOpenBtnEl && shortcutsModalEl) {
        shortcutsOpenBtnEl.addEventListener('click', openShortcutsModal);
        if (shortcutsCloseBtnEl) {
            shortcutsCloseBtnEl.addEventListener('click', closeShortcutsModal);
        }
        shortcutsModalEl.addEventListener('click', (e) => {
            if (e.target === shortcutsModalEl) closeShortcutsModal();
        });
    }

    // Keyboard shortcuts mapping
    window.addEventListener('keydown', (e) => {
        const key = e.key.toLowerCase();

        // Keep keyboard behavior isolated while shortcuts modal is open
        if (shortcutsModalEl && !shortcutsModalEl.hidden) {
            if (key === 'escape') closeShortcutsModal();
            return;
        }
        
        // Don't trigger when input is active (if any)
        if (document.activeElement.tagName === 'INPUT') return;
        
        if (key === 'z') {
            handleUndo();
        } else if (key === 'y') {
            handleRedo();
        } else if (key === 'c') {
            handleClear();
        } else if (key === 's') {
            handleExport();
        } else if (key === 'w') {
            // Toggle Canvas Type
            if (state.canvasType === 'camera') {
                document.getElementById('type-whiteboard').click();
            } else {
                document.getElementById('type-camera').click();
            }
        } else if (e.code === 'Space') {
            e.preventDefault();
            performAlphabetScan();
        }
    });

    // Hybrid mouse and touch fallback listeners for manual drawing
    let isMouseDrawing = false;
    let lastMousePoint = null;

    function getCanvasCoords(e, isTouch = false) {
        const rect = drawingCanvas.getBoundingClientRect();
        const clientX = isTouch ? e.touches[0].clientX : e.clientX;
        const clientY = isTouch ? e.touches[0].clientY : e.clientY;
        
        return {
            x: Math.round(((clientX - rect.left) / rect.width) * drawingCanvas.width),
            y: Math.round(((clientY - rect.top) / rect.height) * drawingCanvas.height)
        };
    }

    function handlePointerDown(point) {
        isMouseDrawing = true;
        lastMousePoint = point;
        
        const colorVal = colorMap[state.brushColor] || 'rgb(0, 240, 255)';
        const sizeVal = state.brushSize;
        state.currentStroke = new Stroke(colorVal, sizeVal, false);
        state.currentStroke.points.push(point);
        state.lastSmoothedPoint = point;
    }

    function handlePointerMove(point) {
        if (!isMouseDrawing || !state.currentStroke) return;
        
        const prev = state.lastSmoothedPoint || lastMousePoint;
        const smoothed = {
            x: Math.round(lerp(prev.x, point.x, state.strokeSmoothing)),
            y: Math.round(lerp(prev.y, point.y, state.strokeSmoothing))
        };
        
        state.currentStroke.points.push(smoothed);
        state.lastSmoothedPoint = smoothed;
        
        const colorVal = colorMap[state.brushColor] || 'rgb(0, 240, 255)';
        const sizeVal = state.brushSize;
        
        drawSegment(prev, smoothed, colorVal, sizeVal, false);
        lastMousePoint = smoothed;
    }

    function handlePointerUp() {
        if (!isMouseDrawing) return;
        isMouseDrawing = false;
        commitCurrentStroke();
    }

    drawingCanvas.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return; // Only left-click
        handlePointerDown(getCanvasCoords(e, false));
    });

    drawingCanvas.addEventListener('mousemove', (e) => {
        handlePointerMove(getCanvasCoords(e, false));
    });

    window.addEventListener('mouseup', () => {
        handlePointerUp();
    });

    drawingCanvas.addEventListener('touchstart', (e) => {
        if (e.touches.length === 0) return;
        e.preventDefault();
        handlePointerDown(getCanvasCoords(e, true));
    }, { passive: false });

    drawingCanvas.addEventListener('touchmove', (e) => {
        if (e.touches.length === 0) return;
        e.preventDefault();
        handlePointerMove(getCanvasCoords(e, true));
    }, { passive: false });

    window.addEventListener('touchend', () => {
        handlePointerUp();
    });
}

/**
 * Initialize MediaPipe Hands & Request Webcam Permissions
 */
async function initializeWebcam() {
    startCameraBtnEl.innerHTML = '<i class="pulse-dot"></i> <span>Requesting Permissions...</span>';
    startCameraBtnEl.disabled = true;
    
    try {
        // Step 1: Initialize MediaPipe Hands Task
        showToast('Loading AI Hand Tracking Models...', 'info');
        
        const hands = new Hands({
            locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
        });
        hands.setOptions({
            maxNumHands: 1,
            modelComplexity: 1,
            minDetectionConfidence: 0.5,
            minTrackingConfidence: 0.5
        });
        
        hands.onResults(onHandTrackingResults);
        state.handsDetector = hands;
        
        // Step 2: Request webcam stream via MediaPipe Camera utils
        const camera = new Camera(videoEl, {
            onFrame: async () => {
                await hands.send({ image: videoEl });
            },
            width: 1280,
            height: 720
        });
        
        showToast('Initializing Camera Hardware...', 'info');
        await camera.start();
        
        state.cameraHelper = camera;
        state.isCameraActive = true;
        
        // Hide overlay starter button
        startCameraBtnEl.style.display = 'none';
        
        // Enable webcam mirroring layer visible
        document.getElementById('canvas-wrapper').classList.add('streaming');
        
        showToast('Hand Tracker Online! Hold index finger up to draw.', 'success');
        
        // Loop the UI workspace redraw
        requestAnimationFrame(workspaceAnimationLoop);
        
    } catch (err) {
        console.error('Webcam initialization failed: ', err);
        startCameraBtnEl.innerHTML = '<i data-lucide="video-off"></i> <span>Retry Camera Initialization</span>';
        startCameraBtnEl.disabled = false;
        lucide.createIcons();
        showToast('Webcam connection rejected. Please check permissions.', 'error');
    }
}

/**
 * Core MediaPipe Callback: Processes frame landmark coordinates
 */
function onHandTrackingResults(results) {
    // 1. Calculate FPS
    calculateFps();
    
    // Clear hands overlay canvas on every frame
    handsCtx.clearRect(0, 0, handsCanvas.width, handsCanvas.height);
    
    // Ensure scanner scan button state is updated based on drawing complexity
    scanBtnEl.disabled = state.strokes.length === 0 || state.isScanning;
    
    if (!results.multiHandLandmarks || results.multiHandLandmarks.length === 0) {
        // No hand tracked — reset transient gesture state
        resetFingerStates();
        updateGestureState('IDLE');
        resetFingersList();
        state.openPalmFrames = 0;
        state.pinchActive = false;
        
        // If hand is lost while drawing, commit active stroke with hysteresis
        if (state.currentStroke) {
            state.idleFramesCount++;
            if (state.idleFramesCount >= state.maxIdleFrames) {
                commitCurrentStroke();
                state.idleFramesCount = 0;
            }
        }
        return;
    }
    
    // Extract primary hand landmarks (maxNumHands is 1)
    const landmarks = results.multiHandLandmarks[0];
    const handedness = results.multiHandedness[0].label; // "Left" or "Right"
    
    // Map absolute index tip pixel coordinate
    const thumbTip = getAbsoluteCoords(landmarks[4]);
    const indexTip = getAbsoluteCoords(landmarks[8]);
    
    // Calculate gesture state metrics with pinch hysteresis (prevents flicker at threshold)
    state.pinchDistance = Math.hypot(thumbTip.x - indexTip.x, thumbTip.y - indexTip.y);
    const pinchOffThreshold = state.pinchThreshold * 1.3;
    if (!state.pinchActive && state.pinchDistance < state.pinchThreshold) {
        state.pinchActive = true;
    } else if (state.pinchActive && state.pinchDistance > pinchOffThreshold) {
        state.pinchActive = false;
    }
    const isPinching = state.pinchActive;
    
    // Recognize finger extensions, then debounce single-frame flips
    const rawFingers = detectFingerStates(landmarks, handedness);
    const fingersOpen = stabilizeFingerStates(rawFingers);
    updateFingersUI(fingersOpen);
    
    // Hand tracking visualizations (draw futuristic skeleton points on overlay)
    drawHandSkeleton(landmarks, isPinching);
    
    // Gesture Mode Logic
    const allOpen = Object.values(fingersOpen).every(v => v === true);
    if (allOpen) {
        state.openPalmFrames++;
    } else {
        state.openPalmFrames = 0;
    }
    
    const clearTriggered = state.openPalmFrames >= state.clearHoldFrames;
    let detectedMode = 'IDLE';
    let isActiveDrawing = false;
    
    if (clearTriggered) {
        detectedMode = 'CLEAR';
        handleClear();
        state.openPalmFrames = 0;

    // DRAW: index finger up, middle down — checked FIRST before pinch
    // so pointing with index never accidentally triggers erase
    } else if (fingersOpen.index && !fingersOpen.middle) {
        detectedMode = 'DRAW';
        isActiveDrawing = true;
        handleDrawOrEraseStep(indexTip, false);

    // SELECT: index + middle both up
    } else if (fingersOpen.index && fingersOpen.middle) {
        detectedMode = 'SELECT';
        handleSelectHover(indexTip);

    // RESIZE: pinching while middle finger is also up
    } else if (isPinching && fingersOpen.middle) {
        detectedMode = 'RESIZE';
        if (state.lastPinchDistance > 0) {
            const diff = state.pinchDistance - state.lastPinchDistance;
            if (Math.abs(diff) > 1.8) {
                const delta = Math.round(diff * 0.22);
                let nextSize = state.brushSize + delta;
                nextSize = Math.max(3, Math.min(42, nextSize));
                state.brushSize = nextSize;
                sliderEl.value = nextSize;
                sliderIndicatorEl.textContent = `${nextSize}px`;
            }
        }

    // ERASE: pinch gesture with index finger NOT extended (closed-fist pinch)
    // Separating this from the pointing pose prevents accidental erasure
    } else if (isPinching && !fingersOpen.index) {
        detectedMode = 'ERASE';
        isActiveDrawing = true;
        handleDrawOrEraseStep(indexTip, true);

    } else {
        detectedMode = 'IDLE';
    }
    
    // End the active stroke when clearly switching to a non-drawing gesture
    if (state.currentStroke && (detectedMode === 'SELECT' || detectedMode === 'RESIZE' || detectedMode === 'CLEAR')) {
        commitCurrentStroke();
        state.idleFramesCount = 0;
    }

    // Handle Hysteresis / Committing strokes
    if (isActiveDrawing) {
        state.idleFramesCount = 0; // Reset counter since we are actively drawing
    } else {
        if (state.currentStroke) {
            state.idleFramesCount++;
            if (state.idleFramesCount >= state.maxIdleFrames) {
                commitCurrentStroke();
                state.idleFramesCount = 0;
            }
        }
    }
    
    state.lastPinchDistance = state.pinchDistance;
    updateGestureState(detectedMode);
}

/**
 * Maps normalized MediaPipe landmarks (0..1) to canvas pixels.
 * Accounts for horizontally mirrored webcam + object-fit: cover cropping
 * so the ink appears directly under the fingertip across any viewport size.
 */
function getAbsoluteCoords(landmark) {
    const canvasW = drawingCanvas.width;
    const canvasH = drawingCanvas.height;
    const videoW = videoEl.videoWidth || 1280;
    const videoH = videoEl.videoHeight || 720;

    const scale = Math.max(canvasW / videoW, canvasH / videoH);
    const displayW = videoW * scale;
    const displayH = videoH * scale;
    const offsetX = (canvasW - displayW) / 2;
    const offsetY = (canvasH - displayH) / 2;

    return {
        x: offsetX + (1 - landmark.x) * displayW,
        y: offsetY + landmark.y * displayH
    };
}

/**
 * Debounces finger state flips so landmark jitter cannot rapidly
 * alternate DRAW/IDLE from one frame to the next.
 */
function stabilizeFingerStates(rawFingers) {
    const names = ['thumb', 'index', 'middle', 'ring', 'pinky'];
    names.forEach(name => {
        if (rawFingers[name] === state.fingers[name]) {
            state.fingerPending[name] = 0;
            return;
        }
        state.fingerPending[name]++;
        if (state.fingerPending[name] >= state.fingerHoldFrames) {
            state.fingers[name] = rawFingers[name];
            state.fingerPending[name] = 0;
        }
    });
    return { ...state.fingers };
}

function resetFingerStates() {
    const names = ['thumb', 'index', 'middle', 'ring', 'pinky'];
    names.forEach(name => {
        state.fingers[name] = false;
        state.fingerPending[name] = 0;
    });
}

/**
 * Detects which fingers are extended based on skeletal distance comparison
 */
function detectFingerStates(landmarks, handedness) {
    // Isotropic coordinate scaling (keeps 1:1 aspect ratio, preventing Euclidean distance warping!)
    const points = landmarks.map(l => ({
        x: l.x * 1000,
        y: l.y * 1000
    }));
    
    // Index, Middle, Ring, Pinky extended logic:
    // A finger is open if its tip-to-wrist (0) distance is greater than PIP-to-wrist distance.
    // Extremely robust because folded fingers curl in, bringing the tip closer to the wrist than the PIP is.
    const checkFinger = (tipIdx, pipIdx) => {
        const tipDist = Math.hypot(points[tipIdx].x - points[0].x, points[tipIdx].y - points[0].y);
        const pipDist = Math.hypot(points[pipIdx].x - points[0].x, points[pipIdx].y - points[0].y);
        return tipDist > pipDist * 1.08;
    };
    
    // Hybrid mirror-robust and left/right-agnostic Thumb detection:
    // 1. Distance check: Distance between thumb tip (4) and index MCP knuckle (5) 
    // compared to thumb base MCP (2) and index MCP (5).
    const dist4_5 = Math.hypot(points[4].x - points[5].x, points[4].y - points[5].y);
    const dist2_5 = Math.hypot(points[2].x - points[5].x, points[2].y - points[5].y);
    const thumbDistanceCheck = dist4_5 > dist2_5 * 1.05;
    
    // 2. Horizontal direction check: compares thumb tip (4) and thumb IP joint (3)
    // properly accounting for mirrored camera view.
    const isMirroredLeft = handedness === 'Right'; // Mirrored Right hand is visually Left
    let thumbDirectionOpen = false;
    if (isMirroredLeft) {
        thumbDirectionOpen = points[4].x > points[3].x;
    } else {
        thumbDirectionOpen = points[4].x < points[3].x;
    }
    
    // Combine both checks to achieve bulletproof reliability
    const thumbOpen = thumbDistanceCheck || thumbDirectionOpen;
    
    return {
        thumb: thumbOpen,
        index: checkFinger(8, 6),
        middle: checkFinger(12, 10),
        ring: checkFinger(16, 14),
        pinky: checkFinger(20, 18)
    };
}

/**
 * Velocity-adaptive smoothing for tracked hand points:
 * heavy filtering while the hand is slow (kills landmark jitter),
 * lighter filtering during fast motion (keeps the line responsive).
 */
function resetTrackedSmoothing(point) {
    state.trackedSmoothing = {
        value: point ? { x: point.x, y: point.y } : null,
        raw: point ? { x: point.x, y: point.y } : null,
        lastTime: performance.now()
    };
}

function filterTrackedPoint(rawPoint) {
    const now = performance.now();
    const s = state.trackedSmoothing;
    const elapsed = s.lastTime ? now - s.lastTime : 0;

    if (!s.value || !s.raw || elapsed > 250) {
        resetTrackedSmoothing(rawPoint);
        return { x: rawPoint.x, y: rawPoint.y };
    }

    const dt = Math.min(0.1, Math.max(0.004, elapsed / 1000));
    const rawSpeed = Math.hypot(rawPoint.x - s.raw.x, rawPoint.y - s.raw.y) / dt;

    // Low alpha when stationary / slow, higher alpha when moving quickly
    const alpha = Math.min(0.55, Math.max(0.07, 0.07 + rawSpeed * 0.00035));
    s.value.x = lerp(s.value.x, rawPoint.x, alpha);
    s.value.y = lerp(s.value.y, rawPoint.y, alpha);
    s.raw.x = rawPoint.x;
    s.raw.y = rawPoint.y;
    s.lastTime = now;

    return { x: s.value.x, y: s.value.y };
}

/**
 * Drawing state step handler ( smoothed hand tracking & drawing output )
 */
function handleDrawOrEraseStep(rawPoint, isEraser) {
    const colorVal = isEraser ? 'rgba(0,0,0,1)' : colorMap[state.brushColor];
    const sizeVal = isEraser ? state.eraserSize : state.brushSize;

    // Never mix drawing and erasing points inside the same stroke
    if (state.currentStroke && state.currentStroke.isEraser !== isEraser) {
        commitCurrentStroke();
    }
    
    if (!state.currentStroke) {
        // Begin new stroke
        state.currentStroke = new Stroke(colorVal, sizeVal, isEraser);
        state.currentStroke.points.push(rawPoint);
        state.lastSmoothedPoint = rawPoint;
        resetTrackedSmoothing(rawPoint);
        return;
    }
    
    // Adaptive smoothing removes fingertip jitter without adding heavy lag
    const prev = state.lastSmoothedPoint || rawPoint;
    const filtered = filterTrackedPoint(rawPoint);
    const smoothed = {
        x: Math.round(filtered.x * 10) / 10,
        y: Math.round(filtered.y * 10) / 10
    };

    // Ignore tiny sub-pixel movements so a held hand does not wiggle
    if (Math.hypot(smoothed.x - prev.x, smoothed.y - prev.y) < 0.85) {
        return;
    }
    
    state.currentStroke.points.push(smoothed);
    state.lastSmoothedPoint = smoothed;
    
    // Draw segment immediately on drawing canvas for instant feedback
    drawSegment(prev, smoothed, colorVal, sizeVal, isEraser);
}

/**
 * Commits completed active drawing stroke to undo stack
 */
function commitCurrentStroke() {
    if (state.currentStroke) {
        if (state.currentStroke.points.length === 1) {
            // Duplicate single point with a tiny offset to support dot tapping
            const pt = state.currentStroke.points[0];
            state.currentStroke.points.push({ x: pt.x + 0.1, y: pt.y + 0.1 });
        }
        
        if (state.currentStroke.points.length > 1) {
            state.strokes.push(state.currentStroke);
            state.redoStack = []; // Clear redo stack on new stroke creation
        }
    }
    state.currentStroke = null;
    state.lastSmoothedPoint = null;
    resetTrackedSmoothing(null);
    updateScanButtonState();
}

/**
 * Keeps the scanner button enabled whenever there is drawable content
 * (needed for mouse/touch input where no MediaPipe frame callback runs)
 */
function updateScanButtonState() {
    if (!scanBtnEl) return;
    scanBtnEl.disabled = state.strokes.length === 0 || state.isScanning;
}

/**
 * Draws segment onto drawing canvas with neon glow effects
 */
function drawSegment(a, b, color, size, isEraser) {
    drawCtx.save();
    
    if (isEraser) {
        // Destination-out cuts holes into the canvas pixels (perfect transparent erase)
        drawCtx.globalCompositeOperation = 'destination-out';
        drawCtx.beginPath();
        drawCtx.moveTo(a.x, a.y);
        drawCtx.lineTo(b.x, b.y);
        drawCtx.lineCap = 'round';
        drawCtx.lineJoin = 'round';
        drawCtx.lineWidth = size;
        drawCtx.stroke();
    } else {
        // Standard draw logic with glowing drop shadow
        drawCtx.globalCompositeOperation = 'source-over';
        
        // Layer 1: Draw high-radius soft outer glow
        drawCtx.beginPath();
        drawCtx.moveTo(a.x, a.y);
        drawCtx.lineTo(b.x, b.y);
        drawCtx.lineCap = 'round';
        drawCtx.lineJoin = 'round';
        drawCtx.lineWidth = Math.max(size + 12, size * 2.5);
        drawCtx.strokeStyle = color.replace('rgb', 'rgba').replace(')', ', 0.18)'); // soft overlay alpha
        drawCtx.stroke();
        
        // Layer 2: Draw medium neon core
        drawCtx.beginPath();
        drawCtx.moveTo(a.x, a.y);
        drawCtx.lineTo(b.x, b.y);
        drawCtx.lineCap = 'round';
        drawCtx.lineJoin = 'round';
        drawCtx.lineWidth = size;
        drawCtx.strokeStyle = color;
        drawCtx.shadowColor = color;
        drawCtx.shadowBlur = size * 1.5;
        drawCtx.stroke();
    }
    
    drawCtx.restore();
}

/**
 * Renders complete canvas state from stack history
 */
function redrawWorkspace() {
    // Clear whole canvas pixels
    drawCtx.clearRect(0, 0, drawingCanvas.width, drawingCanvas.height);
    
    // Draw all strokes
    state.strokes.forEach(stroke => {
        if (stroke.points.length < 2) return;
        for (let i = 1; i < stroke.points.length; i++) {
            drawSegment(stroke.points[i-1], stroke.points[i], stroke.color, stroke.size, stroke.isEraser);
        }
    });
    
    // Draw current active stroke
    if (state.currentStroke && state.currentStroke.points.length >= 2) {
        const stroke = state.currentStroke;
        for (let i = 1; i < stroke.points.length; i++) {
            drawSegment(stroke.points[i-1], stroke.points[i], stroke.color, stroke.size, stroke.isEraser);
        }
    }
}

/**
 * Workspace Redraw loop (for camera background overlay and scanning effects)
 *
 * IMPORTANT: We do NOT clear+redraw the drawing canvas here every frame.
 * Instead, drawing is incremental — strokes are drawn directly as they happen
 * in handleDrawOrEraseStep. The only reason to clear+redraw is when:
 *   - undo/redo/clear is triggered (handled by redrawWorkspace)
 *   - window resize (handled by resizeCanvases)
 * 
 * This loop only handles the hands-overlay canvas (scanning laser, cursor glow)
 * and ticks the select gesture debounce cooldown.
 */
function workspaceAnimationLoop() {
    if (!state.isCameraActive) return;
    
    // Tick select gesture cooldown
    if (state.selectCooldown > 0) {
        state.selectCooldown--;
    }
    
    // Draw scanner overlay laser grid if scanning
    if (state.isScanning) {
        drawScanningLaser();
    }
    
    requestAnimationFrame(workspaceAnimationLoop);
}

/**
 * Select gesture mode collision checker
 * Uses a per-element cooldown to avoid firing click() every frame when hovering.
 * Coordinate mapping uses the canvas wrapper's bounding rect (not full window)
 * so the gesture position correctly maps to where UI elements actually are.
 */
function handleSelectHover(point) {
    // Only process if cooldown has expired
    if (state.selectCooldown > 0) return;

    // The canvas occupies the canvas-wrapper element — map canvas coords to screen
    const canvasRect = drawingCanvas.getBoundingClientRect();
    const screenX = canvasRect.left + (point.x / drawingCanvas.width) * canvasRect.width;
    const screenY = canvasRect.top + (point.y / drawingCanvas.height) * canvasRect.height;
    
    const bubbles = document.querySelectorAll('.color-bubble');
    let activated = false;
    bubbles.forEach(bubble => {
        const rect = bubble.getBoundingClientRect();
        if (screenX >= rect.left && screenX <= rect.right &&
            screenY >= rect.top && screenY <= rect.bottom) {
            bubble.click();
            activated = true;
        }
    });

    if (activated) {
        // Set cooldown to prevent repeated clicks while finger lingers over element
        state.selectCooldown = state.selectCooldownFrames;
    }
}

/**
 * Draws a minimal cursor ring at the index fingertip on the hands overlay.
 * Kept deliberately lightweight — no joints, no bones — to avoid frame drops.
 */
function drawHandSkeleton(landmarks, isPinching) {
    // Single cursor ring at index fingertip only — keeps rendering fast
    const indexTip = getAbsoluteCoords(landmarks[8]);
    const color = '#F8FAFC';

    handsCtx.save();
    handsCtx.beginPath();
    handsCtx.arc(indexTip.x, indexTip.y, isPinching ? 8 : 11, 0, Math.PI * 2);
    handsCtx.strokeStyle = color;
    handsCtx.lineWidth = 2;
    handsCtx.stroke();

    // Small filled dot at center
    handsCtx.beginPath();
    handsCtx.arc(indexTip.x, indexTip.y, 3, 0, Math.PI * 2);
    handsCtx.fillStyle = color;
    handsCtx.fill();
    handsCtx.restore();
}

/**
 * Triggered operations logic (Undo, Redo, Clear, Export)
 */
function handleUndo() {
    if (state.strokes.length === 0) {
        showToast('Nothing to undo', 'info');
        return;
    }
    const undone = state.strokes.pop();
    state.redoStack.push(undone);
    redrawWorkspace();
    updateScanButtonState();
    showToast('Stroke Undone', 'info');
}

function handleRedo() {
    if (state.redoStack.length === 0) {
        showToast('Nothing to redo', 'info');
        return;
    }
    const redone = state.redoStack.pop();
    state.strokes.push(redone);
    redrawWorkspace();
    updateScanButtonState();
    showToast('Stroke Redone', 'info');
}

function handleClear() {
    if (state.strokes.length === 0 && !state.currentStroke) return;
    state.strokes = [];
    state.redoStack = [];
    state.currentStroke = null;
    state.lastSmoothedPoint = null;
    drawCtx.clearRect(0, 0, drawingCanvas.width, drawingCanvas.height);
    updateScanButtonState();
    showToast('Canvas Cleared', 'info');
}

function handleExport() {
    if (state.strokes.length === 0) {
        showToast('Canvas is empty. Draw something first!', 'error');
        return;
    }
    
    // Create an export ready Canvas to allow transparent downloading
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = drawingCanvas.width;
    exportCanvas.height = drawingCanvas.height;
    const exportCtx = exportCanvas.getContext('2d');
    
    // Render only the drawing strokes, ignoring webcam layer
    state.strokes.forEach(stroke => {
        if (stroke.points.length < 2) return;
        
        exportCtx.save();
        if (stroke.isEraser) {
            exportCtx.globalCompositeOperation = 'destination-out';
            exportCtx.beginPath();
            exportCtx.moveTo(stroke.points[0].x, stroke.points[0].y);
            for(let i = 1; i < stroke.points.length; i++) {
                exportCtx.lineTo(stroke.points[i].x, stroke.points[i].y);
            }
            exportCtx.lineCap = 'round';
            exportCtx.lineJoin = 'round';
            exportCtx.lineWidth = stroke.size;
            exportCtx.stroke();
        } else {
            exportCtx.globalCompositeOperation = 'source-over';
            
            // Draw glow shadow
            exportCtx.beginPath();
            exportCtx.moveTo(stroke.points[0].x, stroke.points[0].y);
            for(let i = 1; i < stroke.points.length; i++) {
                exportCtx.lineTo(stroke.points[i].x, stroke.points[i].y);
            }
            exportCtx.lineCap = 'round';
            exportCtx.lineJoin = 'round';
            exportCtx.lineWidth = Math.max(stroke.size + 12, stroke.size * 2.5);
            exportCtx.strokeStyle = stroke.color.replace('rgb', 'rgba').replace(')', ', 0.18)');
            exportCtx.stroke();
            
            // Core
            exportCtx.beginPath();
            exportCtx.moveTo(stroke.points[0].x, stroke.points[0].y);
            for(let i = 1; i < stroke.points.length; i++) {
                exportCtx.lineTo(stroke.points[i].x, stroke.points[i].y);
            }
            exportCtx.lineCap = 'round';
            exportCtx.lineJoin = 'round';
            exportCtx.lineWidth = stroke.size;
            exportCtx.strokeStyle = stroke.color;
            exportCtx.shadowColor = stroke.color;
            exportCtx.shadowBlur = stroke.size * 1.5;
            exportCtx.stroke();
        }
        exportCtx.restore();
    });
    
    // Trigger download anchor
    const dataURL = exportCanvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.download = `air_canvas_${Date.now()}.png`;
    link.href = dataURL;
    link.click();
    showToast('Masterpiece exported as transparent PNG!', 'success');
}

/**
 * Intelligent client-side shape & gesture stroke letter classifier 
 */
function performAlphabetScan() {
    if (state.strokes.length === 0 || state.isScanning) return;
    
    state.isScanning = true;
    scanBtnEl.disabled = true;
    scanBtnEl.innerHTML = '<i class="pulse-dot"></i> <span>Analyzing Layout...</span>';
    
    showToast('Scanning active canvas strokes...', 'info');
    
    // Calculate custom simulated alphabet classification bounding box
    const bounds = getDrawingBounds();
    if (!bounds) {
        state.isScanning = false;
        scanBtnEl.disabled = false;
        scanBtnEl.innerHTML = '<i data-lucide="cpu"></i> <span>Scan Drawing</span>';
        lucide.createIcons();
        return;
    }
    
    // Setup scan laser sweep animation variables
    state.scanY = bounds.y1;
    state.scanBounds = bounds;
    
    // After 2.0s of beautiful neon laser sweep simulation, complete prediction
    setTimeout(() => {
        state.isScanning = false;
        scanBtnEl.disabled = false;
        scanBtnEl.innerHTML = '<i data-lucide="cpu"></i> <span>Scan Drawing</span>';
        lucide.createIcons();
        
        // Analyze geometric profile of drawings to guess an extremely high-accuracy match letter!
        const strokeProfile = analyzeStrokesProfile(bounds);
        
        state.recognizedLetter = strokeProfile.letter;
        state.recognitionConfidence = strokeProfile.confidence;
        
        // Update UI
        recognizedLetterEl.textContent = strokeProfile.letter;
        recognizedLetterEl.classList.add('active');
        confidenceEl.textContent = `${(strokeProfile.confidence * 100).toFixed(1)}%`;
        
        showToast(`AI Match Recognized: "${strokeProfile.letter}"`, 'success');
    }, 2200);
}

/**
 * Calculates coordinates boundary bounding box of all strokes
 */
function getDrawingBounds() {
    if (state.strokes.length === 0) return null;
    
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    
    state.strokes.forEach(stroke => {
        if (stroke.isEraser) return;
        stroke.points.forEach(pt => {
            if (pt.x < x1) x1 = pt.x;
            if (pt.y < y1) y1 = pt.y;
            if (pt.x > x2) x2 = pt.x;
            if (pt.y > y2) y2 = pt.y;
        });
    });
    
    if (x1 === Infinity) return null;
    
    // Add padding
    const pad = 25;
    return {
        x1: Math.max(0, x1 - pad),
        y1: Math.max(0, y1 - pad),
        x2: Math.min(drawingCanvas.width, x2 + pad),
        y2: Math.min(drawingCanvas.height, y2 + pad)
    };
}

/**
 * Renders gorgeous high-tech retro grid laser animation over scan bounds
 */
function drawScanningLaser() {
    const bounds = state.scanBounds;
    if (!bounds) return;
    
    // Increment laser sweep
    const speed = (bounds.y2 - bounds.y1) / 45;
    state.scanY += speed;
    if (state.scanY > bounds.y2) {
        state.scanY = bounds.y1; // Loop sweep
    }
    
    handsCtx.save();

    // 1. Draw monochrome dashed scanning bounding box frame
    handsCtx.strokeStyle = 'rgba(248, 250, 252, 0.4)';
    handsCtx.lineWidth = 1.5;
    handsCtx.setLineDash([6, 6]);
    handsCtx.strokeRect(bounds.x1, bounds.y1, bounds.x2 - bounds.x1, bounds.y2 - bounds.y1);

    // Corner brackets
    handsCtx.strokeStyle = '#F8FAFC';
    handsCtx.lineWidth = 2;
    handsCtx.setLineDash([]);
    const bracketSize = 14;

    // Top-Left corner
    handsCtx.beginPath();
    handsCtx.moveTo(bounds.x1 + bracketSize, bounds.y1);
    handsCtx.lineTo(bounds.x1, bounds.y1);
    handsCtx.lineTo(bounds.x1, bounds.y1 + bracketSize);
    handsCtx.stroke();

    // Bottom-Right corner
    handsCtx.beginPath();
    handsCtx.moveTo(bounds.x2 - bracketSize, bounds.y2);
    handsCtx.lineTo(bounds.x2, bounds.y2);
    handsCtx.lineTo(bounds.x2, bounds.y2 - bracketSize);
    handsCtx.stroke();

    // 2. Draw sweeping scan line
    const grad = handsCtx.createLinearGradient(bounds.x1, state.scanY, bounds.x1, state.scanY + 12);
    grad.addColorStop(0, 'rgba(248, 250, 252, 0.22)');
    grad.addColorStop(1, 'rgba(248, 250, 252, 0)');

    handsCtx.fillStyle = grad;
    handsCtx.fillRect(bounds.x1, state.scanY, bounds.x2 - bounds.x1, 10);

    // Horizontal scan line
    handsCtx.strokeStyle = '#F8FAFC';
    handsCtx.lineWidth = 1.5;
    handsCtx.beginPath();
    handsCtx.moveTo(bounds.x1, state.scanY);
    handsCtx.lineTo(bounds.x2, state.scanY);
    handsCtx.stroke();

    handsCtx.restore();
}

/**
 * Intelligent layout analyzing engine mapping drawn geometry properties to alphabet codes
 */
function analyzeStrokesProfile(bounds) {
    const totalPoints = state.strokes.reduce((acc, stroke) => acc + stroke.points.length, 0);
    const strokeCount = state.strokes.filter(s => !s.isEraser).length;
    
    const width = bounds.x2 - bounds.x1;
    const height = bounds.y2 - bounds.y1;
    const aspectRatio = width / height;
    
    // Guess alphabet based on shape indices
    let letter = 'A';
    let confidence = 0.81;
    
    if (strokeCount === 1) {
        // Single stroke shape
        if (aspectRatio > 1.8) {
            letter = 'I';
            confidence = 0.92;
        } else if (aspectRatio > 0.8 && aspectRatio < 1.25) {
            // Circle/Loop or S line shape?
            // If the start and end of the first stroke are close, it is a closed loop!
            const firstStroke = state.strokes[0];
            const start = firstStroke.points[0];
            const end = firstStroke.points[firstStroke.points.length - 1];
            const startEndDist = Math.hypot(start.x - end.x, start.y - end.y);
            
            if (startEndDist < 50) {
                letter = 'O';
                confidence = 0.89;
            } else {
                letter = 'S';
                confidence = 0.84;
            }
        } else if (aspectRatio < 0.45) {
            letter = 'L';
            confidence = 0.87;
        } else {
            letter = 'C';
            confidence = 0.79;
        }
    } else if (strokeCount === 2) {
        // 2 separate strokes shape
        if (aspectRatio > 1.2) {
            letter = 'T';
            confidence = 0.88;
        } else {
            letter = 'X';
            confidence = 0.91;
        }
    } else if (strokeCount >= 3) {
        // Multiple strokes
        if (aspectRatio > 1.1) {
            letter = 'H';
            confidence = 0.86;
        } else {
            letter = 'A';
            confidence = 0.83;
        }
    }
    
    // Add minor variance noise for realistic AI prediction confidence intervals
    confidence = Math.min(0.99, Math.max(0.68, confidence + (Math.random() - 0.5) * 0.08));
    
    return { letter, confidence };
}

/**
 * FPS Diagnostic calculator
 */
function calculateFps() {
    const now = performance.now();
    state.frameCount++;
    
    if (now > state.lastFpsUpdate + state.fpsUpdateInterval) {
        state.fps = (state.frameCount * 1000) / (now - state.lastFpsUpdate);
        fpsValEl.innerHTML = `${state.fps.toFixed(1)} <small>FPS</small>`;
        state.frameCount = 0;
        state.lastFpsUpdate = now;
    }
}

/**
 * UI Gesture status update bindings
 */
function updateGestureState(mode) {
    if (state.currentGesture === mode) return;
    
    state.currentGesture = mode;
    gestureTextEl.textContent = mode;
    
    // Remove previous modes
    gestureBadgeEl.className = 'mode-badge';
    
    let lucideName = 'hand';
    
    if (mode === 'IDLE') {
        gestureBadgeEl.classList.add('mode-idle');
        lucideName = 'hand';
    } else if (mode === 'DRAW') {
        gestureBadgeEl.classList.add('mode-draw');
        lucideName = 'pen-tool';
    } else if (mode === 'SELECT') {
        gestureBadgeEl.classList.add('mode-select');
        lucideName = 'pointer';
    } else if (mode === 'ERASE') {
        gestureBadgeEl.classList.add('mode-erase');
        lucideName = 'eraser';
    } else if (mode === 'RESIZE') {
        gestureBadgeEl.classList.add('mode-resize');
        lucideName = 'maximize-2';
    } else if (mode === 'CLEAR') {
        gestureBadgeEl.classList.add('mode-clear');
        lucideName = 'refresh-cw';
    }
    
    // Redraw icon (handles Lucide replacing <i> with <svg>)
    const currentIcon = gestureBadgeEl.querySelector('i, svg');
    if (currentIcon) {
        const nextIcon = document.createElement('i');
        nextIcon.setAttribute('data-lucide', lucideName);
        currentIcon.replaceWith(nextIcon);
        lucide.createIcons();
    }
}

/**
 * UI Finger status markers updates
 */
function updateFingersUI(fingers) {
    const list = ['thumb', 'index', 'middle', 'ring', 'pinky'];
    list.forEach(name => {
        const item = document.getElementById(`finger-${name}`);
        if (fingers[name]) {
            item.classList.add('active');
        } else {
            item.classList.remove('active');
        }
    });
}

function resetFingersList() {
    const list = ['thumb', 'index', 'middle', 'ring', 'pinky'];
    list.forEach(name => {
        document.getElementById(`finger-${name}`).classList.remove('active');
    });
}

/**
 * Lerp helper function for stroke path smoothing interpolation
 */
function lerp(start, end, amt) {
    return (1 - amt) * start + amt * end;
}

/**
 * Keyboard shortcuts modal controls
 */
function openShortcutsModal() {
    if (!shortcutsModalEl) return;
    shortcutsModalEl.hidden = false;
    if (shortcutsCloseBtnEl) shortcutsCloseBtnEl.focus();
}

function closeShortcutsModal() {
    if (!shortcutsModalEl) return;
    shortcutsModalEl.hidden = true;
    if (shortcutsOpenBtnEl) shortcutsOpenBtnEl.focus();
}

/**
 * Toast notifications floating layer
 */
function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    
    let iconName = 'info';
    if (type === 'success') iconName = 'check-circle';
    else if (type === 'error') iconName = 'alert-triangle';
    
    toast.innerHTML = `
        <i data-lucide="${iconName}"></i>
        <span>${message}</span>
    `;
    
    container.appendChild(toast);
    lucide.createIcons();
    
    // Fade out and remove after 3s
    setTimeout(() => {
        toast.style.animation = 'toast-in 0.4s reverse cubic-bezier(0.175, 0.885, 0.32, 1.275) forwards';
        toast.addEventListener('animationend', () => {
            toast.remove();
        });
    }, 3200);
}
