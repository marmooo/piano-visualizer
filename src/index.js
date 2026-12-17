import { MIDIPlayer } from "https://cdn.jsdelivr.net/npm/@marmooo/midi-player@0.1.0/+esm";
import {
  Draggable,
  extractNotesFromMidy,
  mountVisualizer,
  songTimeFromInternalTime,
  visualSongTime,
} from "./visualizer-ui.js";
import { Modal } from "https://cdn.jsdelivr.net/npm/bootstrap@5.3.8/+esm";
import { MidiLibrary } from "https://marmooo.github.io/free-midi/midi-library.js";
import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  canEncodeAudio,
  Conversion,
  Input,
  Mp4OutputFormat,
  Output,
} from "mediabunny";
import {
  simd as detectSimd,
  threads as detectThreads,
} from "https://cdn.jsdelivr.net/npm/wasm-feature-detect@1.10.1/dist/esm/index.js";

// ---------------------------------------------------------------------------
// Cross-origin isolation is established early via the inline <script> in
// <head> (SW registration + one-time reload). Here we only log the status
// and fall back gracefully if isolation is still missing.
// ---------------------------------------------------------------------------
if (!globalThis.crossOriginIsolated) {
  console.warn(
    "[piano-visualizer] crossOriginIsolated=false — SharedArrayBuffer / wasm-threads may be unavailable. " +
      "If this is the first visit, a reload should have been triggered by the early SW script.",
  );
}

// ---------------------------------------------------------------------------
// Select midy WASM build via wasm-feature-detect
// Priority: threaded-simd > threads > simd > plain wasm
// ---------------------------------------------------------------------------
const MIDY_BASE = "https://cdn.jsdelivr.net/gh/marmooo/midy@0.7.7/dist";
const MIDY_BUILDS = {
  "threaded-simd": `${MIDY_BASE}/midy.wasm-threaded-simd.js`,
  "threads": `${MIDY_BASE}/midy.wasm-threads.js`,
  "simd": `${MIDY_BASE}/midy.wasm-simd.js`,
  "wasm": `${MIDY_BASE}/midy.wasm.js`,
};

async function selectMidyBuild() {
  const [hasSimd, hasThreads] = await Promise.all([
    detectSimd(),
    detectThreads(),
  ]);
  let key;
  if (hasThreads && hasSimd) key = "threaded-simd";
  else if (hasThreads) key = "threads";
  else if (hasSimd) key = "simd";
  else key = "wasm";
  console.info(
    `[piano-visualizer] midy build: ${key} (simd=${hasSimd}, threads=${hasThreads}, crossOriginIsolated=${!!globalThis
      .crossOriginIsolated})`,
  );
  return { key, url: MIDY_BUILDS[key] };
}

const { url: midyUrl } = await selectMidyBuild();
const { Midy } = await import(midyUrl);

const MIDI_DB_MODERN = "https://midi-db.pages.dev";
const MIDI_DB_CLASSICAL = "https://marmooo.github.io/classical-midi-db";
/** Currently selected MIDI DB base URL (modern or classical). */
let currentMidiDb = MIDI_DB_MODERN;

const MEDIABUNNY_AAC_ENCODER_URL =
  "https://cdn.jsdelivr.net/npm/@mediabunny/aac-encoder@1.62.0/dist/bundles/mediabunny-aac-encoder.mjs";

const htmlLang = document.documentElement.lang;

// Texts used by JS live in the HTML of each language (#i18n, data-* attributes),
// so translations stay in the HTML.
const i18n = document.getElementById("i18n");
function t(key) {
  return i18n.dataset[key];
}

function changeLang() {
  const langObj = document.getElementById("lang");
  const lang = langObj.options[langObj.selectedIndex].value;
  location.href = `/piano-visualizer/${lang}/`;
}
const globalCSS = getGlobalCSS();

// ---------------------------------------------------------------------------
// midi library
// ---------------------------------------------------------------------------

const libraryModal = Modal.getOrCreateInstance(
  document.getElementById("screenLibrary"),
);
Modal.getOrCreateInstance(
  document.getElementById("soundFontLibraryModal"),
);

const midiLibrary = new MidiLibrary({
  midiDB: currentMidiDb,
  table: "libraryTable",
  pagination: "libraryPagination",
  columns: "libraryColumns",
  collections: "libraryCollections",
  instruments: "libraryInstruments",
  lang: htmlLang,
  excludeNonRedistributable: true,
  onSelect: async (row) => {
    const buf = await (await fetch(`${midiLibrary.midiDB}/${row.file}`))
      .arrayBuffer();
    await midiPlayer.handleStop();
    // loadMIDI 後に midy.timeline / midy.tempo が揃うので、
    // handlePlay の前に必ず notes を worker へ送る（元の loadMIDI と同じ）
    await midiPlayer.loadMIDI(new Uint8Array(buf));
    setMIDIInfo(toInfoQuery(row));
    reloadNotes();
    libraryModal.hide();
    await midiPlayer.handlePlay();
  },
});
midiLibrary.load();

/** Switch MIDI library between modern and classical collections. */
let switchMidiCategoryBusy = false;
async function switchMidiCategory(category) {
  const nextDb = category === "classical" ? MIDI_DB_CLASSICAL : MIDI_DB_MODERN;
  if (midiLibrary.midiDB === nextDb && midiLibrary.fullData) return;
  if (switchMidiCategoryBusy) return;
  switchMidiCategoryBusy = true;
  try {
    currentMidiDb = nextDb;
    midiLibrary.midiDB = nextDb;
    midiLibrary.collections.clear();
    midiLibrary.fullData = null;
    midiLibrary.destroy();
    await midiLibrary.load();
  } catch (err) {
    console.error("Failed to switch MIDI category:", err);
  } finally {
    switchMidiCategoryBusy = false;
  }
}

function initMidiCategoryRadios() {
  const radios = document.querySelectorAll('input[name="midiLibraryCategory"]');
  for (const radio of radios) {
    radio.addEventListener("change", () => {
      if (!radio.checked) return;
      switchMidiCategory(radio.value).catch((err) =>
        console.error("switchMidiCategory failed:", err)
      );
    });
  }
}
initMidiCategoryRadios();

// ---------------------------------------------------------------------------
// soundfont library
// ---------------------------------------------------------------------------

const SOUNDFONT_BASE = "https://soundfonts.pages.dev/";
let soundFontListLoaded = false;

async function loadSoundFontLibrary() {
  const el = document.getElementById("soundFontLibraryList");
  try {
    const list = await (await fetch(`${SOUNDFONT_BASE}list.json`)).json();
    el.innerHTML = "";
    list.forEach((sf, i) => {
      const id = `soundFontLibraryItem-${i}`;
      const checked = sf.name === "GeneralUser_GS_v2.0.3";
      const wrap = document.createElement("div");
      wrap.className = "form-check";
      wrap.innerHTML =
        `<input class="form-check-input" type="radio" name="soundFontLibrary" id="${id}" value="${sf.name}" ${
          checked ? "checked" : ""
        }>` +
        `<label class="form-check-label" for="${id}">${sf.name}</label>`;
      el.appendChild(wrap);
      if (checked) midiPlayer.soundFontURL = SOUNDFONT_BASE + sf.name;
    });
    soundFontListLoaded = true;
  } catch (err) {
    console.error("Failed to load SoundFont library:", err);
    el.textContent = t("soundFontLoadFailed");
  }
}

document.getElementById("soundFontLibraryList").addEventListener(
  "change",
  (e) => {
    if (e.target.name !== "soundFontLibrary") return;
    midiPlayer.soundFontURL = SOUNDFONT_BASE + e.target.value;
  },
);

document.getElementById("openSoundFontLibrary").addEventListener(
  "click",
  () => {
    if (!soundFontListLoaded) loadSoundFontLibrary();
  },
);

// ---------------------------------------------------------------------------
// Visualizer
// ---------------------------------------------------------------------------

function toggleDarkMode() {
  const html = document.documentElement;
  const newTheme = html.getAttribute("data-bs-theme") === "dark"
    ? "light"
    : "dark";
  html.setAttribute("data-bs-theme", newTheme);
  localStorage.setItem("darkMode", newTheme);
}

function getRandomInt(min, max) {
  return Math.floor(Math.random() * (Math.floor(max) - Math.ceil(min))) +
    Math.ceil(min);
}

function shuffle(array) {
  for (let i = array.length; 1 < i; i--) {
    const k = Math.floor(Math.random() * i);
    [array[k], array[i - 1]] = [array[i - 1], array[k]];
  }
  return array;
}

function getGlobalCSS() {
  const sheet = new CSSStyleSheet();
  let css = "";
  for (const s of document.styleSheets) {
    try {
      for (const r of s.cssRules) css += r.cssText;
    } catch { /* skip cross-origin sheets */ }
  }
  sheet.replaceSync(css);
  return sheet;
}

function reloadNotes() {
  // Note times are song-position seconds and do not depend on tempo, so
  // this is only needed after loadMIDI, not after tempoChange.
  endedPosition = null;
  const notes = extractNotesFromMidy(midy);
  worker.postMessage({ type: "call", method: "setNotes", args: [notes] });
}

function onTempoChanged() {
  endedPosition = null;
  // Reset #lastT so the next tick triggers #seekTo at the correct position.
  worker.postMessage({ type: "stop" });
  // Draw at the unclamped song position. resumeTime is already set
  // synchronously by seekTo, while currentTime() may be stale until
  // startTime is updated in the playNotes loop; convert resumeTime
  // (internal timeline seconds) instead of sending it raw.
  worker.postMessage({ type: "tick", currentTime: pausedVisualTime() });
}

function toHttpURL(text) {
  try {
    const url = new URL(text);
    if (url.protocol === "http:" || url.protocol === "https:") return url.href;
  } catch { /* not a valid URL */ }
  return null;
}

function createExternalLink(href, text) {
  const a = document.createElement("a");
  a.href = href;
  a.textContent = text;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}

// Shows "title" and "composer · maintainer [license]" of the MIDI.
// The query string is untrusted, so only http(s) links are accepted.
function setMIDIInfo(query) {
  const info = document.getElementById("midiInfo");
  const title = document.getElementById("title");
  const meta = document.getElementById("meta");
  meta.replaceChildren();
  if (!(query instanceof URLSearchParams)) {
    title.textContent = "";
    info.hidden = true;
    return;
  }
  const titleText = query.get("title") ?? "";
  const composer = query.get("composer") ?? "";
  const maintainer = query.get("maintainer") ?? "";
  const web = query.get("web") ?? "";
  const license = query.get("license") ?? "";

  const credits = [];
  if (composer) {
    const span = document.createElement("span");
    span.textContent = composer;
    credits.push(span);
  }
  if (maintainer) {
    const webURL = web ? toHttpURL(web) : null;
    if (webURL) {
      credits.push(createExternalLink(webURL, maintainer));
    } else {
      const span = document.createElement("span");
      span.textContent = maintainer;
      credits.push(span);
    }
  }
  for (let i = 0; i < credits.length; i++) {
    if (i > 0) meta.appendChild(document.createTextNode(" · "));
    meta.appendChild(credits[i]);
  }

  if (license) {
    const licenseURL = toHttpURL(license);
    let badge;
    if (licenseURL) {
      badge = createExternalLink(licenseURL, "License");
      badge.classList.add("text-decoration-none");
    } else {
      badge = document.createElement("span");
      badge.textContent = license;
    }
    badge.classList.add(
      "badge",
      "bg-body-secondary",
      "text-body",
      "border",
      "fw-normal",
    );
    if (credits.length > 0) badge.classList.add("ms-2");
    meta.appendChild(badge);
  }

  title.textContent = titleText;
  info.hidden = titleText === "" && meta.childNodes.length === 0;
}

// Convert a MIDI library row into the same query that ?url= links carry,
// so that both entry points go through setMIDIInfo().
function toInfoQuery(row) {
  const query = new URLSearchParams();
  const fields = ["title", "composer", "maintainer", "web", "license"];
  for (let i = 0; i < fields.length; i++) {
    const value = row[fields[i]];
    if (value) query.set(fields[i], value);
  }
  return query;
}

/**
 * ?c=<siteId>&i=<index>（classical は &db=c）から曲を読み込む。
 * free-midi からの共有リンク専用（旧 ?url= は廃止）。
 */
async function loadMIDIFromQuery() {
  const query = new URLSearchParams(location.search);
  const collectionId = query.get("c");
  const index = Number.parseInt(query.get("i") ?? "", 10);
  if (!collectionId || !Number.isInteger(index) || index < 0) return;

  try {
    const dbBase = query.get("db") === "c" ? MIDI_DB_CLASSICAL : MIDI_DB_MODERN;
    const lang = ["ja", "en"].includes(htmlLang) ? htmlLang : "en";
    const listUrl = `${dbBase}/json/${
      encodeURIComponent(collectionId)
    }/${lang}.json`;
    const list = await (await fetch(listUrl)).json();
    const row = list[index];
    if (!row?.file) {
      throw new Error(`MIDI not found: ${collectionId}#${index}`);
    }

    const col = midiLibrary.collections?.get(collectionId);
    if (col) {
      if (!row.collection) row.collection = col.name;
      if (!row.composer && col.composer) row.composer = col.composer;
      if (!row.maintainer && col.maintainer) row.maintainer = col.maintainer;
      if (!row.web && col.web) row.web = col.web;
      if (!row.license && col.license) row.license = col.license;
    }

    if (dbBase !== midiLibrary.midiDB) {
      currentMidiDb = dbBase;
      midiLibrary.midiDB = dbBase;
    }

    const midiUrl = `${dbBase}/${row.file}`;
    const response = await fetch(midiUrl);
    if (!response.ok) {
      throw new Error(`${response.status} ${response.statusText}`);
    }
    await loadMIDI(await response.blob());
    setMIDIInfo(toInfoQuery(row));
  } catch (error) {
    console.error("Failed to load MIDI from query:", error);
  }
}

async function loadMIDI(file) {
  if (!file) return;
  setMIDIInfo();
  await midiPlayer.handleStop();
  const arrayBuffer = await file.arrayBuffer();
  const uint8Array = new Uint8Array(arrayBuffer);
  // Load into midy first so midy.timeline and midy.tempo are populated
  await midiPlayer.loadMIDI(uint8Array);
  reloadNotes();
}

async function loadSoundFont(file) {
  if (!file) return;
  const arrayBuffer = await file.arrayBuffer();
  await midy.loadSoundFont(new Uint8Array(arrayBuffer));
}

async function loadFile(file) {
  const ext = file.name.split(".").at(-1).toLowerCase();
  if (ext === "mid" || ext === "midi") {
    await loadMIDI(file);
  } else if (ext === "sf2" || ext === "sf3") {
    await loadSoundFont(file);
  }
}

// ---- Visualizer (canvases, worker and display settings: visualizer-ui.js) --

const viz = mountVisualizer({
  container: document.getElementById("canvasContainer"),
  settings: document.getElementById("visualizerSettings"),
  template: document.getElementById("visualizerSettingsTemplate"),
  isRunning: () => rafId !== null,
  getCurrentTime: () => pausedVisualTime(),
  onEnded: () => stopRaf(),
});
const {
  worker,
  dpr,
  mainCanvas,
  keyboardCanvas,
  particleCanvas,
  lineCanvas,
  backgroundImageEl,
  backgroundVideoEl,
  nudge,
} = viz;

// Make the configuration panel draggable. The "Configuration" summary acts
// as a drag handle (a tap on it opens / closes the panel) in addition to the
// panel's own border.
const controls = document.getElementById("controls");
new Draggable(controls, {
  handle: controls.querySelector(":scope > details > summary"),
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    pauseVisualizer();
  } else if (audioContext.state === "running") {
    resumeVisualizer();
  }
});

// ---- Audio ---------------------------------------------------------------

const audioContext = new AudioContext();
if (audioContext.state === "running") await audioContext.suspend();
const midy = new Midy(audioContext);
const midiPlayer = new MIDIPlayer(midy);
midiPlayer.defaultLayout();
midiPlayer.applyTheme(globalCSS, {
  "midi-player-btn": "btn bg-light-subtle p-1",
  "midi-player-text": "p-1",
  "midi-player-range": "form-range",
});
document.getElementById("midi-player").appendChild(midiPlayer.root);

// ---- Video recording (canvas composite + audio from midy.masterVolume) ----

let mediaRecorder = null;
let recordedChunks = [];
let recordRafId = null;
let recordStreamDest = null;
let isRecording = false;

const recordCanvas = document.createElement("canvas");
const recordCtx = recordCanvas.getContext("2d");

function isMp4RecordingSupported() {
  if (typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported) {
    return false;
  }
  const mp4Candidates = [
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/mp4;codecs=avc1.42E01E",
    "video/mp4",
  ];
  return mp4Candidates.some((t) => MediaRecorder.isTypeSupported(t));
}

function getSupportedMimeType(preferMp4 = false) {
  const mp4Candidates = [
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/mp4;codecs=avc1.42E01E",
    "video/mp4",
  ];
  const webmCandidates = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
  ];
  const candidates = preferMp4
    ? [...mp4Candidates, ...webmCandidates]
    : webmCandidates;
  for (const t of candidates) {
    if (MediaRecorder.isTypeSupported(t)) return t;
  }
  return "";
}

function getRecordExtension(mimeType) {
  if (mimeType.startsWith("video/mp4")) return "mp4";
  return "webm";
}

function getRecordSize() {
  const baseW = mainCanvas.clientWidth;
  const baseH = mainCanvas.clientHeight;
  const res = document.getElementById("recordResolution").value;

  if (res === "720" || res === "1080") {
    const targetH = Number(res);
    const scale = targetH / baseH;
    return {
      w: Math.round(baseW * scale),
      h: targetH,
    };
  }
  const scale = parseFloat(res) || 1;
  return {
    w: Math.round(baseW * scale),
    h: Math.round(baseH * scale),
  };
}

function drawRecordFrame() {
  const { w, h } = getRecordSize();
  if (recordCanvas.width !== w || recordCanvas.height !== h) {
    recordCanvas.width = w;
    recordCanvas.height = h;
  }
  recordCtx.fillStyle = "#000";
  recordCtx.fillRect(0, 0, w, h);

  if (
    !backgroundImageEl.hidden && backgroundImageEl.complete &&
    backgroundImageEl.naturalWidth
  ) {
    drawCover(recordCtx, backgroundImageEl, w, h);
  } else if (!backgroundVideoEl.hidden && backgroundVideoEl.readyState >= 2) {
    drawCover(recordCtx, backgroundVideoEl, w, h);
  }

  for (const c of [mainCanvas, particleCanvas, keyboardCanvas, lineCanvas]) {
    if (c.style.display === "none") continue;
    try {
      recordCtx.drawImage(c, 0, 0, w, h);
    } catch {
      /* ignore */
    }
  }
}

/** object-fit: cover */
function drawCover(ctx, media, dw, dh) {
  const sw = media.videoWidth || media.naturalWidth || media.width;
  const sh = media.videoHeight || media.naturalHeight || media.height;
  if (!sw || !sh) return;
  const scale = Math.max(dw / sw, dh / sh);
  const tw = sw * scale;
  const th = sh * scale;
  const ox = (dw - tw) / 2;
  const oy = (dh - th) / 2;
  ctx.drawImage(media, ox, oy, tw, th);
}

function startRecordLoop() {
  if (recordRafId !== null) return;
  function loop() {
    drawRecordFrame();
    recordRafId = requestAnimationFrame(loop);
  }
  recordRafId = requestAnimationFrame(loop);
}

function stopRecordLoop() {
  if (recordRafId !== null) {
    cancelAnimationFrame(recordRafId);
    recordRafId = null;
  }
}

/**
 * Re-mux MP4 for X: copy video, re-encode audio to AAC only.
 *
 *   ffmpeg -i in.mp4 -c:v copy -c:a aac -b:a 128k -ar 44100 -ac 2 \
 *     -movflags +faststart out.mp4
 *
 * Video is never re-encoded (no H.264 encode / license / time cost).
 * Source is expected to already be MP4 from MediaRecorder.
 */
async function convertToAacForX(inputBlob) {
  // Prefer native WebCodecs AAC. Only if missing, lazy-load the WASM polyfill.
  // Absolute URL import keeps aac-encoder out of the main bundle; importmap makes
  // its bare "mediabunny" resolve to the same module instance as this file.
  if (!(await canEncodeAudio("aac"))) {
    try {
      const { registerAacEncoder } = await import(MEDIABUNNY_AAC_ENCODER_URL);
      registerAacEncoder();
    } catch (e) {
      console.warn("Could not load @mediabunny/aac-encoder:", e);
      throw new Error(
        "AAC encoding is unavailable: native WebCodecs AAC is missing and the mediabunny AAC polyfill failed to load. " +
          (e?.message || String(e)),
      );
    }
    if (!(await canEncodeAudio("aac"))) {
      throw new Error(
        "AAC polyfill loaded but canEncodeAudio('aac') is still false (mediabunny instance mismatch?).",
      );
    }
  }

  const input = new Input({
    source: new BlobSource(inputBlob),
    formats: ALL_FORMATS,
  });

  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: "in-memory" }),
    target: new BufferTarget(),
  });

  const conversion = await Conversion.init({
    input,
    output,
    // Do NOT set video options → mediabunny copies the video bitstream as-is.
    audio: {
      codec: "aac",
      bitrate: 128_000,
      sampleRate: 44_100,
      numberOfChannels: 2,
      forceTranscode: true,
    },
  });

  if (!conversion.isValid) {
    const reasons = (conversion.discardedTracks || [])
      .map((t) => `${t.type}: ${t.reason}`)
      .join("; ");
    throw new Error(
      "Conversion invalid" + (reasons ? `: ${reasons}` : ""),
    );
  }

  const discardedAudio = (conversion.discardedTracks || []).filter(
    (t) => t.type === "audio" || t.track?.type === "audio",
  );
  if (discardedAudio.length) {
    throw new Error(
      "Audio track discarded: " +
        discardedAudio.map((t) => t.reason || "unknown").join("; "),
    );
  }

  await conversion.execute();
  const buffer = output.target.buffer;
  if (!buffer || buffer.byteLength < 32) {
    throw new Error("Conversion produced an empty file.");
  }
  return new Blob([buffer], { type: "video/mp4" });
}

async function startRecording() {
  if (isRecording) return;
  if (audioContext.state === "suspended") await audioContext.resume();

  const formatEl = document.getElementById("recordFormat");
  const aacForX = document.getElementById("recordAacForX")?.checked;
  // AAC path requires MP4 so video can be bitstream-copied (no H.264 re-encode).
  // (Checkbox is only visible when Format is MP4.)
  const preferMp4 = formatEl?.value === "mp4" || aacForX;
  const mimeType = getSupportedMimeType(preferMp4);
  if (!mimeType) {
    alert(t("alertNoMediaRecorder"));
    return;
  }
  if (aacForX && !mimeType.startsWith("video/mp4")) {
    alert(t("alertAacNeedsMp4").replace("{type}", mimeType || "(none)"));
    return;
  }

  const fps = parseInt(document.getElementById("recordFps").value, 10) || 30;
  const videoBitsPerSecond =
    parseInt(document.getElementById("recordQuality").value, 10) || 8_000_000;

  drawRecordFrame();

  const videoStream = recordCanvas.captureStream(fps);

  recordStreamDest = audioContext.createMediaStreamDestination();
  midy.masterVolume.connect(recordStreamDest);

  const stream = new MediaStream([
    ...videoStream.getVideoTracks(),
    ...recordStreamDest.stream.getAudioTracks(),
  ]);

  recordedChunks = [];
  mediaRecorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond,
  });
  mediaRecorder.ondataavailable = (e) => {
    if (e.data.size > 0) recordedChunks.push(e.data);
  };
  mediaRecorder.onstop = async () => {
    // Use the actual mimeType chosen by MediaRecorder when available
    const actualMime = mediaRecorder?.mimeType || mimeType;
    let ext = getRecordExtension(actualMime);
    let blob = new Blob(recordedChunks, { type: actualMime });

    if (aacForX) {
      try {
        const btn = document.getElementById("recordBtn");
        if (btn) btn.textContent = t("recordConverting");
        blob = await convertToAacForX(blob);
        ext = "mp4";
      } catch (err) {
        console.error("AAC conversion failed, downloading original:", err);
        alert(
          t("alertAacFailed").replace("{error}", err?.message || String(err)),
        );
      }
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `piano-visualizer-${Date.now()}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
    cleanupRecording();
  };

  mediaRecorder.start(1000);
  isRecording = true;
  startRecordLoop();

  const btn = document.getElementById("recordBtn");
  btn.textContent = t("recordStop");
  btn.classList.replace("btn-danger", "btn-warning");
}

function stopRecording() {
  if (!isRecording || !mediaRecorder) return;
  if (mediaRecorder.state !== "inactive") mediaRecorder.stop();
  // onstop → cleanupRecording
}

function cleanupRecording() {
  stopRecordLoop();
  if (recordStreamDest) {
    try {
      midy.masterVolume.disconnect(recordStreamDest);
    } catch { /* already disconnected */ }
    recordStreamDest = null;
  }
  if (mediaRecorder) {
    mediaRecorder.stream.getTracks().forEach((t) => t.stop());
    mediaRecorder = null;
  }
  isRecording = false;
  recordedChunks = [];
  const btn = document.getElementById("recordBtn");
  btn.textContent = t("recordStart");
  btn.classList.replace("btn-warning", "btn-danger");
}

document.getElementById("recordBtn").addEventListener("click", () => {
  if (isRecording) stopRecording();
  else startRecording();
});

// Show MP4 option only when MediaRecorder natively supports video/mp4.
// AAC checkbox is only relevant for MP4 (WebM cannot carry AAC for X).
(function initRecordFormatOptions() {
  const formatEl = document.getElementById("recordFormat");
  if (!formatEl) return;
  const mp4Option = formatEl.querySelector('option[value="mp4"]');
  const aacLabel = document.getElementById("recordAacForXLabel");
  const aacCheck = document.getElementById("recordAacForX");

  function syncAacVisibility() {
    const isMp4 = formatEl.value === "mp4";
    // Use Bootstrap d-none: author CSS (d-block / form-check) overrides the
    // HTML `hidden` attribute, so the checkbox stayed visible on WebM.
    if (aacLabel) {
      aacLabel.classList.toggle("d-none", !isMp4);
      aacLabel.classList.toggle("d-block", isMp4);
    }
    if (!isMp4 && aacCheck) aacCheck.checked = false;
  }

  if (mp4Option) {
    if (isMp4RecordingSupported()) {
      mp4Option.hidden = false;
      mp4Option.disabled = false;
      // Prefer MP4 when available (better for X / social upload)
      formatEl.value = "mp4";
    } else {
      mp4Option.hidden = true;
      mp4Option.disabled = true;
      formatEl.value = "webm";
    }
  }

  formatEl.addEventListener("change", syncAacVisibility);
  syncAacVisibility();
})();

// stop recording when playback ends
midy.addEventListener("stopped", () => {
  if (isRecording) stopRecording();
});
midy.addEventListener("ended", () => {
  if (isRecording) stopRecording();
});

// ---- Visualizer playback sync ------------------------------------------

// All times sent to the worker are song-position seconds, the basis of
// the note times and of midy.currentTime() since midy 0.7.6 (which
// already excludes startDelay). Do not subtract startDelay again here:
// that was the pre-0.7.6 wall-clock basis and lags the drawing by
// exactly startDelay. The lead-in (notes falling before the first
// sound) comes from visualSongTime(), which unclamps currentTime().
let rafId = null;
// midy does not advance resumeTime when playback ends, so the end
// position is latched here; without it, a redraw after the end would
// jump back to the lead-in position.
let endedPosition = null;
function pausedVisualTime() {
  if (endedPosition !== null) return endedPosition;
  // Unclamped song position while stopped/paused/seeked. resumeTime is
  // internal timeline seconds; convert it, do not send it raw. (At the
  // tempoChanged moment this is also the right value, while
  // internalTime() still mixes the old clock origin with the new
  // resumeTime until the seek handler re-arms it.)
  return songTimeFromInternalTime(
    midy.resumeTime,
    midy.startDelay,
    midy.tempo || 1,
  );
}
function applyStartDelay(delay) {
  const d = midy.cacheMode === "audio" ? 0 : delay;
  midy.startDelay = d;
  if (rafId === null) {
    // Redraw at the new lead-in position while idle.
    worker.postMessage({ type: "tick", currentTime: pausedVisualTime() });
  }
}
applyStartDelay(2);

document.getElementById("startDelay").addEventListener("change", (event) => {
  applyStartDelay(parseFloat(event.currentTarget.value));
});

// Drive the visualizer with a rAF loop on the main thread, ticking the
// unclamped song position so notes fall during the startDelay lead-in
// and reach the keyboard exactly when they sound.

function startRaf() {
  if (rafId !== null) return;
  function loop() {
    worker.postMessage({ type: "tick", currentTime: visualSongTime(midy) });
    rafId = requestAnimationFrame(loop);
  }
  rafId = requestAnimationFrame(loop);
}

function stopRaf() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

// started: new playback from the beginning — reset visualizer state then start rAF
function startVisualizer() {
  stopRaf();
  endedPosition = null;
  worker.postMessage({ type: "stop" });
  startRaf();
}

// paused / visibilitychange hidden: freeze the rAF loop at the exact pause
// position. Send one final tick at the unclamped song position so the
// canvas stops at the correct position, then kill the rAF loop.
function pauseVisualizer() {
  stopRaf();
  worker.postMessage({ type: "tick", currentTime: pausedVisualTime() });
}

// resumed / visibilitychange visible: restart rAF; next tick resumes from current t
function resumeVisualizer() {
  endedPosition = null;
  startRaf();
}

// stopped: reset visualizer state entirely
function stopVisualizer() {
  stopRaf();
  endedPosition = null;
  worker.postMessage({ type: "stop" });
}

function onSeeked() {
  endedPosition = null;
  if (rafId === null) {
    worker.postMessage({ type: "tick", currentTime: pausedVisualTime() });
  }
}

function onEnded() {
  endedPosition = midy.totalTime;
  stopRaf();
  worker.postMessage({ type: "tick", currentTime: endedPosition });
}

midy.addEventListener("started", startVisualizer);
midy.addEventListener("resumed", resumeVisualizer);
midy.addEventListener("paused", pauseVisualizer);
midy.addEventListener("stopped", stopVisualizer);
midy.addEventListener("seeked", onSeeked);
midy.addEventListener("ended", onEnded);
midy.addEventListener("tempoChanged", onTempoChanged);

// ---- UI events -----------------------------------------------------------

document.getElementById("toggleDarkMode").onclick = toggleDarkMode;
document.getElementById("lang").onchange = changeLang;

document.getElementById("selectFile").addEventListener(
  "click",
  () => document.getElementById("inputFile").click(),
);
document.getElementById("inputFile").addEventListener("change", (e) => {
  loadFile(e.target.files[0]);
  e.target.value = "";
});
document.addEventListener("paste", (e) => {
  const f = e.clipboardData?.items[0]?.getAsFile();
  if (f) loadFile(f);
});

const selectPanel = document.getElementById("selectPanel");
let dragN = 0;
selectPanel.addEventListener("dragenter", (e) => {
  e.preventDefault();
  if (++dragN === 1) {
    selectPanel.classList.add("drag-active");
  }
});
selectPanel.addEventListener("dragleave", (e) => {
  e.preventDefault();
  if (--dragN === 0) {
    selectPanel.classList.remove("drag-active");
  }
});
selectPanel.addEventListener("dragover", (e) => {
  e.preventDefault();
  e.dataTransfer.dropEffect = "copy";
});
selectPanel.addEventListener("drop", (e) => {
  e.preventDefault();
  dragN = 0;
  selectPanel.classList.remove("drag-active");
  loadFile(e.dataTransfer.files[0]);
});

loadMIDIFromQuery();
