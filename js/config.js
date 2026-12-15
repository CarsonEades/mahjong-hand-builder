'use strict';
/* Shared constants, board state, DOM references and small helpers.
   Scripts are plain (no modules) and share one global scope, loaded in order from index.html. */

/* ================= Config ================= */
const TILE_W = 48;           // displayed tile width (px)
const TILE_H = 78;           // displayed tile height (px)
const SNAP = 6;              // snap unit (px). TILE_W, TILE_H and their difference are all multiples of this,
                             // so upright and sideways tiles line up flush in a row.
const DRAG_THRESHOLD = 4;    // px of movement before a press becomes a drag
const IMG_DIR = 'Tile Images/';
const BACK_IMG = IMG_DIR + 'tileback.png';
const STORAGE_KEY = 'mahjong-hand-builder-v1';
const ZOOM_MIN = 0.5, ZOOM_MAX = 3, ZOOM_STEP = 1.25;
const MIN_CANVAS_W = 2400, MIN_CANVAS_H = 1600;   // logical canvas size before it grows to fit content
const HISTORY_LIMIT = 100;                        // undo steps kept

const SUITS = ['m', 'p', 's'];
// Bank layout per suit: 3x3 of 1-9 with the red five (0) beside the top row.
const SUIT_LAYOUT = [['1', '2', '3', '0'], ['4', '5', '6', null], ['7', '8', '9', null]];
const BACK_ID = 'back';      // a plain tile back, placed from the bank like any tile
const HONOR_LAYOUT = [['1z', '2z', '3z', '4z'], ['5z', '6z', '7z', BACK_ID]];

// Drawing tools: colours offered in the toolbar, and the three size steps per tool.
const COLORS = ['#1a1a1a', '#ffffff', '#e0202c', '#1f5fd6', '#198a3c', '#ffd400'];
const SAVES_KEY = 'mahjong-hand-builder-saves'; // named boards: { name: { tiles, strokes, texts, bgColor, savedAt } }
const THEME_KEY = 'mahjong-hand-builder-theme';   // 'dark' | 'light'; absent = follow the system
const SIZES = {
  pen: [2, 4, 8],             // stroke width
  hl: [12, 20, 32],           // highlighter width
  text: [16, 24, 36],         // font size
};
const HIGHLIGHT_OPACITY = 0.4;
const TEXT_FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const TEXT_WEIGHT = 600;
const TEXT_LINE_HEIGHT = 1.2;
const TEXT_PAD = 2;           // padding around text labels (px)
const ERASER_RADIUS = 8;      // screen px

/* ================= State ================= */
// Tile:   { uid, id, x, y, rot (0-3, each step 90° CCW), flipped }
// Stroke: { uid, tool: 'pen' | 'hl', color, width, points: [[x, y], ...] }
// Text:   { uid, x, y, text, color, size }
let tiles = [];
let strokes = [];
let texts = [];
let selected = new Set();     // uids of any kind of item
let nextUid = 1;
let zoom = 1;
let bgColor = null;           // board/export background colour, or null for transparent
let tool = 'select';          // 'select' | 'pen' | 'hl' | 'eraser' | 'text'
const toolSettings = {
  pen: { color: COLORS[0], size: 1 },
  hl: { color: '#ffd400', size: 1 },
  text: { color: COLORS[0], size: 1 },
};

const bankEl = document.getElementById('bank');
const boardEl = document.getElementById('board');
const surfaceEl = document.getElementById('surface');
const scalerEl = document.getElementById('scaler');
const inkEl = document.getElementById('ink');
const textLayerEl = document.getElementById('textLayer');
const gridToggle = document.getElementById('gridToggle');
const elements = new Map();   // uid -> DOM element (tile div, stroke <g>, or text div)

const SVG_NS = 'http://www.w3.org/2000/svg';
const imgSrc = id => (id === BACK_ID ? BACK_IMG : IMG_DIR + id + '.png');
const snap = v => Math.round(v / SNAP) * SNAP;
const isSideways = t => t.rot % 2 === 1;
const boxW = t => (isSideways(t) ? TILE_H : TILE_W);
const boxH = t => (isSideways(t) ? TILE_W : TILE_H);
const textFont = size => `${TEXT_WEIGHT} ${size}px ${TEXT_FONT}`;

/* ================= Item lookup and geometry ================= */
const tileByUid = uid => tiles.find(t => t.uid === uid);
const strokeByUid = uid => strokes.find(s => s.uid === uid);
const textByUid = uid => texts.find(t => t.uid === uid);

function itemByUid(uid) {
  let item = tileByUid(uid);
  if (item) return { kind: 'tile', item };
  item = strokeByUid(uid);
  if (item) return { kind: 'stroke', item };
  item = textByUid(uid);
  if (item) return { kind: 'text', item };
  return null;
}

function strokeBounds(s) {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const [x, y] of s.points) {
    x1 = Math.min(x1, x); y1 = Math.min(y1, y); x2 = Math.max(x2, x); y2 = Math.max(y2, y);
  }
  const r = s.width / 2;
  return { x: x1 - r, y: y1 - r, w: x2 - x1 + 2 * r, h: y2 - y1 + 2 * r };
}

// Text size: measured with canvas so it matches the export exactly.
const measureCtx = document.createElement('canvas').getContext('2d');
function textBounds(t) {
  measureCtx.font = textFont(t.size);
  const lines = (t.text || ' ').split('\n');
  const w = Math.max(...lines.map(l => measureCtx.measureText(l || ' ').width));
  return { x: t.x, y: t.y, w: Math.ceil(w) + TEXT_PAD * 2, h: lines.length * t.size * TEXT_LINE_HEIGHT + TEXT_PAD * 2 };
}

function boundsOf(kind, item) {
  if (kind === 'tile') return { x: item.x, y: item.y, w: boxW(item), h: boxH(item) };
  if (kind === 'stroke') return strokeBounds(item);
  return textBounds(item);
}

function allItems() {
  return [
    ...tiles.map(item => ({ kind: 'tile', item })),
    ...strokes.map(item => ({ kind: 'stroke', item })),
    ...texts.map(item => ({ kind: 'text', item })),
  ];
}

const boardIsEmpty = () => !tiles.length && !strokes.length && !texts.length;

/* ================= Coordinates ================= */
// Convert client coords to surface coords (accounts for board scroll and zoom).
function toSurface(clientX, clientY) {
  const r = surfaceEl.getBoundingClientRect();
  return { x: (clientX - r.left) / zoom, y: (clientY - r.top) / zoom };
}
function pointIn(el, clientX, clientY) {
  const r = el.getBoundingClientRect();
  return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
}

// Run a drag: calls move(ev) on each pointermove and up(ev) once on release/cancel.
function trackPointer(move, up) {
  const onMove = ev => move(ev);
  const onUp = ev => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    up(ev);
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
}
