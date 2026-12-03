《纵横四海·轻量多人在线版》——给AI的详细需求大纲
文档用途：本大纲可直接作为输入，交给AI编程助手（如Cursor/Claude Code）、AI策划生成器或AI游戏内容生成工具，用于生成策划文档、配置表、核心逻辑代码或可玩原型。所有规则需无歧义、可验收。

0. 给AI的执行指令（先读这一节）
你将根据本大纲完成以下交付物之一（由调用者指定）：

A. 生成完整策划文档（Markdown，含所有规则表、流程图文字描述、配置表结构）

B. 生成核心逻辑代码（TypeScript，含数据模型、物价算法、海战结算、交易税计算、副本状态机）

C. 生成配置表JSON（按第8节Schema，填充示例数据）

D. 生成可玩文字原型（命令行或简单Web，实现P0闭环）

硬性约束：

所有数值必须来自配置表，不得硬编码在逻辑中。

所有概率、税率、上限必须可配置。

每个模块必须附带验收测试用例（Given-When-Then）。

多人部分采用异步为主、轻实时为辅，不得设计实时帧同步。

重社交（帮会/攻城/结婚/师徒）只预留接口，不实现。

1. 项目概述
项	内容
产品名	《纵横四海·轻量多人在线版》
类型	大航海题材轻量多人在线贸易博弈游戏
平台	手机小游戏（微信/抖音小游戏或独立App轻量版）
单局时长	5—10分钟，可随时中断
在线形态	共享海图、异步互动为主、轻实时港口偶遇
核心乐趣	信息差博弈 + 贪婪与恐惧的拉扯
美术风格	文字为主、图标为辅
重社交	暂不开启，架构预留
2. 全局术语与数据单位
术语	定义	单位/范围
水粮	航行体力，移动消耗	整数，0—100
金币	通用货币	整数，≥0
声望	长期行为评价	整数，-100—100
船舱容量	可载货物单位数	整数，10—200
货物重量	每单位货物占用的容量与航速惩罚系数	浮点，0.1—5.0
士气	水手战斗生命值替代	整数，0—100
忠诚度	仅用于预留扩展，P0不启用	—
私密物价	单个玩家看到的港口价格	浮点，保留2位小数
全局供需偏移	全服行为对基础价的缓慢影响	浮点，-0.5—0.5
交易税	玩家间交易抽成	比例，默认5%
每日交易次数	玩家间交易上限	整数，默认10
3. 核心数据模型（实体与字段）
AI需生成以下TypeScript接口或等价JSON Schema。

3.1 Player
ts
interface Player {
  id: string;
  gold: number;              // 金币
  waterFood: number;         // 水粮
  reputation: number;        // 声望
  ship: Ship;
  captain: Captain;
  sailors: Sailor[];
  cargo: CargoItem[];        // 当前货物
  dailyTradeCount: number;   // 今日已交易次数
  dailyTradeResetAt: number; // 重置时间戳
  currentPortId: string | null;
  position: { x: number; y: number }; // 海图坐标
  unlockedBlueprints: string[];
}
3.2 Ship
ts
interface Ship {
  id: string;
  durability: number;      // 耐久，归零沉船
  maxDurability: number;
  baseSpeed: number;       // 基础航速
  baseTurn: number;        // 基础转向
  cargoCapacity: number;   // 船舱容量
  weapons: {               // 武器槽位
    mainCannon: Weapon | null;
    armor: Weapon | null;
    figurehead: Weapon | null; // 船首像
    sails: Weapon | null;      // 帆索
  };
  weightPenalty: number;   // 由货物重量计算得出
}
3.3 Captain
ts
interface Captain {
  id: string;
  name: string;
  command: number;   // 统率 10—50
  navigation: number;// 航海 10—50
  prestige: number;  // 威望 10—50
  activeSkill: Skill | null;  // 主动指令
  passiveAura: Skill | null;  // 被动光环
  cooldowns: Record<string, number>;
}
3.4 Sailor
ts
interface Sailor {
  id: string;
  type: 'gunner' | 'boarder' | 'rigger'; // 炮手/接舷兵/操帆手
  morale: number;      // 士气 0—100
  skillLevel: number;  // 1—5
  salaryPerDay: number;// 每日薪水
  assignedPost: 'cannon' | 'deck' | 'sail'; // 岗位适配
}
3.5 CargoItem
ts
interface CargoItem {
  goodsId: string;
  quantity: number;
  weightPerUnit: number;
  perishable: boolean;
  expiresAt: number | null; // 生鲜过期时间戳
  rarity: 'common' | 'rare' | 'unique';
}
3.6 Port
ts
interface Port {
  id: string;
  name: string;
  basePrices: Record<string, number>; // 全局基础价
  globalSupplyOffset: Record<string, number>; // 全服供需偏移
  recruitTendency: ('gunner'|'boarder'|'rigger')[];
  availableWeapons: string[];
}
3.7 Dungeon（副本）
ts
interface Dungeon {
  id: string;
  type: 'choice' | 'battle' | 'trade';
  location: { x: number; y: number };
  dailyOpen: boolean;
  memory: Record<string, any>; // 跨玩家记忆状态
  hiddenCondition: string | null;
}
4. 模块详细规格
每个模块包含：功能描述、输入、处理规则、输出、异常处理、验收标准。

4.1 航行与航线
功能描述：玩家在海图上移动，消耗水粮，触发事件节点。

输入：玩家当前坐标、目标节点、船只航速、货物重量、风向随机值。

处理规则：

移动消耗水粮 = 基础消耗 × (1 - 船长航海/100 × 0.15) × (1 + 货物重量惩罚) × 风向系数。

货物重量惩罚 = 总货物重量 / 船舱容量 × 0.5（上限0.5）。

风向系数：顺风0.8，无风1.0，逆风1.3，每段航线随机。

水粮≤0时，强制返航；若不在返航路径上，损失50%货物并传送回最近港口。

事件节点触发概率 = 配置表 eventTriggerRate，默认0.35。

输出：新坐标、剩余水粮、触发的事件/副本ID。

异常处理：目标节点不可达（水粮不足）时，提示并禁止移动。

验收标准：

Given 玩家水粮10，移动消耗计算为12，When 尝试移动，Then 禁止并提示“水粮不足”。

Given 玩家货物重量惩罚0.3，船长航海30，When 计算消耗，Then 公式结果与配置表一致（允许±1误差）。

4.2 港口贸易与物价双层模型
功能描述：玩家在港口买卖货物，价格由私密层+全局层叠加。

输入：玩家ID、港口ID、货物ID、买卖方向、数量。

处理规则：

私密物价 = 港口基础价 × (1 + 私密偏移)。

私密偏移由该玩家近30分钟在该港对该货的净卖出量决定：私密偏移 = clamp(-0.4, 0.4, -净卖出量 × 0.002)。

每30分钟向0衰减10%。

全局供需偏移 = clamp(-0.3, 0.3, -全服净卖出量 × 0.0001)，每小时更新一次。

最终买入价 = 基础价 × (1 + 私密偏移 + 全局偏移) × 1.05（买入加价5%）。

最终卖出价 = 基础价 × (1 + 私密偏移 + 全局偏移) × 0.95（卖出折价5%）。

生鲜货物过期后价值归零，不可卖出。

NPC商人保底：买入价不高于基础价×1.2，卖出价不低于基础价×0.5。

输出：成交数量、成交总价、更新后的金币/货物/私密偏移。

异常处理：金币不足、船舱不足、货物过期时拒绝交易并返回错误码。

验收标准：

Given 玩家A在旧港卖出瓷器100单位，When 立即查看收购价，Then 私密偏移为-0.2，价格低于初始。

Given 全服在旧港大量卖瓷器，When 1小时后，Then 所有玩家看到的全局偏移为负，基础价下降。

4.3 玩家间议价交易（核心多人交互）
功能描述：两个在线玩家点对点交易，双方看到的价格可能不同。

输入：发起方ID、接受方ID、双方放入的货物/金币、报价。

处理规则：

交易只能在同一港口的在线玩家之间发起。

双方各放入货物/金币，系统不显示对方货物的参考价，只显示数量。

双方可反复修改报价，直到都点击“确认”。

成交时抽取5%金币税（从双方获得金币中扣除）。

每日交易次数上限10次，每次交易消耗1次。

交易不显示对方金币总额，只显示交易栏中放入的数额。

交易完成后，货物重量重新计算，可能影响航速。

输出：交易成功/失败、双方资产变化、剩余交易次数。

异常处理：对方离线、港口不同、次数用尽、货物已过期时拒绝交易。

验收标准：

Given 玩家A和B在同港，A放入10瓷器，B放入500金币，When 双方确认，Then A获得475金币（扣5%税），B获得10瓷器。

Given 玩家A今日已交易10次，When 再次发起交易，Then 拒绝并提示“今日交易次数已用完”。

4.4 船长系统（基础版）
功能描述：船长提供全局被动和主动指令。

输入：船长ID、技能ID、使用时机。

处理规则：

船长3属性：统率（影响水手上限=统率×2）、航海（影响水粮消耗）、威望（影响威慑成功率）。

主动指令冷却：每场海战可用1次，冷却3回合；副本事件中按事件规则。

被动光环常驻，不消耗。

船长获取：副本解锁+声望兑换，不抽卡。

输出：属性加成、技能效果生效。

验收标准：

Given 船长统率30，When 计算水手上限，Then 上限为60。

Given 使用“集中炮火”，When 本回合炮击，Then 伤害×1.5，下回合无法转向。

4.5 水手系统
功能描述：三类水手，三角克制，士气替代生命值。

输入：水手类型、数量、士气、岗位分配。

处理规则：

克制：炮手→接舷兵→操帆手→炮手，克制方伤害×1.3，被克方×0.7。

士气归零水手失去战斗力，可通过船长指令或食物恢复（每份食物+10士气）。

岗位不匹配（如炮手派去操帆）效率×0.5。

每日薪水从金币扣除，付不起则全体士气-20/天。

水手数量影响水粮消耗：每10名水手每天额外消耗1水粮。

输出：战斗伤害、士气变化、薪水扣除。

验收标准：

Given 炮手10名对接种舷兵10名，When 炮击结算，Then 炮手方伤害×1.3。

Given 金币不足以付薪水，When 新一天开始，Then 全体水手士气-20。

4.6 海战系统（基础版）
功能描述：3—5回合位置博弈，暗选战术。

输入：双方船长、水手配置、武器、船体属性、选择的战术。

处理规则：

每回合双方同时暗选：炮击 / 接舷 / 转向。

三角克制：炮击克接舷，接舷克转向，转向克炮击。克制方伤害×1.3，被克方×0.7。

伤害公式：基础伤害 = 对应水手数量 × 技能等级 × 武器伤害系数 × 克制倍率 × 船长指令修正。

士气损失 = 伤害 / 10（取整），士气≤0的水手本场失效。

船体耐久损失 = 伤害 × 0.1，耐久≤0沉船，单局失败。

转向成功时，下回合免疫一次接舷伤害。

最多5回合，未分胜负则按剩余耐久高者胜。

输出：每回合伤害、士气变化、耐久变化、胜负。

验收标准：

Given 双方各10炮手，A选炮击B选接舷，When 结算，Then A伤害×1.3，B伤害×0.7。

Given 船体耐久降至0，When 结算，Then 沉船，单局结束。

4.7 副本系统
功能描述：三种副本，嵌在航线上，可选进入。

输入：副本ID、玩家状态、选择。

处理规则：

4.7.1 抉择型副本

3—5个连续选择节点，每个节点2—3个选项。

每个选项有明确代价/收益（金币、货物、声望、水粮、船员）。

无“全拿”选项，至少一个负面后果。

声望变化：救人+5，搜刮-5，背信-10。

副本记忆：记录玩家上次选择，二次进入时NPC态度变化（如“你又来了，这次别想抢我们”）。

4.7.2 战斗型副本

调用4.6海战系统。

敌人有独特行为逻辑（如幽灵船每回合虚化，下回合从上次开炮反方向出现）。

胜利掉落唯一性道具（船首像、藏宝图碎片、特殊船员）。

4.7.3 贸易型副本

封闭小市场，3个NPC商人，各有需求和库存。

玩家只有一次交易机会，离开不可再进。

信息不完整：部分货物可能掺假（概率配置），情报可交易。

通用规则：

每日2—3个副本开放，位置随机，全服共享轮换。

隐藏层：满足条件（带特定货物、特定回合选择、全程不攻击等）触发隐藏剧情/隐藏副本。

副本产出不可NPC购买，只能副本获得或玩家交易。

输出：副本结果、奖励/惩罚、记忆状态更新。

验收标准：

Given 玩家在雾隐岛选择搜刮，When 二次进入，Then NPC态度敌对，交易价格变差。

Given 玩家在幽灵船副本全程只转向不开炮，When 战斗结束，Then 触发隐藏奖励“幽灵罗盘”。

4.8 声望系统
功能描述：长期行为评价，影响港口待遇和副本准入。

输入：行为事件（救人/搜刮/背信/履约）。

处理规则：

声望范围-100—100。

高声望（≥50）：解锁特殊船长、稀有货购买资格、NPC折扣5%。

低声望（≤-50）：部分港口拒绝维修、交易税+2%、副本NPC敌对。

声望在港口对其他玩家可见（轻量展示：图标+数值）。

验收标准：

Given 声望≥50，When 进入港口，Then 显示“尊敬的商人”并开放稀有货栏。

Given 声望≤-50，When 尝试维修，Then 拒绝并提示“不受欢迎”。

4.9 武器与船体
功能描述：武器槽位和船体属性，影响海战和航行。

输入：武器ID、装备/卸下。

处理规则：

槽位：主炮、装甲、船首像、帆索。

武器有耐久，使用后贬值，可交易。

套装效果：2件/3件套激活（如私掠者套：炮击+10%，交易税+2%）。

船体属性：耐久、航速、转向、威慑。货物重量降低航速和转向。

武器在特定港口购买，图纸由副本掉落。

验收标准：

Given 装备私掠者套2件，When 海战炮击，Then 伤害×1.1。

Given 货物满载，When 计算航速，Then 航速=基础航速×(1-重量惩罚)。

4.10 护航/劫掠（异步）
功能描述：高价值货物可雇玩家护航，或扮演海盗劫掠。

输入：护航请求/劫掠目标、货物价值、玩家ID。

处理规则：

异步结算：发起后生成一个“战斗快照”，由AI模拟或对方离线时自动结算。

护航成功：雇主支付护航费，护航者获得；失败则货物损失。

劫掠成功：劫掠者获得部分货物，声望-10；失败则损失耐久。

P0阶段先用NPC模拟玩家行为，P2再开真实玩家。

验收标准：

Given 玩家A发起护航请求，When 玩家B接受并异步结算，Then 按海战规则判定胜负并分配货物。

4.11 港口偶遇与共享海图
功能描述：轻实时多人感。

处理规则：

海图上显示其他在线玩家的船位（每5秒刷新一次，非实时）。

港口显示其他在线玩家的船和挂单（货物名称+数量，不显示价格）。

可点击其他玩家发起交易邀请，对方在线则弹出议价界面。

不做实时碰撞、不做实时PVP。

验收标准：

Given 玩家A和B在同港在线，When A点击B的船，Then B收到交易邀请弹窗。

5. 多人同步与分片策略
项	规则
海图分片	按海域分片，每片最多200名在线玩家
船位同步	每5秒批量同步一次，非实时
港口挂单	写入即同步，读取异步
交易邀请	轻实时，WebSocket推送，超时30秒自动拒绝
副本记忆	全局共享，写入后对所有玩家生效
物价全局偏移	每小时批量计算一次，全服共享
防刷	交易税+次数上限+私密物价+船舱容量
6. 配置表结构（JSON Schema示例）
AI需生成以下配置表，所有数值可调。

6.1 goods.json
json
{
  "porcelain": {
    "name": "瓷器",
    "basePrice": 100,
    "weightPerUnit": 1.0,
    "perishable": false,
    "rarity": "common"
  },
  "freshFish": {
    "name": "鲜鱼",
    "basePrice": 30,
    "weightPerUnit": 0.5,
    "perishable": true,
    "shelfLifeHours": 72,
    "rarity": "common"
  }
}
6.2 captains.json
json
{
  "captain_yixia": {
    "name": "义侠船长",
    "command": 30,
    "navigation": 25,
    "prestige": 40,
    "activeSkill": "all_board",
    "passiveAura": "loyal_sailors",
    "unlockCondition": "reputation>=50 && dungeon_mist_isle_cleared>=3"
  }
}
6.3 sailors.json
json
{
  "gunner": {
    "name": "炮手",
    "counter": "boarder",
    "baseDamage": 10,
    "salaryPerDay": 5
  },
  "boarder": {
    "name": "接舷兵",
    "counter": "rigger",
    "baseDamage": 12,
    "salaryPerDay": 6
  },
  "rigger": {
    "name": "操帆手",
    "counter": "gunner",
    "baseDamage": 8,
    "salaryPerDay": 4
  }
}
6.4 dungeons.json
json
{
  "mist_isle": {
    "type": "choice",
    "dailyOpen": true,
    "nodes": [
      {
        "text": "浓雾中前方有灯光",
        "options": [
          {"text": "靠近", "next": "shipwreck", "effects": {"waterFood": -2}},
          {"text": "绕行", "next": "end", "effects": {"waterFood": -5}},
          {"text": "下锚等待", "next": "wait", "effects": {"waterFood": -3}}
        ]
      }
    ],
    "memoryKey": "mist_isle_choice"
  }
}
6.5 battle.json
json
{
  "counterMatrix": {
    "cannon": {"beats": "board", "multiplier": 1.3},
    "board": {"beats": "turn", "multiplier": 1.3},
    "turn": {"beats": "cannon", "multiplier": 1.3}
  },
  "maxRounds": 5,
  "moraleLossDivisor": 10,
  "durabilityLossFactor": 0.1
}
6.6 economy.json
json
{
  "tradeTaxRate": 0.05,
  "dailyTradeLimit": 10,
  "privateOffsetDecayPer30Min": 0.1,
  "privateOffsetClamp": 0.4,
  "globalOffsetClamp": 0.3,
  "buyMarkup": 0.05,
  "sellDiscount": 0.05,
  "npcBuyMaxMarkup": 0.2,
  "npcSellMinDiscount": 0.5
}
7. 关键算法伪代码
7.1 私密物价计算
text
function getPrivatePrice(playerId, portId, goodsId):
    base = ports[portId].basePrices[goodsId]
    privateOffset = clamp(-0.4, 0.4, -playerNetSell[playerId][portId][goodsId] * 0.002)
    globalOffset = clamp(-0.3, 0.3, ports[portId].globalSupplyOffset[goodsId])
    finalOffset = privateOffset + globalOffset
    buyPrice = base * (1 + finalOffset) * 1.05
    sellPrice = base * (1 + finalOffset) * 0.95
    return {buyPrice, sellPrice}
7.2 海战单回合结算
text
function resolveBattleRound(playerA, playerB, choiceA, choiceB):
    if counter[choiceA].beats == choiceB:
        multA, multB = 1.3, 0.7
    else if counter[choiceB].beats == choiceA:
        multA, multB = 0.7, 1.3
    else:
        multA, multB = 1.0, 1.0
    damageA = calcDamage(playerA, choiceA) * multA
    damageB = calcDamage(playerB, choiceB) * multB
    applyMoraleLoss(playerB, damageA)
    applyMoraleLoss(playerA, damageB)
    applyDurabilityLoss(playerB, damageA * 0.1)
    applyDurabilityLoss(playerA, damageB * 0.1)
    return {damageA, damageB}
7.3 交易税计算
text
function executeTrade(playerA, playerB, offerA, offerB):
    if !samePort(playerA, playerB): return error
    if playerA.dailyTradeCount >= 10: return error
    taxA = offerB.gold * 0.05
    taxB = offerA.gold * 0.05
    playerA.gold += offerB.gold - taxA
    playerB.gold += offerA.gold - taxB
    transferCargo(offerA.cargo, playerA -> playerB)
    transferCargo(offerB.cargo, playerB -> playerA)
    playerA.dailyTradeCount += 1
    playerB.dailyTradeCount += 1
    return success
8. 界面流程（文字线框描述）
8.1 主界面
text
[海图区域] 显示玩家船位、其他玩家船位（每5秒刷新）、港口图标、副本标记
[顶部状态栏] 水粮 | 金币 | 声望 | 当前船长
[底部操作栏] 移动 | 进港 | 副本 | 船长 | 水手
8.2 港口界面
text
[港口名] [全局供需偏移提示]
[买卖栏] 货物名 | 买入价 | 卖出价 | 数量选择
[其他玩家船列表] 玩家名 | 船名 | 挂单货物（名称+数量，不显示价格） | [发起交易]
[招募栏] 可招募水手类型及价格
[维修/升级] 船体耐久维修、武器购买
8.3 议价交易界面
text
[对方名称] [交易次数剩余]
[我方放入栏] 货物/金币 | 数量
[对方放入栏] 货物/金币 | 数量（不显示参考价）
[报价修改] 输入框
[确认按钮] 双方都确认后成交
[提示] 交易税5%，今日剩余次数X
8.4 海战界面
text
[回合数] 3/5
[我方] 耐久 | 水手士气列表
[敌方] 耐久 | 水手士气列表
[战术选择] 炮击 | 接舷 | 转向（暗选）
[船长指令] 可用技能按钮
[结算动画] 文字描述本回合结果
8.5 副本界面
text
[副本名] [类型图标]
[文字描述] 当前节点文本
[选项按钮] 2—3个选项，每个附代价提示
[状态栏] 水粮 | 金币 | 声望 | 货物
[记忆提示] “你上次来过这里……”（如有）
9. 非功能需求
类别	要求
性能	单次API响应<200ms；海战结算<100ms
安全	交易金额服务端校验；物价服务端计算；客户端只做展示
防刷	交易税+次数上限+私密物价+船舱容量四道闸；同一IP多账号交易监控
可观测	记录每笔交易日志、每场海战日志、每次物价变更日志
可配置	所有数值走配置表，支持热更新
离线容忍	玩家离线时，护航/劫掠按快照异步结算
分片	按海域分片，每片≤200在线玩家；跨片交易走中心服务
10. 开发里程碑与优先级
阶段	交付内容	验收标准
M0 数据层	所有实体接口+配置表Schema+物价算法+交易税算法	单元测试通过，配置表可加载
M1 P0闭环	航行+港口贸易+玩家议价交易+基础海战（炮击/接舷/转向）+船长/水手基础	两名玩家可完成一次交易和一场海战
M2 副本	抉择型副本+副本记忆+声望系统	雾隐岛副本可重复进入且记忆生效
M3 武器船体	武器槽位+套装+船体属性影响航行	装备私掠者套后炮击伤害+10%
M4 异步PVP	护航/劫掠NPC模拟+战斗快照	护航请求可异步结算
M5 轻实时	港口偶遇+共享海图船位同步	同港玩家可互相发起交易
M6 预留接口	帮会/攻城/结婚/师徒的数据结构和UI入口	接口存在但功能关闭
11. 验收测试用例（Given-When-Then）
AI需为每个模块生成至少3条测试用例，格式如下：

交易税
Given 玩家A和B同港，A放入10瓷器，B放入500金币

When 双方确认交易

Then A获得475金币，B获得10瓷器，双方交易次数各+1

海战克制
Given 双方各10炮手，A选炮击，B选接舷

When 结算本回合

Then A伤害×1.3，B伤害×0.7，B士气损失按公式计算

私密物价
Given 玩家A在旧港卖出瓷器100单位

When 立即查看收购价

Then 私密偏移=-0.2，收购价低于初始价

副本记忆
Given 玩家在雾隐岛选择搜刮

When 二次进入雾隐岛

Then NPC文本变为敌对，交易价格变差

水粮强制返航
Given 玩家水粮=0且不在返航路径

When 新回合开始

Then 损失50%货物，传送回最近港口

12. 预留扩展点（重社交接口）
AI需生成以下接口但不实现逻辑，仅留空方法+注释：

ts
interface GuildService {
  createGuild(playerId: string, name: string): Promise<Guild>;
  joinGuild(playerId: string, guildId: string): Promise<void>;
  // TODO: P3 重社交开启时实现
}

interface SiegeService {
  declareSiege(guildId: string, targetPortId: string): Promise<void>;
  // TODO: P3 重社交开启时实现
}

interface MarriageService {
  propose(playerA: string, playerB: string): Promise<void>;
  // TODO: P3 重社交开启时实现
}

interface MentorshipService {
  becomeMaster(masterId: string, apprenticeId: string): Promise<void>;
  // TODO: P3 重社交开启时实现
}
13. AI执行清单（Checklist）
生成任何交付物前，AI必须确认：

□ 所有数值来自配置表，无硬编码
□ 每个模块附验收测试用例
□ 多人部分为异步为主、轻实时为辅
□ 重社交只有接口无实现
□ 物价双层模型（私密+全局）公式正确
□ 海战三角克制矩阵正确
□ 交易税和次数上限生效
□ 副本记忆跨玩家生效
□ 水粮/士气/耐久边界条件处理
□ 所有异常有错误码和提示文案