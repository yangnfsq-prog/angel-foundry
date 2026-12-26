// js/world.js
// 网格世界:浮空工坊平台、矿点生成、成块障碍与地图质量校验、建筑增删与基础查询
(function (G) {
  'use strict';
  const CFG = G.CONFIG;

  // 可复现的伪随机数生成器(同一 seed 生成同一张地图)
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // 矿点分布(44×24 地图,矿物更零散):8 种原料各 2 处、共 16 处小矿点(半径 1.3~1.5)
  // 全部位于最外 2 圈空地以内、避开核心与敌人行进通道行,左半场每种原料至少一处方便起步
  const PATCHES = [
    // 近处(左侧 / 中部):每种原料各一处
    { type: 'holyBlood',      x: 8,  y: 5,  r: 1.5 },
    { type: 'lightDust',      x: 14, y: 5,  r: 1.5 },
    { type: 'priestBone',     x: 20, y: 6,  r: 1.5 },
    { type: 'communionBread', x: 26, y: 6,  r: 1.4 },
    { type: 'cloudCotton',    x: 8,  y: 18, r: 1.5 },
    { type: 'goldenTear',     x: 14, y: 18, r: 1.5 },
    { type: 'holyOil',        x: 20, y: 18, r: 1.5 },
    { type: 'sinAsh',         x: 26, y: 18, r: 1.5 },
    // 零散补充矿点:分散在地图中右部
    { type: 'cloudCotton',    x: 32, y: 6,  r: 1.3 },
    { type: 'holyBlood',      x: 31, y: 18, r: 1.3 },
    { type: 'goldenTear',     x: 17, y: 14, r: 1.3 },
    { type: 'lightDust',      x: 28, y: 14, r: 1.3 },
    { type: 'priestBone',     x: 36, y: 9,  r: 1.3 },
    { type: 'holyOil',        x: 36, y: 14, r: 1.3 },
    { type: 'communionBread', x: 39, y: 19, r: 1.3 },
    { type: 'sinAsh',         x: 33, y: 10, r: 1.3 },
  ];

  // 障碍物「圣域岩柱」:集中成块的 2×2 方块(单块 4 格,避免单格散落障碍)
  // 位置约束:全部位于中右部内部区域;最外 2 圈保留为空地(外围多加空地);
  //           避开左侧开局区(cols 0~26 无任何障碍)、避开矿点、避开敌人行进通道行与右侧刷新区
  const OBSTACLE_CLUSTERS = [
    { x: 30, y: 2,  w: 2, h: 2 },
    { x: 35, y: 5,  w: 2, h: 2 },
    { x: 27, y: 9,  w: 2, h: 2 },
    { x: 33, y: 13, w: 2, h: 2 },
    { x: 36, y: 17, w: 2, h: 2 },
  ];

  const MAP_MAX_ATTEMPTS = 24;   // 连通性校验失败时最多重生成次数

  class World {
    constructor(seed) {
      this.cols = CFG.COLS;
      this.rows = CFG.ROWS;
      this.baseSeed = seed || 20261226;
      this.seed = this.baseSeed;
      this.buildings = new Map();   // key "x,y" -> building
      this.nextId = 1;
      this.coreCells = new Set();
      for (let y = CFG.CORE.row; y < CFG.CORE.row + CFG.CORE.h; y++) {
        for (let x = CFG.CORE.col; x < CFG.CORE.col + CFG.CORE.w; x++) {
          this.coreCells.add(x + ',' + y);
        }
      }
      this.resources = [];          // resources[y][x] = 原料 id 或 null
      this.obstacles = [];          // obstacles[y][x] = true 表示地形阻挡(圣域岩柱)
      this.obstacleList = [];       // 障碍格列表(供渲染与校验使用)
      this.obstacleClusters = [];   // 障碍块列表
      this.mapAttempts = 0;
      this.mapValid = false;
      this.generateMap();
    }

    inBounds(x, y) { return x >= 0 && y >= 0 && x < this.cols && y < this.rows; }
    isCore(x, y) { return this.coreCells.has(x + ',' + y); }
    isObstacle(x, y) { return this.inBounds(x, y) ? !!this.obstacles[y][x] : false; }
    isResource(x, y) { return !!this.getResource(x, y); }
    // 可建造(地形层面):在界内、非核心、非地形障碍;
    // 矿点格仅允许采料机,其余建筑(传送带 / 隧道 / 设备)的禁用判定由 main.js 处理
    isBuildable(x, y) { return this.inBounds(x, y) && !this.isCore(x, y) && !this.obstacles[y][x]; }
    // 可通行走廊:在界内、非障碍、非核心
    isWalkable(x, y) { return this.inBounds(x, y) && !this.isCore(x, y) && !this.obstacles[y][x]; }
    getResource(x, y) { return this.inBounds(x, y) ? this.resources[y][x] : null; }
    getBuilding(x, y) { return this.buildings.get(x + ',' + y) || null; }
    setBuilding(x, y, b) { this.buildings.set(x + ',' + y, b); }
    removeBuilding(x, y) { this.buildings.delete(x + ',' + y); }
    isFree(x, y) { return this.isBuildable(x, y) && !this.getBuilding(x, y); }

    // 生成整张地图:矿点 + 成块障碍 → 质量校验(平坦率 / 连通性 / ≥2 走廊 / 无死路)→ 不通过换种子重生成
    generateMap() {
      for (let attempt = 0; attempt < MAP_MAX_ATTEMPTS; attempt++) {
        const seed = this.baseSeed + attempt * 7919;
        this.seed = seed;
        this.resetGrids();
        this.generateResources(seed);
        this.generateObstacles();
        const check = this.validateMap();
        this.mapAttempts = attempt + 1;
        if (check.ok) {
          this.mapValid = true;
          this.flatRatio = check.flatRatio;
          return;
        }
      }
      // 所有尝试均未通过校验:退化为无障碍物的平坦地图(仍保留原矿点),保证一定能玩
      this.seed = this.baseSeed;
      this.resetGrids();
      this.generateResources(this.baseSeed);
      this.mapAttempts = MAP_MAX_ATTEMPTS;
      this.mapValid = this.validateMap().ok;
      this.flatRatio = 1 - (CFG.CORE.w * CFG.CORE.h) / (this.cols * this.rows);
    }

    resetGrids() {
      this.resources = [];
      this.obstacles = [];
      for (let y = 0; y < this.rows; y++) {
        this.resources.push(new Array(this.cols).fill(null));
        this.obstacles.push(new Array(this.cols).fill(false));
      }
      this.obstacleList = [];
      this.obstacleClusters = [];
    }

    // 生成矿点:矿点中心必出,越靠近中心越密
    generateResources(seed) {
      const rng = mulberry32(seed == null ? this.seed : seed);
      for (const p of PATCHES) {
        const r = Math.ceil(p.r + 1);
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            const x = p.x + dx;
            const y = p.y + dy;
            if (!this.inBounds(x, y)) continue;
            if (x >= this.cols - 3) continue;     // 右侧留出敌人刷新区
            if (this.isCore(x, y)) continue;      // 不覆盖工坊核心
            if (this.resources[y][x]) continue;   // 已有矿点不覆盖
            const d = Math.hypot(dx, dy);
            if (d <= p.r - 0.45) {
              this.resources[y][x] = p.type;
            } else if (d <= p.r + 0.35 && rng() < 0.4) {
              this.resources[y][x] = p.type;
            }
          }
        }
        // 保证每个矿点在中心 3×3 范围内至少有一格
        let has = false;
        for (let dy = -1; dy <= 1 && !has; dy++) {
          for (let dx = -1; dx <= 1 && !has; dx++) {
            if (this.getResource(p.x + dx, p.y + dy) === p.type) has = true;
          }
        }
        if (!has && this.inBounds(p.x, p.y) && !this.isCore(p.x, p.y) && !this.resources[p.y][p.x]) {
          this.resources[p.y][p.x] = p.type;
        }
      }
    }

    // 生成成块障碍:只放置完整的 2×2 岩柱块(任何一格与矿点/核心/通道行/边界冲突则整块放弃,绝不产生单格散落障碍)
    // 同时保证最外 2 圈(外围空地)完全无障碍
    generateObstacles() {
      for (const cl of OBSTACLE_CLUSTERS) {
        const cells = [];
        let valid = true;
        for (let dy = 0; dy < cl.h && valid; dy++) {
          for (let dx = 0; dx < cl.w && valid; dx++) {
            const x = cl.x + dx;
            const y = cl.y + dy;
            if (!this.inBounds(x, y) || this.isCore(x, y) || this.resources[y][x]) { valid = false; break; }
            if (x < 2 || y < 2 || x >= this.cols - 2 || y >= this.rows - 2) { valid = false; break; } // 外围 2 圈留空
            if (x >= this.cols - 3) { valid = false; break; }        // 不占敌人刷新区
            if (CFG.LANES.indexOf(y) !== -1) { valid = false; break; } // 不占敌人行进通道行
            cells.push({ x: x, y: y });
          }
        }
        if (!valid || cells.length < 4) continue;
        for (const c of cells) {
          this.obstacles[c.y][c.x] = true;
          this.obstacleList.push(c);
        }
        this.obstacleClusters.push(cells);
      }
    }

    // 地图质量校验(生成后执行;不通过则由 generateMap 换种子重生成)
    // 1) 平坦可建造区 >= 75%  2) 障碍全部成块(每块 >= 4 格)
    // 3) 主基地 / 各矿点 / 敌方入口 全部连通  4) 封住任意单个可通行格后仍全部连通(>= 2 条走廊,无单格瓶颈)
    // 5) 不存在一格宽死路(每个可通行格至少有 2 个可通行邻格)
    validateMap() {
      const total = this.cols * this.rows;
      const blocked = this.obstacleList.length + CFG.CORE.w * CFG.CORE.h;
      const flatRatio = 1 - blocked / total;
      if (flatRatio < 0.75) return { ok: false, reason: '平坦可建造区不足 75%' };

      // 1) 障碍成块检查
      const seen = new Set();
      for (const c of this.obstacleList) {
        const k0 = c.x + ',' + c.y;
        if (seen.has(k0)) continue;
        let size = 0;
        const stack = [c];
        seen.add(k0);
        while (stack.length) {
          const cur = stack.pop();
          size++;
          for (const d of CFG.DIRS) {
            const nx = cur.x + d.x, ny = cur.y + d.y;
            if (this.isObstacle(nx, ny) && !seen.has(nx + ',' + ny)) {
              seen.add(nx + ',' + ny);
              stack.push({ x: nx, y: ny });
            }
          }
        }
        if (size < 4) return { ok: false, reason: '存在单格散落障碍' };
      }

      const walk = (x, y) => this.isWalkable(x, y);

      // 核心周边可通行格作为连通性起点集合
      const sources = [];
      for (let y = CFG.CORE.row - 1; y <= CFG.CORE.row + CFG.CORE.h; y++) {
        for (let x = CFG.CORE.col - 1; x <= CFG.CORE.col + CFG.CORE.w; x++) {
          if (walk(x, y)) sources.push({ x: x, y: y });
        }
      }
      if (sources.length < 2) return { ok: false, reason: '主基地周边不可通行' };

      // 关键点:主基地右侧入口、每个矿点的中心可通行格、右侧各敌方入口
      const keys = [];
      keys.push({ x: CFG.CORE.col + CFG.CORE.w, y: CFG.CORE.row, name: '主基地入口' });
      for (let i = 0; i < PATCHES.length; i++) {
        const p = PATCHES[i];
        let kp = null;
        for (let dy = -1; dy <= 1 && !kp; dy++) {
          for (let dx = -1; dx <= 1 && !kp; dx++) {
            if (walk(p.x + dx, p.y + dy)) kp = { x: p.x + dx, y: p.y + dy };
          }
        }
        if (kp) keys.push({ x: kp.x, y: kp.y, name: '矿点' + (i + 1) });
      }
      for (const lane of CFG.LANES) keys.push({ x: this.cols - 1, y: lane, name: '敌方入口' });
      for (const k of keys) if (!walk(k.x, k.y)) return { ok: false, reason: k.name + ' 被阻挡' };

      const bfs = (avoid) => {
        const vis = new Set();
        const q = [];
        for (const s of sources) {
          if (avoid && avoid.x === s.x && avoid.y === s.y) continue;
          const k0 = s.x + ',' + s.y;
          if (!vis.has(k0)) { vis.add(k0); q.push(s); }
        }
        for (let head = 0; head < q.length; head++) {
          const cur = q[head];
          for (const d of CFG.DIRS) {
            const nx = cur.x + d.x, ny = cur.y + d.y;
            if (!walk(nx, ny)) continue;
            if (avoid && avoid.x === nx && avoid.y === ny) continue;
            const k0 = nx + ',' + ny;
            if (!vis.has(k0)) { vis.add(k0); q.push({ x: nx, y: ny }); }
          }
        }
        return vis;
      };

      // 2) 连通性:关键点全部可达
      const all = bfs(null);
      for (const k of keys) {
        if (!all.has(k.x + ',' + k.y)) return { ok: false, reason: k.name + ' 与主基地不连通' };
      }

      // 3) >= 2 条可通行走廊:封住任意单个可通行格后,其余关键点仍全部可达(不存在单格瓶颈)
      const sourceKeys = new Set(sources.map((s) => s.x + ',' + s.y));
      for (let y = 0; y < this.rows; y++) {
        for (let x = 0; x < this.cols; x++) {
          if (!walk(x, y)) continue;
          if (sourceKeys.has(x + ',' + y)) continue;
          const vis = bfs({ x: x, y: y });
          for (const k of keys) {
            if (k.x === x && k.y === y) continue;
            if (!vis.has(k.x + ',' + k.y)) return { ok: false, reason: '存在单格瓶颈,走廊不足 2 条' };
          }
        }
      }

      // 4) 无一格宽死路:每个可通行格至少有 2 个可通行邻格
      for (let y = 0; y < this.rows; y++) {
        for (let x = 0; x < this.cols; x++) {
          if (!walk(x, y)) continue;
          let n = 0;
          for (const d of CFG.DIRS) if (walk(x + d.x, y + d.y)) n++;
          if (n <= 1) return { ok: false, reason: '存在一格宽死路' };
        }
      }

      return { ok: true, flatRatio: flatRatio };
    }

    // 创建建筑实例(花费与合法性由 main.js 检查;opts 用于地下隧道 role: 'in' | 'out')
    createBuilding(type, x, y, dir, recipeId, opts) {
      const def = CFG.DEVICES[type];
      const b = {
        id: this.nextId++,
        type: type,
        x: x,
        y: y,
        dir: dir || 0,
        def: def,
        working: false,
      };
      if (type === 'belt') {
        b.tier = 1;
        b.speed = CFG.BELT_LEVELS[0].speed;   // 第二阶段按等级取速度
        b.items = [];                          // 队首在前(pos 最大;0 = 入口,1 = 出口)
      } else if (type === 'tunnel') {
        // 地下隧道:入口(in)负责接收物料,出口(out)负责送出物料,中间格不占用
        b.role = (opts && opts.role === 'out') ? 'out' : 'in';
        b.tier = 1;
        b.speed = CFG.BELT_LEVELS[0].speed;
        b.items = [];
      } else if (type === 'extractor') {
        b.resource = this.getResource(x, y);
        b.buffer = [];
        b.timer = 0;
        b.outTimer = 0;
      } else {
        b.recipeId = recipeId || (def.recipes && def.recipes[0]) || null;
        b.produced = 0;
        this.resetMachine(b);
      }
      this.setBuilding(x, y, b);
      return b;
    }

    // 重置加工设备的缓存与进度(切换配方时也会调用)
    resetMachine(b) {
      b.inputs = {};
      b.output = {};
      b.outputId = null;
      b.progress = 0;
      b.crafting = false;
      b.outTimer = 0;
      b.working = false;
      const r = CFG.RECIPES[b.recipeId];
      if (r) {
        for (const k in r.inputs) b.inputs[k] = 0;
        if (r.output.type === 'item') {
          b.outputId = r.output.id;
          b.output[b.outputId] = 0;
        }
      }
    }
  }

  G.World = World;
  G.mulberry32 = mulberry32;
})(typeof window !== 'undefined' ? window : globalThis);
