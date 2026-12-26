// js/config.js
// 炽天工坊 · 全局数据表:原料、配方、设备、天使、敌人、波次、神学纯度
(function (G) {
  'use strict';

  const TILE = 48;          // 每格像素
  const COLS = 44;          // 网格列数(扩大地图:32 → 44)
  const ROWS = 24;          // 网格行数(扩大地图:18 → 24)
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

  // 中间件:第一阶段 4 种 + 第二阶段 5 种进阶材料
  const PARTS = {
    skeleton:     { name: '骨架',   color: '#f3ecda', dark: '#9a9078', glyph: '架', desc: '由祭司骨直接压铸的圣骸' },
    wings:        { name: '羽翼',   color: '#ffffff', dark: '#9bb8d8', glyph: '翼', desc: '由云棉织成的六翼雏形' },
    halo:         { name: '光环',   color: '#ffd84a', dark: '#a67a12', glyph: '环', desc: '圣光尘与黄金泪熔铸的金环' },
    soulCore:     { name: '灵魂核', color: '#6fe8ff', dark: '#1f8fa8', glyph: '核', desc: '圣血与圣餐面包凝成的核心' },
    // ---- 第二阶段 ----
    greaterWings: { name: '炽翼',   color: '#fff3d0', dark: '#c08a3a', glyph: '炽', desc: '云棉与圣油直接重织的六翼,边缘燃着圣火' },
    seraphEye:    { name: '炽眼',   color: '#ff8a4a', dark: '#8a2d10', glyph: '眼', desc: '灌注了灵魂核的炽天使之眼' },
    holyArmor:    { name: '圣甲',   color: '#ffe08a', dark: '#9a7420', glyph: '甲', desc: '以祭司骨与黄金泪锻成的圣铠' },
    rune:         { name: '圣印',   color: '#7ef0ff', dark: '#1a7a8c', glyph: '印', desc: '罪灰与圣餐面包压印成的符文' },
    radiance:     { name: '圣辉',   color: '#fff2b0', dark: '#b08a22', glyph: '辉', desc: '圣光尘与黄金泪凝结的浓缩圣辉' },
    // ---- 核心配件(每个 T1~T5 天使在铸造台铸造时消耗对应核心 ×1;简化后全部直接由现有原料制作,不再链式依赖) ----
    featherCore:   { name: '羽核',   color: '#d8f0ff', dark: '#5f8fb8', glyph: '羽', desc: '云棉×2 + 圣光尘×1,在铸翼机纺成的羽核(T1 侍天使的核心配件)' },
    boneCore:      { name: '骨核',   color: '#f2e6c8', dark: '#8a7a4e', glyph: '骸', desc: '祭司骨×2 + 圣血×1,在祭骨台(骨匠台)压成的骨核(T2 守卫天使的核心配件)' },
    pupilCore:     { name: '瞳核',   color: '#ff9a5c', dark: '#93350f', glyph: '瞳', desc: '黄金泪×2 + 圣光尘×1,在多眼灌注机凝成的竖瞳核心(T3 独眼炽天使的核心配件)' },
    myriadEyeCore: { name: '万瞳核', color: '#e08cff', dark: '#6a2a8a', glyph: '万', desc: '圣油×2 + 圣餐面包×1,在多眼灌注机灌注的万眼核心(T4 多眼炽天使的核心配件)' },
    geoCore:       { name: '几何核', color: '#ffd257', dark: '#8a6410', glyph: '几', desc: '罪灰×2 + 黄金泪×1,在符文压印机压成的几何核心(T5 梅塔特隆型的核心配件)' },
  };

  // 全部可在传送带上运输的物品(原料 + 中间件)
  const ITEMS = {};
  for (const id in RESOURCES) ITEMS[id] = Object.assign({ id: id, kind: 'raw' }, RESOURCES[id]);
  for (const id in PARTS) ITEMS[id] = Object.assign({ id: id, kind: 'part' }, PARTS[id]);

  // 配方表
  // 数据格式:inputs = { 物品: 数量 };output = { type:'item'|'unit', id, count };time = 秒
  // purityCost:铸造单位时消耗的神学纯度(第二阶段)
  const RECIPES = {
    // ---- 第一阶段:基础中间件(简化:最多 2 种原料,去掉多余辅料) ----
    halo:           { name: '光环',       device: 'furnace',     inputs: { lightDust: 2, goldenTear: 1 },                 output: { type: 'item', id: 'halo', count: 1 },           time: 2.4 },
    soulCore:       { name: '灵魂核',     device: 'furnace',     inputs: { holyBlood: 2, communionBread: 1 },             output: { type: 'item', id: 'soulCore', count: 1 },       time: 2.6 },
    wings:          { name: '羽翼',       device: 'wingMachine', inputs: { cloudCotton: 2 },                              output: { type: 'item', id: 'wings', count: 1 },          time: 2.2 },
    skeleton:       { name: '骨架',       device: 'boneAltar',   inputs: { priestBone: 2 },                               output: { type: 'item', id: 'skeleton', count: 1 },       time: 2.2 },
    // ---- 第二阶段:进阶中间件(简化:直接由原料制作,不再依赖其他中间件) ----
    radiance:       { name: '圣辉',       device: 'furnace',     inputs: { lightDust: 2, goldenTear: 1 },                 output: { type: 'item', id: 'radiance', count: 1 },       time: 3.0 },
    greaterWings:   { name: '炽翼',       device: 'wingMachine', inputs: { cloudCotton: 2, holyOil: 2 },                  output: { type: 'item', id: 'greaterWings', count: 1 },   time: 3.0 },
    seraphEye:      { name: '炽眼',       device: 'eyeInfuser',  inputs: { lightDust: 1, soulCore: 1 },                   output: { type: 'item', id: 'seraphEye', count: 1 },      time: 3.0 },
    holyArmor:      { name: '圣甲',       device: 'armorForge',  inputs: { priestBone: 2, goldenTear: 1 },                output: { type: 'item', id: 'holyArmor', count: 1 },      time: 3.0 },
    rune:           { name: '圣印',       device: 'runePress',   inputs: { sinAsh: 2, communionBread: 1 },                output: { type: 'item', id: 'rune', count: 1 },           time: 3.0 },
    // ---- 核心配件:T1 ~ T5 天使各需 1 个对应核心(简化:全部直接由现有原料 + 现有设备制作,不再链式依赖) ----
    // 说明:需求中的「号角矿→黄金泪」「天界水银→圣光尘」「旧约纸浆→圣餐面包」「骨匠台→祭骨台」,
    //       均映射为游戏内已有的原料与设备,不新增任何原料 / 设备 / 矿点。
    featherCore:    { name: '羽核',       device: 'wingMachine', inputs: { cloudCotton: 2, lightDust: 1 },               output: { type: 'item', id: 'featherCore', count: 1 },   time: 2.4 },
    boneCore:       { name: '骨核',       device: 'boneAltar',   inputs: { priestBone: 2, holyBlood: 1 },                 output: { type: 'item', id: 'boneCore', count: 1 },      time: 2.4 },
    pupilCore:      { name: '瞳核',       device: 'eyeInfuser',  inputs: { goldenTear: 2, lightDust: 1 },                 output: { type: 'item', id: 'pupilCore', count: 1 },     time: 2.6 },
    myriadEyeCore:  { name: '万瞳核',     device: 'eyeInfuser',  inputs: { holyOil: 2, communionBread: 1 },               output: { type: 'item', id: 'myriadEyeCore', count: 1 }, time: 2.8 },
    geoCore:        { name: '几何核',     device: 'runePress',   inputs: { sinAsh: 2, goldenTear: 1 },                    output: { type: 'item', id: 'geoCore', count: 1 },       time: 3.0 },
    // ---- 最终铸造:T1 ~ T5 天使 ----
    // 天使配方 = 原有材料(精简数量)+ 对应核心配件 ×1;灵魂核由炽眼继续使用。
    seraphT1:       { name: '侍天使',     device: 'foundry', inputs: { skeleton: 1, wings: 1, halo: 1, featherCore: 1 },                              output: { type: 'unit', id: 'angel_t1', count: 1 }, time: 4.0,  purityCost: 3 },
    guardianT2:     { name: '守卫天使',   device: 'foundry', inputs: { skeleton: 1, holyArmor: 1, halo: 1, boneCore: 1 },                                output: { type: 'unit', id: 'angel_t2', count: 1 }, time: 6.0,  purityCost: 5 },
    seraphT3:       { name: '独眼炽天使', device: 'foundry', inputs: { greaterWings: 1, holyArmor: 1, seraphEye: 1, pupilCore: 1 },                         output: { type: 'unit', id: 'angel_t3', count: 1 }, time: 8.0,  purityCost: 8 },
    seraphT4:       { name: '多眼炽天使', device: 'foundry', inputs: { greaterWings: 1, holyArmor: 1, seraphEye: 2, rune: 1, myriadEyeCore: 1 },              output: { type: 'unit', id: 'angel_t4', count: 1 }, time: 10.0, purityCost: 12 },
    metatronT5:     { name: '梅塔特隆型', device: 'foundry', inputs: { greaterWings: 2, holyArmor: 2, seraphEye: 2, rune: 1, radiance: 1, geoCore: 1 },      output: { type: 'unit', id: 'angel_t5', count: 1 }, time: 14.0, purityCost: 18 },
  };

  // 设备表
  const DEVICES = {
    extractor: {
      name: '采料机', category: '采集', hotkey: 'Q', cost: 15,
      desc: '只能放在矿点上,自动采集对应原料并从箭头方向输出。',
      speed: 1.45,   // 采集间隔(秒)
      buffer: 2,     // 缓存上限
    },
    belt: {
      name: '传送带', category: '物流', hotkey: 'W', cost: 2,
      desc: '运送原料与零件。按住左键拖动可连续铺设并自动转向(被阻挡的格子会标红并自动跳过);可选 T1/T2/T3 三个速度等级,点击低等级传送带可升级。',
    },
    tunnel: {
      name: '地下隧道', category: '物流', hotkey: 'P', cost: 3,
      desc: '地下传送带(异形工厂式):像传送带一样点击或拖动放置;同一直线上同向的两格自动配对(第 1 格入口、第 2 格出口,相隔 1~8 格,3↔4 依次配对),中间格不被占用可跨线;落单的隧道格暂作普通传送带。',
      maxSpan: 8,   // 入口到出口的最大格距
    },
    furnace: {
      name: '圣光熔炉', category: '加工', hotkey: 'E', cost: 45,
      desc: '高温熔炉,可切换「光环」「灵魂核」「圣辉」三种配方(切换保留已有缓冲;当前配方材料不足时自动切到材料足够的配方)。',
      recipes: ['halo', 'soulCore', 'radiance'],
    },
    wingMachine: {
      name: '铸翼机', category: '加工', hotkey: 'R', cost: 45,
      desc: '织造羽翼;进阶配方可将羽翼、圣油与圣光尘重织为炽翼;也可用云棉与圣光尘纺成核心配件「羽核」。',
      recipes: ['wings', 'greaterWings', 'featherCore'],
    },
    boneAltar: {
      name: '祭骨台', category: '加工', hotkey: 'T', cost: 45,
      desc: '以罪灰为燃料,把祭司骨压铸成骨架;骨匠配方可用羽核、祭司骨与圣血压成核心配件「骨核」。',
      recipes: ['skeleton', 'boneCore'],
    },
    eyeInfuser: {
      name: '多眼灌注机', category: '进阶', hotkey: 'U', cost: 90,
      desc: '把圣光尘、圣血与灵魂核灌注成炽眼;也可用骨核灌注瞳核,或用瞳核灌注万瞳核。',
      recipes: ['seraphEye', 'pupilCore', 'myriadEyeCore'],
    },
    armorForge: {
      name: '装甲锻造台', category: '进阶', hotkey: 'I', cost: 85,
      desc: '以骨架、黄金泪与圣油锻造圣甲,T2 以上天使的护甲。',
      recipes: ['holyArmor'],
    },
    runePress: {
      name: '符文压印机', category: '进阶', hotkey: 'O', cost: 85,
      desc: '把罪灰、圣餐面包与光环压印成圣印;也可压印几何核心「几何核」。',
      recipes: ['rune', 'geoCore'],
    },
    foundry: {
      name: '铸造台', category: '核心', hotkey: 'Y', cost: 70,
      desc: '按配方铸造 T1~T5 天使;只接收当前配方需要的原料(每种原料缓冲上限 = 需求量×2);每次铸造消耗神学纯度,纯度越低越容易铸出残次品。',
      recipes: ['seraphT1', 'guardianT2', 'seraphT3', 'seraphT4', 'metatronT5'],
    },
    recycle: {
      name: '回收站', category: '物流', hotkey: 'H', cost: 20,
      desc: '接收传送带或设备送来的任意多余原料 / 零件并直接回收销毁,用于给堵塞的产线泄流,防止堵死整条线。',
    },
  };

  // 建筑菜单顺序
  const BUILD_ORDER = ['extractor', 'belt', 'tunnel', 'furnace', 'wingMachine', 'boneAltar', 'eyeInfuser', 'armorForge', 'runePress', 'foundry', 'recycle'];

  // 传送带等级:3 级速度
  const BELT_LEVELS = [
    { level: 1, name: '基础传送带', speed: 2.0, cost: 2 },
    { level: 2, name: '祝圣传送带', speed: 3.0, cost: 6 },
    { level: 3, name: '炽天传送带', speed: 4.2, cost: 14 },
  ];

  // 天使单位(T1 ~ T5)
  // range 单位为格;speed 单位为格/秒;splash 为溅射半径(格);multiShot 为同时攻击目标数
  const ANGELS = {
    angel_t1: {
      name: '侍天使', tier: 1, glyph: '侍',
      maxHp: 70, damage: 9, attackInterval: 0.8, range: 1.7, speed: 1.7, radius: 0.3,
      color: '#fff4d6', accent: '#ffd257', beamColor: '#ffe27a',
      desc: '最下级的铸造天使,手持光矛,自动向右推进迎击人类军队。',
    },
    angel_t2: {
      name: '守卫天使', tier: 2, glyph: '卫',
      maxHp: 190, damage: 24, attackInterval: 0.9, range: 1.9, speed: 1.5, radius: 0.34,
      color: '#eaf4ff', accent: '#9fe0ff', beamColor: '#9fe0ff',
      desc: '披挂圣甲、手持巨盾的守卫,攻守兼备。',
    },
    angel_t3: {
      name: '独眼炽天使', tier: 3, glyph: '炽',
      maxHp: 430, damage: 52, attackInterval: 1.05, range: 2.3, speed: 1.45, radius: 0.4,
      splash: 1.1,
      color: '#fff0dc', accent: '#ff9a4a', beamColor: '#ff9a4a',
      desc: '额生独眼的炽天使,圣光炮会灼伤目标周围的敌人。',
    },
    angel_t4: {
      name: '多眼炽天使', tier: 4, glyph: '多',
      maxHp: 820, damage: 44, attackInterval: 0.7, range: 2.6, speed: 1.35, radius: 0.44,
      multiShot: 3, splash: 0.5,
      color: '#f3e6ff', accent: '#c98bff', beamColor: '#c98bff',
      desc: '周身生满眼目,一次齐射可同时灼烧 3 个目标。',
    },
    angel_t5: {
      name: '梅塔特隆型', tier: 5, glyph: '梅',
      maxHp: 2200, damage: 180, attackInterval: 1.25, range: 3.2, speed: 1.25, radius: 0.52,
      splash: 1.8,
      color: '#fffbe8', accent: '#fff2b0', beamColor: '#fff2b0',
      desc: '以圣辉铸就的至高天使,降下大范围神罚。',
    },
  };

  // 敌人
  // detect:主动接战天使的侦测距离;flying:飞行单位(无视通道);splash:对天使的溅射半径
  // auraRadius/auraSpeed/auraRate:雷达站对附近敌人的增益;markRadius/markMult:探照灯的锁定增伤
  const ENEMIES = {
    infantry: {
      name: '步兵', glyph: '步',
      maxHp: 36, damage: 5, attackInterval: 0.9, range: 1.4, detect: 2.6, speed: 0.95, radius: 0.28,
      reward: 8, coreDamage: 4, color: '#5c6b3c', beamColor: '#ffe9a8',
    },
    tank: {
      name: '坦克', glyph: '坦',
      maxHp: 160, damage: 14, attackInterval: 1.5, range: 2.1, detect: 2.8, speed: 0.55, radius: 0.42,
      reward: 28, coreDamage: 10, color: '#4b5730', beamColor: '#ff9a3c',
    },
    // ---- 第二阶段 ----
    aaGun: {
      name: '防空炮', glyph: '炮',
      maxHp: 120, damage: 11, attackInterval: 0.6, range: 4.0, detect: 5.0, speed: 0.42, radius: 0.4,
      reward: 34, coreDamage: 8, color: '#5b6340', beamColor: '#ffd27a',
      desc: '高射速防空炮,射程极远,会优先轰击远处的天使。',
    },
    p51: {
      name: 'P-51 战斗机', glyph: '机',
      maxHp: 70, damage: 10, attackInterval: 0.55, range: 2.0, detect: 2.6, speed: 3.0, radius: 0.36,
      reward: 28, coreDamage: 8, flying: true, color: '#93a1b5', beamColor: '#fff0a8',
      desc: '高速俯冲的战斗机,绕过地面防线直扑天使与核心。',
    },
    radar: {
      name: '雷达站', glyph: '雷',
      maxHp: 280, damage: 4, attackInterval: 1.6, range: 1.6, detect: 2.2, speed: 0.38, radius: 0.42,
      reward: 65, coreDamage: 5, auraRadius: 7, auraSpeed: 1.25, auraRate: 0.72,
      color: '#4f6a55', beamColor: '#9fd6a8',
      desc: '为周围 7 格内的敌人提供加速与攻速增益,优先摧毁它。',
    },
    searchlight: {
      name: '探照灯', glyph: '灯',
      maxHp: 85, damage: 6, attackInterval: 1.2, range: 1.8, detect: 2.2, speed: 0.85, radius: 0.34,
      reward: 24, coreDamage: 4, markRadius: 6, markMult: 1.35,
      color: '#6b6f7d', beamColor: '#fff6c8',
      desc: '锁定 6 格内的天使,使其受到的伤害提高 35%。',
    },
    bomber: {
      name: '轰炸机', glyph: '轰',
      maxHp: 280, damage: 24, attackInterval: 2.3, range: 3.0, detect: 3.4, splash: 1.2, speed: 0.55, radius: 0.5,
      reward: 75, coreDamage: 22, flying: true, color: '#5e6a7a', beamColor: '#ff8a4a',
      desc: '投下航空炸弹,对目标周围 1.2 格内的天使造成范围伤害。',
    },
  };

  // 工坊核心(工厂生命):固定在左侧的 2×2 圣殿,被敌人攻破即失败
  const CORE = { col: 4, row: 11, w: 2, h: 2, maxHp: 100 };

  // 敌人行进通道(5 条,适应 24 行地图),地面单位从右边缘刷出后沿通道向左推进
  const LANES = [4, 8, 12, 16, 20];

  // 波次参数与敌人组成
  const WAVE = {
    firstPrep: 45,        // 第一波前的准备时间(秒)
    betweenPrep: 14,      // 两波之间的准备时间(秒)
    intervals: {
      infantry: 1.1, tank: 2.4, aaGun: 2.2, p51: 1.5, radar: 2.0, searchlight: 1.3, bomber: 2.8,
    },
    // 根据波次生成敌人组成:返回 [{ type, lane, delay }]
    build: function (wave) {
      const infantry = 3 + Math.floor(wave * 1.15);
      const tanks = wave >= 3 ? Math.floor((wave - 1) * 0.6) : 0;
      const searchlights = wave >= 4 ? Math.floor((wave - 2) / 2) : 0;
      const aaGuns = wave >= 5 ? Math.floor((wave - 3) / 2) : 0;
      const p51s = wave >= 6 ? Math.floor((wave - 4) / 2) : 0;
      const radars = wave >= 7 ? 1 + Math.floor((wave - 7) / 4) : 0;
      const bombers = wave >= 8 ? Math.floor((wave - 6) / 2) : 0;

      // 步兵打底,特殊兵种均匀穿插
      const units = [];
      for (let i = 0; i < infantry; i++) units.push('infantry');
      const specials = [];
      for (let i = 0; i < tanks; i++) specials.push('tank');
      for (let i = 0; i < searchlights; i++) specials.push('searchlight');
      for (let i = 0; i < aaGuns; i++) specials.push('aaGun');
      for (let i = 0; i < p51s; i++) specials.push('p51');
      for (let i = 0; i < radars; i++) specials.push('radar');
      for (let i = 0; i < bombers; i++) specials.push('bomber');

      const total = units.length + specials.length;
      const seq = new Array(total).fill(null);
      for (let k = 0; k < specials.length; k++) {
        let idx = Math.floor((k + 1) * total / (specials.length + 1));
        let guard = 0;
        while (seq[idx] !== null && guard < total) { idx = (idx + 1) % total; guard++; }
        seq[idx] = specials[k];
      }
      let ui = 0;
      for (let i = 0; i < total; i++) {
        if (seq[i] === null) seq[i] = units[ui++];
      }

      const list = [];
      let delay = 0.5;
      const intervals = WAVE.intervals;
      for (let i = 0; i < total; i++) {
        const type = seq[i];
        const lane = LANES[(i * 3 + wave * 2) % LANES.length];
        list.push({ type: type, lane: lane, delay: delay });
        delay += intervals[type] || 1.4;
      }
      return list;
    },
  };

  // 初始信仰配额
  const START_FAITH = 1000;
  // 拆除返还比例
  const REFUND_RATE = 0.5;

  // 设备缓存与物品间距常量
  const INPUT_CAP_MULT = 2;   // 每种原料的输入缓冲上限 = 当前配方需求量 × 2(超过上限不再接收该原料)
  const OUTPUT_CAP = 4;       // 加工设备产出缓存上限(物品)
  const UNIT_OUTPUT_CAP = 2;  // 单位输出缓冲上限(铸造台待释放的天使数)
  const AUTO_SWITCH_DELAY = 2.5; // 多配方设备:当前配方连续缺料超过该秒数,且下一配方材料已足够时才自动切换
  const ITEM_SPACING = 0.3;   // 传送带上相邻物品的最小间距(格)

  // 神学纯度机制(第二阶段启用)
  // 铸造单位消耗纯度;纯度越低,铸出"残次天使"的概率越高(属性随机、外观异常)
  // 残次概率 = (1 - 纯度/100) × defectRateMax
  const PURITY = {
    enabled: true,
    start: 100,
    regenPerSec: 0.6,     // 每秒自然恢复
    defectRateMax: 0.85,  // 纯度归零时的残次概率上限
    waveClearBonus: 10,   // 每击退一波恢复的纯度
  };

  G.CONFIG = {
    TILE: TILE, COLS: COLS, ROWS: ROWS, MARGIN: MARGIN, DIRS: DIRS,
    RESOURCES: RESOURCES, PARTS: PARTS, ITEMS: ITEMS, RECIPES: RECIPES,
    DEVICES: DEVICES, BUILD_ORDER: BUILD_ORDER, BELT_LEVELS: BELT_LEVELS,
    ANGELS: ANGELS, ENEMIES: ENEMIES, CORE: CORE, LANES: LANES, WAVE: WAVE,
    START_FAITH: START_FAITH, REFUND_RATE: REFUND_RATE,
    INPUT_CAP_MULT: INPUT_CAP_MULT, OUTPUT_CAP: OUTPUT_CAP, UNIT_OUTPUT_CAP: UNIT_OUTPUT_CAP, AUTO_SWITCH_DELAY: AUTO_SWITCH_DELAY, ITEM_SPACING: ITEM_SPACING,
    PURITY: PURITY,
  };
})(typeof window !== 'undefined' ? window : globalThis);
