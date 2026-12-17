// Renders shaded terrain map tiles off the main thread.
import { buildRoute, terrainAt, groundColor, waterAt } from './routes.js';

const TREE = { spruce: [0.17, 0.33, 0.2], leaf: [0.3, 0.5, 0.22], autumn: [0.72, 0.42, 0.18], alpine: [0.18, 0.34, 0.21], coast: [0.25, 0.42, 0.2],
  gravel: [0.25, 0.45, 0.22], farmland: [0.3, 0.5, 0.22], winter: [0.2, 0.32, 0.24], tropical: [0.22, 0.5, 0.22], savanna: [0.42, 0.5, 0.22],
  mediterranean: [0.45, 0.52, 0.34], lakeside: [0.18, 0.36, 0.22] };
const WCOL = { sea: null, lake: [0.18, 0.42, 0.58], river: [0.22, 0.5, 0.66], ice: [0.86, 0.91, 0.95] };
const hex = h => { const n = parseInt(h.slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
let R = null;

self.onmessage = async e => {
  const d = e.data;
  try {
    if (d.def) R = buildRoute(d.def);
    const n = d.n, res = d.res, W = n + 2, B = R.biome, info = {};
    const hs = new Float32Array(W * W);
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) hs[j * W + i] = terrainAt(R, d.x0 + (i - 0.5) * res, d.z0 + (j - 0.5) * res);
    const img = new ImageData(n, n), px = img.data;
    const ci = res <= 4 ? 10 : res <= 16 ? 25 : res <= 64 ? 50 : 100;
    const Lx = -0.55, Ly = 0.75, Lz = -0.37, tree = TREE[B.id], sea = R.water ? hex(R.water.color) : null;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = d.x0 + (i + 0.5) * res, z = d.z0 + (j + 0.5) * res, k = (j + 1) * W + i + 1;
      const h = terrainAt(R, x, z, info);
      const gx = (hs[k + 1] - hs[k - 1]) / (2 * res), gz = (hs[k + W] - hs[k - W]) / (2 * res), slope = Math.hypot(gx, gz);
      let c, shade = 1;
      const wa = waterAt(R, x, z, h);
      if (wa) {
        c = (wa.kind === 'sea' ? sea : WCOL[wa.kind]).slice();
        const dk = 1 - Math.min(0.35, (wa.level - h) * 0.012);
        c = [c[0] * dk, c[1] * dk, c[2] * dk];
      } else {
        c = groundColor(R, x, z, h, slope, info);
        if (tree && info.forest > 0 && info.ad > 11 && h < R.snowLine - 40 && !(B.treeline && h > B.treeline + 100)) {
          const a = Math.min(0.55, info.forest * 2.5); c = [c[0] + (tree[0] - c[0]) * a, c[1] + (tree[1] - c[1]) * a, c[2] + (tree[2] - c[2]) * a];
        }
        const nl = Math.hypot(gx, 1, gz), lam = (-gx * Lx + Ly - gz * Lz) / nl;
        shade = Math.max(0.42, Math.min(1.35, 1 + (lam - Ly) * 1.5));
        const f = Math.floor(h / ci);
        if (f !== Math.floor(hs[k + 1] / ci) || f !== Math.floor(hs[k + W] / ci)) shade *= f % 5 === 0 ? 0.72 : 0.86;
      }
      const o = (j * n + i) * 4;
      px[o] = Math.min(255, c[0] * shade * 255); px[o + 1] = Math.min(255, c[1] * shade * 255); px[o + 2] = Math.min(255, c[2] * shade * 255); px[o + 3] = 255;
    }
    const bmp = await createImageBitmap(img);
    self.postMessage({ key: d.key, bmp }, [bmp]);
  } catch (err) {
    self.postMessage({ key: d.key, error: String(err && err.message || err) });
  }
};
