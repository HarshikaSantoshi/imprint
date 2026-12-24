import * as zlib from 'zlib';

type RGBA = { r: number; g: number; b: number; a: number };

function parseColor(str: string): RGBA {
  const s = str.trim();
  if (s.startsWith('#')) {
    let h = s.slice(1);
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const num = parseInt(h, 16);
    return { r: ((num >> 16) & 255) / 255, g: ((num >> 8) & 255) / 255, b: (num & 255) / 255, a: 1 };
  }
  const m = s.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/);
  if (m) {
    return {
      r: Number(m[1]) / 255,
      g: Number(m[2]) / 255,
      b: Number(m[3]) / 255,
      a: m[4] === undefined ? 1 : Number(m[4]),
    };
  }
  return { r: 0, g: 0, b: 0, a: 1 };
}

export class ShimGradient {
  stops: { t: number; c: RGBA }[] = [];
  constructor(
    public type: 'linear' | 'radial',
    public coords: number[],
  ) {}
  addColorStop(t: number, color: string): void {
    this.stops.push({ t, c: parseColor(color) });
  }
  sample(t: number): RGBA {
    const stops = this.stops;
    if (stops.length === 0) return { r: 0, g: 0, b: 0, a: 0 };
    if (t <= stops[0].t) return stops[0].c;
    if (t >= stops[stops.length - 1].t) return stops[stops.length - 1].c;
    for (let i = 0; i < stops.length - 1; i++) {
      const a = stops[i];
      const b = stops[i + 1];
      if (t >= a.t && t <= b.t) {
        const k = (t - a.t) / Math.max(1e-9, b.t - a.t);
        return {
          r: a.c.r + (b.c.r - a.c.r) * k,
          g: a.c.g + (b.c.g - a.c.g) * k,
          b: a.c.b + (b.c.b - a.c.b) * k,
          a: a.c.a + (b.c.a - a.c.a) * k,
        };
      }
    }
    return stops[stops.length - 1].c;
  }
}

interface State {
  ctm: [number, number, number, number, number, number];
  alpha: number;
  gco: string;
  fillStyle: string | ShimGradient | { pattern: ShimCanvas };
  strokeStyle: string | ShimGradient | { pattern: ShimCanvas };
  lineWidth: number;
  lineCap: string;
  lineJoin: string;
  dash: number[];
  clip: [number, number, number, number] | null;
}

function mulCtm(
  m: [number, number, number, number, number, number],
  a: number,
  b: number,
  c: number,
  d: number,
  e: number,
  f: number,
): [number, number, number, number, number, number] {
  return [
    m[0] * a + m[2] * b,
    m[1] * a + m[3] * b,
    m[0] * c + m[2] * d,
    m[1] * c + m[3] * d,
    m[0] * e + m[2] * f + m[4],
    m[1] * e + m[3] * f + m[5],
  ];
}

export class ShimCanvas {
  private _w = 0;
  private _h = 0;
  buf: Float32Array = new Float32Array(0);
  private _ctx: ShimCtx | null = null;

  get width(): number {
    return this._w;
  }
  set width(v: number) {
    this._w = Math.max(0, Math.round(v));
    this.alloc();
  }
  get height(): number {
    return this._h;
  }
  set height(v: number) {
    this._h = Math.max(0, Math.round(v));
    this.alloc();
  }
  private alloc(): void {
    this.buf = new Float32Array(this._w * this._h * 4);
  }
  getContext(): ShimCtx {
    if (!this._ctx) this._ctx = new ShimCtx(this);
    return this._ctx;
  }
}

export class ShimCtx {
  private st: State;
  private stack: State[] = [];
  private subpaths: { pts: number[]; closed: boolean }[] = [];
  private cur: { pts: number[]; closed: boolean } | null = null;
  imageSmoothingEnabled = true;
  canvas: ShimCanvas;

  constructor(canvas: ShimCanvas) {
    this.canvas = canvas;
    this.st = this.freshState();
  }
  private freshState(): State {
    return {
      ctm: [1, 0, 0, 1, 0, 0],
      alpha: 1,
      gco: 'source-over',
      fillStyle: '#000000',
      strokeStyle: '#000000',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      dash: [],
      clip: null,
    };
  }
  private effClip(): [number, number, number, number] {
    return this.st.clip ?? [0, 0, Math.max(0, this.canvas.width), Math.max(0, this.canvas.height)];
  }
  get globalAlpha(): number {
    return this.st.alpha;
  }
  set globalAlpha(v: number) {
    this.st.alpha = Math.max(0, Math.min(1, v));
  }
  get globalCompositeOperation(): string {
    return this.st.gco;
  }
  set globalCompositeOperation(v: string) {
    this.st.gco = v;
  }
  get fillStyle(): string | ShimGradient | { pattern: ShimCanvas } {
    return this.st.fillStyle;
  }
  set fillStyle(v: string | ShimGradient | { pattern: ShimCanvas }) {
    this.st.fillStyle = v;
  }
  get strokeStyle(): string | ShimGradient | { pattern: ShimCanvas } {
    return this.st.strokeStyle;
  }
  set strokeStyle(v: string | ShimGradient | { pattern: ShimCanvas }) {
    this.st.strokeStyle = v;
  }
  get lineWidth(): number {
    return this.st.lineWidth;
  }
  set lineWidth(v: number) {
    this.st.lineWidth = v;
  }
  get lineCap(): string {
    return this.st.lineCap;
  }
  set lineCap(v: string) {
    this.st.lineCap = v;
  }
  get lineJoin(): string {
    return this.st.lineJoin;
  }
  set lineJoin(v: string) {
    this.st.lineJoin = v;
  }
  setLineDash(arr: number[]): void {
    this.st.dash = arr.slice();
  }
  getLineDash(): number[] {
    return this.st.dash;
  }
  save(): void {
    this.stack.push({
      ...this.st,
      ctm: [...this.st.ctm] as State['ctm'],
      dash: [...this.st.dash],
      clip: this.st.clip ? ([...this.st.clip] as State['clip']) : null,
    });
  }
  restore(): void {
    const s = this.stack.pop();
    if (s) this.st = s;
  }
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void {
    this.st.ctm = [a, b, c, d, e, f];
  }
  translate(x: number, y: number): void {
    this.st.ctm = mulCtm(this.st.ctm, 1, 0, 0, 1, x, y);
  }
  rotate(a: number): void {
    const c = Math.cos(a);
    const s = Math.sin(a);
    this.st.ctm = mulCtm(this.st.ctm, c, s, -s, c, 0, 0);
  }
  scale(x: number, y: number): void {
    this.st.ctm = mulCtm(this.st.ctm, x, 0, 0, y, 0, 0);
  }
  private tx(x: number, y: number): [number, number] {
    const m = this.st.ctm;
    return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  }
  private inv(x: number, y: number): [number, number] {
    const m = this.st.ctm;
    const det = m[0] * m[3] - m[1] * m[2] || 1e-9;
    const dx = x - m[4];
    const dy = y - m[5];
    return [(dx * m[3] - dy * m[2]) / det, (m[0] * dy - m[1] * dx) / det];
  }
  beginPath(): void {
    this.subpaths = [];
    this.cur = null;
  }
  moveTo(x: number, y: number): void {
    const p = this.tx(x, y);
    this.cur = { pts: [p[0], p[1]], closed: false };
    this.subpaths.push(this.cur);
  }
  private ensure(): void {
    if (!this.cur) this.moveTo(0, 0);
  }
  lineTo(x: number, y: number): void {
    this.ensure();
    const p = this.tx(x, y);
    this.cur!.pts.push(p[0], p[1]);
  }
  closePath(): void {
    if (this.cur) this.cur.closed = true;
  }
  rect(x: number, y: number, w: number, h: number): void {
    this.moveTo(x, y);
    this.lineTo(x + w, y);
    this.lineTo(x + w, y + h);
    this.lineTo(x, y + h);
    this.closePath();
    this.cur = null;
  }
  arc(x: number, y: number, r: number, a0: number, a1: number, ccw = false): void {
    const m = this.st.ctm;
    const devScale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
    let delta = a1 - a0;
    if (ccw) delta = -delta;
    if (Math.abs(delta) < 1e-6) delta = Math.PI * 2;
    const n = Math.max(8, Math.min(120, Math.ceil((Math.abs(delta) * r * devScale) / 2.5)));
    for (let k = 0; k <= n; k++) {
      const a = a0 + (delta * k) / n;
      const px = x + Math.cos(a) * r;
      const py = y + Math.sin(a) * r;
      if (k === 0) {
        if (this.cur) this.lineTo(px, py);
        else this.moveTo(px, py);
      } else this.lineTo(px, py);
    }
  }
  ellipse(
    x: number,
    y: number,
    rx: number,
    ry: number,
    rot: number,
    a0: number,
    a1: number,
  ): void {
    const m = this.st.ctm;
    const devScale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
    const delta = a1 - a0;
    const n = Math.max(10, Math.min(120, Math.ceil((Math.abs(delta) * Math.max(rx, ry) * devScale) / 2.5)));
    const cr = Math.cos(rot);
    const sr = Math.sin(rot);
    for (let k = 0; k <= n; k++) {
      const a = a0 + (delta * k) / n;
      const ex = Math.cos(a) * rx;
      const ey = Math.sin(a) * ry;
      const px = x + ex * cr - ey * sr;
      const py = y + ex * sr + ey * cr;
      if (k === 0) {
        if (this.cur) this.lineTo(px, py);
        else this.moveTo(px, py);
      } else this.lineTo(px, py);
    }
  }
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void {
    this.ensure();
    const m = this.st.ctm;
    const last = this.cur!.pts;
    const n = last.length;
    const p0x = last[n - 2];
    const p0y = last[n - 1];
    const c = this.tx(cx, cy);
    const e = this.tx(x, y);
    for (let k = 1; k <= 12; k++) {
      const t = k / 12;
      const u = 1 - t;
      last.push(u * u * p0x + 2 * u * t * c[0] + t * t * e[0]);
      last.push(u * u * p0y + 2 * u * t * c[1] + t * t * e[1]);
    }
    void m;
  }
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): ShimGradient {
    return new ShimGradient('linear', [x0, y0, x1, y1]);
  }
  createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): ShimGradient {
    return new ShimGradient('radial', [x0, y0, r0, x1, y1, r1]);
  }
  createPattern(tile: ShimCanvas): { pattern: ShimCanvas } {
    return { pattern: tile };
  }
  createImageData(w: number, h: number): { width: number; height: number; data: Uint8ClampedArray } {
    return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
  }
  putImageData(img: { width: number; height: number; data: Uint8ClampedArray }, dx: number, dy: number): void {
    const c = this.canvas;
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        const tx = dx + x;
        const ty = dy + y;
        if (tx < 0 || ty < 0 || tx >= c.width || ty >= c.height) continue;
        const si = (y * img.width + x) * 4;
        const di = (ty * c.width + tx) * 4;
        c.buf[di] = img.data[si] / 255;
        c.buf[di + 1] = img.data[si + 1] / 255;
        c.buf[di + 2] = img.data[si + 2] / 255;
        c.buf[di + 3] = img.data[si + 3] / 255;
      }
    }
  }
  private styleAt(
    style: string | ShimGradient | { pattern: ShimCanvas },
    devX: number,
    devY: number,
  ): RGBA | null {
    if (typeof style === 'string') return parseColor(style);
    if (style instanceof ShimGradient) {
      const [ux, uy] = this.inv(devX, devY);
      if (style.type === 'linear') {
        const [x0, y0, x1, y1] = style.coords;
        const dx = x1 - x0;
        const dy = y1 - y0;
        const len2 = dx * dx + dy * dy || 1e-9;
        return style.sample(((ux - x0) * dx + (uy - y0) * dy) / len2);
      }
      const [x0, y0, r0, x1, y1, r1] = style.coords;
      const d = Math.hypot(ux - x1, uy - y1);
      return style.sample((d - r0) / Math.max(1e-9, r1 - r0));
    }
    if (style && typeof style === 'object' && 'pattern' in style) {
      const tile = style.pattern;
      if (tile.width <= 0 || tile.height <= 0) return null;
      const tx = ((Math.floor(devX) % tile.width) + tile.width) % tile.width;
      const ty = ((Math.floor(devY) % tile.height) + tile.height) % tile.height;
      const i = (ty * tile.width + tx) * 4;
      return { r: tile.buf[i], g: tile.buf[i + 1], b: tile.buf[i + 2], a: tile.buf[i + 3] };
    }
    return null;
  }
  private blend(px: number, py: number, sr: number, sg: number, sb: number, sa: number): void {
    const c = this.canvas;
    const [cx0, cy0, cx1, cy1] = this.effClip();
    if (px < cx0 || py < cy0 || px >= cx1 || py >= cy1) return;
    if (px < 0 || py < 0 || px >= c.width || py >= c.height) return;
    sa *= this.st.alpha;
    if (sa <= 0) return;
    const buf = c.buf;
    const i = (py * c.width + px) * 4;
    const da = buf[i + 3];
    const gco = this.st.gco;
    let br = sr;
    let bg = sg;
    let bb = sb;
    if (da > 0 && gco === 'multiply') {
      br = buf[i] * sr;
      bg = buf[i + 1] * sg;
      bb = buf[i + 2] * sb;
    } else if (da > 0 && gco === 'screen') {
      br = buf[i] + sr - buf[i] * sr;
      bg = buf[i + 1] + sg - buf[i + 1] * sg;
      bb = buf[i + 2] + sb - buf[i + 2] * sb;
    }
    const ao = sa + da * (1 - sa);
    if (ao <= 1e-6) return;
    const dr = buf[i];
    const dg = buf[i + 1];
    const db = buf[i + 2];
    buf[i] = (sa * (1 - da) * sr + sa * da * br + (1 - sa) * da * dr) / ao;
    buf[i + 1] = (sa * (1 - da) * sg + sa * da * bg + (1 - sa) * da * dg) / ao;
    buf[i + 2] = (sa * (1 - da) * sb + sa * da * bb + (1 - sa) * da * db) / ao;
    buf[i + 3] = ao;
  }
  private fillPolys(
    polys: { pts: number[] }[],
    style: string | ShimGradient | { pattern: ShimCanvas },
  ): void {
    const c = this.canvas;
    const [cx0, cy0, cx1, cy1] = this.effClip();
    const edges: number[][] = [];
    let minY = Infinity;
    let maxY = -Infinity;
    for (const sp of polys) {
      const p = sp.pts;
      const n = p.length / 2;
      if (n < 3) continue;
      for (let i = 0; i < n; i++) {
        const x1 = p[i * 2];
        const y1 = p[i * 2 + 1];
        const j = (i + 1) % n;
        const x2 = p[j * 2];
        const y2 = p[j * 2 + 1];
        if (y1 === y2) continue;
        edges.push([x1, y1, x2, y2]);
        minY = Math.min(minY, y1, y2);
        maxY = Math.max(maxY, y1, y2);
      }
    }
    if (edges.length === 0) return;
    const yStart = Math.max(cy0, Math.floor(minY));
    const yEnd = Math.min(cy1, Math.ceil(maxY));
    for (let y = yStart; y < yEnd; y++) {
      const yc = y + 0.5;
      const xs: { x: number; dir: number }[] = [];
      for (const e of edges) {
        const [x1, y1, x2, y2] = e;
        if ((y1 <= yc && y2 > yc) || (y2 <= yc && y1 > yc)) {
          xs.push({ x: x1 + ((yc - y1) * (x2 - x1)) / (y2 - y1), dir: y2 > y1 ? 1 : -1 });
        }
      }
      if (xs.length < 2) continue;
      xs.sort((a, b) => a.x - b.x);
      let wind = 0;
      let spanStart = 0;
      for (let k = 0; k < xs.length; k++) {
        const prevWind = wind;
        wind += xs[k].dir;
        if (prevWind === 0 && wind !== 0) {
          spanStart = xs[k].x;
        } else if (prevWind !== 0 && wind === 0) {
          const xa = Math.max(cx0, spanStart);
          const xb = Math.min(cx1, xs[k].x);
          if (xb <= xa) continue;
          for (let px = Math.floor(xa); px < Math.ceil(xb); px++) {
            const cov = Math.min(px + 1, xb) - Math.max(px, xa);
            if (cov <= 0) continue;
            const col = this.styleAt(style, px + 0.5, yc);
            if (!col || col.a <= 0) continue;
            this.blend(px, y, col.r, col.g, col.b, col.a * cov);
          }
        }
      }
    }
    void c;
  }
  fill(): void {
    this.fillPolys(
      this.subpaths.filter((s) => s.pts.length >= 6),
      this.st.fillStyle,
    );
  }
  fillRect(x: number, y: number, w: number, h: number): void {
    this.beginPath();
    this.rect(x, y, w, h);
    this.fill();
  }
  clearRect(x: number, y: number, w: number, h: number): void {
    const c = this.canvas;
    const p0 = this.tx(x, y);
    const p1 = this.tx(x + w, y + h);
    for (let py = Math.max(0, Math.floor(p0[1])); py < Math.min(c.height, Math.ceil(p1[1])); py++) {
      for (let px = Math.max(0, Math.floor(p0[0])); px < Math.min(c.width, Math.ceil(p1[0])); px++) {
        const i = (py * c.width + px) * 4;
        c.buf[i] = c.buf[i + 1] = c.buf[i + 2] = c.buf[i + 3] = 0;
      }
    }
  }
  clip(): void {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const sp of this.subpaths) {
      for (let i = 0; i < sp.pts.length; i += 2) {
        minX = Math.min(minX, sp.pts[i]);
        maxX = Math.max(maxX, sp.pts[i]);
        minY = Math.min(minY, sp.pts[i + 1]);
        maxY = Math.max(maxY, sp.pts[i + 1]);
      }
    }
    if (!Number.isFinite(minX)) return;
    const [cx0, cy0, cx1, cy1] = this.effClip();
    this.st.clip = [
      Math.max(cx0, Math.floor(minX)),
      Math.max(cy0, Math.floor(minY)),
      Math.min(cx1, Math.ceil(maxX)),
      Math.min(cy1, Math.ceil(maxY)),
    ];
  }
  stroke(): void {
    const m = this.st.ctm;
    const devScale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
    const lw = Math.max(0.35, this.st.lineWidth * devScale);
    const style = this.st.strokeStyle;
    const dash = this.st.dash;
    const polys: { pts: number[] }[] = [];
    for (const sp of this.subpaths) {
      let pts = sp.pts.slice();
      if (sp.closed && pts.length >= 4) pts = pts.concat([pts[0], pts[1]]);
      if (pts.length < 4) continue;
      const runs: number[][] = [];
      if (dash.length >= 2 && dash[0] > 0) {
        let cur: number[] = [];
        let dashIdx = 0;
        let remain = dash[0] * devScale;
        let drawing = true;
        for (let i = 0; i < pts.length - 2; i += 2) {
          let ax = pts[i];
          let ay = pts[i + 1];
          const bx = pts[i + 2];
          const by = pts[i + 3];
          let segLen = Math.hypot(bx - ax, by - ay);
          if (segLen < 1e-9) continue;
          const ux = (bx - ax) / segLen;
          const uy = (by - ay) / segLen;
          while (segLen > 1e-9) {
            const step = Math.min(remain, segLen);
            const nx = ax + ux * step;
            const ny = ay + uy * step;
            if (drawing) {
              if (cur.length === 0) cur.push(ax, ay);
              cur.push(nx, ny);
            }
            ax = nx;
            ay = ny;
            segLen -= step;
            remain -= step;
            if (remain <= 1e-9) {
              if (drawing && cur.length >= 4) runs.push(cur);
              cur = [];
              drawing = !drawing;
              dashIdx = (dashIdx + 1) % dash.length;
              remain = dash[dashIdx] * devScale;
            }
          }
        }
        if (drawing && cur.length >= 4) runs.push(cur);
      } else {
        runs.push(pts);
      }
      for (const run of runs) {
        for (let i = 0; i < run.length - 2; i += 2) {
          const x0 = run[i];
          const y0 = run[i + 1];
          const x1 = run[i + 2];
          const y1 = run[i + 3];
          let dx = x1 - x0;
          let dy = y1 - y0;
          const len = Math.hypot(dx, dy);
          if (len < 1e-9) continue;
          dx /= len;
          dy /= len;
          const nx = -dy * (lw / 2);
          const ny = dx * (lw / 2);
          polys.push({
            pts: [x0 + nx, y0 + ny, x1 + nx, y1 + ny, x1 - nx, y1 - ny, x0 - nx, y0 - ny],
          });
        }
        const capR = lw / 2;
        const capAt = (cx2: number, cy2: number) => {
          const pts: number[] = [];
          const n = 10;
          for (let k = 0; k < n; k++) {
            const a = (k / n) * Math.PI * 2;
            pts.push(cx2 + Math.cos(a) * capR, cy2 + Math.sin(a) * capR);
          }
          polys.push({ pts });
        };
        const firstIdx = 0;
        const lastIdx = run.length - 2;
        const step = this.st.lineCap === 'round' ? 1 : 2;
        for (let i = firstIdx; i <= lastIdx; i += step) {
          const isEnd = i === firstIdx || i === lastIdx;
          if (isEnd && this.st.lineCap === 'butt') continue;
          capAt(run[i], run[i + 1]);
        }
      }
    }
    if (polys.length > 0) this.fillPolys(polys, style);
  }
  drawImage(img: ShimCanvas, dx: number, dy: number, dw: number, dh: number): void {
    const c = this.canvas;
    const p0 = this.tx(dx, dy);
    const p1 = this.tx(dx + dw, dy + dh);
    const x0 = Math.floor(p0[0]);
    const y0 = Math.floor(p0[1]);
    const x1 = Math.ceil(p1[0]);
    const y1 = Math.ceil(p1[1]);
    const sw = img.width;
    const sh = img.height;
    if (sw <= 0 || sh <= 0) return;
    const [cx0, cy0, cx1, cy1] = this.effClip();
    const bx0 = Math.max(cx0, x0);
    const by0 = Math.max(cy0, y0);
    const bx1 = Math.min(cx1, x1);
    const by1 = Math.min(cy1, y1);
    for (let py = by0; py < by1; py++) {
      for (let px = bx0; px < bx1; px++) {
        const u = ((px + 0.5 - p0[0]) / Math.max(1e-9, p1[0] - p0[0])) * sw - 0.5;
        const v = ((py + 0.5 - p0[1]) / Math.max(1e-9, p1[1] - p0[1])) * sh - 0.5;
        const ix = Math.floor(u);
        const iy = Math.floor(v);
        const fx = u - ix;
        const fy = v - iy;
        const xa = Math.max(0, Math.min(sw - 1, ix));
        const xb = Math.max(0, Math.min(sw - 1, ix + 1));
        const ya = Math.max(0, Math.min(sh - 1, iy));
        const yb = Math.max(0, Math.min(sh - 1, iy + 1));
        const sample = (sx: number, sy: number) => {
          const i = (sy * sw + sx) * 4;
          return [img.buf[i], img.buf[i + 1], img.buf[i + 2], img.buf[i + 3]];
        };
        const c00 = sample(xa, ya);
        const c10 = sample(xb, ya);
        const c01 = sample(xa, yb);
        const c11 = sample(xb, yb);
        const w00 = (1 - fx) * (1 - fy);
        const w10 = fx * (1 - fy);
        const w01 = (1 - fx) * fy;
        const w11 = fx * fy;
        const a = c00[3] * w00 + c10[3] * w10 + c01[3] * w01 + c11[3] * w11;
        if (a <= 0.003) continue;
        const r = (c00[0] * w00 + c10[0] * w10 + c01[0] * w01 + c11[0] * w11);
        const g = (c00[1] * w00 + c10[1] * w10 + c01[1] * w01 + c11[1] * w11);
        const b = (c00[2] * w00 + c10[2] * w10 + c01[2] * w01 + c11[2] * w11);
        this.blend(px, py, r / a, g / a, b / a, a);
      }
    }
    void c;
  }
  measureText(text: string): { width: number } {
    return { width: text.length * 10 };
  }
}

export function makeDocument(): { createElement: (tag: string) => ShimCanvas } {
  return {
    createElement: () => new ShimCanvas(),
  };
}

export function downsample(
  src: ShimCanvas,
  dw: number,
  dh: number,
): { w: number; h: number; rgba: Float32Array } {
  const out = new Float32Array(dw * dh * 4);
  const sx = src.width / dw;
  const sy = src.height / dh;
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let n = 0;
      const x0 = Math.floor(x * sx);
      const x1 = Math.min(src.width, Math.max(x0 + 1, Math.floor((x + 1) * sx)));
      const y0 = Math.floor(y * sy);
      const y1 = Math.min(src.height, Math.max(y0 + 1, Math.floor((y + 1) * sy)));
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * src.width + xx) * 4;
          r += src.buf[i];
          g += src.buf[i + 1];
          b += src.buf[i + 2];
          a += src.buf[i + 3];
          n++;
        }
      }
      const o = (y * dw + x) * 4;
      out[o] = r / Math.max(1, n);
      out[o + 1] = g / Math.max(1, n);
      out[o + 2] = b / Math.max(1, n);
      out[o + 3] = a / Math.max(1, n);
    }
  }
  return { w: dw, h: dh, rgba: out };
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

export function encodePNG(
  width: number,
  height: number,
  rgba: Float32Array | Uint8ClampedArray,
  opaque = true,
): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  let o = 0;
  for (let y = 0; y < height; y++) {
    raw[o++] = 0;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const a = opaque ? 1 : rgba[i + 3];
      const bg = 1;
      const r = (rgba[i] * a + bg * (1 - a)) * 255;
      const g = (rgba[i + 1] * a + bg * (1 - a)) * 255;
      const b = (rgba[i + 2] * a + bg * (1 - a)) * 255;
      raw[o++] = Math.max(0, Math.min(255, Math.round(r)));
      raw[o++] = Math.max(0, Math.min(255, Math.round(g)));
      raw[o++] = Math.max(0, Math.min(255, Math.round(b)));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const idat = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
