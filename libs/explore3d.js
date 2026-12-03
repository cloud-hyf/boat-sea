'use strict';

/**
 * 探索 3D 层：Three.js 离屏 WebGL 渲染，主 2D Canvas 合成。
 * 地图坐标 × 8 = 世界单位；不依赖 DOM，任何初始化/渲染失败返回 false 由调用方回退 2D。
 */

let THREE = null;
try {
  THREE = require('./three.js');
  if (!THREE || !THREE.WebGLRenderer) {
    const g = typeof globalThis !== 'undefined' ? globalThis : null;
    if (g && g.THREE && g.THREE.WebGLRenderer) THREE = g.THREE;
  }
} catch (e) {
  THREE = null;
  console.log('[boat-sea] 3d require fail', e && e.message ? e.message : e);
}

const W3 = 1280;
const H3 = 720;
const SKY_W = 1024; // 天空贴图宽（横向足够高分辨率，星空才不会被拉伸成糊条）
const SCALE = 8;
const FOG_COLOR = 0xa9d6ec;
const SHIP_STYLE = {
  shachuan: { scale: 1.15 },
  kuaixie: { scale: 1.0 },
  fuchuan: { scale: 1.3 },
  louchuan: { scale: 1.45 },
  ghost: { scale: 1.15 },
};

let failed = !THREE;
let ready = false;
let renderer = null;
let scene = null;
let camera = null;
let canvas = null;
let clock = 0;
let waterTex = null;
let waterNormalTex = null;
let skyDome = null;
let skyAtmo = null;
let ship = null;
let shipStyle = null;
let wake = null;
let mist = null;
let mistOn = null;
let clouds = null;
let sunHalo = null;
let sunGlow = null;
let sunCore = null;
let sunRays = null;
let puffs = null;
let puffTex = null;
let sunPath = null;
let sunPathTex = null;
let sunSparkle = null;
let sunSparkleTex = null;
let sunLight = null;
let moonLight = null;
let hemiLight = null;
let moonHalo = null;
let moonGlow = null;
let moonCore = null;
let skyCanvas = null;
let skyCtx = null;
let skyTex = null;
let skyRedrawKey = '';
let starList = null;
let wakeTimer = 0;
let lastWx = 0;
let lastWz = 0;
let camPos = null;
let lastPaint = 0;
let oceanShader = null;
let oceanMatRef = null;
let oceanMesh = null;
// ============ 区块流式系统（Chunk Streaming） ============
// 世界无限大：相机周围 3×3 区块常驻，5×5 之外卸载释放
const CHUNK_SIZE = 16000;      // 每个区块 16000 3D 单位
const CHUNK_VIEW = 1;           // 可视半径（3×3 = 9 个区块）
const CHUNK_UNLOAD = 2;        // 卸载半径（5×5 之外的卸载）
let chunkGroup = null;          // 所有区块装饰的根 Group
const chunkCache = new Map();   // key "cx,cz" → { group, reefs[] }
let chunkLastCX = 0;
let chunkLastCZ = 0;

// 确定性 hash：同一区块每次生成同样的礁石布局
function chunkHash(cx, cz, salt) {
  let h = (cx * 73856093) ^ (cz * 19349663) ^ (salt * 83492791);
  h = (h ^ (h >> 13)) * 1274126177;
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}
let cloudMats = null;

// ============ 区块内容生成 ============
// 每个区块用确定性 hash 生成 0~2 块礁石，避免重复内存
let reefGeo = null;
let reefMat = null;
function buildChunk(cx, cz) {
  const g = new THREE.Group();
  const reefs = [];
  const count = Math.floor(chunkHash(cx, cz, 0) * 2.4); // 0~2 块礁石
  for (let i = 0; i < count; i += 1) {
    if (!reefGeo) {
      reefGeo = new THREE.CylinderGeometry(40, 55, 50, 8);
      reefMat = new THREE.MeshPhongMaterial({ color: 0x6b7a6a, shininess: 5, specular: 0x1a2a2a });
    }
    const reef = new THREE.Mesh(reefGeo, reefMat);
    const ox = (chunkHash(cx, cz, i * 3 + 1) - 0.5) * CHUNK_SIZE * 0.7;
    const oz = (chunkHash(cx, cz, i * 3 + 2) - 0.5) * CHUNK_SIZE * 0.7;
    reef.position.set(cx * CHUNK_SIZE + CHUNK_SIZE / 2 + ox, 18, cz * CHUNK_SIZE + CHUNK_SIZE / 2 + oz);
    reef.rotation.y = chunkHash(cx, cz, i * 3 + 3) * Math.PI * 2;
    const s = 0.6 + chunkHash(cx, cz, i * 3 + 4) * 1.4;
    reef.scale.setScalar(s);
    g.add(reef);
    reefs.push(reef);
  }
  return { group: g, reefs: reefs };
}

// ============ 大陆沿岸实体（大块体，不做区块卸载） ============
// 中国沿海弧线：3 块大型平面体块模拟大陆陆地，港口棋子落在沿岸
let continentGroup = null;
let continentGeo = null;
let continentMat = null;
let coastlineMat = null;

function buildContinent() {
  const g = new THREE.Group();
  if (!continentGeo) {
    // 大平面厚体块：底在水下，顶在甲板上方，模拟大陆陆地
    continentGeo = new THREE.BoxGeometry(1, 1, 1);
    continentMat = new THREE.MeshPhongMaterial({
      color: 0x8a9a6a,
      shininess: 4,
      specular: 0x1a2a1a,
    });
    // 海岸线描边：浅色细线，区分水陆交界
    coastlineMat = new THREE.MeshPhongMaterial({
      color: 0xd4c89a,
      shininess: 6,
      specular: 0x2a2a1a,
    });
  }
  // 中国沿海弧线：3 块大陆体块，沿"东北→西南"主线
  // 宁波(30000,3000)、泉州(21000,9500)、广州(11000,17000) 三个锚点
  // 大陆在港口后方（x 更小 = 西侧陆地）
  const coasts = [
    // (中心地图坐标 x, z, 宽度 mapW, 纵深 mapD, 高度 h)
    { cx: 22000, cz: 2500, w: 12000, d: 5000, h: 1500 },  // 北部（宁波后方）
    { cx: 15500, cz: 9000, w: 12000, d: 6500, h: 1800 }, // 中部（泉州/月港后方）
    { cx: 5500, cz: 15500, w: 11000, d: 8000, h: 2200 }, // 南部（广州后方）
  ];
  for (let i = 0; i < coasts.length; i += 1) {
    const c = coasts[i];
    const block = new THREE.Mesh(continentGeo, continentMat);
    block.scale.set(c.w * SCALE, c.h, c.d * SCALE);
    block.position.set(
      c.cx * SCALE,
      c.h / 2 - 200,  // 底在水下 200，顶在甲板上方
      c.cz * SCALE
    );
    g.add(block);
    // 海岸线描边：沿岸一条浅色棱
    const edge = new THREE.Mesh(continentGeo, coastlineMat);
    edge.scale.set(c.w * SCALE, 40, 20);
    edge.position.set(
      c.cx * SCALE,
      c.h - 180,
      (c.cz + c.d / 2) * SCALE  // 东侧沿海边缘
    );
    g.add(edge);
  }
  return g;
}

// ============ 区块加载/卸载循环 ============
function updateChunks(camX, camZ) {
  const ccx = Math.floor(camX / CHUNK_SIZE);
  const ccz = Math.floor(camZ / CHUNK_SIZE);
  if (ccx === chunkLastCX && ccz === chunkLastCZ && chunkCache.size > 0) return;
  chunkLastCX = ccx;
  chunkLastCZ = ccz;

  // 1) 加载可视半径内的新区块
  for (let dx = -CHUNK_VIEW; dx <= CHUNK_VIEW; dx += 1) {
    for (let dz = -CHUNK_VIEW; dz <= CHUNK_VIEW; dz += 1) {
      const cx = ccx + dx;
      const cz = ccz + dz;
      const key = cx + ',' + cz;
      if (!chunkCache.has(key)) {
        const chunk = buildChunk(cx, cz);
        chunkGroup.add(chunk.group);
        chunkCache.set(key, chunk);
      }
    }
  }
  // 2) 卸载超出卸载半径的旧区块
  const toRemove = [];
  chunkCache.forEach((chunk, key) => {
    const parts = key.split(',');
    const cx = parseInt(parts[0], 10);
    const cz = parseInt(parts[1], 10);
    if (Math.abs(cx - ccx) > CHUNK_UNLOAD || Math.abs(cz - ccz) > CHUNK_UNLOAD) {
      toRemove.push(key);
    }
  });
  for (let i = 0; i < toRemove.length; i += 1) {
    const chunk = chunkCache.get(toRemove[i]);
    if (chunk) {
      chunkGroup.remove(chunk.group);
      // geometry/material 是共享的，不 dispose，避免重建开销
    }
    chunkCache.delete(toRemove[i]);
  }
}

// ---------------------------------------------------------------- 时间与配色
// 时刻 hour(0-24) 唯一驱动太阳/月亮方位与昼夜配色；所有 3D 元素共用同一套真源
const AZ_NOON = Math.PI; // 太阳方位固定在默认镜头正前方：日轨是纯竖弧
const AZ_SWING = 0.0; // 方位摆动幅度（弧度）：0 = 全天不左右移动，只沿仰角升降
// 正午太阳放到穹顶正顶端（天顶 90° = π/2）：与穹顶(skyDome)几何一致，仰视朝天时太阳正好在天顶中心。
// 代价：默认追船视角（低头看海）正午太阳在正头顶 90° 出画，需上滑仰拍才能看到。
const SUN_MAX_ELEV = Math.PI / 2;

// 太阳/月亮方向（世界空间，y 向上）
// altF：一天中的昼夜强度因子（+1 正午，-1 午夜），驱动配色与光照
// 视觉仰角被压缩到相机可见的窄范围（相机俯视角较大，抬高会直接把太阳挤出画面）
function skyVecs(hour) {
  const k = (hour - 12) * (Math.PI / 12); // 每 1 小时 15°
  const altF = Math.cos(k); // 正午最高、午夜最低
  // 竖弧日轨：方位固定朝正前方（不左右摆），仰角随时间升降（日出/日落贴近地平线、正午最高），
  // 日盘只沿画面纵轴「升→高悬→落」，正午停在正上方，不再左右漂移
  const az = AZ_NOON + AZ_SWING * Math.sin(k);
  const sunElev = SUN_MAX_ELEV * altF; // 正午最高；6:00/18:00 为 0（地平线），夜间为负（在地平线下）
  const moonElev = SUN_MAX_ELEV * -altF; // 月亮与太阳反相，夜里沿同一条弧线升起
  const cSun = Math.cos(sunElev);
  const cMoon = Math.cos(moonElev);
  return {
    az: az,
    altF: altF,
    sunX: Math.cos(az) * cSun,
    sunY: Math.sin(sunElev),
    sunZ: Math.sin(az) * cSun,
    moonX: Math.cos(az) * cMoon,
    moonY: Math.sin(moonElev),
    moonZ: Math.sin(az) * cMoon,
  };
}

function clamp01(x) {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function smoothstep(e0, e1, x) {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

function mixHex(a, b, t) {
  const ar = (a >> 16) & 255;
  const ag = (a >> 8) & 255;
  const ab = a & 255;
  const br = (b >> 16) & 255;
  const bg = (b >> 8) & 255;
  const bb = b & 255;
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return (r << 16) | (g << 8) | bl;
}

function lerpN(a, b, t) {
  return a + (b - a) * t;
}

// 昼夜调色关键帧（数值用手工 sRGB 混合，避免依赖精简版可能缺失的 Color.lerp）
const PAL_DAY = {
  top: 0x0a468f, upper: 0x2a80c0, horizon: 0xa8cfe6, below: 0x6fb0d4,
  fog: 0x9ccbe4, hemiSky: 0xf2fbff, hemiGnd: 0x123a55, hemi: 0.9,
  sunInt: 1.28, moonInt: 0.0, exposure: 1.18, emissive: 0x082b44,
  water: 0xffffff, path: 0xffe2a6, cloud: 0xffffff,
};
const PAL_NIGHT = {
  top: 0x04081a, upper: 0x0b1a38, horizon: 0x1b3157, below: 0x101f38,
  fog: 0x0e1c33, hemiSky: 0x33477a, hemiGnd: 0x060a14, hemi: 0.5,
  sunInt: 0.0, moonInt: 0.6, exposure: 1.36, emissive: 0x06122a,
  water: 0xa6b8dc, path: 0xaac4ff, cloud: 0x2c3a5c,
};
const DUSK_HORIZON = 0xff8f52; // 日落/日出地平线暖色
const DUSK_UPPER = 0x8a6f9a;

// 综合当前时刻的调色参数
function skyPalette(hour) {
  const v = skyVecs(hour);
  const altF = v.altF; // -1 .. 1
  const dayF = smoothstep(-0.12, 0.25, altF);
  const warmF = Math.max(0, 1 - Math.abs(altF) / 0.35);
  let horizon = mixHex(PAL_NIGHT.horizon, PAL_DAY.horizon, dayF);
  horizon = mixHex(horizon, DUSK_HORIZON, warmF * 0.72);
  let upper = mixHex(PAL_NIGHT.upper, PAL_DAY.upper, dayF);
  upper = mixHex(upper, DUSK_UPPER, warmF * 0.35);
  const moonF = smoothstep(-0.05, 0.2, -altF); // 月亮在地平线上的可见度
  const sunVis = smoothstep(-0.05, 0.06, altF); // 太阳盘面可见度
  return {
    v: v,
    dayF: dayF,
    warmF: warmF,
    moonF: moonF,
    sunVis: sunVis,
    top: mixHex(PAL_NIGHT.top, PAL_DAY.top, dayF),
    upper: upper,
    horizon: horizon,
    below: mixHex(PAL_NIGHT.below, PAL_DAY.below, dayF),
    fog: mixHex(PAL_NIGHT.fog, PAL_DAY.fog, dayF),
    hemiSky: mixHex(PAL_NIGHT.hemiSky, PAL_DAY.hemiSky, dayF),
    hemiGnd: mixHex(PAL_NIGHT.hemiGnd, PAL_DAY.hemiGnd, dayF),
    hemi: lerpN(PAL_NIGHT.hemi, PAL_DAY.hemi, dayF),
    sunInt: lerpN(PAL_NIGHT.sunInt, PAL_DAY.sunInt, dayF),
    moonInt: lerpN(PAL_NIGHT.moonInt, PAL_DAY.moonInt, dayF),
    exposure: lerpN(PAL_NIGHT.exposure, PAL_DAY.exposure, dayF),
    emissive: mixHex(PAL_NIGHT.emissive, PAL_DAY.emissive, dayF),
    water: mixHex(PAL_NIGHT.water, PAL_DAY.water, dayF),
    path: mixHex(PAL_NIGHT.path, PAL_DAY.path, dayF),
    cloud: mixHex(PAL_NIGHT.cloud, PAL_DAY.cloud, dayF),
  };
}

function fail(err) {
  failed = true;
  console.log('[boat-sea] 3d fail', err && err.message ? err.message : err);
}

// 画布贴图统一「烘焙成线性色」：贴图像素由我们自己做 sRGB→linear，贴图保持线性色（不设 colorSpace）。
// 原因：three 对 colorSpace='srgb' 的贴图解码依赖运行环境——WebGL2 / 有 EXT_sRGB 时由 GPU 解码；
// 而真机常见 WebGL1 且无 EXT_sRGB，three 会退回 ImageUtils.sRGBToLinear(CPU)，但它不认 tt.createCanvas，
// 只能原样返回，于是同一张贴图在真机（未解码，偏亮偏灰）与模拟器（已解码，更饱和）上配色不一致。
// 改为自己烘焙后，两端都采样同一套线性数据，真机与演示配色完全一致；法线贴图不做此转换。
const SRGB_LUT = (function () {
  const t = new Uint8Array(256);
  for (let i = 0; i < 256; i += 1) {
    const c = i / 255;
    const v = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    t[i] = Math.round(v * 255);
  }
  return t;
})();

// 就地把画布像素从 sRGB 烘焙到线性（静态贴图创建时调用一次即可）
function bakeLinear(cv) {
  if (!cv || !cv.width || !cv.height) return;
  try {
    const g = cv.getContext('2d');
    const img = g.getImageData(0, 0, cv.width, cv.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = SRGB_LUT[d[i]];
      d[i + 1] = SRGB_LUT[d[i + 1]];
      d[i + 2] = SRGB_LUT[d[i + 2]];
    }
    g.putImageData(img, 0, 0);
  } catch (e) {}
}

// 颜色按 sRGB→linear 转成画布可直接使用的 rgb 串（用于频繁重绘、不宜整图烘焙的贴图，如天空穹顶）
function linCss(n) {
  return 'rgb(' + SRGB_LUT[(n >> 16) & 255] + ',' + SRGB_LUT[(n >> 8) & 255] + ',' + SRGB_LUT[n & 255] + ')';
}

// 生成「线性色」画布贴图：创建即把画布像素烘焙成线性，且不设 colorSpace（保持线性采样）
function asLinear(tex) {
  try {
    if (tex && tex.image) bakeLinear(tex.image);
  } catch (e) {}
  return tex;
}

function makeCanvas(w, h) {
  const c = tt.createCanvas();
  c.width = w;
  c.height = h;
  return c;
}

function makeWaterTexture() {
  const c = makeCanvas(256, 256);
  const g = c.getContext('2d');
  // 通透海蓝底色：比深黑蓝更亮更饱和，避免整体发闷
  g.fillStyle = '#0c4e74';
  g.fillRect(0, 0, 256, 256);
  // 大块水色起伏：亮青与深蓝交错，制造通透的层次（随机分布，避免平铺规律条纹）
  for (let i = 0; i < 22; i += 1) {
    const bx = Math.random() * 256;
    const by = Math.random() * 256;
    const rr = 46 + Math.random() * 54;
    const grd = g.createRadialGradient(bx, by, 4, bx, by, rr);
    grd.addColorStop(0, i % 2 ? 'rgba(96,196,236,.10)' : 'rgba(8,52,84,.12)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.arc(bx, by, rr, 0, Math.PI * 2);
    g.fill();
  }
  // 细微波纹高光：短线点缀，让近景海面有可见的波纹细节
  for (let i = 0; i < 120; i += 1) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const len = 4 + Math.random() * 11;
    g.strokeStyle = 'rgba(184,234,252,' + (0.045 + Math.random() * 0.06).toFixed(3) + ')';
    g.lineWidth = 1 + Math.random();
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + len, y + (Math.random() - 0.5) * 3);
    g.stroke();
  }
  const tex = asLinear(new THREE.CanvasTexture(c));
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(360, 360);
  return tex;
}

// 程序化生成无缝水波法线图（可平铺多倍频噪声，避免规则网格）
function makeWaterNormalTexture() {
  const size = 256;
  const c = makeCanvas(size, size);
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  const data = img.data;

  const hash = function (ix, iy) {
    let n = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263)) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    n = (n ^ (n >>> 16)) >>> 0;
    return n / 4294967296;
  };
  // 梯度（Perlin）噪声：格点上取伪随机「梯度向量」再插值，再用五次多项式做缓动。
  // 相比「格点取随机值 + 三次缓动」的 value noise，不会产生轴对齐的方块网格，
  // 也不用「取整再插值」的折线，从根上消除平铺后显现的规则格子。
  const GRAD = [1, 1, -1, 1, 1, -1, -1, -1, 1.4142, 0, -1.4142, 0, 0, 1.4142, 0, -1.4142];
  const gradDot = function (ix, iy, dx, dy) {
    const g = ((hash(ix, iy) * 8) | 0) & 7;
    return GRAD[g * 2] * dx + GRAD[g * 2 + 1] * dy;
  };
  const quintic = function (f) {
    return f * f * f * (f * (f * 6 - 15) + 10);
  };
  const pnoise = function (x, y, period) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = quintic(fx);
    const uy = quintic(fy);
    const x0 = ((ix % period) + period) % period;
    const y0 = ((iy % period) + period) % period;
    const x1 = (x0 + 1) % period;
    const y1 = (y0 + 1) % period;
    const n00 = gradDot(x0, y0, fx, fy);
    const n10 = gradDot(x1, y0, fx - 1, fy);
    const n01 = gradDot(x0, y1, fx, fy - 1);
    const n11 = gradDot(x1, y1, fx - 1, fy - 1);
    const a = n00 + (n10 - n00) * ux;
    const b = n01 + (n11 - n01) * ux;
    return a + (b - a) * uy;
  };
  // 各倍频沿 x/y 的拉伸倍数（取整数，保证首尾无缝）
  const ANISO = [[2, 1], [1, 3], [1, 1], [3, 1], [1, 2]];
  const height = function (u, v) {
    let h = 0;
    let amp = 0.55;
    let period = 6;
    for (let o = 0; o < 5; o += 1) {
      h += pnoise(u * period * ANISO[o][0], v * period * ANISO[o][1], period) * amp;
      period *= 2;
      amp *= 0.5;
    }
    return h;
  };

  const e = 1 / size;
  const k = 0.02;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const v = y / size;
      const dx = (height(u + e, v) - height(u - e, v)) / (2 * e);
      const dy = (height(u, v + e) - height(u, v - e)) / (2 * e);
      let nx = -dx * k;
      let ny = -dy * k;
      const len = Math.sqrt(nx * nx + ny * ny + 1);
      nx /= len;
      ny /= len;
      const nz = 1 / len;
      const i = (y * size + x) * 4;
      data[i] = Math.round((nx * 0.5 + 0.5) * 255);
      data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(360, 360);
  return tex;
}

// 用 onBeforeCompile 给 Phong 注入两件事：
//  1) 程序化多层涌浪（世界坐标长波叠加），打破法线贴图的均匀平铺，让海面有大小浪起伏
//  2) 菲涅尔：掠射角偏天空色，俯视保留深蓝
function applyWaterFresnel(mat) {
  mat.onBeforeCompile = function (shader) {
    // 顶点：把世界坐标传给片元，作为长波的空间基准
    shader.vertexShader =
      'varying vec3 vOceanPos;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n  vOceanPos = (modelMatrix * vec4(transformed, 1.0)).xyz;'
      );
    shader.fragmentShader = 'varying vec3 vOceanPos;\nuniform float uOceanTime;\n' + shader.fragmentShader;
    // 涌浪：五组「方向各异、波长互不成整数比」的行波，在片元里按解析导数求高度场梯度 → 逐像素法线
    // （不用 sin 叠加同一高度值，也不用镜像对称的 ±45° 波对，避免正弦干涉形成规则菱形网格）
    // 用低频因子调制振幅，让有的海域浪大、有的平静
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      '#include <normal_fragment_maps>\n' +
        'vec2 p = vOceanPos.xz;\n' +
        'float wt = uOceanTime;\n' +
        'float dx = 0.0;\n' +
        'float dz = 0.0;\n' +
        'float ph;\n' +
        'ph = dot(p, vec2( 0.000530,  0.000132)) + wt * 0.36; dx +=  0.000530 * cos(ph); dz +=  0.000132 * cos(ph);\n' +
        'ph = dot(p, vec2( 0.000323,  0.000798)) - wt * 0.47; dx +=  0.000233 * cos(ph); dz +=  0.000575 * cos(ph);\n' +
        'ph = dot(p, vec2(-0.001069,  0.000996)) + wt * 0.74; dx += -0.000535 * cos(ph); dz +=  0.000498 * cos(ph);\n' +
        'ph = dot(p, vec2( 0.002114,  0.001172)) + wt * 1.10; dx +=  0.000719 * cos(ph); dz +=  0.000398 * cos(ph);\n' +
        'ph = dot(p, vec2(-0.000769,  0.003615)) - wt * 1.55; dx += -0.000169 * cos(ph); dz +=  0.000795 * cos(ph);\n' +
        'float wAmp = 0.72 + 0.28 * sin(dot(p, vec2(0.00021, -0.00017)) + wt * 0.17);\n' +
        'vec3 swellN = vec3(-dx, 0.0, -dz) * (60.0 * wAmp);\n' +
        'normal = normalize(normal + (viewMatrix * vec4(swellN, 0.0)).xyz);\n'
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <fog_fragment>',
      'float fres = pow(1.0 - clamp(dot(normalize(vViewPosition), normalize(normal)), 0.0, 1.0), 4.5);\n' +
        'gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.55, 0.76, 0.88), fres * 0.30);\n' +
        '#include <fog_fragment>'
    );
    shader.uniforms.uOceanTime = { value: 0 };
    oceanShader = shader;
  };
  mat.customProgramCacheKey = function () {
    return 'boat-sea-ocean-fresnel';
  };
  mat.needsUpdate = true;
}

function makeSkyTexture() {
  const c = makeCanvas(64, 512);
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, 512);
  grd.addColorStop(0, '#0d55a4');
  grd.addColorStop(0.16, '#1a72bd');
  grd.addColorStop(0.29, '#3d95d3');
  grd.addColorStop(0.34, '#86c8e9');
  grd.addColorStop(0.355, '#d3edf8');
  grd.addColorStop(0.375, '#a9d9ec');
  grd.addColorStop(0.42, '#74b6d7');
  grd.addColorStop(1, '#4f95c0');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 512);
  const tex = asLinear(new THREE.CanvasTexture(c));
  return tex;
}

// 星空点位：一次性生成，固定不闪烁（夜晚才绘制）
function makeStarList() {
  if (starList) return starList;
  starList = [];
  for (let i = 0; i < 240; i += 1) {
    starList.push({
      x: Math.random() * SKY_W,
      y: Math.random() * 255,
      r: 0.6 + Math.random() * 1.6,
      a: 0.35 + Math.random() * 0.6,
    });
  }
  return starList;
}

// 按当前调色重绘穹顶贴图：天顶→上层→地平线→水下，夜晚叠加星空
function redrawSkyDome(pal) {
  if (!skyCtx || !skyTex) return;
  const g = skyCtx;
  g.clearRect(0, 0, SKY_W, 512);
  const grd = g.createLinearGradient(0, 0, 0, 512);
  // 从地平线(浅蓝灰)→中层(中蓝)→天顶(深蓝)三段自然过渡，取代死白
  // 0.5 是球体赤道(海天交界)，上方是天空，下方是水下
  grd.addColorStop(0, linCss(pal.top));        // 天顶：深蓝
  grd.addColorStop(0.3, linCss(pal.upper));    // 中层：中蓝
  grd.addColorStop(0.46, linCss(pal.horizon)); // 地平线：浅蓝灰
  // 海天相接处（球体赤道 v=0.5）严格等于雾色：远海被雾吃满后与天空同色，消除硬边/锯齿
  grd.addColorStop(0.5, linCss(pal.fog));
  grd.addColorStop(0.62, linCss(pal.below));
  grd.addColorStop(1, linCss(pal.below));
  g.fillStyle = grd;
  g.fillRect(0, 0, SKY_W, 512);
  // 白天在穹顶贴图低层（地平线以上）画蓬松白云：多团圆形 blob 堆叠，避免椭圆拉伸像白斑
  if (pal.dayF > 0.3) {
    g.globalAlpha = pal.dayF * 0.5;
    const clusters = 7;
    for (let i = 0; i < clusters; i += 1) {
      const cx = ((i * 173.3) % SKY_W);
      const cy = 300 + ((i * 41.7) % 120); // 地平线(v=0.5→y=256)以上 300~420 之间
      const blobs = 4 + (i % 3);
      for (let b = 0; b < blobs; b += 1) {
        const bx = cx + (b - blobs / 2) * 46 + (Math.sin(i * 3.7 + b) * 14);
        const by = cy + (Math.cos(i * 2.9 + b * 1.6) * 16);
        const br = 34 + (b % 2) * 12;
        const cg = g.createRadialGradient(bx, by, 3, bx, by, br);
        cg.addColorStop(0, 'rgba(255,255,255,.92)');
        cg.addColorStop(0.6, 'rgba(255,255,255,.55)');
        cg.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = cg;
        g.beginPath();
        g.arc(bx, by, br, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.globalAlpha = 1;
  }
  if (pal.moonF > 0.05) {
    const stars = makeStarList();
    g.globalAlpha = pal.moonF;
    for (let i = 0; i < stars.length; i += 1) {
      const s = stars[i];
      g.fillStyle = 'rgba(255,255,255,' + s.a.toFixed(2) + ')';
      g.fillRect(s.x, s.y, s.r, s.r);
    }
    g.globalAlpha = 1;
  }
  skyTex.needsUpdate = true;
}

function addSkyDome() {
  // 整球包住场景：上半球是天空，下半球用雾色兜住远裁剪缺口
  // 用可重绘的 canvas 贴图，随时间轴实时更新渐变与星空
  skyCanvas = makeCanvas(SKY_W, 512);
  skyCtx = skyCanvas.getContext('2d');
  skyTex = asLinear(new THREE.CanvasTexture(skyCanvas));
  skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(80000, 32, 20),
    new THREE.MeshBasicMaterial({
      map: skyTex,
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: false,
    })
  );
  skyDome.renderOrder = -10;
  scene.add(skyDome);

  // 大气散射 Sky（Rayleigh 散射）：白天叠加在 skyDome 上，夜间透明隐藏
  if (THREE.Sky) {
    skyAtmo = new THREE.Sky();
    skyAtmo.scale.setScalar(80000);
    skyAtmo.material.uniforms.turbidity.value = 4;
    skyAtmo.material.uniforms.rayleigh.value = 1.5;
    skyAtmo.material.uniforms.mieCoefficient.value = 0.005;
    skyAtmo.material.uniforms.mieDirectionalG.value = 0.8;
    // 压低整体亮度：游戏曝光(1.18)+ACES 下，未处理的 Sky 会过曝发白
    skyAtmo.material.onBeforeCompile = function (shader) {
      shader.fragmentShader = shader.fragmentShader.replace(
        'gl_FragColor = vec4( retColor, 1.0 );',
        'gl_FragColor = vec4( retColor * 0.6, 1.0 );'
      );
    };
    skyAtmo.renderOrder = -9;
    scene.add(skyAtmo);
  }
}

function makeCloudTexture() {
  const c = makeCanvas(256, 128);
  const g = c.getContext('2d');
  // 多层柔和椭圆堆叠，边缘充分羽化，避免糊成一块白斑
  const blobs = [
    [54, 82, 46, 30],
    [86, 66, 40, 28],
    [118, 58, 44, 30],
    [150, 64, 42, 28],
    [184, 78, 40, 27],
    [208, 88, 30, 22],
    [70, 94, 34, 20],
    [104, 96, 40, 20],
    [140, 96, 36, 20],
    [172, 96, 30, 18],
    [124, 86, 54, 26],
  ];
  for (let i = 0; i < blobs.length; i += 1) {
    const b = blobs[i];
    g.save();
    g.translate(b[0], b[1]);
    g.scale(1, b[3] / b[2]);
    const grd = g.createRadialGradient(0, 0, 2, 0, 0, b[2]);
    grd.addColorStop(0, 'rgba(255,255,255,.9)');
    grd.addColorStop(0.5, 'rgba(250,253,255,.5)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.arc(0, 0, b[2], 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  // 顶部提亮、底部压暗：让云块有受光的体积感
  g.globalCompositeOperation = 'source-atop';
  const vol = g.createLinearGradient(0, 20, 0, 120);
  vol.addColorStop(0, 'rgba(255,255,255,.55)');
  vol.addColorStop(0.5, 'rgba(255,255,255,.05)');
  vol.addColorStop(1, 'rgba(146,178,204,.4)');
  g.fillStyle = vol;
  g.fillRect(0, 0, 256, 128);
  g.globalCompositeOperation = 'source-over';
  return asLinear(new THREE.CanvasTexture(c));
}

function addClouds() {
  const tex = makeCloudTexture();
  const grp = new THREE.Group();
  const defs = [
    [0.0, 9500, 1100, 2600, 0.62],
    [0.785, 12000, 1500, 3200, 0.52],
    [1.571, 8800, 950, 2200, 0.66],
    [2.356, 10800, 1350, 3000, 0.55],
    [3.142, 10000, 1200, 2700, 0.58],
    [3.927, 12500, 1600, 3400, 0.5],
    [4.712, 9000, 1000, 2300, 0.64],
    [5.498, 11500, 1400, 3100, 0.53],
  ];
  cloudMats = [];
  for (let i = 0; i < defs.length; i += 1) {
    const d = defs[i];
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      opacity: d[4],
      depthWrite: false,
      fog: false,
    });
    const sp = new THREE.Sprite(mat);
    sp.position.set(Math.cos(d[0]) * d[1], d[2], Math.sin(d[0]) * d[1]);
    sp.scale.set(d[3], d[3] * 0.5, 1);
    grp.add(sp);
    cloudMats.push(mat);
  }
  scene.add(grp);
  clouds = grp;
}

// 太阳盘面：大而柔和、中心偏暖黄而非纯白，边缘充分羽化，避免"电筒光斑"观感
function makeSunTexture() {
  const c = makeCanvas(256, 256);
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(128, 128, 6, 128, 128, 126);
  grd.addColorStop(0, 'rgba(255,250,230,.92)');
  grd.addColorStop(0.22, 'rgba(255,242,204,.72)');
  grd.addColorStop(0.5, 'rgba(255,230,172,.3)');
  grd.addColorStop(1, 'rgba(255,222,150,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  return asLinear(new THREE.CanvasTexture(c));
}

// 太阳外层光晕：范围大、亮度低，像雾中透出的日光而非硬边光斑
function makeSunHaloTexture() {
  const c = makeCanvas(256, 256);
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(128, 128, 8, 128, 128, 126);
  grd.addColorStop(0, 'rgba(255,238,200,.34)');
  grd.addColorStop(0.3, 'rgba(255,226,168,.16)');
  grd.addColorStop(0.6, 'rgba(255,210,146,.06)');
  grd.addColorStop(1, 'rgba(255,200,126,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  return asLinear(new THREE.CanvasTexture(c));
}

// 太阳光射线：模拟 Bloom 的放射光芒，从太阳中心向外 12 道放射状光线
function makeSunRaysTexture() {
  const c = makeCanvas(512, 512);
  const g = c.getContext('2d');
  g.clearRect(0, 0, 512, 512);
  // 中心亮核
  const core = g.createRadialGradient(256, 256, 4, 256, 256, 80);
  core.addColorStop(0, 'rgba(255,252,235,.95)');
  core.addColorStop(0.4, 'rgba(255,246,200,.5)');
  core.addColorStop(1, 'rgba(255,240,180,0)');
  g.fillStyle = core;
  g.fillRect(0, 0, 512, 512);
  // 12 道放射光线：长短交错，角度随机偏移避免机械感
  for (let i = 0; i < 12; i += 1) {
    const ang = (i / 12) * Math.PI * 2 + (Math.sin(i * 2.3) * 0.08);
    const len = 160 + (i % 2) * 80 + (Math.sin(i * 4.1) * 20);
    const w = 6 + (i % 3) * 4;
    g.save();
    g.translate(256, 256);
    g.rotate(ang);
    const ray = g.createLinearGradient(0, 0, len, 0);
    ray.addColorStop(0, 'rgba(255,250,220,.55)');
    ray.addColorStop(0.5, 'rgba(255,240,190,.18)');
    ray.addColorStop(1, 'rgba(255,235,170,0)');
    g.fillStyle = ray;
    g.beginPath();
    g.moveTo(-w / 2, 0);
    g.lineTo(len, -w * 0.3);
    g.lineTo(len, w * 0.3);
    g.lineTo(-w / 2, 0);
    g.closePath();
    g.fill();
    g.restore();
  }
  return asLinear(new THREE.CanvasTexture(c));
}

// 月亮盘面：冷白偏蓝，柔边
function makeMoonTexture() {
  const c = makeCanvas(256, 256);
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(128, 128, 5, 128, 128, 124);
  grd.addColorStop(0, 'rgba(232,240,255,.95)');
  grd.addColorStop(0.3, 'rgba(206,220,255,.55)');
  grd.addColorStop(0.62, 'rgba(172,192,242,.2)');
  grd.addColorStop(1, 'rgba(150,172,232,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  return asLinear(new THREE.CanvasTexture(c));
}

function addSun() {
  const halo = makeSunHaloTexture();
  sunHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: halo, transparent: true, depthWrite: false, fog: false, opacity: 0.3 })
  );
  sunHalo.scale.set(12000, 12000, 1);
  scene.add(sunHalo);
  const tex = makeSunTexture();
  sunGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, opacity: 0.5 })
  );
  sunGlow.scale.set(4400, 4400, 1);
  scene.add(sunGlow);
  sunCore = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, opacity: 0.85 }));
  sunCore.scale.set(1600, 1600, 1);
  scene.add(sunCore);
  // 太阳射线层：叠在盘面之外，模拟 Bloom 放射光芒
  const raysTex = makeSunRaysTexture();
  sunRays = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: raysTex, transparent: true, depthWrite: false, fog: false, opacity: 0.0, blending: 2 })
  );
  sunRays.scale.set(5200, 5200, 1);
  scene.add(sunRays);

  // 月亮复用同一套精灵管线，换冷色贴图与更小的尺度
  const moonTex = makeMoonTexture();
  moonHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: halo, transparent: true, depthWrite: false, fog: false, opacity: 0.22, color: 0x9fc0ff })
  );
  moonHalo.scale.set(9500, 9500, 1);
  scene.add(moonHalo);
  moonGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: moonTex, transparent: true, depthWrite: false, fog: false, opacity: 0.4 })
  );
  moonGlow.scale.set(4000, 4000, 1);
  scene.add(moonGlow);
  moonCore = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTex, transparent: true, depthWrite: false, fog: false, opacity: 0.9 }));
  moonCore.scale.set(1500, 1500, 1);
  scene.add(moonCore);
}

// 水面太阳反光带（参考实拍海面）
function makeSunPathTexture() {
  const c = makeCanvas(256, 1024);
  const g = c.getContext('2d');
  g.clearRect(0, 0, 256, 1024);
  // 纵向：画布顶部（对应远处/太阳一侧）最亮，向船体一侧渐隐
  // 暖金反光：整体比原白色更暖、更暗，避免形成刺眼的白光柱
  const v = g.createLinearGradient(0, 0, 0, 1024);
  v.addColorStop(0, 'rgba(255,238,190,0)');
  v.addColorStop(0.12, 'rgba(255,232,178,.6)');
  v.addColorStop(0.36, 'rgba(255,222,158,.42)');
  v.addColorStop(0.64, 'rgba(250,214,150,.22)');
  v.addColorStop(0.9, 'rgba(240,206,146,.08)');
  v.addColorStop(1, 'rgba(235,202,140,0)');
  g.fillStyle = v;
  g.fillRect(0, 0, 256, 1024);
  // 中部提亮（太阳正下方最亮）
  const core = g.createRadialGradient(128, 60, 6, 128, 60, 210);
  core.addColorStop(0, 'rgba(255,246,216,.5)');
  core.addColorStop(0.4, 'rgba(255,236,184,.2)');
  core.addColorStop(1, 'rgba(255,228,170,0)');
  g.fillStyle = core;
  g.fillRect(0, 0, 256, 1024);
  // 横向平滑羽化：左右两端完全溶解，避免出现直边光柱
  g.globalCompositeOperation = 'destination-in';
  const h = g.createLinearGradient(0, 0, 256, 0);
  h.addColorStop(0, 'rgba(0,0,0,0)');
  h.addColorStop(0.14, 'rgba(0,0,0,.14)');
  h.addColorStop(0.3, 'rgba(0,0,0,.5)');
  h.addColorStop(0.42, 'rgba(0,0,0,.85)');
  h.addColorStop(0.5, 'rgba(0,0,0,1)');
  h.addColorStop(0.58, 'rgba(0,0,0,.85)');
  h.addColorStop(0.7, 'rgba(0,0,0,.5)');
  h.addColorStop(0.86, 'rgba(0,0,0,.14)');
  h.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = h;
  g.fillRect(0, 0, 256, 1024);
  // 随机打散：把反光带断裂成一段段波光，而非连续光柱
  for (let i = 0; i < 90; i += 1) {
    const x = 128 + (Math.random() - 0.5) * 190;
    const y = Math.random() * 1024;
    const r = 26 + Math.random() * 70;
    const hole = g.createRadialGradient(x, y, r * 0.1, x, y, r);
    hole.addColorStop(0, 'rgba(0,0,0,' + (0.35 + Math.random() * 0.4).toFixed(2) + ')');
    hole.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = hole;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  g.globalCompositeOperation = 'source-over';
  // 闪烁亮点
  for (let i = 0; i < 320; i += 1) {
    const x = 128 + (Math.random() - 0.5) * 210;
    const y = Math.random() * 1024;
    const p = 1 - y / 1024;
    const r = 1 + Math.random() * 3;
    g.fillStyle =
      'rgba(255,255,255,' + ((0.25 + p * 0.55) * (0.4 + Math.random() * 0.6)).toFixed(2) + ')';
    g.fillRect(x - r, y, r * 2, 1 + r * 0.5);
  }
  const tex = asLinear(new THREE.CanvasTexture(c));
  // 默认即 ClampToEdge（该精简版未导出该常量，不显式赋值）
  return tex;
}

function addSunPath() {
  sunPathTex = makeSunPathTexture();
  const mat = new THREE.MeshBasicMaterial({
    map: sunPathTex,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
    fog: false,
    blending: 2, // AdditiveBlending，叠在深蓝海面上形成高亮反光
  });
  sunPath = new THREE.Mesh(new THREE.PlaneGeometry(900, 26000), mat);
  sunPath.rotation.order = 'YXZ';
  sunPath.rotation.set(-Math.PI / 2, 0, 0);
  sunPath.position.y = 3;
  scene.add(sunPath);

  // 叠加一层高频闪烁亮点，避免反光带看起来像一束光
  sunSparkleTex = makeSparkleTexture();
  sunSparkleTex.repeat.set(2, 1);
  const smat = new THREE.MeshBasicMaterial({
    map: sunSparkleTex,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
    fog: false,
    blending: 2,
  });
  sunSparkle = new THREE.Mesh(new THREE.PlaneGeometry(900, 26000), smat);
  sunSparkle.rotation.order = 'YXZ';
  sunSparkle.rotation.set(-Math.PI / 2, 0, 0);
  sunSparkle.position.y = 4;
  scene.add(sunSparkle);
}

function makeSparkleTexture() {
  const c = makeCanvas(256, 256);
  const g = c.getContext('2d');
  g.clearRect(0, 0, 256, 256);
  // 亮点集中在贴图上部（对应远处/太阳一侧），近船处不出现大块白斑
  for (let i = 0; i < 260; i += 1) {
    const x = Math.random() * 256;
    const y = Math.random() * 170;
    const r = 1 + Math.random() * 2.2;
    const fade = 1 - y / 190;
    g.fillStyle = 'rgba(255,255,255,' + (0.18 + Math.random() * 0.72) * fade + ')';
    g.fillRect(x - r, y, r * 2, 1 + r * 0.6);
  }
  const tex = asLinear(new THREE.CanvasTexture(c));
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makePuffTexture() {
  const c = makeCanvas(128, 128);
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grd.addColorStop(0, 'rgba(255,255,255,.95)');
  grd.addColorStop(0.5, 'rgba(235,250,250,.55)');
  grd.addColorStop(1, 'rgba(230,248,248,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  return asLinear(new THREE.CanvasTexture(c));
}

function initPuffs() {
  puffTex = makePuffTexture();
  puffs = [];
  for (let i = 0; i < 44; i += 1) {
    const sp = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: puffTex, transparent: true, opacity: 0, depthWrite: false })
    );
    sp.visible = false;
    scene.add(sp);
    puffs.push({ sp, age: 0, life: 1.4, base: 120, grow: 300, op: 0.3 });
  }
}

function spawnPuff(x, z, base, grow, life, op) {
  if (!puffs) return;
  for (let i = 0; i < puffs.length; i += 1) {
    const p = puffs[i];
    if (p.age > 0) continue;
    p.age = 0.001;
    p.life = life;
    p.base = base;
    p.grow = grow;
    p.op = op;
    p.sp.visible = true;
    p.sp.position.set(x, 2.5, z);
    p.sp.scale.set(base, base * 0.55, 1);
    p.sp.material.opacity = op;
    return;
  }
}

function updatePuffs(dt) {
  if (!puffs) return;
  for (let i = 0; i < puffs.length; i += 1) {
    const p = puffs[i];
    if (p.age <= 0) continue;
    p.age += dt;
    if (p.age >= p.life) {
      p.age = 0;
      p.sp.visible = false;
      continue;
    }
    const t = p.age / p.life;
    p.sp.material.opacity = p.op * (1 - t);
    const s = p.base + p.grow * t;
    p.sp.scale.set(s, s * 0.55, 1);
  }
}

function makeWakeTexture() {
  const c = makeCanvas(128, 256);
  const g = c.getContext('2d');
  const v = g.createLinearGradient(0, 0, 0, 256);
  v.addColorStop(0, 'rgba(235,250,248,.38)');
  v.addColorStop(0.35, 'rgba(220,245,242,.18)');
  v.addColorStop(1, 'rgba(220,245,242,0)');
  g.fillStyle = v;
  g.fillRect(0, 0, 128, 256);
  g.globalCompositeOperation = 'destination-in';
  const h = g.createLinearGradient(0, 0, 128, 0);
  h.addColorStop(0, 'rgba(0,0,0,0)');
  h.addColorStop(0.5, 'rgba(0,0,0,1)');
  h.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = h;
  g.fillRect(0, 0, 128, 256);
  g.globalCompositeOperation = 'source-over';
  return asLinear(new THREE.CanvasTexture(c));
}

function makeLabel(text, color, scale) {
  const c = makeCanvas(256, 96);
  const g = c.getContext('2d');
  g.clearRect(0, 0, 256, 96);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'bold 50px sans-serif';
  g.fillStyle = 'rgba(0,0,0,.45)';
  g.fillText(text, 130, 52);
  g.fillStyle = color;
  g.fillText(text, 126, 48);
  const tex = asLinear(new THREE.CanvasTexture(c));
  // 标签画布是 256×96（非 2 的幂）：关掉 mipmap 并把 minFilter 设为 LinearFilter，
  // 否则 WebGL 会为每个标签打印一条 "Texture is not power of two" 告警。
  // 1006 = THREE.LinearFilter（精简版未导出该常量）
  try {
    tex.generateMipmaps = false;
    tex.minFilter = 1006;
  } catch (e) {}
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(scale, scale * 0.375, 1);
  return sp;
}

function makeFogTexture() {
  const c = makeCanvas(256, 256);
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(128, 128, 12, 128, 128, 126);
  grd.addColorStop(0, 'rgba(200,232,224,.55)');
  grd.addColorStop(0.55, 'rgba(150,192,186,.20)');
  grd.addColorStop(1, 'rgba(150,192,186,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  return asLinear(new THREE.CanvasTexture(c));
}

const ISLAND_URL = 'http://tpckzedd4.hn-bkt.clouddn.com/island_low.glb';

let islandGeo = null;
let islandBaseTex = null;
let islandNormalTex = null;
let islandRoot = null;
let worldData = null;
let shallowTex = null;
let foamTex = null;
let foamList = [];
let waveT = 0;

function makeShallowTexture() {
  const c = makeCanvas(256, 256);
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(128, 128, 30, 128, 128, 127);
  grd.addColorStop(0, 'rgba(110,232,222,.62)');
  grd.addColorStop(0.5, 'rgba(70,206,205,.4)');
  grd.addColorStop(0.78, 'rgba(92,220,216,.2)');
  grd.addColorStop(1, 'rgba(120,230,225,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  return asLinear(new THREE.CanvasTexture(c));
}

function makeFoamTexture() {
  const c = makeCanvas(256, 256);
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(128, 128, 92, 128, 128, 127);
  grd.addColorStop(0, 'rgba(255,255,255,0)');
  grd.addColorStop(0.42, 'rgba(255,255,255,.62)');
  grd.addColorStop(0.68, 'rgba(255,255,255,.26)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 48; i += 1) {
    const a = (i / 48) * Math.PI * 2;
    const r = 104 + Math.sin(i * 2.7) * 12;
    const x = 128 + Math.cos(a) * r;
    const y = 128 + Math.sin(a) * r;
    g.fillStyle = 'rgba(255,255,255,' + (0.18 + (i % 4) * 0.08) + ')';
    g.beginPath();
    g.arc(x, y, 2 + (i % 3), 0, Math.PI * 2);
    g.fill();
  }
  return asLinear(new THREE.CanvasTexture(c));
}

function addShoreWater(p, radius) {
  if (!shallowTex) shallowTex = makeShallowTexture();
  if (!foamTex) foamTex = makeFoamTexture();
  const size = radius * 1.75;
  const shallow = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshBasicMaterial({ map: shallowTex, transparent: true, depthWrite: false, opacity: 0.55 })
  );
  shallow.rotation.x = -Math.PI / 2;
  shallow.position.set(p.x * SCALE, 0.7, p.y * SCALE);
  islandRoot.add(shallow);

  const foam = new THREE.Mesh(
    new THREE.PlaneGeometry(size * 1.03, size * 1.03),
    new THREE.MeshBasicMaterial({ map: foamTex, transparent: true, depthWrite: false, opacity: 0.18 })
  );
  foam.rotation.x = -Math.PI / 2;
  foam.position.set(p.x * SCALE, 1.5, p.y * SCALE);
  islandRoot.add(foam);
  foamList.push({ mesh: foam, phase: p.x * 0.01 });
}

function ensureIslandModel() {
  const fs = tt.getFileSystemManager();
  const dir = tt.env && tt.env.USER_DATA_PATH ? tt.env.USER_DATA_PATH : '';
  const cache = dir + '/boatsea_island_low.glb';
  try {
    const buf = fs.readFileSync(cache);
    if (buf && buf.byteLength > 1000 && buildIsland(buf)) {
      rebuildIslands();
      return;
    }
  } catch (e) {}
  tt.downloadFile({
    url: ISLAND_URL,
    success: (res) => {
      try {
        const buf = fs.readFileSync(res.tempFilePath);
        if (!buildIsland(buf)) return;
        try {
          fs.writeFileSync(cache, buf);
        } catch (e2) {}
        rebuildIslands();
      } catch (e) {
        console.log('[boat-sea] island glb fail ' + (e && e.message ? e.message : e));
      }
    },
    fail: (e) => console.log('[boat-sea] island dl fail ' + (e && e.errMsg ? e.errMsg : '')),
  });
}

function rebuildIslands() {
  if (!islandRoot || !worldData) return;
  while (islandRoot.children.length) islandRoot.remove(islandRoot.children[0]);
  foamList = [];
  for (let i = 0; i < worldData.ports.length; i += 1) addIsland(worldData, worldData.ports[i]);
  addMist(worldData);
}

function buildIsland(buf) {
  const parsed = readGLB(buf);
  if (!parsed) return false;
  const json = parsed.json;
  const binStart = parsed.binStart;
  const fs = tt.getFileSystemManager();
  const prim = json.meshes[0].primitives[0];

  const srcPos = readFloatAccessor(buf, json, binStart, prim.attributes.POSITION);
  const srcNor =
    prim.attributes.NORMAL !== undefined ? readFloatAccessor(buf, json, binStart, prim.attributes.NORMAL) : null;
  const srcUv =
    prim.attributes.TEXCOORD_0 !== undefined ? readFloatAccessor(buf, json, binStart, prim.attributes.TEXCOORD_0) : null;
  const indices = readIndexAccessor(buf, json, binStart, prim.indices);

  let mnx = 1e9;
  let mxx = -1e9;
  let mny = 1e9;
  let mnz = 1e9;
  let mxz = -1e9;
  for (let i = 0; i < srcPos.length; i += 3) {
    if (srcPos[i] < mnx) mnx = srcPos[i];
    if (srcPos[i] > mxx) mxx = srcPos[i];
    if (srcPos[i + 1] < mny) mny = srcPos[i + 1];
    if (srcPos[i + 2] < mnz) mnz = srcPos[i + 2];
    if (srcPos[i + 2] > mxz) mxz = srcPos[i + 2];
  }
  const cx = (mnx + mxx) / 2;
  const cz = (mnz + mxz) / 2;

  const total = indices.length;
  const positions = new Float32Array(total * 3);
  const normals = srcNor ? new Float32Array(total * 3) : null;
  const uvs = srcUv ? new Float32Array(total * 2) : null;
  for (let i = 0; i < total; i += 1) {
    const v = indices[i];
    positions[i * 3] = srcPos[v * 3] - cx;
    positions[i * 3 + 1] = srcPos[v * 3 + 1] - mny;
    positions[i * 3 + 2] = srcPos[v * 3 + 2] - cz;
    if (normals) {
      normals[i * 3] = srcNor[v * 3];
      normals[i * 3 + 1] = srcNor[v * 3 + 1];
      normals[i * 3 + 2] = srcNor[v * 3 + 2];
    }
    if (uvs) {
      uvs[i * 2] = srcUv[v * 2];
      uvs[i * 2 + 1] = srcUv[v * 2 + 1];
    }
  }

  const geo = new THREE.BoxGeometry(1, 1, 1);
  const BufferAttr = geo.attributes.position.constructor;
  if (geo.clearGroups) geo.clearGroups();
  geo.setIndex(null);
  geo.setAttribute('position', new BufferAttr(positions, 3));
  if (normals) geo.setAttribute('normal', new BufferAttr(normals, 3));
  if (uvs) geo.setAttribute('uv', new BufferAttr(uvs, 2));

  const matDef = (json.materials && json.materials[prim.material]) || {};
  const pbr = matDef.pbrMetallicRoughness || {};
  islandBaseTex = ghostTexture(buf, json, binStart, pbr.baseColorTexture ? pbr.baseColorTexture.index : -1, fs, 'island_base');
  islandNormalTex = ghostTexture(buf, json, binStart, matDef.normalTexture ? matDef.normalTexture.index : -1, fs, 'island_normal');
  islandGeo = geo;
  console.log('[boat-sea] island glb ok tris=' + json.accessors[prim.indices].count / 3);
  return true;
}

function addExploreIsle(p) {
  // 探索小岛：简化礁石+沙丘模型，不用大岛屿 GLB
  const half = Math.max(60, p.r * SCALE * 0.35);
  const g = new THREE.Group();
  const rock = new THREE.Mesh(
    new THREE.DodecahedronGeometry(half, 0),
    new THREE.MeshPhongMaterial({ color: 0x6b7a6a, shininess: 5, specular: 0x1a2a2a })
  );
  rock.position.y = half * 0.4;
  rock.scale.y = 0.7;
  rock.rotation.set(p.x * 0.003, p.y * 0.002, p.x * 0.001);
  g.add(rock);
  // 少量沙丘
  const sand = new THREE.Mesh(
    new THREE.CylinderGeometry(half * 1.4, half * 1.5, half * 0.3, 12),
    new THREE.MeshPhongMaterial({ color: 0xc9b184, shininess: 4 })
  );
  sand.position.y = half * 0.15;
  g.add(sand);
  // 标签
  const label = makeLabel(p.name, '#c9b489', 300);
  label.position.set(0, half * 1.8, 0);
  g.add(label);
  g.position.set(p.x * SCALE, 0, p.y * SCALE);
  islandRoot.add(g);
}

function addIsland(world, p) {
  const half = Math.max(300, p.r * SCALE * 0.45);
  if (islandGeo) {
    const s = (half * 2) / 1.125;
    const mat = new THREE.MeshPhongMaterial({
      map: islandBaseTex,
      normalMap: islandNormalTex,
      shininess: 8,
      specular: 0x2a3b44,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(islandGeo, mat);
    mesh.scale.setScalar(s);
    mesh.rotation.y = (p.x * 0.011 + p.y * 0.006) % (Math.PI * 2);
    const g = new THREE.Group();
    g.add(mesh);
    const label = makeLabel(p.name, '#f4e7ca', 500);
    label.position.set(0, 0.267 * s + 150, 0);
    g.add(label);
    g.position.set(p.x * SCALE, 0, p.y * SCALE);
    islandRoot.add(g);
    addShoreWater(p, half * 1.9);
    return;
  }
  const g = new THREE.Group();
  const r = half;
  const sand = new THREE.Mesh(
    new THREE.CylinderGeometry(r, r * 1.08, 70, 28),
    new THREE.MeshPhongMaterial({ color: 0xc9b184 })
  );
  sand.position.y = 22;
  g.add(sand);

  const grass = new THREE.Mesh(
    new THREE.CylinderGeometry(r * 0.86, r * 0.92, 26, 28),
    new THREE.MeshPhongMaterial({ color: 0x6f9463 })
  );
  grass.position.y = 68;
  g.add(grass);

  const dot = new THREE.Mesh(
    new THREE.CylinderGeometry(30, 30, 14, 16),
    new THREE.MeshPhongMaterial({ color: 0x8b3a32, emissive: 0x2a0e0c })
  );
  dot.position.y = 90;
  g.add(dot);

  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(4, 4, 120, 6),
    new THREE.MeshPhongMaterial({ color: 0x3b2a18 })
  );
  pole.position.set(0, 158, 0);
  g.add(pole);

  const lamp = new THREE.Mesh(new THREE.SphereGeometry(15, 10, 10), new THREE.MeshBasicMaterial({ color: 0xffd27a }));
  lamp.position.set(0, 222, 0);
  g.add(lamp);

  const label = makeLabel(p.name, '#f4e7ca', 500);
  label.position.set(0, 400, 0);
  g.add(label);

  g.position.set(p.x * SCALE, 0, p.y * SCALE);
  islandRoot.add(g);
  addShoreWater(p, half * 1.9);
}
function addMist(world) {
  const m = world.mist;
  if (!m) return;
  const g = new THREE.Group();
  const r = Math.max(240, m.r * SCALE * 0.45);
  const base = new THREE.Group();
  const top = new THREE.Group();
  g.add(base);
  g.add(top);
  let s = 1;
  let skin = null;
  if (islandGeo) {
    s = (r * 2) / 1.125;
    const mat = new THREE.MeshPhongMaterial({
      map: islandBaseTex,
      normalMap: islandNormalTex,
      color: 0x9fb6b0,
      emissive: 0x0a2320,
      shininess: 6,
      specular: 0x1d2c33,
      side: THREE.DoubleSide,
    });
    skin = mat;
    const mesh = new THREE.Mesh(islandGeo, mat);
    mesh.scale.setScalar(s);
    g.add(mesh);
    addShoreWater(m, r * 1.7);
  } else {
    const b = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r * 1.05, 84, 24),
      new THREE.MeshPhongMaterial({ color: 0x435a57 })
    );
    b.position.y = 28;
    base.add(b);
    const t = new THREE.Mesh(
      new THREE.CylinderGeometry(r * 0.6, r * 0.7, 30, 20),
      new THREE.MeshPhongMaterial({ color: 0x5d7d75 })
    );
    t.position.y = 80;
    top.add(t);
  }

  const dot = new THREE.Mesh(new THREE.SphereGeometry(28, 12, 12), new THREE.MeshBasicMaterial({ color: 0xbfe6dc }));
  dot.position.y = islandGeo ? 0.267 * s * 0.95 : 120;
  g.add(dot);

  const fogTex = makeFogTexture();
  const fogs = [];
  const fogPos = [
    [0, 190, 0, 2600],
    [-260, 140, 140, 1900],
    [280, 160, -150, 2100],
  ];
  for (let i = 0; i < fogPos.length; i += 1) {
    const f = fogPos[i];
    const mat = new THREE.SpriteMaterial({
      map: fogTex,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      color: 0xbfe6dc,
    });
    const sp = new THREE.Sprite(mat);
    sp.position.set(f[0], f[1], f[2]);
    sp.scale.set(f[3], f[3] * 0.6, 1);
    g.add(sp);
    fogs.push({ sp, base: f[3] });
  }

  const nameY = islandGeo ? 0.267 * s + 150 : 460;
  const name = makeLabel('雾隐岛', '#eef4ee', 500);
  name.position.set(0, nameY, 0);
  g.add(name);

  const status = makeLabel('副本', '#bfe6dc', 330);
  status.position.set(0, nameY - 100, 0);
  g.add(status);

  g.position.set(m.x * SCALE, 0, m.y * SCALE);
  islandRoot.add(g);
  mist = { group: g, base, top, dot, fogs, status, rep: m.rep || 20, skin };
}

function buildShip(styleId) {
  const st = SHIP_STYLE[styleId] || SHIP_STYLE.shachuan;
  const ghost = styleId === 'ghost';
  const g = new THREE.Group();
  const mk = (color, emissive) =>
    new THREE.MeshPhongMaterial({
      color,
      shininess: ghost ? 30 : 8,
      transparent: ghost,
      opacity: ghost ? 0.78 : 1,
      emissive: emissive || (ghost ? 0x1d4a44 : 0x000000),
    });
  const wood = mk(ghost ? 0x4e7f78 : 0x7a4f2a);
  const dark = mk(ghost ? 0x3b625e : 0x4a2f18);
  const cloth = new THREE.MeshPhongMaterial({
    color: ghost ? 0xbfeee0 : 0xf1e3c2,
    side: THREE.DoubleSide,
    transparent: ghost,
    opacity: ghost ? 0.8 : 1,
    emissive: ghost ? 0x1d4a44 : 0x000000,
  });

  const hull = new THREE.Mesh(new THREE.BoxGeometry(70, 34, 150), wood);
  hull.position.y = 20;
  g.add(hull);

  const bow = new THREE.Mesh(new THREE.ConeGeometry(36, 82, 4), wood);
  bow.rotation.x = -Math.PI / 2;
  bow.position.set(0, 20, -104);
  g.add(bow);

  const deck = new THREE.Mesh(new THREE.BoxGeometry(58, 8, 128), mk(ghost ? 0x7fb3aa : 0xd8b87a));
  deck.position.y = 40;
  g.add(deck);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(40, 24, 48), dark);
  cabin.position.set(0, 54, 42);
  g.add(cabin);

  const mast1 = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.2, 205, 8), dark);
  mast1.position.set(0, 120, -28);
  g.add(mast1);
  const mast2 = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.8, 165, 8), dark);
  mast2.position.set(0, 100, 46);
  g.add(mast2);

  const sail1 = new THREE.Mesh(new THREE.PlaneGeometry(120, 140), cloth);
  sail1.position.set(0, 132, -28);
  g.add(sail1);
  const sail2 = new THREE.Mesh(new THREE.PlaneGeometry(92, 108), cloth);
  sail2.position.set(0, 108, 46);
  g.add(sail2);

  const flag = new THREE.Mesh(new THREE.PlaneGeometry(34, 20), new THREE.MeshBasicMaterial({ color: 0xb5523f, side: THREE.DoubleSide }));
  flag.position.set(20, 214, -28);
  g.add(flag);

  const wakeMat = new THREE.MeshBasicMaterial({
    map: makeWakeTexture(),
    color: ghost ? 0x9fe6dc : 0xcfeff0,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  wake = new THREE.Mesh(new THREE.PlaneGeometry(170, 430), wakeMat);
  wake.rotation.x = -Math.PI / 2;
  wake.position.set(0, 1.5, 205);
  g.add(wake);

  g.scale.set(st.scale, st.scale, st.scale);
  return g;
}

// ---------------------------------------------------------------- 幽灵船 GLB（低模）

const GHOST_URL = 'http://tpckzedd4.hn-bkt.clouddn.com/ship_ghost_low.glb';
let ghostModel = null;
let ghostTried = false;

function utf8Decode(u8) {
  let s = '';
  let i = 0;
  while (i < u8.length) {
    const c = u8[i];
    i += 1;
    if (c < 0x80) {
      s += String.fromCharCode(c);
    } else if (c < 0xe0) {
      s += String.fromCharCode(((c & 0x1f) << 6) | (u8[i] & 0x3f));
      i += 1;
    } else if (c < 0xf0) {
      s += String.fromCharCode(((c & 0x0f) << 12) | ((u8[i] & 0x3f) << 6) | (u8[i + 1] & 0x3f));
      i += 2;
    } else {
      const cp = ((c & 0x07) << 18) | ((u8[i] & 0x3f) << 12) | ((u8[i + 1] & 0x3f) << 6) | (u8[i + 2] & 0x3f);
      const n = cp - 0x10000;
      s += String.fromCharCode(0xd800 + (n >> 10), 0xdc00 + (n & 0x3ff));
      i += 3;
    }
  }
  return s;
}

function readGLB(buf) {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546c67) return null;
  let off = 12;
  let json = null;
  let binStart = 0;
  while (off + 8 <= buf.byteLength) {
    const len = dv.getUint32(off, true);
    const type = dv.getUint32(off + 4, true);
    if (type === 0x4e4f534a) {
      json = JSON.parse(utf8Decode(new Uint8Array(buf, off + 8, len)));
    } else if (type === 0x004e4942) {
      binStart = off + 8;
    }
    off += 8 + len;
  }
  return json && binStart ? { json, binStart } : null;
}

function readFloatAccessor(buf, json, binStart, idx) {
  const acc = json.accessors[idx];
  const bv = json.bufferViews[acc.bufferView];
  const comps = acc.type === 'VEC2' ? 2 : acc.type === 'VEC3' ? 3 : acc.type === 'VEC4' ? 4 : 1;
  const base = binStart + (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const stride = bv.byteStride || comps * 4;
  const out = new Float32Array(acc.count * comps);
  if (stride === comps * 4 && base % 4 === 0) {
    out.set(new Float32Array(buf, base, acc.count * comps));
  } else {
    const dv = new DataView(buf);
    for (let i = 0; i < acc.count; i += 1) {
      for (let c = 0; c < comps; c += 1) out[i * comps + c] = dv.getFloat32(base + i * stride + c * 4, true);
    }
  }
  return out;
}

function readIndexAccessor(buf, json, binStart, idx) {
  const acc = json.accessors[idx];
  const bv = json.bufferViews[acc.bufferView];
  const base = binStart + (bv.byteOffset || 0) + (acc.byteOffset || 0);
  if (acc.componentType === 5125) {
    const out = new Uint32Array(acc.count);
    out.set(new Uint32Array(buf, base, acc.count));
    return out;
  }
  if (acc.componentType === 5123) {
    const out = new Uint16Array(acc.count);
    out.set(new Uint16Array(buf, base, acc.count));
    return out;
  }
  return new Uint8Array(buf, base, acc.count);
}

function ghostTexture(buf, json, binStart, texIndex, fs, name) {
  if (texIndex === undefined || texIndex < 0) return null;
  const img = json.images[json.textures[texIndex].source];
  if (!img || img.bufferView === undefined) return null;
  const bv = json.bufferViews[img.bufferView];
  const bytes = new Uint8Array(buf, binStart + (bv.byteOffset || 0), bv.byteLength);
  const dir = tt.env && tt.env.USER_DATA_PATH ? tt.env.USER_DATA_PATH : '';
  const file = dir + '/boatsea_ghost_' + name + '.jpg';
  fs.writeFileSync(file, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const c = makeCanvas(1024, 1024);
  const texture = asLinear(new THREE.CanvasTexture(c));
  texture.flipY = false;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  const image = tt.createImage();
  image.onload = () => {
    const g = c.getContext('2d');
    g.drawImage(image, 0, 0, 1024, 1024);
    // 图片是加载后才画到画布上的，创建时无法烘焙，这里画完再烘焙成线性
    bakeLinear(c);
    texture.needsUpdate = true;
  };
  image.onerror = () => console.log('[boat-sea] ghost tex fail ' + name);
  image.src = file;
  return texture;
}

function buildGhostModel(buf) {
  const parsed = readGLB(buf);
  if (!parsed) return false;
  const json = parsed.json;
  const binStart = parsed.binStart;
  const fs = tt.getFileSystemManager();
  const prim = json.meshes[0].primitives[0];

  // 精简版 three 未导出 BufferGeometry/BufferAttribute，用 BoxGeometry 实例取得构造器
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const BufferAttr = geo.attributes.position.constructor;
  if (geo.clearGroups) geo.clearGroups();
  geo.setIndex(null);

  // 展开为无索引几何，避免 WebGL1 对 Uint32 索引的兼容问题
  const srcPos = readFloatAccessor(buf, json, binStart, prim.attributes.POSITION);
  const srcNor =
    prim.attributes.NORMAL !== undefined ? readFloatAccessor(buf, json, binStart, prim.attributes.NORMAL) : null;
  const srcUv =
    prim.attributes.TEXCOORD_0 !== undefined ? readFloatAccessor(buf, json, binStart, prim.attributes.TEXCOORD_0) : null;
  const indices = readIndexAccessor(buf, json, binStart, prim.indices);
  const total = indices.length;
  const positions = new Float32Array(total * 3);
  const normals = srcNor ? new Float32Array(total * 3) : null;
  const uvs = srcUv ? new Float32Array(total * 2) : null;
  for (let i = 0; i < total; i += 1) {
    const v = indices[i];
    positions[i * 3] = srcPos[v * 3];
    positions[i * 3 + 1] = srcPos[v * 3 + 1];
    positions[i * 3 + 2] = srcPos[v * 3 + 2];
    if (normals) {
      normals[i * 3] = srcNor[v * 3];
      normals[i * 3 + 1] = srcNor[v * 3 + 1];
      normals[i * 3 + 2] = srcNor[v * 3 + 2];
    }
    if (uvs) {
      uvs[i * 2] = srcUv[v * 2];
      uvs[i * 2 + 1] = srcUv[v * 2 + 1];
    }
  }
  geo.setAttribute('position', new BufferAttr(positions, 3));
  if (normals) geo.setAttribute('normal', new BufferAttr(normals, 3));
  if (uvs) geo.setAttribute('uv', new BufferAttr(uvs, 2));
  geo.computeBoundingBox();
  const bb = geo.boundingBox;

  const matDef = (json.materials && json.materials[prim.material]) || {};
  const pbr = matDef.pbrMetallicRoughness || {};
  const baseTex = ghostTexture(buf, json, binStart, pbr.baseColorTexture ? pbr.baseColorTexture.index : -1, fs, 'base');
  const normalTex = ghostTexture(buf, json, binStart, matDef.normalTexture ? matDef.normalTexture.index : -1, fs, 'normal');
  const mat = new THREE.MeshPhongMaterial({
    map: baseTex,
    normalMap: normalTex,
    color: 0xffffff,
    shininess: 26,
    specular: 0x5f7f8a,
    emissive: 0x0b2328,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.y = Math.PI;
  mesh.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y - 0.045, -(bb.min.z + bb.max.z) / 2);

  const body = new THREE.Group();
  body.add(mesh);
  body.scale.setScalar(190);

  const root = new THREE.Group();
  root.add(body);

  const wakeMat = new THREE.MeshBasicMaterial({
    map: makeWakeTexture(),
    color: 0x9fe6dc,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  wake = new THREE.Mesh(new THREE.PlaneGeometry(170, 430), wakeMat);
  wake.rotation.x = -Math.PI / 2;
  wake.position.set(0, 1.5, 205);
  root.add(wake);

  ghostModel = root;
  if (ready && shipStyle === 'ghost') {
    scene.remove(ship);
    ship = ghostModel;
    scene.add(ship);
  }
  console.log('[boat-sea] ghost glb ok tris=' + json.accessors[prim.indices].count / 3);
  return true;
}

function loadGhostModel() {
  if (ghostTried || ghostModel) return;
  ghostTried = true;
  const fs = tt.getFileSystemManager();
  const dir = tt.env && tt.env.USER_DATA_PATH ? tt.env.USER_DATA_PATH : '';
  const cache = dir + '/boatsea_ghost_low.glb';
  try {
    const buf = fs.readFileSync(cache);
    if (buf && buf.byteLength > 1000 && buildGhostModel(buf)) return;
  } catch (e) {}
  tt.downloadFile({
    url: GHOST_URL,
    success: (res) => {
      try {
        const buf = fs.readFileSync(res.tempFilePath);
        if (!buildGhostModel(buf)) return;
        try {
          fs.writeFileSync(cache, buf);
        } catch (e2) {}
      } catch (e) {
        console.log('[boat-sea] ghost glb load fail ' + (e && e.message ? e.message : e));
      }
    },
    fail: (e) => console.log('[boat-sea] ghost dl fail ' + (e && e.errMsg ? e.errMsg : '')),
  });
}

function init(world) {
  try {
    if (!THREE || !world || !world.ports) {
      failed = true;
      return;
    }
    canvas = makeCanvas(W3, H3);
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      preserveDrawingBuffer: true,
    });
    renderer.setPixelRatio(1);
    renderer.setSize(W3, H3, false);
    renderer.setClearColor(FOG_COLOR, 1);
    // 整体调色：ACES 电影级色调映射，收住亮部、拉开中间调对比，避免画面发灰发平
    // （精简版未导出 ACESFilmicToneMapping 常量，用数值 4；失败不影响渲染）
    try {
      renderer.toneMapping = 4;
      renderer.toneMappingExposure = 1.18;
    } catch (e0) {}

    scene = new THREE.Scene();
    scene.background = makeSkyTexture();
    // 雾只在中远处起效，保留近中景深蓝；雾色略深，避免远海被冲成大片灰白
    // （该精简版未导出 FogExp2，只能用 Fog 调参逼近指数雾效果）
    // 雾拉近起点+拉长过渡：让远海被雾吃满的区域更宽，海天交界自然过渡而非一刀切
    // 世界已扩到 45000×27000（3D 360000×216000），雾范围跟上：远港可见但带雾感
    scene.fog = new THREE.Fog(0x9ccbe4, 30000, 280000);

    camera = new THREE.PerspectiveCamera(55, W3 / H3, 10, 400000);

    hemiLight = new THREE.HemisphereLight(0xf2fbff, 0x123a55, 0.9);
    scene.add(hemiLight);
    sunLight = new THREE.DirectionalLight(0xfff6e2, 1.28);
    sunLight.position.set(2600, 5200, 1800);
    scene.add(sunLight);
    scene.add(sunLight.target);
    // 月光：夜晚提亮环境，避免 ACES 下整片死黑
    moonLight = new THREE.DirectionalLight(0xa9c4ff, 0);
    moonLight.position.set(-2600, 5200, -1800);
    scene.add(moonLight);
    scene.add(moonLight.target);

    waterTex = makeWaterTexture();
    waterNormalTex = makeWaterNormalTexture();
    // 海面跟随相机（世界无限大）：snap 大小 = 纹理 tile 大小，snap 时纹理不跳动
    // tile = OCEAN_SIZE / TILE_COUNT = 120000 / 15 = 8000 单位
    const OCEAN_SIZE = 120000;
    const TILE_COUNT = 15;
    waterTex.wrapS = waterTex.wrapT = THREE.RepeatWrapping;
    waterTex.repeat.set(TILE_COUNT, TILE_COUNT);
    waterNormalTex.wrapS = waterNormalTex.wrapT = THREE.RepeatWrapping;
    waterNormalTex.repeat.set(TILE_COUNT, TILE_COUNT);
    // 海面放大到远边全部落在相机远裁剪面之外：远海被雾吃满、与天空同色，地平线不再出现平面硬边
    const oceanGeo = new THREE.PlaneGeometry(OCEAN_SIZE, OCEAN_SIZE);
    const oceanMat = new THREE.MeshPhongMaterial({
      map: waterTex,
      normalMap: waterNormalTex,
      color: 0xffffff,
      emissive: 0x082b44,
      // 高光压到很弱并收紧：Phong 高光依赖视线方向，过强会让海面明暗随镜头滑动
      shininess: 60,
      specular: 0x16293a,
    });
    oceanMat.normalScale.x = 0.42;
    oceanMat.normalScale.y = 0.42;
    oceanMatRef = oceanMat;
    applyWaterFresnel(oceanMat);
    const ocean = new THREE.Mesh(oceanGeo, oceanMat);
    ocean.rotation.x = -Math.PI / 2;
    scene.add(ocean);
    oceanMesh = ocean;

    worldData = world;
    islandRoot = new THREE.Group();
    scene.add(islandRoot);
    chunkGroup = new THREE.Group();
    scene.add(chunkGroup);
    chunkCache.clear();
    // 大陆沿岸实体（常驻，不卸载）
    continentGroup = buildContinent();
    scene.add(continentGroup);
    for (let i = 0; i < world.ports.length; i += 1) addIsland(world, world.ports[i]);
    // 探索小岛：航线两侧零散分布，用简化礁石模型
    if (world.exploreIsles) {
      for (let i = 0; i < world.exploreIsles.length; i += 1) addExploreIsle(world.exploreIsles[i]);
    }
    addMist(world);
    addSkyDome();
    addClouds();
    addSun();
    addSunPath();
    initPuffs();
    ensureIslandModel();

    ship = buildShip(world.shipId || 'shachuan');
    shipStyle = world.shipId || 'shachuan';
    scene.add(ship);

    camPos = { x: (world.x || 0) * SCALE, z: (world.y || 0) * SCALE };
    lastWx = camPos.x;
    lastWz = camPos.z;
    ready = true;
    console.log('[boat-sea] 3d init ok');
  } catch (e) {
    fail(e);
    ready = false;
  }
}

function render(opt) {
  try {
    if (failed) return false;
    if (!ready) init(opt);
    if (!ready) return false;

    clock += Math.min(0.05, opt.dt || 0.033);
    if (oceanShader) oceanShader.uniforms.uOceanTime.value = clock;
    if (waterTex) {
      waterTex.offset.x = (clock * 0.05) % 1;
      waterTex.offset.y = (clock * 0.03) % 1;
    }
    if (waterNormalTex) {
      // 法线层与颜色层反向漂移，叠出交织的水波（速度比颜色层快，近景能明显看出流动）
      waterNormalTex.offset.x = (clock * 0.12) % 1;
      waterNormalTex.offset.y = (1 - ((clock * 0.075) % 1)) % 1;
    }
    for (let i = 0; i < foamList.length; i += 1) {
      foamList[i].mesh.material.opacity = 0.16 + 0.07 * Math.sin(clock * 1.5 + foamList[i].phase);
    }
    const sx = opt.x * SCALE;
    const sz = opt.y * SCALE;
    const style = opt.shipId || 'shachuan';

    if (style !== shipStyle) {
      scene.remove(ship);
      ship = style === 'ghost' && ghostModel ? ghostModel : buildShip(style);
      shipStyle = style;
      scene.add(ship);
    }
    if (style === 'ghost') loadGhostModel();

    ship.position.set(sx, 4 + Math.sin(clock * 2.1) * 4, sz);
    ship.rotation.y = -opt.heading - Math.PI / 2;
    ship.rotation.z = Math.sin(clock * 1.7) * 0.035;
    ship.rotation.x = Math.sin(clock * 1.3) * 0.015;

    // 航行尾迹：按位移生成泡沫，静止时尾迹淡出
    const dt = Math.min(0.05, opt.dt || 0.033);
    const moved = Math.hypot(sx - lastWx, sz - lastWz);
    const speed = moved / Math.max(0.001, dt);
    if (wake) wake.material.opacity = 0.08 + Math.min(0.16, speed * 0.00018) + Math.sin(clock * 3) * 0.03;
    wakeTimer += dt;
    if (moved > 2 && wakeTimer > 0.06) {
      wakeTimer = 0;
      const fx = Math.cos(opt.heading);
      const fz = Math.sin(opt.heading);
      const rx = -fz;
      const rz = fx;
      const sternX = sx - fx * 95;
      const sternZ = sz - fz * 95;
      spawnPuff(sternX + rx * 30, sternZ + rz * 30, 90, 210, 1.2, 0.22);
      spawnPuff(sternX - rx * 30, sternZ - rz * 30, 90, 210, 1.2, 0.22);
      if (speed > 700) {
        spawnPuff(sx + fx * 80 + rx * 26, sz + fz * 80 + rz * 26, 52, 120, 0.8, 0.18);
        spawnPuff(sx + fx * 80 - rx * 26, sz + fz * 80 - rz * 26, 52, 120, 0.8, 0.18);
      }
    }
    lastWx = sx;
    lastWz = sz;
    updatePuffs(dt);

    camPos.x += (sx - camPos.x) * 0.18;
    camPos.z += (sz - camPos.z) * 0.18;
    if (clouds) {
      clouds.position.x = camPos.x;
      clouds.position.z = camPos.z;
      clouds.rotation.y += 0.0007;
    }
    if (skyDome) {
      skyDome.position.set(camPos.x, 0, camPos.z);
    }
    if (skyAtmo) {
      skyAtmo.position.set(camPos.x, 0, camPos.z);
    }
    // 海面跟随相机：世界无限大。纹理连续跟随相机（波纹均匀，几乎无感）
    if (oceanMesh) {
      oceanMesh.position.x = camPos.x;
      oceanMesh.position.z = camPos.z;
    }
    // 区块流式：相机周围 3×3 区块常驻，远处卸载
    updateChunks(camPos.x, camPos.z);
    // 轨道相机：绕船 360°，垂直俯仰从"俯视甲板"一路抬到"视线竖直朝天"
    //   pitch 正(下滑) → 相机拉高俯视，鸟瞰甲板
    //   pitch ≈ 0     → 船尾后上方常规追船
    //   pitch 负(上滑) → 相机压低贴近海面，仰角逐渐增大
    //   pitch ≪ 0      → 相机滑到船正上方高空，视线竖直朝天(真·90°仰角，垂直看天)
    const yaw = opt.camYaw || 0;
    const pitch = Math.max(-1.4, Math.min(1.3, 0.2 + (opt.camPitch || 0))); // 向下为正(弧度)；负=仰视
    const dist = Math.min(5200, Math.max(1600, opt.dist || 2800));

    // 朝天过渡因子：pitch=-0.1 时为 0（常规），pitch=-0.9 时为 1（视线竖直朝天）
    const zenithF = smoothstep(0.1, 0.9, -pitch);

    // 常规吊杆状态
    const backBoom = dist * 0.45 * (1 - 0.35 * Math.abs(pitch));
    const camYBoom = Math.max(60, 420 + 700 * Math.max(0, pitch) + 1000 * Math.max(0, -pitch));
    const lookAheadBoom = 1500 * (1 - 0.3 * Math.abs(pitch));
    const boomTgtY = camYBoom - Math.tan(pitch) * lookAheadBoom;

    // 朝天状态：相机在船正上方高空，视线竖直朝天（视线方向 = 竖直向上）
    const backUp = 0;          // 水平偏移归零 = 船正上方
    const camYUp = 3500;       // 高空
    const lookAheadUp = 0;
    const upTgtY = camYUp + 30000; // 视线朝正上方（竖直朝天）

    // 两态平滑插值
    const back = lerpN(backBoom, backUp, zenithF);
    const camY = lerpN(camYBoom, camYUp, zenithF);
    const lookAhead = lerpN(lookAheadBoom, lookAheadUp, zenithF);
    const tgtY = lerpN(boomTgtY, upTgtY, zenithF);

    camera.position.set(
      camPos.x + Math.cos(yaw) * back,
      camY,
      camPos.z + Math.sin(yaw) * back
    );
    const tgtX = camPos.x - Math.cos(yaw) * lookAhead;
    const tgtZ = camPos.z - Math.sin(yaw) * lookAhead;
    camera.lookAt(tgtX, tgtY, tgtZ);

    // ---- 时间轴：hour 驱动太阳/月亮方位与昼夜配色，全部共用同一套真源
    const hour = typeof opt.hour === 'number' ? (((opt.hour % 24) + 24) % 24) : 12;
    const pal = skyPalette(hour);
    const v = pal.v;

    // 天空穹顶：配色变化到一定幅度才重绘，兼顾效果与性能
    const skyKey =
      Math.round(pal.dayF * 20) + '_' + Math.round(pal.warmF * 8) + '_' + Math.round(pal.moonF * 8);
    if (skyKey !== skyRedrawKey) {
      skyRedrawKey = skyKey;
      redrawSkyDome(pal);
    }

    // 大气散射天空：跟随相机、太阳方向对齐真实太阳方向，白天显示夜间隐藏
    if (skyAtmo) {
      skyAtmo.position.set(camPos.x, 0, camPos.z);
      if (skyAtmo.material && skyAtmo.material.uniforms) {
        skyAtmo.material.uniforms.sunPosition.value.set(v.sunX, Math.max(v.sunY, 0), v.sunZ);
      }
      skyAtmo.visible = (pal.dayF > 0.15);
    }

    // 雾 / 曝光 / 半球光 / 云色 / 水色 随时段插值
    if (scene.fog) scene.fog.color.setHex(pal.fog);
    try {
      renderer.toneMappingExposure = pal.exposure;
    } catch (e1) {}
    if (hemiLight) {
      hemiLight.color.setHex(pal.hemiSky);
      hemiLight.groundColor.setHex(pal.hemiGnd);
      hemiLight.intensity = pal.hemi;
    }
    if (cloudMats) {
      for (let ci = 0; ci < cloudMats.length; ci += 1) cloudMats[ci].color.setHex(pal.cloud);
    }
    if (oceanMatRef) oceanMatRef.emissive.setHex(pal.emissive);

    // 太阳/月亮位置：baseY 取相机高度，使仰角为 0 时天体正好落在海天交界的地平线上
    const sunDist = 22000;
    const baseY = camera.position.y;
    const sunX = camPos.x + v.sunX * sunDist;
    const sunY = baseY + v.sunY * sunDist;
    const sunZ = camPos.z + v.sunZ * sunDist;
    const moonX = camPos.x + v.moonX * sunDist;
    const moonY = baseY + v.moonY * sunDist;
    const moonZ = camPos.z + v.moonZ * sunDist;

    // 天体越高越接近一个亮盘、晕光越收敛；越低（日出/日落）晕光铺得越开。
    // 晕光是叠在海面上的大范围加色光斑，太阳升高时必须明显收小收弱，否则白天水面上会一直拖出反光。
    const highF = smoothstep(0.0, 0.55, Math.max(0, v.altF));
    if (sunHalo) {
      sunHalo.position.set(sunX, sunY, sunZ);
      const hs = 12000 - 7000 * highF + Math.sin(clock * 0.9) * 260;
      sunHalo.scale.set(hs, hs, 1);
      sunHalo.material.opacity = 0.3 * pal.sunVis * (1 - 0.88 * highF);
    }
    if (sunGlow) {
      sunGlow.position.set(sunX, sunY, sunZ);
      const gs = 4400 - 2600 * highF + Math.sin(clock * 1.1) * 180;
      sunGlow.scale.set(gs, gs, 1);
      sunGlow.material.opacity = 0.52 * pal.sunVis * (1 - 0.8 * highF);
    }
    if (sunCore) {
      sunCore.position.set(sunX, sunY, sunZ);
      sunCore.material.opacity = 0.88 * pal.sunVis * (1 - 0.15 * highF);
    }
    if (sunRays) {
      sunRays.position.set(sunX, sunY, sunZ);
      // 射线强度：太阳越高越明显（正午天顶 Bloom 强），日出日落低角度弱射线
      sunRays.material.opacity = 0.85 * pal.sunVis * highF;
      // 射线轻微旋转，模拟光芒缓慢晃动
      sunRays.material.rotation = clock * 0.05;
    }
    if (moonHalo) {
      moonHalo.position.set(moonX, moonY, moonZ);
      moonHalo.material.opacity = 0.22 * pal.moonF;
    }
    if (moonGlow) {
      moonGlow.position.set(moonX, moonY, moonZ);
      moonGlow.material.opacity = 0.4 * pal.moonF;
    }
    if (moonCore) {
      moonCore.position.set(moonX, moonY, moonZ);
      moonCore.material.opacity = 0.9 * pal.moonF;
    }



    // 方向光：严格跟随太阳/月亮真实方向向量（新太阳模型：正午从天顶直射，日出/日落从地平线低角度）
    // 旧逻辑写死高度 4600、只按方位角走，正午太阳在天顶时方向光却从斜侧打来，阴影/海面高光全失真
    const sunDirLen = 9000;
    if (sunLight) {
      sunLight.position.set(camPos.x + v.sunX * sunDirLen, baseY + v.sunY * sunDirLen, camPos.z + v.sunZ * sunDirLen);
      sunLight.target.position.set(camPos.x, 0, camPos.z);
      sunLight.target.updateMatrixWorld();
      sunLight.intensity = pal.sunInt;
      sunLight.color.setHex(mixHex(0xfff6e2, 0xffc286, 1 - highF));
    }
    if (moonLight) {
      moonLight.position.set(camPos.x + v.moonX * sunDirLen, baseY + v.moonY * sunDirLen, camPos.z + v.moonZ * sunDirLen);
      moonLight.target.position.set(camPos.x, 0, camPos.z);
      moonLight.target.updateMatrixWorld();
      moonLight.intensity = pal.moonInt;
    }

    // 水面反光带：按天体仰角自适应形态（新太阳模型）
    //   天体贴近地平线(日出/日落/月出/月落) → 一道长长金光柱伸向海天交界
    //   天体高悬(正午天顶 / 午夜) → 反光收拢成船边一团紧凑亮斑（头顶太阳的反光就在脚下，符合现实观感）
    // 旧逻辑用 lowF 在天体高悬时把反光带整个隐掉；新模型改为随仰角 morph 长度/宽度/距离
    const moonHigh = pal.moonF > pal.sunVis;
    const hx = Math.cos(v.az);
    const hz = Math.sin(v.az);
    const pathDirX = moonHigh ? -hx : hx;
    const pathDirZ = moonHigh ? -hz : hz;
    const elevF = Math.abs(v.altF); // 1 = 天顶高悬，0 = 地平线
    const pathYaw = Math.atan2(-pathDirX, -pathDirZ);
    // 光柱长度缩放：地平线时整幅(26000)，天顶时收成 ~3500 一团
    const bandLenF = lerpN(1.0, 3500 / 26000, elevF);
    // 光柱宽度缩放：地平线时整幅，天顶时收成窄条
    const bandWidF = lerpN(1.0, 0.4, elevF);
    // 光柱中心到船的水平距离：地平线时伸向远方 13000，天顶时收拢到船边 200
    const bandDist = lerpN(13000, 200, elevF);
    const visSrc = Math.max(pal.sunVis, pal.moonF);
    if (sunPath) {
      sunPath.rotation.set(-Math.PI / 2, pathYaw, 0);
      sunPath.scale.set(bandWidF, bandLenF, 1);
      sunPath.position.set(camPos.x + pathDirX * bandDist, 3, camPos.z + pathDirZ * bandDist);
      sunPath.material.color.setHex(pal.path);
      sunPath.material.opacity = (0.30 + 0.03 * Math.sin(clock * 1.6)) * visSrc;
    }
    if (sunSparkle) {
      sunSparkle.rotation.set(-Math.PI / 2, pathYaw, 0);
      sunSparkle.scale.set(bandWidF, bandLenF, 1);
      sunSparkle.position.set(camPos.x + pathDirX * bandDist, 4, camPos.z + pathDirZ * bandDist);
      sunSparkle.material.color.setHex(pal.path);
      sunSparkle.material.opacity = 0.42 * visSrc;
    }

    updateMist(opt.rep || 0);
    // 30fps 上限，降低模拟器/低端机压力
    const now = Date.now();
    if (now - lastPaint < 33) return true;
    lastPaint = now;
    renderer.render(scene, camera);
    return true;
  } catch (e) {
    fail(e);
    return false;
  }
}

function updateMist(rep) {
  if (!mist) return;
  const on = rep >= mist.rep;
  if (on === mistOn) return;
  mistOn = on;
  if (mist.base.material) mist.base.material.color.setHex(on ? 0x435a57 : 0x4a4e50);
  if (mist.top.material) mist.top.material.color.setHex(on ? 0x5d7d75 : 0x5a5f60);
  if (mist.skin) mist.skin.color.setHex(on ? 0x9fb6b0 : 0x85908e);
  mist.dot.material.color.setHex(on ? 0xbfe6dc : 0x9a9a9a);
  for (let i = 0; i < mist.fogs.length; i += 1) {
    mist.fogs[i].sp.material.color.setHex(on ? 0xbfe6dc : 0x9aa0a0);
  }
  mist.group.remove(mist.status);
  mist.status = makeLabel(on ? '副本' : '声望20', on ? '#bfe6dc' : '#d8b98a', 330);
  mist.status.position.set(0, 360, 0);
  mist.group.add(mist.status);
}

function getCanvas() {
  return canvas;
}

function isAvailable() {
  return !failed && !!THREE;
}

module.exports = { render, getCanvas, isAvailable };
