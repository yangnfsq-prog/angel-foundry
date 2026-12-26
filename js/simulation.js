// js/simulation.js
// 生产与波次模拟:采料、传送带、加工设备、铸造台(含神学纯度与残次天使)、天使与敌人的战斗
(function (G) {
  'use strict';
  const CFG = G.CONFIG;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // 工坊核心右边缘中心点(敌人围攻的目标)
  const CORE_EDGE_X = CFG.CORE.col + CFG.CORE.w;
  const CORE_EDGE_Y = CFG.CORE.row + CFG.CORE.h / 2;

  // ---------- 地下隧道自动配对(异形工厂式) ----------
  // 同一直线、同朝向的隧道格按传送方向顺序两两配对:第 1 格 = 入口(in)、第 2 格 = 出口(out),3↔4 …
  // 配对的两格间隔需为 1~maxSpan 格(相邻也可配对,拖动连铺即可正常成对;中间格不被占用,可放其它传送带/建筑跨线);
  // 落单或间隔不合法的隧道格返回 null → 暂作普通传送带(接受并向前传递物品)
  function tunnelRole(world, b) {
    if (!b || b.type !== 'tunnel') return null;
    const d = CFG.DIRS[b.dir];
    const tiles = [];
    if (d.x !== 0) {
      for (let x = 0; x < world.cols; x++) {
        const t = world.getBuilding(x, b.y);
        if (t && t.type === 'tunnel' && t.dir === b.dir) tiles.push(t);
      }
      if (d.x < 0) tiles.reverse();   // 按传送方向排序
    } else {
      for (let y = 0; y < world.rows; y++) {
        const t = world.getBuilding(b.x, y);
        if (t && t.type === 'tunnel' && t.dir === b.dir) tiles.push(t);
      }
      if (d.y < 0) tiles.reverse();
    }
    const idx = tiles.indexOf(b);
    if (idx < 0) return null;
    const partner = tiles[(idx % 2 === 0) ? idx + 1 : idx - 1];
    if (!partner) return null;
    const dist = Math.abs(partner.x - b.x) + Math.abs(partner.y - b.y);
    const maxSpan = (CFG.DEVICES.tunnel && CFG.DEVICES.tunnel.maxSpan) || 8;
    if (dist < 1 || dist > maxSpan) return null;
    return (idx % 2 === 0) ? 'in' : 'out';
  }

  // 隧道入口对应的出口(自动配对结果);非入口或落单返回 null
  function tunnelExit(world, ent) {
    if (!ent || ent.type !== 'tunnel' || tunnelRole(world, ent) !== 'in') return null;
    const d = CFG.DIRS[ent.dir];
    const maxSpan = (CFG.DEVICES.tunnel && CFG.DEVICES.tunnel.maxSpan) || 8;
    for (let step = 1; step <= maxSpan; step++) {
      const x = ent.x + d.x * step;
      const y = ent.y + d.y * step;
      if (!world.inBounds(x, y)) break;
      const b = world.getBuilding(x, y);
      if (b && b.type === 'tunnel' && b.dir === ent.dir) {
        return tunnelRole(world, b) === 'out' ? b : null; // 前方最近的同向隧道格即配对出口
      }
    }
    return null;
  }

  G.tunnelRole = tunnelRole;
  G.tunnelExit = tunnelExit;

  class Simulation {
    constructor(world) {
      this.world = world;
      this.reset();
    }

    reset() {
      this.time = 0;
      this.faith = CFG.START_FAITH;        // 信仰配额:货币,击杀敌人与击退波次获得
      this.coreHp = CFG.CORE.maxHp;        // 工厂生命
      this.coreFlash = 0;                  // 核心受击红闪计时
      this.gameOver = false;
      this.wave = 0;                       // 已开始的波次
      this.phase = 'prep';                 // prep 准备 | spawning 出兵 | combat 交战
      this.prepTimer = CFG.WAVE.firstPrep;
      this.waveClock = 0;
      this.spawnQueue = [];
      this.purity = CFG.PURITY.enabled ? CFG.PURITY.start : 100;   // 神学纯度 0~100
      this.angels = [];
      this.enemies = [];
      this.beams = [];                     // 光束 / 弹道特效
      this.rings = [];                     // 扩散圆环特效(溅射 / 爆炸)
      this.particles = [];                 // 粒子
      this.floatTexts = [];                // 漂浮文字
      this.nextUnitId = 1;
      this.kills = 0;
      this.wavesCleared = 0;
      this.defectCount = 0;                // 累计铸出的残次天使数量
      this.msg = null;                     // 画布顶部横幅提示
      this.msgTimer = 0;
    }

    notify(text) { this.msg = text; this.msgTimer = 2.6; }
    canAfford(cost) { return this.faith >= cost; }
    spend(cost) { this.faith -= cost; }
    addFaith(n) { this.faith += n; }

    // 当前残次天使产出概率(0~defectRateMax)
    defectChance() {
      if (!CFG.PURITY.enabled) return 0;
      const P = CFG.PURITY;
      return Math.max(0, Math.min(P.defectRateMax, (1 - this.purity / 100) * P.defectRateMax));
    }

    // 立即开始下一波(仅准备阶段有效)
    startWaveNow() {
      if (this.phase === 'prep' && !this.gameOver) {
        this.prepTimer = 0;
        this.beginWave();
      }
    }

    beginWave() {
      this.wave++;
      this.phase = 'spawning';
      this.waveClock = 0;
      this.spawnQueue = CFG.WAVE.build(this.wave);
      this.notify('第 ' + this.wave + ' 波来袭!');
    }

    // 手动切换设备配方:保留已有输入/输出缓冲(材料不浪费),仅切换生产目标;
    // 若正在生产旧配方,取消当前进度并退还已消耗的原料
    setRecipe(b, recipeId) {
      if (!b || !b.def || !b.def.recipes) return false;
      if (!b.def.recipes.includes(recipeId)) return false;
      if (b.recipeId === recipeId) return false;
      const oldR = CFG.RECIPES[b.recipeId];
      if (b.crafting && oldR) {
        for (const k in oldR.inputs) b.inputs[k] = (b.inputs[k] || 0) + oldR.inputs[k];
        b.crafting = false;
        b.progress = 0;
      }
      this.applyRecipe(b, recipeId);
      b.idleTimer = 0;
      return true;
    }

    // ---------- 主更新(固定步长由 main.js 驱动) ----------
    update(dt) {
      if (this.gameOver) return;
      this.time += dt;
      if (this.msgTimer > 0) {
        this.msgTimer -= dt;
        if (this.msgTimer <= 0) this.msg = null;
      }
      if (this.coreFlash > 0) this.coreFlash -= dt;
      // 神学纯度随时间缓慢恢复
      if (CFG.PURITY.enabled) {
        this.purity = Math.min(100, this.purity + CFG.PURITY.regenPerSec * dt);
      }
      this.updateWave(dt);
      this.updateBuildings(dt);
      this.updateBelts(dt);
      this.updateAngels(dt);
      this.updateEnemies(dt);
      this.updateEffects(dt);
    }

    // ---------- 波次 ----------
    updateWave(dt) {
      if (this.phase === 'prep') {
        this.prepTimer -= dt;
        if (this.prepTimer <= 0) this.beginWave();
      } else if (this.phase === 'spawning') {
        this.waveClock += dt;
        while (this.spawnQueue.length && this.spawnQueue[0].delay <= this.waveClock) {
          const s = this.spawnQueue.shift();
          this.spawnEnemy(s.type, s.lane);
        }
        if (!this.spawnQueue.length) this.phase = 'combat';
      } else if (this.phase === 'combat') {
        if (!this.enemies.length) {
          // 本波全部击退:发放击退奖励并恢复少量纯度,进入准备阶段
          this.wavesCleared = this.wave;
          const bonus = 15 + this.wave * 5;
          this.faith += bonus;
          let extra = '';
          if (CFG.PURITY.enabled) {
            this.purity = Math.min(100, this.purity + CFG.PURITY.waveClearBonus);
            extra = ',纯度 +' + CFG.PURITY.waveClearBonus;
          }
          this.notify('第 ' + this.wave + ' 波已击退!奖励 +' + bonus + ' 信仰' + extra);
          this.phase = 'prep';
          this.prepTimer = CFG.WAVE.betweenPrep;
        }
      }
    }

    spawnEnemy(type, laneRow) {
      const def = CFG.ENEMIES[type];
      if (!def) return null;
      const cols = this.world.cols;
      const rows = this.world.rows;
      let x, y, homeOff;
      if (def.flying) {
        // 飞行单位:在右边缘随机高度进入
        y = 2.4 + Math.random() * (rows - 4.8);
        x = cols - 0.3;
        homeOff = clamp(y - CORE_EDGE_Y, -1.6, 1.6);
      } else {
        y = laneRow + 0.5;
        x = cols - 0.35;
        homeOff = (Math.random() - 0.5) * 0.5;
      }
      const e = {
        id: this.nextUnitId++, type: type, def: def,
        x: x, y: y, laneY: y, homeOff: homeOff,
        hp: def.maxHp, maxHp: def.maxHp,
        cd: 0.5, flash: 0, face: Math.PI, atCore: false, dead: false,
        buffed: false, buffSpeed: 1, buffRate: 1,
      };
      this.enemies.push(e);
      return e;
    }

    // 生成天使:属性复制到实例上;defect=true 时为属性随机的残次品
    spawnAngel(type, x, y, defect) {
      const def = CFG.ANGELS[type];
      if (!def) return null;
      const cols = this.world.cols;
      const rows = this.world.rows;
      const u = {
        id: this.nextUnitId++, type: type, def: def,
        x: clamp(x, 0.6, cols - 0.8), y: clamp(y, 1.2, rows - 1.2),
        // 没有敌人时会飞到这个前沿位置待命(距右侧入口约 8~6 格)
        homeX: cols - 8.5 + Math.random() * 2.5,
        homeY: clamp(y + (Math.random() - 0.5) * 2.4, 1.8, rows - 1.8),
        maxHp: def.maxHp, hp: def.maxHp,
        damage: def.damage, attackInterval: def.attackInterval,
        range: def.range, speed: def.speed, radius: def.radius,
        splash: def.splash || 0, multiShot: def.multiShot || 1,
        cd: Math.random() * 0.3, flash: 0, face: 0,
        defect: false, defectSeed: 0, marked: false,
      };
      if (defect) {
        const r = Math.random;
        u.defect = true;
        u.defectSeed = r();
        u.maxHp = Math.max(15, Math.round(def.maxHp * (0.45 + r() * 0.9)));     // 0.45 ~ 1.35 倍
        u.damage = Math.max(3, def.damage * (0.45 + r() * 0.95));                 // 0.45 ~ 1.40 倍
        u.speed = def.speed * (0.6 + r() * 0.9);                                  // 0.6 ~ 1.5 倍
        u.attackInterval = def.attackInterval * (0.65 + r() * 0.9);              // 越慢攻速倍率越大
        u.range = def.range * (0.7 + r() * 0.6);                                  // 0.7 ~ 1.3 倍
        u.splash = def.splash ? def.splash * (0.6 + r() * 0.8) : 0;
        u.multiShot = def.multiShot ? Math.max(1, Math.round(def.multiShot * (0.5 + r()))) : 1;
        u.hp = u.maxHp;
        this.defectCount++;
      }
      this.angels.push(u);
      return u;
    }

    // ---------- 建筑生产 ----------
    // 是否为传送带类(含地下隧道入口/出口)
    isBeltLike(b) {
      return !!b && (b.type === 'belt' || b.type === 'tunnel');
    }

    // 查找地下隧道入口对应的出口(自动配对)
    findTunnelExit(ent) {
      return tunnelExit(this.world, ent);
    }

    updateBuildings(dt) {
      this.world.buildings.forEach((b) => {
        if (this.isBeltLike(b)) return;
        if (b.type === 'extractor') this.updateExtractor(b, dt);
        else this.updateMachine(b, dt);
      });
    }

    targetCell(b) {
      const d = CFG.DIRS[b.dir];
      return { x: b.x + d.x, y: b.y + d.y };
    }

    // 采料机:定时产出原料并从箭头方向输出
    updateExtractor(b, dt) {
      if (!b.resource) { b.working = false; return; }
      if (b.buffer.length < b.def.buffer) {
        b.working = true;
        b.timer += dt;
        if (b.timer >= b.def.speed) {
          b.timer -= b.def.speed;
          b.buffer.push(b.resource);
        }
      } else {
        b.working = false;
        b.timer = 0;
      }
      b.outTimer -= dt;
      if (b.buffer.length && b.outTimer <= 0) {
        const tc = this.targetCell(b);
        if (this.tryPushToCell(tc.x, tc.y, b.buffer[0])) {
          b.buffer.shift();
          b.outTimer = 0.12;
        }
      }
    }

    // 每种原料的输入缓冲上限 = 当前配方需求量 × 2(例如需 1 个则上限 2 个,需 2 个则上限 4 个)
    inputCap(r, itemId) {
      return Math.max(1, (r.inputs[itemId] || 0) * (CFG.INPUT_CAP_MULT || 2));
    }

    // 输入缓冲中是否已凑齐某个配方
    canCraftFromBuffer(b, r) {
      for (const k in r.inputs) if ((b.inputs[k] || 0) < r.inputs[k]) return false;
      return true;
    }

    // 该配方的输出缓冲是否已满(物品输出 / 单位输出)
    isOutputFullFor(b, r) {
      if (!r) return false;
      if (r.output.type === 'item') return (b.output[r.output.id] || 0) >= CFG.OUTPUT_CAP;
      return (b.unitOut ? b.unitOut.length : 0) >= (CFG.UNIT_OUTPUT_CAP || 2);
    }

    // 自动切换当前配方(不清空已有输入 / 输出缓冲,仅切换生产目标)
    applyRecipe(b, rid) {
      b.recipeId = rid;
      const r = CFG.RECIPES[rid];
      if (!r) return;
      for (const k in r.inputs) if (b.inputs[k] == null) b.inputs[k] = 0;
      if (r.output.type === 'item' && b.output[r.output.id] == null) b.output[r.output.id] = 0;
    }

    // 配方排队(多配方设备):当前配方材料不足(或输出已堵)时,自动切到下一个缓冲中材料已足够的配方
    // 返回是否发生了切换
    tryAutoSwitchRecipe(b) {
      const def = b.def;
      if (!def || !def.recipes || def.recipes.length < 2) return false;
      const cur = CFG.RECIPES[b.recipeId];
      if (cur && this.canCraftFromBuffer(b, cur) && !this.isOutputFullFor(b, cur)) return false;
      const n = def.recipes.length;
      const idx = def.recipes.indexOf(b.recipeId);
      for (let step = 1; step < n; step++) {
        const rid = def.recipes[(idx + step) % n];
        const r = CFG.RECIPES[rid];
        if (!r || this.isOutputFullFor(b, r)) continue;
        if (!this.canCraftFromBuffer(b, r)) continue;
        this.applyRecipe(b, rid);
        return true;
      }
      return false;
    }

    // 加工设备:输入缓冲(每原料上限 = 需求量×2)→ 输出缓冲(物品 / 单位)→ 输出到箭头方向
    updateMachine(b, dt) {
      if (!b.recipeId) return;
      // 0) 多配方自动排队:当前配方持续缺料(超过 AUTO_SWITCH_DELAY 秒)或输出堵时,自动切到下一个材料足够的配方
      if (!b.crafting) {
        b.idleTimer = (b.idleTimer || 0) + dt;
        if (b.idleTimer >= (CFG.AUTO_SWITCH_DELAY || 2.5)) {
          if (this.tryAutoSwitchRecipe(b)) b.idleTimer = 0;
        }
      } else {
        b.idleTimer = 0;
      }
      const r = CFG.RECIPES[b.recipeId];
      if (!r) return;
      // 1) 尝试开始生产(输出缓冲满则暂停生产,不吞原料)
      if (!b.crafting && !this.isOutputFullFor(b, r)) {
        if (this.canCraftFromBuffer(b, r)) {
          for (const k in r.inputs) b.inputs[k] -= r.inputs[k];
          b.crafting = true;
          b.progress = 0;
        }
      }
      // 2) 推进生产进度;完成后成品先进入输出缓冲
      if (b.crafting) {
        b.progress += dt;
        if (b.progress >= r.time) {
          b.crafting = false;
          b.progress = 0;
          b.produced++;
          if (r.output.type === 'item') {
            const id = r.output.id;
            b.output[id] = (b.output[id] || 0) + r.output.count;
          } else {
            if (!b.unitOut) b.unitOut = [];
            for (let i = 0; i < r.output.count; i++) {
              b.unitOut.push({ id: r.output.id, purityCost: r.purityCost || 0 });
            }
          }
        }
      }
      // 3) 单位输出缓冲:释放待降生的天使
      if (b.unitOut && b.unitOut.length) {
        this.emitUnit(b.unitOut.shift(), b);
      }
      // 4) 物品输出缓冲:沿箭头方向推到传送带 / 隧道入口 / 设备 / 回收站(目标有空间才交货)
      b.outTimer -= dt;
      if (b.outTimer <= 0) {
        for (const id in b.output) {
          if (b.output[id] > 0) {
            const tc = this.targetCell(b);
            if (this.tryPushToCell(tc.x, tc.y, id)) {
              b.output[id]--;
              b.outTimer = 0.14;
            }
            break;
          }
        }
      }
      b.working = b.crafting;
    }

    // 释放一个单位成品(天使):落在设备箭头方向一侧;按神学纯度判定是否残次
    emitUnit(u, b) {
      if (!u) return;
      const d = CFG.DIRS[b.dir];
      const ux = clamp(b.x + 0.5 + d.x * 0.95, 0.6, this.world.cols - 0.8);
      const uy = clamp(b.y + 0.5 + d.y * 0.95, 1.2, this.world.rows - 1.2);
      const def = CFG.ANGELS[u.id];
      if (!def) return;
      const ch = this.defectChance();
      const defect = CFG.PURITY.enabled && Math.random() < ch;
      if (CFG.PURITY.enabled && u.purityCost) {
        this.purity = Math.max(0, this.purity - u.purityCost);
      }
      this.spawnAngel(u.id, ux, uy, defect);
      if (defect) {
        this.addFloatText(ux, uy - 0.5, '残次' + def.name + ' 降生…', '#ff9a7a');
        this.burst(ux, uy, '#8b5a9a', 16, 0.9);
      } else {
        this.addFloatText(ux, uy - 0.5, '+1 ' + def.name, '#fff1b8');
        this.burst(ux, uy, '#fff1b8', 8, 0.6);
      }
    }

    // 回收站:接收任意物品并销毁(泄流),不占用传送带
    recycleAccept(b, itemId) {
      b.recycled = (b.recycled || 0) + 1;
      b.lastRx = this.time;
      return true;
    }

    // 设备 / 采料机向相邻格输出物品(传送带、地下隧道入口、加工设备、回收站可接收;隧道出口不接受外部塞入)
    tryPushToCell(x, y, itemId) {
      const w = this.world;
      if (!w.inBounds(x, y)) return false;
      const nb = w.getBuilding(x, y);
      if (!nb) return false;
      if (nb.type === 'belt') return this.beltInsert(nb, itemId, 0);
      if (nb.type === 'tunnel') {
        // 隧道出口不接受外部塞入;入口与落单隧道格(暂作普通传送带)可接收
        if (tunnelRole(w, nb) === 'out') return false;
        return this.beltInsert(nb, itemId, 0);
      }
      if (nb.type === 'recycle') return this.recycleAccept(nb, itemId);
      if (nb.type === 'extractor') return false;
      return this.machineAccept(nb, itemId);
    }

    // 加工设备能否接收某种物品:只收当前配方需要的原料,且不超过该原料缓冲上限(需求量×2);满了不接收,物品留在传送带上
    machineAccept(b, itemId) {
      const r = CFG.RECIPES[b.recipeId];
      if (!r || !(itemId in r.inputs)) return false;
      if ((b.inputs[itemId] || 0) >= this.inputCap(r, itemId)) return false;
      b.inputs[itemId]++;
      return true;
    }

    // 往传送带尾部插入物品(pos 为进入位置,通常为 0;支持转移时的溢出量)
    beltInsert(belt, itemId, pos) {
      if (pos < 0) return false;
      const items = belt.items;
      if (items.length) {
        const last = items[items.length - 1];
        if (last.pos - pos < CFG.ITEM_SPACING) return false;
      }
      items.push({ id: itemId, pos: pos });
      return true;
    }

    // ---------- 传送带(速度由等级决定;含地下隧道入口/出口) ----------
    updateBelts(dt) {
      this.world.buildings.forEach((b) => {
        if (!this.isBeltLike(b)) return;
        const items = b.items;
        if (!items.length) return;
        const d = CFG.DIRS[b.dir];
        const move = b.speed * dt;
        // 隧道角色自动判定:入口(in)配对直送出口;出口(out)只向前送出;落单(null)按普通传送带
        const trole = b.type === 'tunnel' ? tunnelRole(this.world, b) : null;
        const pairExit = (trole === 'in') ? tunnelExit(this.world, b) : null;
        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          let np = it.pos + move;
          if (i === 0) {
            // 队首:到达出口时尝试转移给下一格
            if (np >= 1) {
              const over = np - 1;
              // 地下隧道入口:直接送到配对的出口(跳过中间格,中间格不被占用)
              if (pairExit) {
                if (this.beltInsert(pairExit, it.id, over)) {
                  items.splice(i, 1);
                  i--;
                  continue;
                }
                np = 1;   // 出口堵塞,停在入口等待
                it.pos = np;
                continue;
              }
              if (this.beltTransfer(b, b.x + d.x, b.y + d.y, it.id, over)) {
                items.splice(i, 1);
                i--;
                continue;
              }
              np = 1;   // 前方堵塞,停在出口等待
            }
          } else {
            // 后面的物品不能撞上前面的物品
            const maxPos = items[i - 1].pos - CFG.ITEM_SPACING;
            if (np > maxPos) np = maxPos;
          }
          it.pos = np;
        }
      });
    }

    // 传送带出口的物品转移到下一格:可以是传送带、地下隧道(入口 / 落单格),也可以是加工设备、回收站
    beltTransfer(b, tx, ty, itemId, over) {
      const w = this.world;
      if (!w.inBounds(tx, ty)) return false;
      const nb = w.getBuilding(tx, ty);
      if (!nb || nb === b) return false;
      if (nb.type === 'belt') return this.beltInsert(nb, itemId, over);
      if (nb.type === 'tunnel') {
        if (tunnelRole(w, nb) === 'out') return false;   // 隧道出口不接受外部来料
        return this.beltInsert(nb, itemId, over);
      }
      if (nb.type === 'recycle') return this.recycleAccept(nb, itemId);
      if (nb.type === 'extractor') return false;
      return this.machineAccept(nb, itemId);
    }

    // ---------- 天使 ----------
    getNearestEnemy(a, maxDist) {
      let best = null;
      let bestDist = Infinity;
      for (const e of this.enemies) {
        if (e.hp <= 0 || e.dead) continue;
        const dist = Math.hypot(e.x - a.x, e.y - a.y) - e.def.radius - a.radius;
        if (dist < bestDist) { bestDist = dist; best = e; }
      }
      if (best && bestDist > maxDist) return null;
      return best;
    }

    updateAngels(dt) {
      // 先判定哪些天使被探照灯锁定
      for (const a of this.angels) {
        a.marked = false;
        if (a.hp <= 0) continue;
        for (const e of this.enemies) {
          if (e.type === 'searchlight' && e.hp > 0 && !e.dead &&
              Math.hypot(e.x - a.x, e.y - a.y) <= e.def.markRadius) {
            a.marked = true;
            break;
          }
        }
      }

      for (const a of this.angels) {
        if (a.hp <= 0) continue;
        a.cd -= dt;
        if (a.flash > 0) a.flash -= dt;
        const target = this.getNearestEnemy(a, 16);
        if (target && !target.dead) {
          const dx = target.x - a.x;
          const dy = target.y - a.y;
          const gap = Math.hypot(dx, dy) - target.def.radius - a.radius;
          a.face = Math.atan2(dy, dx);
          if (gap <= a.range) {
            // 进入射程:停下攻击
            if (a.cd <= 0) {
              a.cd = a.attackInterval;
              this.angelAttack(a, target);
            }
          } else {
            // 向敌人飞去
            this.moveUnit(a, target.x, target.y, a.speed * dt);
          }
        } else {
          // 没有敌人:向右推进到前沿待命
          a.face = 0;
          const dx = a.homeX - a.x;
          const dy = a.homeY - a.y;
          const dist = Math.hypot(dx, dy);
          if (dist > 0.06) this.moveUnit(a, a.homeX, a.homeY, Math.min(a.speed * dt, dist));
        }
      }
      // 清理阵亡天使
      for (let i = this.angels.length - 1; i >= 0; i--) {
        if (this.angels[i].hp <= 0) {
          const a = this.angels[i];
          this.burst(a.x, a.y, a.defect ? '#a070c8' : '#fff4d6', 18);
          this.addFloatText(a.x, a.y - 0.4, (a.defect ? '残次' : '') + a.def.name + ' 阵亡', '#ffb3b3');
          this.angels.splice(i, 1);
        }
      }
    }

    // 天使出手:普通单体、溅射(T3/T5)、多重射击(T4)
    angelAttack(a, target) {
      const def = a.def;
      const color = def.beamColor || '#ffe27a';
      const width = 2.5 + (def.tier || 1) * 0.5;
      const targets = [];
      if (a.multiShot > 1) {
        // 选取射程内最近的多个敌人
        const cands = [];
        for (const e of this.enemies) {
          if (e.hp <= 0 || e.dead) continue;
          const gap = Math.hypot(e.x - a.x, e.y - a.y) - e.def.radius - a.radius;
          if (gap <= a.range + 0.25) cands.push({ e: e, gap: gap });
        }
        cands.sort((p, q) => p.gap - q.gap);
        for (let i = 0; i < Math.min(a.multiShot, cands.length); i++) targets.push(cands[i].e);
        if (!targets.length) targets.push(target);
      } else {
        targets.push(target);
      }
      for (const t of targets) {
        this.addBeam(a.x, a.y - 0.15, t.x, t.y - 0.1, color, 0.12 + (def.tier || 1) * 0.02, width);
        if (a.splash > 0) this.dealSplash(t.x, t.y, a.splash, a.damage, color);
        else this.hitEnemy(t, a.damage);
      }
    }

    // 对敌人造成范围伤害(以 (x, y) 为中心、radius 为半径)
    dealSplash(x, y, radius, dmg, color) {
      this.addRing(x, y, radius, color, 0.3);
      this.burst(x, y, color, 10, 0.8);
      for (const e of this.enemies) {
        if (e.hp <= 0 || e.dead) continue;
        if (Math.hypot(e.x - x, e.y - y) <= radius + e.def.radius) this.hitEnemy(e, dmg);
      }
    }

    // 对天使造成范围伤害(轰炸机)
    enemySplash(x, y, radius, dmg, color) {
      this.addRing(x, y, radius, color, 0.35);
      this.burst(x, y, color, 18, 1.1);
      for (const a of this.angels) {
        if (a.hp <= 0) continue;
        if (Math.hypot(a.x - x, a.y - y) <= radius + a.radius) this.hitAngel(a, dmg);
      }
    }

    moveUnit(u, tx, ty, step) {
      const dx = tx - u.x;
      const dy = ty - u.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 1e-6) return;
      const s = Math.min(step, dist);
      u.x = clamp(u.x + dx / dist * s, 0.5, this.world.cols - 0.8);
      u.y = clamp(u.y + dy / dist * s, 1.0, this.world.rows - 1.0);
    }

    hitEnemy(e, dmg) {
      if (e.dead) return;
      e.hp -= dmg;
      e.flash = 0.12;
      if (e.hp <= 0) {
        e.dead = true;
        this.kills++;
        const reward = e.def.reward;
        this.faith += reward;
        this.addFloatText(e.x, e.y - 0.45, '+' + reward + ' 信仰', '#ffd257');
        const col = e.type === 'tank' ? '#ff9a3c' : e.def.flying ? '#c8d2e0' : '#aab37a';
        this.burst(e.x, e.y, col, e.type === 'tank' || e.type === 'bomber' ? 22 : 12);
      }
    }

    hitAngel(a, dmg) {
      if (a.hp <= 0) return;
      // 被探照灯锁定:受到的伤害提高
      if (a.marked) dmg *= CFG.ENEMIES.searchlight.markMult;
      a.hp -= dmg;
      a.flash = 0.12;
      this.burst(a.x, a.y, a.marked ? '#ff9a7a' : '#ffd9a0', 4, 0.5);
    }

    // ---------- 敌人 ----------
    updateEnemies(dt) {
      for (const e of this.enemies) {
        if (e.hp <= 0 || e.dead) continue;
        e.cd -= dt;
        if (e.flash > 0) e.flash -= dt;

        // 雷达站增益:周围 auraRadius 格内有存活的雷达站
        e.buffed = false;
        e.buffSpeed = 1;
        e.buffRate = 1;
        for (const r of this.enemies) {
          if (r === e || r.type !== 'radar' || r.hp <= 0 || r.dead) continue;
          if (Math.hypot(r.x - e.x, r.y - e.y) <= r.def.auraRadius) {
            e.buffed = true;
            e.buffSpeed = r.def.auraSpeed;
            e.buffRate = r.def.auraRate;
            break;
          }
        }

        // 侦测范围内最近的侍天使
        let target = null;
        let best = Infinity;
        for (const a of this.angels) {
          if (a.hp <= 0) continue;
          const dist = Math.hypot(a.x - e.x, a.y - e.y) - e.def.radius - a.radius;
          if (dist < best) { best = dist; target = a; }
        }
        const detect = e.def.detect || 2.6;
        if (target && best > detect) target = null;
        if (target) {
          const dx = target.x - e.x;
          const dy = target.y - e.y;
          e.face = Math.atan2(dy, dx);
          if (best <= e.def.range) {
            // 进入射程:停下攻击天使
            if (e.cd <= 0) {
              e.cd = e.def.attackInterval * (e.buffed ? e.buffRate : 1);
              const color = e.def.beamColor || '#ffe9a8';
              const heavy = e.type === 'tank' || e.type === 'bomber';
              this.addBeam(e.x, e.y - 0.1, target.x, target.y - 0.1, color, heavy ? 0.24 : 0.12, heavy ? 5 : 2.2);
              if (e.type === 'aaGun') {
                // 防空炮:小范围高射炮火
                this.burst(target.x, target.y, '#ffd27a', 5, 0.5);
                this.addRing(target.x, target.y, 0.5, '#ffd27a', 0.22);
                this.hitAngel(target, e.def.damage);
              } else if (e.def.splash) {
                // 轰炸机:范围轰炸
                this.enemySplash(target.x, target.y, e.def.splash, e.def.damage, color);
              } else {
                this.hitAngel(target, e.def.damage);
              }
            }
          } else {
            this.enemyMarch(e, dt);
          }
        } else {
          this.enemyMarch(e, dt);
        }
      }
      // 清理阵亡敌人
      for (let i = this.enemies.length - 1; i >= 0; i--) {
        if (this.enemies[i].hp <= 0 || this.enemies[i].dead) this.enemies.splice(i, 1);
      }
    }

    // 敌人沿通道向左推进,接近核心后围攻核心
    enemyMarch(e, dt) {
      e.atCore = false;
      const speed = e.def.speed * (e.buffed ? e.buffSpeed : 1) * dt;
      const edgeY = CORE_EDGE_Y + e.homeOff;
      const distCore = Math.hypot(e.x - CORE_EDGE_X, e.y - edgeY);
      const attackRange = 1.05 + (e.type === 'tank' ? 0.3 : 0);
      if (distCore <= attackRange) {
        // 已在核心跟前:攻击核心
        e.atCore = true;
        e.face = Math.atan2(edgeY - e.y, CORE_EDGE_X - e.x);
        if (e.cd <= 0) {
          e.cd = e.def.attackInterval * (e.buffed ? e.buffRate : 1);
          const color = e.def.beamColor || '#ff6b5c';
          this.addBeam(e.x, e.y - 0.1, CORE_EDGE_X, edgeY, color, 0.16, e.type === 'tank' || e.type === 'bomber' ? 5 : 2.5);
          if (e.def.splash) {
            this.burst(CORE_EDGE_X, edgeY, '#ffb36b', 18, 1.1);
            this.addRing(CORE_EDGE_X, edgeY, e.def.splash, '#ff8a4a', 0.35);
          } else {
            this.burst(CORE_EDGE_X, edgeY, '#ffb36b', 6, 0.6);
          }
          this.damageCore(e.def.coreDamage);
        }
        return;
      }
      if (e.x > 7.0) {
        // 沿通道向左行进
        e.x -= speed;
        e.face = Math.PI;
        if (e.x < 7.0) e.x = 7.0;
      } else {
        // 向核心入口汇聚
        const tx = CORE_EDGE_X + 0.72;
        const ty = edgeY;
        const dx = tx - e.x;
        const dy = ty - e.y;
        const d = Math.hypot(dx, dy);
        if (d > 0.02) {
          const s = Math.min(speed, d);
          e.x += dx / d * s;
          e.y += dy / d * s;
          e.face = Math.atan2(dy, dx);
        }
      }
    }

    damageCore(dmg) {
      if (this.gameOver) return;
      this.coreHp = Math.max(0, this.coreHp - dmg);
      this.coreFlash = 0.25;
      if (this.coreHp <= 0) this.gameOver = true;
    }

    // 仅推进界面类瞬时特效(顶部提示横幅 / 漂浮文字 / 光束弹幕 / 圆环 / 粒子),不推进任何游戏逻辑
    // 用于暂停 / 结束时让“弹幕”类提示正常淡出消失,而不是冻结在画面上
    decayUi(dt) {
      if (this.msgTimer > 0) {
        this.msgTimer -= dt;
        if (this.msgTimer <= 0) this.msg = null;
      }
      this.updateEffects(dt);
    }

    // ---------- 特效 ----------
    addBeam(x1, y1, x2, y2, color, ttl, width) {
      this.beams.push({ x1: x1, y1: y1, x2: x2, y2: y2, color: color, ttl: ttl, maxTtl: ttl, width: width || 2.5 });
    }

    addRing(x, y, radius, color, ttl) {
      this.rings.push({ x: x, y: y, radius: radius, color: color, ttl: ttl, maxTtl: ttl });
    }

    burst(x, y, color, n, power) {
      const p = power || 1;
      for (let i = 0; i < n; i++) {
        const ang = Math.random() * Math.PI * 2;
        const sp = (0.6 + Math.random() * 2.2) * p;
        this.particles.push({
          x: x, y: y,
          vx: Math.cos(ang) * sp,
          vy: Math.sin(ang) * sp - 0.4 * p,
          life: 0.35 + Math.random() * 0.35,
          maxLife: 0.7,
          size: 1.5 + Math.random() * 2.2,
          color: color,
        });
      }
    }

    addFloatText(x, y, text, color) {
      this.floatTexts.push({ x: x, y: y, text: text, color: color, life: 1.2, maxLife: 1.2 });
    }

    updateEffects(dt) {
      for (let i = this.beams.length - 1; i >= 0; i--) {
        this.beams[i].ttl -= dt;
        if (this.beams[i].ttl <= 0) this.beams.splice(i, 1);
      }
      for (let i = this.rings.length - 1; i >= 0; i--) {
        this.rings[i].ttl -= dt;
        if (this.rings[i].ttl <= 0) this.rings.splice(i, 1);
      }
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 3.2 * dt;
        p.life -= dt;
        if (p.life <= 0) this.particles.splice(i, 1);
      }
      for (let i = this.floatTexts.length - 1; i >= 0; i--) {
        const f = this.floatTexts[i];
        f.y -= 0.55 * dt;
        f.life -= dt;
        if (f.life <= 0) this.floatTexts.splice(i, 1);
      }
    }
  }

  G.Simulation = Simulation;
})(typeof window !== 'undefined' ? window : globalThis);
