/* 纵横四海 · 竖版可点按原型
 * 核心闭环：海图航行 → 港口交易/补给 → 随机海战 → 雾隐岛副本
 * 所有数值集中在 CFG / GOODS / PORTS / DUNGEON，方便后续调参与移植。
 */
'use strict';

// ---------------------------------------------------------------- 配置

const CFG = {
  sail: {
    baseCost: 15,
    nav: 25,
    navReduction: 0.15,
    wind: { 顺风: 0.8, 无风: 1.0, 逆风: 1.3 },
    eventRate: 0.35,
    battleRateInEvent: 0.6,
  },
  economy: {
    // P0：敏感度回调到 0.004，并对单笔成交计滑点，避免整批买卖绕过私密物价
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
  battle: {
    maxRounds: 5,
    moraleDiv: 3,
    // 玩家打敌方船的耐久系数保持不变，另设受击系数降低玩家耐久损耗
    durFactor: 0.9,
    incomingDurFactor: 0.7,
    skillMult: 1.5,
    playerMorale: 100,
    damagePerSailor: 2.2,
    skillLevel: 2,
    turnFactor: 0.6,
    dodgeFactor: 0.4,
  },
  dock: {
    repairPerPoint: 2.5,
    waterUnitPrice: 2,
    waterBatch: 30,
    waterMax: 100,
    crewCap: 60,
  },
};

const GOODS = {
  porcelain: { name: '瓷器', icon: 'goods_porcelain', weight: 1.0 },
  freshFish: { name: '鲜鱼', icon: 'goods_fresh_fish', weight: 0.5 },
  spice: { name: '香料', icon: 'goods_spice', weight: 0.6 },
  silk: { name: '丝绸', icon: 'goods_silk', weight: 0.8 },
  tea: { name: '茶叶', icon: 'goods_tea', weight: 0.7 },
  spirit: { name: '烈酒', icon: 'goods_spirit', weight: 1.2 },
  gem: { name: '宝石', icon: 'goods_gem', weight: 0.2, rare: true },
};

const PORTS = {
  quanzhou: {
    name: '旧港',
    prices: { porcelain: 100, tea: 60, silk: 140, spice: 85, spirit: 50, freshFish: 28 },
  },
  ningbo: {
    name: '云帆城',
    prices: { porcelain: 115, tea: 50, silk: 150, spice: 100, freshFish: 30 },
  },
  guangzhou: {
    name: '南舶城',
    prices: { porcelain: 90, tea: 75, silk: 120, spice: 80, freshFish: 28, spirit: 55 },
  },
  ryukyu: {
    name: '琉光城',
    prices: { porcelain: 130, tea: 45, silk: 165, spice: 70, gem: 600 },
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
};

// 港口传送规则：现在免费；后期把 item 改成道具 id（如 teleport_talisman）即可按数量消耗
const TELEPORT_RULE = { item: null, qty: 0, name: '传送符' };

const SHIPS = {
  shachuan: {
    name: '沙船',
    role: '商船 · 均衡',
    img: 'ship_merchant',
    dur: 100,
    cap: 34,
    crewCap: 60,
    speed: 380,
    cannon: 1.0,
    board: 1.0,
    waterRate: 0.8,
    buyDiscount: 0.05,
    price: 0,
    rep: 0,
    ability: { id: 'tailwind', name: '顺风', desc: '航行水粮消耗 -20%，港口买入价 -5%' },
    fx: '普通白色尾流',
  },
  fuchuan: {
    name: '福船',
    role: '战船 · 火力',
    img: 'ship_pirate',
    dur: 130,
    cap: 24,
    crewCap: 70,
    speed: 350,
    cannon: 1.25,
    board: 1.0,
    waterRate: 1.0,
    buyDiscount: 0,
    price: 1800,
    rep: 20,
    ability: { id: 'salvo', name: '舷侧齐射', desc: '首个炮击回合伤害 ×1.5；受接舷伤害 -10%' },
    fx: '炮口火光与黑烟',
  },
  kuaixie: {
    name: '快蟹船',
    role: '快船 · 机动',
    img: 'ship_merchant',
    dur: 80,
    cap: 18,
    crewCap: 45,
    speed: 500,
    cannon: 0.9,
    board: 0.85,
    waterRate: 1.0,
    buyDiscount: 0,
    price: 1400,
    rep: 10,
    ability: { id: 'gale', name: '疾风', desc: '转向时额外减伤 15%；航速极快' },
    fx: '长尾迹与急转水花',
  },
  louchuan: {
    name: '楼船',
    role: '重船 · 防御',
    img: 'ship_pirate',
    dur: 170,
    cap: 40,
    crewCap: 90,
    speed: 300,
    cannon: 1.1,
    board: 1.3,
    waterRate: 1.0,
    buyDiscount: 0,
    price: 3200,
    rep: 40,
    ability: { id: 'iron', name: '铁壁', desc: '首次受伤 -30%；接舷伤害 +30%' },
    fx: '厚重船影与撞角浪',
  },
  ghost: {
    name: '幽灵船',
    role: '特殊 · 雾战',
    img: 'ship_ghost',
    dur: 110,
    cap: 28,
    crewCap: 60,
    speed: 420,
    cannon: 1.15,
    board: 1.15,
    waterRate: 1.0,
    buyDiscount: 0,
    price: 0,
    rep: 0,
    ability: { id: 'mist', name: '迷雾', desc: '开战敌方士气 -15，首回合免疫一次伤害' },
    fx: '青绿雾尾与半透明帆',
  },
};

const SAILORS = {
  gunner: { name: '炮手', img: 'char_gunner', cost: 60, desc: '炮击伤害来源' },
  boarder: { name: '接舷兵', img: 'char_boarder', cost: 70, desc: '接舷伤害来源' },
  rigger: { name: '操帆手', img: 'char_rigger', cost: 50, desc: '转向与操帆' },
};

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

const BEATS = { cannon: 'board', board: 'turn', turn: 'cannon' };
const TACTIC_LABEL = { cannon: '炮击', board: '接舷', turn: '转向' };

// ---------------------------------------------------------------- 主线任务
// 线性主线 Q01→Q19：前一个完成才开放下一个；check 全部复用现有状态/事件计数，
// 新增任务只需在这里加一条，无需改流程代码。action 用于引导模式的一键指引。
const QUESTS = [
  {
    id: 'Q01',
    chapter: '序章',
    name: '领牌出海',
    goal: '在港口领取通行牌',
    story: '市舶司小吏把通行牌塞进你手里：「牌子拿好，近岸先跑，别往雾里去。」',
    doneText: '小吏把通行牌塞给你：「先在近岸跑熟，别急着往雾里去。」',
    reward: { gold: 100, water: 20 },
    check: () => state.quest.stats.portVisits >= 1,
  },
  {
    id: 'Q02',
    chapter: '序章',
    name: '首笔生意',
    goal: '在任意港口买入 1 件货物',
    story: '买入价已含 5% 加价，先看清行情再下手。',
    doneText: '你买下了第一件货。买入价里已经含了 5% 加价。',
    reward: { gold: 50, rep: 2 },
    action: { type: 'trade', goods: 'tea', label: '去买入' },
    progress: () => `买入 ${Math.min(state.quest.stats.buys, 1)}/1`,
    check: () => state.quest.stats.buys >= 1,
  },
  {
    id: 'Q03',
    chapter: '序章',
    name: '第一桶金',
    goal: '完成 1 次盈利卖出',
    story: '港口商人：「低买高卖，你算开了窍。」',
    doneText: '这一趟赚了。低买高卖，你算开了窍。',
    reward: { gold: 100, rep: 3 },
    action: { type: 'trade', auto: 'cargo', label: '去卖出' },
    progress: () => `盈利卖出 ${Math.min(state.quest.stats.profitSells, 1)}/1`,
    check: () => state.quest.stats.profitSells >= 1,
  },
  {
    id: 'Q04',
    chapter: '序章',
    name: '看懂行情',
    goal: '卖出后再查看该港该货的收购价',
    story: '你刚卖过的货，这里收购价已经变低了——这就是信息差。',
    doneText: '你亲眼看到：自己卖出的货，收购价被压低了。',
    reward: { gold: 50 },
    action: { type: 'trade', auto: 'lastSold', label: '看行情' },
    progress: () => `回看 ${Math.min(state.quest.stats.priceChecks, 1)}/1`,
    check: () => state.quest.stats.priceChecks >= 1,
  },
  {
    id: 'Q05',
    chapter: '序章',
    name: '招兵买马',
    goal: '招募至少 1 名水手',
    story: '每日要付薪水，付不起全员掉士气。',
    doneText: '新水手上了船。记住：每天都要付薪水。',
    reward: { gold: 80 },
    action: { type: 'recruit', label: '去招募' },
    progress: () => `招募 ${Math.min(state.quest.stats.hires, 1)}/1`,
    check: () => state.quest.stats.hires >= 1,
  },
  {
    id: 'Q06',
    chapter: '第一幕',
    name: '攒下船钱',
    goal: '现金达到 1400 金',
    story: '码头船工：「钱够了就挑条船，快蟹轻快、福船能打。」',
    doneText: '船工拍了拍你的肩：「钱够了，去挑条船吧。」',
    reward: { rep: 5 },
    action: { type: 'ships', label: '看船价' },
    progress: () => `现金 ${state.gold}/1400`,
    check: () => state.gold >= 1400,
  },
  {
    id: 'Q07',
    chapter: '第一幕',
    name: '选船出海',
    goal: '购入快蟹船或福船',
    story: '船型能力首次弹出说明卡：快蟹走机动，福船走火力。',
    doneText: '你有了第二条船。旧船留在船坞，按用途换乘。',
    reward: { rep: 5 },
    action: { type: 'ships', label: '去换船' },
    check: () => state.ownedShips.includes('kuaixie') || state.ownedShips.includes('fuchuan'),
  },
  {
    id: 'Q08',
    chapter: '第一幕',
    name: '商道初见',
    goal: '累计完成 3 次卖出',
    story: '海商联盟：「讲信义的人，商道才走得远。」',
    doneText: '三个来回跑下来，商道对你不再陌生。',
    reward: { gold: 200, rep: 5 },
    action: { type: 'trade', auto: 'cargo', label: '继续跑商' },
    progress: () => `卖出 ${Math.min(state.quest.stats.sells, 3)}/3`,
    check: () => state.quest.stats.sells >= 3,
  },
  {
    id: 'Q09',
    chapter: '第一幕',
    name: '第一次遭遇',
    goal: '打赢 1 场海战',
    story: '炮击克接舷，接舷克转向，转向克炮击——三选一暗选。',
    doneText: '你第一次靠三角克制赢下海战。',
    reward: { gold: 200, rep: 3 },
    action: { type: 'depart', label: '出海' },
    progress: () => `胜场 ${Math.min(state.quest.stats.wins, 1)}/1`,
    check: () => state.quest.stats.wins >= 1,
  },
  {
    id: 'Q10',
    chapter: '第二幕',
    name: '声望立名',
    goal: '声望达到 20，开启迷雾群岛',
    story: '老船长：「雾里有古船，也有活人别碰的东西。」',
    doneText: '你的名号传到了雾区，迷雾群岛海图已开启。',
    reward: { region: 'dongnanya', rep: 5 },
    action: { type: 'worldmap', label: '看海图' },
    progress: () => `声望 ${state.rep}/20`,
    check: () => state.rep >= 20,
  },
  {
    id: 'Q11',
    chapter: '第二幕',
    name: '雾中抉择',
    goal: '通关雾隐岛副本 1 次',
    story: '副本记忆开始记录你的选择。',
    doneText: '雾隐岛记住了你这次的选择。',
    reward: { gold: 300, rep: 5 },
    action: { type: 'dungeon', label: '去雾隐岛' },
    progress: () => `通关 ${Math.min(state.quest.stats.dungeonClears, 1)}/1`,
    check: () => state.quest.stats.dungeonClears >= 1,
  },
  {
    id: 'Q12',
    chapter: '第二幕',
    name: '铁壁换装',
    goal: '购入楼船',
    story: '船坞：「楼船慢，但挨揍是真扛。」',
    doneText: '楼船入坞。正面换血，你现在有了底气。',
    reward: { rep: 8 },
    action: { type: 'ships', label: '去换船' },
    check: () => state.ownedShips.includes('louchuan'),
  },
  {
    id: 'Q13',
    chapter: '第二幕',
    name: '三探迷雾',
    goal: '雾隐岛副本通关 3 次',
    story: '为招募义侠船长铺垫：他看的是你在雾里的选择。',
    doneText: '三探迷雾，你在雾区已经有了名字。',
    reward: { gold: 400, rep: 5 },
    action: { type: 'dungeon', label: '再探迷雾' },
    progress: () => `通关 ${Math.min(state.quest.stats.dungeonClears, 3)}/3`,
    check: () => state.quest.stats.dungeonClears >= 3,
  },
  {
    id: 'Q14',
    chapter: '第三幕',
    name: '幽灵传闻',
    goal: '击败幽灵船',
    story: '它不是怪物，是百年前失踪的官船。',
    doneText: '幽灵船沉入雾中。你隐约觉得，它还在等一个归航的理由。',
    reward: { gold: 300, rep: 10 },
    action: { type: 'depart', label: '寻幽灵船' },
    progress: () => `击败 ${Math.min(state.quest.stats.ghostWins, 1)}/1`,
    check: () => state.quest.stats.ghostWins >= 1,
  },
  {
    id: 'Q15',
    chapter: '第三幕',
    name: '幽灵归航',
    goal: '获得幽灵船',
    story: '维修费 +50%，但雾里再没有船敢拦你。',
    doneText: '幽灵船挂上了你的旗。雾中古船，终于有了归处。',
    reward: { rep: 10 },
    action: { type: 'ships', label: '查看船坞' },
    check: () => state.ownedShips.includes('ghost'),
  },
  {
    id: 'Q16',
    chapter: '第三幕',
    name: '义侠来投',
    goal: '声望 ≥ 50 且雾隐岛通关 3 次',
    story: '义侠船长：「你在雾里没趁乱下手，我跟你走。」',
    doneText: '义侠船长登船，你的船队多了一面旗。',
    reward: { captain: 'yixia', rep: 10 },
    progress: () => `声望 ${state.rep}/50 · 通关 ${Math.min(state.quest.stats.dungeonClears, 3)}/3`,
    check: () => state.rep >= 50 && state.quest.stats.dungeonClears >= 3,
  },
  {
    id: 'Q17',
    chapter: '终幕',
    name: '远洋扬帆',
    goal: '声望 ≥ 60 并在琉光城完成 1 次交易',
    story: '黑帆盟在远洋航线上盯着高价值货。',
    doneText: '远洋航线打通，你也正式被黑帆盟盯上了。',
    reward: { gold: 500, rep: 10 },
    action: { type: 'depart', label: '远洋跑商' },
    progress: () => `声望 ${state.rep}/60 · 琉光城交易 ${state.quest.stats.portTrades.ryukyu || 0}/1`,
    check: () => state.rep >= 60 && (state.quest.stats.portTrades.ryukyu || 0) >= 1,
  },
  {
    id: 'Q18',
    chapter: '终幕',
    name: '名动七海',
    goal: '声望 ≥ 80 且拥有 3 艘船',
    story: '三方势力都开始认得你的船旗。',
    doneText: '你的船旗三方都认得，名动七海。',
    reward: { gold: 1000, rep: 5 },
    action: { type: 'quests', label: '看主线' },
    progress: () => `声望 ${state.rep}/80 · 船只 ${state.ownedShips.length}/3`,
    check: () => state.rep >= 80 && state.ownedShips.length >= 3,
  },
  {
    id: 'Q19',
    chapter: '终幕',
    name: '纵横四海',
    goal: '声望 100 且集齐 5 艘船',
    story: '主线收束，转入自由经营；P3 势力争霸预告。',
    doneText: '五船齐备，七海闻名。纵横四海，主线完结。',
    reward: { title: '纵横四海' },
    progress: () => `声望 ${state.rep}/100 · 船只 ${state.ownedShips.length}/5`,
    check: () => state.rep >= 100 && state.ownedShips.length >= 5,
  },
];

const LEGACY_SAVE_KEY = 'boat_sea_proto_v1';
let SAVE_KEY = LEGACY_SAVE_KEY;

// ---------------------------------------------------------------- 用户系统

const ACCOUNT_KEY = 'boat_sea_account_v1';

// 当前阶段所有账号均为 GM 权限，功能全部开放
const USERS = [
  { username: 'test', password: 'test', role: 'GM', label: '测试船主' },
  { username: 'admin', password: 'admin', role: 'GM', label: '管理员' },
];

let currentUser = null;

function userSaveKey(username) {
  return `${LEGACY_SAVE_KEY}::${username}`;
}

function findUser(username) {
  return USERS.find((u) => u.username === username) || null;
}

// GM 拥有全部权限；后续可按权限点做限制
function can(perm) {
  if (!currentUser) return false;
  if (currentUser.role === 'GM') return true;
  return (currentUser.perms || []).includes(perm);
}
window.can = can;

function doLogin() {
  const nameEl = document.getElementById('login-user');
  const passEl = document.getElementById('login-pass');
  const errEl = document.getElementById('login-err');
  const username = (nameEl && nameEl.value || '').trim();
  const password = (passEl && passEl.value || '').trim();
  const user = findUser(username);
  if (!user || user.password !== password) {
    if (errEl) errEl.textContent = '账号或密码错误';
    return;
  }
  currentUser = user;
  localStorage.setItem(ACCOUNT_KEY, username);

  const key = userSaveKey(username);
  // 首次登录 test 时承接旧版单存档，避免试玩进度丢失
  if (!localStorage.getItem(key) && username === 'test') {
    const legacy = localStorage.getItem(LEGACY_SAVE_KEY);
    if (legacy) localStorage.setItem(key, legacy);
  }
  SAVE_KEY = key;
  state = loadState() || defaultState();
  renderSplash();
}

function doLogout() {
  currentUser = null;
  localStorage.removeItem(ACCOUNT_KEY);
  SAVE_KEY = LEGACY_SAVE_KEY;
  state = defaultState();
  ui.modal = null;
  if (explore.raf) {
    cancelAnimationFrame(explore.raf);
    explore.raf = null;
  }
  if (window.Explore3D) Explore3D.set(false);
  renderLogin();
}

function applySavedAccount() {
  const saved = localStorage.getItem(ACCOUNT_KEY);
  const user = saved ? findUser(saved) : null;
  if (!user) return false;
  currentUser = user;
  SAVE_KEY = userSaveKey(user.username);
  state = loadState() || defaultState();
  return true;
}


// 前期测试开关：开启后金币与声望始终充足（正式版改成 false 即可）
const TEST_MODE = false;
const TEST_GOLD = 999999;

// ---------------------------------------------------------------- 状态

function defaultState() {
  return {
    version: 4,
    gold: 500,
    water: 60,
    rep: 0,
    dur: 100,
    maxDur: 100,
    cap: 34,
    shipId: 'shachuan',
    ownedShips: ['shachuan'],
    ghostUnlocked: false,
    regions: {},
    cargo: {},
    cargoCost: {},
    // 鲜鱼保鲜起点：买入时刷新，5 分钟降 10%，归零腐坏
    freshFishAt: null,
    sailors: { gunner: 6, boarder: 6, rigger: 6 },
    privateNet: {},
    globalOff: {},
    pos: null,
    view3d: false,
    pitch3d: 1, // 已固定为 60° 俯视，此字段仅保留兼容旧存档
    location: { type: 'port', id: 'quanzhou' },
    visitedDungeon: false,
    day: 1,
    log: ['你在旧港醒来，船上还有 500 金币。'],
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
        wins: 0,
        dungeonClears: 0,
        ghostWins: 0,
        priceChecks: 0,
        lastSoldKey: null,
        soldKeys: {},
        portTrades: {},
      },
    },
  };
}

function loadState() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    if (!s || (s.version !== 2 && s.version !== 3 && s.version !== 4)) return null;
    const d = defaultState();
    const merged = Object.assign(d, s, {
      sailors: Object.assign(d.sailors, s.sailors || {}),
      cargo: s.cargo || {},
      cargoCost: s.cargoCost || {},
      privateNet: s.privateNet || {},
      globalOff: s.globalOff || {},
      pos: s.pos || d.pos,
      location: s.location || d.location,
      log: Array.isArray(s.log) ? s.log : d.log,
      ownedShips: Array.isArray(s.ownedShips) && s.ownedShips.length ? s.ownedShips : ['shachuan'],
      regions: s.regions || {},
    });
    // 旧存档没有 quest 字段：补默认值并深合并统计项，避免覆盖已记录进度
    const qd = defaultState().quest;
    const qs = s.quest || {};
    merged.quest = Object.assign({}, qd, qs, {
      done: Object.assign({}, qs.done || {}),
      stats: Object.assign({}, qd.stats, qs.stats || {}, {
        soldKeys: Object.assign({}, (qs.stats || {}).soldKeys || {}),
        portTrades: Object.assign({}, (qs.stats || {}).portTrades || {}),
      }),
    });
    if (s.version === 2) {
      merged.shipId = 'shachuan';
      merged.ghostUnlocked = false;
    }
    // v4：世界从 16000 扩到 64000，旧存档坐标等比放大
    if (s.version < 4 && merged.pos) {
      merged.pos = {
        x: Math.max(80, Math.min(63920, merged.pos.x * 4)),
        y: Math.max(80, Math.min(63920, merged.pos.y * 4)),
      };
    }
    merged.version = 4;
    if (!SHIPS[merged.shipId]) merged.shipId = 'shachuan';
    const sh = SHIPS[merged.shipId];
    merged.maxDur = sh.dur;
    merged.cap = sh.cap;
    merged.dur = Math.max(1, Math.min(sh.dur, Math.round(merged.dur)));
    return merged;
  } catch (e) {
    return null;
  }
}

let state = loadState() || defaultState();

function applyTestResources() {
  if (!TEST_MODE) return;
  if (state.gold < TEST_GOLD) state.gold = TEST_GOLD;
  if (state.rep < 100) state.rep = 100;
}

applyTestResources();

// 幽灵船改为副本掉落（Q15）：不再开局直接解锁，击败沼泽中的幽灵船后发放
function unlockGhostShip() {
  state.ghostUnlocked = true;
  if (!state.ownedShips.includes('ghost')) state.ownedShips.push('ghost');
}

function currentShip() {
  return SHIPS[state.shipId] || SHIPS.shachuan;
}

// 换船后同步耐久 / 舱容上限，keepRatio 为 true 时按原耐久比例折算
function syncShipLimits(keepRatio) {
  const sh = currentShip();
  const ratio = keepRatio && state.maxDur > 0 ? state.dur / state.maxDur : 1;
  state.maxDur = sh.dur;
  state.cap = sh.cap;
  state.dur = keepRatio
    ? clamp(1, sh.dur, Math.round(sh.dur * ratio))
    : Math.min(state.dur, sh.dur);
}

const ui = {
  screen: 'splash',
  trade: null,
  battle: null,
  dungeon: null,
  resultCb: null,
};

// ---------------------------------------------------------------- 工具

const clamp = (min, max, v) => Math.max(min, Math.min(max, v));
const $stage = document.getElementById('stage');
const screens = {
  map: document.getElementById('screen-map'),
  explore: document.getElementById('screen-explore'),
  port: document.getElementById('screen-port'),
  battle: document.getElementById('screen-battle'),
  dungeon: document.getElementById('screen-dungeon'),
};

function save() {
  applyTestResources();
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(state));
  } catch (e) {
    /* 忽略隐私模式下的写入失败 */
  }
  questTick();
}

function addLog(msg) {
  state.log.unshift(`第${state.day}天 · ${msg}`);
  state.log = state.log.slice(0, 40);
  save();
}

function cargoCount() {
  return Object.values(state.cargo).reduce((a, b) => a + b, 0);
}

function cargoWeight() {
  return Object.entries(state.cargo).reduce(
    (sum, [gid, qty]) => sum + (GOODS[gid] ? GOODS[gid].weight : 1) * qty,
    0
  );
}

function totalSailors() {
  return Object.values(state.sailors).reduce((a, b) => a + b, 0);
}

function nearestPort(pos) {
  buildWorld();
  const ports = LOCATIONS.filter((l) => l.type === 'port');
  if (!pos) return ports[0];
  return ports.reduce((a, b) =>
    Math.hypot(a.anchor.x - pos.x, a.anchor.y - pos.y) <=
    Math.hypot(b.anchor.x - pos.x, b.anchor.y - pos.y)
      ? a
      : b
  );
}

function repText() {
  if (state.rep >= 50) return '声望：尊敬的商人';
  if (state.rep <= -50) return '声望：不受欢迎';
  return '声望：普通商人';
}

// ---------------------------------------------------------------- 主线与引导模式

function currentQuest() {
  return QUESTS[state.quest.idx] || null;
}

function overlayOpen() {
  const ov = document.getElementById('overlay');
  return !!ov && ov.classList.contains('show');
}

function questRewardText(reward) {
  const r = reward || {};
  const parts = [];
  if (r.gold) parts.push(`金币 ${r.gold > 0 ? '+' : ''}${r.gold}`);
  if (r.water) parts.push(`水粮 +${r.water}`);
  if (r.rep) parts.push(`声望 ${r.rep > 0 ? '+' : ''}${r.rep}`);
  if (r.region) parts.push('海图「迷雾群岛」');
  if (r.captain) parts.push('船长「义侠船长」');
  if (r.title) parts.push(`称号「${r.title}」`);
  return parts.length ? parts.join(' · ') : '无';
}

function grantQuestReward(reward) {
  const r = reward || {};
  if (r.gold) state.gold = Math.max(0, state.gold + r.gold);
  if (r.water) state.water = clamp(0, CFG.dock.waterMax, state.water + r.water);
  if (r.rep) state.rep = clamp(-100, 100, state.rep + r.rep);
  if (r.region) state.regions[r.region] = true;
  if (r.captain) state.captain = r.captain;
  if (r.title) state.title = r.title;
}

// 每次存档时检查当前任务；guard 防止奖励发放过程中的递归检查
let questBusy = false;

function questTick() {
  if (!state.quest || questBusy) return;
  let last = null;
  let guard = 0;
  while (guard++ < QUESTS.length) {
    const q = QUESTS[state.quest.idx];
    if (!q || state.quest.done[q.id] || !q.check()) break;
    questBusy = true;
    grantQuestReward(q.reward);
    state.quest.done[q.id] = true;
    state.quest.idx += 1;
    addLog(`主线完成：${q.id} ${q.name} · ${questRewardText(q.reward)}`);
    questBusy = false;
    last = q;
  }
  if (!last) return;
  toast(`主线完成：${last.name}`);
  if (state.quest.guide && ui.screen !== 'battle' && !overlayOpen()) {
    showResult(
      `主线完成 · ${last.name}`,
      `${last.doneText || last.story}<div style="margin-top:16px;color:#8b5c2e">奖励：${questRewardText(
        last.reward
      )}</div>`,
      null
    );
  }
}

// 港口内的主线任务条：显示当前目标、进度与一键引导按钮
function questBarHTML() {
  if (!state.quest.guide) return '';
  const q = currentQuest();
  if (!q) {
    return `<div class="quest-bar"><div class="quest-main" data-act="openQuests">
      <div class="quest-chapter">主线完结</div>
      <div class="quest-name">纵横四海</div>
      <div class="quest-goal">七海闻名，转入自由经营</div>
    </div></div>`;
  }
  const prog = q.progress ? ` · ${q.progress()}` : '';
  return `<div class="quest-bar">
    <div class="quest-main" data-act="openQuests">
      <div class="quest-chapter">主线 ${q.chapter} · ${q.id}</div>
      <div class="quest-name">${q.name}</div>
      <div class="quest-goal">${q.goal}${prog}</div>
    </div>
    ${q.action ? `<button class="quest-cta" data-act="guideAction">${q.action.label}</button>` : ''}
  </div>`;
}

// 航行时的精简任务提示
function questChipHTML() {
  if (!state.quest.guide) return '';
  const q = currentQuest();
  if (!q) {
    return `<div class="quest-chip" data-act="openQuests">
      <div class="qc-title">主线完结 · 纵横四海</div>
      <div class="qc-goal">转入自由经营</div>
    </div>`;
  }
  const prog = q.progress ? ` · ${q.progress()}` : '';
  return `<div class="quest-chip" data-act="openQuests">
    <div class="qc-title">主线 · ${q.name}</div>
    <div class="qc-goal">${q.goal}${prog}</div>
  </div>`;
}

function openQuests() {
  const st = state.quest;
  const rows = QUESTS.map((q, i) => {
    const done = !!st.done[q.id];
    const cur = i === st.idx;
    const cls = done ? 'done' : cur ? 'current' : 'locked';
    const status = done ? '已完成' : cur ? '进行中' : '未解锁';
    const detail =
      cur || done
        ? `<div class="qi-goal">${q.goal}${q.progress ? ' · ' + q.progress() : ''}</div>
           <div class="qi-story">${q.story}</div>`
        : '';
    return `<div class="quest-item ${cls}">
      <div class="qi-head">
        <span><span class="qi-id">${q.id} · ${q.chapter}</span> ${q.name}</span>
        <span class="qi-status">${status}</span>
      </div>
      ${detail}
      ${cur ? `<div class="qi-goal">奖励：${questRewardText(q.reward)}</div>` : ''}
    </div>`;
  }).join('');

  const doneCount = Object.keys(st.done).length;
  openModal(
    `<div class="modal-title">主线任务</div>
     <div class="modal-line" style="text-align:center">进度 ${doneCount} / ${QUESTS.length} · ${
      st.guide ? '引导模式已开启' : '引导模式已关闭'
    }</div>
     <div class="quest-list">${rows}</div>
     <div class="modal-row">
       <button class="btn small" data-act="toggleGuide">${st.guide ? '关闭引导模式' : '开启引导模式'}</button>
       <button class="btn small ghost" data-act="closeOverlay">关闭</button>
     </div>`,
    980
  );
}

function toggleGuide() {
  state.quest.guide = !state.quest.guide;
  save();
  toast(state.quest.guide ? '引导模式已开启' : '引导模式已关闭');
  closeOverlay();
  if (ui.screen === 'explore') enterExplore();
}

// 引导按钮点哪去哪：自动挑一件本港在售、且已持有 / 上次卖过的货
function guideGoods(action) {
  const prices = (PORTS[state.location.id] || {}).prices || {};
  const has = (g) => g && prices[g] !== undefined;
  if (has(action.goods)) return action.goods;
  if (action.auto === 'lastSold') {
    const key = state.quest.stats.lastSoldKey;
    if (key) {
      const gid = key.split(':')[1];
      if (has(gid)) return gid;
    }
  }
  const owned = Object.keys(state.cargo).filter((g) => (state.cargo[g] || 0) > 0 && has(g));
  if (owned.length) return owned[0];
  return Object.keys(prices)[0] || 'tea';
}

function runGuideAction() {
  const q = currentQuest();
  if (!q || !q.action) return;
  const a = q.action;
  if (ui.screen !== 'port' && a.type !== 'worldmap' && a.type !== 'quests') {
    toast('先靠岸再操作');
    return;
  }
  if (a.type === 'trade') openTradeSheet(guideGoods(a));
  else if (a.type === 'recruit') openRecruit();
  else if (a.type === 'ships') openShips();
  else if (a.type === 'depart') departPort();
  else if (a.type === 'worldmap') openWorldMap();
  else if (a.type === 'quests') openQuests();
  else if (a.type === 'dungeon') toast('驾船往海图东南的浓雾区，靠近雾隐岛后点「进入」');
}

function setScreen(name) {
  Object.entries(screens).forEach(([key, el]) => {
    el.classList.toggle('active', key === name);
  });
  if (name !== 'explore') stopExplore();
}

function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => el.classList.remove('show'), 1900);
}

function fit() {
  const s = Math.min(window.innerWidth / 1080, window.innerHeight / 1920);
  $stage.style.transform = `translate(-50%, -50%) scale(${s})`;
}
window.addEventListener('resize', fit);

// ---------------------------------------------------------------- 覆盖层

function openOverlay(html, dismissible) {
  const ov = document.getElementById('overlay');
  ov.innerHTML = `${
    dismissible === false ? '<div class="scrim"></div>' : '<div class="scrim" data-act="closeOverlay"></div>'
  }${html}`;
  ov.classList.add('show');
}

function openSheet(inner) {
  openOverlay(`<div class="sheet"><div class="sheet-inner">${inner}</div></div>`, true);
}

function openModal(inner, width) {
  openOverlay(
    `<div class="modal" style="width:${width || 880}px"><div class="modal-inner">${inner}</div></div>`,
    true
  );
}

function closeOverlay() {
  const ov = document.getElementById('overlay');
  ov.classList.remove('show');
  ov.innerHTML = '';
  ui.trade = null;
  if (ui.screen === 'port') renderPort();
}

function showResult(title, text, cb) {
  ui.resultCb = cb || null;
  openOverlay(
    `<div class="modal" style="width:820px"><div class="modal-inner">
      <div class="result-title">${title}</div>
      <div class="result-text">${text}</div>
      <button class="btn wide" data-act="resultContinue">继续</button>
    </div></div>`,
    false
  );
}

function resultContinue() {
  const cb = ui.resultCb;
  ui.resultCb = null;
  closeOverlay();
  if (cb) cb();
}

// ---------------------------------------------------------------- 渲染入口

function render() {
  if (ui.screen === 'login') return renderLogin();
  if (ui.screen === 'splash') return renderSplash();
  if (ui.screen === 'explore') return enterExplore();
  if (ui.screen === 'port') return renderPort();
  if (ui.screen === 'battle') return renderBattle();
  if (ui.screen === 'dungeon') return renderDungeon();
}

function statusBarHTML() {
  return `<div class="statusbar">
    <div class="stat"><img src="../images/icon_gold.png" alt=""><span class="val" data-stat="gold">${state.gold}</span></div>
    <div class="stat"><img src="../images/icon_water_food.png" alt=""><span class="val" data-stat="water">${state.water}</span><span class="sub">/${CFG.dock.waterMax}</span></div>
    <div class="stat"><img src="../images/icon_reputation.png" alt=""><span class="val" data-stat="rep">${state.rep}</span></div>
    <div class="stat"><img src="../images/icon_cargo.png" alt=""><span class="val" data-stat="cargo">${cargoCount()}</span><span class="sub">/${state.cap}</span></div>
  </div>`;
}

function renderLogin() {
  ui.screen = 'login';
  setScreen('map');
  screens.map.innerHTML = `
    <img class="bg" src="../images/bg_map.png" alt="">
    <div class="splash-shade"></div>
    <div class="splash login">
      <img class="splash-logo" src="../images/main_visual.png" alt="">
      <div class="splash-title">纵横四海</div>
      <div class="splash-sub">登录后开始试玩</div>
      <div class="login-box">
        <label class="login-row"><span>账号</span><input id="login-user" value="test" autocomplete="username"></label>
        <label class="login-row"><span>密码</span><input id="login-pass" type="password" value="test" autocomplete="current-password"></label>
        <div class="login-err" id="login-err"></div>
        <button class="btn wide" data-act="login">登录并试玩</button>
      </div>
      <div class="splash-tip">试玩账号 test / test · 当前权限 GM</div>
    </div>`;
  const pass = document.getElementById('login-pass');
  if (pass) {
    pass.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') doLogin();
    });
  }
}

function renderSplash() {
  ui.screen = 'splash';
  setScreen('map');
  const hasSave = !!localStorage.getItem(SAVE_KEY);
  const who = currentUser ? `${currentUser.role} · ${currentUser.username}` : '';
  screens.map.innerHTML = `
    <img class="bg" src="../images/bg_map.png" alt="">
    <div class="splash-shade"></div>
    <div class="splash">
      <img class="splash-logo" src="../images/main_visual.png" alt="">
      <div class="splash-title">纵横四海</div>
      <div class="splash-sub">竖版可点按原型 · 核心闭环</div>
      <div class="splash-user">${who}</div>
      <button class="btn" data-act="start">${hasSave ? '继续航海' : '开始航海'}</button>
      <div class="splash-tip">进度自动保存 · 点击「重开」可重置</div>
      <button class="link-btn" data-act="logout">切换账号</button>
    </div>`;
}

// ---------------------------------------------------------------- 大世界探索

const WORLD = { size: 64000, tile: 1024 };
const SQUASH = 0.82; // 纵向压缩，模拟英雄联盟式俯视角
const SHIP_R = 30;
const DOCK_RADIUS = 330;

// 港口 / 副本的世界坐标（x/y 为海上交互锚点，位于岛屿岸边）
const LOCATIONS = [
  { id: 'quanzhou', type: 'port', name: '旧港', x: 9000, y: 44000 },
  { id: 'guangzhou', type: 'port', name: '南舶城', x: 11500, y: 56500 },
  { id: 'ningbo', type: 'port', name: '云帆城', x: 30000, y: 16000 },
  { id: 'ryukyu', type: 'port', name: '琉光城', x: 54500, y: 39000 },
  { id: 'mist_isle', type: 'dungeon', name: '雾隐岛', x: 43000, y: 52000 },
  { id: 'yuegang', type: 'port', name: '月汀港', x: 20500, y: 42800 },
  { id: 'meizhou', type: 'port', name: '螺湾', x: 12000, y: 34500 },
  { id: 'penghu', type: 'port', name: '中流屿', x: 26500, y: 37200 },
  { id: 'haitan', type: 'event', name: '浮舟屿', x: 26000, y: 29500 },
  { id: 'jinmen', type: 'event', name: '断桅礁', x: 17500, y: 38200 },
  { id: 'wreck_reef', type: 'event', name: '沉舟礁', x: 24800, y: 45000 },
  { id: 'gulangyu', type: 'event', name: '听潮屿', x: 3800, y: 41000 },
];

// 世界海图分区：抵达对应港口后解锁该海域
const REGIONS = [
  { id: 'donghai', name: '暖流·北道', x: 20000, y: 0, w: 44000, h: 23000, port: 'ningbo', desc: '大胤北面的季风航段' },
  { id: 'quanzhou', name: '近岸内海', x: 0, y: 23000, w: 32000, h: 24000, port: 'quanzhou', desc: '旧港与近岸小港' },
  { id: 'liuqiu', name: '暖流·东道', x: 32000, y: 23000, w: 32000, h: 24000, port: 'ryukyu', desc: '外洋黑潮与岛链' },
  { id: 'nanhai', name: '暖流·南道', x: 0, y: 47000, w: 36000, h: 17000, port: 'guangzhou', desc: '南洋航道与季风港' },
  { id: 'dongnanya', name: '迷雾群岛', x: 36000, y: 47000, w: 28000, h: 17000, port: 'mist_isle', desc: '浓雾与古船传说' },
];

const REGION_BY_PORT = {
  quanzhou: 'quanzhou',
  guangzhou: 'nanhai',
  ningbo: 'donghai',
  ryukyu: 'liuqiu',
  mist_isle: 'dongnanya',
  yuegang: 'quanzhou',
  meizhou: 'quanzhou',
  penghu: 'quanzhou',
  haitan: 'quanzhou',
  jinmen: 'quanzhou',
  wreck_reef: 'quanzhou',
  gulangyu: 'quanzhou',
};

const world = {
  ready: false,
  islands: [],
  waves: [],
  imgSea: null,
  imgWave: null,
  imgShip: null,
  imgPort: null,
  imgDungeon: null,
  shipTrim: null,
  shipTrimSrc: null,
};

const explore = {
  running: false,
  raf: 0,
  last: 0,
  cam: { x: 0, y: 0 },
  zoom: 0.72,
  heading: -Math.PI / 2,
  throttle: 0,
  keys: {},
  joy: { active: false, id: null, dx: 0, dy: 0 },
  pointers: new Map(),
  pinchDist: 0,
  trail: [],
  trailAcc: 0,
  waterAcc: 0,
  battleAcc: 0,
  wind: '无风',
  windAcc: 0,
  near: null,
  target: null,
  hudAcc: 1,
  vig: null,
  bound: false,
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeIsland(cx, cy, r, rnd, named, opt) {
  const o = opt || {};
  const sx = o.sx || 1;
  const sy = o.sy || 1;
  const rot = o.rot || 0;
  const rough = o.rough || 0.18;
  const n = named ? 20 : Math.max(12, Math.min(26, Math.round(10 + r / 420)));
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    // 用低频起伏 + 随机扰动做不规则海岸线
    const wobble =
      1 + Math.sin(a * 3 + rot * 4) * 0.06 + Math.sin(a * 5 + 1.7) * 0.03 +
      (rnd() - 0.5) * rough;
    const dx = Math.cos(a) * r * wobble * sx;
    const dy = Math.sin(a) * r * wobble * sy;
    pts.push({
      x: cx + dx * Math.cos(rot) - dy * Math.sin(rot),
      y: cy + dx * Math.sin(rot) + dy * Math.cos(rot),
    });
  }
  return {
    cx,
    cy,
    r,
    sx,
    sy,
    hit: Math.max(r * sx, r * sy) * 1.06,
    pts,
    named: !!named,
  };
}

function polyIsland(points) {
  const pts = points.map((p) => ({ x: p[0], y: p[1] }));
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  pts.forEach((p) => {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  });
  const w = maxX - minX;
  const h = maxY - minY;
  return {
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    r: Math.max(w, h) / 2,
    hit: Math.hypot(w, h) / 2,
    pts,
    land: true,
  };
}

function pointInPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function loadWorldImages() {
  const load = (key, file, keyed) => {
    const img = new Image();
    img.onload = () => {
      world[key] = keyed ? keyWhite(img) : img;
    };
    img.src = '../images/' + file;
  };
  load('imgSea', 'sea_tile.png', false);
  load('imgWave', 'sea_wave.png', true);
  load('imgShip', 'ship_topdown.png', true);
  load('imgPort', 'ui_port_marker.png', true);
  load('imgDungeon', 'ui_dungeon_marker.png', true);
}

// 把纯白底抠成透明，避免船和标记在浅色海面上发灰
function keyWhite(img) {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const cx = c.getContext('2d');
  cx.drawImage(img, 0, 0);
  const data = cx.getImageData(0, 0, c.width, c.height);
  const px = data.data;
  for (let i = 0; i < px.length; i += 4) {
    const mn = Math.min(px[i], px[i + 1], px[i + 2]);
    const mx = Math.max(px[i], px[i + 1], px[i + 2]);
    if (mn > 236 && mx - mn < 14) {
      px[i + 3] = 0;
    } else if (mn > 214 && mx - mn < 20) {
      px[i + 3] = Math.round(((236 - mn) / 22) * 255);
    }
  }
  cx.putImageData(data, 0, 0);
  return c;
}

// 裁掉贴图四周的透明留白，让 2D 下不同船型的大小差异更直观
function trimCanvas(src, pad) {
  const w = src.width;
  const h = src.height;
  const g = src.getContext('2d');
  let data;
  try {
    data = g.getImageData(0, 0, w, h).data;
  } catch (e) {
    return src;
  }
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      if (data[(y * w + x) * 4 + 3] > 12) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return src;
  const cw = maxX - minX + 1;
  const ch = maxY - minY + 1;
  const side = Math.round(Math.max(cw, ch) * (1 + pad * 2));
  const c = document.createElement('canvas');
  c.width = side;
  c.height = side;
  c.getContext('2d').drawImage(
    src,
    minX,
    minY,
    cw,
    ch,
    (side - cw) / 2,
    (side - ch) / 2,
    cw,
    ch
  );
  return c;
}

function shipTopImage() {
  if (!world.imgShip) return null;
  if (!world.shipTrim || world.shipTrimSrc !== world.imgShip) {
    world.shipTrim = trimCanvas(world.imgShip, 0.06);
    world.shipTrimSrc = world.imgShip;
  }
  return world.shipTrim;
}

function buildWorld() {
  if (world.ready) return;
  world.ready = true;
  loadWorldImages();

  const rnd = mulberry32(20261130);

  // 大陆沿岸的港口直接贴着大陆，不再单独生成圆岛
  const ON_MAIN = new Set(['quanzhou', 'meizhou', 'guangzhou', 'ningbo']);
  LOCATIONS.forEach((loc, i) => {
    const r = loc.type === 'dungeon' ? 1500 : 950 + Math.floor(rnd() * 250);
    const a = i * 1.9 + 0.7; // 岛心相对锚点的方向（朝内陆）
    const off = r * 1.12;
    loc.cx = loc.x - Math.cos(a) * off;
    loc.cy = loc.y - Math.sin(a) * off;
    loc.r = r;
    loc.anchor = { x: loc.x, y: loc.y };
    if (!ON_MAIN.has(loc.id)) {
      world.islands.push(makeIsland(loc.cx, loc.cy, r, rnd, true, { rough: 0.14 }));
    }
  });

  // 东南亚地形：大陆 + 主要岛屿，按简化海岸线绘制（x 东、y 南）
  const LANDS = [
    // 中南半岛 + 华南大陆：从北部湾一路南下到马来半岛
    [
      [0, 0], [36000, 0], [34500, 5000], [32000, 10000], [30000, 13500],
      [28000, 17000], [25500, 20000], [23000, 22500], [20000, 24500], [17000, 26000],
      [14500, 27500], [12500, 29500], [11000, 32000], [11000, 34500],
      [10200, 36800], [8200, 38800], [4200, 39800], [2600, 41500], [5200, 43000],
      [9000, 44500], [10200, 47500], [9800, 50500], [10400, 53500], [10300, 56500],
      [13200, 59200], [15800, 61500], [19000, 63300], [22500, 64000], [0, 64000],
    ],
    // 海南岛
    [
      [19000, 45500], [22000, 45200], [24300, 46200], [24700, 48200],
      [23200, 49800], [20500, 50000], [18700, 48700], [18400, 46800],
    ],
    // 台湾岛
    [
      [38000, 10000], [40200, 10600], [40700, 13400], [39600, 16000],
      [38200, 15400], [37500, 12400],
    ],
    // 吕宋岛
    [
      [56000, 34000], [59000, 34500], [60500, 37000], [60000, 40200],
      [58000, 42200], [55800, 41100], [55200, 38200], [55400, 35500],
    ],
    // 巴拉望岛
    [
      [47000, 44000], [50000, 45000], [51000, 47000], [49500, 47900],
      [47000, 46600], [46200, 45000],
    ],
    // 婆罗洲
    [
      [46000, 52500], [50000, 52000], [54000, 53500], [55200, 57000],
      [54000, 60000], [50500, 61200], [47000, 60000], [45200, 57000], [45000, 54500],
    ],
    // 苏拉威西
    [
      [58000, 48000], [61000, 49000], [62500, 52000], [61000, 53500],
      [59000, 52000], [57500, 50000],
    ],
    // 爪哇
    [
      [56500, 63500], [60000, 63000], [62000, 64000], [56000, 64000],
    ],
  ];
  LANDS.forEach((pts) => world.islands.push(polyIsland(pts)));

  // 去掉和大陸重叠的小岛，避免同高度顶面互相闪烁
  world.islands = world.islands.filter((s) => {
    if (s.land) return true;
    if (landAt(s.cx, s.cy)) return false;
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      if (landAt(s.cx + Math.cos(a) * s.r * 0.8, s.cy + Math.sin(a) * s.r * 0.8)) return false;
    }
    return true;
  });

  // 静态浪花
  for (let i = 0; i < 2600; i += 1) {
    world.waves.push({
      x: rnd() * WORLD.size,
      y: rnd() * WORLD.size,
      len: 110 + rnd() * 320,
      curve: (rnd() - 0.5) * 46,
      a: 0.06 + rnd() * 0.1,
    });
  }

  // 旧坐标或地形变化后如果卡在岛里，挪到最近港口外海
  if (state.pos && hitIsland(state.pos.x, state.pos.y)) {
    const p = nearestPort(state.pos);
    state.pos = spawnPos(p, 220);
  }
}

function landAt(x, y) {
  return world.islands.some(
    (s) =>
      s.land &&
      Math.abs(x - s.cx) <= s.hit &&
      Math.abs(y - s.cy) <= s.hit &&
      pointInPoly(x, y, s.pts)
  );
}

function hitIsland(x, y) {
  return world.islands.some((s) => {
    if (Math.abs(x - s.cx) > s.hit + SHIP_R || Math.abs(y - s.cy) > s.hit + SHIP_R) return false;
    if (s.land) {
      // 船体不是一个点：沿四周采样，避免船身压进大陆岸线
      const m = SHIP_R + 60;
      if (pointInPoly(x, y, s.pts)) return true;
      for (let i = 0; i < 8; i += 1) {
        const a = (i / 8) * Math.PI * 2;
        if (pointInPoly(x + Math.cos(a) * m, y + Math.sin(a) * m, s.pts)) return true;
      }
      return false;
    }
    return Math.hypot(s.cx - x, s.cy - y) < s.hit + SHIP_R;
  });
}

// 从港口锚点向海面方向外移 extra
function spawnPos(loc, extra) {
  const dx = loc.anchor.x - loc.cx;
  const dy = loc.anchor.y - loc.cy;
  const d = Math.hypot(dx, dy) || 1;
  return {
    x: loc.anchor.x + (dx / d) * extra,
    y: loc.anchor.y + (dy / d) * extra,
  };
}

function portPoint(id) {
  const loc = LOCATIONS.find((l) => l.id === id);
  return loc ? spawnPos(loc, 90) : { x: LOCATIONS[0].x, y: LOCATIONS[0].y };
}

// 每 20 秒重掷一次风向：顺风 35% / 无风 40% / 逆风 25%
function rollWind() {
  const r = Math.random();
  explore.wind = r < 0.35 ? '顺风' : r < 0.75 ? '无风' : '逆风';
  explore.windAcc = 0;
  if (ui.screen === 'explore') updateHint();
}

function enterExplore() {
  buildWorld();
  if (!state.pos) state.pos = portPoint(state.location && state.location.id);
  ui.screen = 'explore';
  setScreen('explore');

  const hud = document.getElementById('explore-hud');
  hud.innerHTML = exploreHudHTML();
  bindExplore();

  explore.cam.x = state.pos.x;
  explore.cam.y = state.pos.y;
  explore.near = null;
  explore.hudAcc = 1;
  rollWind();
  updateDockButton();
  updateHudValues();
  updateHint();
  applyView3D();
  startExplore();
}

function applyView3D() {
  const btn = document.getElementById('view-btn');
  const ok = !!(window.Explore3D && Explore3D.available());
  const want = !!(state.view3d && ok);
  let on = false;
  if (window.Explore3D) {
    const applied = Explore3D.set(want);
    on = want && applied;
  }
  if (want && !on) {
    state.view3d = false;
    save();
  }
  if (btn) btn.textContent = on ? '2D' : '3D';
  updateCamButtons();
}

// 3D 相机按钮（回中）只在 3D 下出现；视角固定为俯视
function updateCamButtons() {
  const is3d = !!(window.Explore3D && Explore3D.isOn());
  const recenter = document.getElementById('recenter-btn');
  if (recenter) {
    recenter.hidden = !is3d || !Explore3D.hasPan();
  }
}

function recenterCamera() {
  if (window.Explore3D) Explore3D.recenter();
  explore.target = null;
  updateHint();
  updateCamButtons();
  toast('视角已回到船上');
}

function toggleView3D() {
  if (!(window.Explore3D && Explore3D.available())) {
    toast('3D 引擎未加载，仍使用 2D 渲染');
    return;
  }
  state.view3d = !state.view3d;
  save();
  applyView3D();
  toast(state.view3d ? '已切换 3D 俯视视角' : '已切换 2D 俯视视角');
}

function exploreHudHTML() {
  return `
    ${statusBarHTML()}
    <div class="explore-hint" id="explore-hint">拖动左侧摇杆航行 · 滚轮 / 双指缩放</div>
    ${questChipHTML()}
    <div class="joy-base" id="joy-base"><div class="joy-knob" id="joy-knob"></div></div>
    <div class="zoom-col">
      <button class="zoom-btn" id="recenter-btn" data-act="recenter" hidden>回</button>
      <button class="zoom-btn" data-act="zoomIn">＋</button>
      <button class="zoom-btn" data-act="zoomOut">－</button>
    </div>
    <button class="btn dock-btn" id="dock-btn" data-act="dock" hidden>靠岸</button>
    <div class="explore-actions">
      <button class="btn small ghost" data-act="openCaptain">船长</button>
      <button class="btn small ghost" data-act="openSailors">船队</button>
      <button class="btn small ghost" data-act="openLog">日志</button>
      <button class="btn small ghost" data-act="openWorldMap">海图</button>
      <button class="btn small ghost" data-act="toggleView" id="view-btn">${state.view3d ? '2D' : '3D'}</button>
      <button class="btn small ghost" data-act="confirmReset">重开</button>
    </div>`;
}

function bindExplore() {
  if (explore.bound) return;
  explore.bound = true;

  const hud = document.getElementById('explore-hud');

  hud.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('#joy-base')) return;
    e.preventDefault();
    explore.joy.active = true;
    explore.joy.id = e.pointerId;
    joyMove(e);
  });
  window.addEventListener('pointermove', (e) => {
    if (explore.joy.active && e.pointerId === explore.joy.id) joyMove(e);
  });
  const joyEnd = (e) => {
    if (e.pointerId !== explore.joy.id) return;
    explore.joy.active = false;
    explore.joy.id = null;
    explore.joy.dx = 0;
    explore.joy.dy = 0;
    const knob = document.getElementById('joy-knob');
    if (knob) knob.style.transform = '';
  };
  window.addEventListener('pointerup', joyEnd);
  window.addEventListener('pointercancel', joyEnd);

  window.addEventListener('keydown', (e) => {
    explore.keys[e.key.toLowerCase()] = true;
  });
  window.addEventListener('keyup', (e) => {
    explore.keys[e.key.toLowerCase()] = false;
  });

  const canvases = [
    document.getElementById('world-canvas'),
    document.getElementById('world3d'),
  ].filter(Boolean);

  canvases.forEach((canvas) => {
    canvas.addEventListener('pointerdown', (e) => {
      explore.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (explore.pointers.size === 2) {
        const [a, b] = [...explore.pointers.values()];
        explore.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
      }
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!explore.pointers.has(e.pointerId)) return;
      explore.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (explore.pointers.size === 2) {
        const [a, b] = [...explore.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (explore.pinchDist > 0 && d > 0) {
          setZoom(explore.zoom * (d / explore.pinchDist));
          explore.pinchDist = d;
        }
      }
    });
    const dropPointer = (e) => {
      explore.pointers.delete(e.pointerId);
      explore.pinchDist = 0;
    };
    canvas.addEventListener('pointerup', dropPointer);
    canvas.addEventListener('pointercancel', dropPointer);
    canvas.addEventListener('pointerleave', dropPointer);
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        setZoom(explore.zoom * (e.deltaY < 0 ? 1.12 : 0.89));
      },
      { passive: false }
    );
  });
}

function joyMove(e) {
  const base = document.getElementById('joy-base');
  const knob = document.getElementById('joy-knob');
  if (!base || !knob) return;
  const r = base.getBoundingClientRect();
  const scale = r.width / 264 || 1; // #stage 整体缩放过，换算回设计像素
  let dx = (e.clientX - (r.left + r.width / 2)) / scale;
  let dy = (e.clientY - (r.top + r.height / 2)) / scale;
  const max = 70;
  const len = Math.hypot(dx, dy);
  if (len > max) {
    dx = (dx / len) * max;
    dy = (dy / len) * max;
  }
  knob.style.transform = `translate(${dx}px, ${dy}px)`;
  explore.joy.dx = dx / max;
  explore.joy.dy = dy / max;
}

function setZoom(z) {
  explore.zoom = clamp(0.35, 1.6, z);
}

function updateExplore(dt, t) {
  const k = explore.keys;
  let ix = explore.joy.dx;
  let iy = explore.joy.dy;
  if (k.a || k.arrowleft) ix -= 1;
  if (k.d || k.arrowright) ix += 1;
  if (k.w || k.arrowup) iy -= 1;
  if (k.s || k.arrowdown) iy += 1;
  let len = Math.hypot(ix, iy);
  if (len > 1) {
    ix /= len;
    iy /= len;
    len = 1;
  }
  explore.throttle = len > 0.08 ? len : 0;
  const p = state.pos;
  if (!p) return;

  let moved = 0;
  if (len > 0.08) {
    const dirx = ix / len;
    const diry = iy / len;
    const target = Math.atan2(diry, dirx);
    const diff = Math.atan2(
      Math.sin(target - explore.heading),
      Math.cos(target - explore.heading)
    );
    explore.heading += diff * Math.min(1, dt * 7);

    const speed =
      currentShip().speed * (1 - 0.22 * clamp(0, 1, cargoWeight() / state.cap));
    const step = speed * len * dt;
    const ox = p.x;
    const oy = p.y;
    const nx = clamp(80, WORLD.size - 80, p.x + dirx * step);
    const ny = clamp(80, WORLD.size - 80, p.y + diry * step);
    if (!hitIsland(nx, ny)) {
      p.x = nx;
      p.y = ny;
    } else if (!hitIsland(nx, p.y)) {
      p.x = nx;
    } else if (!hitIsland(p.x, ny)) {
      p.y = ny;
    }
    moved = Math.hypot(p.x - ox, p.y - oy);

    explore.trailAcc += moved;
    if (explore.trailAcc >= 52) {
      explore.trailAcc = 0;
      explore.trail.push({ x: p.x, y: p.y, life: 1 });
      if (explore.trail.length > 30) explore.trail.shift();
    }
  }

  for (let i = explore.trail.length - 1; i >= 0; i -= 1) {
    explore.trail[i].life -= dt * 0.55;
    if (explore.trail[i].life <= 0) explore.trail.splice(i, 1);
  }

  // 相机平滑跟随
  const viewW = 1080 / explore.zoom;
  const viewH = 1920 / (explore.zoom * SQUASH);
  const tx = clamp(viewW / 2, WORLD.size - viewW / 2, p.x);
  const ty = clamp(viewH / 2, WORLD.size - viewH / 2, p.y);
  const f = 1 - Math.pow(0.0015, dt);
  explore.cam.x += (tx - explore.cam.x) * f;
  explore.cam.y += (ty - explore.cam.y) * f;

  // 靠岸 / 进入提示
  let near = null;
  for (const loc of LOCATIONS) {
    if (Math.hypot(loc.anchor.x - p.x, loc.anchor.y - p.y) <= DOCK_RADIUS) {
      near = loc;
      break;
    }
  }
  if (near !== explore.near) {
    explore.near = near;
    updateDockButton();
  }

  // P0：风向 + 载重共同影响水耗；顺风少耗，逆风/满载多耗
  explore.windAcc += dt;
  if (explore.windAcc >= 20) rollWind();
  const loadRatio = clamp(0, 1, cargoWeight() / state.cap);
  const windFactor = CFG.sail.wind[explore.wind] || 1;
  const waterStep =
    4800 / (currentShip().waterRate || 1) / windFactor / (1 + loadRatio * 0.3);
  explore.waterAcc += moved;
  if (explore.waterAcc >= waterStep) {
    explore.waterAcc -= waterStep;
    state.water = Math.max(0, state.water - 1);
    state.day += 1;
    updateHudValues();
    save();
    if (state.water <= 0) {
      stopExplore();
      toast('水粮耗尽，船队开始慌乱');
      forcedReturn();
      return;
    }
  }

  // 每约 12000 像素有 35% 概率触发海战
  explore.battleAcc += moved;
  if (explore.battleAcc >= 12000) {
    explore.battleAcc = 0;
    if (Math.random() < 0.35) {
      stopExplore();
      save();
      startBattle({
        reason: '海盗船从侧面逼近',
        enemyName: '海盗船',
        enemyImg: 'ship_pirate',
        onWin: () => enterExplore(),
      });
      return;
    }
  }

  explore.hudAcc += dt;
  if (explore.hudAcc >= 0.25) {
    explore.hudAcc = 0;
    updateHudValues();
    updateHint();
  }
}

function updateHudValues() {
  const vals = {
    gold: state.gold,
    water: state.water,
    rep: state.rep,
    cargo: cargoCount(),
  };
  Object.keys(vals).forEach((key) => {
    document.querySelectorAll(`[data-stat="${key}"]`).forEach((el) => {
      el.textContent = vals[key];
    });
  });
}

function updateHint() {
  const el = document.getElementById('explore-hint');
  if (!el || !state.pos) return;
  if (explore.target) {
    const dx = explore.target.x - state.pos.x;
    const dy = explore.target.y - state.pos.y;
    const d = Math.hypot(dx, dy);
    const dirs = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
    const ang = (Math.atan2(dx, -dy) + Math.PI * 2) % (Math.PI * 2);
    const dir = dirs[Math.round(ang / (Math.PI / 4)) % 8];
    el.textContent = `目标 ${dir} · ${Math.round(d / 10)} 里 · ${explore.wind} · 点「回」复位`;
    return;
  }
  let best = null;
  let bd = Infinity;
  LOCATIONS.forEach((l) => {
    if (l.type !== 'port') return;
    const d = Math.hypot(l.anchor.x - state.pos.x, l.anchor.y - state.pos.y);
    if (d < bd) {
      bd = d;
      best = l;
    }
  });
  if (best) {
    el.textContent = `最近港口 ${best.name} · ${Math.round(bd / 10)} 里 · ${explore.wind} · 滚轮 / 双指缩放`;
  }
}

function updateDockButton() {
  const btn = document.getElementById('dock-btn');
  if (!btn) return;
  const near = explore.near;
  if (!near) {
    btn.hidden = true;
    return;
  }
  btn.hidden = false;
  btn.textContent =
    near.type === 'port'
      ? `靠岸 · ${near.name}`
      : near.type === 'event'
      ? `调查 · ${near.name}`
      : `进入 ${near.name}`;
}

function dockAt() {
  const near = explore.near;
  if (!near) return;
  if (near.type === 'port') {
    enterPort(near.id);
    return;
  }
  stopExplore();
  if (near.type === 'event') {
    state.pos = spawnPos(near, 420);
    save();
    openIslandEvent(near.id);
    return;
  }
  state.pos = spawnPos(near, 90);
  save();
  state.location = { type: 'dungeon', id: near.id };
  enterDungeon();
}

// ---------------------------------------------------------------- 岛屿事件

function openEventCard(inner) {
  openOverlay(
    `<div class="modal" style="width:820px"><div class="modal-inner">${inner}</div></div>`,
    false
  );
}

function closeIslandEvent() {
  closeOverlay();
  if (ui.screen === 'explore') enterExplore();
}

function openIslandEvent(id) {
  state.eventFlags = state.eventFlags || {};
  state.eventAt = state.eventAt || {};
  const flags = state.eventFlags;
  const at = state.eventAt;

  if (id === 'haitan') {
    if (flags.haitan) {
      openEventCard(`
        <div class="modal-title">浮舟屿 · 漂流货箱</div>
        <div class="modal-line">空箱子半埋在沙里，潮水已经把它掏空了。</div>
        <button class="btn wide" data-act="islandClose">离开</button>
      `);
      return;
    }
    flags.haitan = true;
    const roll = Math.random();
    let msg = '';
    if (roll < 0.45) {
      const gain = 60 + Math.floor(Math.random() * 70);
      state.gold += gain;
      msg = `箱底压着一袋碎银，获得 ${gain} 金币。`;
    } else if (roll < 0.7) {
      const add = Math.max(0, Math.min(100 - state.water, 12));
      state.water += add;
      msg = add > 0 ? `箱子里的淡水还没坏，水粮 +${add}。` : '淡水已经馊了，水粮已满。';
    } else {
      const pool = ['porcelain', 'tea', 'spice', 'silk'];
      const gid = pool[Math.floor(Math.random() * pool.length)];
      const room = Math.max(0, state.cap - cargoCount());
      const qty = Math.min(room, 2 + Math.floor(Math.random() * 3));
      if (qty > 0) {
        state.cargo[gid] = (state.cargo[gid] || 0) + qty;
        msg = `捞起 ${GOODS[gid].name}×${qty}，舱位刚好装得下。`;
      } else {
        state.gold += 50;
        msg = '货箱太大装不下，只好拆了换 50 金币。';
      }
    }
    addLog('浮舟屿：发现漂流货箱');
    save();
    openEventCard(`
      <div class="modal-title">浮舟屿 · 漂流货箱</div>
      <div class="modal-line">${msg}</div>
      <button class="btn wide" data-act="islandClose">离开</button>
    `);
    return;
  }

  if (id === 'jinmen') {
    openEventCard(`
      <div class="modal-title">断桅礁 · 暗礁</div>
      <div class="modal-line">礁石后面藏着一艘小海盗船，船头正对着你。打赢能缴获金币，打输会被拖回港口。</div>
      <button class="btn wide" data-act="jinmenFight">挑战</button>
      <button class="btn wide" data-act="islandClose">避开</button>
    `);
    return;
  }

  if (id === 'wreck_reef') {
    const wait = 30 * 60 * 1000;
    if (Date.now() - (at.wreck_reef || 0) < wait) {
      openEventCard(`
        <div class="modal-title">沉舟礁</div>
        <div class="modal-line">潮水把沉船又盖住了，短时间内没有新的东西浮上来。</div>
        <button class="btn wide" data-act="islandClose">离开</button>
      `);
      return;
    }
    openEventCard(`
      <div class="modal-title">沉舟礁 · 搁浅的商船</div>
      <div class="modal-line">甲板上散着货箱，船尾还有人影在动。你要怎么做？</div>
      <button class="btn wide" data-act="wreckSalvage">打捞货箱（金币）</button>
      <button class="btn wide" data-act="wreckRescue">先救人（金币 -50，声望 +5）</button>
      <button class="btn wide" data-act="wreckLoot">强行搜刮（金币 +180，声望 -5）</button>
      <button class="btn wide" data-act="islandClose">离开</button>
    `);
    return;
  }

  if (id === 'gulangyu') {
    const first = !flags.gulangyu;
    flags.gulangyu = true;
    addLog('听潮屿：隐士提到潮母海螺与雾中古船');
    save();
    openEventCard(`
      <div class="modal-title">听潮屿 · 隐士</div>
      <div class="modal-line">${
        first
          ? '一位隐士在礁石上晒网。他说潮母娘娘的海螺能听懂风浪，雾里的古船也不是怪物，只是找不到回家的路。'
          : '隐士点点头：「又见面了。海上的事，急不得。」'
      }</div>
      <div class="modal-line">线索已记入航海日志。</div>
      <button class="btn wide" data-act="islandClose">离开</button>
    `);
    return;
  }

  closeIslandEvent();
}

function wreckResult(text) {
  state.eventAt = state.eventAt || {};
  state.eventAt.wreck_reef = Date.now();
  save();
  openEventCard(`
    <div class="modal-title">沉舟礁</div>
    <div class="modal-line">${text}</div>
    <button class="btn wide" data-act="islandClose">离开</button>
  `);
}

function departPort() {
  buildWorld();
  const loc = LOCATIONS.find((l) => l.id === (state.location && state.location.id));
  if (loc) state.pos = spawnPos(loc, 380);
  state.location = { type: 'sea', id: null };
  save();
  enterExplore();
}

// ---------------------------------------------------------------- 大世界绘制

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function worldToScreen(x, y) {
  return {
    x: (x - explore.cam.x) * explore.zoom + 540,
    y: (y - explore.cam.y) * explore.zoom * SQUASH + 960,
  };
}

function viewHalf(z) {
  return { x: 540 / z, y: 960 / (z * SQUASH) };
}

function drawExplore(t) {
  const canvas = document.getElementById('world-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const z = explore.zoom;
  const cam = explore.cam;
  const W = 1080;
  const H = 1920;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#b9c7b6';
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.scale(z, z * SQUASH);
  ctx.translate(-cam.x, -cam.y);

  drawSea(ctx, z);
  drawWaves(ctx, t, z);
  drawTrail(ctx);
  drawIslands(ctx, z);

  ctx.restore();

  drawLocations(ctx, t);
  drawShip(ctx, t);
  drawMinimap(ctx);
  drawVignette(ctx);
}

function drawSea(ctx, z) {
  const tile = WORLD.tile;
  const half = viewHalf(z);
  const x0 = explore.cam.x - half.x;
  const x1 = explore.cam.x + half.x;
  const y0 = explore.cam.y - half.y;
  const y1 = explore.cam.y + half.y;

  // 深蓝海水底色，北浅南深，拉开层次
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, '#0d547e');
  g.addColorStop(0.45, '#116a95');
  g.addColorStop(1, '#093b5c');
  ctx.fillStyle = g;
  ctx.fillRect(x0 - tile, y0 - tile, x1 - x0 + tile * 2, y1 - y0 + tile * 2);

  // 旧纸纹理以 overlay 叠在蓝水上，保留手绘颗粒
  const sx = Math.floor(x0 / tile) * tile;
  const sy = Math.floor(y0 / tile) * tile;
  if (world.imgSea) {
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.22;
    for (let x = sx; x < x1 + tile; x += tile) {
      for (let y = sy; y < y1 + tile; y += tile) {
        // 交替镜像平铺，抵消纹理边缘，避免出现接缝线
        const ix = Math.round(x / tile);
        const iy = Math.round(y / tile);
        const fx = ix % 2 !== 0;
        const fy = iy % 2 !== 0;
        ctx.save();
        ctx.translate(x + (fx ? tile : 0), y + (fy ? tile : 0));
        ctx.scale(fx ? -1 : 1, fy ? -1 : 1);
        ctx.drawImage(world.imgSea, -1, -1, tile + 2, tile + 2);
        ctx.restore();
      }
    }
    ctx.restore();
  }
}

function drawWaves(ctx, t, z) {
  const half = viewHalf(z);
  const x0 = explore.cam.x - half.x - 120 / z;
  const x1 = explore.cam.x + half.x + 120 / z;
  const y0 = explore.cam.y - half.y - 160 / z;
  const y1 = explore.cam.y + half.y + 160 / z;
  ctx.strokeStyle = 'rgba(198,240,255,.5)';
  ctx.lineWidth = 2.2 / z;
  ctx.lineCap = 'round';
  for (const w of world.waves) {
    if (w.x < x0 || w.x > x1 || w.y < y0 || w.y > y1) continue;
    const ph = Math.sin(t * 0.6 + w.x * 0.01 + w.y * 0.013);
    ctx.globalAlpha = w.a * 1.7 * (0.75 + 0.25 * ph);
    ctx.beginPath();
    ctx.moveTo(w.x - w.len / 2, w.y);
    ctx.quadraticCurveTo(w.x, w.y + w.curve, w.x + w.len / 2, w.y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  if (world.imgWave) {
    const size = 1400;
    const ox = (t * 12) % size;
    const oy = (t * 8) % size;
    ctx.globalAlpha = 0.08;
    const bx = Math.floor((x0 - ox) / size) * size + ox;
    const by = Math.floor((y0 - oy) / size) * size + oy;
    for (let x = bx; x < x1 + size; x += size) {
      for (let y = by; y < y1 + size; y += size) {
        ctx.drawImage(world.imgWave, x, y, size, size);
      }
    }
    ctx.globalAlpha = 1;
  }
}

function islandPath(ctx, pts) {
  const n = pts.length;
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const start = mid(pts[n - 1], pts[0]);
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  for (let i = 0; i < n; i += 1) {
    const p = pts[i];
    const q = pts[(i + 1) % n];
    const m = mid(p, q);
    ctx.quadraticCurveTo(p.x, p.y, m.x, m.y);
  }
  ctx.closePath();
}

function scalePts(pts, cx, cy, k) {
  return pts.map((p) => ({ x: cx + (p.x - cx) * k, y: cy + (p.y - cy) * k }));
}

function shiftPts(pts, dx, dy) {
  return pts.map((p) => ({ x: p.x + dx, y: p.y + dy }));
}

function drawIslands(ctx, z) {
  const half = viewHalf(z);
  for (const s of world.islands) {
    if (
      Math.abs(s.cx - explore.cam.x) > s.r + half.x + 240 ||
      Math.abs(s.cy - explore.cam.y) > s.r + half.y + 300
    ) {
      continue;
    }

    const h = Math.min(300, Math.max(48, s.r * 0.28));

    if (!s.land) {
      // 浅滩：岛屿周围一圈青绿色，暗示水下地形
      const shallow = ctx.createRadialGradient(s.cx, s.cy, s.r * 0.55, s.cx, s.cy, s.r * 1.6);
      shallow.addColorStop(0, 'rgba(110,226,226,.4)');
      shallow.addColorStop(0.6, 'rgba(88,196,214,.2)');
      shallow.addColorStop(1, 'rgba(88,196,214,0)');
      ctx.fillStyle = shallow;
      ctx.beginPath();
      ctx.ellipse(s.cx, s.cy, s.r * 1.6, s.r * 1.22, 0, 0, Math.PI * 2);
      ctx.fill();

      // 水面投影
      ctx.save();
      ctx.shadowColor = 'rgba(2,18,32,.55)';
      ctx.shadowBlur = 26;
      ctx.shadowOffsetX = 8;
      ctx.shadowOffsetY = 18;
      ctx.beginPath();
      ctx.ellipse(s.cx, s.cy + h * 0.7, s.r * 1.02, s.r * 0.7, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(4,30,48,.35)';
      ctx.fill();
      ctx.restore();
    }

    // 岸边浪花
    islandPath(ctx, scalePts(shiftPts(s.pts, 0, h * 0.4), s.cx, s.cy, 1.06));
    ctx.strokeStyle = 'rgba(226,247,255,.55)';
    ctx.lineWidth = 9;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(226,247,255,.22)';
    ctx.lineWidth = 22;
    ctx.stroke();

    // 岩壁：底面整体向下挤出，形成厚度
    islandPath(ctx, shiftPts(s.pts, 0, h));
    const wall = ctx.createLinearGradient(s.cx, s.cy, s.cx, s.cy + h + s.r * 0.6);
    wall.addColorStop(0, '#4a4335');
    wall.addColorStop(1, '#211d16');
    ctx.fillStyle = wall;
    ctx.fill();

    // 顶面：大陆直接铺草地，岛屿保留沙滩
    if (s.land) {
      islandPath(ctx, s.pts);
      const landFill = ctx.createLinearGradient(s.cx, s.cy - s.r, s.cx, s.cy + s.r);
      landFill.addColorStop(0, '#7cb35e');
      landFill.addColorStop(1, '#4c7f3f');
      ctx.fillStyle = landFill;
      ctx.fill();
      ctx.strokeStyle = 'rgba(44,74,40,.55)';
      ctx.lineWidth = 5;
      ctx.stroke();
    } else {
      islandPath(ctx, s.pts);
      const sand = ctx.createLinearGradient(s.cx, s.cy - s.r, s.cx, s.cy + s.r);
      sand.addColorStop(0, '#f0dfb4');
      sand.addColorStop(1, '#cfae74');
      ctx.fillStyle = sand;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,246,222,.9)';
      ctx.lineWidth = 8;
      ctx.stroke();

      // 台地草地
      islandPath(ctx, scalePts(s.pts, s.cx, s.cy, 0.8));
      const grass = ctx.createLinearGradient(s.cx, s.cy - s.r * 0.8, s.cx, s.cy + s.r * 0.8);
      grass.addColorStop(0, '#7cb35e');
      grass.addColorStop(1, '#4c7f3f');
      ctx.fillStyle = grass;
      ctx.fill();
      ctx.strokeStyle = 'rgba(44,74,40,.55)';
      ctx.lineWidth = 4;
      ctx.stroke();
    }

    // 更高的地标块，制造体块层次
    if (s.r > 220 && !s.land) {
      islandPath(ctx, scalePts(s.pts, s.cx, s.cy, 0.46));
      ctx.fillStyle = 'rgba(58,96,52,.75)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(38,64,36,.5)';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
  }
}

function drawTrail(ctx) {
  const tr = explore.trail;
  for (let i = 0; i < tr.length; i += 1) {
    const p = tr[i];
    const a = p.life * 0.3 * (i / tr.length);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 9 + (1 - p.life) * 18, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(246,241,222,${a})`;
    ctx.fill();
  }
}

function drawLocations(ctx, t) {
  const pulse = 0.5 + 0.5 * Math.sin(t * 2.2);
  for (const loc of LOCATIONS) {
    const s = worldToScreen(loc.anchor.x, loc.anchor.y);
    if (s.x < -280 || s.x > 1360 || s.y < -280 || s.y > 2200) continue;
    const img = loc.type === 'port' ? world.imgPort : world.imgDungeon;
    const size = loc.type === 'port' ? 118 : 134;
    const near = explore.near === loc;
    const current = state.location && state.location.id === loc.id;

    const glow = ctx.createRadialGradient(s.x, s.y - 10, 6, s.x, s.y - 10, 120 + pulse * 20);
    glow.addColorStop(0, near || current ? 'rgba(240,206,130,.45)' : 'rgba(240,206,130,.16)');
    glow.addColorStop(1, 'rgba(240,206,130,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(s.x, s.y - 10, 120 + pulse * 20, 0, Math.PI * 2);
    ctx.fill();

    if (img) {
      ctx.save();
      ctx.drawImage(img, s.x - size / 2, s.y - size + 14, size, size);
      ctx.restore();
    } else {
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.fillStyle = loc.type === 'port' ? '#c9a45e' : '#4f9c8e';
      ctx.strokeStyle = '#3b2a18';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-16, 8);
      ctx.lineTo(0, -44);
      ctx.lineTo(16, 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.font = 'bold 27px "Songti SC","STSong","SimSun",serif';
    const tw = ctx.measureText(loc.name).width;
    const bw = tw + 42;
    const bh = 50;
    const bx = s.x - bw / 2;
    const by = s.y + 18;
    ctx.save();
    ctx.fillStyle = near || current ? 'rgba(122,47,47,.94)' : 'rgba(16,28,40,.86)';
    ctx.strokeStyle = 'rgba(226,184,107,.9)';
    ctx.lineWidth = 2;
    roundRect(ctx, bx, by, bw, bh, 25);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f3e2b8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(loc.name, s.x, by + bh / 2 + 1);
    ctx.restore();
  }
}

// 2D 回退视图没有各船型的俯视贴图，用缩放和色相区分船只
const SHIP_2D = {
  shachuan: { scale: 1.0, filter: 'none', alpha: 1 },
  fuchuan: { scale: 1.16, filter: 'hue-rotate(10deg) saturate(1.35) brightness(.96)', alpha: 1 },
  kuaixie: { scale: 0.9, filter: 'hue-rotate(-22deg) brightness(1.16)', alpha: 1 },
  louchuan: { scale: 1.36, filter: 'saturate(1.15) brightness(.86)', alpha: 1 },
  ghost: { scale: 1.08, filter: 'hue-rotate(110deg) saturate(1.6) brightness(1.2)', alpha: 0.86 },
};

function drawShip(ctx, t) {
  const p = state.pos;
  if (!p) return;
  const s = worldToScreen(p.x, p.y);
  const style = SHIP_2D[state.shipId] || SHIP_2D.shachuan;
  const size = 150 * style.scale;
  const bob = Math.sin(t * 2.4) * 4;

  ctx.beginPath();
  ctx.ellipse(s.x + 8, s.y + 24, size * 0.38, size * 0.13, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(2,20,34,.35)';
  ctx.fill();

  ctx.save();
  ctx.translate(s.x, s.y + bob);
  ctx.rotate(explore.heading + Math.PI / 2);

  // 船头浪花
  ctx.beginPath();
  ctx.arc(0, -size * 0.4, size * 0.25, Math.PI * 1.15, Math.PI * 1.85);
  ctx.strokeStyle = 'rgba(232,249,255,.42)';
  ctx.lineWidth = 3;
  ctx.stroke();

  const shipImg = shipTopImage();
  if (shipImg) {
    ctx.shadowColor = 'rgba(2,24,40,.4)';
    ctx.shadowBlur = 10;
    ctx.globalAlpha = style.alpha;
    ctx.filter = style.filter;
    ctx.drawImage(shipImg, -size / 2, -size / 2, size, size);
    ctx.filter = 'none';
    ctx.globalAlpha = 1;
  } else {
    ctx.fillStyle = '#6b4a28';
    ctx.strokeStyle = '#2f2114';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, -size / 2);
    ctx.lineTo(size * 0.3, size * 0.3);
    ctx.lineTo(0, size * 0.16);
    ctx.lineTo(-size * 0.3, size * 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function drawMinimap(ctx, ox, oy, sz) {
  const size = sz || 280;
  const x0 = ox === undefined ? 1080 - 40 - size : ox;
  const y0 = oy === undefined ? 220 : oy;
  // 局部海图：以船为中心显示约 24k×24k 世界，让岸线和岛屿有真实形状
  const R = 12000;
  const k = size / (R * 2);
  const cx = state.pos ? state.pos.x : WORLD.size / 2;
  const cy = state.pos ? state.pos.y : WORLD.size / 2;
  const mx = (wx) => x0 + size / 2 + (wx - cx) * k;
  const my = (wy) => y0 + size / 2 + (wy - cy) * k;

  ctx.save();
  ctx.fillStyle = 'rgba(11,22,32,.78)';
  ctx.strokeStyle = 'rgba(226,184,107,.8)';
  ctx.lineWidth = 3;
  roundRect(ctx, x0, y0, size, size, 18);
  ctx.fill();
  ctx.stroke();
  ctx.clip();

  ctx.fillStyle = 'rgba(120,146,128,.35)';
  ctx.fillRect(x0, y0, size, size);

  for (const s of world.islands) {
    if (s.cx + s.hit < cx - R || s.cx - s.hit > cx + R || s.cy + s.hit < cy - R || s.cy - s.hit > cy + R) continue;
    ctx.beginPath();
    s.pts.forEach((p, i) => {
      const X = mx(p.x);
      const Y = my(p.y);
      if (i) ctx.lineTo(X, Y);
      else ctx.moveTo(X, Y);
    });
    ctx.closePath();
    ctx.fillStyle = 'rgba(232,216,180,.9)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(84,64,38,.45)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  LOCATIONS.forEach((loc) => {
    if (Math.abs(loc.anchor.x - cx) > R + 2000 || Math.abs(loc.anchor.y - cy) > R + 2000) return;
    ctx.beginPath();
    ctx.arc(mx(loc.anchor.x), my(loc.anchor.y), loc.type === 'port' ? 5.5 : 4.5, 0, Math.PI * 2);
    ctx.fillStyle = loc.type === 'port' ? '#f0cf83' : '#7fd6c4';
    ctx.fill();
    if (loc.type === 'port') {
      ctx.strokeStyle = 'rgba(25,18,8,.6)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  });

  if (explore.target && Math.abs(explore.target.x - cx) <= R && Math.abs(explore.target.y - cy) <= R) {
    const tx = mx(explore.target.x);
    const ty = my(explore.target.y);
    ctx.strokeStyle = '#ffd98a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(tx, ty, 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(tx - 4, ty);
    ctx.lineTo(tx + 4, ty);
    ctx.moveTo(tx, ty - 4);
    ctx.lineTo(tx, ty + 4);
    ctx.stroke();
  }

  if (state.pos) {
    ctx.beginPath();
    ctx.arc(x0 + size / 2, y0 + size / 2, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = '#fff4d6';
    ctx.fill();
    ctx.strokeStyle = 'rgba(20,14,6,.7)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  ctx.restore();
}

function drawVignette(ctx) {
  if (!explore.vig) {
    const g = ctx.createRadialGradient(540, 960, 420, 540, 960, 1150);
    g.addColorStop(0, 'rgba(8,16,24,0)');
    g.addColorStop(1, 'rgba(8,16,24,.55)');
    explore.vig = g;
  }
  ctx.fillStyle = explore.vig;
  ctx.fillRect(0, 0, 1080, 1920);
}

function exploreLoop(now) {
  if (!explore.running) return;
  const t = now / 1000;
  const dt = Math.min(0.05, explore.last ? t - explore.last : 0.016);
  explore.last = t;
  updateExplore(dt, t);
  if (ui.screen !== 'explore') {
    explore.running = false;
    return;
  }
  if (window.Explore3D && Explore3D.isOn()) Explore3D.render(t);
  else drawExplore(t);
  explore.raf = requestAnimationFrame(exploreLoop);
}

function startExplore() {
  stopExplore();
  explore.running = true;
  explore.last = 0;
  explore.raf = requestAnimationFrame(exploreLoop);
}

function stopExplore() {
  if (explore.raf) cancelAnimationFrame(explore.raf);
  explore.raf = 0;
  explore.running = false;
  explore.last = 0;
  explore.joy.active = false;
  explore.joy.id = null;
  explore.joy.dx = 0;
  explore.joy.dy = 0;
  const knob = document.getElementById('joy-knob');
  if (knob) knob.style.transform = '';
}

function forcedReturn() {
  loseCargoPart(0.5);
  state.water = 20;
  const np = nearestPort(state.pos);
  state.pos = spawnPos(np, 90);
  state.location = { type: 'port', id: np.id };
  state.portId = np.id;
  addLog(`水粮耗尽，损失一半货物，被拖回${np.name}`);
  save();
  toast('水粮耗尽！损失一半货物');
  renderPort();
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

function enterPort(id) {
  buildWorld();
  const loc = LOCATIONS.find((x) => x.id === id) || LOCATIONS[0];
  state.location = { type: 'port', id: loc.id };
  state.portId = loc.id;
  state.pos = spawnPos(loc, 90);
  state.quest.stats.portVisits += 1;
  unlockRegionForPort(loc.id);
  save();
  ui.screen = 'port';
  renderPort();
}

function unlockRegionForPort(portId) {
  const rid = REGION_BY_PORT[portId];
  if (!rid || state.regions[rid]) return;
  const region = REGIONS.find((r) => r.id === rid);
  const port = LOCATIONS.find((l) => l.id === portId);
  if (!region) return;
  state.regions[rid] = true;
  addLog(`抵达${port ? port.name : '港口'}，解锁${region.name}海图`);
  toast(`海图解锁：${region.name}`);
  save();
}

// ---------------------------------------------------------------- 港口

const FISH_DECAY_MS = 5 * 60 * 1000;

// 鲜鱼鲜度：5 分钟 -10%，50 分钟归零不可卖
function freshFishFactor() {
  if (!(state.cargo.freshFish > 0) || !state.freshFishAt) return 1;
  const steps = Math.floor((Date.now() - state.freshFishAt) / FISH_DECAY_MS);
  return clamp(0, 1, 1 - steps * 0.1);
}

// qty/side 用于单笔成交滑点：卖出取净卖出区间中点，买入取净买入区间中点
function priceFor(portId, gid, qty, side) {
  const base = PORTS[portId].prices[gid];
  const key = `${portId}:${gid}`;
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
    priv,
    glob,
    fish,
    buy: Math.round(
      Math.min(rawBuy, base * CFG.economy.npcBuyMax) *
        (1 - (currentShip().buyDiscount || 0))
    ),
    sell: Math.round(Math.max(rawSell, base * CFG.economy.npcSellMin) * fish),
  };
}

function renderPort() {
  ui.screen = 'port';
  setScreen('port');
  const pid = state.location.id;
  const p = PORTS[pid];
  const rows = Object.keys(p.prices)
    .map((gid) => {
      const g = GOODS[gid];
      const pr = priceFor(pid, gid);
      const owned = state.cargo[gid] || 0;
      const trend = pr.priv + pr.glob;
      const trendText =
        Math.abs(trend) > 0.015
          ? ` · 行情 ${trend > 0 ? '+' : ''}${Math.round(trend * 100)}%`
          : '';
      return `<div class="goods-row" data-act="trade" data-goods="${gid}">
        <img class="gicon" src="../images/${g.icon}.png" alt="">
        <div class="ginfo">
          <div class="gname">${g.name}${g.rare ? '<span class="tag">稀有</span>' : ''}</div>
          <div class="gprice">买 ${pr.buy} · 卖 ${pr.sell}${trendText}</div>
        </div>
        <div class="gowned">持有<b>${owned}</b></div>
      </div>`;
    })
    .join('');

  screens.port.innerHTML = `
    <img class="bg" src="../images/bg_port.png" alt="">
    ${statusBarHTML()}
    <div class="port-wrap">
      ${questBarHTML()}
      <div class="port-head">
        <div>
          <div class="port-name">${p.name}</div>
          <div class="port-sub">${repText()} · 点击货物买卖</div>
        </div>
        <div class="port-gold">${state.gold}<span> 金</span></div>
      </div>
      <div class="goods-list">${rows}</div>
      <div class="port-bar">
        <button class="btn small" data-act="openDock">船坞</button>
        <button class="btn small" data-act="openRecruit">招募</button>
        <button class="btn small ghost" data-act="openQuests">主线</button>
        <button class="btn small" data-act="leavePort">离港</button>
      </div>
    </div>`;
}

function tradeLimits(gid) {
  const pid = state.location.id;
  const owned = state.cargo[gid] || 0;
  const free = state.cap - cargoCount();
  const maxQty = CFG.economy.maxTradeQty;
  const pr = priceFor(pid, gid, 0, null);
  // 估算可买数量时把滑点算进去，避免按钮显示可买但成交时金币不足
  let maxBuy = Math.max(0, Math.min(free, maxQty, Math.floor(state.gold / Math.max(1, pr.buy))));
  for (let i = 0; i < 4; i += 1) {
    const p = priceFor(pid, gid, maxBuy, 'buy').buy;
    maxBuy = Math.max(0, Math.min(free, maxQty, Math.floor(state.gold / Math.max(1, p))));
  }
  const canSell = gid !== 'freshFish' || freshFishFactor() > 0;
  return { pr, owned, free, maxBuy, maxSell: canSell ? Math.min(owned, maxQty) : 0 };
}

function openTradeSheet(gid) {
  ui.trade = { gid, qty: 1 };
  renderTradeSheet();
  // Q04：卖出后再打开同一港口的同一货物，记录“看过行情”
  const key = `${state.location.id}:${gid}`;
  if (state.quest.stats.soldKeys[key]) {
    state.quest.stats.priceChecks += 1;
    save();
  }
}

function renderTradeSheet() {
  if (!ui.trade) return;
  const gid = ui.trade.gid;
  const g = GOODS[gid];
  const pid = state.location.id;
  const { pr, owned, free, maxBuy, maxSell } = tradeLimits(gid);
  const cap = Math.max(1, maxBuy, maxSell);
  ui.trade.qty = clamp(1, cap, ui.trade.qty || 1);
  const q = ui.trade.qty;
  // 展示当前数量下的成交均价，让滑点可见
  const buyPr = priceFor(pid, gid, q, 'buy').buy;
  const sellPr = priceFor(pid, gid, q, 'sell').sell;
  const fishLine =
    gid === 'freshFish' && owned > 0
      ? `<div class="trade-owned">鲜度 ${Math.round(pr.fish * 100)}% · 每 5 分钟降 10%</div>`
      : '';

  openSheet(`
    <div class="trade-head">
      <img class="trade-icon" src="../images/${g.icon}.png" alt="">
      <div>
        <div class="trade-name">${g.name}</div>
        <div class="trade-price">买入 ${buyPr} · 卖出 ${sellPr}</div>
        <div class="trade-owned">持有 ${owned} · 剩余舱位 ${free}</div>
        ${fishLine}
      </div>
    </div>
    <div class="qty-row">
      <button class="round-btn" data-act="qty" data-delta="-1">−</button>
      <div class="qty">${q}</div>
      <button class="round-btn" data-act="qty" data-delta="1">＋</button>
      <button class="round-btn max" data-act="qty-max">最大</button>
    </div>
    <div class="trade-actions">
      <button class="btn" data-act="buy" ${maxBuy < 1 || q > maxBuy ? 'disabled' : ''}>买入 ${q * buyPr}</button>
      <button class="btn" data-act="sell" ${maxSell < 1 || q > maxSell ? 'disabled' : ''}>卖出 ${q * sellPr}</button>
    </div>
    <div class="trade-tip">单笔最多 ${CFG.economy.maxTradeQty} 件；卖出会压低收购价，卖得越多均价越差。</div>
    <button class="btn ghost wide" data-act="closeOverlay">关闭</button>
  `);
}

function bumpMarket(pid, gid, signedQty) {
  const key = `${pid}:${gid}`;
  state.privateNet[key] = (state.privateNet[key] || 0) + signedQty;
  state.globalOff[key] = clamp(
    -CFG.economy.globalClamp,
    CFG.economy.globalClamp,
    (state.globalOff[key] || 0) - signedQty * CFG.economy.globalSensitivity
  );
}

function doTrade(kind) {
  if (!ui.trade) return;
  const gid = ui.trade.gid;
  const pid = state.location.id;
  const { maxBuy, maxSell } = tradeLimits(gid);
  const q = ui.trade.qty;

  if (kind === 'buy') {
    if (q > maxBuy) {
      toast(maxBuy === 0 ? '金币或舱位不足' : '数量超出上限');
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
    if (gid === 'freshFish') state.freshFishAt = Date.now();
    state.quest.stats.buys += 1;
    bumpMarket(pid, gid, -q);
    addLog(`在${PORTS[pid].name}买入${GOODS[gid].name}×${q}，花费 ${cost} 金`);
  } else {
    if (q > maxSell) {
      toast(gid === 'freshFish' && freshFishFactor() <= 0 ? '鲜鱼已腐坏，无法卖出' : '可卖数量不足');
      return;
    }
    const pr = priceFor(pid, gid, q, 'sell');
    // 按持仓均价计算本笔盈亏，供“第一桶金”任务校验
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
    state.quest.stats.portTrades[pid] = (state.quest.stats.portTrades[pid] || 0) + 1;
    state.quest.stats.soldKeys[`${pid}:${gid}`] = true;
    state.quest.stats.lastSoldKey = `${pid}:${gid}`;
    if (profit > 0) state.quest.stats.profitSells += 1;
    bumpMarket(pid, gid, q);
    addLog(`在${PORTS[pid].name}卖出${GOODS[gid].name}×${q}，获得 ${pr.sell * q} 金`);
  }

  save();
  ui.trade.qty = 1;
  renderPort();
  renderTradeSheet();
  toast(kind === 'buy' ? '买入成功' : '卖出成功');
}

function openDock() {
  const pid = state.location.id;
  const missing = state.maxDur - state.dur;
  const repairCost = Math.round(missing * CFG.dock.repairPerPoint);
  const waterAmount = Math.min(CFG.dock.waterBatch, CFG.dock.waterMax - state.water);
  const waterCost = waterAmount * CFG.dock.waterUnitPrice;

  openModal(`
    <div class="modal-title">船坞 · ${PORTS[pid].name}</div>
    <div class="modal-line">船体耐久 ${state.dur} / ${state.maxDur}</div>
    <div class="bar big"><i style="width:${(state.dur / state.maxDur) * 100}%"></i></div>
    <div class="modal-line">舱容 ${cargoCount()} / ${state.cap} · 船员 ${totalSailors()} 人 · 载重 ${cargoWeight().toFixed(1)}</div>
    <div class="modal-line">当前船只 ${currentShip().name} · ${currentShip().role}</div>
    <div class="modal-row">
      <button class="btn small" data-act="repair" ${missing === 0 ? 'disabled' : ''}>维修 ${repairCost} 金</button>
      <button class="btn small" data-act="water" ${waterAmount === 0 ? 'disabled' : ''}>补给水粮 ${waterCost} 金</button>
      <button class="btn small" data-act="openShips">换船</button>
    </div>
    <div class="modal-line" style="text-align:center">维修 ${CFG.dock.repairPerPoint} 金/点 · 水粮 2 金/单位，每次最多补 30</div>
    <button class="btn ghost wide" data-act="closeOverlay">关闭</button>
  `);
}

function repairShip() {
  const missing = state.maxDur - state.dur;
  const cost = Math.round(missing * CFG.dock.repairPerPoint);
  if (missing <= 0) {
    toast('船体完好');
    return;
  }
  if (state.gold < cost) {
    toast('金币不足');
    return;
  }
  state.gold -= cost;
  state.dur = state.maxDur;
  addLog(`维修船体，花费 ${cost} 金`);
  save();
  openDock();
  toast('船体已修复');
}

function resupply() {
  const amount = Math.min(CFG.dock.waterBatch, CFG.dock.waterMax - state.water);
  const cost = amount * CFG.dock.waterUnitPrice;
  if (amount <= 0) {
    toast('水粮已满');
    return;
  }
  if (state.gold < cost) {
    toast('金币不足');
    return;
  }
  state.gold -= cost;
  state.water += amount;
  addLog(`补给水粮 +${amount}，花费 ${cost} 金`);
  save();
  openDock();
  toast(`水粮 +${amount}`);
}

function shipStat(label, val, max) {
  const w = Math.round(clamp(0, 1, val / max) * 100);
  return `<div class="ship-stat"><span>${label}</span><div class="ship-bar"><i style="width:${w}%"></i></div><b>${val}</b></div>`;
}

function openShips() {
  const cards = Object.entries(SHIPS)
    .map(([id, s]) => {
      const isCurrent = state.shipId === id;
      const owned =
        state.ownedShips.includes(id) || (id === 'ghost' && state.ghostUnlocked);
      const ghostLocked = id === 'ghost' && !state.ghostUnlocked;

      let action = '';
      if (isCurrent) {
        action = '<button class="btn small" disabled>当前船只</button>';
      } else if (owned) {
        action = `<button class="btn small" data-act="switchShip" data-ship="${id}">换乘</button>`;
      } else if (ghostLocked) {
        action = '<button class="btn small" disabled>副本获得</button>';
      } else {
        const canBuy = state.rep >= s.rep && state.gold >= s.price;
        action = `<button class="btn small" data-act="buyShip" data-ship="${id}" ${
          canBuy ? '' : 'disabled'
        }>购买 ${s.price} 金</button>`;
      }

      return `<div class="ship-card ${isCurrent ? 'current' : ''}">
        <img class="ship-thumb" src="../images/${s.img}.png" alt="">
        <div class="ship-main">
          <div class="ship-head">
            <span class="ship-name">${s.name}</span>
            <span class="ship-role">${s.role}</span>
          </div>
          <div class="ship-ability"><b>${s.ability.name}</b> · ${s.ability.desc}</div>
          <div class="ship-stats">
            ${shipStat('耐久', s.dur, 180)}
            ${shipStat('舱容', s.cap, 40)}
            ${shipStat('统率', s.crewCap, 90)}
            ${shipStat('航速', s.speed, 500)}
            ${shipStat('炮击', Math.round(s.cannon * 100), 130)}
            ${shipStat('接舷', Math.round(s.board * 100), 130)}
          </div>
          <div class="ship-fx">特效：${s.fx}</div>
        </div>
        <div class="ship-actions">
          <div class="ship-tag">${
            isCurrent
              ? '航行中'
              : owned
              ? '已拥有'
              : ghostLocked
              ? '未解锁'
              : `需要声望 ${s.rep}`
          }</div>
          ${action}
        </div>
      </div>`;
    })
    .join('');

  openModal(
    `<div class="modal-title">船坞 · 换船</div>
     <div class="modal-line" style="text-align:center">换船按耐久比例折算，货物不得超过新船舱容</div>
     <div class="ship-list">${cards}</div>
     <button class="btn ghost wide" data-act="closeOverlay">关闭</button>`,
    1000
  );
}

function buyShip(id) {
  const s = SHIPS[id];
  if (!s) return;
  if (id === 'ghost') return;
  if (state.ownedShips.includes(id)) return;
  if (state.rep < s.rep) {
    toast(`声望不足，需要 ${s.rep}`);
    return;
  }
  if (state.gold < s.price) {
    toast('金币不足');
    return;
  }
  state.gold -= s.price;
  state.ownedShips.push(id);
  addLog(`购入${s.name}，花费 ${s.price} 金`);
  save();
  const ok = switchShip(id, true);
  openShips();
  toast(ok ? `已换乘${s.name}` : `已购入${s.name}，货物超载暂未换乘`);
}

function switchShip(id, silent) {
  const s = SHIPS[id];
  if (!s) return false;
  if (state.shipId === id) return true;
  if (!state.ownedShips.includes(id)) return false;
  if (cargoCount() > s.cap) {
    toast(`货物 ${cargoCount()} 超过${s.name}舱容 ${s.cap}`);
    return false;
  }
  const ratio = state.maxDur > 0 ? state.dur / state.maxDur : 1;
  state.shipId = id;
  state.maxDur = s.dur;
  state.cap = s.cap;
  state.dur = clamp(1, s.dur, Math.round(s.dur * ratio));
  addLog(`在${PORTS[state.location.id].name}换乘${s.name}`);
  save();
  renderPort();
  if (!silent) {
    openShips();
    toast(`已换乘${s.name}`);
  }
  return true;
}

function openRecruit() {
  const total = totalSailors();
  const cards = Object.entries(SAILORS)
    .map(
      ([type, s]) => `<div class="crew-card">
        <img src="../images/${s.img}.png" alt="">
        <div class="info">
          <div class="name">${s.name}</div>
          <div class="desc">${s.desc} · 雇佣 ${s.cost} 金</div>
        </div>
        <div class="count">${state.sailors[type] || 0}</div>
        <button class="btn small" data-act="hire" data-type="${type}" ${
        state.gold < s.cost || total >= currentShip().crewCap ? 'disabled' : ''
      }>雇佣</button>
      </div>`
    )
    .join('');

  openModal(
    `<div class="modal-title">港口招募</div>
     <div class="modal-line">当前船员 ${total} 人（${currentShip().name}统率上限 ${currentShip().crewCap}）</div>
     <div class="crew-list">${cards}</div>
     <button class="btn ghost wide" data-act="closeOverlay">关闭</button>`,
    920
  );
}

function hire(type) {
  const s = SAILORS[type];
  if (state.gold < s.cost) {
    toast('金币不足');
    return;
  }
  if (totalSailors() >= currentShip().crewCap) {
    toast('船员已满');
    return;
  }
  state.gold -= s.cost;
  state.sailors[type] = (state.sailors[type] || 0) + 1;
  state.quest.stats.hires += 1;
  addLog(`在${PORTS[state.location.id].name}雇佣${s.name}×1，花费 ${s.cost} 金`);
  save();
  openRecruit();
  toast(`雇佣${s.name}成功`);
}

function openCaptain() {
  openModal(
    `<div class="modal-title">船长</div>
     <div style="display:flex;gap:26px;align-items:center">
       <img src="../images/captain_yixia.png" style="width:250px;height:310px;object-fit:cover;border-radius:18px;border:3px solid #b8894a" alt="">
       <div>
         <div style="font-size:40px;font-weight:700">义侠船长</div>
         <div class="modal-line">统率 30 · 航海 25 · 威望 40</div>
         <div class="modal-line">主动：集中炮火，每场海战 1 次，下次炮击 ×1.5</div>
         <div class="modal-line">被动：水手士气更稳</div>
       </div>
     </div>
     <button class="btn ghost wide" data-act="closeOverlay">关闭</button>`,
    960
  );
}

function openSailors() {
  const rows = Object.entries(SAILORS)
    .map(
      ([type, s]) => `<div class="crew-card">
        <img src="../images/${s.img}.png" alt="">
        <div class="info"><div class="name">${s.name}</div><div class="desc">${s.desc}</div></div>
        <div class="count">${state.sailors[type] || 0}</div>
      </div>`
    )
    .join('');
  openModal(
    `<div class="modal-title">船队</div>
     <div class="crew-list">${rows}</div>
     <div class="modal-line">海战三选一：炮击克接舷，接舷克转向，转向克炮击。</div>
     <button class="btn ghost wide" data-act="closeOverlay">关闭</button>`,
    900
  );
}

// ---------------------------------------------------------------- 世界海图

// ---------------------------------------------------------------- 世界地图

const GLOBE = {
  // 魔改世界底图：归一化 0—1000 的大陆轮廓
  lands: [
    { name: '北荒', pts: [[120, 120], [210, 92], [300, 120], [318, 190], [282, 240], [240, 300], [196, 286], [170, 232], [120, 206], [104, 160]], label: [200, 200] },
    { name: '南荒', pts: [[250, 330], [300, 338], [322, 390], [314, 458], [286, 532], [254, 512], [238, 452], [242, 392]], label: [278, 430] },
    { name: '西域', pts: [[470, 132], [536, 118], [566, 150], [552, 204], [512, 236], [474, 208], [458, 168]], label: [512, 178] },
    { name: '沙海', pts: [[486, 250], [568, 244], [592, 300], [574, 380], [542, 444], [500, 430], [476, 352], [470, 300]], label: [528, 340] },
    { name: '大胤', pts: [[556, 120], [650, 96], [790, 112], [872, 158], [858, 220], [812, 272], [742, 300], [672, 282], [618, 246], [578, 196]], label: [700, 190] },
    { name: '南洋', pts: [[720, 300], [800, 292], [842, 322], [818, 360], [764, 368], [724, 340]], label: [780, 330] },
    { name: '东洲', pts: [[790, 398], [882, 392], [912, 442], [886, 494], [826, 504], [782, 462]], label: [844, 446] },
    { name: '冰原', pts: [[80, 944], [920, 944], [920, 978], [80, 978]], label: [500, 954] },
  ],
  // 可航行区域（东亚）
  play: { x: 778, y: 250, w: 139, h: 250 },
};

function openGlobalMap() {
  if (explore.running) {
    stopExplore();
    ui.mapPaused = true;
  }
  const unlocked = REGIONS.filter((r) => state.regions[r.id]).length;
  const rail = unlocked > 0;
  openOverlay(
    `<div class="wm-panel">
      <div class="wm-head">
        <div class="wm-title">世界地图</div>
        <div class="wm-actions">
          <button class="btn small ghost" data-act="closeGlobalMap">关闭</button>
        </div>
      </div>
      <div class="wm-body">
        <div class="wm-stage">
          <canvas id="gm-canvas" width="980" height="980"></canvas>
          <button class="wm-hit ${rail ? 'on' : 'off'}" data-act="gmEast"
            style="left:${GLOBE.play.x / 10}%;top:${GLOBE.play.y / 10}%;width:${GLOBE.play.w / 10}%;height:${GLOBE.play.h / 10}%">
            <span>${rail ? '大胤海域' : '未开放 · 需抵达旧港'}</span>
          </button>
        </div>
      </div>
      <div class="wm-foot">${
        rail
          ? `大胤航线已开通 · 已解锁 ${unlocked} / ${REGIONS.length} 片海域 · 点击大胤查看海图`
          : '尚未开通航线 · 先抵达旧港'
      }</div>
    </div>`,
    false
  );
  drawGlobalMap();
}

function drawGlobalMap() {
  const cv = document.getElementById('gm-canvas');
  if (!cv) return;
  const g = cv.getContext('2d');
  const S = cv.width;

  const bg = g.createLinearGradient(0, 0, S, S);
  bg.addColorStop(0, '#0b2d48');
  bg.addColorStop(1, '#05131f');
  g.fillStyle = bg;
  g.fillRect(0, 0, S, S);

  // 经纬网
  g.strokeStyle = 'rgba(140,200,230,.1)';
  g.lineWidth = 1;
  for (let i = 0; i <= 10; i += 1) {
    const p = (i / 10) * S;
    g.beginPath();
    g.moveTo(p, 0);
    g.lineTo(p, S);
    g.stroke();
    g.beginPath();
    g.moveTo(0, p);
    g.lineTo(S, p);
    g.stroke();
  }
  // 赤道
  g.strokeStyle = 'rgba(226,184,107,.22)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(0, S / 2);
  g.lineTo(S, S / 2);
  g.stroke();

  const k = S / 1000;
  GLOBE.lands.forEach((land) => {
    g.beginPath();
    land.pts.forEach((p, i) => {
      if (i) g.lineTo(p[0] * k, p[1] * k);
      else g.moveTo(p[0] * k, p[1] * k);
    });
    g.closePath();
    g.fillStyle = '#c9b184';
    g.fill();
    g.strokeStyle = 'rgba(70,50,30,.85)';
    g.lineWidth = 2;
    g.stroke();

    g.beginPath();
    land.pts.forEach((p, i) => {
      const cx = land.label[0];
      const cy = land.label[1];
      const X = (cx + (p[0] - cx) * 0.78) * k;
      const Y = (cy + (p[1] - cy) * 0.78) * k;
      if (i) g.lineTo(X, Y);
      else g.moveTo(X, Y);
    });
    g.closePath();
    g.fillStyle = 'rgba(104,148,88,.9)';
    g.fill();

    g.font = 'bold 26px "Songti SC","STSong","SimSun",serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = 'rgba(40,30,18,.8)';
    g.fillText(land.name, land.label[0] * k, land.label[1] * k);
  });

  // 可航行海域高亮
  g.fillStyle = 'rgba(226,184,107,.1)';
  g.fillRect(GLOBE.play.x * k, GLOBE.play.y * k, GLOBE.play.w * k, GLOBE.play.h * k);
  g.setLineDash([10, 8]);
  g.strokeStyle = 'rgba(226,184,107,.85)';
  g.lineWidth = 3;
  g.strokeRect(GLOBE.play.x * k, GLOBE.play.y * k, GLOBE.play.w * k, GLOBE.play.h * k);
  g.setLineDash([]);

  // 东亚港口 / 航点
  LOCATIONS.forEach((l) => {
    const X = (GLOBE.play.x + (l.x / WORLD.size) * GLOBE.play.w) * k;
    const Y = (GLOBE.play.y + (l.y / WORLD.size) * GLOBE.play.h) * k;
    g.beginPath();
    g.arc(X, Y, l.type === 'port' ? 4 : 2.5, 0, Math.PI * 2);
    g.fillStyle = l.type === 'port' ? '#e2b86b' : '#7fd6c4';
    g.fill();
  });

  // 玩家在东亚海域内的相对位置
  if (state.pos) {
    const X = (GLOBE.play.x + (state.pos.x / WORLD.size) * GLOBE.play.w) * k;
    const Y = (GLOBE.play.y + (state.pos.y / WORLD.size) * GLOBE.play.h) * k;
    g.beginPath();
    g.arc(X, Y, 8, 0, Math.PI * 2);
    g.fillStyle = '#7fe8ff';
    g.fill();
    g.strokeStyle = '#e8fbff';
    g.lineWidth = 2;
    g.stroke();
  }

  // 其他大洲的未开放标记
  g.font = 'bold 20px "Songti SC","STSong","SimSun",serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = 'rgba(220,205,170,.55)';
  g.fillText('未开放', 200 * k, 250 * k);
  g.fillText('未开放', 512 * k, 300 * k);
  g.fillText('未开放', 278 * k, 500 * k);
  g.fillText('未开放', 844 * k, 520 * k);
}

function openWorldMap(regionId) {
  const region = regionId ? REGIONS.find((r) => r.id === regionId) : null;
  if (regionId && (!region || !state.regions[region.id])) {
    toast('该海域尚未解锁');
    return;
  }
  // 看海图时暂停航行，避免背后继续触发事件
  if (explore.running) {
    stopExplore();
    ui.mapPaused = true;
  }
  const unlockedCount = REGIONS.filter((r) => state.regions[r.id]).length;
  const hits = region
    ? ''
    : `<div class="wm-hits">${REGIONS.map((r) => {
        const on = !!state.regions[r.id];
        const port = LOCATIONS.find((l) => l.id === r.port);
        return `<button class="wm-hit ${on ? 'on' : 'off'}" data-act="wmRegion" data-region="${r.id}"
          style="left:${((r.x / WORLD.size) * 100).toFixed(2)}%;top:${((r.y / WORLD.size) * 100).toFixed(
          2
        )}%;width:${((r.w / WORLD.size) * 100).toFixed(2)}%;height:${((r.h / WORLD.size) * 100).toFixed(2)}%">
          <span>${on ? r.name : `未解锁 · 需抵达${port ? port.name : ''}`}</span>
        </button>`;
      }).join('')}</div>`;

  const portHits = region
    ? (() => {
        const S = 980;
        const pad = 50;
        const scale = (S - pad * 2) / Math.max(region.w, region.h);
        const ox = pad + (S - pad * 2 - region.w * scale) / 2;
        const oy = pad + (S - pad * 2 - region.h * scale) / 2;
        return `<div class="wm-ports">${LOCATIONS.filter(
          (l) => l.type === 'port' && REGION_BY_PORT[l.id] === region.id
        )
          .map((l) => {
            const px = ox + (l.x - region.x) * scale;
            const py = oy + (l.y - region.y) * scale;
            return `<button class="wm-port" data-act="wmTeleport" data-port="${l.id}"
              title="传送至${l.name}"
              style="left:${((px / S) * 100).toFixed(2)}%;top:${((py / S) * 100).toFixed(2)}%">${l.name}</button>`;
          })
          .join('')}</div>`;
      })()
    : '';

  openOverlay(
    `<div class="wm-panel">
      <div class="wm-head">
        <div class="wm-title">${region ? `${region.name}海图` : '大胤海图'}</div>
        <div class="wm-actions">
          ${region ? '' : '<button class="btn small ghost" data-act="globalMap">世界地图</button>'}
          <button class="btn small ghost" data-act="${region ? 'wmBack' : 'closeWorldMap'}">${
      region ? '返回' : '关闭'
    }</button>
        </div>
      </div>
      <div class="wm-body">
        <div class="wm-stage">
          <canvas id="wm-canvas" width="980" height="980"></canvas>
          ${portHits}
          ${hits}
        </div>
      </div>
      <div class="wm-foot">${
        region
          ? `已解锁 · ${region.desc} · 点击港口传送${
              TELEPORT_RULE.item ? `（消耗 ${TELEPORT_RULE.qty} 个${TELEPORT_RULE.name}）` : '（后期需道具）'
            }`
          : `已解锁 ${unlockedCount} / ${REGIONS.length} 片海域 · 点击已开海域进入，港口可传送`
      }</div>
    </div>`,
    false
  );
  drawWorldMap(region);
}

function teleportToPort(id) {
  const loc = LOCATIONS.find((l) => l.id === id && l.type === 'port');
  if (!loc) return;
  const rid = REGION_BY_PORT[id];
  if (!state.regions[rid]) {
    toast('该海域尚未解锁');
    return;
  }
  if (TELEPORT_RULE.item) {
    const have = state.cargo[TELEPORT_RULE.item] || 0;
    if (have < TELEPORT_RULE.qty) {
      toast(`传送需要 ${TELEPORT_RULE.qty} 个${TELEPORT_RULE.name}`);
      return;
    }
    state.cargo[TELEPORT_RULE.item] -= TELEPORT_RULE.qty;
    if (state.cargo[TELEPORT_RULE.item] <= 0) delete state.cargo[TELEPORT_RULE.item];
  }
  ui.mapPaused = false;
  closeOverlay();
  addLog(`传送至${loc.name}`);
  enterPort(id);
}

function drawWorldMap(region) {
  const cv = document.getElementById('wm-canvas');
  if (!cv) return;
  const g = cv.getContext('2d');
  const S = cv.width;
  const view = region
    ? { x: region.x, y: region.y, w: region.w, h: region.h }
    : { x: 0, y: 0, w: WORLD.size, h: WORLD.size };
  const pad = region ? 50 : 0;
  const scale = (S - pad * 2) / Math.max(view.w, view.h);
  const ox = pad + (S - pad * 2 - view.w * scale) / 2;
  const oy = pad + (S - pad * 2 - view.h * scale) / 2;
  const mx = (x) => ox + (x - view.x) * scale;
  const my = (y) => oy + (y - view.y) * scale;

  const bg = g.createLinearGradient(0, 0, S, S);
  bg.addColorStop(0, '#0a2c46');
  bg.addColorStop(1, '#061826');
  g.fillStyle = bg;
  g.fillRect(0, 0, S, S);

  // 经纬网格
  g.strokeStyle = 'rgba(140,200,230,.08)';
  g.lineWidth = 1;
  const step = region ? Math.max(2000, Math.round(view.w / 9 / 1000) * 1000) : 8000;
  for (let x = Math.ceil(view.x / step) * step; x < view.x + view.w; x += step) {
    g.beginPath();
    g.moveTo(mx(x), 0);
    g.lineTo(mx(x), S);
    g.stroke();
  }
  for (let y = Math.ceil(view.y / step) * step; y < view.y + view.h; y += step) {
    g.beginPath();
    g.moveTo(0, my(y));
    g.lineTo(S, my(y));
    g.stroke();
  }

  // 岛屿
  world.islands.forEach((s) => {
    if (
      region &&
      (s.cx + s.hit < view.x ||
        s.cx - s.hit > view.x + view.w ||
        s.cy + s.hit < view.y ||
        s.cy - s.hit > view.y + view.h)
    ) {
      return;
    }
    g.beginPath();
    s.pts.forEach((p, i) => {
      const X = mx(p.x);
      const Y = my(p.y);
      if (i) g.lineTo(X, Y);
      else g.moveTo(X, Y);
    });
    g.closePath();
    g.fillStyle = '#c9b184';
    g.fill();
    g.strokeStyle = 'rgba(60,44,26,.75)';
    g.lineWidth = region ? 2 : 1;
    g.stroke();

    g.beginPath();
    s.pts.forEach((p, i) => {
      const X = mx(s.cx + (p.x - s.cx) * 0.76);
      const Y = my(s.cy + (p.y - s.cy) * 0.76);
      if (i) g.lineTo(X, Y);
      else g.moveTo(X, Y);
    });
    g.closePath();
    g.fillStyle = 'rgba(101,148,86,.92)';
    g.fill();
  });

  // 海域边界
  if (!region) {
    REGIONS.forEach((r) => {
      const on = !!state.regions[r.id];
      g.setLineDash(on ? [] : [10, 9]);
      g.strokeStyle = on ? 'rgba(226,184,107,.9)' : 'rgba(150,140,120,.35)';
      g.lineWidth = on ? 3 : 2;
      g.strokeRect(mx(r.x), my(r.y), r.w * scale, r.h * scale);
      g.setLineDash([]);
    });
  }

  // 港口与副本
  LOCATIONS.forEach((l) => {
    const unlocked = !!state.regions[REGION_BY_PORT[l.id]];
    if (region && !unlocked) return;
    const X = mx(l.x);
    const Y = my(l.y);
    g.beginPath();
    g.arc(X, Y, region ? 10 : 5, 0, Math.PI * 2);
    g.fillStyle = l.type === 'port' ? '#e2b86b' : '#b58cff';
    g.fill();
    g.strokeStyle = '#1a1208';
    g.lineWidth = 2;
    g.stroke();
    if (region && l.type !== 'port') {
      const fs = 34;
      g.font = `bold ${fs}px "Songti SC","STSong","SimSun",serif`;
      const tw = g.measureText(l.name).width;
      const ty = Y + (region ? 18 : 8);
      g.fillStyle = 'rgba(10,20,30,.72)';
      g.fillRect(X - tw / 2 - 9, ty - 2, tw + 18, fs + 6);
      g.textAlign = 'center';
      g.textBaseline = 'top';
      g.fillStyle = '#f3e2b8';
      g.fillText(l.name, X, ty + 2);
    }
  });

  // 玩家位置
  if (state.pos) {
    const X = mx(state.pos.x);
    const Y = my(state.pos.y);
    if (X > -30 && X < S + 30 && Y > -30 && Y < S + 30) {
      g.beginPath();
      g.arc(X, Y, region ? 26 : 15, 0, Math.PI * 2);
      g.strokeStyle = 'rgba(127,232,255,.4)';
      g.lineWidth = 2;
      g.stroke();
      g.beginPath();
      g.arc(X, Y, region ? 12 : 7, 0, Math.PI * 2);
      g.fillStyle = '#7fe8ff';
      g.fill();
      g.strokeStyle = '#e8fbff';
      g.lineWidth = 2;
      g.stroke();
    }
  }
}

function openLog() {
  const items =
    (state.log || []).map((x) => `<div class="log-item">${x}</div>`).join('') ||
    '<div class="log-item">暂无记录</div>';
  openModal(
    `<div class="modal-title">航海日志</div><div class="log-list">${items}</div>
     <button class="btn ghost wide" data-act="closeOverlay">关闭</button>`,
    900
  );
}

function confirmReset() {
  openModal(
    `<div class="modal-title">重新开始</div>
     <div class="modal-line" style="text-align:center">当前进度会被清空，确定吗？</div>
     <div class="modal-row">
       <button class="btn small" data-act="resetYes">确认重开</button>
       <button class="btn small ghost" data-act="closeOverlay">取消</button>
     </div>`,
    760
  );
}

function resetGame() {
  localStorage.removeItem(SAVE_KEY);
  state = defaultState();
  ui.screen = 'splash';
  ui.trade = null;
  ui.battle = null;
  ui.dungeon = null;
  ui.resultCb = null;
  closeOverlay();
  renderSplash();
  toast('已重新开始');
}

// ---------------------------------------------------------------- 海战

function startBattle(opts) {
  const o = opts || {};
  const ghost = o.enemyImg === 'ship_ghost';
  ui.battle = {
    enemy: {
      name: o.enemyName || '海盗船',
      img: o.enemyImg || 'ship_pirate',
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
    dest: o.dest || null,
    onWin: o.onWin || null,
  };
  if (currentShip().ability.id === 'mist') {
    // 幽灵船开战先声夺人
    ui.battle.enemy.morale = Math.max(0, ui.battle.enemy.morale - 15);
  }
  ui.screen = 'battle';
  renderBattle();
}

function renderBattle() {
  const b = ui.battle;
  if (!b) return;
  ui.screen = 'battle';
  setScreen('battle');

  const ep = clamp(0, 100, (b.enemy.dur / b.enemy.maxDur) * 100);
  const pp = clamp(0, 100, (state.dur / state.maxDur) * 100);
  const turnLocked = b.round === b.turnLockRound;

  screens.battle.innerHTML = `
    <img class="bg" src="../images/bg_battle.png" alt="">
    <div class="battle-wrap">
      <div class="battle-top">
        <div class="round-chip">第 ${b.round} / ${CFG.battle.maxRounds} 回合</div>
        <div class="battle-reason">${b.over ? '战斗结束' : b.reason || ''}</div>
      </div>

      <div class="fighter enemy">
        <img src="../images/${b.enemy.img}.png" alt="">
        <div class="meta">
          <div class="fighter-name">
            <span>${b.enemy.name}</span>
            <span class="crew">炮${b.enemy.sailors.gunner} 接${b.enemy.sailors.boarder} 帆${b.enemy.sailors.rigger}</span>
          </div>
          <div class="bar"><i style="width:${ep}%"></i></div>
          <div class="fighter-sub">耐久 ${Math.max(0, Math.ceil(b.enemy.dur))} · 士气 ${Math.max(0, Math.round(b.enemy.morale))}</div>
        </div>
      </div>

      <div class="battle-log">${b.log}</div>

      <div class="fighter player">
        <img src="../images/${currentShip().img}.png" alt="">
        <div class="meta">
          <div class="fighter-name">
            <span>你的${currentShip().name}</span>
            <span class="crew">炮${state.sailors.gunner} 接${state.sailors.boarder} 帆${state.sailors.rigger}</span>
          </div>
          <div class="bar"><i style="width:${pp}%"></i></div>
          <div class="fighter-sub">耐久 ${Math.max(0, Math.ceil(state.dur))} · 士气 ${Math.max(
    0,
    Math.round(b.playerMorale)
  )} · ${currentShip().ability.name}</div>
        </div>
      </div>

      <div class="skill-row">
        <button class="btn small ${b.skillArmed ? 'armed' : ''}" data-act="skill" ${
    b.skillUsed || b.busy ? 'disabled' : ''
  }>集中炮火 ×1.5</button>
        <span class="skill-tip">每场一次 · 下次炮击生效，之后一回合无法转向</span>
      </div>

      <div class="tactics">
        <button class="tactic" data-act="tactic" data-choice="cannon" ${b.busy ? 'disabled' : ''}>
          <img src="../images/tactic_cannon.png" alt=""><span>炮击</span><span class="key">克接舷</span>
        </button>
        <button class="tactic" data-act="tactic" data-choice="board" ${b.busy ? 'disabled' : ''}>
          <img src="../images/tactic_board.png" alt=""><span>接舷</span><span class="key">克转向</span>
        </button>
        <button class="tactic" data-act="tactic" data-choice="turn" ${
    b.busy || turnLocked ? 'disabled' : ''
  }>
          <img src="../images/tactic_turn.png" alt=""><span>转向</span><span class="key">${turnLocked ? '舵损' : '克炮击'}</span>
        </button>
      </div>
    </div>`;
}

function useSkill() {
  const b = ui.battle;
  if (!b || b.busy || b.skillUsed) return;
  b.skillUsed = true;
  b.skillArmed = true;
  b.log = '船长喝令：集中炮火！下一次炮击伤害提升 50%。';
  renderBattle();
}

function aiChoose(last) {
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

function tacticCount(side, choice) {
  const crew = side === 'player' ? state.sailors : ui.battle.enemy.sailors;
  if (choice === 'cannon') return crew.gunner;
  if (choice === 'board') return crew.boarder;
  return crew.rigger * CFG.battle.turnFactor;
}

function calcDamage(side, choice, mult, skill) {
  const b = ui.battle;
  let dmg = tacticCount(side, choice) * CFG.battle.damagePerSailor * CFG.battle.skillLevel * mult;
  if (skill) dmg *= CFG.battle.skillMult;
  if (side === 'player') {
    const sh = currentShip();
    if (choice === 'cannon') dmg *= sh.cannon;
    else if (choice === 'board') dmg *= sh.board;
    // 福船：首个炮击回合齐射
    if (choice === 'cannon' && b.round === 1 && sh.ability.id === 'salvo') dmg *= 1.5;
  }
  const morale = side === 'player' ? b.playerMorale : b.enemy.morale;
  if (morale <= 30) dmg *= 0.75;
  return Math.round(dmg);
}

function chooseTactic(choice) {
  const b = ui.battle;
  if (!b || b.busy || b.over) return;
  if (choice === 'turn' && b.round === b.turnLockRound) {
    toast('转舵受损，本回合无法转向');
    return;
  }

  b.busy = true;
  const useSkillNow = b.skillArmed && choice === 'cannon';
  if (useSkillNow) b.skillArmed = false;

  const enemyChoice = aiChoose(b.lastPlayerChoice);
  const pm = counterMult(choice, enemyChoice);
  const em = counterMult(enemyChoice, choice);
  let pd = calcDamage('player', choice, pm, useSkillNow);
  let ed = calcDamage('enemy', enemyChoice, em, false);

  const sh = currentShip();
  let ironNow = false;
  let mistNow = false;
  // 福船：接舷时护住船舷
  if (sh.ability.id === 'salvo' && choice === 'board') ed = Math.round(ed * 0.9);
  // 快蟹船：转向时更灵活
  if (sh.ability.id === 'gale' && choice === 'turn') ed = Math.round(ed * 0.85);
  // 楼船：每场首次受伤减免
  if (sh.ability.id === 'iron' && !b.guardUsed && ed > 0) {
    ed = Math.round(ed * 0.7);
    b.guardUsed = true;
    ironNow = true;
  }
  // 幽灵船：首回合免伤一次
  if (sh.ability.id === 'mist' && b.round === 1 && !b.mistUsed && ed > 0) {
    ed = 0;
    b.mistUsed = true;
    mistNow = true;
  }

  if (b.playerDodge && enemyChoice === 'board') ed = Math.round(ed * CFG.battle.dodgeFactor);
  b.playerDodge = choice === 'turn';
  b.lastPlayerChoice = choice;

  b.enemy.dur = Math.max(0, b.enemy.dur - pd * CFG.battle.durFactor);
  state.dur = Math.max(0, state.dur - ed * CFG.battle.incomingDurFactor);
  b.enemy.morale = Math.max(0, b.enemy.morale - pd / CFG.battle.moraleDiv);
  b.playerMorale = Math.max(0, b.playerMorale - ed / CFG.battle.moraleDiv);

  if (useSkillNow) b.turnLockRound = b.round + 1;

  const extra = [];
  if (pm > 1) extra.push('你克制了对方');
  if (em > 1) extra.push('对方克制了你');
  if (useSkillNow) extra.push('集中炮火生效');
  if (b.playerDodge) extra.push('你调整了航向');
  if (sh.ability.id === 'salvo' && choice === 'cannon' && b.round <= 1) extra.push('舷侧齐射');
  if (sh.ability.id === 'salvo' && choice === 'board') extra.push('护住船舷');
  if (sh.ability.id === 'gale' && choice === 'turn') extra.push('疾风闪避');
  if (ironNow) extra.push('铁壁挡下部分伤害');
  if (mistNow) extra.push('迷雾护体，伤害归零');
  b.log = `你选${TACTIC_LABEL[choice]}，敌方选${TACTIC_LABEL[enemyChoice]}。造成 ${pd} 伤害，承受 ${ed} 伤害${
    extra.length ? '（' + extra.join('，') + '）' : ''
  }。`;

  save();
  renderBattle();

  setTimeout(() => {
    if (!ui.battle) return;
    const bb = ui.battle;
    if (bb.enemy.dur <= 0 || state.dur <= 0 || bb.round >= CFG.battle.maxRounds) {
      endBattle();
      return;
    }
    bb.round += 1;
    bb.busy = false;
    renderBattle();
  }, 1500);
}

function endBattle() {
  const b = ui.battle;
  if (!b) return;
  b.over = true;
  b.busy = true;

  const enemyDead = b.enemy.dur <= 0;
  const playerDead = state.dur <= 0;
  const win = enemyDead ? !playerDead : !playerDead && state.dur > b.enemy.dur;

  if (win) {
    const gold = 120 + Math.floor(Math.random() * 80);
    // P0：胜利额外缴获 1—2 件货物，抵消修理成本
    const pool = ['porcelain', 'tea', 'spice', 'silk', 'spirit'];
    const loot = [];
    const count = 1 + Math.floor(Math.random() * 2);
    for (let i = 0; i < count; i += 1) {
      if (cargoCount() >= state.cap) break;
      const gid = pool[Math.floor(Math.random() * pool.length)];
      state.cargo[gid] = (state.cargo[gid] || 0) + 1;
      loot.push(GOODS[gid].name);
    }
    state.gold += gold;
    state.rep = clamp(-100, 100, state.rep + 2);
    state.quest.stats.wins += 1;
    if (b.enemy.img === 'ship_ghost') state.quest.stats.ghostWins += 1;
    const lootText = loot.length ? ` · 缴获${loot.join('、')}` : '';
    addLog(`海战胜利，缴获 ${gold} 金币${lootText}`);
    b.log = `敌船失去战斗力！缴获 ${gold} 金币${lootText}。`;
    renderBattle();
    save();
    setTimeout(() => {
      showResult('海战胜利', `缴获 ${gold} 金币 · 声望 +2${lootText}`, () => {
        const cb = b.onWin;
        ui.battle = null;
        if (cb) cb();
        else if (b.dest) enterPort(b.dest);
        else enterExplore();
      });
    }, 700);
    return;
  }

  b.log = '船体严重受损，你被迫撤离战场。';
  renderBattle();
  setTimeout(() => {
    showResult('海战失利', '损失三成货物，船体耐久保留四成，被拖回最近的港口', () => {
      loseCargoPart(0.3);
      state.dur = Math.max(1, Math.round(state.maxDur * 0.4));
      const np = nearestPort(state.pos);
      state.pos = { x: np.x, y: np.y };
      state.location = { type: 'port', id: np.id };
      state.portId = np.id;
      addLog(`海战失利，损失三成货物，被拖回${np.name}`);
      save();
      ui.battle = null;
      renderPort();
    });
  }, 700);
}

// ---------------------------------------------------------------- 副本

function enterDungeon() {
  ui.dungeon = { node: 'start', visited: state.visitedDungeon };
  state.visitedDungeon = true;
  unlockRegionForPort('mist_isle');
  save();
  ui.screen = 'dungeon';
  renderDungeon();
}

function getDungeonNode(id) {
  const base = DUNGEON[id];
  if (!ui.dungeon || !ui.dungeon.visited) return base;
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

function renderDungeon() {
  if (!ui.dungeon) return;
  ui.screen = 'dungeon';
  setScreen('dungeon');
  const node = getDungeonNode(ui.dungeon.node);
  const options = node.options
    .map(
      (o, i) => `<button class="option" data-act="dungeonOption" data-idx="${i}">
        <span>${o.label}</span>
        <span class="hint">${o.hint}</span>
      </button>`
    )
    .join('');

  screens.dungeon.innerHTML = `
    <img class="bg" src="../images/bg_dungeon.png" alt="">
    ${statusBarHTML()}
    <div class="dungeon-wrap">
      <div class="dungeon-title">雾隐岛${ui.dungeon.visited ? ' · 故地重游' : ''}</div>
      <div class="dungeon-text">${node.text}</div>
      <div class="dungeon-options">${options}</div>
    </div>`;
}

function applyEffects(fx) {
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
  save();
  return true;
}

function dungeonOption(idx) {
  if (!ui.dungeon) return;
  const node = getDungeonNode(ui.dungeon.node);
  const opt = node.options[idx];
  if (!opt) return;

  if (opt.effects && !applyEffects(opt.effects)) return;
  addLog(`雾隐岛：${opt.label}（${opt.hint}）`);
  toast(opt.hint);

  if (opt.battle === 'ghost') {
    startBattle({
      enemyName: '幽灵船',
      enemyImg: 'ship_ghost',
      reason: '幽灵船从雾中缓缓升起',
      onWin: () => {
        state.gold += 300;
        state.rep = clamp(-100, 100, state.rep + 3);
        addLog('击败幽灵船，获得 300 金币');
        if (!state.ownedShips.includes('ghost')) {
          unlockGhostShip();
          addLog('缴获一艘幽灵船，可在船坞换乘');
        }
        ui.dungeon.node = 'end';
        save();
        renderDungeon();
        toast('幽灵船沉入雾中');
      },
    });
    return;
  }

  if (opt.next === null) {
    leaveDungeon();
    return;
  }

  ui.dungeon.node = opt.next || 'end';
  save();
  renderDungeon();
}

function leaveDungeon() {
  ui.dungeon = null;
  state.quest.stats.dungeonClears += 1;
  save();
  if (state.water <= 0) {
    forcedReturn();
    return;
  }
  enterExplore();
}

// ---------------------------------------------------------------- 事件

// 点击右上角小地图：点到哪，视角展示到哪；点港口标记则直接传送
const miniMapEl = document.getElementById('mini3d');
if (miniMapEl) {
  miniMapEl.style.cursor = 'pointer';
  miniMapEl.addEventListener('click', (e) => {
    if (ui.screen !== 'explore') return;
    const r = miniMapEl.getBoundingClientRect();
    // 与局部海图一致：小地图中心是船，跨度 24k 世界
    const R = 12000;
    const cx = state.pos ? state.pos.x : WORLD.size / 2;
    const cy = state.pos ? state.pos.y : WORLD.size / 2;
    const wx = Math.max(0, Math.min(WORLD.size, cx + ((e.clientX - r.left) / r.width - 0.5) * R * 2));
    const wy = Math.max(0, Math.min(WORLD.size, cy + ((e.clientY - r.top) / r.height - 0.5) * R * 2));
    const port = LOCATIONS.find(
      (l) => l.type === 'port' && Math.hypot(l.anchor.x - wx, l.anchor.y - wy) < 1600
    );
    if (port) {
      teleportToPort(port.id);
      return;
    }
    if (window.Explore3D && Explore3D.isOn()) {
      explore.target = { x: wx, y: wy };
      Explore3D.panTo(wx, wy);
      updateHint();
      toast('已标记目标');
    } else {
      openWorldMap();
    }
  });
}

$stage.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;

  switch (act) {
    case 'login':
      doLogin();
      break;
    case 'logout':
      doLogout();
      break;
    case 'start':
      if (state.location && state.location.type === 'port') enterPort(state.location.id);
      else enterExplore();
      break;
    case 'dock':
      dockAt();
      break;
    case 'zoomIn':
      setZoom(explore.zoom * 1.18);
      break;
    case 'zoomOut':
      setZoom(explore.zoom / 1.18);
      break;
    case 'toggleView':
      toggleView3D();
      break;
    case 'recenter':
      recenterCamera();
      break;
    case 'leavePort':
      departPort();
      break;
    case 'openDock':
      openDock();
      break;
    case 'openShips':
      openShips();
      break;
    case 'buyShip':
      buyShip(el.dataset.ship);
      break;
    case 'switchShip':
      switchShip(el.dataset.ship, false);
      break;
    case 'openRecruit':
      openRecruit();
      break;
    case 'openCaptain':
      openCaptain();
      break;
    case 'openSailors':
      openSailors();
      break;
    case 'openLog':
      openLog();
      break;
    case 'openQuests':
      openQuests();
      break;
    case 'toggleGuide':
      toggleGuide();
      break;
    case 'guideAction':
      runGuideAction();
      break;
    case 'openWorldMap':
      openWorldMap();
      break;
    case 'gmEast': {
      const unlocked = REGIONS.some((r) => state.regions[r.id]);
      if (!unlocked) {
        toast('航线未开通：先抵达旧港');
        break;
      }
      openWorldMap();
      break;
    }
    case 'globalMap':
      openGlobalMap();
      break;
    case 'closeGlobalMap':
    case 'closeWorldMap':
      closeOverlay();
      if (ui.mapPaused) {
        ui.mapPaused = false;
        if (ui.screen === 'explore') startExplore();
      }
      break;
    case 'wmBack':
      openWorldMap();
      break;
    case 'wmRegion': {
      const rid = el.dataset.region;
      const region = REGIONS.find((r) => r.id === rid);
      if (!region) break;
      if (!state.regions[rid]) {
        const port = LOCATIONS.find((l) => l.id === region.port);
        toast(`未解锁：先抵达${port ? port.name : '对应港口'}`);
        break;
      }
      openWorldMap(rid);
      break;
    }
    case 'wmTeleport':
      teleportToPort(el.dataset.port);
      break;
    case 'confirmReset':
      confirmReset();
      break;
    case 'resetYes':
      resetGame();
      break;
    case 'closeOverlay':
      closeOverlay();
      break;
    case 'trade':
      openTradeSheet(el.dataset.goods);
      break;
    case 'qty': {
      if (!ui.trade) return;
      const { maxBuy, maxSell } = tradeLimits(ui.trade.gid);
      const cap = Math.max(1, maxBuy, maxSell);
      ui.trade.qty = clamp(1, cap, ui.trade.qty + Number(el.dataset.delta));
      renderTradeSheet();
      break;
    }
    case 'qty-max': {
      if (!ui.trade) return;
      const { maxBuy, maxSell } = tradeLimits(ui.trade.gid);
      ui.trade.qty = Math.max(1, maxBuy, maxSell);
      renderTradeSheet();
      break;
    }
    case 'buy':
      doTrade('buy');
      break;
    case 'sell':
      doTrade('sell');
      break;
    case 'repair':
      repairShip();
      break;
    case 'water':
      resupply();
      break;
    case 'hire':
      hire(el.dataset.type);
      break;
    case 'skill':
      useSkill();
      break;
    case 'tactic':
      chooseTactic(el.dataset.choice);
      break;
    case 'islandClose':
      closeIslandEvent();
      break;
    case 'jinmenFight':
      closeOverlay();
      startBattle({
        reason: '暗礁后冲出一条小海盗船',
        enemyName: '小海盗',
        enemyImg: 'ship_pirate',
        onWin: () => enterExplore(),
      });
      break;
    case 'wreckSalvage': {
      const gain = 50 + Math.floor(Math.random() * 70);
      state.gold += gain;
      addLog(`沉舟礁：打捞获得 ${gain} 金币`);
      wreckResult(`你撬开货箱，捞到 ${gain} 金币，没惊动任何人。`);
      break;
    }
    case 'wreckRescue':
      if (state.gold < 50) {
        toast('金币不足 50，先凑点钱再来');
        break;
      }
      state.gold -= 50;
      state.rep = clamp(-100, 100, state.rep + 5);
      addLog('沉舟礁：救人一命，声望 +5');
      wreckResult('你把落水的人拉上甲板，声望 +5。对方道了谢，转身游向浅滩。');
      break;
    case 'wreckLoot':
      state.gold += 180;
      state.rep = clamp(-100, 100, state.rep - 5);
      addLog('沉舟礁：强行搜刮，声望 -5');
      wreckResult('你搬空了货箱，金币 +180，声望 -5。船尾的人影沉进了水里。');
      break;
    case 'dungeonOption':
      dungeonOption(Number(el.dataset.idx));
      break;
    case 'resultContinue':
      resultContinue();
      break;
    default:
      break;
  }
});

// ---------------------------------------------------------------- 启动

fit();
if (applySavedAccount()) renderSplash();
else renderLogin();
