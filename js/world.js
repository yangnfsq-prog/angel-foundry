// js/world.js
// 网格世界:浮空工坊平台、矿点生成、建筑增删与基础查询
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

  // 矿点分布:八种原料全部出现在左半场与中部,方便建厂;另有两处补充矿点
  const PATCHES = [
    { type: 'holyBlood',      x: 3,  y: 3,  r: 1.9 },
    { type: 'lightDust',      x: 9,  y: 2,  r: 2.0 },
    { type: 'priestBone',     x: 14, y: 3,  r: 1.9 },
    { type: 'communionBread', x: 19, y: 4,  r: 1.9 },
    { type: 'cloudCotton',    x: 3,  y: 14, r: 1.9 },
    { type: 'goldenTear',     x: 9,  y: 15, r: 2.0 },
    { type: 'holyOil',        x: 14, y: 14, r: 1.9 },
    { type: 'sinAsh',         x: 19, y: 13, r: 1.9 },
    { type: 'lightDust',      x: 24, y: 2,  r: 1.5 },
    { type: 'cloudCotton',    x: 24, y: 15, r: 1.5 },
  ];

  class World {
    constructor(seed) {
      this.cols = CFG.COLS;
      this.rows = CFG.ROWS;
      this.seed = seed || 20261226;
      this.resources = [];   // resources[y][x] = 原料 id 或 null
      for (let y = 0; y < this.rows; y++) {
        this.resources.push(new Array(this.cols).fill(null));
      }
      this.buildings = new Map();   // key "x,y" -> building
      this.nextId = 1;
      this.coreCells = new Set();
      for (let y = CFG.CORE.row; y < CFG.CORE.row + CFG.CORE.h; y++) {
        for (let x = CFG.CORE.col; x < CFG.CORE.col + CFG.CORE.w; x++) {
          this.coreCells.add(x + ',' + y);
        }
      }
      this.generateResources();
    }

    inBounds(x, y) { return x >= 0 && y >= 0 && x < this.cols && y < this.rows; }
    isCore(x, y) { return this.coreCells.has(x + ',' + y); }
    getResource(x, y) { return this.inBounds(x, y) ? this.resources[y][x] : null; }
    getBuilding(x, y) { return this.buildings.get(x + ',' + y) || null; }
    setBuilding(x, y, b) { this.buildings.set(x + ',' + y, b); }
    removeBuilding(x, y) { this.buildings.delete(x + ',' + y); }
    isFree(x, y) { return this.inBounds(x, y) && !this.isCore(x, y) && !this.getBuilding(x, y); }

    // 生成矿点:矿点中心必出,越靠近中心越密
    generateResources() {
      const rng = mulberry32(this.seed);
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

    // 创建建筑实例(花费与合法性由 main.js 检查)
    createBuilding(type, x, y, dir, recipeId) {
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
