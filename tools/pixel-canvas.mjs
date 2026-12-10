// Tiny Canvas 2D subset for deterministic headless visual previews.
// It implements only the operations used by the procedural renderer: fillRect,
// drawImage, clipping, transforms, alpha compositing and a 3x5 pixel font.
// The browser game still uses the real Canvas 2D API; this file is tooling only.

import { deflateSync, inflateSync } from 'node:zlib';

const GLYPHS = {
  A: ['010', '101', '111', '101', '101'], B: ['110', '101', '110', '101', '110'],
  C: ['011', '100', '100', '100', '011'], D: ['110', '101', '101', '101', '110'],
  E: ['111', '100', '110', '100', '111'], F: ['111', '100', '110', '100', '100'],
  G: ['011', '100', '101', '101', '011'], H: ['101', '101', '111', '101', '101'],
  I: ['111', '010', '010', '010', '111'], J: ['001', '001', '001', '101', '010'],
  K: ['101', '101', '110', '101', '101'], L: ['100', '100', '100', '100', '111'],
  M: ['101', '111', '111', '101', '101'], N: ['101', '111', '111', '111', '101'],
  O: ['010', '101', '101', '101', '010'], P: ['110', '101', '110', '100', '100'],
  Q: ['010', '101', '101', '111', '011'], R: ['110', '101', '110', '101', '101'],
  S: ['011', '100', '010', '001', '110'], T: ['111', '010', '010', '010', '010'],
  U: ['101', '101', '101', '101', '111'], V: ['101', '101', '101', '101', '010'],
  W: ['101', '101', '111', '111', '101'], X: ['101', '101', '010', '101', '101'],
  Y: ['101', '101', '010', '010', '010'], Z: ['111', '001', '010', '100', '111'],
  0: ['111', '101', '101', '101', '111'], 1: ['010', '110', '010', '010', '111'],
  2: ['110', '001', '010', '100', '111'], 3: ['110', '001', '010', '001', '110'],
  4: ['101', '101', '111', '001', '001'], 5: ['111', '100', '110', '001', '110'],
  6: ['011', '100', '110', '101', '010'], 7: ['111', '001', '010', '010', '010'],
  8: ['010', '101', '010', '101', '010'], 9: ['010', '101', '011', '001', '110'],
  '.': ['000', '000', '000', '000', '010'], ',': ['000', '000', '000', '010', '100'],
  ':': ['000', '010', '000', '010', '000'], '-': ['000', '000', '111', '000', '000'],
  '/': ['001', '001', '010', '100', '100'], '+': ['000', '010', '111', '010', '000'],
  '!': ['010', '010', '010', '000', '010'], '?': ['110', '001', '010', '000', '010'],
  '(': ['001', '010', '010', '010', '001'], ')': ['100', '010', '010', '010', '100'],
  '[': ['011', '010', '010', '010', '011'], ']': ['110', '010', '010', '010', '110'],
  '<': ['001', '010', '100', '010', '001'], '>': ['100', '010', '001', '010', '100'],
  '=': ['000', '111', '000', '111', '000'], '%': ['101', '001', '010', '100', '101'],
  "'": ['010', '010', '000', '000', '000'], '"': ['101', '101', '000', '000', '000'],
  ' ': ['000', '000', '000', '000', '000'], '#': ['101', '111', '101', '111', '101'],
  '&': ['010', '101', '010', '101', '011']
};

function parseColor(value, fallback = [0, 0, 0, 255]) {
  if (!value || typeof value !== 'string') return fallback;
  const v = value.trim();
  let m = /^#([0-9a-f]{3,8})$/i.exec(v);
  if (m) {
    let h = m[1];
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    if (h.length === 6) h += 'ff';
    if (h.length === 8) {
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16),
        parseInt(h.slice(4, 6), 16), parseInt(h.slice(6, 8), 16)];
    }
  }
  m = /^rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)\s*(?:,\s*([0-9.]+)\s*)?\)$/i.exec(v);
  if (m) {
    return [Number(m[1]) | 0, Number(m[2]) | 0, Number(m[3]) | 0,
      Math.round((m[4] === undefined ? 1 : Number(m[4])) * 255)];
  }
  return fallback;
}

function blendPixel(data, width, height, x, y, color, alpha) {
  if (x < 0 || y < 0 || x >= width || y >= height) return;
  const a = (color[3] / 255) * alpha;
  if (a <= 0) return;
  const i = (y * width + x) * 4;
  if (a >= 1) {
    data[i] = color[0]; data[i + 1] = color[1]; data[i + 2] = color[2]; data[i + 3] = 255;
    return;
  }
  const da = data[i + 3] / 255;
  const outA = a + da * (1 - a);
  if (outA <= 0) return;
  for (let c = 0; c < 3; c++) {
    const src = color[c];
    const dst = data[i + c];
    data[i + c] = Math.round((src * a + dst * da * (1 - a)) / outA);
  }
  data[i + 3] = Math.round(outA * 255);
}

export class FakeCanvas {
  constructor() {
    this._width = 0;
    this._height = 0;
    this.data = new Uint8ClampedArray(0);
    this._ctx = null;
  }
  get width() { return this._width; }
  set width(v) {
    this._width = Math.max(0, Math.round(v));
    this.data = new Uint8ClampedArray(this._width * this._height * 4);
  }
  get height() { return this._height; }
  set height(v) {
    this._height = Math.max(0, Math.round(v));
    this.data = new Uint8ClampedArray(this._width * this._height * 4);
  }
  getContext() {
    if (!this._ctx) this._ctx = new FakeContext(this);
    return this._ctx;
  }
}

class FakeContext {
  constructor(canvas) {
    this.canvas = canvas;
    this.fillStyle = '#000000';
    this.strokeStyle = '#000000';
    this.globalAlpha = 1;
    this.lineWidth = 1;
    this.imageSmoothingEnabled = false;
    this.font = '8px monospace';
    this.textAlign = 'left';
    this.textBaseline = 'alphabetic';
    this.transform = { a: 1, d: 1, e: 0, f: 0 };
    this.clipRect = null;
    this._stack = [];
    this._path = [];
  }
  save() {
    this._stack.push({
      fillStyle: this.fillStyle, strokeStyle: this.strokeStyle,
      globalAlpha: this.globalAlpha, lineWidth: this.lineWidth,
      font: this.font, textAlign: this.textAlign, textBaseline: this.textBaseline,
      transform: { ...this.transform }, clipRect: this.clipRect ? { ...this.clipRect } : null
    });
  }
  restore() {
    const s = this._stack.pop();
    if (!s) return;
    Object.assign(this, s);
  }
  setTransform(a, b, c, d, e, f) { this.transform = { a, d, e, f }; }
  resetTransform() { this.transform = { a: 1, d: 1, e: 0, f: 0 }; }
  translate(x, y) { this.transform.e += this.transform.a * x; this.transform.f += this.transform.d * y; }
  scale(x, y) { this.transform.a *= x; this.transform.d *= y; }
  beginPath() { this._path = []; }
  rect(x, y, w, h) {
    const t = this.transform;
    this._path.push({ x: t.e + x * t.a, y: t.f + y * t.d, w: w * t.a, h: h * t.d });
  }
  clip() {
    for (const r of this._path) {
      const c = {
        x0: Math.round(r.x), y0: Math.round(r.y),
        x1: Math.round(r.x + r.w), y1: Math.round(r.y + r.h)
      };
      if (!this.clipRect) this.clipRect = c;
      else {
        this.clipRect = {
          x0: Math.max(this.clipRect.x0, c.x0), y0: Math.max(this.clipRect.y0, c.y0),
          x1: Math.min(this.clipRect.x1, c.x1), y1: Math.min(this.clipRect.y1, c.y1)
        };
      }
    }
  }
  _deviceRect(x, y, w, h) {
    const t = this.transform;
    let x0 = Math.round(t.e + x * t.a);
    let y0 = Math.round(t.f + y * t.d);
    let x1 = Math.round(t.e + (x + w) * t.a);
    let y1 = Math.round(t.f + (y + h) * t.d);
    if (x1 < x0) [x0, x1] = [x1, x0];
    if (y1 < y0) [y0, y1] = [y1, y0];
    const c = this.clipRect;
    if (c) {
      x0 = Math.max(x0, c.x0); y0 = Math.max(y0, c.y0);
      x1 = Math.min(x1, c.x1); y1 = Math.min(y1, c.y1);
    }
    return { x0, y0, x1, y1 };
  }
  _fillDeviceRect(x0, y0, x1, y1, color, alpha = this.globalAlpha) {
    const { data } = this.canvas;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) blendPixel(data, this.canvas.width, this.canvas.height, x, y, color, alpha);
    }
  }
  fillRect(x, y, w, h) {
    const r = this._deviceRect(x, y, w, h);
    this._fillDeviceRect(r.x0, r.y0, r.x1, r.y1, parseColor(this.fillStyle), this.globalAlpha);
  }
  clearRect(x, y, w, h) {
    const r = this._deviceRect(x, y, w, h);
    const { data } = this.canvas;
    for (let yy = r.y0; yy < r.y1; yy++) {
      for (let xx = r.x0; xx < r.x1; xx++) {
        const i = (yy * this.canvas.width + xx) * 4;
        data[i] = data[i + 1] = data[i + 2] = data[i + 3] = 0;
      }
    }
  }
  strokeRect(x, y, w, h) {
    const r = this._deviceRect(x, y, w, h);
    const color = parseColor(this.strokeStyle);
    const lw = Math.max(1, Math.round(this.lineWidth));
    this._fillDeviceRect(r.x0, r.y0, r.x1, r.y0 + lw, color);
    this._fillDeviceRect(r.x0, r.y1 - lw, r.x1, r.y1, color);
    this._fillDeviceRect(r.x0, r.y0, r.x0 + lw, r.y1, color);
    this._fillDeviceRect(r.x1 - lw, r.y0, r.x1, r.y1, color);
  }
  drawImage(img, ...args) {
    const src = img?.canvas || img;
    if (!src?.data) return;
    let sx = 0, sy = 0, sw = src.width, sh = src.height, dx = 0, dy = 0, dw = sw, dh = sh;
    if (args.length === 2 || args.length === 4) {
      [dx, dy, dw = sw, dh = sh] = args;
    } else if (args.length >= 8) {
      [sx, sy, sw, sh, dx, dy, dw, dh] = args;
    }
    // Tooling hook: the headless tests inspect the last blit (scale checks).
    this.lastDraw = {
      src: { x: sx, y: sy, w: sw, h: sh },
      dst: { x: dx, y: dy, w: dw, h: dh }
    };
    const r = this._deviceRect(dx, dy, dw, dh);
    const alpha = this.globalAlpha;
    const dstData = this.canvas.data;
    for (let y = r.y0; y < r.y1; y++) {
      const v = (y - Math.round(this.transform.f + dy * this.transform.d)) / (dh * this.transform.d || 1);
      const py = Math.min(src.height - 1, Math.max(0, Math.round(sy + v * sh)));
      for (let x = r.x0; x < r.x1; x++) {
        const u = (x - Math.round(this.transform.e + dx * this.transform.a)) / (dw * this.transform.a || 1);
        const pxi = Math.min(src.width - 1, Math.max(0, Math.round(sx + u * sw)));
        const si = (py * src.width + pxi) * 4;
        blendPixel(dstData, this.canvas.width, this.canvas.height, x, y,
          [src.data[si], src.data[si + 1], src.data[si + 2], src.data[si + 3]], alpha);
      }
    }
  }
  measureText(text) {
    const size = this._fontSize();
    return { width: String(text).length * 4 * Math.max(1, Math.round(size / 7)) };
  }
  _fontSize() {
    const m = /(\d+(?:\.\d+)?)px/.exec(this.font);
    return m ? Number(m[1]) : 8;
  }
  fillText(text, x, y) {
    const str = String(text).toUpperCase();
    const size = this._fontSize();
    const scale = Math.max(1, Math.round(size / 7));
    const charW = 4 * scale;
    const width = str.length * charW;
    let px = x;
    if (this.textAlign === 'center') px -= width / 2;
    else if (this.textAlign === 'right') px -= width;
    let py = y;
    if (this.textBaseline === 'middle') py -= 2.5 * scale;
    else if (this.textBaseline === 'bottom') py -= 5 * scale;
    const color = parseColor(this.fillStyle);
    for (let ci = 0; ci < str.length; ci++) {
      const g = GLYPHS[str[ci]] || GLYPHS['?'];
      for (let gy = 0; gy < 5; gy++) {
        for (let gx = 0; gx < 3; gx++) {
          if (g[gy][gx] !== '1') continue;
          const r = this._deviceRect(px + ci * charW + gx * scale, py + gy * scale, scale, scale);
          this._fillDeviceRect(r.x0, r.y0, r.x1, r.y1, color, this.globalAlpha);
        }
      }
    }
  }
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crc]);
}

export function encodePNG(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))
  ]);
}

/**
 * Decode a non-interlaced 8-bit RGB/RGBA PNG into a FakeCanvas, so tooling can
 * feed real image files (e.g. the farmer sheet) into drawWorldScene.
 */
export function decodePNG(buffer) {
  let pos = 8;
  let width = 0, height = 0, colorType = 6;
  const idat = [];
  while (pos < buffer.length) {
    const len = buffer.readUInt32BE(pos);
    const type = buffer.toString('ascii', pos + 4, pos + 8);
    const data = buffer.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      colorType = data[9];
    } else if (type === 'IDAT') idat.push(data);
    pos += len + 12;
    if (type === 'IEND') break;
  }
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 1;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const pixels = new Uint8ClampedArray(width * height * channels);
  for (let y = 0; y < height; y++) {
    const row = y * (stride + 1);
    const filter = raw[row];
    const src = raw.subarray(row + 1, row + 1 + stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? pixels[y * stride + x - channels] : 0;
      const b = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const c = y > 0 && x >= channels ? pixels[(y - 1) * stride + x - channels] : 0;
      let v = src[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      pixels[y * stride + x] = v & 255;
    }
  }
  const canvas = new FakeCanvas();
  canvas.width = width;
  canvas.height = height;
  if (channels === 4) {
    canvas.data.set(pixels);
  } else {
    for (let i = 0; i < width * height; i++) {
      canvas.data[i * 4] = pixels[i * channels];
      canvas.data[i * 4 + 1] = pixels[i * channels + 1];
      canvas.data[i * 4 + 2] = pixels[i * channels + 2];
      canvas.data[i * 4 + 3] = channels === 3 ? 255 : pixels[i];
    }
  }
  return canvas;
}

export function installFakeDOM(theme) {
  globalThis.document = {
    documentElement: {},
    createElement: (tag) => (tag === 'canvas' ? new FakeCanvas() : { style: {} })
  };
  globalThis.getComputedStyle = () => ({
    getPropertyValue: (key) => theme[key] || ''
  });
  globalThis.window = {
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: false, addEventListener() {} })
  };
}
