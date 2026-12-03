'use strict';

/**
 * 纵横四海 · 抖音小游戏
 * 范围：航行 / 港口买卖 / 海战 / 雾隐岛副本 / 主线 Q01-Q16 / 存档 / P0 数值
 * Q17 远洋航线在下一阶段接入。
 */

// ---------------------------------------------------------------- 画布与适配

const sys = tt.getSystemInfoSync();
const canvas = tt.createCanvas();
const ctx = canvas.getContext('2d');
// 按物理像素渲染，避免文字/图片被系统放缩变糊
const DPR = Math.max(1, Math.min(3, sys.pixelRatio || 1));
const DW = 1920; // 横屏设计分辨率
const DH = 1080;
// 世界（地图）坐标系横版 45000×27000，与 3D 世界按 SCALE=8 对应
const MAP_W = 45000;
const MAP_H = 27000;
let scale = 1;
let ox = 0;
let oy = 0;

canvas.width = Math.round(sys.windowWidth * DPR);
canvas.height = Math.round(sys.windowHeight * DPR);
scale = Math.min(canvas.width / DW, canvas.height / DH);
ox = (canvas.width - DW * scale) / 2;
oy = (canvas.height - DH * scale) / 2;

// ---------------------------------------------------------------- 配置

const CFG = {
  economy: {
    privateSensitivity: 0.004,
    privateClamp: 0.4,
    globalSensitivity: 0.001,
    globalClamp: 0.3,
    buyMarkup: 0.05,
    sellDiscount: 0.05,
    npcBuyMax: 1.2,
    npcSellMin: 0.5,
    maxTradeQty: 15,
  },
  dock: {
    repairPerPoint: 2.5,
    waterUnitPrice: 2,
    waterBatch: 30,
    waterMax: 100,
    crewCap: 60,
  },
  map: {
    teleportWater: 2,
  },
  sail: {
    speed: 40, // map/秒：大港口间约 4-5 分钟航行（参照命运方舟）
    waterStep: 600, // 地图像素/水粮；等价于原型 4800 世界像素（1 地图像素 = 8 世界像素）
    wind: { 顺风: 0.8, 无风: 1.0, 逆风: 1.3 },
    encounterStep: 8000, // 等价于原型 64000 世界像素（空间放大后遇敌间隔同步拉远）
    encounterRate: 0.35,
  },
  battle: {
    maxRounds: 5,
    moraleDiv: 3,
    durFactor: 0.9,
    incomingDurFactor: 0.7,
    skillMult: 1.5,
    playerMorale: 100,
    damagePerSailor: 2.2,
    skillLevel: 2,
    turnFactor: 0.6,
    dodgeFactor: 0.4,
  },
};

const GOODS = {
  porcelain: { name: '瓷器', icon: 'goods_porcelain', weight: 2 },
  silk: { name: '丝绸', icon: 'goods_silk', weight: 1 },
  tea: { name: '茶叶', icon: 'goods_tea', weight: 1 },
  spice: { name: '香料', icon: 'goods_spice', weight: 1 },
  spirit: { name: '烈酒', icon: 'goods_spirit', weight: 2 },
  gem: { name: '宝石', icon: 'goods_gem', weight: 0.5 },
  freshFish: { name: '鲜鱼', icon: 'goods_fresh_fish', weight: 0.5 },
};

const PORTS = {
  quanzhou: {
    name: '旧港',
    prices: { porcelain: 100, silk: 140, tea: 60, spice: 85, spirit: 50, freshFish: 28 },
  },
  ningbo: {
    name: '云帆城',
    prices: { porcelain: 115, tea: 50, silk: 150, spice: 100, freshFish: 30 },
  },
  guangzhou: {
    name: '南舶城',
    prices: { porcelain: 90, tea: 75, silk: 120, spice: 80, freshFish: 28, spirit: 55 },
  },
  yuegang: {
    name: '月汀港',
    prices: { porcelain: 82, tea: 70, silk: 132, spirit: 46, freshFish: 26 },
  },
  meizhou: {
    name: '螺湾',
    prices: { porcelain: 114, tea: 58, silk: 146, spirit: 58, freshFish: 20 },
  },
  penghu: {
    name: '中流屿',
    prices: { porcelain: 108, tea: 54, silk: 138, spice: 92, freshFish: 25 },
  },
  ryukyu: {
    name: '琉光城',
    prices: { porcelain: 130, tea: 45, silk: 165, spice: 70, gem: 600 },
  },
};

// 港口分布（参照命运方舟：大港口锚点 + 主航线 + 外海小岛）
// r 分档：160=大港口 100=中港口 80=小港口
// lon/lat = 真实经纬度（仅用于世界地图底图对齐）；x/y 为 3D 世界坐标（不动）
const MAP_PORTS = [
  { id: 'ningbo', x: 30000, y: 3000, r: 160, lon: 121.5, lat: 29.9 },   // 大港口（宁波）
  { id: 'quanzhou', x: 21000, y: 12000, r: 160, lon: 118.6, lat: 24.9 }, // 大港口（泉州）
  { id: 'guangzhou', x: 11000, y: 19000, r: 160, lon: 113.3, lat: 23.1 }, // 大港口（广州）
  { id: 'meizhou', x: 25000, y: 8000, r: 100, lon: 119.1, lat: 25.1 },   // 中港口（湄洲岛）
  { id: 'yuegang', x: 17000, y: 16000, r: 100, lon: 118.1, lat: 24.4 },   // 中港口（月港）
  { id: 'penghu', x: 24000, y: 17000, r: 80, lon: 119.6, lat: 23.6 },    // 小港口（澎湖）
  { id: 'ryukyu', x: 40000, y: 9000, r: 80, lon: 127.7, lat: 26.3 },     // 小港口（琉球那霸）
];

// 探索小岛：零散分布在主航线两侧（lon/lat 为海上位置）
const EXPLORE_ISLES = [
  { id: 'reef1', name: '暗礁群', x: 28000, y: 12000, lon: 123.5, lat: 25.5 },
  { id: 'reef2', name: '无名礁', x: 26000, y: 16000, lon: 122.5, lat: 23.0 },
  { id: 'reef3', name: '浮木滩', x: 16000, y: 13000, lon: 116.0, lat: 25.5 },
  { id: 'reef4', name: '礁石屿', x: 15000, y: 15000, lon: 116.5, lat: 24.0 },
];

// 是否已探访过该港口（用于海图详情）
function portVisited(pid) {
  return !!(state.visits && state.visits[pid]);
}

// 港口货物角色：buy 价低宜买入、sell 价高宜卖出、only 仅此港有售、mid 常规
function portGoods(pid) {
  const prices = PORTS[pid].prices;
  const gids = Object.keys(prices);
  const out = [];
  for (let i = 0; i < gids.length; i += 1) {
    const gid = gids[i];
    let sum = 0;
    let n = 0;
    const all = Object.keys(PORTS);
    for (let k = 0; k < all.length; k += 1) {
      const v = PORTS[all[k]].prices[gid];
      if (typeof v === 'number') {
        sum += v;
        n += 1;
      }
    }
    const price = prices[gid];
    const avg = n > 1 ? sum / n : 0;
    let role = 'mid';
    if (n <= 1) role = 'only';
    else if (price <= avg * 0.95) role = 'buy';
    else if (price >= avg * 1.05) role = 'sell';
    out.push({ gid: gid, name: GOODS[gid].name, price: price, role: role });
  }
  out.sort((a, b) => a.price - b.price);
  return out;
}

function goodsTag(g) {
  if (g.role === 'buy') return { label: '买入', color: '#9fd08c' };
  if (g.role === 'sell') return { label: '卖出', color: '#e08a72' };
  if (g.role === 'only') return { label: '特产', color: '#f2cf83' };
  return { label: '常规', color: 'rgba(201,180,137,.7)' };
}

const SHIPS = {
  shachuan: {
    name: '沙船',
    role: '商船 · 均衡',
    icon: 'ship_merchant',
    cap: 34,
    maxDur: 100,
    waterRate: 0.8,
    buyDiscount: 0.05,
    cannon: 1.0,
    board: 1.0,
    ability: { id: 'tailwind', name: '顺风', desc: '航行水粮消耗 -20%，买入价 -5%' },
    price: 0,
    rep: 0,
  },
  kuaixie: {
    name: '快蟹船',
    role: '快船 · 机动',
    icon: 'ship_merchant',
    cap: 18,
    maxDur: 80,
    waterRate: 1.0,
    buyDiscount: 0,
    cannon: 0.9,
    board: 0.85,
    ability: { id: 'gale', name: '疾风', desc: '转向时额外减伤 15%' },
    price: 1400,
    rep: 10,
  },
  fuchuan: {
    name: '福船',
    role: '战船 · 火力',
    icon: 'ship_pirate',
    cap: 24,
    maxDur: 130,
    waterRate: 1.0,
    buyDiscount: 0,
    cannon: 1.25,
    board: 1.0,
    ability: { id: 'salvo', name: '舷侧齐射', desc: '首个炮击回合伤害 ×1.5，接舷减伤 10%' },
    price: 1800,
    rep: 20,
  },
  louchuan: {
    name: '楼船',
    role: '重船 · 防御',
    icon: 'ship_pirate',
    cap: 40,
    maxDur: 170,
    waterRate: 1.1,
    buyDiscount: 0,
    cannon: 1.1,
    board: 1.3,
    ability: { id: 'iron', name: '铁壁', desc: '每场首次受伤 -30%，接舷伤害 +30%' },
    price: 3200,
    rep: 40,
  },
  ghost: {
    name: '幽灵船',
    role: '特殊 · 雾战',
    icon: 'ship_ghost',
    cap: 28,
    maxDur: 110,
    waterRate: 1.0,
    buyDiscount: 0,
    cannon: 1.15,
    board: 1.15,
    ability: { id: 'mist', name: '迷雾', desc: '开战敌方士气 -15，首回合免疫一次伤害' },
    price: 0,
    rep: 0,
  },
};

const SAILOR_TYPES = {
  gunner: { name: '炮手', icon: 'char_gunner', cost: 60 },
  boarder: { name: '接舷兵', icon: 'char_boarder', cost: 45 },
  rigger: { name: '操帆手', icon: 'char_rigger', cost: 40 },
};

// ---------------------------------------------------------------- 主线

const QUESTS = [
  {
    id: 'Q01',
    chapter: '序章',
    name: '领牌出海',
    goal: '在港口领取通行牌',
    story: '市舶司小吏把通行牌塞进你手里：「牌子拿好，近岸先跑，别往雾里去。」',
    doneText: '小吏把通行牌塞给你：「先在近岸跑熟，别急着往雾里去。」',
    reward: { gold: 100, water: 20 },
    check: (s) => s.quest.stats.portVisits >= 1,
  },
  {
    id: 'Q02',
    chapter: '序章',
    name: '首笔生意',
    goal: '在任意港口买入 1 件货物',
    story: '买入价已含 5% 加价，先看清行情再下手。',
    doneText: '你买下了第一件货。买入价里已经含了 5% 加价。',
    reward: { gold: 50, rep: 2 },
    progress: (s) => `买入 ${Math.min(s.quest.stats.buys, 1)}/1`,
    check: (s) => s.quest.stats.buys >= 1,
  },
  {
    id: 'Q03',
    chapter: '序章',
    name: '第一桶金',
    goal: '完成 1 次盈利卖出',
    story: '港口商人：「低买高卖，你算开了窍。」',
    doneText: '这一趟赚了。低买高卖，你算开了窍。',
    reward: { gold: 100, rep: 3 },
    progress: (s) => `盈利卖出 ${Math.min(s.quest.stats.profitSells, 1)}/1`,
    check: (s) => s.quest.stats.profitSells >= 1,
  },
  {
    id: 'Q04',
    chapter: '序章',
    name: '看懂行情',
    goal: '卖出后再查看该港该货的收购价',
    story: '你刚卖过的货，这里收购价已经变低了——这就是信息差。',
    doneText: '你亲眼看到：自己卖出的货，收购价被压低了。',
    reward: { gold: 50 },
    progress: (s) => `回看 ${Math.min(s.quest.stats.priceChecks, 1)}/1`,
    check: (s) => s.quest.stats.priceChecks >= 1,
  },
  {
    id: 'Q05',
    chapter: '序章',
    name: '招兵买马',
    goal: '招募至少 1 名水手',
    story: '每日要付薪水，付不起全员掉士气。',
    doneText: '新水手上了船。记住：每天都要付薪水。',
    reward: { gold: 80 },
    progress: (s) => `招募 ${Math.min(s.quest.stats.hires, 1)}/1`,
    check: (s) => s.quest.stats.hires >= 1,
  },
  {
    id: 'Q06',
    chapter: '第一幕',
    name: '攒下船钱',
    goal: '现金达到 1400 金',
    story: '码头船工：「钱够了就挑条船，快蟹轻快、福船能打。」',
    doneText: '船工拍了拍你的肩：「钱够了，去挑条船吧。」',
    reward: { rep: 5 },
    progress: (s) => `现金 ${s.gold}/1400`,
    check: (s) => s.gold >= 1400,
  },
  {
    id: 'Q07',
    chapter: '第一幕',
    name: '选船出海',
    goal: '购入快蟹船或福船',
    story: '船型能力首次弹出说明卡：快蟹走机动，福船走火力。',
    doneText: '你有了第二条船。旧船留在船坞，按用途换乘。',
    reward: { rep: 5 },
    check: (s) => s.ownedShips.indexOf('kuaixie') >= 0 || s.ownedShips.indexOf('fuchuan') >= 0,
  },
  {
    id: 'Q08',
    chapter: '第一幕',
    name: '商道初见',
    goal: '累计完成 3 次卖出',
    story: '海商联盟：「讲信义的人，商道才走得远。」',
    doneText: '三个来回跑下来，商道对你不再陌生。',
    reward: { gold: 200, rep: 5 },
    progress: (s) => `卖出 ${Math.min(s.quest.stats.sells, 3)}/3`,
    check: (s) => s.quest.stats.sells >= 3,
  },
  {
    id: 'Q09',
    chapter: '第一幕',
    name: '第一次遭遇',
    goal: '打赢 1 场海战',
    story: '炮击克接舷，接舷克转向，转向克炮击——三选一暗选。',
    doneText: '你第一次靠三角克制赢下海战。',
    reward: { gold: 200, rep: 3 },
    progress: (s) => `胜场 ${Math.min(s.quest.stats.wins, 1)}/1`,
    check: (s) => s.quest.stats.wins >= 1,
  },
  {
    id: 'Q10',
    chapter: '第二幕',
    name: '声望立名',
    goal: '声望达到 20，开启雾隐岛',
    story: '老船长：「雾里有古船，也有活人别碰的东西。」',
    doneText: '你的名号传到了雾区，海图右下的雾隐岛已可进入。',
    reward: { rep: 5 },
    progress: (s) => `声望 ${s.rep}/20`,
    check: (s) => s.rep >= 20,
  },
  {
    id: 'Q11',
    chapter: '第二幕',
    name: '雾中抉择',
    goal: '通关雾隐岛副本 1 次',
    story: '副本记忆开始记录你的选择。',
    doneText: '雾隐岛记住了你这次的选择。',
    reward: { gold: 300, rep: 5 },
    progress: (s) => `通关 ${Math.min(s.quest.stats.dungeonClears, 1)}/1`,
    check: (s) => s.quest.stats.dungeonClears >= 1,
  },
  {
    id: 'Q12',
    chapter: '第二幕',
    name: '铁壁换装',
    goal: '购入楼船',
    story: '船坞：「楼船慢，但挨揍是真扛。」',
    doneText: '楼船入坞。正面换血，你现在有了底气。',
    reward: { rep: 8 },
    check: (s) => s.ownedShips.indexOf('louchuan') >= 0,
  },
  {
    id: 'Q13',
    chapter: '第二幕',
    name: '三探迷雾',
    goal: '雾隐岛副本通关 3 次',
    story: '为招募义侠船长铺垫：他看的是你在雾里的选择。',
    doneText: '三探迷雾，你在雾区已经有了名字。',
    reward: { gold: 400, rep: 5 },
    progress: (s) => `通关 ${Math.min(s.quest.stats.dungeonClears, 3)}/3`,
    check: (s) => s.quest.stats.dungeonClears >= 3,
  },
  {
    id: 'Q14',
    chapter: '第三幕',
    name: '幽灵传闻',
    goal: '击败幽灵船',
    story: '它不是怪物，是百年前失踪的官船。',
    doneText: '幽灵船沉入雾中。你隐约觉得，它还在等一个归航的理由。',
    reward: { gold: 300, rep: 10 },
    progress: (s) => `击败 ${Math.min(s.quest.stats.ghostWins, 1)}/1`,
    check: (s) => s.quest.stats.ghostWins >= 1,
  },
  {
    id: 'Q15',
    chapter: '第三幕',
    name: '幽灵归航',
    goal: '获得幽灵船',
    story: '维修费 +50%，但雾里再没有船敢拦你。',
    doneText: '幽灵船挂上了你的旗。雾中古船，终于有了归处。',
    reward: { rep: 10 },
    check: (s) => s.ownedShips.indexOf('ghost') >= 0,
  },
  {
    id: 'Q16',
    chapter: '第三幕',
    name: '义侠来投',
    goal: '声望 ≥ 50 且雾隐岛通关 3 次',
    story: '义侠船长：「你在雾里没趁乱下手，我跟你走。」',
    doneText: '义侠船长登船，你的船队多了一面旗。',
    reward: { rep: 10 },
    progress: (s) => `声望 ${s.rep}/50 · 通关 ${Math.min(s.quest.stats.dungeonClears, 3)}/3`,
    check: (s) => s.rep >= 50 && s.quest.stats.dungeonClears >= 3,
  },
  {
    id: 'Q17',
    chapter: '终幕',
    name: '远洋扬帆',
    goal: '远洋航线将在下一阶段开放',
    story: '黑帆盟在远洋航线上盯着高价值货。',
    doneText: '',
    reward: {},
    locked: true,
    check: () => false,
  },
];

// ---------------------------------------------------------------- 海战与副本配置

// 三角克制：炮击 → 接舷 → 转向 → 炮击
const BEATS = { cannon: 'board', board: 'turn', turn: 'cannon' };
const TACTIC_LABEL = { cannon: '炮击', board: '接舷', turn: '转向' };

// 雾隐岛：节点式分支，选项带即时效果或进入战斗
const DUNGEON = {
  start: {
    text: '浓雾中，前方亮起一盏昏黄的灯，像是有人住在礁石后面。',
    options: [
      { label: '靠近灯光', hint: '水粮 -2，也许有货', effects: { water: -2 }, next: 'wreck' },
      { label: '绕开雾区', hint: '水粮 -5，稳妥离开', effects: { water: -5 }, next: 'end' },
      { label: '下锚等待', hint: '水粮 -3，静观其变', effects: { water: -3 }, next: 'song' },
    ],
  },
  wreck: {
    text: '一艘搁浅的商船横在礁石间，甲板上散落着货箱，船尾有人影晃动。',
    options: [
      { label: '搜刮货箱', hint: '金币 +180 · 声望 -5', effects: { gold: 180, rep: -5 }, next: 'end' },
      { label: '先救人', hint: '金币 -50 · 声望 +5', effects: { gold: -50, rep: 5 }, next: 'rescued' },
      { label: '掉头离开', hint: '水粮 -2', effects: { water: -2 }, next: 'end' },
    ],
  },
  rescued: {
    text: '被救起的老商人咳嗽着递给你半张海图，说前面有条只有他知道的暗流。',
    options: [
      { label: '收下海图', hint: '金币 +80 · 声望 +2', effects: { gold: 80, rep: 2 }, next: 'end' },
      { label: '分文不取', hint: '声望 +8', effects: { rep: 8 }, next: 'end' },
    ],
  },
  song: {
    text: '雾里传来断断续续的歌声。海面下，一艘半透明的古船正缓缓升起。',
    options: [
      { label: '循声而去', hint: '进入战斗 · 幽灵船', battle: 'ghost' },
      { label: '立即返航', hint: '水粮 -2，离开这里', effects: { water: -2 }, next: 'end' },
    ],
  },
  end: {
    text: '雾渐渐散去，海图上的线条重新清晰起来。',
    options: [{ label: '返回海图', hint: '结束本次探索', next: null }],
  },
};

// 海图右下的雾隐岛，声望 20 解锁
const MIST_ISLE = { id: 'mist_isle', name: '雾隐岛', x: 38000, y: 15000, r: 110, rep: 20, lon: 130.0, lat: 21.0 };

// ---------------------------------------------------------------- 状态与存档

const SAVE_KEY = 'boat_sea_mini_v1';

function defaultState() {
  return {
    version: 1,
    screen: 'splash',
    view3d: true,
    miniAlpha: 0,
    miniAlphaSet: false,
    gold: 500,
    water: 60,
    rep: 0,
    shipId: 'shachuan',
    ownedShips: ['shachuan'],
    cap: 34,
    dur: 100,
    maxDur: 100,
    cargo: {},
    cargoCost: {},
    freshFishAt: null,
    privateNet: {},
    globalOff: {},
    sailors: { gunner: 6, boarder: 6, rigger: 6 },
    portId: 'quanzhou',
    visits: {},
    pos: { x: 13500, y: 18500 }, // 广州旁（广州坐标 11000,19000）
    heading: -Math.PI / 4, // 朝东北（泉州方向）
    day: 1,
    hour: 8.5, // 航行时间轴 0-24，随航程推进；开局清晨
    wind: '无风',
    windAcc: 0,
    waterAcc: 0,
    battleAcc: 0,
    visitedDungeon: false,
    quest: {
      idx: 0,
      done: {},
      guide: true,
      stats: {
        portVisits: 0,
        buys: 0,
        sells: 0,
        profitSells: 0,
        hires: 0,
        priceChecks: 0,
        wins: 0,
        ghostWins: 0,
        dungeonClears: 0,
        soldKeys: {},
        lastSoldKey: null,
      },
    },
    overlay: null,
    toast: null,
    touch: { active: false, x: 0, y: 0, id: null },
    autoSail: { active: false, x: 0, y: 0, target: null },
  };
}

let hasSave = false;
try {
  hasSave = !!tt.getStorageSync(SAVE_KEY);
} catch (e) {
  hasSave = false;
}

function loadState() {
  try {
    const raw = tt.getStorageSync(SAVE_KEY);
    if (!raw) return null;
    const s = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!s || s.version !== 1) return null;
    const d = defaultState();
    const merged = Object.assign(d, s, {
      cargo: s.cargo || {},
      cargoCost: s.cargoCost || {},
      visits: s.visits || {},
      privateNet: s.privateNet || {},
      globalOff: s.globalOff || {},
      sailors: Object.assign(d.sailors, s.sailors || {}),
      quest: Object.assign({}, d.quest, s.quest || {}, {
        done: (s.quest && s.quest.done) || {},
        stats: Object.assign({}, d.quest.stats, (s.quest && s.quest.stats) || {}, {
          soldKeys: (s.quest && s.quest.stats && s.quest.stats.soldKeys) || {},
        }),
      }),
    });
    merged.screen = 'splash';
    merged.overlay = null;
    merged.toast = null;
    merged.touch = { active: false, x: 0, y: 0, id: null };
    merged.autoSail = { active: false, x: 0, y: 0, target: null };
    merged.view3d = true;
    merged.miniAlphaSet = !!merged.miniAlphaSet;
    // 未手动调整过时，初始保持最透明
    merged.miniAlpha = clamp(
      0,
      1,
      merged.miniAlphaSet && typeof merged.miniAlpha === 'number' ? merged.miniAlpha : 0
    );
    merged.windAcc = 0;
    merged.waterAcc = 0;
    merged.battleAcc = 0;
    return merged;
  } catch (e) {
    return null;
  }
}

let state = hasSave ? loadState() : null;
if (!state) state = defaultState();
state.screen = 'splash';

function saveState() {
  try {
    tt.setStorageSync(SAVE_KEY, JSON.stringify(state));
  } catch (e) {
    // 忽略存储失败
  }
}

// ---------------------------------------------------------------- 基础工具

const clamp = (min, max, v) => Math.max(min, Math.min(max, v));
const nowMs = () => Date.now();

function currentShip() {
  return SHIPS[state.shipId] || SHIPS.shachuan;
}

function cargoCount() {
  return Object.keys(state.cargo).reduce((n, gid) => n + (state.cargo[gid] || 0), 0);
}

function cargoWeight() {
  return Object.keys(state.cargo).reduce(
    (n, gid) => n + (state.cargo[gid] || 0) * (GOODS[gid] ? GOODS[gid].weight : 1),
    0
  );
}

function totalSailors() {
  return (
    (state.sailors.gunner || 0) + (state.sailors.boarder || 0) + (state.sailors.rigger || 0)
  );
}

function toast(text) {
  state.toast = { text, until: nowMs() + 1800 };
}

function currentQuest() {
  return QUESTS[state.quest.idx] || null;
}

// ---------------------------------------------------------------- 价格与交易

const FISH_DECAY_MS = 5 * 60 * 1000;

function freshFishFactor() {
  if (!(state.cargo.freshFish > 0) || !state.freshFishAt) return 1;
  const steps = Math.floor((nowMs() - state.freshFishAt) / FISH_DECAY_MS);
  return clamp(0, 1, 1 - steps * 0.1);
}

function priceFor(portId, gid, qty, side) {
  const base = PORTS[portId].prices[gid];
  if (base === undefined) return { base: 0, buy: 0, sell: 0, fish: 1 };
  const key = portId + ':' + gid;
  const net = state.privateNet[key] || 0;
  const q = Math.max(0, Number(qty) || 0);
  const effNet = net + (side === 'sell' ? q / 2 : side === 'buy' ? -q / 2 : 0);
  const priv = clamp(
    -CFG.economy.privateClamp,
    CFG.economy.privateClamp,
    -effNet * CFG.economy.privateSensitivity
  );
  const glob = clamp(
    -CFG.economy.globalClamp,
    CFG.economy.globalClamp,
    state.globalOff[key] || 0
  );
  const rawBuy = base * (1 + priv + glob) * (1 + CFG.economy.buyMarkup);
  const rawSell = base * (1 + priv + glob) * (1 - CFG.economy.sellDiscount);
  const fish = gid === 'freshFish' ? freshFishFactor() : 1;
  return {
    base,
    fish,
    buy: Math.round(
      Math.min(rawBuy, base * CFG.economy.npcBuyMax) * (1 - (currentShip().buyDiscount || 0))
    ),
    sell: Math.round(Math.max(rawSell, base * CFG.economy.npcSellMin) * fish),
  };
}

function tradeLimits(gid) {
  const pid = state.portId;
  const owned = state.cargo[gid] || 0;
  const free = state.cap - cargoCount();
  const maxQty = CFG.economy.maxTradeQty;
  const pr = priceFor(pid, gid, 0, null);
  let maxBuy = Math.max(
    0,
    Math.min(free, maxQty, Math.floor(state.gold / Math.max(1, pr.buy)))
  );
  for (let i = 0; i < 4; i += 1) {
    const p = priceFor(pid, gid, maxBuy, 'buy').buy;
    maxBuy = Math.max(
      0,
      Math.min(free, maxQty, Math.floor(state.gold / Math.max(1, p)))
    );
  }
  const canSell = gid !== 'freshFish' || freshFishFactor() > 0;
  return {
    pr,
    owned,
    free,
    maxBuy,
    maxSell: canSell ? Math.min(owned, maxQty) : 0,
  };
}

function bumpMarket(pid, gid, signedQty) {
  const key = pid + ':' + gid;
  state.privateNet[key] = (state.privateNet[key] || 0) + signedQty;
  state.globalOff[key] = clamp(
    -CFG.economy.globalClamp,
    CFG.economy.globalClamp,
    (state.globalOff[key] || 0) - signedQty * CFG.economy.globalSensitivity
  );
}

function openTrade(gid) {
  const prices = PORTS[state.portId].prices;
  if (!prices[gid]) gid = Object.keys(prices)[0];
  state.overlay = { type: 'trade', gid, qty: 1 };
  const key = state.portId + ':' + gid;
  if (state.quest.stats.soldKeys[key]) {
    state.quest.stats.priceChecks += 1;
    saveState();
    questTick();
  }
}

function doTrade(kind) {
  const o = state.overlay;
  if (!o || o.type !== 'trade') return;
  const gid = o.gid;
  const pid = state.portId;
  const lim = tradeLimits(gid);
  const q = o.qty;

  if (kind === 'buy') {
    if (q > lim.maxBuy) {
      toast(lim.maxBuy === 0 ? '金币或舱位不足' : '数量超出上限');
      return;
    }
    const pr = priceFor(pid, gid, q, 'buy');
    const cost = pr.buy * q;
    if (state.gold < cost) {
      toast('金币不足');
      return;
    }
    state.gold -= cost;
    state.cargo[gid] = (state.cargo[gid] || 0) + q;
    state.cargoCost[gid] = (state.cargoCost[gid] || 0) + cost;
    if (gid === 'freshFish') state.freshFishAt = nowMs();
    state.quest.stats.buys += 1;
    bumpMarket(pid, gid, -q);
  } else {
    if (q > lim.maxSell) {
      toast(gid === 'freshFish' && freshFishFactor() <= 0 ? '鲜鱼已腐坏，无法卖出' : '可卖数量不足');
      return;
    }
    const pr = priceFor(pid, gid, q, 'sell');
    const held = state.cargo[gid] || 0;
    const costTotal = state.cargoCost[gid] || 0;
    const avgCost = held > 0 ? costTotal / held : pr.sell;
    const profit = pr.sell * q - avgCost * q;
    state.gold += pr.sell * q;
    state.cargo[gid] -= q;
    state.cargoCost[gid] = Math.max(0, costTotal - avgCost * q);
    if (state.cargo[gid] <= 0) {
      delete state.cargo[gid];
      delete state.cargoCost[gid];
      if (gid === 'freshFish') state.freshFishAt = null;
    }
    state.quest.stats.sells += 1;
    state.quest.stats.soldKeys[pid + ':' + gid] = true;
    state.quest.stats.lastSoldKey = pid + ':' + gid;
    if (profit > 0) state.quest.stats.profitSells += 1;
    bumpMarket(pid, gid, q);
  }

  o.qty = 1;
  saveState();
  console.log('[boat-sea] trade', kind, gid, q, state.gold);
  toast(kind === 'buy' ? '买入成功' : '卖出成功');
  questTick();
}

// ---------------------------------------------------------------- 主线逻辑

function questRewardText(reward) {
  const r = reward || {};
  const parts = [];
  if (r.gold) parts.push('金币 +' + r.gold);
  if (r.water) parts.push('水粮 +' + r.water);
  if (r.rep) parts.push('声望 +' + r.rep);
  return parts.length ? parts.join(' · ') : '无';
}

function grantReward(reward) {
  const r = reward || {};
  if (r.gold) state.gold += r.gold;
  if (r.water) state.water = clamp(0, CFG.dock.waterMax, state.water + r.water);
  if (r.rep) state.rep = clamp(-100, 100, state.rep + r.rep);
}

let questBusy = false;

function questTick() {
  if (questBusy) return;
  let last = null;
  for (let guard = 0; guard < QUESTS.length; guard += 1) {
    const q = QUESTS[state.quest.idx];
    if (!q || q.locked || state.quest.done[q.id] || !q.check(state)) break;
    questBusy = true;
    grantReward(q.reward);
    state.quest.done[q.id] = true;
    state.quest.idx += 1;
    questBusy = false;
    last = q;
  }
  if (!last) return;
  saveState();
  console.log('[boat-sea] quest', last.id, state.quest.idx);
  toast('主线完成：' + last.name);
  if (!state.overlay) {
    state.overlay = {
      type: 'result',
      title: '主线完成 · ' + last.name,
      text: last.doneText || last.story,
      reward: questRewardText(last.reward),
    };
  }
}

// ---------------------------------------------------------------- 港口与航行

function enterPort(id) {
  const mp = MAP_PORTS.find((p) => p.id === id) || MAP_PORTS[0];
  state.portId = mp.id;
  state.screen = 'port';
  state.overlay = null;
  state.visits = state.visits || {};
  state.visits[mp.id] = true;
  state.pos = { x: mp.x + mp.r * 0.6, y: mp.y + mp.r * 0.45 };
  resetInputs();
  state.quest.stats.portVisits += 1;
  saveState();
  console.log('[boat-sea] enterPort', mp.id);
  questTick();
}

function departPort() {
  state.screen = 'explore';
  state.overlay = null;
  resetInputs();
  snapCameraBehind();
  saveState();
}

function nearestMapPort() {
  let best = null;
  let bd = Infinity;
  for (let i = 0; i < MAP_PORTS.length; i += 1) {
    const p = MAP_PORTS[i];
    const d = Math.hypot(p.x - state.pos.x, p.y - state.pos.y);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return { port: best, dist: bd };
}

// 海图上的可停靠点：港口 + 雾隐岛
function nearestMapMark() {
  const np = nearestMapPort();
  const best = { id: np.port.id, dist: np.dist, r: np.port.r };
  const md = Math.hypot(MIST_ISLE.x - state.pos.x, MIST_ISLE.y - state.pos.y);
  if (md < best.dist) {
    best.id = MIST_ISLE.id;
    best.dist = md;
    best.r = MIST_ISLE.r;
  }
  return best;
}

function rollWind() {
  const r = Math.random();
  state.wind = r < 0.35 ? '顺风' : r < 0.75 ? '无风' : '逆风';
  state.windAcc = 0;
}

function loseCargoPart(ratio) {
  Object.keys(state.cargo).forEach((gid) => {
    const q = state.cargo[gid];
    if (q <= 0) return;
    const keep = Math.floor(q * (1 - ratio));
    const cost = state.cargoCost[gid] || 0;
    if (keep <= 0) {
      delete state.cargo[gid];
      delete state.cargoCost[gid];
    } else {
      state.cargo[gid] = keep;
      state.cargoCost[gid] = cost * (keep / q);
    }
  });
  if (!state.cargo.freshFish) state.freshFishAt = null;
}

function forceReturn() {
  loseCargoPart(0.5);
  state.water = 20;
  const np = nearestMapPort();
  enterPort(np.port.id);
  state.overlay = {
    type: 'result',
    title: '水粮耗尽',
    text: '损失一半货物，被拖回' + PORTS[np.port.id].name + '。下次出海前记得补给。',
    reward: '',
  };
}

// 摇杆与环视输入状态（模块级，不参与存档）
const joy = { id: null, active: false, cx: 240, cy: 830, r: 150, dx: 0, dy: 0 };
const camCtl = { id: null, active: false, lastX: 0, lastY: 0, yaw: 0, pitch: 0 };
let camDist = 2800;
const pinch = { active: false, idA: null, idB: null, ax: 0, ay: 0, bx: 0, by: 0, startDist: 0, startCam: 0 };

// 推进一小段并结算水粮 / 遭遇；返回 true 表示本帧应中断（回港或进战斗）
function sailProgress(step) {
  state.waterAcc += step;
  // 航行推进时间轴：约 6000 地图像素走完一个昼夜循环（纯视觉，不影响玩法数值）
  state.hour = (state.hour || 0) + step * (24 / 6000);
  while (state.hour >= 24) state.hour -= 24;
  const load = clamp(0, 1, cargoWeight() / state.cap);
  const windFactor = CFG.sail.wind[state.wind] || 1;
  const waterStep =
    CFG.sail.waterStep / (currentShip().waterRate || 1) / windFactor / (1 + load * 0.3);
  while (state.waterAcc >= waterStep) {
    state.waterAcc -= waterStep;
    state.water -= 1;
    state.day += 1;
    saveState();
    if (state.water <= 0) {
      state.water = 0;
      forceReturn();
      return true;
    }
  }

  // 每约 1500 地图像素有 35% 概率遭遇海盗船
  state.battleAcc += step;
  if (state.battleAcc >= CFG.sail.encounterStep) {
    state.battleAcc = 0;
    if (Math.random() < CFG.sail.encounterRate) {
      state.touch.active = false;
      joy.active = false;
      joy.id = null;
      saveState();
      startBattle({
        enemyName: '海盗船',
        enemyId: 'pirate',
        reason: '海盗船从侧面逼近',
        returnTo: 'explore',
      });
      return true;
    }
  }
  return false;
}

function updateExplore(dt) {
  state.windAcc += dt;
  if (state.windAcc >= 20) rollWind();

  // 左摇杆：相对镜头方向航行，船头平滑转向摇杆指向
  if (joy.active) {
    const mag = Math.min(1, Math.hypot(joy.dx, joy.dy));
    if (mag > 0.12) {
      const a = camCtl.yaw;
      const wx = -Math.cos(a) * -joy.dy + Math.sin(a) * joy.dx;
      const wy = -Math.sin(a) * -joy.dy - Math.cos(a) * joy.dx;
      const target = Math.atan2(wy, wx);
      let diff = target - state.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      state.heading += diff * Math.min(1, 9 * dt);
      const step = CFG.sail.speed * mag * dt;
      state.pos.x = clamp(70, MAP_W - 70, state.pos.x + Math.cos(state.heading) * step);
      state.pos.y = clamp(300, MAP_H - 120, state.pos.y + Math.sin(state.heading) * step);
      if (sailProgress(step)) return;
    }
  }

  // 2D 兜底：点选海面 / 港口自动驶向
  if (state.touch.active) {
    const dx = state.touch.x - state.pos.x;
    const dy = state.touch.y - state.pos.y;
    const d = Math.hypot(dx, dy);
    if (d > 6) {
      const step = Math.min(d, CFG.sail.speed * dt);
      state.pos.x = clamp(70, MAP_W - 70, state.pos.x + (dx / d) * step);
      state.pos.y = clamp(300, MAP_H - 120, state.pos.y + (dy / d) * step);
      state.heading = Math.atan2(dy, dx);
      if (sailProgress(step)) return;
    } else if (!state.nearPort) {
      state.touch.active = false;
    }
  }

  // 引导“去完成”自动航行：手动接管则取消
  if (state.autoSail && state.autoSail.active) {
    if (joy.active || state.touch.active) {
      state.autoSail.active = false;
    } else {
      const ax = state.autoSail.x - state.pos.x;
      const ay = state.autoSail.y - state.pos.y;
      const ad = Math.hypot(ax, ay);
      if (ad > 8) {
        const step = Math.min(ad, CFG.sail.speed * dt);
        state.pos.x = clamp(70, MAP_W - 70, state.pos.x + (ax / ad) * step);
        state.pos.y = clamp(300, MAP_H - 120, state.pos.y + (ay / ad) * step);
        state.heading = Math.atan2(ay, ax);
        if (sailProgress(step)) state.autoSail.active = false;
      } else {
        const target = state.autoSail.target;
        state.autoSail.active = false;
        onAutoSailArrive(target);
      }
    }
  }

  const near = nearestMapMark();
  state.nearPort = near.dist <= near.r * 0.62 ? near.id : null;
}

// ---------------------------------------------------------------- 船坞与招募

function repairShip() {
  const missing = Math.round(state.maxDur - state.dur);
  if (missing <= 0) {
    toast('船体完好');
    return;
  }
  const cost = Math.round(missing * CFG.dock.repairPerPoint);
  if (state.gold < cost) {
    toast('金币不足');
    return;
  }
  state.gold -= cost;
  state.dur = state.maxDur;
  saveState();
  toast('维修完成');
}

function resupplyWater() {
  const amount = Math.min(CFG.dock.waterBatch, CFG.dock.waterMax - state.water);
  if (amount <= 0) {
    toast('水粮已满');
    return;
  }
  const cost = amount * CFG.dock.waterUnitPrice;
  if (state.gold < cost) {
    toast('金币不足');
    return;
  }
  state.gold -= cost;
  state.water += amount;
  saveState();
  toast('补给 +' + amount);
}

function switchShip(id) {
  const s = SHIPS[id];
  if (!s || state.ownedShips.indexOf(id) < 0) return false;
  if (cargoCount() > s.cap) {
    toast('舱容不足：' + s.name + ' 只有 ' + s.cap + ' 舱');
    return false;
  }
  state.shipId = id;
  state.cap = s.cap;
  state.maxDur = s.maxDur;
  state.dur = Math.min(state.dur, state.maxDur);
  saveState();
  toast('已换乘' + s.name);
  return true;
}

function buyShip(id) {
  const s = SHIPS[id];
  if (!s) return;
  if (state.ownedShips.indexOf(id) >= 0) {
    switchShip(id);
    return;
  }
  if (id === 'ghost') {
    toast('幽灵船只能从雾隐岛获得');
    return;
  }
  if (state.rep < s.rep) {
    toast('声望不足（需 ' + s.rep + '）');
    return;
  }
  if (state.gold < s.price) {
    toast('金币不足');
    return;
  }
  state.gold -= s.price;
  state.ownedShips.push(id);
  if (cargoCount() <= s.cap) switchShip(id);
  else toast('已购入，卸货后可换乘');
  saveState();
  questTick();
}

function hire(type) {
  const t = SAILOR_TYPES[type];
  if (!t) return;
  if (totalSailors() >= CFG.dock.crewCap) {
    toast('船员已满');
    return;
  }
  if (state.gold < t.cost) {
    toast('金币不足');
    return;
  }
  state.gold -= t.cost;
  state.sailors[type] = (state.sailors[type] || 0) + 1;
  state.quest.stats.hires += 1;
  saveState();
  toast('已雇佣' + t.name);
  questTick();
}

function firstCargoGid() {
  const list = Object.keys(state.cargo).filter((gid) => (state.cargo[gid] || 0) > 0);
  return list[0] || 'tea';
}

// 主线“去完成”引导目标：港口 / 雾隐岛 / 离港航行 / 仅提示
const QUEST_TARGETS = {
  Q02: { kind: 'port', id: 'yuegang', name: '月汀港' },
  Q03: { kind: 'port', id: 'quanzhou', name: '旧港' },
  Q04: { kind: 'port', id: 'quanzhou', name: '旧港' },
  Q05: { kind: 'port', id: 'quanzhou', name: '旧港' },
  Q06: { kind: 'port', id: 'quanzhou', name: '旧港' },
  Q07: { kind: 'port', id: 'quanzhou', name: '旧港' },
  Q08: { kind: 'port', id: 'quanzhou', name: '旧港' },
  Q09: { kind: 'sail' },
  Q10: { kind: 'info' },
  Q11: { kind: 'isle', id: 'mist_isle', name: '雾隐岛' },
  Q12: { kind: 'port', id: 'quanzhou', name: '旧港' },
  Q13: { kind: 'isle', id: 'mist_isle', name: '雾隐岛' },
  Q14: { kind: 'isle', id: 'mist_isle', name: '雾隐岛' },
  Q15: { kind: 'isle', id: 'mist_isle', name: '雾隐岛' },
  Q16: { kind: 'isle', id: 'mist_isle', name: '雾隐岛' },
};

// 到达交互点后唤出的交互内容
function doGuideArrive(q) {
  if (q.id === 'Q02') openTrade('tea');
  else if (q.id === 'Q03' || q.id === 'Q08') openTrade(firstCargoGid());
  else if (q.id === 'Q04') {
    const key = state.quest.stats.lastSoldKey;
    openTrade(key ? key.split(':')[1] : 'tea');
  } else if (q.id === 'Q05') state.overlay = { type: 'recruit' };
  else if (q.id === 'Q06' || q.id === 'Q07' || q.id === 'Q12')
    state.overlay = { type: 'dock' };
  else if (q.id === 'Q09') {
    if (state.screen === 'port') departPort();
    toast('离港航行，留意侧面逼近的海盗船');
  } else if (q.id === 'Q10') {
    toast('声望达到 20 后，海图右下雾区可进入');
  } else if (q.id === 'Q11' || q.id === 'Q13' || q.id === 'Q14' || q.id === 'Q15' || q.id === 'Q16') {
    enterDungeon();
  }
}

function isAtGuideTarget(t) {
  if (t.kind === 'port') return state.screen === 'port' && state.portId === t.id;
  if (t.kind === 'isle') return MistNear();
  return false;
}

function guideAction() {
  const q = currentQuest();
  if (!q || q.locked) return;
  const t = QUEST_TARGETS[q.id];
  if (!t || t.kind === 'info' || t.kind === 'sail') {
    doGuideArrive(q);
    return;
  }
  if (isAtGuideTarget(t)) {
    doGuideArrive(q);
    return;
  }
  state.overlay = { type: 'guideConfirm', qid: q.id };
}

function startGuideSail(qid) {
  const q = QUESTS.find((x) => x.id === qid);
  const t = QUEST_TARGETS[qid];
  if (!q || !t) {
    state.overlay = null;
    return;
  }
  state.overlay = null;
  releaseJoy();
  state.touch.active = false;
  state.touch.id = null;
  if (state.screen === 'port') departPort();
  if (t.kind === 'port') {
    const mp = MAP_PORTS.find((p) => p.id === t.id);
    state.autoSail = { active: true, x: mp.x, y: mp.y, target: 'port:' + t.id };
    toast('自动航行前往 ' + t.name);
  } else if (t.kind === 'isle') {
    state.autoSail = { active: true, x: MIST_ISLE.x, y: MIST_ISLE.y, target: 'isle:' + MIST_ISLE.id };
    toast('自动航行前往 ' + t.name);
  }
}

function onAutoSailArrive(target) {
  const q = currentQuest();
  if (target.indexOf('port:') === 0) {
    const pid = target.slice(5);
    enterPort(pid);
    if (q && GUIDE_IDS.indexOf(q.id) >= 0) doGuideArrive(q);
  } else if (target.indexOf('isle:') === 0) {
    if (state.rep < MIST_ISLE.rep) {
      toast('声望不足（需 ' + MIST_ISLE.rep + '）');
      return;
    }
    enterDungeon();
  }
}

function MistNear() {
  return Math.hypot(MIST_ISLE.x - state.pos.x, MIST_ISLE.y - state.pos.y) <= MIST_ISLE.r * 0.9;
}

// ---------------------------------------------------------------- 海图与传送

// 世界地图大图（羊皮纸横版）：点港口出详情卡 + 传送
let mapSel = null;

function openWorldMap() {
  mapSel = null;
  state.overlay = { type: 'worldmap' };
  resetInputs();
}

function teleportToPort(pid) {
  if (pid === MIST_ISLE.id) {
    toast('雾隐岛需驾船前往');
    return;
  }
  if (state.screen === 'port' && pid === state.portId) {
    toast('已在该港');
    return;
  }
  const cost = CFG.map.teleportWater;
  if (state.water < cost) {
    toast('水粮不足（需 ' + cost + '）');
    return;
  }
  state.water -= cost;
  state.overlay = null;
  enterPort(pid);
  toast('已传送至' + PORTS[pid].name + ' · 水粮 -' + cost);
  console.log('[boat-sea] teleport', pid, state.water);
}

// ---------------------------------------------------------------- 海战

let battle = null;

function startBattle(opts) {
  const o = opts || {};
  const ghost = o.enemyId === 'ghost';
  battle = {
    ghost: ghost,
    enemy: {
      name: o.enemyName || '海盗船',
      icon: ghost ? 'ship_ghost' : 'ship_pirate',
      dur: ghost ? 80 : 70,
      maxDur: ghost ? 80 : 70,
      morale: 100,
      sailors: ghost ? { gunner: 7, boarder: 7, rigger: 7 } : { gunner: 6, boarder: 5, rigger: 5 },
    },
    round: 1,
    playerMorale: CFG.battle.playerMorale,
    log: o.reason || '敌船逼近，准备接战。',
    busy: false,
    over: false,
    skillArmed: false,
    skillUsed: false,
    playerDodge: false,
    guardUsed: false,
    mistUsed: false,
    lastPlayerChoice: null,
    turnLockRound: 0,
    onWin: o.onWin || null,
    returnTo: o.returnTo || 'explore',
  };
  const ab = currentShip().ability;
  if (ab && ab.id === 'mist') {
    // 幽灵船开战先声夺人
    battle.enemy.morale = Math.max(0, battle.enemy.morale - 15);
  }
  state.screen = 'battle';
  state.overlay = null;
  resetInputs();
  saveState();
  console.log('[boat-sea] battle start', battle.enemy.name);
}

function useBattleSkill() {
  const b = battle;
  if (!b || b.busy || b.skillUsed || b.over) return;
  b.skillUsed = true;
  b.skillArmed = true;
  b.log = '船长喝令：集中炮火！下一次炮击伤害提升 50%。';
  saveState();
}

function aiBattleChoose(last) {
  const keys = Object.keys(BEATS);
  if (last && Math.random() < 0.35) {
    const counter = keys.find((k) => BEATS[k] === last);
    if (counter) return counter;
  }
  return keys[Math.floor(Math.random() * keys.length)];
}

function counterMult(a, b) {
  if (BEATS[a] === b) return 1.3;
  if (BEATS[b] === a) return 0.7;
  return 1;
}

function battleTacticCount(side, choice) {
  const crew = side === 'player' ? state.sailors : battle.enemy.sailors;
  if (choice === 'cannon') return crew.gunner || 0;
  if (choice === 'board') return crew.boarder || 0;
  return (crew.rigger || 0) * CFG.battle.turnFactor;
}

function battleDamage(side, choice, mult, skill) {
  let dmg =
    battleTacticCount(side, choice) *
    CFG.battle.damagePerSailor *
    CFG.battle.skillLevel *
    mult;
  if (skill) dmg *= CFG.battle.skillMult;
  if (side === 'player') {
    const sh = currentShip();
    if (choice === 'cannon') dmg *= sh.cannon || 1;
    else if (choice === 'board') dmg *= sh.board || 1;
    const ab = sh.ability;
    if (ab && ab.id === 'salvo' && choice === 'cannon' && battle.round === 1) dmg *= 1.5;
  }
  const morale = side === 'player' ? battle.playerMorale : battle.enemy.morale;
  if (morale <= 30) dmg *= 0.75;
  return Math.round(dmg);
}

function chooseBattleTactic(choice) {
  const b = battle;
  if (!b || b.busy || b.over) return;
  if (choice === 'turn' && b.round === b.turnLockRound) {
    toast('转舵受损，本回合无法转向');
    return;
  }

  b.busy = true;
  const useSkillNow = b.skillArmed && choice === 'cannon';
  if (useSkillNow) b.skillArmed = false;

  const enemyChoice = aiBattleChoose(b.lastPlayerChoice);
  const pm = counterMult(choice, enemyChoice);
  const em = counterMult(enemyChoice, choice);
  const pd = battleDamage('player', choice, pm, useSkillNow);
  let ed = battleDamage('enemy', enemyChoice, em, false);

  const sh = currentShip();
  const ab = sh.ability || {};
  let ironNow = false;
  let mistNow = false;
  if (ab.id === 'salvo' && choice === 'board') ed = Math.round(ed * 0.9);
  if (ab.id === 'gale' && choice === 'turn') ed = Math.round(ed * 0.85);
  if (ab.id === 'iron' && !b.guardUsed && ed > 0) {
    ed = Math.round(ed * 0.7);
    b.guardUsed = true;
    ironNow = true;
  }
  if (ab.id === 'mist' && b.round === 1 && !b.mistUsed && ed > 0) {
    ed = 0;
    b.mistUsed = true;
    mistNow = true;
  }
  if (b.playerDodge && enemyChoice === 'board') ed = Math.round(ed * CFG.battle.dodgeFactor);
  b.playerDodge = choice === 'turn';
  b.lastPlayerChoice = choice;

  b.enemy.dur = Math.max(0, Math.round(b.enemy.dur - pd * CFG.battle.durFactor));
  state.dur = Math.max(0, Math.round(state.dur - ed * CFG.battle.incomingDurFactor));
  b.enemy.morale = Math.max(0, b.enemy.morale - pd / CFG.battle.moraleDiv);
  b.playerMorale = Math.max(0, b.playerMorale - ed / CFG.battle.moraleDiv);
  if (useSkillNow) b.turnLockRound = b.round + 1;

  const extra = [];
  if (pm > 1) extra.push('你克制了对方');
  if (em > 1) extra.push('对方克制了你');
  if (useSkillNow) extra.push('集中炮火生效');
  if (b.playerDodge) extra.push('你调整了航向');
  if (ab.id === 'salvo' && choice === 'cannon' && b.round <= 1) extra.push('舷侧齐射');
  if (ab.id === 'salvo' && choice === 'board') extra.push('护住船舷');
  if (ab.id === 'gale' && choice === 'turn') extra.push('疾风闪避');
  if (ironNow) extra.push('铁壁挡下部分伤害');
  if (mistNow) extra.push('迷雾护体，伤害归零');
  b.log =
    '你选' +
    TACTIC_LABEL[choice] +
    '，敌方选' +
    TACTIC_LABEL[enemyChoice] +
    '。造成 ' +
    pd +
    ' 伤害，承受 ' +
    ed +
    ' 伤害' +
    (extra.length ? '（' + extra.join('，') + '）' : '') +
    '。';

  saveState();
  console.log('[boat-sea] battle round', b.round, choice, enemyChoice, pd, ed);

  setTimeout(() => {
    if (!battle) return;
    const bb = battle;
    if (bb.enemy.dur <= 0 || state.dur <= 0 || bb.round >= CFG.battle.maxRounds) {
      endBattle();
      return;
    }
    bb.round += 1;
    bb.busy = false;
  }, 1300);
}

function endBattle() {
  const b = battle;
  if (!b || b.over) return;
  b.over = true;
  b.busy = true;

  const enemyDead = b.enemy.dur <= 0;
  const playerDead = state.dur <= 0;
  const win = enemyDead ? !playerDead : !playerDead && state.dur > b.enemy.dur;

  if (win) {
    const gold = 120 + Math.floor(Math.random() * 80);
    const pool = ['porcelain', 'tea', 'spice', 'silk', 'spirit'];
    const loot = [];
    const count = 1 + Math.floor(Math.random() * 2);
    for (let i = 0; i < count; i += 1) {
      if (cargoCount() >= state.cap) break;
      const gid = pool[Math.floor(Math.random() * pool.length)];
      state.cargo[gid] = (state.cargo[gid] || 0) + 1;
      state.cargoCost[gid] = state.cargoCost[gid] || 0;
      loot.push(GOODS[gid].name);
    }
    state.gold += gold;
    state.rep = clamp(-100, 100, state.rep + 2);
    state.quest.stats.wins += 1;
    if (b.ghost) state.quest.stats.ghostWins += 1;
    b.log = '敌船失去战斗力！缴获 ' + gold + ' 金币' + (loot.length ? ' · ' + loot.join('、') : '');
    saveState();
    console.log('[boat-sea] battle win', gold);

    const onWin = b.onWin;
    const ret = b.returnTo;
    setTimeout(() => {
      if (!battle) return;
      battle = null;
      state.overlay = {
        type: 'result',
        title: '海战胜利',
        text: '缴获 ' + gold + ' 金币 · 声望 +2' + (loot.length ? ' · 缴获' + loot.join('、') : ''),
        reward: '',
        onClose: function () {
          questTick();
          if (onWin) onWin();
          else if (ret === 'explore') {
            state.screen = 'explore';
            resetInputs();
            snapCameraBehind();
            saveState();
          }
        },
      };
    }, 800);
    return;
  }

  b.log = '船体严重受损，你被迫撤离战场。';
  setTimeout(() => {
    if (!battle) return;
    battle = null;
    dungeon = null;
    loseCargoPart(0.3);
    state.dur = Math.max(1, Math.round(state.maxDur * 0.4));
    const np = nearestMapPort();
    enterPort(np.port.id);
    state.overlay = {
      type: 'result',
      title: '海战失利',
      text:
        '损失三成货物，船体耐久保留四成，被拖回' +
        PORTS[np.port.id].name +
        '。下次出海前记得维修补给。',
      reward: '',
    };
    console.log('[boat-sea] battle lose');
  }, 800);
}

// ---------------------------------------------------------------- 雾隐岛副本

let dungeon = null;

function enterDungeon() {
  if (state.rep < MIST_ISLE.rep) {
    toast('声望不足（需 ' + MIST_ISLE.rep + '）');
    return;
  }
  dungeon = { node: 'start', visited: state.visitedDungeon };
  state.visitedDungeon = true;
  state.screen = 'dungeon';
  state.overlay = null;
  resetInputs();
  saveState();
  console.log('[boat-sea] dungeon enter', dungeon.visited ? 'again' : 'first');
}

function dungeonNode(id) {
  const base = DUNGEON[id];
  if (!dungeon || !dungeon.visited) return base;
  if (id === 'start') {
    return Object.assign({}, base, {
      text: '你又来了。礁石后的人认出了你，这次没有点灯，只有几双警惕的眼睛。',
    });
  }
  if (id === 'wreck') {
    return Object.assign({}, base, {
      text: '船上的人认出了你，纷纷抄起家伙。',
      options: [
        { label: '强行搜刮', hint: '金币 +90 · 声望 -12', effects: { gold: 90, rep: -12 }, next: 'end' },
        { label: '补上歉意', hint: '金币 -80 · 声望 +6', effects: { gold: -80, rep: 6 }, next: 'rescued' },
        { label: '离开', hint: '水粮 -2', effects: { water: -2 }, next: 'end' },
      ],
    });
  }
  return base;
}

function applyDungeonEffects(fx) {
  if (!fx) return true;
  if (fx.gold) {
    if (fx.gold < 0 && state.gold < -fx.gold) {
      toast('金币不足，无法这么做');
      return false;
    }
    state.gold = Math.max(0, state.gold + fx.gold);
  }
  if (fx.water) state.water = clamp(0, CFG.dock.waterMax, state.water + fx.water);
  if (fx.rep) state.rep = clamp(-100, 100, state.rep + fx.rep);
  saveState();
  return true;
}

function dungeonOption(idx) {
  if (!dungeon) return;
  const node = dungeonNode(dungeon.node);
  const opt = node.options[idx];
  if (!opt) return;

  if (opt.effects && !applyDungeonEffects(opt.effects)) return;
  toast(opt.hint);

  if (opt.battle === 'ghost') {
    startBattle({
      enemyName: '幽灵船',
      enemyId: 'ghost',
      reason: '幽灵船从雾中缓缓升起',
      onWin: function () {
        state.gold += 300;
        state.rep = clamp(-100, 100, state.rep + 3);
        if (state.ownedShips.indexOf('ghost') < 0) state.ownedShips.push('ghost');
        if (dungeon) dungeon.node = 'end';
        state.screen = 'dungeon';
        saveState();
        console.log('[boat-sea] ghost unlocked');
        toast('幽灵船沉入雾中');
      },
    });
    return;
  }

  if (opt.next === null) {
    leaveDungeon();
    return;
  }

  dungeon.node = opt.next || 'end';
  saveState();
  console.log('[boat-sea] dungeon node', dungeon.node);
  questTick();
}

function leaveDungeon() {
  if (!dungeon) return;
  dungeon = null;
  state.quest.stats.dungeonClears += 1;
  state.screen = 'explore';
  state.overlay = null;
  resetInputs();
  snapCameraBehind();
  state.pos = { x: MIST_ISLE.x - 140, y: MIST_ISLE.y + 40 };
  state.battleAcc = 0;
  saveState();
  console.log('[boat-sea] dungeon clear', state.quest.stats.dungeonClears);
  toast('雾隐岛探索完成');
  questTick();
}

// ---------------------------------------------------------------- 图片

const IMG = {};
// 图片统一走云存储桶
const CDN = 'http://tpckzedd4.hn-bkt.clouddn.com/';
const ASSETS = {
  bg_map: CDN + 'bg_map.jpg',
  bg_port: CDN + 'bg_port.jpg',
  bg_battle: CDN + 'bg_battle.jpg',
  bg_dungeon: CDN + 'bg_dungeon.jpg',
  main_visual: CDN + 'main_visual.png',
  icon_gold: CDN + 'icon_gold.png',
  icon_water: CDN + 'icon_water_food.png',
  icon_rep: CDN + 'icon_reputation.png',
  icon_cargo: CDN + 'icon_cargo.png',
  icon_durability: CDN + 'icon_durability.png',
  icon_morale: CDN + 'icon_morale.png',
  ship_topdown: CDN + 'ship_topdown.png',
  ship_ghost: CDN + 'ship_ghost.png',
  tactic_cannon: CDN + 'tactic_cannon.png',
  tactic_board: CDN + 'tactic_board.png',
  tactic_turn: CDN + 'tactic_turn.png',
  port_marker: CDN + 'ui_port_marker.png',
  dungeon_marker: CDN + 'ui_dungeon_marker.png',
  panel: CDN + 'ui_panel.png',
};

Object.keys(GOODS).forEach((gid) => {
  ASSETS[GOODS[gid].icon] = CDN + GOODS[gid].icon + '.png';
});
Object.keys(SHIPS).forEach((sid) => {
  ASSETS[SHIPS[sid].icon] = CDN + SHIPS[sid].icon + '.png';
});
Object.keys(SAILOR_TYPES).forEach((tid) => {
  ASSETS[SAILOR_TYPES[tid].icon] = CDN + SAILOR_TYPES[tid].icon + '.png';
});

Object.keys(ASSETS).forEach((key) => {
  try {
    const im = tt.createImage();
    im.onload = () => {
      IMG[key] = im;
    };
    im.onerror = () => {};
    im.src = ASSETS[key];
  } catch (e) {
    // 缺图时由绘制层兜底
  }
});

// 世界地图底图：真实地理海岸线，优先读本地包内资源，失败回退 CDN
(function loadSeaMap() {
  const attempt = (src, onFail) => {
    try {
      const im = tt.createImage();
      im.onload = () => {
        IMG.sea_map = im;
      };
      im.onerror = () => {
        if (onFail) onFail();
      };
      im.src = src;
    } catch (e) {
      if (onFail) onFail();
    }
  };
  attempt('assets/sea-map.png', () => attempt(CDN + 'sea-map.png', null));
})();

// ---------------------------------------------------------------- 绘制工具

let buttons = [];
let hitFloor = 0;

function addHit(x, y, w, h, fn) {
  buttons.push({ x, y, w, h, fn });
}

function roundRect(x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function text(str, x, y, size, color, align, weight) {
  ctx.font =
    (weight || 'normal') +
    ' ' +
    size +
    'px "PingFang SC","Microsoft YaHei","Hiragino Sans GB",sans-serif';
  ctx.fillStyle = color;
  ctx.textAlign = align || 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(str), x, y);
}

function wrapText(str, x, y, maxW, lineH, size, color, align) {
  ctx.font = 'normal ' + size + 'px "PingFang SC","Microsoft YaHei",sans-serif';
  const chars = String(str || '').split('');
  let line = '';
  let yy = y;
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    if (ch === '\n') {
      text(line, x, yy, size, color, align);
      line = '';
      yy += lineH;
      continue;
    }
    const test = line + ch;
    if (ctx.measureText(test).width > maxW && line) {
      text(line, x, yy, size, color, align);
      line = ch;
      yy += lineH;
    } else {
      line = test;
    }
  }
  if (line) {
    text(line, x, yy, size, color, align);
    yy += lineH;
  }
  return yy;
}

function panel(x, y, w, h, alpha) {
  roundRect(x, y, w, h, 18);
  ctx.fillStyle = 'rgba(10,20,30,' + (alpha === undefined ? 0.9 : alpha) + ')';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(226,184,107,.55)';
  ctx.stroke();
}

function drawButton(x, y, w, h, labelText, fn, opts) {
  const o = opts || {};
  const disabled = !!o.disabled;
  const primary = !!o.primary;
  roundRect(x, y, w, h, 14);
  ctx.fillStyle = disabled
    ? 'rgba(55,55,55,.85)'
    : primary
    ? '#e2b86b'
    : 'rgba(16,30,42,.92)';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = disabled ? '#666' : primary ? '#f4d79a' : '#e2b86b';
  ctx.stroke();
  text(
    labelText,
    x + w / 2,
    y + h / 2,
    o.size || 30,
    disabled ? '#999' : primary ? '#2a1d10' : '#f0d9a8',
    'center',
    'bold'
  );
  if (!disabled) addHit(x, y, w, h, fn);
}

// 箭头图标（“>”）
function drawChevron(cx, cy, color, size) {
  const s = size || 10;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.45, cy - s);
  ctx.lineTo(cx + s * 0.55, cy);
  ctx.lineTo(cx - s * 0.45, cy + s);
  ctx.lineWidth = Math.max(3, s * 0.42);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.restore();
}

// 海图图标：罗盘
function iconMap(cx, cy, r, color) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(2, r * 0.14);
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.82, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx, cy - r * 0.82);
  ctx.lineTo(cx + r * 0.22, cy);
  ctx.lineTo(cx, cy + r * 0.82);
  ctx.lineTo(cx - r * 0.22, cy);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// 图标按钮：label 有值时图标 + 文字，否则纯图标
function drawIconButton(x, y, w, h, iconFn, label, fn, opts) {
  const o = opts || {};
  roundRect(x, y, w, h, o.radius == null ? 14 : o.radius);
  ctx.fillStyle = 'rgba(16,30,42,.82)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(226,184,107,.75)';
  ctx.stroke();
  const ic = '#f0d9a8';
  if (label) {
    iconFn(x + w * 0.3, y + h / 2, Math.min(h, w) * 0.28, ic);
    text(label, x + w * 0.52, y + h / 2, o.size || 30, ic, 'left', 'bold');
  } else {
    iconFn(x + w / 2, y + h / 2, Math.min(h, w) * 0.3, ic);
  }
  addHit(x, y, w, h, fn);
}

function drawImageFit(key, x, y, w, h) {
  const im = IMG[key];
  if (im && im.width) {
    ctx.drawImage(im, x, y, w, h);
  } else {
    roundRect(x, y, w, h, 10);
    ctx.fillStyle = 'rgba(226,184,107,.18)';
    ctx.fill();
  }
}

function drawCover(key) {
  const im = IMG[key];
  if (!im || !im.width) {
    ctx.fillStyle = '#173444';
    ctx.fillRect(0, 0, DW, DH);
    return;
  }
  const s = Math.max(DW / im.width, DH / im.height);
  const iw = im.width * s;
  const ih = im.height * s;
  ctx.drawImage(im, (DW - iw) / 2, (DH - ih) / 2, iw, ih);
}

// 时间轴时刻文本：时段名 + HH:MM
function timeText(hour) {
  const h = ((hour % 24) + 24) % 24;
  const hi = Math.floor(h);
  const mi = Math.floor((h - hi) * 60);
  const hh = (hi < 10 ? '0' : '') + hi;
  const mm = (mi < 10 ? '0' : '') + mi;
  let phase = '夜';
  if (h < 5) phase = '深夜';
  else if (h < 8) phase = '清晨';
  else if (h < 11) phase = '上午';
  else if (h < 13) phase = '正午';
  else if (h < 17) phase = '午后';
  else if (h < 19) phase = '黄昏';
  else if (h < 22) phase = '入夜';
  return phase + ' ' + hh + ':' + mm;
}

function drawStatusBar() {
  ctx.fillStyle = 'rgba(8,16,24,.9)';
  ctx.fillRect(0, 0, DW, 90);
  const items = [
    { icon: 'icon_gold', value: state.gold, x: 40 },
    { icon: 'icon_water', value: state.water + '/100', x: 340 },
    { icon: 'icon_rep', value: state.rep, x: 640 },
    { icon: 'icon_cargo', value: cargoCount() + '/' + state.cap, x: 940 },
  ];
  for (let i = 0; i < items.length; i += 1) {
    const it = items[i];
    drawImageFit(it.icon, it.x, 20, 46, 46);
    text(it.value, it.x + 58, 44, 28, '#f4e7ca', 'left', 'bold');
  }
  text(
    '第 ' + state.day + ' 天 · ' + timeText(state.hour) + ' · ' + currentShip().name,
    DW - 40,
    44,
    24,
    '#c9b489',
    'right'
  );
  ctx.fillStyle = 'rgba(226,184,107,.35)';
  ctx.fillRect(30, 84, DW - 60, 2);
}

// 缩略主线提示：右侧小卡片，点击展开完整任务面板；“>” 图标执行引导
function questBar(x, y, w, h) {
  if (!state.quest.guide) return;
  const q = currentQuest();
  if (!q) return;

  // 淡化背景与边框
  roundRect(x, y, w, h, 12);
  ctx.fillStyle = 'rgba(10,24,36,.4)';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(226,184,107,.24)';
  ctx.stroke();

  if (q.locked) {
    text('主线 · 本阶段完结', x + 16, y + h * 0.34, 13, 'rgba(201,180,137,.9)', 'left', 'bold');
    text('远洋航线下一阶段开放', x + 16, y + h * 0.72, 15, '#f2cf83', 'left', 'bold');
    addHit(x, y, w, h, () => {
      state.overlay = { type: 'quests' };
    });
    return;
  }

  const hasGuide = GUIDE_IDS.indexOf(q.id) >= 0;
  text('主线 ' + q.chapter + ' · ' + q.id, x + 16, y + h * 0.33, 13, 'rgba(201,180,137,.85)');
  text(q.name, x + 16, y + h * 0.72, 20, '#f2cf83', 'left', 'bold');

  // 卡片主体：展开任务面板
  addHit(x, y, w - 58, h, () => {
    state.overlay = { type: 'quests' };
  });

  // 右侧 “>” 图标：有引导时可点击前往
  const cx = x + w - 32;
  const cy = y + h / 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 16, 0, Math.PI * 2);
  ctx.fillStyle = hasGuide ? 'rgba(226,184,107,.9)' : 'rgba(226,184,107,.16)';
  ctx.fill();
  drawChevron(cx, cy, hasGuide ? '#2a1d10' : 'rgba(240,217,168,.5)', 8);
  if (hasGuide) {
    addHit(cx - 20, cy - 20, 40, 40, guideAction);
  }
}

const GUIDE_IDS = [
  'Q02',
  'Q03',
  'Q04',
  'Q05',
  'Q06',
  'Q07',
  'Q08',
  'Q09',
  'Q11',
  'Q12',
  'Q13',
  'Q14',
  'Q15',
];

function drawToast() {
  if (!state.toast || nowMs() > state.toast.until) return;
  ctx.font = 'bold 26px "PingFang SC","Microsoft YaHei",sans-serif';
  const tw = Math.min(900, ctx.measureText(state.toast.text).width + 70);
  roundRect((DW - tw) / 2, 100, tw, 64, 32);
  ctx.fillStyle = 'rgba(20,30,20,.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(226,184,107,.7)';
  ctx.lineWidth = 2;
  ctx.stroke();
  text(state.toast.text, DW / 2, 132, 26, '#f0d9a8', 'center', 'bold');
}

// ---------------------------------------------------------------- 场景：开始

function drawSplash() {
  drawCover('bg_map');
  ctx.fillStyle = 'rgba(8,16,24,.55)';
  ctx.fillRect(0, 0, DW, DH);
  drawImageFit('main_visual', 120, 200, 700, 560);
  text('纵横四海', 1420, 330, 104, '#f2cf83', 'center', 'bold');
  text('横版 3D · 海战与雾隐岛', 1420, 440, 30, '#e6d6ae', 'center');
  text('航行 · 买卖 · 海战 · 副本', 1420, 495, 26, '#c9b489', 'center');
  drawButton(
    1150,
    570,
    540,
    120,
    hasSave ? '继续航海' : '开始航海',
    () => {
      if (!hasSave) {
        state = defaultState();
        saveState();
        hasSave = true;
      }
      enterPort(state.portId || 'quanzhou');
    },
    { primary: true, size: 40 }
  );
  if (hasSave) {
    drawButton(
      1220,
      726,
      400,
      80,
      '重新开始',
      () => {
        try {
          tt.removeStorageSync(SAVE_KEY);
        } catch (e) {}
        state = defaultState();
        hasSave = true;
        saveState();
        enterPort('quanzhou');
      },
      { size: 28 }
    );
  }
  text('海战三角克制 · 雾隐岛副本 · 滑点交易', DW / 2, 1010, 20, 'rgba(244,231,202,.65)', 'center');
}

// ---------------------------------------------------------------- 3D 探索层

let explore3dMod = null;
let explore3dLoaded = false;
let world3dCache = null;

function get3DModule() {
  if (explore3dLoaded) return explore3dMod;
  explore3dLoaded = true;
  try {
    explore3dMod = require('./libs/explore3d.js');
  } catch (e) {
    explore3dMod = null;
    console.log('[boat-sea] 3d load fail', e && e.message ? e.message : e);
  }
  return explore3dMod;
}

function getWorld3D() {
  if (!world3dCache) {
    world3dCache = {
      ports: MAP_PORTS.map(function (p) {
        return { id: p.id, name: PORTS[p.id].name, x: p.x, y: p.y, r: p.r };
      }),
      mist: MIST_ISLE,
    };
  }
  return world3dCache;
}

// ---------------------------------------------------------------- 场景：航行

// 世界坐标（竖向 1080×1920）→ 横屏 2D 兜底地图；右侧留出小地图与按钮区域
const MAP2D = { x: 60, y: 150, w: 1520, h: 700 };
const map2dX = (x) => MAP2D.x + (x / MAP_W) * MAP2D.w;
const map2dY = (y) => MAP2D.y + (y / MAP_H) * MAP2D.h;

function drawExploreLayer2D() {
  drawCover('bg_map');
  ctx.fillStyle = 'rgba(8,16,24,.12)';
  ctx.fillRect(0, 0, DW, DH);

  for (let i = 0; i < MAP_PORTS.length; i += 1) {
    const p = MAP_PORTS[i];
    const meta = PORTS[p.id];
    const sx = map2dX(p.x);
    const sy = map2dY(p.y);
    const r = p.r * 0.5;
    ctx.beginPath();
    ctx.ellipse(sx, sy + 11, r * 1.25, r * 0.8, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(196,170,118,.65)';
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(sx, sy + 5, r * 0.9, r * 0.55, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(112,144,100,.7)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(sx, sy, r * 0.3, 0, Math.PI * 2);
    ctx.fillStyle = '#8b3a32';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#f4e7ca';
    ctx.stroke();
    text(meta.name, sx, sy + r * 0.9, 23, '#3b2a18', 'center', 'bold');
    addHit(sx - r, sy - r * 0.8, r * 2, r * 1.6, () => {
      state.touch = { active: true, x: p.x, y: p.y };
    });
  }

  // 雾隐岛：声望 20 解锁的副本入口
  const mistOn = state.rep >= MIST_ISLE.rep;
  const mx = map2dX(MIST_ISLE.x);
  const my = map2dY(MIST_ISLE.y);
  const mr = MIST_ISLE.r * 0.5;
  ctx.beginPath();
  ctx.arc(mx, my, mr * 1.55, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(150,170,175,.28)';
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(mx, my + 8, mr, mr * 0.64, 0, 0, Math.PI * 2);
  ctx.fillStyle = mistOn ? 'rgba(62,78,74,.92)' : 'rgba(54,60,64,.9)';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(190,220,210,.85)';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(mx, my - 2, mr * 0.26, 0, Math.PI * 2);
  ctx.fillStyle = mistOn ? 'rgba(120,200,190,.9)' : 'rgba(120,120,120,.9)';
  ctx.fill();
  text('雾隐岛', mx, my + mr * 0.95, 23, '#eef4ee', 'center', 'bold');
  text(
    mistOn ? '副本 · 幽灵船' : '声望 20 解锁',
    mx,
    my + mr * 1.3,
    19,
    mistOn ? '#bfe6dc' : '#f0d9a8',
    'center'
  );
  addHit(mx - mr, my - mr, mr * 2, mr * 2, () => {
    state.touch = { active: true, x: MIST_ISLE.x, y: MIST_ISLE.y };
  });

  // 船：用矢量绘制，避免贴图白底和俯视朝向问题
  ctx.save();
  ctx.translate(map2dX(state.pos.x), map2dY(state.pos.y));
  ctx.rotate(state.heading + Math.PI / 2);
  ctx.scale(0.9, 0.9);
  ctx.beginPath();
  ctx.moveTo(0, -34);
  ctx.quadraticCurveTo(22, -6, 18, 30);
  ctx.quadraticCurveTo(0, 42, -18, 30);
  ctx.quadraticCurveTo(-22, -6, 0, -34);
  ctx.fillStyle = '#8b5c2e';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#f4e7ca';
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, -20);
  ctx.lineTo(16, 18);
  ctx.lineTo(-16, 18);
  ctx.closePath();
  ctx.fillStyle = '#f4e7ca';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#8b3a32';
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, -34);
  ctx.lineTo(0, 30);
  ctx.strokeStyle = '#3b2a18';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.restore();

  if (state.touch.active) {
    ctx.beginPath();
    ctx.arc(map2dX(state.touch.x), map2dY(state.touch.y), 22, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(139,58,50,.7)';
    ctx.lineWidth = 3;
    ctx.stroke();
  }
}

function drawExplore3DLayer() {
  const m = get3DModule();
  if (!m || !m.isAvailable()) return false;
  const world = getWorld3D();
  const ok = m.render({
    ports: world.ports,
    mist: world.mist,
    x: state.pos.x,
    y: state.pos.y,
    heading: state.heading,
    shipId: state.shipId,
    rep: state.rep,
    camYaw: camCtl.yaw,
    camPitch: camCtl.pitch,
    dist: camDist,
    hour: state.hour,
    dt: lastDt,
  });
  if (!ok) return false;
  const src = m.getCanvas();
  if (!src) return false;
  ctx.drawImage(src, 0, 0, DW, DH);
  return true;
}

function drawJoystick(is3d) {
  const cx = joy.cx;
  const cy = joy.cy;
  const r = joy.r;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = is3d ? 'rgba(10,24,32,.32)' : 'rgba(20,30,30,.18)';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = is3d ? 'rgba(226,240,234,.42)' : 'rgba(59,42,24,.42)';
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - r + 34, cy);
  ctx.lineTo(cx + r - 34, cy);
  ctx.moveTo(cx, cy - r + 34);
  ctx.lineTo(cx, cy + r - 34);
  ctx.strokeStyle = is3d ? 'rgba(226,240,234,.2)' : 'rgba(59,42,24,.2)';
  ctx.lineWidth = 2;
  ctx.stroke();

  const kx = cx + joy.dx * r * 0.55;
  const ky = cy + joy.dy * r * 0.55;
  ctx.beginPath();
  ctx.arc(kx, ky, 62, 0, Math.PI * 2);
  ctx.fillStyle = joy.active ? 'rgba(226,184,107,.86)' : is3d ? 'rgba(226,240,234,.5)' : 'rgba(240,240,232,.75)';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = is3d ? 'rgba(244,231,202,.9)' : 'rgba(59,42,24,.55)';
  ctx.stroke();
  text(
    '航行',
    cx,
    cy + r + 28 <= DH - 8 ? cy + r + 28 : cy - r - 24,
    22,
    is3d ? 'rgba(230,240,234,.72)' : 'rgba(59,42,24,.7)',
    'center'
  );
}

// 右上角小地图：剑灵式——玩家居中+拖动平移，三档缩放
const MINI = { x: 1500, y: 96, w: 384, h: 384 };
const MINI_VIEW = { x: 1522, y: 136, w: 340, h: 340 };
const MINI_SLIDER = { x: 1736, y: 114, w: 128, min: 0, max: 1 };
// 缩放三档视野半径（地图单位）：近/中/远
const MINI_ZOOMS = [4000, 12000, 30000];
let miniZoomIdx = 0;
// 拖动平移偏移（地图单位）
let miniPanX = 0;
let miniPanY = 0;
let miniDragId = null;
let miniDragLastX = 0;
let miniDragLastY = 0;
const MINI_BTNS = [
  { x: MINI_VIEW.x + 30, y: MINI_VIEW.y + MINI_VIEW.h + 14, label: '－' },
  { x: MINI_VIEW.x + MINI_VIEW.w - 30, y: MINI_VIEW.y + MINI_VIEW.h + 14, label: '＋' },
];
let miniSliderId = null;

// 拖动小地图右上滑块调整海图透明度
function setMiniAlphaAt(px) {
  const t = clamp(0, 1, (px - MINI_SLIDER.x) / MINI_SLIDER.w);
  state.miniAlpha = MINI_SLIDER.min + t * (MINI_SLIDER.max - MINI_SLIDER.min);
  state.miniAlphaSet = true;
}

function miniSliderHit(p) {
  return (
    p.x >= MINI_SLIDER.x - 20 &&
    p.x <= MINI_SLIDER.x + MINI_SLIDER.w + 20 &&
    p.y >= MINI_SLIDER.y - 20 &&
    p.y <= MINI_SLIDER.y + 20
  );
}

// 小地图坐标：玩家居中 + 平移偏移，按缩放档位映射
function miniZoomRange() {
  return MINI_ZOOMS[miniZoomIdx] * 2;
}
function miniCenterX() {
  const pc = state.pos ? state.pos.x : MAP_W / 2;
  return pc + miniPanX;
}
function miniCenterY() {
  const pc = state.pos ? state.pos.y : MAP_H / 2;
  return pc + miniPanY;
}
function miniX(x) {
  const zr = miniZoomRange();
  return MINI_VIEW.x + ((x - miniCenterX()) / zr) * MINI_VIEW.w + MINI_VIEW.w / 2;
}
function miniY(y) {
  const zr = miniZoomRange();
  return MINI_VIEW.y + ((y - miniCenterY()) / zr) * MINI_VIEW.h + MINI_VIEW.h / 2;
}
// 裁剪：只画视野内的标记
function miniVisible(x, y) {
  const zr = miniZoomRange();
  return Math.abs(x - miniCenterX()) < zr && Math.abs(y - miniCenterY()) < zr;
}
function miniBtnHit(p) {
  for (let i = 0; i < MINI_BTNS.length; i += 1) {
    const b = MINI_BTNS[i];
    if (p.x >= b.x - 30 && p.x <= b.x + 30 && p.y >= b.y - 18 && p.y <= b.y + 18) {
      return i;
    }
  }
  return -1;
}
function miniViewHit(p) {
  return (
    p.x >= MINI_VIEW.x && p.x <= MINI_VIEW.x + MINI_VIEW.w &&
    p.y >= MINI_VIEW.y && p.y <= MINI_VIEW.y + MINI_VIEW.h
  );
}

function drawMiniMap() {
  const x = MINI.x;
  const y = MINI.y;
  const w = MINI.w;
  const h = MINI.h;
  const vx = MINI_VIEW.x;
  const vy = MINI_VIEW.y;
  const vw = MINI_VIEW.w;
  const vh = MINI_VIEW.h;
  const alpha = clamp(
    MINI_SLIDER.min,
    MINI_SLIDER.max,
    state.miniAlpha == null ? MINI_SLIDER.min : state.miniAlpha
  );

  // 背景层随透明度淡出；港口/标签/玩家等内容保持不透明
  ctx.save();
  ctx.globalAlpha = alpha;

  // 卡片投影
  roundRect(x, y + 6, w, h, 18);
  ctx.fillStyle = 'rgba(0,0,0,.34)';
  ctx.fill();

  // 卡片主体
  roundRect(x, y, w, h, 18);
  const card = ctx.createLinearGradient(x, y, x, y + h);
  card.addColorStop(0, 'rgba(18,44,62,.9)');
  card.addColorStop(1, 'rgba(6,18,30,.94)');
  ctx.fillStyle = card;
  ctx.fill();

  // 顶部高光
  roundRect(x + 2, y + 2, w - 4, 8, 6);
  ctx.fillStyle = 'rgba(255,255,255,.06)';
  ctx.fill();

  // 分隔线
  ctx.beginPath();
  ctx.moveTo(x + 14, y + 34);
  ctx.lineTo(x + w - 14, y + 34);
  ctx.strokeStyle = 'rgba(226,184,107,.16)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  // 地图视口
  ctx.save();
  roundRect(vx, vy, vw, vh, 14);
  ctx.clip();

  // 海面底色与网格属于背景，一起变透明
  ctx.save();
  ctx.globalAlpha = alpha;

  const sea = ctx.createLinearGradient(vx, vy, vx, vy + vh);
  sea.addColorStop(0, '#1a5578');
  sea.addColorStop(0.45, '#0e3653');
  sea.addColorStop(1, '#071a2b');
  ctx.fillStyle = sea;
  ctx.fillRect(vx, vy, vw, vh);

  const glint = ctx.createRadialGradient(
    vx + vw * 0.24,
    vy + vh * 0.12,
    6,
    vx + vw * 0.24,
    vy + vh * 0.12,
    vw * 0.9
  );
  glint.addColorStop(0, 'rgba(130,215,240,.18)');
  glint.addColorStop(1, 'rgba(130,215,240,0)');
  ctx.fillStyle = glint;
  ctx.fillRect(vx, vy, vw, vh);

  // 经纬网格
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(150,210,225,.09)';
  for (let i = 1; i < 4; i += 1) {
    const lx = vx + (vw * i) / 4;
    ctx.beginPath();
    ctx.moveTo(lx, vy);
    ctx.lineTo(lx, vy + vh);
    ctx.stroke();
  }
  for (let i = 1; i < 5; i += 1) {
    const ly = vy + (vh * i) / 5;
    ctx.beginPath();
    ctx.moveTo(vx, ly);
    ctx.lineTo(vx + vw, ly);
    ctx.stroke();
  }
  ctx.restore();

  // 港口（分档大小 + 视野裁剪）
  for (let i = 0; i < MAP_PORTS.length; i += 1) {
    const p = MAP_PORTS[i];
    if (!miniVisible(p.x, p.y)) continue;
    const px = miniX(p.x);
    const py = miniY(p.y);
    const dotR = p.r >= 160 ? 9 : p.r >= 100 ? 7 : 5;
    ctx.beginPath();
    ctx.arc(px, py, dotR + 6, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(226,184,107,.18)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(px, py, dotR, 0, Math.PI * 2);
    ctx.fillStyle = '#f4d79a';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(58,39,18,.75)';
    ctx.stroke();
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.85)';
    ctx.shadowBlur = 5;
    text(PORTS[p.id].name, px, py + 24, 22, 'rgba(250,240,215,.95)', 'center', 'bold');
    ctx.restore();
  }

  // 探索小岛（视野裁剪）
  for (let i = 0; i < EXPLORE_ISLES.length; i += 1) {
    const e = EXPLORE_ISLES[i];
    if (!miniVisible(e.x, e.y)) continue;
    const ex = miniX(e.x);
    const ey = miniY(e.y);
    ctx.beginPath();
    ctx.arc(ex, ey, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#9cc7a0';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(30,60,35,.7)';
    ctx.stroke();
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.8)';
    ctx.shadowBlur = 4;
    text(e.name, ex, ey - 8, 16, 'rgba(200,230,205,.8)', 'center');
    ctx.restore();
  }

  // 雾隐岛（视野裁剪）
  const mistOk = state.rep >= MIST_ISLE.rep;
  if (!miniVisible(MIST_ISLE.x, MIST_ISLE.y)) {
    // 视野外：跳过
  } else {
  const mgx = miniX(MIST_ISLE.x);
  const mgy = miniY(MIST_ISLE.y);
  ctx.beginPath();
  ctx.arc(mgx, mgy, 15, 0, Math.PI * 2);
  ctx.fillStyle = mistOk ? 'rgba(120,205,190,.24)' : 'rgba(150,150,150,.16)';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(mgx, mgy, 8, 0, Math.PI * 2);
  ctx.fillStyle = mistOk ? 'rgba(140,220,205,.95)' : 'rgba(150,150,150,.9)';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(24,48,42,.75)';
  ctx.stroke();
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.85)';
  ctx.shadowBlur = 5;
  text(
    '雾隐岛',
    mgx,
    mgy + 26,
    24,
    mistOk ? 'rgba(196,240,230,.95)' : 'rgba(210,210,210,.85)',
    'center',
    'bold'
  );
  ctx.restore();
  }

  // 玩家：脉冲圈 + 朝向（与港口同一映射，随拖动平移）
  const px = miniX(state.pos.x);
  const py = miniY(state.pos.y);
  const t = (nowMs() % 1800) / 1800;
  ctx.beginPath();
  ctx.arc(px, py, 8 + t * 14, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(159,208,140,' + (0.5 * (1 - t)).toFixed(3) + ')';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(state.heading + Math.PI / 2);
  ctx.beginPath();
  ctx.moveTo(0, -8);
  ctx.lineTo(5.5, 6);
  ctx.lineTo(0, 3.5);
  ctx.lineTo(-5.5, 6);
  ctx.closePath();
  ctx.fillStyle = '#a8e08f';
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = 'rgba(255,255,255,.85)';
  ctx.stroke();
  ctx.restore();

  // 指北标
  const nx = vx + vw - 19;
  const ny = vy + 19;
  ctx.beginPath();
  ctx.arc(nx, ny, 11, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(6,18,28,.55)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(226,184,107,.3)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(nx, ny - 6);
  ctx.lineTo(nx + 4, ny + 4);
  ctx.lineTo(nx, ny + 1.5);
  ctx.lineTo(nx - 4, ny + 4);
  ctx.closePath();
  ctx.fillStyle = '#e2b86b';
  ctx.fill();

  ctx.restore();

  // 标题与透明度控制（不随海图淡出，保证可操作）
  ctx.save();
  ctx.translate(x + 19, y + 18);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = '#e2b86b';
  ctx.fillRect(-3.5, -3.5, 7, 7);
  ctx.restore();
  text('海图', x + 32, y + 18, 18, '#f4e3bd', 'left', 'bold');
  text('透明', MINI_SLIDER.x - 12, MINI_SLIDER.y, 13, 'rgba(232,214,174,.75)', 'right');

  const pct = (alpha - MINI_SLIDER.min) / (MINI_SLIDER.max - MINI_SLIDER.min);
  roundRect(MINI_SLIDER.x, MINI_SLIDER.y - 2, MINI_SLIDER.w, 4, 2);
  ctx.fillStyle = 'rgba(8,20,30,.6)';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(226,184,107,.25)';
  ctx.stroke();
  if (pct > 0.01) {
    roundRect(MINI_SLIDER.x, MINI_SLIDER.y - 2, Math.max(4, pct * MINI_SLIDER.w), 4, 2);
    const fill = ctx.createLinearGradient(MINI_SLIDER.x, 0, MINI_SLIDER.x + MINI_SLIDER.w, 0);
    fill.addColorStop(0, '#b8863f');
    fill.addColorStop(1, '#f4d79a');
    ctx.fillStyle = fill;
    ctx.fill();
  }
  const hx = MINI_SLIDER.x + pct * MINI_SLIDER.w;
  ctx.beginPath();
  ctx.arc(hx, MINI_SLIDER.y, 7, 0, Math.PI * 2);
  ctx.fillStyle = '#f4d79a';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(255,250,232,.9)';
  ctx.stroke();

  // 缩放档位按钮（－ / ＋）
  for (let i = 0; i < MINI_BTNS.length; i += 1) {
    const b = MINI_BTNS[i];
    roundRect(b.x - 26, b.y - 16, 52, 32, 16);
    ctx.fillStyle = 'rgba(10,26,38,.8)';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(226,184,107,.4)';
    ctx.stroke();
    text(b.label, b.x, b.y + 6, 22, '#f4d79a', 'center', 'bold');
  }
}

function drawExplore() {
  let is3d = false;
  if (state.view3d) {
    is3d = drawExplore3DLayer();
    if (!is3d) {
      state.view3d = false;
      saveState();
      toast('3D 渲染失败，已切回 2D');
      console.log('[boat-sea] 3d fallback');
    }
  }
  if (!is3d) drawExploreLayer2D();

  drawStatusBar();
  // 缩略卡移到左上角风向面板下方，避开中部世界港口标签
  questBar(24, 176, 340, 96);
  panel(24, 96, 300, 66, 0.85);
  text('风向 · ' + state.wind, 44, 129, 24, '#f2cf83', 'left', 'bold');
  text(
    is3d ? '左侧摇杆航行（跟随视角） · 右侧拖动视角 · 双指缩放' : '左侧拖动航行 · 右侧点海面自动驶向',
    DW / 2,
    330,
    23,
    is3d ? 'rgba(226,240,234,.82)' : 'rgba(59,42,24,.8)',
    'center'
  );

  drawJoystick(is3d);
  drawMiniMap();

  if (state.nearPort === MIST_ISLE.id) {
    const ok = state.rep >= MIST_ISLE.rep;
    drawButton(
      1240,
      780,
      520,
      110,
      ok ? '进入 · 雾隐岛' : '雾隐岛 · 需声望 20',
      () => {
        if (ok) enterDungeon();
        else toast('声望不足（需 ' + MIST_ISLE.rep + '）');
      },
      { primary: ok, size: 32 }
    );
  } else if (state.nearPort) {
    drawButton(
      1240,
      780,
      520,
      110,
      '靠岸 · ' + PORTS[state.nearPort].name,
      () => enterPort(state.nearPort),
      { primary: true, size: 34 }
    );
  } else {
    text(
      '水粮 ' + state.water + ' · 逆风/满载会加快消耗',
      1500,
      835,
      22,
      is3d ? 'rgba(226,240,234,.7)' : 'rgba(59,42,24,.75)',
      'center'
    );
  }

  // 海图：右上角图标（打开世界地图大图）
  drawIconButton(1396, 104, 84, 84, iconMap, null, openWorldMap, { radius: 14 });
}

// ---------------------------------------------------------------- 场景：港口

function drawPort() {
  drawCover('bg_port');
  ctx.fillStyle = 'rgba(8,16,24,.28)';
  ctx.fillRect(0, 0, DW, DH);
  drawStatusBar();

  const port = PORTS[state.portId];
  panel(24, 104, DW - 48, 96, 0.9);
  text(port.name, 48, 138, 40, '#f2cf83', 'left', 'bold');
  text('当前船只 · ' + currentShip().name, 480, 148, 24, '#e6d6ae');
  text('金币 ' + state.gold, DW - 48, 148, 30, '#f4e7ca', 'right', 'bold');

  questBar(1500, 214, 340, 96);

  const gids = Object.keys(port.prices);
  const cw = 900;
  const chh = 150;
  const gx = [24, 996];
  const gy0 = 346;
  for (let i = 0; i < gids.length; i += 1) {
    const gid = gids[i];
    const g = GOODS[gid];
    const pr = priceFor(state.portId, gid, 0, null);
    const owned = state.cargo[gid] || 0;
    const x = gx[i % 2];
    const y = gy0 + Math.floor(i / 2) * 162;
    panel(x, y, cw, chh, 0.88);
    drawImageFit(g.icon, x + 22, y + 33, 84, 84);
    text(g.name, x + 126, y + 52, 30, '#f2cf83', 'left', 'bold');
    text('买 ' + pr.buy + ' · 卖 ' + pr.sell, x + 126, y + 102, 25, '#e6d6ae');
    text('持有 ' + owned, x + cw - 24, y + 52, 26, '#f4e7ca', 'right');
    text('舱位 ' + cargoCount() + '/' + state.cap, x + cw - 24, y + 102, 22, '#c9b489', 'right');
    addHit(x, y, cw, chh, () => openTrade(gid));
  }

  const by = 856;
  drawButton(24, by, 355, 120, '船坞', () => {
    state.overlay = { type: 'dock' };
  });
  drawButton(403, by, 355, 120, '招募', () => {
    state.overlay = { type: 'recruit' };
  });
  drawButton(782, by, 355, 120, '海图', openWorldMap);
  drawButton(1161, by, 355, 120, '主线', () => {
    state.overlay = { type: 'quests' };
  });
  drawButton(1540, by, 355, 120, '离港', departPort, { primary: true });
}

// ---------------------------------------------------------------- 场景：海战

function drawBar(x, y, w, h, ratio, color) {
  roundRect(x, y, w, h, h / 2);
  ctx.fillStyle = 'rgba(0,0,0,.45)';
  ctx.fill();
  const rw = Math.max(0, Math.min(1, ratio)) * (w - 6);
  if (rw > 2) {
    roundRect(x + 3, y + 3, rw, h - 6, (h - 6) / 2);
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(226,184,107,.5)';
  roundRect(x, y, w, h, h / 2);
  ctx.stroke();
}

function tacticCard(x, y, w, h, icon, label, hint, disabled, fn) {
  roundRect(x, y, w, h, 18);
  ctx.fillStyle = disabled ? 'rgba(40,44,48,.85)' : 'rgba(16,30,42,.94)';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = disabled ? '#5a5a5a' : '#e2b86b';
  ctx.stroke();
  drawImageFit(icon, x + w / 2 - 52, y + 16, 104, 104);
  text(label, x + w / 2, y + 156, 34, disabled ? '#8c8c8c' : '#f2cf83', 'center', 'bold');
  text(hint, x + w / 2, y + 194, 20, disabled ? '#777' : '#c9b489', 'center');
  if (!disabled) addHit(x, y, w, h, fn);
}

function drawBattle() {
  const b = battle;
  if (!b) {
    state.screen = 'explore';
    return;
  }
  drawCover('bg_battle');
  ctx.fillStyle = 'rgba(8,16,24,.35)';
  ctx.fillRect(0, 0, DW, DH);

  // 回合
  panel(760, 16, 400, 58, 0.9);
  text('第 ' + b.round + ' / ' + CFG.battle.maxRounds + ' 回合', DW / 2, 45, 26, '#f2cf83', 'center', 'bold');
  text(b.over ? '战斗结束' : '炮击克接舷 · 接舷克转向 · 转向克炮击', DW / 2, 100, 22, '#e6d6ae', 'center');

  // 敌方（左）
  panel(24, 128, 900, 320, 0.9);
  drawImageFit(b.enemy.icon, 56, 200, 170, 170);
  text(b.enemy.name, 258, 184, 34, '#f2cf83', 'left', 'bold');
  text(
    '炮 ' + b.enemy.sailors.gunner + ' · 接 ' + b.enemy.sailors.boarder + ' · 帆 ' + b.enemy.sailors.rigger,
    258,
    228,
    22,
    '#e6d6ae'
  );
  drawBar(258, 264, 630, 26, b.enemy.dur / b.enemy.maxDur, '#c0563f');
  text(
    '耐久 ' + Math.max(0, Math.ceil(b.enemy.dur)) + ' / ' + b.enemy.maxDur + ' · 士气 ' + Math.max(0, Math.round(b.enemy.morale)),
    258,
    318,
    23,
    '#f4e7ca'
  );

  // 我方（右）
  panel(996, 128, 900, 320, 0.9);
  drawImageFit(currentShip().icon, 1028, 200, 170, 170);
  text('你的' + currentShip().name, 1230, 184, 34, '#f2cf83', 'left', 'bold');
  const ab = currentShip().ability || {};
  text(
    '炮 ' + (state.sailors.gunner || 0) + ' · 接 ' + (state.sailors.boarder || 0) + ' · 帆 ' + (state.sailors.rigger || 0),
    1230,
    228,
    22,
    '#e6d6ae'
  );
  drawBar(1230, 264, 630, 26, state.dur / Math.max(1, state.maxDur), '#6fae6a');
  text(
    '耐久 ' + Math.max(0, Math.ceil(state.dur)) + ' / ' + state.maxDur + ' · 士气 ' + Math.max(0, Math.round(b.playerMorale)) + ' · ' + (ab.name || ''),
    1230,
    318,
    23,
    '#f4e7ca'
  );

  // 战斗日志
  panel(24, 468, 1872, 120, 0.82);
  wrapText(b.log, 56, 506, 1810, 42, 24, '#f0e2c2');

  // 技能
  drawButton(
    24,
    610,
    480,
    84,
    b.skillUsed ? '集中炮火 · 已使用' : b.skillArmed ? '集中炮火 · 已就绪' : '集中炮火 ×1.5',
    useBattleSkill,
    { size: 26, disabled: b.skillUsed || b.busy || b.over }
  );
  text('每场一次 · 下次炮击生效，之后一回合无法转向', 530, 652, 21, '#c9b489');

  // 三角战术
  const disabled = b.busy || b.over;
  const turnLocked = b.round === b.turnLockRound;
  tacticCard(24, 716, 500, 250, 'tactic_cannon', '炮击', '克接舷', disabled, () => chooseBattleTactic('cannon'));
  tacticCard(548, 716, 500, 250, 'tactic_board', '接舷', '克转向', disabled, () => chooseBattleTactic('board'));
  tacticCard(1072, 716, 500, 250, 'tactic_turn', '转向', turnLocked ? '舵损' : '克炮击', disabled || turnLocked, () => chooseBattleTactic('turn'));

  panel(1596, 716, 300, 250, 0.84);
  wrapText('出战 · ' + currentShip().name, 1620, 762, 252, 34, 22, '#f2cf83');
  wrapText(ab.desc || '', 1620, 842, 252, 30, 19, '#e6d6ae');
  text('水粮 ' + state.water + ' · 舱位 ' + cargoCount() + '/' + state.cap, 1620, 900, 17, '#c9b489');
  text('金币 ' + state.gold, 1620, 928, 18, '#c9b489');
}

// ---------------------------------------------------------------- 场景：雾隐岛

function drawDungeon() {
  if (!dungeon) {
    state.screen = 'explore';
    return;
  }
  drawCover('bg_dungeon');
  ctx.fillStyle = 'rgba(8,16,24,.42)';
  ctx.fillRect(0, 0, DW, DH);
  drawStatusBar();

  const node = dungeonNode(dungeon.node);
  panel(24, 104, 1872, 120, 0.9);
  text('雾隐岛' + (dungeon.visited ? ' · 故地重游' : ''), 48, 150, 40, '#f2cf83', 'left', 'bold');
  text('已有 ' + state.quest.stats.dungeonClears + ' 次探索记录 · 声望 ' + state.rep, 48, 198, 23, '#c9b489');

  panel(24, 248, 1180, 430, 0.88);
  wrapText(node.text, 60, 306, 1108, 48, 26, '#f0e2c2');

  let y = 248;
  for (let i = 0; i < node.options.length; i += 1) {
    const opt = node.options[i];
    panel(1232, y, 664, 150, 0.9);
    text(opt.label, 1268, y + 52, 32, opt.battle ? '#f2a58a' : '#f2cf83', 'left', 'bold');
    text(opt.hint, 1268, y + 104, 24, '#cfc0a0');
    addHit(1232, y, 664, 150, () => dungeonOption(i));
    y += 166;
  }

  text('雾中的选择会被记住 · 幽灵船在深处等待', 1564, 790, 21, 'rgba(230,214,174,.7)', 'center');
}

// ---------------------------------------------------------------- 覆盖层

function drawOverlay() {
  const o = state.overlay;
  ctx.fillStyle = 'rgba(0,0,0,.55)';
  ctx.fillRect(0, 0, DW, DH);
  if (o.type === 'trade') drawTradeOverlay(o);
  else if (o.type === 'dock') drawDockOverlay();
  else if (o.type === 'recruit') drawRecruitOverlay();
  else if (o.type === 'quests') drawQuestOverlay();
  else if (o.type === 'worldmap') drawWorldMapOverlay();
  else if (o.type === 'result') drawResultOverlay(o);
  else if (o.type === 'guideConfirm') drawGuideConfirmOverlay(o);
}

function drawGuideConfirmOverlay(o) {
  const q = QUESTS.find((x) => x.id === o.qid);
  const t = q ? QUEST_TARGETS[q.id] : null;
  panel(520, 370, 880, 340, 0.98);
  text('主线引导', 560, 420, 28, '#c9b489', 'left', 'bold');
  text(q ? q.id + ' · ' + q.name : '', 560, 462, 30, '#f2cf83', 'left', 'bold');
  text('前往 ' + (t ? t.name : '') + '？', 560, 540, 40, '#f4e7ca', 'left', 'bold');
  text('确认后船将自动航行前往该交互点', 560, 592, 22, '#c9b489');
  drawButton(580, 620, 320, 100, '确认前往', () => startGuideSail(o.qid), {
    primary: true,
    size: 28,
  });
  drawButton(1020, 620, 320, 100, '取消', () => {
    state.overlay = null;
  }, { size: 28 });
}

function drawTradeOverlay(o) {
  const gid = o.gid;
  const g = GOODS[gid];
  if (!g) {
    state.overlay = null;
    return;
  }
  const lim = tradeLimits(gid);
  const cap = Math.max(1, lim.maxBuy, lim.maxSell);
  o.qty = clamp(1, cap, o.qty || 1);
  const q = o.qty;
  const buyPr = priceFor(state.portId, gid, q, 'buy').buy;
  const sellPr = priceFor(state.portId, gid, q, 'sell').sell;

  panel(510, 120, 900, 840, 0.97);
  drawImageFit(g.icon, 540, 160, 110, 110);
  text(g.name, 675, 190, 44, '#f2cf83', 'left', 'bold');
  text('买入 ' + buyPr + ' · 卖出 ' + sellPr, 675, 246, 28, '#e6d6ae');
  text('持有 ' + lim.owned + ' · 剩余舱位 ' + lim.free, 540, 306, 24, '#c9b489');

  if (gid === 'freshFish' && lim.owned > 0) {
    text('鲜度 ' + Math.round(lim.pr.fish * 100) + '% · 每 5 分钟降 10%', 540, 346, 23, '#e6d6ae');
  }

  text('数量', 540, 400, 24, '#c9b489');
  drawButton(540, 430, 140, 100, '−', () => {
    o.qty = clamp(1, cap, q - 1);
  }, { size: 40 });
  panel(700, 430, 200, 100, 0.7);
  text(q, 800, 480, 46, '#f2cf83', 'center', 'bold');
  drawButton(920, 430, 140, 100, '＋', () => {
    o.qty = clamp(1, cap, q + 1);
  }, { size: 40 });
  drawButton(1080, 430, 280, 100, '最大 ' + cap, () => {
    o.qty = cap;
  }, { size: 28 });

  drawButton(540, 560, 400, 110, '买入 ' + q * buyPr, () => doTrade('buy'), {
    primary: true,
    size: 30,
    disabled: lim.maxBuy < 1 || q > lim.maxBuy,
  });
  drawButton(960, 560, 400, 110, '卖出 ' + q * sellPr, () => doTrade('sell'), {
    primary: true,
    size: 30,
    disabled: lim.maxSell < 1 || q > lim.maxSell,
  });

  wrapText(
    '单笔最多 15 件；卖出会压低收购价，卖得越多均价越差。',
    540,
    716,
    860,
    38,
    24,
    '#c9b489'
  );
  drawButton(660, 800, 600, 100, '关闭', () => {
    state.overlay = null;
  });
}

function drawDockOverlay() {
  panel(60, 40, 1800, 1000, 0.97);
  text('船坞', 100, 100, 44, '#f2cf83', 'left', 'bold');
  text(
    '当前 ' + currentShip().name + ' · 耐久 ' + Math.round(state.dur) + '/' + state.maxDur,
    100,
    158,
    26,
    '#e6d6ae'
  );
  text('舱位 ' + cargoCount() + '/' + state.cap + ' · 金币 ' + state.gold, 100, 200, 24, '#c9b489');
  drawButton(1560, 70, 240, 70, '关闭', () => {
    state.overlay = null;
  }, { size: 26 });

  const missing = Math.round(state.maxDur - state.dur);
  drawButton(100, 238, 500, 90, missing > 0 ? '维修 ' + Math.round(missing * CFG.dock.repairPerPoint) : '船体完好', repairShip, {
    size: 26,
    disabled: missing <= 0,
  });
  const waterAmount = Math.min(CFG.dock.waterBatch, CFG.dock.waterMax - state.water);
  drawButton(620, 238, 560, 90, '补给水粮 +' + waterAmount + '（' + waterAmount * 2 + '）', resupplyWater, {
    size: 24,
    disabled: waterAmount <= 0,
  });

  const ids = Object.keys(SHIPS);
  for (let i = 0; i < ids.length; i += 1) {
    const id = ids[i];
    const s = SHIPS[id];
    const owned = state.ownedShips.indexOf(id) >= 0;
    const active = state.shipId === id;
    const x = 100 + (i % 2) * 884;
    const y = 350 + Math.floor(i / 2) * 202;
    panel(x, y, 860, 190, 0.82);
    drawImageFit(s.icon, x + 22, y + 47, 96, 96);
    text(s.name + ' · ' + s.role, x + 138, y + 40, 28, '#f2cf83', 'left', 'bold');
    text(
      '舱位 ' + s.cap + ' · 耐久 ' + s.maxDur + ' · 火力 ' + s.cannon + ' / 接舷 ' + s.board,
      x + 138,
      y + 80,
      21,
      '#e6d6ae'
    );
    text(s.ability.name + '：' + s.ability.desc, x + 138, y + 118, 19, '#c9b489');
    text(
      owned ? (active ? '使用中' : '已拥有') : id === 'ghost' ? '雾隐岛副本掉落' : '价格 ' + s.price + ' · 声望 ' + s.rep,
      x + 138,
      y + 158,
      21,
      owned ? '#9fd08c' : '#c9b489'
    );
    if (active) {
      text('当前船只', x + 836, y + 174, 22, '#9fd08c', 'right', 'bold');
    } else if (owned) {
      drawButton(x + 580, y + 118, 250, 62, '换乘', () => switchShip(id), { size: 24 });
    } else if (id === 'ghost') {
      drawButton(x + 580, y + 118, 250, 62, '未获得', () => {}, { size: 22, disabled: true });
    } else {
      drawButton(x + 580, y + 118, 250, 62, '购入', () => buyShip(id), {
        size: 24,
        primary: true,
        disabled: state.gold < s.price || state.rep < s.rep,
      });
    }
  }
}

function drawRecruitOverlay() {
  panel(60, 100, 1800, 880, 0.97);
  text('招募水手', 100, 165, 44, '#f2cf83', 'left', 'bold');
  text('当前船员 ' + totalSailors() + '/' + CFG.dock.crewCap, 100, 215, 24, '#c9b489');
  drawButton(1620, 130, 200, 70, '关闭', () => {
    state.overlay = null;
  }, { size: 26 });

  const ids = Object.keys(SAILOR_TYPES);
  for (let i = 0; i < ids.length; i += 1) {
    const id = ids[i];
    const t = SAILOR_TYPES[id];
    const count = state.sailors[id] || 0;
    const x = 100 + i * 588;
    const y = 260;
    panel(x, y, 560, 600, 0.82);
    drawImageFit(t.icon, x + 180, y + 60, 200, 220);
    text(t.name, x + 280, y + 330, 32, '#f2cf83', 'center', 'bold');
    text('已有 ' + count + ' 人', x + 280, y + 382, 24, '#e6d6ae', 'center');
    text('雇价 ' + t.cost + ' 金', x + 280, y + 424, 24, '#c9b489', 'center');
    drawButton(x + 165, y + 480, 230, 80, '雇佣', () => hire(id), {
      size: 28,
      primary: true,
      disabled: state.gold < t.cost || totalSailors() >= CFG.dock.crewCap,
    });
  }
}

function drawQuestOverlay() {
  panel(40, 40, 1840, 1000, 0.97);
  text('主线任务', 80, 100, 44, '#f2cf83', 'left', 'bold');
  const doneCount = Object.keys(state.quest.done).length;
  const total = QUESTS.filter((q) => !q.locked).length;
  text(
    '进度 ' + doneCount + '/' + total + ' · ' + (state.quest.guide ? '引导模式已开启' : '引导模式已关闭'),
    80,
    152,
    24,
    '#c9b489'
  );
  drawButton(1290, 70, 280, 70, state.quest.guide ? '关闭引导' : '开启引导', () => {
    state.quest.guide = !state.quest.guide;
    saveState();
    toast(state.quest.guide ? '引导模式已开启' : '引导模式已关闭');
  }, { size: 24 });
  drawButton(1600, 70, 240, 70, '关闭', () => {
    state.overlay = null;
  }, { primary: true, size: 24 });

  for (let i = 0; i < QUESTS.length; i += 1) {
    const q = QUESTS[i];
    const done = !!state.quest.done[q.id];
    const cur = i === state.quest.idx;
    const locked = !!q.locked;
    const status = done ? '已完成' : locked ? '待开放' : cur ? '进行中' : '未解锁';
    const x = 70 + (i < 9 ? 0 : 900);
    const y = 190 + (i % 9) * 94;
    panel(x, y, 880, 84, cur ? 0.88 : 0.72);
    if (cur) {
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#e2b86b';
      roundRect(x, y, 880, 84, 18);
      ctx.stroke();
    }
    text(
      q.id + ' · ' + q.name,
      x + 22,
      y + 28,
      24,
      done ? '#9fd08c' : locked ? '#8a7a62' : '#f2cf83',
      'left',
      'bold'
    );
    text(
      q.goal + (cur && q.progress ? ' · ' + q.progress(state) : ''),
      x + 22,
      y + 60,
      18,
      '#e6d6ae'
    );
    text(status, x + 858, y + 28, 19, done ? '#9fd08c' : cur ? '#f2cf83' : '#8a7a62', 'right', 'bold');
    if (cur && !locked) {
      text('奖励 ' + questRewardText(q.reward), x + 858, y + 60, 17, '#c9b489', 'right');
    }
  }
}

// 全屏世界地图：展示全部港口、雾隐岛与玩家位置/朝向
function drawWorldMapOverlay() {
  // 卡片底：深色渐变 + 金色细边
  roundRect(40, 40, 1840, 1000, 24);
  const card = ctx.createLinearGradient(40, 40, 40, 1040);
  card.addColorStop(0, '#f5e4bf');
  card.addColorStop(0.5, '#edd8ac');
  card.addColorStop(1, '#e0c793');
  ctx.fillStyle = card;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(120,86,44,.6)';
  ctx.stroke();

  roundRect(42, 42, 1836, 10, 8);
  ctx.fillStyle = 'rgba(255,255,255,.28)';
  ctx.fill();

  // 标题区
  const bar = ctx.createLinearGradient(0, 82, 0, 134);
  bar.addColorStop(0, '#a9772f');
  bar.addColorStop(1, '#6f4a1c');
  roundRect(80, 82, 6, 52, 3);
  ctx.fillStyle = bar;
  ctx.fill();
  text('世界地图', 102, 108, 42, '#5a3d1e', 'left', 'bold');
  text('近岸内海 · 全部港口与雾隐岛', 104, 154, 21, 'rgba(90,61,30,.8)');

  // 水粮胶囊
  roundRect(1548, 82, 292, 60, 30);
  ctx.fillStyle = 'rgba(255,250,235,.78)';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(120,86,44,.42)';
  ctx.stroke();
  const dx = 1582;
  const dy = 112;
  ctx.beginPath();
  ctx.moveTo(dx, dy - 11);
  ctx.quadraticCurveTo(dx + 9, dy - 1, dx, dy + 9);
  ctx.quadraticCurveTo(dx - 9, dy - 1, dx, dy - 11);
  ctx.fillStyle = '#7ccde8';
  ctx.fill();
  text('水粮', 1604, 112, 18, 'rgba(90,61,30,.72)');
  text(state.water + ' / ' + CFG.dock.waterMax, 1648, 112, 22, '#4a3115', 'left', 'bold');

  // 地图框
  const fx = 80;
  const fy = 196;
  const fw = 1760;
  const fh = 690;
  const ix = fx + 44;
  const iy = fy + 44;
  const iw = fw - 88;
  const ih = fh - 88;
  // 按真实经纬度 bbox（100-140°E / 2-33°N）对齐 sea_map 底图；3D x/y 不动
  const LON_MIN = 100, LON_MAX = 140, LAT_MIN = 2, LAT_MAX = 33;
  const wpx = (pt) => ix + ((pt.lon - LON_MIN) / (LON_MAX - LON_MIN)) * iw;
  const wpy = (pt) => iy + ((LAT_MAX - pt.lat) / (LAT_MAX - LAT_MIN)) * ih;
  // 3D x/y → 经纬度反推（基于宁波(30000,3000)↔(121.5,29.9)、广州(11000,19000)↔(113.3,23.1) 两锚点线性插值）
  const xyToLL = (x, y) => ({
    lon: 121.5 - ((x - 30000) / (30000 - 11000)) * (121.5 - 113.3),
    lat: 29.9 - ((y - 3000) / (19000 - 3000)) * (29.9 - 23.1),
  });

  // 点空白处收起详情
  addHit(fx, fy, fw, fh, () => {
    mapSel = null;
  });

  roundRect(fx, fy, fw, fh, 20);
  const sea = ctx.createLinearGradient(fx, fy, fx, fy + fh);
  sea.addColorStop(0, '#f1ddb6');
  sea.addColorStop(0.55, '#e7ce9f');
  sea.addColorStop(1, '#d9bb87');
  ctx.fillStyle = sea;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = 'rgba(120,86,44,.75)';
  ctx.stroke();

  ctx.save();
  roundRect(fx, fy, fw, fh, 20);
  ctx.clip();

  // 真实地理海岸线底图：羊皮纸淡化叠加，形成古海图线稿感
  if (IMG.sea_map) {
    const sm = IMG.sea_map;
    const sw0 = sm.width || 1;
    const sh0 = sm.height || 1;
    const cover = Math.max(fw / sw0, fh / sh0);
    const dw = sw0 * cover;
    const dh = sh0 * cover;
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.drawImage(sm, fx + (fw - dw) / 2, fy + (fh - dh) / 2, dw, dh);
    ctx.restore();
  }

  // 旧纸做旧光晕
  const glint = ctx.createRadialGradient(
    fx + fw * 0.22,
    fy + fh * 0.08,
    10,
    fx + fw * 0.22,
    fy + fh * 0.08,
    fw * 0.7
  );
  glint.addColorStop(0, 'rgba(255,247,224,.3)');
  glint.addColorStop(1, 'rgba(255,247,224,0)');
  ctx.fillStyle = glint;
  ctx.fillRect(fx, fy, fw, fh);

  // 经纬网格 + 边框刻度
  const cols = 8;
  const rows = 6;
  for (let i = 1; i < cols; i += 1) {
    const lx = ix + (iw * i) / cols;
    const major = i % 2 === 0;
    ctx.beginPath();
    ctx.moveTo(lx, iy);
    ctx.lineTo(lx, iy + ih);
    ctx.lineWidth = 1;
    ctx.strokeStyle = major ? 'rgba(120,86,44,.24)' : 'rgba(120,86,44,.1)';
    ctx.stroke();
    if (major) {
      ctx.beginPath();
      ctx.moveTo(lx, fy + 8);
      ctx.lineTo(lx, fy + 18);
      ctx.moveTo(lx, fy + fh - 18);
      ctx.lineTo(lx, fy + fh - 8);
      ctx.strokeStyle = 'rgba(120,86,44,.5)';
      ctx.stroke();
    }
  }
  for (let i = 1; i < rows; i += 1) {
    const ly = iy + (ih * i) / rows;
    const major = i % 2 === 0;
    ctx.beginPath();
    ctx.moveTo(ix, ly);
    ctx.lineTo(ix + iw, ly);
    ctx.lineWidth = 1;
    ctx.strokeStyle = major ? 'rgba(120,86,44,.24)' : 'rgba(120,86,44,.1)';
    ctx.stroke();
    if (major) {
      ctx.beginPath();
      ctx.moveTo(fx + 8, ly);
      ctx.lineTo(fx + 18, ly);
      ctx.moveTo(fx + fw - 18, ly);
      ctx.lineTo(fx + fw - 8, ly);
      ctx.strokeStyle = 'rgba(120,86,44,.5)';
      ctx.stroke();
    }
  }

  // 波浪装饰（固定位置，避免闪烁）
  const waves = [
    [0.1, 0.2],
    [0.22, 0.56],
    [0.34, 0.32],
    [0.46, 0.8],
    [0.58, 0.16],
    [0.66, 0.62],
    [0.78, 0.4],
    [0.88, 0.76],
    [0.52, 0.5],
    [0.3, 0.9]
  ];
  ctx.strokeStyle = 'rgba(120,86,44,.14)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < waves.length; i += 1) {
    const wx2 = fx + fw * waves[i][0];
    const wy2 = fy + fh * waves[i][1];
    ctx.beginPath();
    ctx.moveTo(wx2 - 12, wy2);
    ctx.quadraticCurveTo(wx2 - 6, wy2 - 5, wx2, wy2);
    ctx.quadraticCurveTo(wx2 + 6, wy2 + 5, wx2 + 12, wy2);
    ctx.stroke();
  }

  // 边缘暗角，增加海面纵深
  const vig = ctx.createRadialGradient(
    fx + fw / 2,
    fy + fh / 2,
    fh * 0.34,
    fx + fw / 2,
    fy + fh / 2,
    fw * 0.62
  );
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(96,64,26,.22)');
  ctx.fillStyle = vig;
  ctx.fillRect(fx, fy, fw, fh);

  // 名称胶囊
  const pill = function (str, cx, cy, color, border, size) {
    ctx.font = 'bold ' + size + 'px "PingFang SC","Microsoft YaHei",sans-serif';
    const pw = ctx.measureText(str).width + 22;
    const ph = size + 12;
    roundRect(cx - pw / 2, cy - ph / 2, pw, ph, ph / 2);
    ctx.fillStyle = 'rgba(250,241,216,.86)';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = border;
    ctx.stroke();
    text(str, cx, cy + 1, size, color, 'center', 'bold');
  };

  // 港口
  for (let i = 0; i < MAP_PORTS.length; i += 1) {
    const p = MAP_PORTS[i];
    const sx = wpx(p);
    const sy = wpy(p);
    const halo = ctx.createRadialGradient(sx, sy, 2, sx, sy, 52);
    halo.addColorStop(0, 'rgba(91,58,34,.28)');
    halo.addColorStop(1, 'rgba(91,58,34,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(sx - 52, sy - 52, 104, 104);
    ctx.beginPath();
    ctx.arc(sx, sy, 18, 0, Math.PI * 2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(74,49,21,.45)';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(sx, sy, 9, 0, Math.PI * 2);
    ctx.fillStyle = '#5b3a22';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(sx - 2.6, sy - 2.6, 3, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,246,222,.9)';
    ctx.fill();
    pill(PORTS[p.id].name, sx, sy + 46, '#4a3115', 'rgba(91,58,34,.5)', 26);
    addHit(sx - 62, sy - 62, 124, 140, () => {
      mapSel = { type: 'port', id: p.id };
    });
  }

  // 探索小岛（暗礁/无名礁等）
  for (let i = 0; i < EXPLORE_ISLES.length; i += 1) {
    const e = EXPLORE_ISLES[i];
    const ex = wpx(e);
    const ey = wpy(e);
    ctx.beginPath();
    ctx.arc(ex, ey, 7, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(91,58,34,.55)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(ex, ey, 7, 0, Math.PI * 2);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(74,49,21,.55)';
    ctx.stroke();
    ctx.font = '16px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.fillStyle = 'rgba(74,49,21,.75)';
    ctx.textAlign = 'center';
    ctx.fillText(e.name, ex, ey - 12);
  }

  // 雾隐岛
  const mistOk = state.rep >= MIST_ISLE.rep;
  const mgx = wpx(MIST_ISLE);
  const mgy = wpy(MIST_ISLE);
  const mhalo = ctx.createRadialGradient(mgx, mgy, 4, mgx, mgy, 80);
  mhalo.addColorStop(0, mistOk ? 'rgba(47,93,58,.26)' : 'rgba(120,116,104,.14)');
  mhalo.addColorStop(1, 'rgba(47,93,58,0)');
  ctx.fillStyle = mhalo;
  ctx.fillRect(mgx - 80, mgy - 80, 160, 160);
  ctx.beginPath();
  ctx.arc(mgx, mgy, 42, 0, Math.PI * 2);
  ctx.lineWidth = 2;
  ctx.strokeStyle = mistOk ? 'rgba(47,93,58,.42)' : 'rgba(120,116,104,.24)';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(mgx, mgy, 15, 0, Math.PI * 2);
  ctx.fillStyle = mistOk ? '#2f5d3a' : 'rgba(96,100,104,.95)';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = mistOk ? '#1e3f27' : '#6a6a6a';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(mgx - 4, mgy - 3, 4, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(240,250,240,.9)';
  ctx.fill();
  pill(
    '雾隐岛',
    mgx,
    mgy + 52,
    mistOk ? '#274c30' : 'rgba(70,68,64,.95)',
    mistOk ? 'rgba(47,93,58,.55)' : 'rgba(120,116,104,.4)',
    26
  );
  text(
    mistOk ? '副本入口' : '声望 20 解锁',
    mgx,
    mgy - 56,
    20,
    mistOk ? '#2f5d3a' : '#7a5a2a',
    'center',
    'bold'
  );
  addHit(mgx - 70, mgy - 70, 140, 156, () => {
    mapSel = { type: 'mist' };
  });

  // 玩家：双层脉冲 + 朝向射线 + 箭头
  const playerLL = xyToLL(state.pos.x, state.pos.y);
  const px = wpx(playerLL);
  const py = wpy(playerLL);
  const beat = (nowMs() % 2000) / 2000;
  for (let k = 0; k < 2; k += 1) {
    const p2 = (beat + k * 0.5) % 1;
    ctx.beginPath();
    ctx.arc(px, py, 18 + p2 * 44, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(58,122,47,' + (0.45 * (1 - p2)).toFixed(3) + ')';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  const hx = Math.cos(state.heading);
  const hy = Math.sin(state.heading);
  const ray = ctx.createLinearGradient(px, py, px + hx * 96, py + hy * 96);
  ray.addColorStop(0, 'rgba(58,122,47,.65)');
  ray.addColorStop(1, 'rgba(58,122,47,0)');
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.lineTo(px + hx * 96, py + hy * 96);
  ctx.strokeStyle = ray;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(state.heading + Math.PI / 2);
  ctx.beginPath();
  ctx.moveTo(0, -19);
  ctx.lineTo(12, 15);
  ctx.lineTo(0, 8);
  ctx.lineTo(-12, 15);
  ctx.closePath();
  ctx.fillStyle = '#3f8a34';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,250,232,.9)';
  ctx.stroke();
  ctx.restore();
  pill('你', px, py - 42, '#274c30', 'rgba(58,122,47,.5)', 20);

  ctx.restore();

  // 罗盘（左下角）
  const ccx = fx + 74;
  const ccy = fy + fh - 74;
  ctx.beginPath();
  ctx.arc(ccx, ccy, 40, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,250,235,.6)';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(226,184,107,.3)';
  ctx.stroke();
  ctx.strokeStyle = 'rgba(226,184,107,.35)';
  for (let k = 0; k < 4; k += 1) {
    const a = (Math.PI / 2) * k;
    ctx.beginPath();
    ctx.moveTo(ccx + Math.sin(a) * 27, ccy - Math.cos(a) * 27);
    ctx.lineTo(ccx + Math.sin(a) * 33, ccy - Math.cos(a) * 33);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(ccx, ccy - 24);
  ctx.lineTo(ccx + 7, ccy);
  ctx.lineTo(ccx, ccy + 24);
  ctx.lineTo(ccx - 7, ccy);
  ctx.closePath();
  ctx.fillStyle = 'rgba(90,61,30,.85)';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(ccx, ccy - 24);
  ctx.lineTo(ccx + 7, ccy);
  ctx.lineTo(ccx - 7, ccy);
  ctx.closePath();
  ctx.fillStyle = '#d96b52';
  ctx.fill();

  // 图例
  const ly = 952;
  ctx.beginPath();
  ctx.arc(100, ly, 7, 0, Math.PI * 2);
  ctx.fillStyle = '#5b3a22';
  ctx.fill();
  text('港口', 116, ly, 20, 'rgba(90,61,30,.85)');

  ctx.beginPath();
  ctx.arc(214, ly, 7, 0, Math.PI * 2);
  ctx.fillStyle = '#2f5d3a';
  ctx.fill();
  text('雾隐岛', 230, ly, 20, 'rgba(90,61,30,.85)');

  ctx.beginPath();
  ctx.moveTo(360, ly - 8);
  ctx.lineTo(366, ly + 6);
  ctx.lineTo(360, ly + 3);
  ctx.lineTo(354, ly + 6);
  ctx.closePath();
  ctx.fillStyle = '#3f8a34';
  ctx.fill();
  text('你的位置', 374, ly, 20, 'rgba(90,61,30,.85)');

  text('点击港口或岛屿查看详情', 530, ly, 19, 'rgba(120,96,60,.7)');

  // 选中详情卡（点击空白处关闭）
  if (mapSel) drawWorldPortCard(mapSel);

  // 返回按钮（胶囊）
  const bx = 1520;
  const by = 924;
  const bw = 320;
  const bh = 88;
  roundRect(bx, by, bw, bh, bh / 2);
  const bg = ctx.createLinearGradient(bx, by, bx, by + bh);
  bg.addColorStop(0, '#f6da9f');
  bg.addColorStop(1, '#d3a04c');
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(255,246,220,.6)';
  ctx.stroke();
  roundRect(bx + 3, by + 3, bw - 6, 10, 6);
  ctx.fillStyle = 'rgba(255,255,255,.22)';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(bx + 92, by + 34);
  ctx.lineTo(bx + 80, by + 44);
  ctx.lineTo(bx + 92, by + 54);
  ctx.strokeStyle = '#3a2712';
  ctx.lineWidth = 3.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
  text('返回航行', bx + 172, by + bh / 2, 27, '#3a2712', 'center', 'bold');
  addHit(bx, by, bw, bh, () => {
    mapSel = null;
    state.overlay = null;
  });
}

// 世界地图上的港口/岛屿详情卡
function drawWorldPortCard(sel) {
  const isMist = sel.type === 'mist';
  const pid = isMist ? null : sel.id;
  const visited = pid ? portVisited(pid) : false;
  const mistOk = isMist && state.rep >= MIST_ISLE.rep;
  const cw = 580;
  const ch = isMist || !visited ? 310 : 400;
  const cx = 80 + (1760 - cw) / 2;
  const cy = 236;

  // 投影 + 卡片
  roundRect(cx + 4, cy + 10, cw, ch, 22);
  ctx.fillStyle = 'rgba(0,0,0,.42)';
  ctx.fill();
  roundRect(cx, cy, cw, ch, 22);
  const bg = ctx.createLinearGradient(cx, cy, cx, cy + ch);
  bg.addColorStop(0, 'rgba(14,33,48,.97)');
  bg.addColorStop(1, 'rgba(6,16,26,.98)');
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(226,184,107,.4)';
  ctx.stroke();
  roundRect(cx + 3, cy + 3, cw - 6, 8, 6);
  ctx.fillStyle = 'rgba(255,255,255,.05)';
  ctx.fill();

  const name = isMist ? MIST_ISLE.name : PORTS[pid].name;
  text(name, cx + 32, cy + 54, 34, '#f4e3bd', 'left', 'bold');

  const status = isMist ? (mistOk ? '已开放' : '未开放') : visited ? '已探访' : '未探访';
  const stColor = isMist
    ? mistOk
      ? '#9fd08c'
      : '#e08a72'
    : visited
      ? '#9fd08c'
      : 'rgba(201,180,137,.85)';
  ctx.font = 'bold 20px "PingFang SC","Microsoft YaHei",sans-serif';
  const sw = ctx.measureText(status).width + 26;
  roundRect(cx + cw - 88 - sw, cy + 34, sw, 36, 18);
  ctx.fillStyle = 'rgba(10,30,44,.8)';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = stColor;
  ctx.stroke();
  text(status, cx + cw - 88 - sw / 2, cy + 54, 20, stColor, 'center', 'bold');

  // 关闭
  const kx = cx + cw - 32;
  const ky = cy + 36;
  ctx.beginPath();
  ctx.arc(kx, ky, 17, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,.06)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(226,184,107,.3)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(kx - 6, ky - 6);
  ctx.lineTo(kx + 6, ky + 6);
  ctx.moveTo(kx + 6, ky - 6);
  ctx.lineTo(kx - 6, ky + 6);
  ctx.strokeStyle = 'rgba(226,184,107,.85)';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx + 24, cy + 86);
  ctx.lineTo(cx + cw - 24, cy + 86);
  ctx.strokeStyle = 'rgba(226,184,107,.16)';
  ctx.lineWidth = 1;
  ctx.stroke();

  if (isMist) {
    if (mistOk) {
      wrapText(
        '幽灵船副本入口。驾船靠近雾隐岛即可进入，无法通过海图传送。',
        cx + 32,
        cy + 130,
        cw - 64,
        34,
        21,
        '#e6d6ae'
      );
      wrapText(
        '雾中视野受限，建议备足水粮与耐久。',
        cx + 32,
        cy + 210,
        cw - 64,
        34,
        21,
        'rgba(201,180,137,.85)'
      );
    } else {
      text('进入条件', cx + 32, cy + 130, 22, '#c9b489', 'left', 'bold');
      wrapText(
        '声望达到 ' + MIST_ISLE.rep + ' 后开放（当前 ' + state.rep + '）',
        cx + 32,
        cy + 172,
        cw - 64,
        34,
        25,
        '#f2cf83'
      );
      wrapText(
        '完成主线、交易与海战可提升声望；开放后驾船靠近岛屿进入。',
        cx + 32,
        cy + 222,
        cw - 64,
        32,
        19,
        'rgba(201,180,137,.85)'
      );
    }
  } else if (!visited) {
    text('尚未探访', cx + 32, cy + 132, 22, '#c9b489', 'left', 'bold');
    wrapText(
      '驶近该港口即可进入，无进入条件。抵达后可查看当地货物行情与进口/出口作用。',
      cx + 32,
      cy + 172,
      cw - 64,
      34,
      21,
      '#e6d6ae'
    );
  } else {
    const goods = portGoods(pid);
    text('当地行情', cx + 32, cy + 124, 21, '#c9b489', 'left', 'bold');
    const colW = (cw - 64) / 2;
    for (let i = 0; i < goods.length; i += 1) {
      const g = goods[i];
      const gx = cx + 32 + (i % 2) * colW;
      const gy = cy + 162 + Math.floor(i / 2) * 38;
      text(g.name, gx, gy, 20, '#e6d6ae');
      text(String(g.price), gx + colW - 96, gy, 21, '#f4e3bd', 'right', 'bold');
      const tag = goodsTag(g);
      text(tag.label, gx + colW - 82, gy, 17, tag.color, 'left', 'bold');
    }
    const imports = goods.filter((g) => g.role === 'buy').map((g) => g.name);
    const exports = goods.filter((g) => g.role === 'sell').map((g) => g.name);
    const sy2 = cy + 162 + Math.ceil(goods.length / 2) * 38 + 10;
    text('宜买入', cx + 32, sy2, 19, '#9fd08c', 'left', 'bold');
    text(imports.length ? imports.join('、') : '无明显低价货', cx + 104, sy2, 19, '#d9e8cf');
    text('宜卖出', cx + 32, sy2 + 30, 19, '#e08a72', 'left', 'bold');
    text(exports.length ? exports.join('、') : '无明显高价货', cx + 104, sy2 + 30, 19, '#f0d6c6');
    text('买入=低于各港均价 · 卖出=高于各港均价', cx + 32, cy + ch - 26, 16, 'rgba(201,180,137,.6)');
  }

  // 传送按钮（雾隐岛不传送）
  if (!isMist && pid !== state.portId) {
    const cost = CFG.map.teleportWater;
    const canTp = state.water >= cost;
    const tbx = cx + 32;
    const tby = cy + ch - 52;
    const tbw = cw - 64;
    const tbh = 42;
    roundRect(tbx, tby, tbw, tbh, 21);
    const tg = ctx.createLinearGradient(tbx, tby, tbx, tby + tbh);
    tg.addColorStop(0, canTp ? '#f6da9f' : '#8a7a62');
    tg.addColorStop(1, canTp ? '#d3a04c' : '#6a5a42');
    ctx.fillStyle = tg;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = canTp ? 'rgba(255,246,220,.6)' : 'rgba(120,110,90,.4)';
    ctx.stroke();
    text('传送到' + PORTS[pid].name + ' · 水粮 -' + cost, tbx + tbw / 2, tby + 28, 20, canTp ? '#3a2712' : '#bbb', 'center', 'bold');
    addHit(tbx, tby, tbw, tbh, () => {
      teleportToPort(pid);
    });
  } else if (!isMist && pid === state.portId) {
    text('当前所在港口', cx + cw / 2, cy + ch - 24, 19, 'rgba(159,208,140,.8)', 'center', 'bold');
  }

  addHit(cx, cy, cw, ch, () => {});
  addHit(kx - 22, ky - 22, 44, 44, () => {
    mapSel = null;
  });
}

function drawResultOverlay(o) {
  panel(460, 240, 1000, 600, 0.98);
  text(o.title, DW / 2, 330, 42, '#f2cf83', 'center', 'bold');
  const endY = wrapText(o.text, 520, 420, 880, 44, 28, '#e6d6ae');
  if (o.reward) {
    text('奖励：' + o.reward, 520, Math.max(endY + 30, 640), 26, '#f2cf83', 'left', 'bold');
  }
  drawButton(710, 700, 500, 100, '继续', () => {
    const cb = o.onClose;
    state.overlay = null;
    if (cb) cb();
  }, { primary: true, size: 34 });
}

// ---------------------------------------------------------------- 输入

function toDesignPoint(t) {
  if (!t) return null;
  const cx = (t.clientX !== undefined ? t.clientX : t.pageX) * DPR;
  const cy = (t.clientY !== undefined ? t.clientY : t.pageY) * DPR;
  return { x: (cx - ox) / scale, y: (cy - oy) / scale, id: t.identifier === undefined ? 0 : t.identifier };
}

// 平台差异兜底：部分运行时 touchmove 只在 touches 里带坐标
function touchPoints(e) {
  const c = e.changedTouches;
  if (c && c.length) return c;
  return e.touches || [];
}

function idOf(t) {
  return t && t.identifier !== undefined ? t.identifier : 0;
}

function hitButton(p) {
  for (let i = buttons.length - 1; i >= hitFloor; i -= 1) {
    const b = buttons[i];
    if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) return b;
  }
  return null;
}

function screen2dToMapX(x) {
  return clamp(0, MAP_W, ((x - MAP2D.x) / MAP2D.w) * MAP_W);
}

function screen2dToMapY(y) {
  return clamp(0, MAP_H, ((y - MAP2D.y) / MAP2D.h) * MAP_H);
}

function setJoy(p) {
  let dx = (p.x - joy.cx) / joy.r;
  let dy = (p.y - joy.cy) / joy.r;
  const d = Math.hypot(dx, dy);
  if (d > 1) {
    dx /= d;
    dy /= d;
  }
  joy.dx = dx;
  joy.dy = dy;
}

function releaseJoy() {
  joy.id = null;
  joy.active = false;
  joy.dx = 0;
  joy.dy = 0;
  joy.cx = 240;
  joy.cy = 830;
}

function releaseCam() {
  camCtl.id = null;
  camCtl.active = false;
}

// 双指捏合缩放：第一指在右侧镜头区，第二指按下即进入
function startPinch(p) {
  if (pinch.active || !camCtl.active || camCtl.id === p.id) return false;
  const d = Math.hypot(p.x - camCtl.lastX, p.y - camCtl.lastY);
  if (d < 40) return false;
  pinch.active = true;
  pinch.idA = camCtl.id;
  pinch.idB = p.id;
  pinch.ax = camCtl.lastX;
  pinch.ay = camCtl.lastY;
  pinch.bx = p.x;
  pinch.by = p.y;
  pinch.startDist = d;
  pinch.startCam = camDist;
  camCtl.active = false;
  camCtl.id = null;
  return true;
}

// 进入航行时把镜头放在船尾后方；之后镜头方位固定，不再跟随船头
function snapCameraBehind() {
  camCtl.yaw = state.heading + Math.PI;
  camCtl.pitch = 0;
}

// 切场景 / 切视图 / 弹层时清空所有按压态，避免摇杆或环视卡住
function resetInputs() {
  releaseJoy();
  releaseCam();
  pinch.active = false;
  miniSliderId = null;
  state.touch.active = false;
  state.touch.id = null;
}

let lastButtonTap = 0;

tt.onTouchStart(function (e) {
  const list = touchPoints(e);
  for (let i = 0; i < list.length; i += 1) {
    const p = toDesignPoint(list[i]);
    if (!p) continue;
    // 小地图右上滑块优先于“点击展开世界地图”
    if (state.screen === 'explore' && !state.overlay && miniSliderHit(p)) {
      miniSliderId = p.id;
      setMiniAlphaAt(p.x);
      continue;
    }
    // 小地图缩放按钮（－/＋）
    if (state.screen === 'explore' && !state.overlay) {
      const bi = miniBtnHit(p);
      if (bi >= 0) {
        if (bi === 0 && miniZoomIdx > 0) miniZoomIdx -= 1;
        if (bi === 1 && miniZoomIdx < MINI_ZOOMS.length - 1) miniZoomIdx += 1;
        miniPanX = 0;
        miniPanY = 0;
        continue;
      }
    }
    // 小地图视口内按下：启动拖动平移（不弹世界地图、不触发环视）
    if (state.screen === 'explore' && !state.overlay && miniViewHit(p)) {
      miniDragId = p.id;
      miniDragLastX = p.x;
      miniDragLastY = p.y;
      continue;
    }
    const b = hitButton(p);
    if (b) {
      // 防止模拟器/重复事件导致同一次点击触发两次
      const tapAt = nowMs();
      if (tapAt - lastButtonTap >= 120) {
        lastButtonTap = tapAt;
        b.fn();
      }
      continue;
    }
    if (state.screen !== 'explore' || state.overlay) continue;

    // 左侧下半屏：浮动摇杆，按下点即摇杆中心（限制在屏内）
    if (p.x < DW * 0.45 && p.y > 260) {
      if (joy.id === null) {
        joy.id = p.id;
        joy.active = true;
        joy.cx = clamp(joy.r + 24, DW * 0.45 - joy.r - 24, p.x);
        joy.cy = clamp(joy.r + 24, DH - joy.r - 24, p.y);
        setJoy(p);
        state.touch.active = false;
        state.touch.id = null;
      }
      continue;
    }

    // 右侧拖动环视（仅 3D）；第二指按下进入双指缩放
    if (state.view3d) {
      if (startPinch(p)) continue;
      if (camCtl.id === null) {
        camCtl.id = p.id;
        camCtl.active = true;
        camCtl.lastX = p.x;
        camCtl.lastY = p.y;
      }
      continue;
    }

    // 2D 兜底：点海面 / 港口自动驶向
    state.touch = { active: true, x: screen2dToMapX(p.x), y: screen2dToMapY(p.y), id: p.id };
  }
});

tt.onTouchMove(function (e) {
  if (state.screen !== 'explore' || state.overlay) return;
  const list = touchPoints(e);
  for (let i = 0; i < list.length; i += 1) {
    const p = toDesignPoint(list[i]);
    if (!p) continue;
    if (miniSliderId !== null && p.id === miniSliderId) {
      setMiniAlphaAt(p.x);
      continue;
    }
    // 小地图拖动平移：仅当手指仍在视口内才生效（拖出即交还控制）
    if (miniDragId !== null && p.id === miniDragId && miniViewHit(p)) {
      const zr = miniZoomRange();
      const dx = (p.x - miniDragLastX) / MINI_VIEW.w * zr;
      const dy = (p.y - miniDragLastY) / MINI_VIEW.h * zr;
      miniPanX = clamp(-zr, zr, miniPanX - dx);
      miniPanY = clamp(-zr, zr, miniPanY - dy);
      miniDragLastX = p.x;
      miniDragLastY = p.y;
      continue;
    }
    if (miniDragId !== null && p.id === miniDragId && !miniViewHit(p)) {
      miniDragId = null;
      continue;
    }
    if (joy.active && p.id === joy.id) {
      setJoy(p);
      continue;
    }
    if (pinch.active && (p.id === pinch.idA || p.id === pinch.idB)) {
      if (p.id === pinch.idA) {
        pinch.ax = p.x;
        pinch.ay = p.y;
      } else {
        pinch.bx = p.x;
        pinch.by = p.y;
      }
      const d = Math.hypot(pinch.ax - pinch.bx, pinch.ay - pinch.by);
      if (d > 20) camDist = clamp(1600, 5200, (pinch.startCam * pinch.startDist) / d);
      continue;
    }
    if (camCtl.active && p.id === camCtl.id) {
      camCtl.yaw += (p.x - camCtl.lastX) * 0.0045;
      if (camCtl.yaw > Math.PI) camCtl.yaw -= Math.PI * 2;
      if (camCtl.yaw < -Math.PI) camCtl.yaw += Math.PI * 2;
      camCtl.pitch = clamp(-1.1, 1.2, camCtl.pitch + (p.y - camCtl.lastY) * 0.0028);
      camCtl.lastX = p.x;
      camCtl.lastY = p.y;
      continue;
    }
    if (state.touch.active && state.touch.id === p.id) {
      state.touch.x = screen2dToMapX(p.x);
      state.touch.y = screen2dToMapY(p.y);
    }
  }
});

// 以「剩余触点」为准释放，touchend 丢失 changedTouches 时也不会卡住
function releaseTouch(e) {
  const remaining = e.touches || [];
  if (remaining.length === 0) {
    // 仅释放按压态，镜头角度保持不变
    releaseJoy();
    releaseCam();
    pinch.active = false;
    state.touch.active = false;
    state.touch.id = null;
    if (miniSliderId !== null) {
      miniSliderId = null;
      saveState();
    }
    miniDragId = null;
    return;
  }
  const alive = {};
  for (let i = 0; i < remaining.length; i += 1) alive[idOf(remaining[i])] = true;
  if (miniSliderId !== null && !alive[miniSliderId]) {
    miniSliderId = null;
    saveState();
  }
  if (joy.id !== null && !alive[joy.id]) releaseJoy();
  if (camCtl.id !== null && !alive[camCtl.id]) releaseCam();
  if (pinch.active && ((pinch.idA !== null && !alive[pinch.idA]) || (pinch.idB !== null && !alive[pinch.idB]))) {
    pinch.active = false;
  }
  if (state.touch.active && state.touch.id != null && !alive[state.touch.id]) {
    state.touch.active = false;
  }
}

tt.onTouchEnd(releaseTouch);
try {
  tt.onTouchCancel(releaseTouch);
} catch (e) {}

try {
  tt.onHide(function () {
    resetInputs();
    saveState();
  });
} catch (e) {}

// ---------------------------------------------------------------- 主循环

let lastTime = nowMs();
let lastDt = 0.033;

function update(dt) {
  if (state.screen === 'explore' && !state.overlay) updateExplore(dt);
}

function draw() {
  buttons = [];
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#08121a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);
  ctx.beginPath();
  ctx.rect(0, 0, DW, DH);
  ctx.clip();

  if (state.screen === 'splash') drawSplash();
  else if (state.screen === 'explore') drawExplore();
  else if (state.screen === 'battle') drawBattle();
  else if (state.screen === 'dungeon') drawDungeon();
  else drawPort();

  const baseCount = buttons.length;
  if (state.overlay) drawOverlay();
  hitFloor = state.overlay ? baseCount : 0;

  drawToast();
  ctx.restore();
}

const raf =
  typeof requestAnimationFrame === 'function'
    ? requestAnimationFrame
    : function (cb) {
        setTimeout(function () {
          cb(nowMs());
        }, 16);
      };

function loop() {
  const now = nowMs();
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  lastDt = dt;
  update(dt);
  draw();
  raf(loop);
}

// 调试探针：供 IDE 自动化读取，不参与玩法
try {
  globalThis.__boatSeaDebug = {
    getState: function () {
      return JSON.parse(JSON.stringify(state));
    },
    getLayout: function () {
      return { scale: scale, ox: ox, oy: oy, cw: canvas.width, ch: canvas.height, screen: state.screen };
    },
    getButtons: function () {
      return buttons.map(function (b) {
        return { x: b.x, y: b.y, w: b.w, h: b.h };
      });
    },
  };
} catch (e) {}

console.log('[boat-sea] ready');
loop();
