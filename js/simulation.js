// js/simulation.js
// 生产与波次模拟:采料、传送带、加工设备、铸造台、天使与敌人的战斗
(function (G) {
  'use strict';
  const CFG = G.CONFIG;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // 工坊核心右边缘中心点(敌人围攻的目标)
  const CORE_EDGE_X = CFG.CORE.col + CFG.CORE.w;
  const CORE_EDGE_Y = CFG.CORE.row + CFG.CORE.h / 2;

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
      this.angels = [];
      this.enemies = [];
      this.beams = [];                     // 光束 / 弹道特效
      this.particles = [];                 // 粒子
      this.floatTexts = [];                // 漂浮文字
      this.nextUnitId = 1;
      this.kills = 0;
      this.wavesCleared = 0;
      this.msg = null;                     // 画布顶部横幅提示
      this.msgTimer = 0;
    }

    notify(text) { this.msg = text; this.msgTimer = 2.6; }
    canAfford(cost) { return this.faith >= cost; }
    spend(cost) { this.faith -= cost; }
    addFaith(n) { this.faith += n; }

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

    // 切换设备配方(会清空缓存与进度)
    setRecipe(b, recipeId) {
      if (!b || !b.def || !b.def.recipes) return false;
      if (!b.def.recipes.includes(recipeId)) return false;
      if (b.recipeId === recipeId) return false;
      b.recipeId = recipeId;
      this.world.resetMachine(b);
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
          // 本波全部击退:发放击退奖励,进入准备阶段
          this.wavesCleared = this.wave;
          const bonus = 15 + this.wave * 5;
          this.faith += bonus;
          this.notify('第 ' + this.wave + ' 波已击退!击退奖励 +' + bonus + ' 信仰');
          this.phase = 'prep';
          this.prepTimer = CFG.WAVE.betweenPrep;
        }
      }
    }

    spawnEnemy(type, laneRow) {
      const def = CFG.ENEMIES[type];
      if (!def) return;   // 第二阶段:未实现的敌人类型
      const off = (Math.random() - 0.5) * 0.5;
      this.enemies.push({
        id: this.nextUnitId++, type: type, def: def,
        x: 31.65, y: laneRow + 0.5, laneY: laneRow + 0.5, homeOff: off,
        hp: def.maxHp, maxHp: def.maxHp,
        cd: 0.5, flash: 0, face: Math.PI, atCore: false, dead: false,
      });
    }

    spawnAngel(type, x, y) {
      const def = CFG.ANGELS[type];
      if (!def) return;   // 第二阶段:未实现的天使类型
      this.angels.push({
        id: this.nextUnitId++, type: type, def: def,
        x: clamp(x, 0.6, 31.2), y: clamp(y, 1.2, 16.8),
        // 没有敌人时会飞到这个前沿位置待命
        homeX: 23.5 + Math.random() * 2.5,
        homeY: clamp(y + (Math.random() - 0.5) * 2.4, 1.8, 16.2),
        hp: def.maxHp, maxHp: def.maxHp, cd: Math.random() * 0.3, flash: 0, face: 0,
      });
    }

    // ---------- 建筑生产 ----------
    updateBuildings(dt) {
      this.world.buildings.forEach((b) => {
        if (b.type === 'belt') return;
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

    // 加工设备:按配方消耗输入 → 产出物品或天使
    updateMachine(b, dt) {
      const r = CFG.RECIPES[b.recipeId];
      if (!r) return;
      // 1) 尝试开始生产
      if (!b.crafting) {
        let ok = true;
        for (const k in r.inputs) {
          if ((b.inputs[k] || 0) < r.inputs[k]) { ok = false; break; }
        }
        const outFull = r.output.type === 'item' && (b.output[b.outputId] || 0) >= CFG.OUTPUT_CAP;
        if (ok && !outFull) {
          for (const k in r.inputs) b.inputs[k] -= r.inputs[k];
          b.crafting = true;
          b.progress = 0;
        }
      }
      // 2) 推进生产进度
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
            this.emitUnit(r, b);
          }
        }
      }
      // 3) 把产出推到箭头方向(传送带或下一台设备)
      b.outTimer -= dt;
      if (b.outputId && (b.output[b.outputId] || 0) > 0 && b.outTimer <= 0) {
        const tc = this.targetCell(b);
        if (this.tryPushToCell(tc.x, tc.y, b.outputId)) {
          b.output[b.outputId]--;
          b.outTimer = 0.14;
        }
      }
      b.working = b.crafting;
    }

    // 产出单位(天使):落在设备箭头方向一侧
    emitUnit(r, b) {
      const d = CFG.DIRS[b.dir];
      const ux = clamp(b.x + 0.5 + d.x * 0.95, 0.6, 31.2);
      const uy = clamp(b.y + 0.5 + d.y * 0.95, 1.2, 16.8);
      const id = r.output.id;
      const def = CFG.ANGELS[id];
      if (!def) return;
      for (let i = 0; i < r.output.count; i++) this.spawnAngel(id, ux, uy);
      this.addFloatText(ux, uy - 0.5, '+' + r.output.count + ' ' + def.name, '#fff1b8');
    }

    // 设备 / 采料机向相邻格输出物品
    tryPushToCell(x, y, itemId) {
      const w = this.world;
      if (!w.inBounds(x, y)) return false;
      const nb = w.getBuilding(x, y);
      if (!nb) return false;
      if (nb.type === 'belt') return this.beltInsert(nb, itemId, 0);
      if (nb.type === 'extractor') return false;
      return this.machineAccept(nb, itemId);
    }

    // 加工设备能否接收某种物品:只收当前配方需要的原料,且不超过缓存上限
    machineAccept(b, itemId) {
      const r = CFG.RECIPES[b.recipeId];
      if (!r || !(itemId in r.inputs)) return false;
      if ((b.inputs[itemId] || 0) >= CFG.INPUT_CAP) return false;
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

    // ---------- 传送带 ----------
    updateBelts(dt) {
      this.world.buildings.forEach((b) => {
        if (b.type !== 'belt') return;
        const items = b.items;
        if (!items.length) return;
        const d = CFG.DIRS[b.dir];
        const move = b.speed * dt;
        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          let np = it.pos + move;
          if (i === 0) {
            // 队首:到达出口时尝试转移给下一格
            if (np >= 1) {
              const over = np - 1;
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

    // 传送带出口的物品转移到下一格:可以是传送带,也可以是加工设备
    beltTransfer(b, tx, ty, itemId, over) {
      const w = this.world;
      if (!w.inBounds(tx, ty)) return false;
      const nb = w.getBuilding(tx, ty);
      if (!nb || nb === b) return false;
      if (nb.type === 'belt') return this.beltInsert(nb, itemId, over);
      if (nb.type === 'extractor') return false;
      return this.machineAccept(nb, itemId);
    }

    // ---------- 天使 ----------
    getNearestEnemy(a, maxDist) {
      let best = null;
      let bestDist = Infinity;
      for (const e of this.enemies) {
        if (e.hp <= 0 || e.dead) continue;
        const dist = Math.hypot(e.x - a.x, e.y - a.y) - e.def.radius - a.def.radius;
        if (dist < bestDist) { bestDist = dist; best = e; }
      }
      if (best && bestDist > maxDist) return null;
      return best;
    }

    updateAngels(dt) {
      for (const a of this.angels) {
        if (a.hp <= 0) continue;
        a.cd -= dt;
        if (a.flash > 0) a.flash -= dt;
        const target = this.getNearestEnemy(a, 16);
        if (target && !target.dead) {
          const dx = target.x - a.x;
          const dy = target.y - a.y;
          const gap = Math.hypot(dx, dy) - target.def.radius - a.def.radius;
          a.face = Math.atan2(dy, dx);
          if (gap <= a.def.range) {
            // 进入射程:停下攻击
            if (a.cd <= 0) {
              a.cd = a.def.attackInterval;
              this.addBeam(a.x, a.y - 0.15, target.x, target.y - 0.1, '#ffe27a', 0.12, 2.5);
              this.hitEnemy(target, a.def.damage);
            }
          } else {
            // 向敌人飞去
            this.moveUnit(a, target.x, target.y, a.def.speed * dt);
          }
        } else {
          // 没有敌人:向右推进到前沿待命
          a.face = 0;
          const dx = a.homeX - a.x;
          const dy = a.homeY - a.y;
          const dist = Math.hypot(dx, dy);
          if (dist > 0.06) this.moveUnit(a, a.homeX, a.homeY, Math.min(a.def.speed * dt, dist));
        }
      }
      // 清理阵亡天使
      for (let i = this.angels.length - 1; i >= 0; i--) {
        if (this.angels[i].hp <= 0) {
          const a = this.angels[i];
          this.burst(a.x, a.y, '#fff4d6', 18);
          this.addFloatText(a.x, a.y - 0.4, a.def.name + ' 阵亡', '#ffb3b3');
          this.angels.splice(i, 1);
        }
      }
    }

    moveUnit(u, tx, ty, step) {
      const dx = tx - u.x;
      const dy = ty - u.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 1e-6) return;
      const s = Math.min(step, dist);
      u.x = clamp(u.x + dx / dist * s, 0.5, 31.2);
      u.y = clamp(u.y + dy / dist * s, 1.0, 17.0);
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
        this.burst(e.x, e.y, e.type === 'tank' ? '#ff9a3c' : '#aab37a', e.type === 'tank' ? 22 : 12);
      }
    }

    hitAngel(a, dmg) {
      if (a.hp <= 0) return;
      a.hp -= dmg;
      a.flash = 0.12;
      this.burst(a.x, a.y, '#ffd9a0', 4, 0.5);
    }

    // ---------- 敌人 ----------
    updateEnemies(dt) {
      for (const e of this.enemies) {
        if (e.hp <= 0 || e.dead) continue;
        e.cd -= dt;
        if (e.flash > 0) e.flash -= dt;
        // 2.6 格内最近的侍天使
        let target = null;
        let best = Infinity;
        for (const a of this.angels) {
          if (a.hp <= 0) continue;
          const dist = Math.hypot(a.x - e.x, a.y - e.y) - e.def.radius - a.def.radius;
          if (dist < best) { best = dist; target = a; }
        }
        if (target && best > 2.6) target = null;
        if (target) {
          const dx = target.x - e.x;
          const dy = target.y - e.y;
          e.face = Math.atan2(dy, dx);
          if (best <= e.def.range) {
            // 进入射程:停下攻击天使
            if (e.cd <= 0) {
              e.cd = e.def.attackInterval;
              const isTank = e.type === 'tank';
              this.addBeam(e.x, e.y - 0.1, target.x, target.y - 0.1,
                isTank ? '#ff9a3c' : '#ffe9a8', isTank ? 0.2 : 0.1, isTank ? 5 : 2);
              if (isTank) this.burst(target.x, target.y, '#ff9a3c', 6, 0.7);
              this.hitAngel(target, e.def.damage);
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
      const speed = e.def.speed * dt;
      const edgeY = CORE_EDGE_Y + e.homeOff;
      const distCore = Math.hypot(e.x - CORE_EDGE_X, e.y - edgeY);
      const attackRange = 1.05 + (e.type === 'tank' ? 0.3 : 0);
      if (distCore <= attackRange) {
        // 已在核心跟前:攻击核心
        e.atCore = true;
        e.face = Math.atan2(edgeY - e.y, CORE_EDGE_X - e.x);
        if (e.cd <= 0) {
          e.cd = e.def.attackInterval;
          this.addBeam(e.x, e.y - 0.1, CORE_EDGE_X, edgeY, '#ff6b5c', 0.16, e.type === 'tank' ? 5 : 2.5);
          this.burst(CORE_EDGE_X, edgeY, '#ffb36b', 6, 0.6);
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

    // ---------- 特效 ----------
    addBeam(x1, y1, x2, y2, color, ttl, width) {
      this.beams.push({ x1: x1, y1: y1, x2: x2, y2: y2, color: color, ttl: ttl, maxTtl: ttl, width: width || 2.5 });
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
