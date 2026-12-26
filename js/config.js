// js/config.js
// 炽天工坊 · 全局数据表:原料、配方、设备、天使、敌人、波次
// 第二阶段扩展项(T2~T5 天使、更多设备与敌人、神学纯度、传送带等级)以预留数据结构的形式写在这里。
(function (G) {
  'use strict';

  const TILE = 48;          // 每格像素
  const COLS = 32;          // 网格列数
  const ROWS = 18;          // 网格行数
  const MARGIN = 32;        // 画布四周留出的云海边距(像素)

  // 四方方向:右、下、左、上(设备与传送带的朝向;对设备而言箭头方向就是输出口)
  const DIRS = [
    { x: 1, y: 0, name: '右' },
    { x: 0, y: 1, name: '下' },
    { x: -1, y: 0, name: '左' },
    { x: 0, y: -1, name: '上' },
  ];

  // 原料(8 种):同时也是地图上的矿点类型
  const RESOURCES = {
    holyBlood:      { name: '圣血',     color: '#e03a52', dark: '#7d1426', glyph: '血', desc: '殉道天使流下的液态信仰' },
    lightDust:      { name: '圣光尘',   color: '#ffe27a', dark: '#b08a22', glyph: '尘', desc: '从第七重天飘落的微光' },
    priestBone:     { name: '祭司骨',   color: '#efe9da', dark: '#948b74', glyph: '骨', desc: '历代大祭司的遗骨' },
    cloudCotton:    { name: '云棉',     color: '#dff3ff', dark: '#7fa9c2', glyph: '棉', desc: '云海中生长的柔软纤维' },
    goldenTear:     { name: '黄金泪',   color: '#ffb42c', dark: '#a05f08', glyph: '泪', desc: '圣像哭泣时凝结的金珠' },
    holyOil:        { name: '圣油',     color: '#b9d64c', dark: '#5c7818', glyph: '油', desc: '用于涂抹羽翼的祝圣膏油' },
    communionBread: { name: '圣餐面包', color: '#dba266', dark: '#855426', glyph: '饼', desc: '永不腐坏的祝圣面饼' },
    sinAsh:         { name: '罪灰',     color: '#8d8d99', dark: '#3c3c46', glyph: '灰', desc: '焚烧罪人后留下的灰烬' },
  };

  // 中间件(4 种)
  const PARTS = {
    skeleton: { name: '骨架',   color: '#f3ecda', dark: '#9a9078', glyph: '架', desc: '以祭司骨与罪灰压铸的圣骸' },
    wings:    { name: '羽翼',   color: '#ffffff', dark: '#9bb8d8', glyph: '翼', desc: '以云棉与圣油织成的六翼雏形' },
    halo:     { name: '光环',   color: '#ffd84a', dark: '#a67a12', glyph: '环', desc: '圣光尘与黄金泪熔铸的金环' },
    soulCore: { name: '灵魂核', color: '#6fe8ff', dark: '#1f8fa8', glyph: '核', desc: '圣血与圣餐面包凝成的核心' },
  };

  // 全部可在传送带上运输的物品(原料 + 中间件)
  const ITEMS = {};
  for (const id in RESOURCES) ITEMS[id] = Object.assign({ id: id, kind: 'raw' }, RESOURCES[id]);
  for (const id in PARTS) ITEMS[id] = Object.assign({ id: id, kind: 'part' }, PARTS[id]);

  // 配方表
  // 数据格式:inputs = { 物品: 数量 };output = { type:'item'|'unit', id, count };time = 秒
  // 第二阶段扩展:在下列位置追加多眼灌注机、装甲锻造台、符文压印机等配方
  const RECIPES = {
    halo:     { name: '光环',   device: 'furnace',     inputs: { lightDust: 2, goldenTear: 1 },                 output: { type: 'item', id: 'halo', count: 1 },     time: 2.4 },
    soulCore: { name: '灵魂核', device: 'furnace',     inputs: { holyBlood: 2, communionBread: 1 },             output: { type: 'item', id: 'soulCore', count: 1 }, time: 2.6 },
    wings:    { name: '羽翼',   device: 'wingMachine', inputs: { cloudCotton: 2, holyOil: 1 },                  output: { type: 'item', id: 'wings', count: 1 },    time: 2.4 },
    skeleton: { name: '骨架',   device: 'boneAltar',   inputs: { priestBone: 2, sinAsh: 1 },                    output: { type: 'item', id: 'skeleton', count: 1 }, time: 2.4 },
    seraphT1: { name: '侍天使', device: 'foundry',     inputs: { skeleton: 1, wings: 1, halo: 1, soulCore: 1 }, output: { type: 'unit', id: 'angel_t1', count: 1 }, time: 4.0 },
  };

  // 设备表
  // 第二阶段预留:lightFurnace(圣光熔炉·进阶)、wingForge(铸翼机·进阶)、eyeInfuser(多眼灌注机)、
  //               armorForge(装甲锻造台)、runePress(符文压印机)
  const DEVICES = {
    extractor: {
      name: '采料机', category: '采集', hotkey: 'Q', cost: 15,
      desc: '只能放在矿点上,自动采集对应原料并从箭头方向输出。',
      speed: 1.45,   // 采集间隔(秒)
      buffer: 2,     // 缓存上限
    },
    belt: {
      name: '传送带', category: '物流', hotkey: 'W', cost: 2,
      desc: '运送原料与零件。按住左键拖动可连续铺设并自动转向;F 或滚轮旋转。',
    },
    furnace: {
      name: '圣光熔炉', category: '加工', hotkey: 'E', cost: 45,
      desc: '高温熔炉,可在「光环」与「灵魂核」两种配方间切换(切换会清空缓存)。',
      recipes: ['halo', 'soulCore'],
    },
    wingMachine: {
      name: '铸翼机', category: '加工', hotkey: 'R', cost: 45,
      desc: '将云棉与圣油织成羽翼。',
      recipes: ['wings'],
    },
    boneAltar: {
      name: '祭骨台', category: '加工', hotkey: 'T', cost: 45,
      desc: '以罪灰为燃料,把祭司骨压铸成骨架。',
      recipes: ['skeleton'],
    },
    foundry: {
      name: '铸造台', category: '核心', hotkey: 'Y', cost: 70,
      desc: '输入骨架、羽翼、光环、灵魂核,铸成 T1 侍天使。天使会自动向右推进迎敌。',
      recipes: ['seraphT1'],
    },
  };

  // 建筑菜单顺序
  const BUILD_ORDER = ['extractor', 'belt', 'furnace', 'wingMachine', 'boneAltar', 'foundry'];

  // 传送带等级(第二阶段启用 2、3 级)
  const BELT_LEVELS = [
    { level: 1, name: '基础传送带', speed: 2.0, cost: 2 },
    { level: 2, name: '祝圣传送带', speed: 3.0, cost: 6 },   // 预留
    { level: 3, name: '炽天传送带', speed: 4.2, cost: 14 },  // 预留
  ];

  // 天使单位(第二阶段追加:T2 守卫天使、T3 独眼炽天使、T4 多眼炽天使、T5 梅塔特隆型)
  // range 单位为格;speed 单位为格/秒
  const ANGELS = {
    angel_t1: {
      name: '侍天使', tier: 1, glyph: '侍',
      maxHp: 70, damage: 9, attackInterval: 0.8, range: 1.7, speed: 1.7, radius: 0.3,
      color: '#fff4d6', accent: '#ffd257',
      desc: '最下级的铸造天使,手持光矛,自动向右推进迎击人类军队。',
    },
  };

  // 敌人(第二阶段追加:aaGun 防空炮、p51 P-51 战斗机、radar 雷达站、searchlight 探照灯、bomber 轰炸机)
  const ENEMIES = {
    infantry: {
      name: '步兵', glyph: '步',
      maxHp: 36, damage: 5, attackInterval: 0.9, range: 1.4, speed: 0.95, radius: 0.28,
      reward: 8, coreDamage: 4, color: '#5c6b3c',
    },
    tank: {
      name: '坦克', glyph: '坦',
      maxHp: 160, damage: 14, attackInterval: 1.5, range: 2.1, speed: 0.55, radius: 0.42,
      reward: 28, coreDamage: 10, color: '#4b5730',
    },
  };

  // 工坊核心(工厂生命):固定在左侧的 2×2 圣殿,被敌人攻破即失败
  const CORE = { col: 4, row: 8, w: 2, h: 2, maxHp: 100 };

  // 敌人行进通道(5 条),从右边缘刷出后沿通道向左推进
  const LANES = [3, 6, 9, 12, 15];

  // 波次参数与敌人组成
  const WAVE = {
    firstPrep: 45,        // 第一波前的准备时间(秒)
    betweenPrep: 14,      // 两波之间的准备时间(秒)
    infantryInterval: 1.1,
    tankInterval: 2.4,
    // 根据波次生成敌人组成:返回 [{ type, lane, delay }]
    build: function (wave) {
      const infantry = 3 + Math.floor(wave * 1.3);
      const tanks = wave >= 3 ? Math.floor((wave - 1) * 0.7) : 0;
      // 先排好兵种顺序:每 4 个步兵插入一辆坦克
      const types = [];
      let infLeft = infantry;
      let tankLeft = tanks;
      while (infLeft > 0 || tankLeft > 0) {
        if (tankLeft > 0 && (types.length % 4 === 3 || infLeft === 0)) {
          types.push('tank');
          tankLeft--;
        } else if (infLeft > 0) {
          types.push('infantry');
          infLeft--;
        } else {
          types.push('tank');
          tankLeft--;
        }
      }
      const list = [];
      let delay = 0.5;
      for (let i = 0; i < types.length; i++) {
        const type = types[i];
        const lane = LANES[(i * 3 + wave * 2) % LANES.length];
        list.push({ type: type, lane: lane, delay: delay });
        delay += type === 'tank' ? WAVE.tankInterval : WAVE.infantryInterval;
      }
      return list;
    },
  };

  // 初始信仰配额
  const START_FAITH = 400;
  // 拆除返还比例
  const REFUND_RATE = 0.5;

  // 设备缓存与物品间距常量
  const INPUT_CAP = 8;       // 加工设备每种原料的输入缓存上限
  const OUTPUT_CAP = 4;      // 加工设备产出缓存上限
  const ITEM_SPACING = 0.3;  // 传送带上相邻物品的最小间距(格)

  // 阶段一开关:神学纯度机制(第二阶段启用后,纯度低会产出属性随机的残次天使)
  const PURITY = { enabled: false, start: 100 };

  G.CONFIG = {
    TILE: TILE, COLS: COLS, ROWS: ROWS, MARGIN: MARGIN, DIRS: DIRS,
    RESOURCES: RESOURCES, PARTS: PARTS, ITEMS: ITEMS, RECIPES: RECIPES,
    DEVICES: DEVICES, BUILD_ORDER: BUILD_ORDER, BELT_LEVELS: BELT_LEVELS,
    ANGELS: ANGELS, ENEMIES: ENEMIES, CORE: CORE, LANES: LANES, WAVE: WAVE,
    START_FAITH: START_FAITH, REFUND_RATE: REFUND_RATE,
    INPUT_CAP: INPUT_CAP, OUTPUT_CAP: OUTPUT_CAP, ITEM_SPACING: ITEM_SPACING,
    PURITY: PURITY,
  };
})(typeof window !== 'undefined' ? window : globalThis);
