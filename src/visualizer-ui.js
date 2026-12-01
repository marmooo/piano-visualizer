// visualizer-ui.js
// Everything visual that an app needs, in one module: the canvases, the worker
// that draws them, and the display settings panel. piano-visualizer's own app
// and apps built on it (e.g. pianoroll-trainer) both use this module, so a
// change here (a new option, a new section) shows up in all of them.
//
// Usage:
//   import { mountVisualizer, Draggable } from "/piano-visualizer/visualizer-ui.js";
//
//   const viz = mountVisualizer({
//     container: document.getElementById("canvasContainer"), // position: relative
//     settings: document.getElementById("visualizerSettings"), // sections go here
//     isRunning: () => rafId !== null,       // frames are being ticked
//     getCurrentTime: () => midy.resumeTime, // position to redraw at when idle
//     onEnded: () => stopRaf(),              // the worker has drawn all notes
//   });
//   viz.worker.postMessage({ type: "tick", currentTime });
//
// The page needs Bootstrap's CSS. The element ids used by the settings
// (speedFactor, startDelay, noteDirection, ...) are created here; startDelay is
// not handled here (it belongs to the playback of the app).

import {
  calcKeyLayout,
  extractNotesFromMidy,
  hitTestKey,
} from "./piano-visualizer.js";

// Helpers that apps need on the main thread, re-exported so that an app only
// has to import this module.
export { calcKeyLayout, extractNotesFromMidy, hitTestKey };

const MODULE_URL = import.meta.url;

// bootstrap classes used by the settings markup and created by this code. An
// app that prunes unused CSS (drop-inline-css) must keep them: put them on a
// hidden element, see README.
export const BOOTSTRAP_CLASSES = [
  "align-items-center",
  "d-block",
  "d-flex",
  "d-inline-block",
  "flex-column",
  "flex-wrap",
  "form-check",
  "form-check-inline",
  "form-check-input",
  "form-control",
  "form-control-color",
  "form-control-sm",
  "form-range",
  "form-select",
  "form-select-sm",
  "gap-1",
  "gap-2",
  "p-0",
  "pb-1",
  "pb-3",
  "pt-1",
  "small",
  "w-auto",
];

const STYLE = `
.visualizerCanvas { position:absolute; width:100%; height:100%; pointer-events:none; }
.backgroundLayer {
  position:absolute; top:0; left:0; width:100%; height:100%;
  object-fit:cover; object-position:center; pointer-events:none;
}
/* touch-action: a finger drag on the panel must not scroll / zoom the page */
#controls { width:220px; touch-action:none; }
#controls > details > summary { cursor:grab; font-weight:600; user-select:none; -webkit-user-select:none; }
/* closed: shrink to just the title */
#controls:has(> details:not([open])) { width:auto; padding:.5rem .75rem !important; }
`;

const SETTINGS_HTML = `<details>
  <summary>Global</summary>
  <label class="d-block">Speed:
    <input class="form-range" type="range" id="speedFactor" min="0.1" max="3" step="0.05" value="1">
  </label>
  <label class="d-block">Scroll Distance Factor:
    <input class="form-range" type="range" id="scrollDistanceFactor" min="0.1" max="3" step="0.05" value="1">
  </label>
  <label class="d-block">Start Delay:
    <input class="form-range" type="range" id="startDelay" min="0.1" max="3" step="0.1" value="2">
  </label>

  <div class="pb-3">
    <select class="form-select form-select-sm d-inline-block" id="backgroundPreset">
      <option value="">Background: None</option>
      <option value="data/nasa-blue-marble.webp">Image 1: NASA Blue Marble</option>
      <option value="data/nasa-galaxy.webp">Image 2: NASA Galaxy</option>
      <option value="data/nasa-drift-ice.webp">Image 3: NASA Drift Ice</option>
      <option value="data/japan-river.webp">Image 4: Japan River</option>
      <option value="data/japan-lake.webp">Image 5: Japan Lake</option>
      <option value="data/japan-sky.webp">Image 6: Japan Sky</option>
      <option value="data/japan-mountain.webp">Image 7: Japan Mountain</option>
      <option value="data/japan-pagoda.webp">Image 8: Japan Pagoda</option>
      <option value="data/japan-cave.webp">Image 9: Japan Cave</option>
      <option value="data/japan-shrine.webp">Image 10: Japan Shrine</option>
      <option value="data/fantasy-forest.webp">Image 11: Fantasy Forest</option>
      <option value="data/fantasy-lake.webp">Image 12: Fantasy Lake</option>
      <option value="data/fantasy-sea.webp">Image 13: Fantasy Sea</option>
      <option value="data/fantasy-flare.webp">Image 14: Fantasy Flare</option>
      <option value="data/cyber-space.webp">Image 15: Cyber Space</option>
      <option value="data/cyber-network.webp">Image 16: Cyber Network</option>
      <option value="data/cyber-magic.webp">Image 17: Cyber Magic</option>
      <option value="data/movie-earth.webm">Move 1: Earth</option>
      <option value="data/movie-matrix-code.webm">Movie 2: Matrix Code</option>
      <option value="data/movie-number-stream.webm">Movie 3: Number Stream</option>
      <option value="data/movie-water.webm">Movie 4: Water</option>
      <option value="custom">Custom file...</option>
    </select>
    <input class="form-control form-control-sm d-inline-block" type="file" id="backgroundFile" accept="image/*,video/*">
  </div>
</details>
<details>
  <summary>Layout</summary>
  <label class="d-block">
    <select class="form-select form-select-sm d-inline-block w-auto" id="noteDirection">
      <option value="down">⬇</option>
      <option value="up">⬆</option>
      <option value="left">⬅</option>
      <option value="right">➡</option>
    </select>
    Note Direction
  </label>
  <label class="d-block">
    <select class="form-select form-select-sm d-inline-block w-auto" id="showPiano">
      <option value="piano">Piano</option>
      <option value="line">Line</option>
      <option value="none">None</option>
    </select>
    Piano / Line
  </label>
  <label class="d-block">Piano / Line Position:
    <input class="form-range" type="range" id="effects.pianoPosition" min="0" max="1" step="0.05" value="0">
  </label>
</details>
<details>
  <summary>Colors</summary>
  <div id="channelColorPickers" class="d-flex flex-wrap gap-2 pt-1 pb-3"></div>
</details>
<details>
  <summary>Piano</summary>
  <label class="d-block">Opacity:
    <input class="form-range" type="range" id="keyboardOptions.opacity" min="0" max="1" step="0.05" value="1">
  </label>
  <label class="form-check form-check-inline"><input class="form-check-input" type="checkbox" id="keyboardOptions.gradientEffect">Gradient</label>
  <label class="form-check form-check-inline"><input class="form-check-input" type="checkbox" id="keyboardOptions.pressEffect" checked>Press</label>
  <label class="d-block">Key Aspect Ratio (H / W):
    <input class="form-range" type="range" id="keyboardOptions.keyAspectRatio" min="1" max="8" step="0.1" value="4">
  </label>
  <label class="d-block">
    <select class="form-select form-select-sm d-inline-block w-auto" id="keyboardOptions.labels">
      <option value="none">Off</option>
      <option value="c" selected>C4, C5 …</option>
      <option value="do">ド4, ド5 …</option>
    </select>
    Note names
  </label>
</details>
<details>
  <summary>Line</summary>
  <label class="d-block">Opacity:
    <input class="form-range" type="range" id="lineOptions.opacity" min="0" max="1" step="0.05" value="1">
  </label>
  <label class="d-block">Color:
    <input type="color" id="lineOptions.color" value="#888888" class="form-control form-control-color d-inline-block">
  </label>
</details>
<details>
  <summary>Note</summary>
  <label class="d-block">Thickness:
    <input class="form-range" type="range" id="noteOptions.thickness" min="0.1" max="2" step="0.05" value="0.7">
  </label>
  <label class="d-block">Opacity:
    <input class="form-range" type="range" id="noteOpacity" min="0" max="1" step="0.05" value="1">
  </label>
  <label class="d-block">
    <select class="form-select form-select-sm d-inline-block w-auto" id="noteOptions.drawMethod">
      <option value="roundRect">Round</option>
      <option value="fillRect">Square</option>
    </select>
    Corner
  </label>
  <label class="form-check d-block">
    <input class="form-check-input" type="checkbox" id="noteOptions.strokeOnly">
    Stroke Only
  </label>
  <label class="d-block">
    <select class="form-select form-select-sm d-inline-block w-auto" id="noteOptions.strokeDash">
      <option value="none">None</option>
      <option value="dotted">Dotted</option>
      <option value="dashed">Dashed</option>
    </select>
    Stroke Dash
  </label>
  <label class="d-block">Stroke Width:
    <input class="form-range" type="range" id="noteOptions.strokeWidth" min="1" max="10" step="0.5" value="2">
  </label>
</details>
<details>
  <summary>Fog</summary>
  <div class="d-flex flex-wrap gap-1 pb-1">
    <label class="form-check form-check-inline"><input class="form-check-input" type="checkbox" id="fog.top">Top</label>
    <label class="form-check form-check-inline"><input class="form-check-input" type="checkbox" id="fog.bottom">Bottom</label>
    <label class="form-check form-check-inline"><input class="form-check-input" type="checkbox" id="fog.left">Left</label>
    <label class="form-check form-check-inline"><input class="form-check-input" type="checkbox" id="fog.right">Right</label>
    <label class="form-check form-check-inline"><input class="form-check-input" type="checkbox" id="fog.pianoNear">Piano Near</label>
    <label class="form-check form-check-inline"><input class="form-check-input" type="checkbox" id="fog.pianoFar">Piano Far</label>
  </div>
  <label class="d-block">Color:
    <input type="color" id="fogOptions.color" value="#000000" class="form-control form-control-color d-inline-block">
  </label>
  <label class="d-block">Opacity:
    <input class="form-range" type="range" id="fogOptions.opacity" min="0" max="1" step="0.05" value="0.85">
  </label>
  <label class="d-block">Size:
    <input class="form-range" type="range" id="fogOptions.size" min="0.05" max="0.6" step="0.01" value="0.25">
  </label>
</details>
<details>
  <summary>Effects</summary>
  <label class="form-check form-check-inline"><input class="form-check-input" type="checkbox" id="effects.glow">Glow (cost++)</label>
  <label class="d-block">
    <select class="form-select form-select-sm d-inline-block w-auto" id="particleOptions.type">
      <option value="none">None</option>
      <option value="burst" selected>Burst</option>
      <option value="spark">Spark</option>
      <option value="steam">Steam</option>
      <option value="electric">Electric</option>
      <option value="fire">Fire</option>
      <option value="star">Star</option>
      <option value="bubble">Bubble</option>
      <option value="confetti">Confetti</option>
    </select>
    Particle
  </label>
  <hr>
  <label class="form-check form-check-inline"><input class="form-check-input" type="checkbox" id="noteOptions.fadeEffect">Fade</label>
  <label class="form-check form-check-inline"><input class="form-check-input" type="checkbox" id="effects.bounce">Bounce</label>
  <label class="form-check form-check-inline"><input class="form-check-input" type="checkbox" id="effects.ignite">Ignite</label>
</details>
`;

export class Draggable {
  static defaultOptions = {
    offset: 10,
    // a finger needs a wider edge to grab than a mouse pointer does
    touchOffset: 16,
    // pointer travel (px) before a press counts as a drag
    dragThreshold: 4,
  };
  static draggableElements = new Set();
  static highestZIndex = 1;
  element;
  options = {};
  isDragging = false;
  pointerId = null;
  moved = false; // the pointer moved far enough to be a drag, not a tap
  suppressClick = false;
  startX;
  startY;
  initialLeft;
  initialTop;

  constructor(element, options = {}) {
    this.element = element;
    this.options = { ...Draggable.defaultOptions, ...options };
    Draggable.draggableElements.add(this.element);
    this.init();
  }

  init() {
    this.element.style.position = "absolute";
    this.element.style.cursor = "grab";
    this.element.addEventListener("pointerdown", this.onPointerDown);
    this.element.addEventListener("pointermove", this.onPointerMove);
    this.element.addEventListener("pointerup", this.onPointerUp);
    // A touch that the browser takes over for scrolling / zooming ends with
    // pointercancel, and capture can be lost without a pointerup.
    this.element.addEventListener("pointercancel", this.onPointerUp);
    this.element.addEventListener("lostpointercapture", this.onPointerUp);
    this.element.addEventListener("click", this.onClick, true);
    if (!this.element.style.zIndex) {
      Draggable.highestZIndex += 1;
      this.element.style.zIndex = Draggable.highestZIndex;
    }
  }

  isInBorder(event) {
    const { offset, touchOffset, handle } = this.options;
    if (handle && handle.contains(event.target)) return true;
    const edge = event.pointerType === "mouse" ? offset : touchOffset;
    const rect = this.element.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    if (x <= edge) return true;
    if (y <= edge) return true;
    if (rect.width - x <= edge) return true;
    if (rect.height - y <= edge) return true;
    return false;
  }

  // Keep the panel reachable: it can not be dragged out of its parent. When
  // it is larger than the parent it can still be moved to see all of it.
  clamp(value, elementSize, parentSize) {
    const room = parentSize - elementSize;
    return Math.min(Math.max(value, Math.min(0, room)), Math.max(0, room));
  }

  onPointerDown = (event) => {
    if (this.isDragging) return; // one pointer at a time
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (!this.isInBorder(event)) return;
    event.preventDefault();
    this.isDragging = true;
    this.moved = false;
    this.pointerId = event.pointerId;
    this.startX = event.clientX;
    this.startY = event.clientY;
    this.initialLeft = this.element.offsetLeft;
    this.initialTop = this.element.offsetTop;
    Draggable.highestZIndex += 1;
    this.element.style.zIndex = Draggable.highestZIndex;
  };

  onPointerMove = (event) => {
    if (!this.isDragging || event.pointerId !== this.pointerId) return;
    const dx = event.clientX - this.startX;
    const dy = event.clientY - this.startY;
    if (!this.moved) {
      if (Math.hypot(dx, dy) < this.options.dragThreshold) return;
      // Capture only once it is a real drag: a captured pointer sends its
      // click to the panel, which would stop a tap on a <summary> handle
      // from toggling it.
      this.moved = true;
      this.element.setPointerCapture(event.pointerId);
      this.element.style.cursor = "grabbing";
    }
    let left = this.initialLeft + dx;
    let top = this.initialTop + dy;
    const parent = this.element.offsetParent;
    if (parent) {
      left = this.clamp(left, this.element.offsetWidth, parent.clientWidth);
      top = this.clamp(top, this.element.offsetHeight, parent.clientHeight);
    }
    this.element.style.left = left + "px";
    this.element.style.top = top + "px";
  };

  onPointerUp = (event) => {
    if (!this.isDragging || event.pointerId !== this.pointerId) return;
    this.isDragging = false;
    this.pointerId = null;
    if (this.element.hasPointerCapture(event.pointerId)) {
      this.element.releasePointerCapture(event.pointerId);
    }
    this.element.style.cursor = "grab";
    if (this.moved) {
      // dropping a handle must not also toggle it (the click comes right
      // after pointerup, before any timer)
      this.suppressClick = true;
      setTimeout(() => {
        this.suppressClick = false;
      }, 0);
    }
  };

  onClick = (event) => {
    if (!this.suppressClick) return;
    this.suppressClick = false;
    event.preventDefault();
    event.stopPropagation();
  };

  destroy() {
    this.element.removeEventListener("pointerdown", this.onPointerDown);
    this.element.removeEventListener("pointermove", this.onPointerMove);
    this.element.removeEventListener("pointerup", this.onPointerUp);
    this.element.removeEventListener("pointercancel", this.onPointerUp);
    this.element.removeEventListener("lostpointercapture", this.onPointerUp);
    this.element.removeEventListener("click", this.onClick, true);
    Draggable.draggableElements.delete(this.element);
    this.element.style = "";
  }
}

// A Worker must be created from a same-origin script. Normally this module is
// served next to visualizer-worker.js on the same site, so it is created
// directly. When this module is loaded from another site, a tiny module worker
// (a Blob) imports the real one instead (that site must send CORS headers).
function createWorker() {
  const url = new URL("./visualizer-worker.js", MODULE_URL);
  if (url.origin === location.origin) {
    return new Worker(url, { type: "module" });
  }
  const source = `import "${url.href}";`;
  const blob = new Blob([source], { type: "text/javascript" });
  return new Worker(URL.createObjectURL(blob), { type: "module" });
}

function createElement(tag, attributes) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (key === "hidden") el.hidden = value;
    else el.setAttribute(key, value);
  }
  return el;
}

export function mountVisualizer(
  { container, settings, isRunning, getCurrentTime, onEnded },
) {
  if (!document.getElementById("visualizerUiStyle")) {
    const style = document.createElement("style");
    style.id = "visualizerUiStyle";
    style.textContent = STYLE;
    document.head.appendChild(style);
  }

  // layers, behind everything else in the container
  const backgroundImageEl = createElement("img", {
    id: "backgroundImage",
    class: "backgroundLayer",
    hidden: true,
  });
  const backgroundVideoEl = createElement("video", {
    id: "backgroundVideo",
    class: "backgroundLayer",
    hidden: true,
    loop: "",
    muted: "",
    autoplay: "",
    playsinline: "",
  });
  backgroundVideoEl.muted = true;
  const mainCanvas = createElement("canvas", {
    id: "mainCanvas",
    class: "visualizerCanvas",
  });
  const particleCanvas = createElement("canvas", {
    id: "particleCanvas",
    class: "visualizerCanvas",
  });
  const keyboardCanvas = createElement("canvas", {
    id: "keyboardCanvas",
    class: "visualizerCanvas",
  });
  const lineCanvas = createElement("canvas", {
    id: "lineCanvas",
    class: "visualizerCanvas",
  });
  container.prepend(
    backgroundImageEl,
    backgroundVideoEl,
    mainCanvas,
    particleCanvas,
    keyboardCanvas,
    lineCanvas,
  );
  settings.innerHTML = SETTINGS_HTML;

  const dpr = globalThis.devicePixelRatio || 1;
  const offMain = mainCanvas.transferControlToOffscreen();
  const offKeyboard = keyboardCanvas.transferControlToOffscreen();
  const offParticle = particleCanvas.transferControlToOffscreen();
  const offLine = lineCanvas.transferControlToOffscreen();
  const worker = createWorker();
  worker.postMessage(
    {
      type: "init",
      mainCanvas: offMain,
      keyboardCanvas: offKeyboard,
      particleCanvas: offParticle,
      lineCanvas: offLine,
    },
    [offMain, offKeyboard, offParticle, offLine],
  );
  worker.addEventListener("message", (e) => {
    if (e.data.type === "ended" && onEnded) onEnded();
  });

  function resize() {
    const width = mainCanvas.clientWidth * dpr;
    const height = mainCanvas.clientHeight * dpr;
    worker.postMessage({
      type: "call",
      method: "resize",
      args: [width, height],
    });
  }
  resize();
  globalThis.addEventListener("resize", resize);

  // When not playing, send one tick at the current position so option changes
  // are immediately visible on the canvas.
  function nudge() {
    if (!isRunning()) {
      worker.postMessage({ type: "tick", currentTime: getCurrentTime() ?? 0 });
    }
  }

  // The keyboard layout as set in the settings, for finding the key under a
  // pointer with calcKeyLayout() / hitTestKey().
  function getKeyboardView() {
    return {
      noteDirection: document.getElementById("noteDirection").value,
      showPiano: document.getElementById("showPiano").value,
      keyboardOptions: {
        keyAspectRatio:
          document.getElementById("keyboardOptions.keyAspectRatio")
            .value,
      },
      effects: {
        pianoPosition: document.getElementById("effects.pianoPosition").value,
      },
    };
  }

  // ---- Background image / video -------------------------------------------
  //
  // The background layer is a plain <img>/<video> element placed behind the
  // canvases (see .backgroundLayer), shown centered, scaled to fit without
  // cropping (object-fit: contain), and not tiled.
  //
  // API: `backgroundImageEl` / `backgroundVideoEl` are exported on globalThis
  // so users can freely restyle them, e.g.:
  //
  //   globalThis.backgroundImageEl.style.opacity = "0.5";
  //   globalThis.backgroundImageEl.style.filter = "blur(4px)";
  //   globalThis.backgroundVideoEl.style.objectFit = "cover";
  //
  globalThis.backgroundImageEl = backgroundImageEl;
  globalThis.backgroundVideoEl = backgroundVideoEl;

  const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "ogv", "ogg", "mov"]);

  function isVideoUrl(url) {
    const ext = url.split(".").pop().toLowerCase();
    return VIDEO_EXTENSIONS.has(ext);
  }

  function hideBackground() {
    backgroundImageEl.hidden = true;
    backgroundVideoEl.hidden = true;
    backgroundVideoEl.pause();
    backgroundVideoEl.removeAttribute("src");
    backgroundImageEl.removeAttribute("src");
  }

  function showImageBackground(src) {
    backgroundVideoEl.hidden = true;
    backgroundVideoEl.pause();
    backgroundVideoEl.removeAttribute("src");
    backgroundImageEl.src = src;
    backgroundImageEl.hidden = false;
  }

  function showVideoBackground(src) {
    backgroundImageEl.hidden = true;
    backgroundImageEl.removeAttribute("src");
    backgroundVideoEl.src = src;
    backgroundVideoEl.hidden = false;
    backgroundVideoEl.play().catch(() => {});
  }

  // Show a background from a URL (preset path or object URL). Whether it's an
  // image or video is determined from the file extension.
  function loadBackgroundUrl(url) {
    if (isVideoUrl(url)) {
      showVideoBackground(url);
    } else {
      showImageBackground(url);
    }
  }

  // Load a same-origin object URL from a user-selected file. The file's type
  // is known directly from `file.type`, so this doesn't rely on the extension.
  function loadBackgroundFile(file) {
    if (!file) return;
    const url = URL.createObjectURL(file);
    if (file.type.startsWith("video/")) {
      showVideoBackground(url);
    } else if (file.type.startsWith("image/")) {
      showImageBackground(url);
    }
  }

  document.getElementById("backgroundPreset").addEventListener(
    "change",
    (event) => {
      const value = event.currentTarget.value;
      const fileInput = document.getElementById("backgroundFile");
      if (value === "custom") {
        fileInput.click();
      } else {
        if (!value) {
          hideBackground();
        } else {
          loadBackgroundUrl(new URL(value, MODULE_URL).href);
        }
      }
    },
  );

  document.getElementById("backgroundFile").addEventListener(
    "change",
    (event) => {
      loadBackgroundFile(event.target.files[0]);
    },
  );
  document.getElementById("showPiano").addEventListener("change", (event) => {
    const val = event.currentTarget.value;
    keyboardCanvas.style.display = val === "none" ? "none" : "block";
    worker.postMessage({
      type: "call",
      method: "updateOption",
      args: ["showPiano", val],
    });
    nudge();
  });

  for (
    const option of [
      "noteDirection",
      "speedFactor",
      "scrollDistanceFactor",
      "noteOptions.thickness",
      "keyboardOptions.keyAspectRatio",
      "keyboardOptions.labels",
      "effects.pianoPosition",
    ]
  ) {
    document.getElementById(option).addEventListener("change", (event) => {
      worker.postMessage({
        type: "call",
        method: "updateOption",
        args: [option, event.currentTarget.value],
      });
      nudge();
    });
  }

  for (
    const option of [
      "effects.glow",
      "effects.bounce",
      "effects.ignite",
      "noteOptions.fadeEffect",
      "keyboardOptions.gradientEffect",
      "keyboardOptions.pressEffect",
    ]
  ) {
    document.getElementById("particleOptions.type").addEventListener(
      "change",
      (event) => {
        worker.postMessage({
          type: "call",
          method: "updateOption",
          args: ["particleOptions.type", event.currentTarget.value],
        });
        nudge();
      },
    );
    document.getElementById(option).addEventListener("change", (event) => {
      worker.postMessage({
        type: "call",
        method: "updateOption",
        args: [option, event.currentTarget.checked],
      });
      nudge();
    });
  }

  // the note names are on from the start (the library default is off)
  worker.postMessage({
    type: "call",
    method: "updateOption",
    args: [
      "keyboardOptions.labels",
      document.getElementById("keyboardOptions.labels").value,
    ],
  });
  // ---- Fog controls --------------------------------------------------------

  function updateFogTargets() {
    const targets = ["top", "bottom", "left", "right", "pianoNear", "pianoFar"]
      .filter((t) => document.getElementById(`fog.${t}`).checked);
    worker.postMessage({
      type: "call",
      method: "updateOption",
      args: ["fogOptions.targets", targets],
    });
    nudge();
  }
  for (const t of ["top", "bottom", "left", "right", "pianoNear", "pianoFar"]) {
    document.getElementById(`fog.${t}`).addEventListener(
      "change",
      updateFogTargets,
    );
  }

  function updateFogColor() {
    const hex = document.getElementById("fogOptions.color").value;
    const opacity = parseFloat(
      document.getElementById("fogOptions.opacity").value,
    );
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    worker.postMessage({
      type: "call",
      method: "updateOption",
      args: ["fogOptions.color", `rgba(${r},${g},${b},${opacity})`],
    });
    nudge();
  }
  document.getElementById("fogOptions.color").addEventListener(
    "input",
    updateFogColor,
  );
  document.getElementById("fogOptions.opacity").addEventListener(
    "input",
    updateFogColor,
  );

  document.getElementById("fogOptions.size").addEventListener(
    "input",
    (event) => {
      worker.postMessage({
        type: "call",
        method: "updateOption",
        args: ["fogOptions.size", parseFloat(event.currentTarget.value)],
      });
      nudge();
    },
  );
  const defaultChannelColors = [
    "#ff6666",
    "#ff9966",
    "#ffcc66",
    "#ccff66",
    "#66ff66",
    "#66ffcc",
    "#66ccff",
    "#6699ff",
    "#9966ff",
    "#cc66ff",
    "#ff66cc",
    "#ff6699",
    "#999999",
    "#99cc66",
    "#66ffff",
    "#ff99cc",
  ];

  const channelColors = [...defaultChannelColors];

  (function buildChannelColorPickers() {
    const container = document.getElementById("channelColorPickers");
    container.style.display = "grid";
    container.style.gridTemplateColumns = "repeat(4, 1fr)";
    container.style.gap = "4px";
    for (let ch = 0; ch < 16; ch++) {
      const label = document.createElement("label");
      label.className = "d-flex flex-column align-items-center small";
      const input = document.createElement("input");
      input.type = "color";
      input.id = `channelColor.${ch}`;
      input.value = defaultChannelColors[ch];
      input.className = "form-control form-control-color p-0";
      input.style.width = "32px";
      input.style.height = "32px";
      input.addEventListener("input", (event) => {
        channelColors[ch] = event.currentTarget.value;
        worker.postMessage({
          type: "call",
          method: "updateOption",
          args: ["channelColors", [...channelColors]],
        });
        nudge();
      });
      label.appendChild(input);
      label.appendChild(document.createTextNode(`ch${ch + 1}`));
      container.appendChild(label);
    }
  })();

  document.getElementById("noteOpacity").addEventListener("input", (event) => {
    worker.postMessage({
      type: "call",
      method: "updateOption",
      args: ["noteOpacity", parseFloat(event.currentTarget.value)],
    });
    nudge();
  });

  document.getElementById("keyboardOptions.opacity").addEventListener(
    "input",
    (event) => {
      worker.postMessage({
        type: "call",
        method: "updateOption",
        args: [
          "keyboardOptions.opacity",
          parseFloat(event.currentTarget.value),
        ],
      });
      nudge();
    },
  );

  document.getElementById("lineOptions.color").addEventListener(
    "input",
    (event) => {
      worker.postMessage({
        type: "call",
        method: "updateOption",
        args: ["lineOptions.color", event.currentTarget.value],
      });
      nudge();
    },
  );

  document.getElementById("lineOptions.opacity").addEventListener(
    "input",
    (event) => {
      worker.postMessage({
        type: "call",
        method: "updateOption",
        args: ["lineOptions.opacity", parseFloat(event.currentTarget.value)],
      });
      nudge();
    },
  );

  document.getElementById("noteOptions.drawMethod").addEventListener(
    "change",
    (event) => {
      worker.postMessage({
        type: "call",
        method: "updateOption",
        args: ["noteOptions.drawMethod", event.currentTarget.value],
      });
      nudge();
    },
  );

  document.getElementById("noteOptions.strokeOnly").addEventListener(
    "change",
    (event) => {
      worker.postMessage({
        type: "call",
        method: "updateOption",
        args: ["noteOptions.strokeOnly", event.currentTarget.checked],
      });
      nudge();
    },
  );

  document.getElementById("noteOptions.strokeDash").addEventListener(
    "change",
    (event) => {
      worker.postMessage({
        type: "call",
        method: "updateOption",
        args: ["noteOptions.strokeDash", event.currentTarget.value],
      });
      nudge();
    },
  );

  document.getElementById("noteOptions.strokeWidth").addEventListener(
    "input",
    (event) => {
      worker.postMessage({
        type: "call",
        method: "updateOption",
        args: [
          "noteOptions.strokeWidth",
          parseFloat(event.currentTarget.value),
        ],
      });
      nudge();
    },
  );
  return {
    worker,
    dpr,
    mainCanvas,
    keyboardCanvas,
    particleCanvas,
    lineCanvas,
    backgroundImageEl,
    backgroundVideoEl,
    resize,
    nudge,
    getKeyboardView,
  };
}
