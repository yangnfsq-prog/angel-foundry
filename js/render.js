// js/render.js
// Canvas 2D 渲染:云海背景、浮空工坊平台、矿点、建筑、传送带物品、天使与敌人、特效
(function (G) {
  'use strict';
  const CFG = G.CONFIG;
  const T = CFG.TILE;
  const M = CFG.MARGIN;
  const W = CFG.COLS * T + M * 2;
  const H = CFG.ROWS * T + M * 2;
  const DIRS = CFG.DIRS;

  // 各加工设备的配色与字徽
  const DEVICE_STYLE = {
    furnace:     { base: '#6e3323', inner: '#a04a2c', glow: '#ffb347', glyph: '炉' },
    wingMachine: { base: '#2e4a6e', inner: '#3f6ba0', glow: '#cfe8ff', glyph: '翼' },
    boneAltar:   { base: '#4c4756', inner: '#6c6678', glow: '#f1ead8', glyph: '骨' },
    eyeInfuser:  { base: '#5a2f63', inner: '#8a4790', glow: '#ff8ad4', glyph: '眼' },
    armorForge:  { base: '#6a5320', inner: '#a8853a', glow: '#ffe08a', glyph: '甲' },
    runePress:   { base: '#1f4a55', inner: '#2f7080', glow: '#7ef0ff', glyph: '符' },
    foundry:     { base: '#3b2557', inner: '#5a3785', glow: '#ffd257', glyph: '铸' },
  };

  // 三级传送带的配色
  const BELT_STYLE = [
    { base: '#232842', edge: 'rgba(120,132,190,0.45)', rail: 'rgba(150,162,220,0.5)', arrow: 'rgba(242,201,107,0.75)' },
    { base: '#1b2f4f', edge: 'rgba(110,200,255,0.55)', rail: 'rgba(126,224,255,0.62)', arrow: 'rgba(126,224,255,0.88)' },
    { base: '#3a2238', edge: 'rgba(255,170,90,0.6)', rail: 'rgba(255,179,71,0.68)', arrow: 'rgba(255,179,71,0.92)' },
  ];

  // 圆角矩形路径
  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // 稳定哈希 → 0..1,用于星点、矿点装饰等固定随机
  function hash01(x, y, salt) {
    let h = (x * 374761393 + y * 668265263 + (salt || 0) * 1274126177) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }

  // 世界坐标(格)→ 画布像素
  function px(tx) { return M + tx * T; }
  function py(ty) { return M + ty * T; }

  // 血条
  function drawHpBar(ctx, cx, y, w, ratio, color) {
    ratio = Math.max(0, Math.min(1, ratio));
    ctx.fillStyle = 'rgba(10,10,25,0.75)';
    rr(ctx, cx - w / 2, y, w, 5, 2.5);
    ctx.fill();
    ctx.fillStyle = color;
    rr(ctx, cx - w / 2, y, Math.max(2, w * ratio), 5, 2.5);
    ctx.fill();
  }

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.staticCanvas = document.createElement('canvas');
      this.staticCanvas.width = W;
      this.staticCanvas.height = H;
      this.world = null;
      // 背景云层
      this.clouds = [];
      for (let i = 0; i < 16; i++) {
        this.clouds.push({
          x: hash01(i, 1, 7) * (W + 500) - 250,
          y: 30 + hash01(i, 2, 9) * (H - 60),
          w: 120 + hash01(i, 3, 11) * 240,
          h: 34 + hash01(i, 4, 13) * 50,
          speed: 4 + hash01(i, 5, 17) * 10,
          alpha: 0.06 + hash01(i, 6, 19) * 0.10,
        });
      }
    }

    setWorld(world) {
      this.world = world;
      this.buildStatic();
    }

    // ---------- 静态图层:平台、棋盘格、网格、通道、矿点、底部云托 ----------
    buildStatic() {
      const c = this.staticCanvas.getContext('2d');
      const world = this.world;
      c.clearRect(0, 0, W, H);
      const PW = CFG.COLS * T;
      const PH = CFG.ROWS * T;

      // 底部云托(让平台像悬浮在云海上)
      c.save();
      for (let i = 0; i < 14; i++) {
        const cx = M - 10 + (i + 0.5) * (PW + 20) / 14 + (hash01(i, 1, 31) - 0.5) * 40;
        const cy = M + PH + 8 + hash01(i, 2, 33) * 16;
        const rx = 80 + hash01(i, 3, 35) * 70;
        const ry = 18 + hash01(i, 4, 37) * 14;
        c.fillStyle = i % 2 === 0 ? 'rgba(214,220,250,0.55)' : 'rgba(170,178,230,0.45)';
        c.beginPath();
        c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        c.fill();
      }
      c.restore();

      // 平台阴影
      c.fillStyle = 'rgba(6,8,25,0.45)';
      rr(c, M + 10, M + 12, PW, PH, 18);
      c.fill();

      // 平台主体(象牙大理石)
      const grad = c.createLinearGradient(0, M, 0, M + PH);
      grad.addColorStop(0, '#f7f2e4');
      grad.addColorStop(0.5, '#efe8d6');
      grad.addColorStop(1, '#e5dcc4');
      rr(c, M, M, PW, PH, 16);
      c.fillStyle = grad;
      c.fill();

      c.save();
      rr(c, M, M, PW, PH, 16);
      c.clip();

      // 棋盘格底纹
      for (let y = 0; y < CFG.ROWS; y++) {
        for (let x = 0; x < CFG.COLS; x++) {
          c.fillStyle = ((x + y) % 2 === 0) ? 'rgba(255,255,255,0.30)' : 'rgba(196,178,138,0.14)';
          c.fillRect(M + x * T, M + y * T, T, T);
        }
      }

      // 中央金色柔光
      const rg = c.createRadialGradient(W * 0.5, H * 0.5, 60, W * 0.5, H * 0.5, W * 0.62);
      rg.addColorStop(0, 'rgba(255,236,180,0.24)');
      rg.addColorStop(1, 'rgba(255,236,180,0)');
      c.fillStyle = rg;
      c.fillRect(M, M, PW, PH);

      // 敌人通道(淡红虚线,便于规划防线)
      for (const lane of CFG.LANES) {
        c.save();
        c.strokeStyle = 'rgba(160,60,60,0.16)';
        c.lineWidth = 2;
        c.setLineDash([10, 12]);
        c.beginPath();
        c.moveTo(M + PW - 4, M + lane * T + T / 2);
        c.lineTo(M + 7 * T, M + lane * T + T / 2);
        c.stroke();
        c.restore();
      }

      // 网格线
      c.strokeStyle = 'rgba(130,105,55,0.20)';
      c.lineWidth = 1;
      for (let x = 1; x < CFG.COLS; x++) {
        c.beginPath();
        c.moveTo(M + x * T + 0.5, M);
        c.lineTo(M + x * T + 0.5, M + PH);
        c.stroke();
      }
      for (let y = 1; y < CFG.ROWS; y++) {
        c.beginPath();
        c.moveTo(M, M + y * T + 0.5);
        c.lineTo(M + PW, M + y * T + 0.5);
        c.stroke();
      }

      // 矿点
      for (let y = 0; y < CFG.ROWS; y++) {
        for (let x = 0; x < CFG.COLS; x++) {
          const resId = world.getResource(x, y);
          if (resId) this.drawResourceNode(c, x, y, CFG.RESOURCES[resId]);
        }
      }
      c.restore();

      // 金色镶边
      rr(c, M, M, PW, PH, 16);
      c.strokeStyle = '#c9a24a';
      c.lineWidth = 4;
      c.stroke();
      rr(c, M + 3, M + 3, PW - 6, PH - 6, 13);
      c.strokeStyle = 'rgba(255,236,170,0.75)';
      c.lineWidth = 1.5;
      c.stroke();
    }

    // 矿点绘制(静态层)
    drawResourceNode(c, x, y, res) {
      const cx = px(x + 0.5);
      const cy = py(y + 0.5);
      c.save();
      // 彩色底
      c.globalAlpha = 0.78;
      c.fillStyle = res.color;
      c.beginPath();
      c.arc(cx, cy, T * 0.40, 0, Math.PI * 2);
      c.fill();
      c.globalAlpha = 1;
      c.lineWidth = 2;
      c.strokeStyle = res.dark;
      c.beginPath();
      c.arc(cx, cy, T * 0.40, 0, Math.PI * 2);
      c.stroke();
      // 晶体碎块
      for (let i = 0; i < 4; i++) {
        const a = hash01(x, y, i + 1) * Math.PI * 2;
        const r = 6 + hash01(x, y, i + 11) * 12;
        const qx = cx + Math.cos(a) * r;
        const qy = cy + Math.sin(a) * r * 0.8;
        const s = 2.5 + hash01(x, y, i + 21) * 3.5;
        c.fillStyle = i % 2 === 0 ? res.dark : '#ffffff';
        c.globalAlpha = i % 2 === 0 ? 0.55 : 0.65;
        c.beginPath();
        c.arc(qx, qy, s, 0, Math.PI * 2);
        c.fill();
      }
      c.globalAlpha = 1;
      // 原料文字标记(深色描边 + 米白填充)
      c.font = 'bold 17px "KaiTi","STKaiti","Songti SC",serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.lineWidth = 3.5;
      c.strokeStyle = 'rgba(30,20,10,0.85)';
      c.strokeText(res.glyph, cx, cy + 1);
      c.fillStyle = '#fffbe8';
      c.fillText(res.glyph, cx, cy + 1);
      c.restore();
    }

    // ---------- 每帧绘制入口 ----------
    draw(sim, view, now) {
      const ctx = this.ctx;
      const t = sim.time;   // 模拟时间:暂停时冻结
      ctx.clearRect(0, 0, W, H);
      this.drawSkyAndClouds(ctx, now);

      // 平台上的内容裁剪在平台范围内
      ctx.drawImage(this.staticCanvas, 0, 0);
      ctx.save();
      rr(ctx, M, M, CFG.COLS * T, CFG.ROWS * T, 16);
      ctx.clip();

      drawCore(ctx, sim, now);

      const buildings = Array.from(this.world.buildings.values());
      for (const b of buildings) if (b.type === 'belt') drawBelt(ctx, b, t);
      for (const b of buildings) if (b.type === 'belt') drawBeltItems(ctx, b);
      for (const b of buildings) if (b.type !== 'belt') drawDevice(ctx, b, t);
      ctx.restore();

      drawHighlights(ctx, this.world, view, now);
      drawGhost(ctx, view, now);

      for (const e of sim.enemies) drawEnemy(ctx, e, now);
      for (const a of sim.angels) drawAngel(ctx, a, now);
      drawBeams(ctx, sim);
      drawRings(ctx, sim);
      drawParticles(ctx, sim);
      drawFloats(ctx, sim);
      drawToast(ctx, sim);
    }

    // 天空渐变 + 星点 + 飘动云层
    drawSkyAndClouds(ctx, now) {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#131a3d');
      g.addColorStop(0.45, '#27336b');
      g.addColorStop(0.8, '#4a4f96');
      g.addColorStop(1, '#8b7fbf');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);

      // 右上角圣光
      const rg = ctx.createRadialGradient(W * 0.82, H * 0.06, 10, W * 0.82, H * 0.06, W * 0.5);
      rg.addColorStop(0, 'rgba(255,225,150,0.30)');
      rg.addColorStop(1, 'rgba(255,225,150,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, W, H);

      // 星点
      for (let i = 0; i < 60; i++) {
        const sx = hash01(i, 3, 21) * W;
        const sy = hash01(i, 4, 23) * H * 0.6;
        const tw = 0.35 + 0.35 * Math.sin(now * (1 + hash01(i, 5, 25) * 2) + i);
        ctx.fillStyle = 'rgba(255,248,220,' + tw.toFixed(3) + ')';
        ctx.fillRect(sx, sy, 2, 2);
      }

      // 云层
      for (const c of this.clouds) {
        const cx = ((c.x + now * c.speed) % (W + 500)) - 250;
        ctx.save();
        ctx.globalAlpha = c.alpha;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.ellipse(cx, c.y, c.w, c.h, 0, 0, Math.PI * 2);
        ctx.ellipse(cx - c.w * 0.5, c.y + c.h * 0.3, c.w * 0.55, c.h * 0.7, 0, 0, Math.PI * 2);
        ctx.ellipse(cx + c.w * 0.5, c.y + c.h * 0.25, c.w * 0.5, c.h * 0.65, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  // ============ 工坊核心(2×2 圣殿) ============
  function drawCore(ctx, sim, now) {
    const x0 = px(CFG.CORE.col);
    const y0 = py(CFG.CORE.row);
    const w = CFG.CORE.w * T;
    const h = CFG.CORE.h * T;
    const cx = x0 + w / 2;
    const cy = y0 + h / 2;
    ctx.save();
    // 底座
    rr(ctx, x0 + 3, y0 + 3, w - 6, h - 6, 12);
    const g = ctx.createLinearGradient(0, y0, 0, y0 + h);
    g.addColorStop(0, '#2c2454');
    g.addColorStop(1, '#1a1638');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = sim.coreFlash > 0 ? '#ff8a70' : '#e9c56b';
    ctx.stroke();
    // 中央拱门(发光)
    const pulse = 0.75 + 0.25 * Math.sin(now * 2.2);
    const dg = ctx.createRadialGradient(cx, cy + 6, 4, cx, cy + 6, 36);
    dg.addColorStop(0, 'rgba(255,240,190,' + (0.95 * pulse).toFixed(3) + ')');
    dg.addColorStop(0.55, 'rgba(255,190,90,' + (0.75 * pulse).toFixed(3) + ')');
    dg.addColorStop(1, 'rgba(255,150,60,0)');
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.moveTo(cx - 16, y0 + h - 10);
    ctx.lineTo(cx - 16, cy - 2);
    ctx.arc(cx, cy - 2, 16, Math.PI, 0);
    ctx.lineTo(cx + 16, y0 + h - 10);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#e9c56b';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    // 两侧立柱
    ctx.fillStyle = '#3a3068';
    rr(ctx, x0 + 10, y0 + 18, 10, h - 30, 3);
    ctx.fill();
    rr(ctx, x0 + w - 20, y0 + 18, 10, h - 30, 3);
    ctx.fill();
    // 顶部圣环
    ctx.strokeStyle = '#ffe6a8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(cx, y0 + 13, 13, 5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#fff3c8';
    ctx.beginPath();
    ctx.arc(cx, y0 + 13, 3.2, 0, Math.PI * 2);
    ctx.fill();
    // 受击红闪
    if (sim.coreFlash > 0) {
      ctx.fillStyle = 'rgba(255,80,60,' + (0.4 * sim.coreFlash / 0.25).toFixed(3) + ')';
      rr(ctx, x0 + 3, y0 + 3, w - 6, h - 6, 12);
      ctx.fill();
    }
    // 血条
    const hpRatio = sim.coreHp / CFG.CORE.maxHp;
    ctx.fillStyle = 'rgba(10,10,25,0.7)';
    rr(ctx, x0 + 8, y0 - 11, w - 16, 7, 3.5);
    ctx.fill();
    ctx.fillStyle = hpRatio > 0.5 ? '#ffd257' : hpRatio > 0.25 ? '#ff9a3c' : '#ff5c5c';
    rr(ctx, x0 + 8, y0 - 11, Math.max(2, (w - 16) * hpRatio), 7, 3.5);
    ctx.fill();
    ctx.restore();
  }

  // ============ 传送带(3 级速度,配色随等级变化) ============
  function drawBelt(ctx, b, t) {
    const cx = px(b.x + 0.5);
    const cy = py(b.y + 0.5);
    const tier = b.tier || 1;
    const st = BELT_STYLE[tier - 1] || BELT_STYLE[0];
    const ang = Math.atan2(DIRS[b.dir].y, DIRS[b.dir].x);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    // 底座
    rr(ctx, -T / 2 + 3, -T / 2 + 3, T - 6, T - 6, 7);
    ctx.fillStyle = st.base;
    ctx.fill();
    ctx.strokeStyle = st.edge;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // 流动箭头(用模拟时间驱动,暂停时冻结)
    ctx.save();
    rr(ctx, -T / 2 + 4, -T / 2 + 4, T - 8, T - 8, 6);
    ctx.clip();
    const gap = 16;
    const offset = (t * b.speed * T) % gap;
    ctx.strokeStyle = st.arrow;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let k = 0; k <= 4; k++) {
      const x = -T / 2 - gap + k * gap + offset;
      ctx.beginPath();
      ctx.moveTo(x - 4, -8);
      ctx.lineTo(x + 3, 0);
      ctx.lineTo(x - 4, 8);
      ctx.stroke();
    }
    ctx.restore();
    // 两侧护栏
    ctx.fillStyle = st.rail;
    ctx.fillRect(-T / 2 + 3, -T / 2 + 3, T - 6, 2.5);
    ctx.fillRect(-T / 2 + 3, T / 2 - 5.5, T - 6, 2.5);
    ctx.restore();
    // 左上角的等级刻点(1~3 个)
    ctx.save();
    ctx.fillStyle = st.arrow;
    for (let i = 0; i < tier; i++) {
      ctx.beginPath();
      ctx.arc(px(b.x) + 7 + i * 4.5, py(b.y) + 7, 1.7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawBeltItems(ctx, b) {
    const d = DIRS[b.dir];
    for (const it of b.items) {
      const wx = b.x + 0.5 + d.x * (it.pos - 0.5);
      const wy = b.y + 0.5 + d.y * (it.pos - 0.5);
      drawItem(ctx, it.id, px(wx), py(wy), 11.5);
    }
  }

  // ============ 物品绘制(传送带 / 图标通用) ============
  function drawItem(ctx, id, x, y, r) {
    const item = CFG.ITEMS[id];
    if (!item) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.lineJoin = 'round';
    const ol = 'rgba(28,20,12,0.70)';
    switch (id) {
      case 'holyBlood':
      case 'goldenTear':
      case 'holyOil': {
        // 水滴(圣血 / 黄金泪 / 圣油)
        ctx.beginPath();
        ctx.moveTo(0, -r * 1.15);
        ctx.bezierCurveTo(r * 0.95, -r * 0.2, r * 0.9, r * 0.75, 0, r * 0.95);
        ctx.bezierCurveTo(-r * 0.9, r * 0.75, -r * 0.95, -r * 0.2, 0, -r * 1.15);
        ctx.closePath();
        ctx.fillStyle = item.color;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = ol;
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        ctx.beginPath();
        ctx.ellipse(-r * 0.3, -r * 0.05, r * 0.2, r * 0.32, -0.5, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'lightDust': {
        // 四角星
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const ang = i * Math.PI / 4 - Math.PI / 2;
          const rad = i % 2 === 0 ? r * 1.2 : r * 0.42;
          const qx = Math.cos(ang) * rad;
          const qy = Math.sin(ang) * rad;
          if (i === 0) ctx.moveTo(qx, qy); else ctx.lineTo(qx, qy);
        }
        ctx.closePath();
        ctx.fillStyle = item.color;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = ol;
        ctx.stroke();
        ctx.fillStyle = '#fffbe0';
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.28, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'priestBone': {
        // 骨头
        ctx.rotate(-0.6);
        ctx.fillStyle = item.color;
        ctx.strokeStyle = ol;
        ctx.lineWidth = 1.5;
        rr(ctx, -r * 0.95, -r * 0.22, r * 1.9, r * 0.44, r * 0.2);
        ctx.fill();
        ctx.stroke();
        for (const sx of [-1, 1]) {
          for (const sy of [-1, 1]) {
            ctx.beginPath();
            ctx.arc(sx * r * 0.95, sy * r * 0.3, r * 0.32, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
        }
        break;
      }
      case 'cloudCotton': {
        // 云团
        ctx.fillStyle = item.color;
        ctx.strokeStyle = ol;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(-r * 0.45, r * 0.15, r * 0.5, 0, Math.PI * 2);
        ctx.arc(r * 0.45, r * 0.15, r * 0.5, 0, Math.PI * 2);
        ctx.arc(0, -r * 0.3, r * 0.62, 0, Math.PI * 2);
        ctx.arc(0, r * 0.25, r * 0.55, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        break;
      }
      case 'communionBread': {
        // 圣餐面包
        ctx.fillStyle = item.color;
        ctx.strokeStyle = ol;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 1.05, r * 0.78, -0.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = item.dark;
        ctx.lineWidth = 1.6;
        for (let k = -1; k <= 1; k++) {
          ctx.beginPath();
          ctx.moveTo(k * r * 0.5 - r * 0.2, -r * 0.42);
          ctx.lineTo(k * r * 0.5 + r * 0.15, r * 0.4);
          ctx.stroke();
        }
        break;
      }
      case 'sinAsh': {
        // 罪灰堆
        ctx.fillStyle = item.color;
        ctx.strokeStyle = ol;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(-r, r * 0.7);
        ctx.lineTo(-r * 0.4, -r * 0.5);
        ctx.lineTo(0, -r * 0.1);
        ctx.lineTo(r * 0.45, -r * 0.75);
        ctx.lineTo(r, r * 0.7);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.beginPath();
        ctx.arc(-r * 0.25, -r * 0.05, r * 0.16, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'skeleton': {
        // 骨架:小头骨
        ctx.fillStyle = item.color;
        ctx.strokeStyle = ol;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(0, -r * 0.1, r * 0.85, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        rr(ctx, -r * 0.45, r * 0.35, r * 0.9, r * 0.55, 3);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#3a3226';
        ctx.beginPath();
        ctx.arc(-r * 0.32, -r * 0.12, r * 0.2, 0, Math.PI * 2);
        ctx.arc(r * 0.32, -r * 0.12, r * 0.2, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'wings': {
        // 羽翼
        ctx.fillStyle = item.color;
        ctx.strokeStyle = 'rgba(70,110,160,0.85)';
        ctx.lineWidth = 1.5;
        for (const s of [-1, 1]) {
          ctx.save();
          ctx.scale(s, 1);
          ctx.beginPath();
          ctx.moveTo(r * 0.1, r * 0.5);
          ctx.quadraticCurveTo(r * 1.25, -r * 0.9, r * 1.15, r * 0.15);
          ctx.quadraticCurveTo(r * 0.9, r * 0.55, r * 0.1, r * 0.7);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
        ctx.fillStyle = '#ffd257';
        ctx.beginPath();
        ctx.arc(0, r * 0.45, r * 0.26, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'halo': {
        // 光环
        ctx.shadowColor = '#ffe27a';
        ctx.shadowBlur = 8;
        ctx.strokeStyle = item.color;
        ctx.lineWidth = r * 0.42;
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 0.95, r * 0.72, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(255,255,255,0.8)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 0.95, r * 0.72, 0, Math.PI * 1.1, Math.PI * 1.55);
        ctx.stroke();
        ctx.strokeStyle = ol;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 1.16, r * 0.93, 0, 0, Math.PI * 2);
        ctx.stroke();
        break;
      }
      case 'soulCore': {
        // 灵魂核
        const g = ctx.createRadialGradient(0, 0, 1, 0, 0, r * 1.1);
        g.addColorStop(0, '#e8fdff');
        g.addColorStop(0.45, item.color);
        g.addColorStop(1, item.dark);
        ctx.shadowColor = '#6fe8ff';
        ctx.shadowBlur = 10;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.92, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = ol;
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.beginPath();
        ctx.ellipse(-r * 0.28, -r * 0.3, r * 0.22, r * 0.14, -0.6, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'seraphEye': {
        // 炽眼:白色眼白 + 炽橙虹膜 + 竖瞳
        ctx.shadowColor = '#ff8a4a';
        ctx.shadowBlur = 8;
        ctx.fillStyle = '#fff8ea';
        ctx.strokeStyle = ol;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 1.15, r * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.shadowBlur = 0;
        const eg = ctx.createRadialGradient(0, 0, 1, 0, 0, r * 0.55);
        eg.addColorStop(0, '#ffd27a');
        eg.addColorStop(0.6, '#ff8a4a');
        eg.addColorStop(1, '#a02a10');
        ctx.fillStyle = eg;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.52, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#2a0d08';
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 0.16, r * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.beginPath();
        ctx.arc(-r * 0.18, -r * 0.2, r * 0.1, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'holyArmor': {
        // 圣甲:金色盾形胸甲 + 十字纹
        ctx.fillStyle = item.color;
        ctx.strokeStyle = ol;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, -r * 1.05);
        ctx.lineTo(r * 0.9, -r * 0.7);
        ctx.quadraticCurveTo(r * 0.9, r * 0.55, 0, r * 1.05);
        ctx.quadraticCurveTo(-r * 0.9, r * 0.55, -r * 0.9, -r * 0.7);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#8a5a12';
        ctx.fillRect(-r * 0.14, -r * 0.55, r * 0.28, r * 1.1);
        ctx.fillRect(-r * 0.48, -r * 0.2, r * 0.96, r * 0.28);
        break;
      }
      case 'rune': {
        // 圣印:发光的菱形符文板
        ctx.shadowColor = '#7ef0ff';
        ctx.shadowBlur = 8;
        ctx.fillStyle = '#12303a';
        ctx.strokeStyle = item.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, -r * 1.1);
        ctx.lineTo(r * 0.9, 0);
        ctx.lineTo(0, r * 1.1);
        ctx.lineTo(-r * 0.9, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = '#b8fbff';
        ctx.lineWidth = 1.6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-r * 0.25, -r * 0.4);
        ctx.lineTo(r * 0.22, 0);
        ctx.lineTo(-r * 0.22, r * 0.4);
        ctx.moveTo(r * 0.22, 0);
        ctx.lineTo(r * 0.45, -r * 0.3);
        ctx.stroke();
        break;
      }
      case 'greaterWings': {
        // 炽翼:金边羽翼 + 圣火核
        ctx.shadowColor = '#ffb347';
        ctx.shadowBlur = 6;
        ctx.fillStyle = item.color;
        ctx.strokeStyle = 'rgba(200,120,40,0.95)';
        ctx.lineWidth = 1.5;
        for (const s of [-1, 1]) {
          ctx.save();
          ctx.scale(s, 1);
          ctx.beginPath();
          ctx.moveTo(r * 0.08, r * 0.55);
          ctx.quadraticCurveTo(r * 1.35, -r * 1.0, r * 1.28, r * 0.12);
          ctx.quadraticCurveTo(r * 1.0, r * 0.3, r * 1.05, r * 0.62);
          ctx.quadraticCurveTo(r * 0.55, r * 0.62, r * 0.08, r * 0.78);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#ff9a4a';
        ctx.beginPath();
        ctx.arc(0, r * 0.45, r * 0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffe27a';
        ctx.beginPath();
        ctx.arc(0, r * 0.45, r * 0.14, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'radiance': {
        // 圣辉:十二芒圣辉星
        ctx.shadowColor = '#fff2b0';
        ctx.shadowBlur = 10;
        ctx.fillStyle = item.color;
        ctx.strokeStyle = 'rgba(200,150,40,0.9)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        for (let i = 0; i < 16; i++) {
          const ang = i * Math.PI / 8 - Math.PI / 2;
          const rad = i % 2 === 0 ? r * 1.25 : r * 0.62;
          const qx = Math.cos(ang) * rad;
          const qy = Math.sin(ang) * rad;
          if (i === 0) ctx.moveTo(qx, qy); else ctx.lineTo(qx, qy);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.34, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      default: {
        ctx.fillStyle = item.color;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = ol;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // ============ 设备(采料机 + 加工设备) ============
  function drawDevice(ctx, b, t) {
    if (b.type === 'extractor') drawExtractor(ctx, b, t);
    else drawMachine(ctx, b, t);
  }

  function drawExtractor(ctx, b, t) {
    const cx = px(b.x + 0.5);
    const cy = py(b.y + 0.5);
    const res = b.resource ? CFG.RESOURCES[b.resource] : null;
    const ang = Math.atan2(DIRS[b.dir].y, DIRS[b.dir].x);
    ctx.save();
    ctx.translate(cx, cy);
    // 底盘
    rr(ctx, -T / 2 + 4, -T / 2 + 4, T - 8, T - 8, 8);
    ctx.fillStyle = '#2b2742';
    ctx.fill();
    ctx.strokeStyle = '#e9c56b';
    ctx.lineWidth = 2;
    ctx.stroke();
    // 四角螺栓
    ctx.fillStyle = '#e9c56b';
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(sx * 15, sy * 15, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // 旋转钻头(采料时转动)
    ctx.save();
    if (b.working) ctx.rotate(t * 3.2);
    ctx.fillStyle = res ? res.color : '#888';
    ctx.strokeStyle = 'rgba(20,15,30,0.7)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(4, -4);
      ctx.lineTo(15, -6);
      ctx.lineTo(17, 0);
      ctx.lineTo(15, 6);
      ctx.lineTo(4, 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
    // 中心孔与原料字
    ctx.fillStyle = '#141126';
    ctx.beginPath();
    ctx.arc(0, 0, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = res ? res.color : '#888';
    ctx.lineWidth = 2;
    ctx.stroke();
    if (res) {
      ctx.font = 'bold 12px "KaiTi","STKaiti",serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff6dc';
      ctx.fillText(res.glyph, 0, 1);
    }
    // 输出方向箭头
    ctx.save();
    ctx.rotate(ang);
    ctx.fillStyle = '#ffd257';
    ctx.beginPath();
    ctx.moveTo(T / 2 - 4, 0);
    ctx.lineTo(T / 2 - 12, -5);
    ctx.lineTo(T / 2 - 12, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    // 缓存指示点(右上角)
    for (let i = 0; i < b.def.buffer; i++) {
      ctx.beginPath();
      ctx.arc(12 + i * 6, -17, 2.4, 0, Math.PI * 2);
      ctx.fillStyle = (i < b.buffer.length && res) ? res.color : 'rgba(255,255,255,0.18)';
      ctx.fill();
    }
    ctx.restore();
  }

  function drawMachine(ctx, b, t) {
    const cx = px(b.x + 0.5);
    const cy = py(b.y + 0.5);
    const st = DEVICE_STYLE[b.type] || { base: '#444', inner: '#666', glow: '#fff', glyph: '?' };
    const ang = Math.atan2(DIRS[b.dir].y, DIRS[b.dir].x);
    ctx.save();
    ctx.translate(cx, cy);
    // 阴影
    ctx.fillStyle = 'rgba(20,15,40,0.28)';
    ctx.beginPath();
    ctx.ellipse(2, 15, 19, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    // 底座
    rr(ctx, -T / 2 + 4, -T / 2 + 4, T - 8, T - 8, 9);
    const g = ctx.createLinearGradient(0, -T / 2, 0, T / 2);
    g.addColorStop(0, st.inner);
    g.addColorStop(1, st.base);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = b.working ? st.glow : 'rgba(233,197,107,0.75)';
    ctx.stroke();
    // 工作光晕
    if (b.working) {
      ctx.save();
      ctx.globalAlpha = 0.22 + 0.14 * Math.sin(t * 6);
      ctx.fillStyle = st.glow;
      rr(ctx, -T / 2 + 7, -T / 2 + 7, T - 14, T - 14, 7);
      ctx.fill();
      ctx.restore();
    }
    // 设备专属装饰
    if (b.type === 'furnace') {
      // 炉口火光
      ctx.fillStyle = b.working ? '#ffc65c' : '#5a2a1c';
      ctx.beginPath();
      ctx.arc(0, 5, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(30,15,10,0.6)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      if (b.working) {
        ctx.fillStyle = '#fff1b8';
        ctx.beginPath();
        ctx.arc(0, 5, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (b.type === 'wingMachine') {
      // 小羽翼
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      for (const s of [-1, 1]) {
        ctx.save();
        ctx.scale(s, 1);
        ctx.beginPath();
        ctx.moveTo(0, 9);
        ctx.quadraticCurveTo(12, -8, 15, 5);
        ctx.quadraticCurveTo(6, 11, 0, 11);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    } else if (b.type === 'boneAltar') {
      // 两根祭烛
      ctx.fillStyle = '#f3ecda';
      ctx.fillRect(-13, -14, 4, 11);
      ctx.fillRect(9, -14, 4, 11);
      ctx.fillStyle = '#ffd257';
      ctx.beginPath();
      ctx.arc(-11, -16, 2.2, 0, Math.PI * 2);
      ctx.arc(11, -16, 2.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (b.type === 'eyeInfuser') {
      // 多眼灌注机:眼形轮廓
      ctx.strokeStyle = 'rgba(255,138,212,0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 3, 17, 11, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,138,212,0.85)';
      ctx.beginPath();
      ctx.arc(0, 3, 4.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (b.type === 'armorForge') {
      // 装甲锻造台:盾形金边
      ctx.strokeStyle = 'rgba(255,224,138,0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -17);
      ctx.lineTo(15, -11);
      ctx.quadraticCurveTo(15, 10, 0, 18);
      ctx.quadraticCurveTo(-15, 10, -15, -11);
      ctx.closePath();
      ctx.stroke();
    } else if (b.type === 'runePress') {
      // 符文压印机:旋转的符文方印
      ctx.save();
      ctx.rotate(t * 0.7);
      ctx.strokeStyle = 'rgba(126,240,255,0.9)';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(-14, -14, 28, 28);
      ctx.restore();
    } else if (b.type === 'foundry') {
      // 旋转圣环
      ctx.save();
      ctx.rotate(t * 0.8);
      ctx.strokeStyle = 'rgba(255,226,122,0.85)';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.arc(0, 3, 16, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    // 中央字徽
    ctx.beginPath();
    ctx.arc(0, 3, 11, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(18,14,36,0.74)';
    ctx.fill();
    ctx.strokeStyle = st.glow;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.font = 'bold 14px "KaiTi","STKaiti",serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff6dc';
    ctx.fillText(st.glyph, 0, 4);
    // 输出方向箭头
    ctx.save();
    ctx.rotate(ang);
    ctx.fillStyle = '#ffd257';
    ctx.beginPath();
    ctx.moveTo(T / 2 - 3, 0);
    ctx.lineTo(T / 2 - 10, -4.5);
    ctx.lineTo(T / 2 - 10, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    // 进度条
    if (b.crafting) {
      const r = CFG.RECIPES[b.recipeId];
      const p = Math.min(1, b.progress / r.time);
      ctx.fillStyle = 'rgba(10,10,25,0.75)';
      rr(ctx, -16, T / 2 - 9, 32, 6, 3);
      ctx.fill();
      ctx.fillStyle = st.glow;
      rr(ctx, -16, T / 2 - 9, Math.max(3, 32 * p), 6, 3);
      ctx.fill();
    }
    ctx.restore();
  }

  // ============ 光标 / 选中高亮 ============
  function drawHighlights(ctx, world, view, now) {
    const pulse = 0.55 + 0.35 * Math.sin(now * 5);
    ctx.save();
    if (view.selected) {
      const b = view.selected;
      if (world.getBuilding(b.x, b.y) === b) {
        ctx.strokeStyle = 'rgba(255,214,90,' + pulse.toFixed(3) + ')';
        ctx.lineWidth = 3;
        ctx.shadowColor = '#ffe27a';
        ctx.shadowBlur = 10;
        rr(ctx, px(b.x) + 2, py(b.y) + 2, T - 4, T - 4, 8);
        ctx.stroke();
      }
    }
    if (view.selectedCore) {
      ctx.strokeStyle = 'rgba(255,214,90,' + pulse.toFixed(3) + ')';
      ctx.lineWidth = 3;
      ctx.shadowColor = '#ffe27a';
      ctx.shadowBlur = 10;
      rr(ctx, px(CFG.CORE.col) - 1, py(CFG.CORE.row) - 1, CFG.CORE.w * T + 2, CFG.CORE.h * T + 2, 13);
      ctx.stroke();
    }
    if (!view.tool && view.hover) {
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 2;
      rr(ctx, px(view.hover.x) + 2, py(view.hover.y) + 2, T - 4, T - 4, 8);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ============ 建造预览(幽灵) ============
  function drawGhost(ctx, view, now) {
    if (!view.tool || !view.hover) return;
    const x = view.hover.x;
    const y = view.hover.y;
    const cx = px(x + 0.5);
    const cy = py(y + 0.5);
    const ok = view.canPlace;
    const col = ok ? 'rgba(110,240,150,0.26)' : 'rgba(255,90,90,0.30)';
    const edge = ok ? '#7ef08a' : '#ff6b6b';
    ctx.save();
    ctx.translate(cx, cy);
    ctx.globalAlpha = 0.85;
    rr(ctx, -T / 2 + 4, -T / 2 + 4, T - 8, T - 8, 8);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.strokeStyle = edge;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = 'bold 19px "KaiTi","STKaiti",serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = edge;
    ctx.fillText(view.ghostGlyph || '', 0, 1);
    // 方向箭头
    ctx.rotate(Math.atan2(DIRS[view.dir].y, DIRS[view.dir].x));
    ctx.fillStyle = edge;
    ctx.beginPath();
    ctx.moveTo(T / 2 - 4, 0);
    ctx.lineTo(T / 2 - 13, -6);
    ctx.lineTo(T / 2 - 13, 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // ============ 天使(T1 ~ T5 各有造型;残次品外观异常) ============
  const ANGEL_SCALE = [1.0, 1.12, 1.32, 1.5, 1.8];
  const ANGEL_GLOW = ['255,236,170', '160,220,255', '255,170,90', '200,140,255', '255,246,200'];

  // 通用:一对/多对羽翼(带扇动)
  function drawAngelWings(ctx, flap, pairs, fill, stroke, size) {
    size = size || 1;
    for (let p = 0; p < pairs; p++) {
      const ang = 0.55 + p * 0.4 + flap * (1 - p * 0.15);
      const len = (p === 0 ? 13 : 15 + p * 2) * size;
      for (const s of [-1, 1]) {
        ctx.save();
        ctx.translate(s * 4, -2 + p * 2);
        ctx.rotate(s * ang);
        ctx.fillStyle = fill;
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(s * 4, -len - 3, s * len, -len);
        ctx.quadraticCurveTo(s * (len * 0.7), -len * 0.4, s * (len * 0.82), 2);
        ctx.quadraticCurveTo(s * (len * 0.4), 4, 0, 6);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // 旧版单对翅膀造型(T1 / T2 使用)
  function drawSimpleWings(ctx, flap, fill, stroke, defect) {
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.translate(s * 4, -2);
      // 残次:一侧翅膀诡异地耷拉
      const bad = (defect && s === -1) ? 0.55 : 0;
      ctx.rotate(s * (0.55 + flap + bad));
      ctx.fillStyle = fill;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(s * 4, -16, s * 13, -14);
      ctx.quadraticCurveTo(s * 9, -6, s * 11, 2);
      ctx.quadraticCurveTo(s * 5, 4, 0, 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  // 通用:长袍(残次品带裂纹)
  function drawRobe(ctx, fill, stroke, sash, defect) {
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-6, -4);
    ctx.lineTo(6, -4);
    ctx.lineTo(9, 13);
    ctx.lineTo(-9, 13);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = sash;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-7, 4);
    ctx.lineTo(7, 4);
    ctx.stroke();
    if (defect) {
      ctx.strokeStyle = 'rgba(40,20,60,0.75)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-3, -3);
      ctx.lineTo(1, 3);
      ctx.lineTo(-2, 8);
      ctx.stroke();
    }
  }

  // 通用:头部(残次品眼睛猩红)
  function drawHead(ctx, defect) {
    ctx.fillStyle = defect ? '#d9cfe6' : '#ffe6c4';
    ctx.strokeStyle = 'rgba(120,80,40,0.75)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, -11, 6.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = defect ? '#d6202a' : '#3b2a1c';
    ctx.beginPath();
    ctx.arc(-2.2, -11.4, defect ? 1.4 : 1.1, 0, Math.PI * 2);
    ctx.arc(2.2, -11.4, defect ? 1.4 : 1.1, 0, Math.PI * 2);
    ctx.fill();
  }

  // 通用:光环(残次品为破碎错位的弧)
  function drawHalo(ctx, y, rx, color, defect, glowColor) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.4;
    ctx.shadowColor = glowColor || color;
    ctx.shadowBlur = 8;
    if (defect) {
      ctx.rotate(0.25);
      ctx.beginPath();
      ctx.ellipse(0, y + 1, rx * 0.8, 2.8, 0, 0.2, 2.1);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(2, y - 1, rx * 0.5, 2.6, 0, 3.4, 5.6);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.ellipse(0, y, rx, rx * 0.38, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 通用:光矛(朝目标方向,刚出手时略微前刺)
  function drawSpear(ctx, face, color, thrust, len) {
    ctx.save();
    ctx.rotate(face);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.shadowColor = color;
    ctx.shadowBlur = 6;
    ctx.beginPath();
    ctx.moveTo(4, 0);
    ctx.lineTo(len + thrust, 0);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#fff6d0';
    ctx.beginPath();
    ctx.moveTo(len + thrust + 4, 0);
    ctx.lineTo(len + thrust - 3, -3);
    ctx.lineTo(len + thrust - 3, 3);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // T1 侍天使
  function drawAngelT1(ctx, a, now, defect, flap) {
    const def = a.def;
    drawSimpleWings(ctx, flap, defect ? '#d9cfe6' : '#ffffff', defect ? 'rgba(110,70,140,0.9)' : 'rgba(120,150,200,0.9)', defect);
    drawRobe(ctx, defect ? '#e6dff0' : '#fff7e6', 'rgba(150,120,60,0.85)', defect ? '#8a5aa8' : '#e9b949', defect);
    drawHead(ctx, defect);
    drawHalo(ctx, -20, 8.5, defect ? '#a070c8' : def.accent, defect, '#ffe27a');
    const thrust = a.cd > a.attackInterval - 0.12 ? 4 : 0;
    drawSpear(ctx, a.face, defect ? '#c9a0ff' : '#ffe27a', thrust, 24);
  }

  // T2 守卫天使:蓝白铠甲 + 巨盾
  function drawAngelT2(ctx, a, now, defect, flap) {
    const def = a.def;
    drawSimpleWings(ctx, flap, defect ? '#cfc6e0' : '#eaf4ff', defect ? 'rgba(110,70,140,0.9)' : 'rgba(90,140,200,0.9)', defect);
    // 护肩
    ctx.fillStyle = defect ? '#9a8ab0' : '#9fc4e8';
    ctx.strokeStyle = 'rgba(50,80,120,0.85)';
    ctx.lineWidth = 1.2;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(s * 8, -2, 4.5, 3.6, s * 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    drawRobe(ctx, defect ? '#dcd4ea' : '#e3eefb', 'rgba(70,110,160,0.85)', defect ? '#8a5aa8' : '#5b9fd6', defect);
    // 胸甲与十字纹
    ctx.fillStyle = defect ? '#8f82a8' : '#c9dff5';
    ctx.strokeStyle = 'rgba(50,80,120,0.85)';
    rr(ctx, -5, -3, 10, 9, 2.5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = defect ? '#5a3a70' : '#ffd257';
    ctx.fillRect(-1, -1, 2, 6);
    ctx.fillRect(-3, 1, 6, 2);
    drawHead(ctx, defect);
    // 头盔
    ctx.fillStyle = defect ? '#8f82a8' : '#b9d5ef';
    ctx.strokeStyle = 'rgba(50,80,120,0.85)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, -12, 6.6, Math.PI, 0);
    ctx.lineTo(6.6, -10);
    ctx.lineTo(-6.6, -10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    drawHalo(ctx, -22, 9.5, defect ? '#a070c8' : def.accent, defect, def.accent);
    // 巨盾(朝向敌人一侧)
    ctx.save();
    ctx.rotate(a.face);
    ctx.fillStyle = defect ? '#7d6f9a' : '#7fa6cc';
    ctx.strokeStyle = '#e9c56b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(10, -9);
    ctx.lineTo(16, -6);
    ctx.quadraticCurveTo(17, 6, 11, 11);
    ctx.quadraticCurveTo(6, 6, 7, -6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffd257';
    ctx.fillRect(11, -5, 1.8, 11);
    ctx.fillRect(8.5, -2, 7, 1.8);
    ctx.restore();
    const thrust = a.cd > a.attackInterval - 0.12 ? 4 : 0;
    drawSpear(ctx, a.face, defect ? '#c9a0ff' : '#bfe6ff', thrust, 26);
  }

  // T3 独眼炽天使:两对炽翼 + 巨眼 + 炽焰光环
  function drawAngelT3(ctx, a, now, defect, flap) {
    const def = a.def;
    drawAngelWings(ctx, flap, defect ? 1 : 2, defect ? '#d6cbe4' : '#fff3d8', defect ? 'rgba(110,70,140,0.9)' : 'rgba(210,130,60,0.9)', 1.05);
    drawRobe(ctx, defect ? '#e8d9e2' : '#f7ead2', 'rgba(150,90,40,0.85)', defect ? '#8a5aa8' : '#ff9a4a', defect);
    // 胸口火焰纹
    ctx.fillStyle = 'rgba(255,154,74,0.85)';
    ctx.beginPath();
    ctx.moveTo(0, 6);
    ctx.quadraticCurveTo(4, 10, 0, 13);
    ctx.quadraticCurveTo(-4, 10, 0, 6);
    ctx.fill();
    // 头部被一只巨眼取代
    const eyeG = ctx.createRadialGradient(0, -11, 1, 0, -11, 10);
    eyeG.addColorStop(0, defect ? '#c98bff' : '#ffe9c4');
    eyeG.addColorStop(0.75, defect ? '#7a3fa0' : '#ffd9a0');
    eyeG.addColorStop(1, defect ? '#3a1a55' : '#b05a28');
    ctx.fillStyle = eyeG;
    ctx.strokeStyle = 'rgba(90,40,15,0.9)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(0, -11, 8.6, 7.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = defect ? '#e0c0ff' : '#ff7a2e';
    ctx.beginPath();
    ctx.arc(0, -11, 4.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2a0d08';
    ctx.beginPath();
    ctx.ellipse(0, -11, 1.5, 4.0, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.arc(-1.8, -13.2, 1.0, 0, Math.PI * 2);
    ctx.fill();
    // 炽焰光环
    drawHalo(ctx, -22, 10.5, defect ? '#a070c8' : def.accent, defect, def.accent);
    if (!defect) {
      ctx.fillStyle = 'rgba(255,200,110,0.85)';
      for (let i = -2; i <= 2; i++) {
        const fx = i * 4.2;
        const fh = 3.5 + Math.sin(now * 9 + i * 1.7 + a.id) * 1.5;
        ctx.beginPath();
        ctx.moveTo(fx - 1.6, -22);
        ctx.quadraticCurveTo(fx, -22 - fh, fx + 1.6, -22);
        ctx.fill();
      }
    }
    const thrust = a.cd > a.attackInterval - 0.12 ? 5 : 0;
    drawSpear(ctx, a.face, defect ? '#c9a0ff' : '#ff9a4a', thrust, 27);
  }

  // T4 多眼炽天使:三对紫翼 + 环绕的多只眼睛 + 三支光矛
  function drawAngelT4(ctx, a, now, defect, flap) {
    const def = a.def;
    drawAngelWings(ctx, flap, defect ? 2 : 3, defect ? '#d2c4e2' : '#f1e6ff', defect ? 'rgba(100,60,140,0.9)' : 'rgba(140,90,200,0.9)', 1.1);
    drawRobe(ctx, defect ? '#e4d8ea' : '#efe3fb', 'rgba(110,70,150,0.85)', defect ? '#7a5a8a' : '#c98bff', defect);
    drawHead(ctx, defect);
    // 头部两侧的额外眼
    for (const s of [-1, 1]) {
      ctx.fillStyle = defect ? '#f0e0ff' : '#fff6ea';
      ctx.strokeStyle = 'rgba(90,50,130,0.9)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.ellipse(s * 6.5, -13.5, 2.8, 2.2, s * 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = defect ? '#a02a2a' : '#c98bff';
      ctx.beginPath();
      ctx.arc(s * 6.5, -13.5, 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
    drawHalo(ctx, -22, 10, defect ? '#a070c8' : def.accent, defect, def.accent);
    // 环绕身体的 4 只眼
    for (let k = 0; k < 4; k++) {
      const ang = now * 1.4 * (defect ? -0.6 : 1) + k * Math.PI / 2 + a.id;
      const ox = Math.cos(ang) * 15;
      const oy = Math.sin(ang) * 9 + 1;
      ctx.fillStyle = defect ? '#e2d2f2' : '#f6ecff';
      ctx.strokeStyle = 'rgba(110,70,160,0.9)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.ellipse(ox, oy, 3.4, 2.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = defect ? '#c0202a' : '#8a4ae0';
      ctx.beginPath();
      ctx.arc(ox, oy, 1.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1a0a25';
      ctx.beginPath();
      ctx.arc(ox, oy, 0.6, 0, Math.PI * 2);
      ctx.fill();
    }
    // 三支齐射的紫光矛
    const thrust = a.cd > a.attackInterval - 0.12 ? 4 : 0;
    drawSpear(ctx, a.face - 0.28, defect ? '#c9a0ff' : '#c98bff', thrust, 24);
    drawSpear(ctx, a.face, defect ? '#c9a0ff' : '#d9a8ff', thrust, 27);
    drawSpear(ctx, a.face + 0.28, defect ? '#c9a0ff' : '#c98bff', thrust, 24);
  }

  // T5 梅塔特隆型:梅卡巴星体 + 王冠 + 三对金白巨翼 + 烈焰圣剑
  function drawAngelT5(ctx, a, now, defect, flap) {
    const def = a.def;
    // 梅卡巴星体:两个交叠旋转的正方形
    ctx.save();
    ctx.translate(0, 1);
    ctx.rotate(now * 0.4);
    ctx.strokeStyle = defect ? 'rgba(170,120,220,0.7)' : 'rgba(255,226,122,0.85)';
    ctx.lineWidth = 1.8;
    ctx.shadowColor = '#ffe27a';
    ctx.shadowBlur = 10;
    const R = 21 * 0.7;
    for (let k = 0; k < 2; k++) {
      ctx.rotate(Math.PI / 4);
      ctx.strokeRect(-R, -R, R * 2, R * 2);
    }
    ctx.restore();
    // 三对金白巨翼
    drawAngelWings(ctx, flap, defect ? 2 : 3, defect ? '#ddd0e8' : '#fffbe8', defect ? 'rgba(110,70,140,0.9)' : 'rgba(210,160,60,0.9)', 1.2);
    drawRobe(ctx, defect ? '#e6dcee' : '#fffbe8', 'rgba(170,130,50,0.9)', defect ? '#7a5a8a' : '#ffd257', defect);
    drawHead(ctx, defect);
    // 王冠
    ctx.fillStyle = defect ? '#9a8ab0' : '#ffd257';
    ctx.strokeStyle = 'rgba(120,80,20,0.9)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-5.5, -15);
    ctx.lineTo(-5.5, -20);
    ctx.lineTo(-2.5, -17);
    ctx.lineTo(0, -21);
    ctx.lineTo(2.5, -17);
    ctx.lineTo(5.5, -20);
    ctx.lineTo(5.5, -15);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // 双层光环
    drawHalo(ctx, -24, 11, defect ? '#a070c8' : def.accent, defect, def.accent);
    drawHalo(ctx, -28, 7.5, defect ? '#a070c8' : '#ffe27a', defect, '#ffe27a');
    // 星体四角的小眼睛
    for (let k = 0; k < 4; k++) {
      const ang = now * 0.8 + k * Math.PI / 2;
      const ox = Math.cos(ang) * 13;
      const oy = Math.sin(ang) * 13 - 2;
      ctx.fillStyle = defect ? '#e2d2f2' : '#fff6ea';
      ctx.strokeStyle = 'rgba(150,110,40,0.9)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(ox, oy, 2.8, 2.0, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = defect ? '#c0202a' : '#ffb347';
      ctx.beginPath();
      ctx.arc(ox, oy, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
    const thrust = a.cd > a.attackInterval - 0.12 ? 6 : 0;
    drawSpear(ctx, a.face, defect ? '#c9a0ff' : '#fff2b0', thrust, 32);
  }

  // 探照灯锁定标记(红色旋转准星)
  function drawMarkReticle(ctx, r, now) {
    ctx.save();
    ctx.rotate(now * 1.5);
    ctx.strokeStyle = 'rgba(255,90,90,0.9)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      ctx.beginPath();
      ctx.arc(0, 0, r, -0.32, 0.32);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawAngel(ctx, a, now) {
    const x = px(a.x);
    const y = py(a.y);
    const def = a.def;
    const tier = def.tier || 1;
    const scale = ANGEL_SCALE[tier - 1] || 1;
    const defect = a.defect;
    // 残次品:身体不断轻微抽搐抖动
    const jx = defect ? Math.sin(now * 17 + a.defectSeed * 40) * 1.8 : 0;
    const jy = defect ? Math.cos(now * 13 + a.defectSeed * 23) * 1.3 : 0;
    ctx.save();
    ctx.translate(x + jx, y + jy);
    // 阴影
    ctx.fillStyle = 'rgba(10,10,30,0.28)';
    ctx.beginPath();
    ctx.ellipse(0, 16 * scale, 12 * scale, 4 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    // 圣光光晕(残次品为诡异的紫色)
    const rgb = defect ? '160,110,200' : ANGEL_GLOW[tier - 1];
    const gr = (22 + tier * 5) * scale;
    const glow = ctx.createRadialGradient(0, -4, 2, 0, -4, gr);
    glow.addColorStop(0, 'rgba(' + rgb + ',0.48)');
    glow.addColorStop(1, 'rgba(' + rgb + ',0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, -4, gr, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.scale(scale, scale);
    const flap = Math.sin(now * 7 + a.id * 1.7) * 0.22;
    if (tier === 1) drawAngelT1(ctx, a, now, defect, flap);
    else if (tier === 2) drawAngelT2(ctx, a, now, defect, flap);
    else if (tier === 3) drawAngelT3(ctx, a, now, defect, flap);
    else if (tier === 4) drawAngelT4(ctx, a, now, defect, flap);
    else drawAngelT5(ctx, a, now, defect, flap);
    // 受击闪白
    if (a.flash > 0) {
      ctx.fillStyle = 'rgba(255,255,255,' + Math.min(0.7, a.flash / 0.12 * 0.7).toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(0, -2, 16, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 血条(残次品为紫色)
    if (a.hp < a.maxHp || defect) {
      drawHpBar(ctx, 0, -30 * scale, 26 * scale, a.hp / a.maxHp, defect ? '#c98bff' : '#7ef08a');
    }
    // 探照灯锁定标记
    if (a.marked) drawMarkReticle(ctx, 13 * scale + 9, now);
    ctx.restore();
  }

  // ============ 敌人(步兵 / 坦克 / 防空炮 / 雷达站 / 探照灯 / P-51 / 轰炸机) ============
  const ENEMY_UI = {
    infantry: { hpW: 24, hpY: -22, flashR: 12 },
    tank: { hpW: 44, hpY: -27, flashR: 22 },
    aaGun: { hpW: 40, hpY: -26, flashR: 20 },
    p51: { hpW: 36, hpY: -20, flashR: 19 },
    radar: { hpW: 44, hpY: -31, flashR: 22 },
    searchlight: { hpW: 28, hpY: -27, flashR: 16 },
    bomber: { hpW: 52, hpY: -26, flashR: 26 },
  };

  function drawTank(ctx, e) {
    ctx.fillStyle = 'rgba(10,10,30,0.3)';
    ctx.beginPath();
    ctx.ellipse(0, 14, 22, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.rotate(e.face);
    // 履带
    ctx.fillStyle = '#23261c';
    rr(ctx, -21, -14, 42, 8, 3);
    ctx.fill();
    rr(ctx, -21, 6, 42, 8, 3);
    ctx.fill();
    // 车体
    const g = ctx.createLinearGradient(0, -12, 0, 12);
    g.addColorStop(0, '#6a7a45');
    g.addColorStop(1, '#48542c');
    ctx.fillStyle = g;
    ctx.strokeStyle = 'rgba(20,25,10,0.85)';
    ctx.lineWidth = 1.5;
    rr(ctx, -19, -10, 38, 20, 4);
    ctx.fill();
    ctx.stroke();
    // 炮塔
    ctx.fillStyle = '#5c6b3c';
    ctx.beginPath();
    ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // 炮管
    ctx.fillStyle = '#2f3620';
    ctx.fillRect(4, -2.6, 25, 5.2);
    ctx.strokeRect(4, -2.6, 25, 5.2);
    ctx.restore();
  }

  function drawInfantry(ctx, e) {
    ctx.fillStyle = 'rgba(10,10,30,0.3)';
    ctx.beginPath();
    ctx.ellipse(0, 12, 9, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();
    // 身体
    ctx.fillStyle = '#4d5a32';
    ctx.strokeStyle = 'rgba(20,25,10,0.85)';
    ctx.lineWidth = 1.3;
    rr(ctx, -5.5, -4, 11, 15, 3);
    ctx.fill();
    ctx.stroke();
    // 头盔
    ctx.fillStyle = '#6b7b47';
    ctx.beginPath();
    ctx.arc(0, -9, 6.3, Math.PI, 0);
    ctx.lineTo(6.3, -7.5);
    ctx.lineTo(-6.3, -7.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#d9b99a';
    ctx.beginPath();
    ctx.arc(0, -5.5, 3.6, 0, Math.PI);
    ctx.fill();
    // 步枪
    ctx.save();
    ctx.rotate(e.face);
    ctx.strokeStyle = '#2a2218';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(2, -1);
    ctx.lineTo(17, -1);
    ctx.stroke();
    ctx.restore();
  }

  // 防空炮:四轮炮座 + 双联高射炮管
  function drawAaGun(ctx, e) {
    ctx.fillStyle = 'rgba(10,10,30,0.3)';
    ctx.beginPath();
    ctx.ellipse(0, 13, 20, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#4f5a35';
    ctx.strokeStyle = 'rgba(20,25,10,0.85)';
    ctx.lineWidth = 1.5;
    rr(ctx, -16, -6, 32, 16, 4);
    ctx.fill();
    ctx.stroke();
    // 轮子
    ctx.fillStyle = '#23261c';
    ctx.beginPath();
    ctx.arc(-11, 11, 5, 0, Math.PI * 2);
    ctx.arc(11, 11, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#5c6b3c';
    ctx.beginPath();
    ctx.arc(-11, 11, 2, 0, Math.PI * 2);
    ctx.arc(11, 11, 2, 0, Math.PI * 2);
    ctx.fill();
    // 炮盾与双联炮管
    ctx.save();
    ctx.rotate(e.face);
    ctx.fillStyle = '#6a7a45';
    ctx.strokeStyle = 'rgba(20,25,10,0.85)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#2f3620';
    ctx.fillRect(4, -4.2, 26, 3);
    ctx.fillRect(4, 1.2, 26, 3);
    ctx.fillRect(27, -5, 4, 4.6);
    ctx.fillRect(27, 0.4, 4, 4.6);
    ctx.restore();
  }

  // 雷达站:车体 + 旋转抛物面天线 + 增益范围圈
  function drawRadar(ctx, e, now) {
    // 增益范围圈
    const R = e.def.auraRadius * T;
    ctx.save();
    ctx.rotate(now * 0.5);
    ctx.strokeStyle = 'rgba(255,110,110,' + (0.16 + 0.08 * Math.sin(now * 3)).toFixed(3) + ')';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 10]);
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    // 车体
    ctx.fillStyle = 'rgba(10,10,30,0.3)';
    ctx.beginPath();
    ctx.ellipse(0, 13, 20, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3f5244';
    ctx.strokeStyle = 'rgba(15,25,15,0.85)';
    ctx.lineWidth = 1.5;
    rr(ctx, -17, -2, 34, 15, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#55695a';
    rr(ctx, -17, -8, 12, 10, 3);
    ctx.fill();
    ctx.stroke();
    // 旋转雷达碟
    ctx.save();
    ctx.translate(2, -8);
    ctx.rotate(now * 2.2 + e.id);
    ctx.fillStyle = '#cfd8d0';
    ctx.strokeStyle = 'rgba(40,60,45,0.9)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(0, 0, 13, 5.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#55695a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, 7);
    ctx.stroke();
    ctx.restore();
    // 顶部红灯
    ctx.fillStyle = Math.sin(now * 6 + e.id) > 0 ? '#ff5c5c' : '#7a2828';
    ctx.beginPath();
    ctx.arc(10, -17, 2.6, 0, Math.PI * 2);
    ctx.fill();
  }

  // 探照灯:三脚架 + 扫动的光锥
  function drawSearchlight(ctx, e, now) {
    const R = e.def.markRadius * T;
    const sweep = now * 1.1 + e.id * 1.3;
    ctx.save();
    ctx.rotate(sweep);
    const g = ctx.createLinearGradient(0, 0, R, 0);
    g.addColorStop(0, 'rgba(255,246,200,0.34)');
    g.addColorStop(1, 'rgba(255,246,200,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, R, -0.2, 0.2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    // 三脚架
    ctx.fillStyle = 'rgba(10,10,30,0.3)';
    ctx.beginPath();
    ctx.ellipse(0, 12, 12, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3c404a';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 2);
    ctx.lineTo(-8, 12);
    ctx.moveTo(0, 2);
    ctx.lineTo(8, 12);
    ctx.moveTo(0, 2);
    ctx.lineTo(0, 13);
    ctx.stroke();
    // 灯体
    ctx.fillStyle = '#7d8494';
    ctx.strokeStyle = 'rgba(20,22,30,0.9)';
    ctx.lineWidth = 1.4;
    rr(ctx, -8, -8, 16, 12, 4);
    ctx.fill();
    ctx.stroke();
    // 灯面与闪烁
    ctx.save();
    ctx.rotate(e.face);
    const flick = 0.75 + 0.25 * Math.sin(now * 12 + e.id);
    ctx.fillStyle = 'rgba(255,246,200,' + flick.toFixed(3) + ')';
    ctx.shadowColor = '#fff6c8';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.ellipse(8, -2, 4.2, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // P-51 战斗机
  function drawP51(ctx, e, now) {
    ctx.save();
    ctx.rotate(e.face);
    // 机翼
    ctx.fillStyle = '#7f8ea3';
    ctx.strokeStyle = 'rgba(25,32,45,0.9)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(-2, -2);
    ctx.lineTo(2, -20);
    ctx.lineTo(8, -20);
    ctx.lineTo(8, -2);
    ctx.lineTo(8, 2);
    ctx.lineTo(8, 20);
    ctx.lineTo(2, 20);
    ctx.lineTo(-2, 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // 机身
    ctx.fillStyle = '#aab8cb';
    ctx.beginPath();
    ctx.ellipse(0, 0, 17, 5.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // 尾翼
    ctx.fillStyle = '#8a9ab0';
    ctx.beginPath();
    ctx.moveTo(-12, -2);
    ctx.lineTo(-17, -9);
    ctx.lineTo(-10, -2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // 座舱
    ctx.fillStyle = '#6fc8e8';
    ctx.strokeStyle = 'rgba(25,32,45,0.8)';
    ctx.beginPath();
    ctx.ellipse(2, 0, 5, 2.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // 螺旋桨
    ctx.strokeStyle = 'rgba(40,45,55,0.85)';
    ctx.lineWidth = 2.2;
    const pr = 9 + Math.sin(now * 40 + e.id) * 2;
    ctx.beginPath();
    ctx.moveTo(17, -pr);
    ctx.lineTo(17, pr);
    ctx.stroke();
    ctx.fillStyle = '#3a4250';
    ctx.beginPath();
    ctx.arc(17, 0, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 轰炸机
  function drawBomber(ctx, e, now) {
    ctx.save();
    ctx.rotate(e.face);
    // 机翼
    ctx.fillStyle = '#4d596b';
    ctx.strokeStyle = 'rgba(15,20,30,0.9)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-6, -3);
    ctx.lineTo(-1, -30);
    ctx.lineTo(9, -30);
    ctx.lineTo(9, -3);
    ctx.lineTo(9, 3);
    ctx.lineTo(9, 30);
    ctx.lineTo(-1, 30);
    ctx.lineTo(-6, 3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // 发动机舱
    ctx.fillStyle = '#3d4757';
    rr(ctx, -8, -15, 16, 6, 3);
    ctx.fill();
    ctx.stroke();
    rr(ctx, -8, 9, 16, 6, 3);
    ctx.fill();
    ctx.stroke();
    // 螺旋桨
    ctx.strokeStyle = 'rgba(35,40,50,0.85)';
    ctx.lineWidth = 2;
    const pr = 6 + Math.sin(now * 36 + e.id) * 1.5;
    ctx.beginPath();
    ctx.moveTo(8, -12 - pr);
    ctx.lineTo(8, -12 + pr);
    ctx.moveTo(8, 12 - pr);
    ctx.lineTo(8, 12 + pr);
    ctx.stroke();
    // 机身
    ctx.fillStyle = '#5e6a7a';
    ctx.beginPath();
    ctx.ellipse(0, 0, 25, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // 尾翼
    ctx.fillStyle = '#4d596b';
    ctx.beginPath();
    ctx.moveTo(-18, -3);
    ctx.lineTo(-25, -13);
    ctx.lineTo(-14, -3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-18, 3);
    ctx.lineTo(-25, 13);
    ctx.lineTo(-14, 3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // 座舱与机徽
    ctx.fillStyle = '#6fc8e8';
    ctx.beginPath();
    ctx.ellipse(12, 0, 6, 3.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#d64040';
    ctx.beginPath();
    ctx.arc(-4, 0, 3, 0, Math.PI * 2);
    ctx.fill();
    // 机腹炸弹
    ctx.fillStyle = '#2e3642';
    ctx.beginPath();
    ctx.ellipse(4, -6, 5, 2.2, 0, 0, Math.PI * 2);
    ctx.ellipse(4, 6, 5, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawEnemy(ctx, e, now) {
    const flying = !!e.def.flying;
    const gx = px(e.x);
    const gy = py(e.y);
    ctx.save();
    // 飞行单位:地面投影
    if (flying) {
      ctx.fillStyle = 'rgba(10,10,30,0.22)';
      ctx.beginPath();
      ctx.ellipse(gx, gy + 20, 20, 6, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.translate(gx, gy - (flying ? 10 : 0));

    if (e.type === 'tank') drawTank(ctx, e);
    else if (e.type === 'infantry') drawInfantry(ctx, e);
    else if (e.type === 'aaGun') drawAaGun(ctx, e);
    else if (e.type === 'radar') drawRadar(ctx, e, now);
    else if (e.type === 'searchlight') drawSearchlight(ctx, e, now);
    else if (e.type === 'p51') drawP51(ctx, e, now);
    else if (e.type === 'bomber') drawBomber(ctx, e, now);

    const ui = ENEMY_UI[e.type] || ENEMY_UI.infantry;
    // 受击闪白
    if (e.flash > 0) {
      ctx.fillStyle = 'rgba(255,255,255,' + Math.min(0.75, e.flash / 0.12 * 0.75).toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(0, 0, ui.flashR, 0, Math.PI * 2);
      ctx.fill();
    }
    // 雷达增益标记(红色虚线圈)
    if (e.buffed && e.type !== 'radar') {
      ctx.strokeStyle = 'rgba(255,90,90,0.6)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(0, 0, ui.flashR + 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    drawHpBar(ctx, 0, ui.hpY, ui.hpW, e.hp / e.maxHp, '#ff6b6b');
    ctx.restore();
  }

  // ============ 特效 ============
  function drawBeams(ctx, sim) {
    for (const b of sim.beams) {
      const a = b.ttl / b.maxTtl;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.strokeStyle = b.color;
      ctx.lineWidth = b.width * (0.5 + 0.5 * a);
      ctx.lineCap = 'round';
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.moveTo(px(b.x1), py(b.y1));
      ctx.lineTo(px(b.x2), py(b.y2));
      ctx.stroke();
      ctx.restore();
    }
  }

  // 扩散圆环(溅射 / 轰炸)
  function drawRings(ctx, sim) {
    for (const r of sim.rings) {
      const a = Math.max(0, r.ttl / r.maxTtl);
      const prog = 1 - a;
      ctx.save();
      ctx.globalAlpha = a * 0.85;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(px(r.x), py(r.y), Math.max(4, r.radius * T * (0.35 + 0.75 * prog)), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawParticles(ctx, sim) {
    for (const p of sim.particles) {
      const a = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(px(p.x), py(p.y), p.size * (0.4 + 0.6 * a), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawFloats(ctx, sim) {
    ctx.save();
    ctx.font = 'bold 14px "Microsoft YaHei","PingFang SC",sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const f of sim.floatTexts) {
      ctx.globalAlpha = Math.min(1, f.life / 0.4);
      const fx = px(f.x);
      const fy = py(f.y);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(15,12,30,0.85)';
      ctx.strokeText(f.text, fx, fy);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, fx, fy);
    }
    ctx.restore();
  }

  function drawToast(ctx, sim) {
    if (!sim.msg) return;
    ctx.save();
    ctx.font = 'bold 20px "KaiTi","STKaiti","Songti SC",serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(sim.msg).width + 48;
    ctx.globalAlpha = Math.min(1, sim.msgTimer / 0.4);
    rr(ctx, W / 2 - tw / 2, 16, tw, 38, 19);
    ctx.fillStyle = 'rgba(18,14,40,0.84)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(242,201,107,0.85)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#ffe6a8';
    ctx.fillText(sim.msg, W / 2, 36);
    ctx.restore();
  }

  G.Renderer = Renderer;
  G.RENDER_INFO = { M: M, W: W, H: H };
})(typeof window !== 'undefined' ? window : globalThis);
