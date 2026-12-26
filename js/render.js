// js/render.js
// Canvas 2D 渲染(视觉优化版):深蓝紫星空 + 云海、半透明浮空平台、发光蓝网格、
// SVG 轮廓图标建筑、运行状态指示、流光传送带、粒子发光与剪影敌人
// 说明:本文件只负责绘制,不改动任何游戏逻辑与数值。
(function (G) {
  'use strict';
  const CFG = G.CONFIG;
  const T = CFG.TILE;
  const M = CFG.MARGIN;
  const W = CFG.COLS * T + M * 2;
  const H = CFG.ROWS * T + M * 2;
  const DIRS = CFG.DIRS;

  // 各建筑的深色玻璃底座配色(颜色区分类型)
  const DEVICE_STYLE = {
    extractor:   { base: '#231a10', inner: '#3b2c16', glow: '#ffb84d' },
    furnace:     { base: '#2a1220', inner: '#4a1a2c', glow: '#ff6a3d' },
    wingMachine: { base: '#101f3d', inner: '#1a335c', glow: '#a8d8ff' },
    boneAltar:   { base: '#1c1b2e', inner: '#2d2b47', glow: '#e9e3d0' },
    eyeInfuser:  { base: '#2c1234', inner: '#471b52', glow: '#ff7fd0' },
    armorForge:  { base: '#2c2010', inner: '#493518', glow: '#f0b45a' },
    runePress:   { base: '#141743', inner: '#242a66', glow: '#9d8bff' },
    foundry:     { base: '#1a1140', inner: '#2e1f63', glow: '#ffe27a' },
    recycle:     { base: '#12281c', inner: '#1e4230', glow: '#8ef0a0' },
  };

  // 三级传送带的配色:青 → 蓝紫 → 金
  const BELT_STYLE = [
    { base: '#0f1434', edge: 'rgba(95,216,255,0.45)', rail: 'rgba(95,216,255,0.55)', arrow: '#5fd8ff' },
    { base: '#111a44', edge: 'rgba(150,160,255,0.60)', rail: 'rgba(150,160,255,0.70)', arrow: '#a4b4ff' },
    { base: '#2a1440', edge: 'rgba(255,190,90,0.65)', rail: 'rgba(255,190,90,0.75)', arrow: '#ffbe5a' },
  ];

  // ---------- 原料图片素材(assets/resource_*.png):矿点优先显示图片,缺失或加载失败时回退为原料字 ----------
  const RESOURCE_SPRITES = {
    holyBlood: 'resource_holyBlood.png',
    lightDust: 'resource_lightDust.png',
    priestBone: 'resource_priestBone.png',
    cloudCotton: 'resource_cloudCotton.png',
    goldenTear: 'resource_goldenTear.png',
    holyOil: 'resource_holyOil.png',
    communionBread: 'resource_communionBread.png',
    sinAsh: 'resource_sinAsh.png',
  };
  const SPRITE_CROP = 0.84;   // 素材底部有水印条,绘制时保留上方 84%
  const SPRITE_CACHE = {};

  function getSprite(file) {
    if (!file) return null;
    let e = SPRITE_CACHE[file];
    if (!e) {
      e = { img: new Image(), status: 'loading' };
      e.img.onload = function () { e.status = (e.img.naturalWidth > 0) ? 'loaded' : 'error'; };
      e.img.onerror = function () { e.status = 'error'; };
      e.img.src = 'assets/' + file;
      SPRITE_CACHE[file] = e;
    }
    return e.status === 'loaded' ? e.img : null;
  }

  function countLoadedSprites() {
    let n = 0;
    for (const k in SPRITE_CACHE) if (SPRITE_CACHE[k].status === 'loaded') n++;
    return n;
  }

  // 以 (cx, cy) 为圆心、r 为半径,圆形裁剪绘制原料图片(裁掉底部水印,取中间方形)
  function drawResourcePhoto(c, img, cx, cy, r) {
    const sw = img.naturalWidth || 64;
    const sh = (img.naturalHeight || 64) * SPRITE_CROP;
    const side = Math.min(sw, sh);
    const sx = (sw - side) / 2;
    const sy = (sh - side) / 2;
    c.save();
    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.clip();
    c.drawImage(img, sx, sy, side, side, cx - r, cy - r, r * 2, r * 2);
    c.restore();
  }

  // ============ 通用工具 ============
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

  // 稳定哈希 → 0..1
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
    ctx.fillStyle = 'rgba(4,6,20,0.82)';
    rr(ctx, cx - w / 2, y, w, 5, 2.5);
    ctx.fill();
    ctx.fillStyle = color;
    rr(ctx, cx - w / 2, y, Math.max(2, w * ratio), 5, 2.5);
    ctx.fill();
  }

  // ============ SVG 轮廓图标(与 js/icons.js 共用路径) ============
  const ICON_CACHE = {};
  function iconPath(d) {
    if (!ICON_CACHE[d]) ICON_CACHE[d] = new Path2D(d);
    return ICON_CACHE[d];
  }

  // 在像素坐标 (cx, cy) 处绘制 24×24 网格图标,size 为像素边长
  function drawIcon(ctx, type, cx, cy, size, color, opts) {
    const ic = G.GAME_ICONS && G.GAME_ICONS[type];
    if (!ic) return;
    opts = opts || {};
    const s = size / 24;
    const cutCol = opts.cut || 'rgba(7,9,26,0.82)';
    ctx.save();
    ctx.translate(cx - size / 2, cy - size / 2);
    ctx.scale(s, s);
    if (opts.glow) {
      ctx.shadowColor = color;
      ctx.shadowBlur = opts.glow;
    }
    ctx.fillStyle = color;
    for (const d of ic.fills) ctx.fill(iconPath(d), 'evenodd');
    ctx.shadowBlur = 0;
    for (const ln of (ic.lines || [])) {
      ctx.strokeStyle = ln.cut ? cutCol : color;
      ctx.lineWidth = ln.w;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke(iconPath(ln.d));
    }
    ctx.fillStyle = color;
    for (const c of (ic.circles || [])) {
      ctx.beginPath();
      ctx.arc(c[0], c[1], c[2], 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 图标色(单一来源:js/icons.js)
  function iconColor(type) {
    return (G.ICON_COLORS && G.ICON_COLORS[type]) || '#ffe27a';
  }

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.staticCanvas = document.createElement('canvas');
      this.staticCanvas.width = W;
      this.staticCanvas.height = H;
      this.world = null;

      // 星空:星星(闪烁)
      this.stars = [];
      for (let i = 0; i < 150; i++) {
        this.stars.push({
          x: hash01(i, 1, 41) * W,
          y: hash01(i, 2, 43) * H,
          r: 0.5 + hash01(i, 3, 47) * 1.4,
          alpha: 0.5 + hash01(i, 4, 49) * 0.5,
          speed: 0.8 + hash01(i, 5, 51) * 2.2,
          phase: hash01(i, 6, 53) * Math.PI * 2,
          color: i % 5 === 0 ? '#ffe9b8' : (i % 3 === 0 ? '#bcd4ff' : '#ffffff'),
        });
      }
      // 星云
      this.nebulas = [
        { x: W * 0.18, y: H * 0.22, r: 360, color: 'rgba(96,80,255,0.20)' },
        { x: W * 0.82, y: H * 0.16, r: 320, color: 'rgba(255,150,220,0.10)' },
        { x: W * 0.55, y: H * 0.85, r: 420, color: 'rgba(70,140,255,0.16)' },
        { x: W * 0.90, y: H * 0.70, r: 300, color: 'rgba(255,200,120,0.08)' },
      ];
      // 背景云海
      this.clouds = [];
      for (let i = 0; i < 20; i++) {
        this.clouds.push({
          x: hash01(i, 1, 7) * (W + 500) - 250,
          y: 30 + hash01(i, 2, 9) * (H - 60),
          w: 110 + hash01(i, 3, 11) * 240,
          h: 30 + hash01(i, 4, 13) * 48,
          speed: 4 + hash01(i, 5, 17) * 10,
          alpha: 0.05 + hash01(i, 6, 19) * 0.09,
          tint: i % 3 === 0 ? '#c9d4ff' : (i % 3 === 1 ? '#b7a8ff' : '#d8c6ff'),
        });
      }
      // 渲染侧粒子(完工闪光、炉火余烬、圣光微粒)
      this.fx = [];
      this.producedSeen = {};
      this.lastNow = 0;
      // 预加载原料图片素材(加载完成后下一帧自动重建静态层,矿点从文字切换为图片)
      for (const id in RESOURCE_SPRITES) getSprite(RESOURCE_SPRITES[id]);
      this.resLoadedCount = -1;
    }

    setWorld(world) {
      this.world = world;
      this.fx = [];
      this.producedSeen = {};
      this.buildStatic();
    }

    // ---------- 静态图层:云托、半透明平台、格纹、发光网格、矿点 ----------
    buildStatic() {
      const c = this.staticCanvas.getContext('2d');
      const world = this.world;
      c.clearRect(0, 0, W, H);
      const PW = CFG.COLS * T;
      const PH = CFG.ROWS * T;

      // 底部云海托座
      c.save();
      for (let i = 0; i < 16; i++) {
        const cx = M - 20 + (i + 0.5) * (PW + 40) / 16 + (hash01(i, 1, 31) - 0.5) * 44;
        const cy = M + PH + 6 + hash01(i, 2, 33) * 16;
        const rx = 80 + hash01(i, 3, 35) * 80;
        const ry = 18 + hash01(i, 4, 37) * 14;
        c.fillStyle = i % 2 === 0 ? 'rgba(150,170,255,0.38)' : 'rgba(120,110,230,0.32)';
        c.beginPath();
        c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        c.fill();
      }
      c.restore();

      // 平台阴影
      c.fillStyle = 'rgba(0,0,10,0.55)';
      rr(c, M + 10, M + 14, PW, PH, 20);
      c.fill();

      // 半透明星空玻璃平台(深蓝紫,透出背后的星云与星光)
      const grad = c.createLinearGradient(0, M, 0, M + PH);
      grad.addColorStop(0, 'rgba(16,20,64,0.72)');
      grad.addColorStop(0.5, 'rgba(24,20,74,0.64)');
      grad.addColorStop(1, 'rgba(34,22,84,0.70)');
      rr(c, M, M, PW, PH, 18);
      c.fillStyle = grad;
      c.fill();

      c.save();
      rr(c, M, M, PW, PH, 18);
      c.clip();

      // 轻微的格纹深浅(取代米色棋盘格)
      for (let y = 0; y < CFG.ROWS; y++) {
        for (let x = 0; x < CFG.COLS; x++) {
          if ((x + y) % 2 === 0) {
            c.fillStyle = 'rgba(130,150,255,0.045)';
            c.fillRect(M + x * T, M + y * T, T, T);
          }
        }
      }

      // 中央星云柔光
      const rg = c.createRadialGradient(W * 0.5, H * 0.48, 60, W * 0.5, H * 0.48, W * 0.6);
      rg.addColorStop(0, 'rgba(140,110,255,0.16)');
      rg.addColorStop(0.55, 'rgba(255,210,140,0.05)');
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = rg;
      c.fillRect(M, M, PW, PH);

      // 敌人通道:暗红虚线
      for (const lane of CFG.LANES) {
        c.save();
        c.strokeStyle = 'rgba(255,90,120,0.20)';
        c.lineWidth = 2;
        c.setLineDash([10, 12]);
        c.beginPath();
        c.moveTo(M + PW - 4, M + lane * T + T / 2);
        c.lineTo(M + 7 * T, M + lane * T + T / 2);
        c.stroke();
        c.restore();
      }

      // 发光蓝网格线:宽而淡的光晕 + 细亮的线芯
      for (let x = 1; x < CFG.COLS; x++) {
        const gx = M + x * T + 0.5;
        c.strokeStyle = 'rgba(80,140,255,0.08)';
        c.lineWidth = 5;
        c.beginPath(); c.moveTo(gx, M); c.lineTo(gx, M + PH); c.stroke();
        c.strokeStyle = 'rgba(130,180,255,0.30)';
        c.lineWidth = 1;
        c.beginPath(); c.moveTo(gx, M); c.lineTo(gx, M + PH); c.stroke();
      }
      for (let y = 1; y < CFG.ROWS; y++) {
        const gy = M + y * T + 0.5;
        c.strokeStyle = 'rgba(80,140,255,0.08)';
        c.lineWidth = 5;
        c.beginPath(); c.moveTo(M, gy); c.lineTo(M + PW, gy); c.stroke();
        c.strokeStyle = 'rgba(130,180,255,0.30)';
        c.lineWidth = 1;
        c.beginPath(); c.moveTo(M, gy); c.lineTo(M + PW, gy); c.stroke();
      }

      // 地形障碍「圣域岩柱」:成块岩柱(不可建造 / 不可通行),按块整体绘制
      for (const cl of world.obstacleClusters) {
        let x0 = px(cl[0].x), y0 = py(cl[0].y), x1 = x0, y1 = y0;
        for (const cell of cl) {
          x0 = Math.min(x0, px(cell.x));
          y0 = Math.min(y0, py(cell.y));
          x1 = Math.max(x1, px(cell.x + 1));
          y1 = Math.max(y1, py(cell.y + 1));
        }
        // 岩柱底块 + 紫色光晕描边
        c.save();
        c.shadowColor = '#9a7dff';
        c.shadowBlur = 14;
        rr(c, x0 + 1.5, y0 + 1.5, x1 - x0 - 3, y1 - y0 - 3, 9);
        const og = c.createLinearGradient(0, y0, 0, y1);
        og.addColorStop(0, '#3b3062');
        og.addColorStop(0.5, '#241d46');
        og.addColorStop(1, '#120e2a');
        c.fillStyle = og;
        c.fill();
        c.restore();
        // 描边 + 裂纹 + 岩晶
        c.save();
        c.strokeStyle = 'rgba(190,160,255,0.55)';
        c.lineWidth = 2;
        rr(c, x0 + 1.5, y0 + 1.5, x1 - x0 - 3, y1 - y0 - 3, 9);
        c.stroke();
        const w = x1 - x0, h = y1 - y0;
        c.strokeStyle = 'rgba(16,10,38,0.9)';
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(x0 + w * 0.28, y0 + 6);
        c.lineTo(x0 + w * 0.42, y0 + h * 0.55);
        c.lineTo(x0 + w * 0.3, y1 - 6);
        c.stroke();
        c.beginPath();
        c.moveTo(x0 + w * 0.72, y0 + 6);
        c.lineTo(x0 + w * 0.6, y0 + h * 0.5);
        c.lineTo(x0 + w * 0.78, y1 - 6);
        c.stroke();
        for (let i = 0; i < 4; i++) {
          const gx = x0 + 10 + hash01(cl[0].x, cl[0].y, i + 60) * Math.max(4, w - 20);
          const gy = y0 + 10 + hash01(cl[0].x, cl[0].y, i + 70) * Math.max(4, h - 20);
          c.fillStyle = 'rgba(206,178,255,0.85)';
          c.beginPath();
          c.moveTo(gx, gy - 4.2);
          c.lineTo(gx + 3.2, gy);
          c.lineTo(gx, gy + 4.2);
          c.lineTo(gx - 3.2, gy);
          c.closePath();
          c.fill();
        }
        c.restore();
      }

      // 矿点
      for (let y = 0; y < CFG.ROWS; y++) {
        for (let x = 0; x < CFG.COLS; x++) {
          const resId = world.getResource(x, y);
          if (resId) this.drawResourceNode(c, x, y, resId, CFG.RESOURCES[resId]);
        }
      }
      c.restore();

      // 平台外发光描边
      c.save();
      c.shadowColor = '#6f8cff';
      c.shadowBlur = 22;
      rr(c, M, M, PW, PH, 18);
      c.strokeStyle = 'rgba(140,175,255,0.85)';
      c.lineWidth = 2.5;
      c.stroke();
      c.restore();
      rr(c, M + 4, M + 4, PW - 8, PH - 8, 15);
      c.strokeStyle = 'rgba(210,225,255,0.28)';
      c.lineWidth = 1;
      c.stroke();

      // 记录当前已加载的素材数量(变化时 draw() 会重建静态层)
      this.resLoadedCount = countLoadedSprites();
    }

    // 矿点:优先显示原料图片素材;图片缺失或加载失败时回退为「发光晶体盘 + 原料字」
    drawResourceNode(c, x, y, resId, res) {
      const cx = px(x + 0.5);
      const cy = py(y + 0.5);
      const img = getSprite(RESOURCE_SPRITES[resId]);
      c.save();
      if (img) {
        // 外发光
        const g = c.createRadialGradient(cx, cy, 2, cx, cy, 25);
        g.addColorStop(0, res.color + '77');
        g.addColorStop(1, res.color + '00');
        c.fillStyle = g;
        c.beginPath();
        c.arc(cx, cy, 25, 0, Math.PI * 2);
        c.fill();
        // 暗色底圈 + 圆形图片
        c.fillStyle = '#0a0d28';
        c.beginPath();
        c.arc(cx, cy, 18, 0, Math.PI * 2);
        c.fill();
        drawResourcePhoto(c, img, cx, cy, 17);
        // 原料色发光描边
        c.lineWidth = 2.4;
        c.strokeStyle = res.color;
        c.shadowColor = res.color;
        c.shadowBlur = 9;
        c.beginPath();
        c.arc(cx, cy, 17, 0, Math.PI * 2);
        c.stroke();
        c.shadowBlur = 0;
        // 边缘闪光小点
        for (let i = 0; i < 2; i++) {
          const a = hash01(x, y, i + 5) * Math.PI * 2 + 0.6;
          c.fillStyle = 'rgba(255,255,255,0.85)';
          c.beginPath();
          c.arc(cx + Math.cos(a) * 18.5, cy + Math.sin(a) * 18.5, 1.4, 0, Math.PI * 2);
          c.fill();
        }
      } else {
        // ---- 回退:代码绘制的晶体盘 + 原料字 ----
        const g = c.createRadialGradient(cx, cy, 2, cx, cy, 24);
        g.addColorStop(0, res.color + '66');
        g.addColorStop(1, res.color + '00');
        c.fillStyle = g;
        c.beginPath();
        c.arc(cx, cy, 24, 0, Math.PI * 2);
        c.fill();
        const disc = c.createRadialGradient(cx - 4, cy - 5, 2, cx, cy, 17);
        disc.addColorStop(0, res.color);
        disc.addColorStop(0.55, res.dark);
        disc.addColorStop(1, '#0a0d28');
        c.fillStyle = disc;
        c.globalAlpha = 0.92;
        c.beginPath();
        c.arc(cx, cy, 16.5, 0, Math.PI * 2);
        c.fill();
        c.globalAlpha = 1;
        c.lineWidth = 2;
        c.strokeStyle = res.color;
        c.shadowColor = res.color;
        c.shadowBlur = 8;
        c.beginPath();
        c.arc(cx, cy, 16.5, 0, Math.PI * 2);
        c.stroke();
        c.shadowBlur = 0;
        c.font = 'bold 15px "STKaiti","KaiTi","Songti SC",serif';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.lineWidth = 3;
        c.strokeStyle = 'rgba(6,8,24,0.85)';
        c.strokeText(res.glyph, cx, cy + 1);
        c.fillStyle = '#fff8e6';
        c.fillText(res.glyph, cx, cy + 1);
        for (let i = 0; i < 2; i++) {
          const a = hash01(x, y, i + 5) * Math.PI * 2;
          const r2 = 8 + hash01(x, y, i + 9) * 5;
          c.fillStyle = 'rgba(255,255,255,0.75)';
          c.beginPath();
          c.arc(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2 - 5, 1.3, 0, Math.PI * 2);
          c.fill();
        }
      }
      c.restore();
    }

    // ---------- 每帧绘制入口 ----------
    draw(sim, view, now) {
      const ctx = this.ctx;
      const t = sim.time;
      const dt = Math.min(0.05, Math.max(0, now - (this.lastNow || now)));
      this.lastNow = now;
      const cam = view.cam || { zoom: 1, x: 0, y: 0 };

      // 原料图片素材异步加载完成后,重建静态层(矿点从原料字切换为图片)
      if (this.world) {
        const rc = countLoadedSprites();
        if (rc !== this.resLoadedCount) {
          this.resLoadedCount = rc;
          this.buildStatic();
        }
      }

      ctx.clearRect(0, 0, W, H);
      ctx.save();
      // 相机变换(触屏缩放 / 平移视图,仅影响显示)
      ctx.translate(cam.x, cam.y);
      ctx.scale(cam.zoom, cam.zoom);

      this.drawSky(ctx, now);
      ctx.drawImage(this.staticCanvas, 0, 0);

      ctx.save();
      rr(ctx, M, M, CFG.COLS * T, CFG.ROWS * T, 18);
      ctx.clip();
      drawCore(ctx, sim, now);

      const buildings = Array.from(this.world.buildings.values());
      for (const b of buildings) if (b.type === 'belt' || b.type === 'tunnel') drawBelt(ctx, b, t, this.world);
      for (const b of buildings) if (b.type === 'belt' || b.type === 'tunnel') drawBeltItems(ctx, b, this.world);
      this.updateFx(dt, buildings);
      for (const b of buildings) if (b.type !== 'belt' && b.type !== 'tunnel') drawDevice(ctx, b, t);
      drawTunnelLinks(ctx, this.world, buildings, t);
      ctx.restore();

      drawHighlights(ctx, this.world, view, now);
      drawBlockedMarks(ctx, view, now);
      drawGhost(ctx, view, now);

      for (const e of sim.enemies) drawEnemy(ctx, e, now);
      for (const a of sim.angels) drawAngel(ctx, a, now);
      drawBeams(ctx, sim);
      drawRings(ctx, sim);
      drawParticles(ctx, sim);
      this.drawFx(ctx);
      drawFloats(ctx, sim);
      ctx.restore();
      // 顶部提示不随相机缩放,始终显示在可见区域顶部
      drawToast(ctx, sim, view);
    }

    // 深蓝紫星空 + 星云 + 闪烁星星 + 流星 + 云海
    drawSky(ctx, now) {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#04061a');
      g.addColorStop(0.42, '#0b0f36');
      g.addColorStop(0.78, '#1c1552');
      g.addColorStop(1, '#38287a');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);

      // 星云
      for (const nb of this.nebulas) {
        const rg = ctx.createRadialGradient(nb.x, nb.y, 4, nb.x, nb.y, nb.r);
        rg.addColorStop(0, nb.color);
        rg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = rg;
        ctx.fillRect(nb.x - nb.r, nb.y - nb.r, nb.r * 2, nb.r * 2);
      }

      // 星星(闪烁)
      for (const s of this.stars) {
        const tw = 0.30 + 0.55 * Math.abs(Math.sin(now * s.speed + s.phase));
        ctx.globalAlpha = tw * s.alpha;
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // 偶尔划过的流星
      const cycle = 9;
      const mt = now % cycle;
      if (mt < 0.9) {
        const p = mt / 0.9;
        const sx = W * 0.15 + p * W * 0.5;
        const sy = H * 0.08 + p * H * 0.22;
        const grad = ctx.createLinearGradient(sx - 70, sy - 28, sx, sy);
        grad.addColorStop(0, 'rgba(200,220,255,0)');
        grad.addColorStop(1, 'rgba(230,240,255,' + (0.85 * Math.sin(Math.PI * p)).toFixed(3) + ')');
        ctx.strokeStyle = grad;
        ctx.lineWidth = 2.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(sx - 70, sy - 28);
        ctx.lineTo(sx, sy);
        ctx.stroke();
      }

      // 云海(蓝紫色云层,缓慢漂移)
      for (const c of this.clouds) {
        const cx = ((c.x + now * c.speed) % (W + 500)) - 250;
        ctx.save();
        ctx.globalAlpha = c.alpha;
        ctx.fillStyle = c.tint;
        ctx.beginPath();
        ctx.ellipse(cx, c.y, c.w, c.h, 0, 0, Math.PI * 2);
        ctx.ellipse(cx - c.w * 0.5, c.y + c.h * 0.3, c.w * 0.55, c.h * 0.7, 0, 0, Math.PI * 2);
        ctx.ellipse(cx + c.w * 0.5, c.y + c.h * 0.25, c.w * 0.5, c.h * 0.65, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      // 底部云海浓雾
      const fog = ctx.createLinearGradient(0, H - 150, 0, H);
      fog.addColorStop(0, 'rgba(120,130,240,0)');
      fog.addColorStop(1, 'rgba(150,160,255,0.22)');
      ctx.fillStyle = fog;
      ctx.fillRect(0, H - 150, W, 150);
    }

    // ---------- 渲染侧粒子:完工闪光、炉火余烬、铸造台圣光微粒 ----------
    updateFx(dt, buildings) {
      // 1) 完工闪光:produced 计数增加时触发(只读检测,不改数据)
      for (const b of buildings) {
        if (b.type === 'belt' || b.type === 'extractor') continue;
        if (typeof b.produced !== 'number') continue;
        const prev = this.producedSeen[b.id] || 0;
        if (b.produced > prev) {
          this.producedSeen[b.id] = b.produced;
          const cx = px(b.x + 0.5);
          const cy = py(b.y + 0.5);
          const st = DEVICE_STYLE[b.type] || { glow: '#ffe27a' };
          const big = b.type === 'foundry';
          this.fx.push({ type: 'ring', x: cx, y: cy, r: 12, vr: big ? 95 : 60, life: 0.55, maxLife: 0.55, color: st.glow, w: big ? 3.5 : 2.2 });
          this.fx.push({ type: 'ring', x: cx, y: cy, r: 5, vr: 46, life: 0.42, maxLife: 0.42, color: '#ffffff', w: 1.5 });
          const n = big ? 18 : 8;
          for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2;
            const sp = 30 + Math.random() * (big ? 110 : 70);
            this.fx.push({
              type: 'spark', x: cx, y: cy,
              vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 22,
              life: 0.5 + Math.random() * 0.45, maxLife: 0.95,
              color: i % 3 === 0 ? '#ffffff' : st.glow, size: 1.5 + Math.random() * 2.4,
            });
          }
          if (big) {
            this.fx.push({ type: 'flash', x: cx, y: cy, r: 78, life: 0.4, maxLife: 0.4, color: '#fff6c8' });
          }
        } else if (prev === 0) {
          this.producedSeen[b.id] = 0;
        }
      }
      // 2) 圣光熔炉余烬 / 铸造台金色微粒
      for (const b of buildings) {
        if (b.type === 'furnace' && b.crafting && Math.random() < dt * 10) {
          this.fx.push({
            type: 'ember',
            x: px(b.x + 0.5) + (Math.random() - 0.5) * 22,
            y: py(b.y + 0.28),
            vx: (Math.random() - 0.5) * 16, vy: -26 - Math.random() * 26,
            life: 0.6 + Math.random() * 0.5, maxLife: 1.1,
            color: Math.random() < 0.4 ? '#ffd27a' : '#ff6a3d', size: 1.4 + Math.random() * 1.8,
          });
        }
        if (b.type === 'foundry' && b.crafting && Math.random() < dt * 7) {
          const a = Math.random() * Math.PI * 2;
          this.fx.push({
            type: 'ember',
            x: px(b.x + 0.5) + Math.cos(a) * 21,
            y: py(b.y + 0.5) + Math.sin(a) * 21,
            vx: -Math.sin(a) * 14, vy: Math.cos(a) * 14 - 16,
            life: 0.7 + Math.random() * 0.4, maxLife: 1.1,
            color: '#ffe27a', size: 1.3 + Math.random() * 1.7,
          });
        }
      }
      // 3) 更新粒子
      for (let i = this.fx.length - 1; i >= 0; i--) {
        const f = this.fx[i];
        f.life -= dt;
        if (f.life <= 0) { this.fx.splice(i, 1); continue; }
        if (f.type === 'ring') {
          f.r += f.vr * dt;
        } else if (f.type === 'spark') {
          f.x += f.vx * dt; f.y += f.vy * dt; f.vy += 90 * dt;
        } else if (f.type === 'ember') {
          f.x += f.vx * dt; f.y += f.vy * dt; f.vy += 20 * dt;
        }
      }
    }

    drawFx(ctx) {
      for (const f of this.fx) {
        const a = Math.max(0, f.life / f.maxLife);
        if (f.type === 'ring') {
          ctx.save();
          ctx.globalAlpha = a;
          ctx.strokeStyle = f.color;
          ctx.lineWidth = f.w || 2;
          ctx.shadowColor = f.color;
          ctx.shadowBlur = 10;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        } else if (f.type === 'flash') {
          const rad = f.r * (1.25 - a * 0.55);
          const g = ctx.createRadialGradient(f.x, f.y, 2, f.x, f.y, rad);
          g.addColorStop(0, f.color + 'cc');
          g.addColorStop(1, f.color + '00');
          ctx.save();
          ctx.globalAlpha = a;
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(f.x, f.y, rad, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else {
          ctx.save();
          ctx.globalAlpha = Math.min(1, a * 1.5);
          ctx.fillStyle = f.color;
          ctx.shadowColor = f.color;
          ctx.shadowBlur = 6;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.size * (0.4 + 0.6 * a), 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    }
  }

  // ============ 建筑运行状态(纯渲染判定) ============
  // working: 生产中(绿) | starved: 缺料(变暗) | inputfull: 输入满(琥珀闪,缺其它原料导致暂停)
  // blocked: 输出堵(红色闪,输出缓冲满暂停生产) | idle: 待命
  function getBuildingState(b, t) {
    if (b.type === 'belt' || b.type === 'tunnel') return 'working';
    if (b.type === 'recycle') {
      return (t != null && b.lastRx >= 0 && (t - b.lastRx) < 0.35) ? 'working' : 'idle';
    }
    if (b.type === 'extractor') {
      if (!b.resource) return 'blocked';
      return b.buffer.length >= b.def.buffer ? 'blocked' : 'working';
    }
    const r = CFG.RECIPES[b.recipeId];
    if (!r) return 'idle';
    if (b.crafting) return 'working';
    // 输出缓冲满 → 输出堵(暂停生产)
    if (r.output.type === 'item') {
      if ((b.output[r.output.id] || 0) >= CFG.OUTPUT_CAP) return 'blocked';
    } else if (b.unitOut && b.unitOut.length >= (CFG.UNIT_OUTPUT_CAP || 2)) {
      return 'blocked';
    }
    // 输入状态:是否有原料不足;是否有原料已达到缓冲上限(需求量 × 2)
    let missing = false;
    let inputFull = false;
    const mult = CFG.INPUT_CAP_MULT || 2;
    for (const k in r.inputs) {
      const cur = b.inputs[k] || 0;
      if (cur < r.inputs[k]) missing = true;
      if (cur >= Math.max(1, r.inputs[k] * mult)) inputFull = true;
    }
    if (missing) return inputFull ? 'inputfull' : 'starved';
    return 'working';
  }

  // 状态指示灯(建筑右上角):绿=生产中,灰=缺料,琥珀闪=输入满,红闪=输出堵/停产,琥珀=待命
  function drawStatusLed(ctx, x, y, state, t) {
    let color, glow, alpha = 1;
    if (state === 'working') { color = '#6dffb0'; glow = '#6dffb0'; }
    else if (state === 'blocked') { color = '#ff4d5e'; glow = '#ff4d5e'; alpha = 0.35 + 0.65 * Math.abs(Math.sin(t * 6)); }
    else if (state === 'inputfull') { color = '#ffb347'; glow = '#ffb347'; alpha = 0.45 + 0.55 * Math.abs(Math.sin(t * 5)); }
    else if (state === 'starved') { color = '#59608a'; glow = 'transparent'; }
    else { color = '#ffd257'; glow = '#ffd257'; }
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.shadowColor = glow;
    ctx.shadowBlur = state === 'working' ? 8 : 6;
    ctx.beginPath();
    ctx.arc(x, y, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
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
    // 外发光
    const pulse = 0.75 + 0.25 * Math.sin(now * 2.2);
    ctx.save();
    ctx.globalAlpha = 0.25 + 0.15 * pulse;
    ctx.shadowColor = '#ffd97a';
    ctx.shadowBlur = 26;
    rr(ctx, x0 + 4, y0 + 4, w - 8, h - 8, 12);
    ctx.strokeStyle = '#ffd97a';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
    // 底座(深蓝紫玻璃)
    rr(ctx, x0 + 3, y0 + 3, w - 6, h - 6, 12);
    const g = ctx.createLinearGradient(0, y0, 0, y0 + h);
    g.addColorStop(0, '#1d1d52');
    g.addColorStop(1, '#0b0a24');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = sim.coreFlash > 0 ? '#ff8a70' : '#ffd97a';
    ctx.stroke();
    // 中央拱门(圣光)
    const dg = ctx.createRadialGradient(cx, cy + 6, 4, cx, cy + 6, 38);
    dg.addColorStop(0, 'rgba(255,246,205,' + (0.95 * pulse).toFixed(3) + ')');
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
    ctx.strokeStyle = '#ffd97a';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    // 两侧立柱
    ctx.fillStyle = '#2b2a6a';
    rr(ctx, x0 + 10, y0 + 18, 10, h - 30, 3);
    ctx.fill();
    rr(ctx, x0 + w - 20, y0 + 18, 10, h - 30, 3);
    ctx.fill();
    // 顶部圣环
    ctx.save();
    ctx.strokeStyle = '#ffe6a8';
    ctx.lineWidth = 3;
    ctx.shadowColor = '#ffe27a';
    ctx.shadowBlur = 8 + 4 * pulse;
    ctx.beginPath();
    ctx.ellipse(cx, y0 + 13, 13, 5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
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
    ctx.fillStyle = 'rgba(4,6,20,0.8)';
    rr(ctx, x0 + 8, y0 - 11, w - 16, 7, 3.5);
    ctx.fill();
    ctx.fillStyle = hpRatio > 0.5 ? '#ffd97a' : hpRatio > 0.25 ? '#ff9a3c' : '#ff5c6c';
    rr(ctx, x0 + 8, y0 - 11, Math.max(2, (w - 16) * hpRatio), 7, 3.5);
    ctx.fill();
    ctx.restore();
  }

  // ============ 传送带(流动箭头 + 流光 + 发光护栏;转弯处为圆弧转角传送带) ============
  // 判断本格是否为转弯格:相邻格有传送带指向本格、方向与本格垂直 → 返回来料方向向量 {dx, dy};否则返回 null(直线)
  function getBeltCorner(b, world) {
    if (!world) return null;
    const D = DIRS[b.dir];
    let corner = null;
    for (let k = 0; k < 4; k++) {
      const d = DIRS[k];
      const nb = world.getBuilding(b.x - d.x, b.y - d.y);
      if (!nb || nb.type !== 'belt' || nb.dir !== k) continue;   // 邻格必须是指向本格的传送带
      if (d.x === D.x && d.y === D.y) return null;               // 有直线来料 → 按直线绘制
      if (d.x === -D.x && d.y === -D.y) continue;                // 排除从出口倒灌的对向来料
      if (!corner) corner = { dx: d.x, dy: d.y };                // 垂直方向来料 → 转角
    }
    return corner;
  }

  // 圆弧转角参数:圆心在入口边与出口边交汇的格子角上,半径 = 半格
  function cornerGeom(b, prev) {
    const cx = px(b.x + 0.5);
    const cy = py(b.y + 0.5);
    const D = DIRS[b.dir];
    const R = T / 2;
    const ox = cx + 0.5 * D.x * T - 0.5 * prev.dx * T;
    const oy = cy + 0.5 * D.y * T - 0.5 * prev.dy * T;
    const thE = Math.atan2(-D.y, -D.x);       // 入口边中点(来料一侧)的圆心角
    const thX = Math.atan2(prev.dy, prev.dx); // 出口边中点的圆心角
    let dth = thX - thE;
    while (dth > Math.PI) dth -= Math.PI * 2;
    while (dth < -Math.PI) dth += Math.PI * 2;
    return { cx: cx, cy: cy, ox: ox, oy: oy, R: R, thE: thE, dth: dth, ccw: dth < 0 };
  }

  function drawBeltCorner(ctx, b, t, prev) {
    const tier = b.tier || 1;
    const st = BELT_STYLE[tier - 1] || BELT_STYLE[0];
    const g = cornerGeom(b, prev);
    const band = T - 10;                 // 履带宽度
    const arcLen = Math.abs(g.dth) * g.R;
    ctx.save();
    ctx.lineCap = 'butt';
    // 外描边弧
    ctx.strokeStyle = st.edge;
    ctx.lineWidth = band + 3;
    ctx.beginPath();
    ctx.arc(g.ox, g.oy, g.R, g.thE, g.thE + g.dth, g.ccw);
    ctx.stroke();
    // 底座弧
    ctx.strokeStyle = st.base;
    ctx.lineWidth = band;
    ctx.beginPath();
    ctx.arc(g.ox, g.oy, g.R, g.thE, g.thE + g.dth, g.ccw);
    ctx.stroke();
    // 外圈渐暗,增加弧面层次
    ctx.strokeStyle = 'rgba(0,0,0,0.24)';
    ctx.lineWidth = band * 0.42;
    ctx.beginPath();
    ctx.arc(g.ox, g.oy, g.R + band * 0.26, g.thE, g.thE + g.dth, g.ccw);
    ctx.stroke();
    // 两侧发光护栏
    ctx.strokeStyle = st.rail;
    ctx.lineWidth = 2.2;
    for (const rr2 of [g.R - band / 2 + 1.6, g.R + band / 2 - 1.6]) {
      ctx.beginPath();
      ctx.arc(g.ox, g.oy, rr2, g.thE, g.thE + g.dth, g.ccw);
      ctx.stroke();
    }
    // 沿弧流动的箭头(用模拟时间驱动,暂停时冻结)
    const dist = t * b.speed * T;
    const gapArc = 14;
    const off = dist % gapArc;
    const sign = g.ccw ? -1 : 1;
    ctx.strokeStyle = st.arrow;
    ctx.lineWidth = 2.8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = st.arrow;
    ctx.shadowBlur = 6;
    for (let s = off - gapArc; s <= arcLen + gapArc; s += gapArc) {
      const sc = Math.max(0, Math.min(arcLen, s));
      const a = g.thE + g.dth * (sc / arcLen);
      ctx.save();
      ctx.translate(g.ox + Math.cos(a) * g.R, g.oy + Math.sin(a) * g.R);
      ctx.rotate(a + sign * Math.PI / 2);   // 切线方向
      ctx.beginPath();
      ctx.moveTo(-4, -7.5);
      ctx.lineTo(3, 0);
      ctx.lineTo(-4, 7.5);
      ctx.stroke();
      ctx.restore();
    }
    // 移动的流光点
    const ls = (dist * 1.7) % arcLen;
    const la = g.thE + g.dth * (ls / arcLen);
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = '#ffffff';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.arc(g.ox + Math.cos(la) * g.R, g.oy + Math.sin(la) * g.R, 2.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // 左上角等级刻点(1~3 个)
    ctx.save();
    ctx.fillStyle = st.arrow;
    ctx.shadowColor = st.arrow;
    ctx.shadowBlur = 4;
    for (let i = 0; i < tier; i++) {
      ctx.beginPath();
      ctx.arc(px(b.x) + 8 + i * 4.5, py(b.y) + 8, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawBelt(ctx, b, t, world) {
    // 地下隧道入口 / 出口
    if (b.type === 'tunnel') {
      drawTunnelTile(ctx, b, t, world);
      return;
    }
    // 转弯格:绘制圆弧转角传送带
    const corner = getBeltCorner(b, world);
    if (corner) {
      drawBeltCorner(ctx, b, t, corner);
      return;
    }
    const cx = px(b.x + 0.5);
    const cy = py(b.y + 0.5);
    const tier = b.tier || 1;
    const st = BELT_STYLE[tier - 1] || BELT_STYLE[0];
    const ang = Math.atan2(DIRS[b.dir].y, DIRS[b.dir].x);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    // 玻璃底座
    rr(ctx, -T / 2 + 3, -T / 2 + 3, T - 6, T - 6, 8);
    const g = ctx.createLinearGradient(0, -T / 2, 0, T / 2);
    g.addColorStop(0, st.base);
    g.addColorStop(1, '#060818');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = st.edge;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    // 流动箭头 + 轨道流光(用模拟时间驱动,暂停时冻结)
    ctx.save();
    rr(ctx, -T / 2 + 4, -T / 2 + 4, T - 8, T - 8, 6);
    ctx.clip();
    const gap = 14;
    const dist = t * b.speed * T;
    const offset = dist % gap;
    ctx.strokeStyle = st.arrow;
    ctx.lineWidth = 2.8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = st.arrow;
    ctx.shadowBlur = 6;
    for (let k = 0; k <= 5; k++) {
      const x = -T / 2 - gap + k * gap + offset;
      ctx.beginPath();
      ctx.moveTo(x - 4, -7.5);
      ctx.lineTo(x + 3, 0);
      ctx.lineTo(x - 4, 7.5);
      ctx.stroke();
    }
    // 移动的流光点
    const lp = ((dist * 1.7) % T) - T / 2;
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = '#ffffff';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.arc(lp, 0, 2.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.shadowBlur = 0;
    // 两侧发光护栏
    ctx.fillStyle = st.rail;
    ctx.fillRect(-T / 2 + 4, -T / 2 + 3.5, T - 8, 2);
    ctx.fillRect(-T / 2 + 4, T / 2 - 5.5, T - 8, 2);
    ctx.restore();
    // 左上角等级刻点(1~3 个)
    ctx.save();
    ctx.fillStyle = st.arrow;
    ctx.shadowColor = st.arrow;
    ctx.shadowBlur = 4;
    for (let i = 0; i < tier; i++) {
      ctx.beginPath();
      ctx.arc(px(b.x) + 8 + i * 4.5, py(b.y) + 8, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawBeltItems(ctx, b, world) {
    const d = DIRS[b.dir];
    // 转弯格:物品沿圆弧路径移动(入口边中点 → 出口边中点,与前后直线传送带无缝衔接)
    const corner = (b.type === 'belt') ? getBeltCorner(b, world) : null;
    if (corner) {
      const g = cornerGeom(b, corner);
      for (const it of b.items) {
        const p = Math.max(0, Math.min(1, it.pos));
        const a = g.thE + g.dth * p;
        drawItem(ctx, it.id, g.ox + Math.cos(a) * g.R, g.oy + Math.sin(a) * g.R, 12);
      }
      return;
    }
    for (const it of b.items) {
      const wx = b.x + 0.5 + d.x * (it.pos - 0.5);
      const wy = b.y + 0.5 + d.y * (it.pos - 0.5);
      drawItem(ctx, it.id, px(wx), py(wy), 12);
    }
  }

  // ============ 地下隧道(异形工厂式自动配对:同线同向两格配对,第 1 格入口、第 2 格出口) ============
  function findTunnelExitR(world, ent) {
    return (G.tunnelExit) ? G.tunnelExit(world, ent) : null;
  }

  function drawTunnelTile(ctx, b, t, world) {
    const role = (G.tunnelRole) ? G.tunnelRole(world, b) : null;   // 'in' 入口 | 'out' 出口 | null 落单(暂作普通传送带)
    const isIn = role === 'in';
    const col = '#b58cff';
    const cx = px(b.x + 0.5);
    const cy = py(b.y + 0.5);
    const ang = Math.atan2(DIRS[b.dir].y, DIRS[b.dir].x);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    // 玻璃底座
    rr(ctx, -T / 2 + 3, -T / 2 + 3, T - 6, T - 6, 8);
    const g = ctx.createLinearGradient(0, -T / 2, 0, T / 2);
    g.addColorStop(0, '#241c4a');
    g.addColorStop(1, '#0b0820');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = (role === null) ? 'rgba(255,190,90,0.85)' : 'rgba(181,140,255,0.75)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    const dist = t * b.speed * T;
    if (role === null) {
      // 落单隧道格:暂作普通传送带,沿方向流动的琥珀色箭头
      ctx.save();
      rr(ctx, -T / 2 + 4, -T / 2 + 4, T - 8, T - 8, 6);
      ctx.clip();
      const gap = 14;
      const off = dist % gap;
      ctx.strokeStyle = 'rgba(255,190,90,0.8)';
      ctx.lineWidth = 2.8;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.shadowColor = '#ffbe5a';
      ctx.shadowBlur = 5;
      for (let k = 0; k <= 5; k++) {
        const x = -T / 2 - gap + k * gap + off;
        ctx.beginPath();
        ctx.moveTo(x - 4, -7.5);
        ctx.lineTo(x + 3, 0);
        ctx.lineTo(x - 4, 7.5);
        ctx.stroke();
      }
      ctx.restore();
    } else {
      // 洞口(拱门):入口在前方,出口在后方
      const hx = isIn ? 8 : -8;
      ctx.save();
      ctx.fillStyle = '#05030f';
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.shadowColor = col;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.ellipse(hx, 0, 7.5, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      // 洞口栅栏
      ctx.strokeStyle = 'rgba(181,140,255,0.55)';
      ctx.lineWidth = 1.4;
      for (let k = -1; k <= 1; k++) {
        ctx.beginPath();
        ctx.moveTo(hx + k * 3.6, -9);
        ctx.lineTo(hx + k * 3.6, 9);
        ctx.stroke();
      }
      // 流动箭头:入口从后向前进入洞口;出口从洞口向前送出
      const gap = 11;
      const off = dist % gap;
      const from = isIn ? -T / 2 - 2 : hx;
      const to = isIn ? hx - 8 : T / 2 + 2;
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.shadowColor = col;
      ctx.shadowBlur = 5;
      for (let s = from + off; s <= to; s += gap) {
        const x = Math.max(from, Math.min(to, s));
        ctx.beginPath();
        ctx.moveTo(x - 3.5, -6.5);
        ctx.lineTo(x + 2.5, 0);
        ctx.lineTo(x - 3.5, 6.5);
        ctx.stroke();
      }
      // 流光点
      const span = Math.max(1, to - from);
      const lp = from + ((dist * 1.6) % span);
      ctx.globalAlpha = 0.8;
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = '#ffffff';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(Math.min(to, lp), 0, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    // 落单隧道格:琥珀色虚线框提醒(无需手动配对,再放一个同线同向隧道格即可自动连通)
    if (role === null) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255,190,90,0.9)';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      rr(ctx, px(b.x) + 2.5, py(b.y) + 2.5, T - 5, T - 5, 9);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 入口 → 出口之间的半透明虚线(中间格不被占用,可放别的传送带/建筑从上方跨线)
  function drawTunnelLinks(ctx, world, buildings, t) {
    for (const b of buildings) {
      if (b.type !== 'tunnel') continue;
      if (G.tunnelRole && G.tunnelRole(world, b) !== 'in') continue;
      const ex = findTunnelExitR(world, b);
      if (!ex) continue;
      const x1 = px(b.x + 0.5), y1 = py(b.y + 0.5);
      const x2 = px(ex.x + 0.5), y2 = py(ex.y + 0.5);
      ctx.save();
      ctx.strokeStyle = 'rgba(201,166,255,0.45)';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.setLineDash([7, 8]);
      ctx.lineDashOffset = -(t * 26) % 15;   // 流动虚线,指示传送方向
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.setLineDash([]);
      // 沿虚线移动的小光点
      const total = Math.hypot(x2 - x1, y2 - y1);
      if (total > 1) {
        const frac = ((t * b.speed * T) % total) / total;
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = '#e8dcff';
        ctx.shadowColor = '#b58cff';
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(x1 + (x2 - x1) * frac, y1 + (y2 - y1) * frac, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // 拖拽铺设时被阻挡的格子:红色 ✕ 标记(短暂显示后淡出)
  function drawBlockedMarks(ctx, view, now) {
    const marks = view.blockedMarks;
    if (!marks || !marks.length) return;
    for (const m of marks) {
      const remain = m.until - now;
      if (remain <= 0) continue;
      const a = Math.min(1, remain / 0.4);
      ctx.save();
      ctx.translate(px(m.x + 0.5), py(m.y + 0.5));
      ctx.globalAlpha = 0.55 + 0.35 * a;
      rr(ctx, -T / 2 + 3, -T / 2 + 3, T - 6, T - 6, 9);
      ctx.fillStyle = 'rgba(255,70,90,0.20)';
      ctx.fill();
      ctx.strokeStyle = '#ff4d5e';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineCap = 'round';
      ctx.lineWidth = 3.2;
      ctx.shadowColor = '#ff4d5e';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.moveTo(-8, -8);
      ctx.lineTo(8, 8);
      ctx.moveTo(8, -8);
      ctx.lineTo(-8, 8);
      ctx.stroke();
      ctx.restore();
    }
  }

  // ============ 物品绘制 ============
  function drawItem(ctx, id, x, y, r) {
    const item = CFG.ITEMS[id];
    if (!item) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.lineJoin = 'round';
    // 默认投影,让物品在深色传送带上更醒目
    ctx.shadowColor = 'rgba(0,0,10,0.65)';
    ctx.shadowBlur = 3;
    ctx.shadowOffsetY = 1.5;
    const ol = 'rgba(20,14,8,0.72)';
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
        ctx.shadowColor = 'transparent';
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
      case 'featherCore': {
        // 羽核:淡蓝光球 + 双翼
        const fg = ctx.createRadialGradient(0, 0, 1, 0, 0, r);
        fg.addColorStop(0, '#ffffff');
        fg.addColorStop(0.5, item.color);
        fg.addColorStop(1, item.dark);
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = ol;
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.ellipse(s * r * 0.72, -r * 0.1, r * 0.42, r * 0.2, s * 0.5, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case 'boneCore': {
        // 骨核:象牙光球 + 交叉骨纹
        const bg = ctx.createRadialGradient(0, 0, 1, 0, 0, r);
        bg.addColorStop(0, '#ffffff');
        bg.addColorStop(0.5, item.color);
        bg.addColorStop(1, item.dark);
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = ol;
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.strokeStyle = '#6a5a2e';
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-r * 0.45, -r * 0.45);
        ctx.lineTo(r * 0.45, r * 0.45);
        ctx.moveTo(r * 0.45, -r * 0.45);
        ctx.lineTo(-r * 0.45, r * 0.45);
        ctx.stroke();
        break;
      }
      case 'pupilCore': {
        // 瞳核:炽橙竖瞳球
        const pg = ctx.createRadialGradient(0, 0, 1, 0, 0, r);
        pg.addColorStop(0, '#fff2e0');
        pg.addColorStop(0.55, item.color);
        pg.addColorStop(1, item.dark);
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.9, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = ol;
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.fillStyle = '#2a0d08';
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 0.22, r * 0.62, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.beginPath();
        ctx.arc(-r * 0.3, -r * 0.3, r * 0.12, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'myriadEyeCore': {
        // 万瞳核:紫色光球 + 三只小眼
        const mg = ctx.createRadialGradient(0, 0, 1, 0, 0, r);
        mg.addColorStop(0, '#f8e8ff');
        mg.addColorStop(0.55, item.color);
        mg.addColorStop(1, item.dark);
        ctx.fillStyle = mg;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.9, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = ol;
        ctx.lineWidth = 1.4;
        ctx.stroke();
        for (const p of [[0, -r * 0.3], [-r * 0.36, r * 0.28], [r * 0.36, r * 0.28]]) {
          ctx.fillStyle = '#fff6ea';
          ctx.beginPath();
          ctx.ellipse(p[0], p[1], r * 0.24, r * 0.17, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#6a2a8a';
          ctx.beginPath();
          ctx.arc(p[0], p[1], r * 0.09, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case 'geoCore': {
        // 几何核:金色菱形 + 内嵌正方形
        ctx.fillStyle = item.dark;
        ctx.strokeStyle = item.color;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(0, -r * 1.05);
        ctx.lineTo(r * 1.05, 0);
        ctx.lineTo(0, r * 1.05);
        ctx.lineTo(-r * 1.05, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = '#fff6dc';
        ctx.lineWidth = 1.6;
        ctx.strokeRect(-r * 0.42, -r * 0.42, r * 0.84, r * 0.84);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.2, 0, Math.PI * 2);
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

  // 采料机:钻机图标 + 矿点色调底座
  function drawExtractor(ctx, b, t) {
    const cx = px(b.x + 0.5);
    const cy = py(b.y + 0.5);
    const st = DEVICE_STYLE.extractor;
    const res = b.resource ? CFG.RESOURCES[b.resource] : null;
    const state = getBuildingState(b, t);
    const ang = Math.atan2(DIRS[b.dir].y, DIRS[b.dir].x);
    const pulse = 0.5 + 0.5 * Math.sin(t * 5 + b.id);
    const glowCol = res ? res.color : st.glow;
    ctx.save();
    ctx.translate(cx, cy);
    // 投影
    ctx.fillStyle = 'rgba(0,0,8,0.5)';
    ctx.beginPath();
    ctx.ellipse(1, 18, 20, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    // 工作中:向外扩散的发光脉冲(矿点色)
    if (state === 'working') {
      const pr = 26 + pulse * 6;
      const rg = ctx.createRadialGradient(0, 0, 6, 0, 0, pr);
      rg.addColorStop(0, glowCol + '55');
      rg.addColorStop(1, glowCol + '00');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(0, 0, pr, 0, Math.PI * 2);
      ctx.fill();
    }
    // 停产:红色警示环
    if (state === 'blocked') {
      ctx.save();
      ctx.globalAlpha = 0.35 + 0.55 * Math.abs(Math.sin(t * 6));
      ctx.strokeStyle = '#ff4d5e';
      ctx.lineWidth = 2.5;
      ctx.shadowColor = '#ff4d5e';
      ctx.shadowBlur = 12;
      rr(ctx, -T / 2 + 1, -T / 2 + 1, T - 2, T - 2, 11);
      ctx.stroke();
      ctx.restore();
    }
    // 玻璃底座(带矿点色调)
    rr(ctx, -T / 2 + 4, -T / 2 + 4, T - 8, T - 8, 10);
    const g = ctx.createLinearGradient(0, -T / 2, 0, T / 2);
    g.addColorStop(0, res ? res.dark : st.inner);
    g.addColorStop(1, st.base);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 1.8;
    if (state === 'working') {
      ctx.strokeStyle = glowCol;
      ctx.shadowColor = glowCol;
      ctx.shadowBlur = 8 + pulse * 6;
    } else if (state === 'blocked') {
      ctx.strokeStyle = 'rgba(255,90,105,0.85)';
      ctx.shadowColor = '#ff4d5e';
      ctx.shadowBlur = 6;
    } else {
      ctx.strokeStyle = 'rgba(130,150,220,0.30)';
      ctx.shadowBlur = 0;
    }
    ctx.stroke();
    ctx.shadowBlur = 0;
    // 钻机图标(工作时轻微震动)
    const jig = state === 'working' ? Math.sin(t * 38 + b.id) * 0.8 : 0;
    drawIcon(ctx, 'extractor', 0, jig, 30, iconColor('extractor'), { glow: state === 'working' ? 6 + pulse * 4 : 0 });
    // 矿点角标(左下角):优先显示原料图片,缺失或加载失败时回退为原料字
    if (res) {
      const bx = -T / 2 + 13;
      const by = T / 2 - 13;
      const rimg = getSprite(RESOURCE_SPRITES[b.resource]);
      if (rimg) {
        ctx.beginPath();
        ctx.arc(bx, by, 8.5, 0, Math.PI * 2);
        ctx.fillStyle = '#0a0d28';
        ctx.fill();
        drawResourcePhoto(ctx, rimg, bx, by, 8);
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = res.color;
        ctx.beginPath();
        ctx.arc(bx, by, 8, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(bx, by, 7, 0, Math.PI * 2);
        ctx.fillStyle = res.color;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = 'rgba(8,10,26,0.85)';
        ctx.stroke();
        ctx.font = 'bold 10px "Microsoft YaHei","PingFang SC",sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#140e04';
        ctx.fillText(res.glyph, bx, by + 1);
      }
    }
    // 输出方向箭头
    ctx.save();
    ctx.rotate(ang);
    ctx.fillStyle = st.glow;
    ctx.shadowColor = st.glow;
    ctx.shadowBlur = state === 'working' ? 6 : 0;
    ctx.beginPath();
    ctx.moveTo(T / 2 - 2.5, 0);
    ctx.lineTo(T / 2 - 10, -4.6);
    ctx.lineTo(T / 2 - 10, 4.6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    // 缓存点
    for (let i = 0; i < b.def.buffer; i++) {
      ctx.beginPath();
      ctx.arc(-11 + i * 5.5, -T / 2 + 11.5, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = (i < b.buffer.length && res) ? res.color : 'rgba(255,255,255,0.16)';
      ctx.fill();
    }
    // 状态灯
    drawStatusLed(ctx, T / 2 - 10, -T / 2 + 10, state, t);
    ctx.restore();
  }

  // 加工设备:SVG 轮廓图标 + 玻璃底座 + 状态指示(脉冲 / 变暗 / 红色停产)
  function drawMachine(ctx, b, t) {
    const cx = px(b.x + 0.5);
    const cy = py(b.y + 0.5);
    const st = DEVICE_STYLE[b.type] || DEVICE_STYLE.foundry;
    const state = getBuildingState(b, t);
    const ang = Math.atan2(DIRS[b.dir].y, DIRS[b.dir].x);
    const pulse = 0.5 + 0.5 * Math.sin(t * 5 + b.id);
    ctx.save();
    ctx.translate(cx, cy);
    // 投影
    ctx.fillStyle = 'rgba(0,0,8,0.5)';
    ctx.beginPath();
    ctx.ellipse(1, 18, 20, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    // 工作中:向外扩散的发光脉冲
    if (state === 'working') {
      const pr = 26 + pulse * 6;
      const rg = ctx.createRadialGradient(0, 0, 6, 0, 0, pr);
      rg.addColorStop(0, st.glow + '55');
      rg.addColorStop(1, st.glow + '00');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(0, 0, pr, 0, Math.PI * 2);
      ctx.fill();
    }
    // 输出堵:红色警示环(闪烁)
    if (state === 'blocked') {
      ctx.save();
      ctx.globalAlpha = 0.35 + 0.55 * Math.abs(Math.sin(t * 6));
      ctx.strokeStyle = '#ff4d5e';
      ctx.lineWidth = 2.5;
      ctx.shadowColor = '#ff4d5e';
      ctx.shadowBlur = 12;
      rr(ctx, -T / 2 + 1, -T / 2 + 1, T - 2, T - 2, 11);
      ctx.stroke();
      ctx.restore();
    }
    // 输入满:琥珀色警示环(闪烁,缺其它原料导致暂停)
    if (state === 'inputfull') {
      ctx.save();
      ctx.globalAlpha = 0.35 + 0.5 * Math.abs(Math.sin(t * 5));
      ctx.strokeStyle = '#ffb347';
      ctx.lineWidth = 2.2;
      ctx.shadowColor = '#ffb347';
      ctx.shadowBlur = 10;
      rr(ctx, -T / 2 + 1.5, -T / 2 + 1.5, T - 3, T - 3, 10);
      ctx.stroke();
      ctx.restore();
    }
    // 深色玻璃底座
    rr(ctx, -T / 2 + 4, -T / 2 + 4, T - 8, T - 8, 10);
    const g = ctx.createLinearGradient(0, -T / 2, 0, T / 2);
    g.addColorStop(0, st.inner);
    g.addColorStop(1, st.base);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 1.8;
    if (state === 'working') {
      ctx.strokeStyle = st.glow;
      ctx.shadowColor = st.glow;
      ctx.shadowBlur = 8 + pulse * 8;
    } else if (state === 'blocked') {
      ctx.strokeStyle = 'rgba(255,90,105,0.85)';
      ctx.shadowColor = '#ff4d5e';
      ctx.shadowBlur = 6;
    } else if (state === 'inputfull') {
      ctx.strokeStyle = 'rgba(255,179,71,0.85)';
      ctx.shadowColor = '#ffb347';
      ctx.shadowBlur = 6;
    } else {
      ctx.strokeStyle = 'rgba(130,150,220,0.30)';
      ctx.shadowBlur = 0;
    }
    ctx.stroke();
    ctx.shadowBlur = 0;
    // 缺料:整体变暗(输入满时也略微压暗提示暂停)
    if (state === 'starved') {
      ctx.fillStyle = 'rgba(5,7,22,0.55)';
      rr(ctx, -T / 2 + 4, -T / 2 + 4, T - 8, T - 8, 10);
      ctx.fill();
    }
    // SVG 轮廓图标
    ctx.save();
    if (state === 'starved') ctx.globalAlpha = 0.42;
    drawIcon(ctx, b.type, 0, 0, 30, iconColor(b.type), { glow: state === 'working' ? 6 + pulse * 5 : 0 });
    ctx.restore();
    // 输出方向箭头(回收站无输出口)
    if (b.type !== 'recycle') {
      ctx.save();
      ctx.rotate(ang);
      ctx.fillStyle = state === 'starved' ? 'rgba(150,160,205,0.6)' : st.glow;
      ctx.shadowColor = st.glow;
      ctx.shadowBlur = state === 'working' ? 6 : 0;
      ctx.beginPath();
      ctx.moveTo(T / 2 - 2.5, 0);
      ctx.lineTo(T / 2 - 10, -4.6);
      ctx.lineTo(T / 2 - 10, 4.6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    // 进度条
    if (b.crafting) {
      const r = CFG.RECIPES[b.recipeId];
      const p = Math.min(1, b.progress / r.time);
      ctx.fillStyle = 'rgba(4,6,20,0.85)';
      rr(ctx, -16, T / 2 - 8.5, 32, 5.5, 2.75);
      ctx.fill();
      ctx.fillStyle = st.glow;
      ctx.shadowColor = st.glow;
      ctx.shadowBlur = 6;
      rr(ctx, -16, T / 2 - 8.5, Math.max(3, 32 * p), 5.5, 2.75);
      ctx.fill();
      ctx.shadowBlur = 0;
    }
    // 状态灯
    drawStatusLed(ctx, T / 2 - 10, -T / 2 + 10, state, t);
    ctx.restore();
  }

  // ============ 光标 / 选中高亮 ============
  function drawHighlights(ctx, world, view, now) {
    const pulse = 0.55 + 0.35 * Math.sin(now * 5);
    ctx.save();
    if (view.selected) {
      const b = view.selected;
      if (world.getBuilding(b.x, b.y) === b) {
        ctx.strokeStyle = 'rgba(160,200,255,' + pulse.toFixed(3) + ')';
        ctx.lineWidth = 3;
        ctx.shadowColor = '#9fc4ff';
        ctx.shadowBlur = 12;
        rr(ctx, px(b.x) + 2, py(b.y) + 2, T - 4, T - 4, 9);
        ctx.stroke();
      }
    }
    if (view.selectedCore) {
      ctx.strokeStyle = 'rgba(255,214,120,' + pulse.toFixed(3) + ')';
      ctx.lineWidth = 3;
      ctx.shadowColor = '#ffd97a';
      ctx.shadowBlur = 12;
      rr(ctx, px(CFG.CORE.col) - 1, py(CFG.CORE.row) - 1, CFG.CORE.w * T + 2, CFG.CORE.h * T + 2, 13);
      ctx.stroke();
    }
    // 地下隧道:待配对的入口高亮(紫色脉冲框)
    if (view.pendingTunnel) {
      ctx.strokeStyle = 'rgba(201,166,255,' + pulse.toFixed(3) + ')';
      ctx.lineWidth = 3;
      ctx.shadowColor = '#b58cff';
      ctx.shadowBlur = 10;
      rr(ctx, px(view.pendingTunnel.x) + 2, py(view.pendingTunnel.y) + 2, T - 4, T - 4, 9);
      ctx.stroke();
    }
    if (!view.tool && view.hover) {
      ctx.strokeStyle = 'rgba(200,220,255,0.55)';
      ctx.lineWidth = 2;
      rr(ctx, px(view.hover.x) + 2, py(view.hover.y) + 2, T - 4, T - 4, 9);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ============ 建造预览(幽灵,使用 SVG 轮廓图标) ============
  function drawGhost(ctx, view, now) {
    if (!view.tool || !view.hover) return;
    const cx = px(view.hover.x + 0.5);
    const cy = py(view.hover.y + 0.5);
    if (view.tool === 'demolish') {
      // 拆除工具:红色框选 + ✕
      ctx.save();
      ctx.translate(cx, cy);
      ctx.globalAlpha = 0.92;
      rr(ctx, -T / 2 + 3, -T / 2 + 3, T - 6, T - 6, 9);
      ctx.fillStyle = 'rgba(255,80,100,0.16)';
      ctx.fill();
      ctx.strokeStyle = '#ff5d6e';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.shadowColor = '#ff5d6e';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.moveTo(-8, -8);
      ctx.lineTo(8, 8);
      ctx.moveTo(8, -8);
      ctx.lineTo(-8, 8);
      ctx.stroke();
      ctx.restore();
      return;
    }
    const ok = view.canPlace;
    const col = ok ? '#6dffb0' : '#ff5d6e';
    const gdir = (view.previewDir != null) ? view.previewDir : view.dir;
    // 地下隧道:已放好入口时,从入口到光标画一条预览虚线(绿色=出口位置有效,红色=无效)
    if (view.tool === 'tunnel' && view.pendingTunnel) {
      const pt = view.pendingTunnel;
      ctx.save();
      ctx.strokeStyle = col;
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 6]);
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.moveTo(px(pt.x + 0.5), py(pt.y + 0.5));
      ctx.lineTo(cx, cy);
      ctx.stroke();
      ctx.restore();
    }
    ctx.save();
    ctx.translate(cx, cy);
    ctx.globalAlpha = 0.92;
    rr(ctx, -T / 2 + 3, -T / 2 + 3, T - 6, T - 6, 9);
    ctx.fillStyle = ok ? 'rgba(80,255,170,0.14)' : 'rgba(255,80,100,0.16)';
    ctx.fill();
    ctx.strokeStyle = col;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
    drawIcon(ctx, view.tool, 0, 0, 30, col, { glow: 6, cut: 'rgba(6,8,22,0.9)' });
    // 方向箭头(拖拽铺传送带时跟随拖动路径方向)
    ctx.rotate(Math.atan2(DIRS[gdir].y, DIRS[gdir].x));
    ctx.fillStyle = col;
    ctx.shadowColor = col;
    ctx.shadowBlur = 6;
    ctx.beginPath();
    ctx.moveTo(T / 2 - 3, 0);
    ctx.lineTo(T / 2 - 12, -6);
    ctx.lineTo(T / 2 - 12, 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // ============ 天使(T1 ~ T5 各有造型;残次品外观异常) ============
  const ANGEL_SCALE = [1.0, 1.12, 1.32, 1.5, 1.8];
  const ANGEL_GLOW = ['255,236,170', '160,220,255', '255,170,90', '200,140,255', '255,246,200'];

  // 通用:多对羽翼(带扇动)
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

  // 通用:光环(带呼吸发光;残次品为破碎错位的弧)
  function drawHalo(ctx, y, rx, color, defect, glowColor, pulse) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.4;
    ctx.shadowColor = glowColor || color;
    ctx.shadowBlur = 8 + (pulse || 0) * 7;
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
    const pulse = 0.5 + 0.5 * Math.sin(now * 6 + a.id);
    drawSimpleWings(ctx, flap, defect ? '#d9cfe6' : '#ffffff', defect ? 'rgba(110,70,140,0.9)' : 'rgba(120,150,200,0.9)', defect);
    drawRobe(ctx, defect ? '#e6dff0' : '#fff7e6', 'rgba(150,120,60,0.85)', defect ? '#8a5aa8' : '#e9b949', defect);
    drawHead(ctx, defect);
    drawHalo(ctx, -20, 8.5, defect ? '#a070c8' : def.accent, defect, '#ffe27a', pulse);
    const thrust = a.cd > a.attackInterval - 0.12 ? 4 : 0;
    drawSpear(ctx, a.face, defect ? '#c9a0ff' : '#ffe27a', thrust, 24);
  }

  // T2 守卫天使:蓝白铠甲 + 巨盾
  function drawAngelT2(ctx, a, now, defect, flap) {
    const def = a.def;
    const pulse = 0.5 + 0.5 * Math.sin(now * 6 + a.id);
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
    drawHalo(ctx, -22, 9.5, defect ? '#a070c8' : def.accent, defect, def.accent, pulse);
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
    const pulse = 0.5 + 0.5 * Math.sin(now * 6 + a.id);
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
    drawHalo(ctx, -22, 10.5, defect ? '#a070c8' : def.accent, defect, def.accent, pulse);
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
    const pulse = 0.5 + 0.5 * Math.sin(now * 6 + a.id);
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
    drawHalo(ctx, -22, 10, defect ? '#a070c8' : def.accent, defect, def.accent, pulse);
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
    const pulse = 0.5 + 0.5 * Math.sin(now * 6 + a.id);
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
    drawHalo(ctx, -24, 11, defect ? '#a070c8' : def.accent, defect, def.accent, pulse);
    drawHalo(ctx, -28.5, 7.5, defect ? '#a070c8' : '#ffe27a', defect, '#ffe27a', 1 - pulse);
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
    ctx.shadowColor = '#ff5c6c';
    ctx.shadowBlur = 6;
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
    ctx.fillStyle = 'rgba(0,0,10,0.42)';
    ctx.beginPath();
    ctx.ellipse(0, 16 * scale, 12 * scale, 4 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    // 圣光光晕(带呼吸;残次品为诡异紫色)
    const rgb = defect ? '160,110,200' : ANGEL_GLOW[tier - 1];
    const breathe = 0.85 + 0.15 * Math.sin(now * 3.2 + a.id);
    const gr = (22 + tier * 5) * scale * breathe;
    const glow = ctx.createRadialGradient(0, -4, 2, 0, -4, gr);
    glow.addColorStop(0, 'rgba(' + rgb + ',0.55)');
    glow.addColorStop(0.55, 'rgba(' + rgb + ',0.16)');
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

    // 光环周围的光尘(闪烁小星点)
    for (let k = 0; k < 3; k++) {
      const ang = now * 1.8 + k * 2.1 + a.id;
      const sx = Math.cos(ang) * (11 + k * 2);
      const sy = -21 - Math.abs(Math.sin(ang * 1.3)) * 5;
      const tw = 0.35 + 0.65 * Math.abs(Math.sin(now * 6 + k * 2.1 + a.id));
      ctx.fillStyle = defect
        ? 'rgba(190,150,255,' + (tw * 0.85).toFixed(3) + ')'
        : 'rgba(255,236,170,' + (tw * 0.9).toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(sx, sy, 0.9 + tw * 1.1, 0, Math.PI * 2);
      ctx.fill();
    }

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

  // ============ 敌人(坦克 / 战斗机 / 轰炸机为深色剪影;其余为暗色军械) ============
  const ENEMY_UI = {
    infantry: { hpW: 24, hpY: -22, flashR: 12 },
    tank: { hpW: 44, hpY: -27, flashR: 22 },
    aaGun: { hpW: 40, hpY: -26, flashR: 20 },
    p51: { hpW: 36, hpY: -20, flashR: 19 },
    radar: { hpW: 44, hpY: -31, flashR: 22 },
    searchlight: { hpW: 28, hpY: -27, flashR: 16 },
    bomber: { hpW: 52, hpY: -26, flashR: 26 },
  };

  // 坦克:深色剪影 + 暗红轮廓光
  function drawTank(ctx, e) {
    ctx.fillStyle = 'rgba(0,0,8,0.5)';
    ctx.beginPath();
    ctx.ellipse(0, 15, 23, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.rotate(e.face);
    ctx.fillStyle = '#05070f';
    ctx.shadowColor = 'rgba(255,80,95,0.55)';
    ctx.shadowBlur = 9;
    // 履带
    rr(ctx, -21, -14.5, 42, 8, 3);
    ctx.fill();
    rr(ctx, -21, 6.5, 42, 8, 3);
    ctx.fill();
    // 车体
    rr(ctx, -19, -10.5, 38, 21, 4.5);
    ctx.fill();
    // 炮塔
    ctx.beginPath();
    ctx.arc(0, 0, 8.8, 0, Math.PI * 2);
    ctx.fill();
    // 炮管
    rr(ctx, 4, -2.8, 26, 5.6, 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    // 轮廓光
    ctx.strokeStyle = 'rgba(255,110,120,0.55)';
    ctx.lineWidth = 1.2;
    rr(ctx, -19, -10.5, 38, 21, 4.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 8.8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeRect(4, -2.8, 26, 5.6);
    // 履带齿纹
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 1.4;
    for (let i = -16; i <= 16; i += 6) {
      ctx.beginPath();
      ctx.moveTo(i, -13.5); ctx.lineTo(i, -7.5);
      ctx.moveTo(i, 7.5); ctx.lineTo(i, 13.5);
      ctx.stroke();
    }
    // 红色传感灯
    ctx.fillStyle = '#ff4d5e';
    ctx.shadowColor = '#ff4d5e';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 步兵:深色剪影 + 猩红护目镜
  function drawInfantry(ctx, e) {
    ctx.fillStyle = 'rgba(0,0,8,0.5)';
    ctx.beginPath();
    ctx.ellipse(0, 12, 9, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#090d1c';
    ctx.shadowColor = 'rgba(255,80,95,0.45)';
    ctx.shadowBlur = 6;
    rr(ctx, -5.5, -4, 11, 15, 3);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -9, 6.4, Math.PI, 0);
    ctx.lineTo(6.4, -7);
    ctx.lineTo(-6.4, -7);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255,110,120,0.45)';
    ctx.lineWidth = 1.2;
    rr(ctx, -5.5, -4, 11, 15, 3);
    ctx.stroke();
    // 猩红护目镜
    ctx.fillStyle = '#ff5d6e';
    ctx.shadowColor = '#ff5d6e';
    ctx.shadowBlur = 6;
    ctx.fillRect(-3.4, -7, 6.8, 1.8);
    ctx.shadowBlur = 0;
    // 步枪
    ctx.save();
    ctx.rotate(e.face);
    ctx.strokeStyle = '#05070f';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(2, -1);
    ctx.lineTo(17, -1);
    ctx.stroke();
    ctx.restore();
  }

  // 防空炮:暗色炮座 + 双联高射炮管
  function drawAaGun(ctx, e) {
    ctx.fillStyle = 'rgba(0,0,8,0.5)';
    ctx.beginPath();
    ctx.ellipse(0, 13, 20, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0a0f1e';
    ctx.strokeStyle = 'rgba(255,140,100,0.5)';
    ctx.lineWidth = 1.3;
    ctx.shadowColor = 'rgba(255,110,80,0.4)';
    ctx.shadowBlur = 6;
    rr(ctx, -16, -6, 32, 16, 4);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.stroke();
    // 轮子
    ctx.fillStyle = '#05070f';
    ctx.beginPath();
    ctx.arc(-11, 11, 5, 0, Math.PI * 2);
    ctx.arc(11, 11, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,140,100,0.45)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(-11, 11, 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(11, 11, 5, 0, Math.PI * 2);
    ctx.stroke();
    // 炮盾与双联炮管
    ctx.save();
    ctx.rotate(e.face);
    ctx.fillStyle = '#0c1124';
    ctx.strokeStyle = 'rgba(255,140,100,0.55)';
    ctx.lineWidth = 1.3;
    ctx.shadowColor = 'rgba(255,110,80,0.45)';
    ctx.shadowBlur = 6;
    ctx.beginPath();
    ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.stroke();
    ctx.fillStyle = '#05070f';
    ctx.fillRect(4, -4.2, 26, 3);
    ctx.fillRect(4, 1.2, 26, 3);
    ctx.fillRect(27, -5, 4, 4.6);
    ctx.fillRect(27, 0.4, 4, 4.6);
    // 红色瞄准灯
    ctx.fillStyle = '#ff5d6e';
    ctx.shadowColor = '#ff5d6e';
    ctx.shadowBlur = 6;
    ctx.beginPath();
    ctx.arc(0, 0, 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 雷达站:暗色车体 + 旋转天线 + 增益范围圈
  function drawRadar(ctx, e, now) {
    // 增益范围圈
    const R = e.def.auraRadius * T;
    ctx.save();
    ctx.rotate(now * 0.5);
    ctx.strokeStyle = 'rgba(255,100,110,' + (0.18 + 0.09 * Math.sin(now * 3)).toFixed(3) + ')';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 10]);
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    // 车体
    ctx.fillStyle = 'rgba(0,0,8,0.5)';
    ctx.beginPath();
    ctx.ellipse(0, 13, 20, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0a1020';
    ctx.strokeStyle = 'rgba(160,210,180,0.45)';
    ctx.lineWidth = 1.3;
    rr(ctx, -17, -2, 34, 15, 4);
    ctx.fill();
    ctx.stroke();
    rr(ctx, -17, -8, 12, 10, 3);
    ctx.fill();
    ctx.stroke();
    // 旋转天线碟
    ctx.save();
    ctx.translate(2, -8);
    ctx.rotate(now * 2.2 + e.id);
    ctx.fillStyle = '#1a2438';
    ctx.strokeStyle = 'rgba(160,210,180,0.75)';
    ctx.lineWidth = 1.4;
    ctx.shadowColor = 'rgba(120,255,190,0.45)';
    ctx.shadowBlur = 6;
    ctx.beginPath();
    ctx.ellipse(0, 0, 13, 5.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.stroke();
    ctx.strokeStyle = '#8fa8a0';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, 7);
    ctx.stroke();
    ctx.restore();
    // 顶部红灯
    ctx.fillStyle = Math.sin(now * 6 + e.id) > 0 ? '#ff4d5e' : '#5a2028';
    ctx.shadowColor = '#ff4d5e';
    ctx.shadowBlur = Math.sin(now * 6 + e.id) > 0 ? 8 : 0;
    ctx.beginPath();
    ctx.arc(10, -17, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  // 探照灯:三脚架 + 扫动的光锥
  function drawSearchlight(ctx, e, now) {
    const R = e.def.markRadius * T;
    const sweep = now * 1.1 + e.id * 1.3;
    ctx.save();
    ctx.rotate(sweep);
    const g = ctx.createLinearGradient(0, 0, R, 0);
    g.addColorStop(0, 'rgba(255,246,200,0.36)');
    g.addColorStop(1, 'rgba(255,246,200,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, R, -0.2, 0.2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    // 三脚架
    ctx.fillStyle = 'rgba(0,0,8,0.5)';
    ctx.beginPath();
    ctx.ellipse(0, 12, 12, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#141a30';
    ctx.lineWidth = 2.6;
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
    ctx.fillStyle = '#0b1024';
    ctx.strokeStyle = 'rgba(255,220,150,0.55)';
    ctx.lineWidth = 1.3;
    rr(ctx, -8, -8, 16, 12, 4);
    ctx.fill();
    ctx.stroke();
    // 灯面与闪烁
    ctx.save();
    ctx.rotate(e.face);
    const flick = 0.75 + 0.25 * Math.sin(now * 12 + e.id);
    ctx.fillStyle = 'rgba(255,246,200,' + flick.toFixed(3) + ')';
    ctx.shadowColor = '#fff6c8';
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.ellipse(8, -2, 4.2, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // P-51 战斗机:深色剪影 + 蓝白轮廓光 + 红色航灯
  function drawP51(ctx, e, now) {
    ctx.save();
    ctx.rotate(e.face);
    ctx.fillStyle = '#060916';
    ctx.shadowColor = 'rgba(110,150,255,0.55)';
    ctx.shadowBlur = 9;
    // 机翼
    ctx.beginPath();
    ctx.moveTo(-1, -2);
    ctx.lineTo(2.5, -20);
    ctx.lineTo(7.5, -20);
    ctx.lineTo(8, -2);
    ctx.lineTo(8, 2);
    ctx.lineTo(7.5, 20);
    ctx.lineTo(2.5, 20);
    ctx.lineTo(-1, 2);
    ctx.closePath();
    ctx.fill();
    // 机身
    ctx.beginPath();
    ctx.ellipse(0, 0, 17, 5.4, 0, 0, Math.PI * 2);
    ctx.fill();
    // 尾翼
    ctx.beginPath();
    ctx.moveTo(-11, -2);
    ctx.lineTo(-16.5, -8.5);
    ctx.lineTo(-9.5, -2);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    // 轮廓光
    ctx.strokeStyle = 'rgba(140,180,255,0.55)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.ellipse(0, 0, 17, 5.4, 0, 0, Math.PI * 2);
    ctx.stroke();
    // 座舱微光
    ctx.fillStyle = 'rgba(111,232,255,0.85)';
    ctx.beginPath();
    ctx.ellipse(2.5, 0, 4.2, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();
    // 螺旋桨
    ctx.strokeStyle = 'rgba(180,200,255,0.45)';
    ctx.lineWidth = 2;
    const pr = 9 + Math.sin(now * 40 + e.id) * 2;
    ctx.beginPath();
    ctx.moveTo(17, -pr);
    ctx.lineTo(17, pr);
    ctx.stroke();
    // 翼尖红色航灯
    ctx.fillStyle = '#ff4d5e';
    ctx.shadowColor = '#ff4d5e';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.arc(5, -20, 1.9, 0, Math.PI * 2);
    ctx.arc(5, 20, 1.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 轰炸机:深色剪影 + 暗红轮廓光 + 机腹炸弹
  function drawBomber(ctx, e, now) {
    ctx.save();
    ctx.rotate(e.face);
    ctx.fillStyle = '#05070f';
    ctx.shadowColor = 'rgba(255,90,95,0.5)';
    ctx.shadowBlur = 10;
    // 机翼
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
    // 发动机舱
    rr(ctx, -8, -15, 16, 6, 3);
    ctx.fill();
    rr(ctx, -8, 9, 16, 6, 3);
    ctx.fill();
    // 机身
    ctx.beginPath();
    ctx.ellipse(0, 0, 25, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    // 尾翼
    ctx.beginPath();
    ctx.moveTo(-18, -3);
    ctx.lineTo(-25, -13);
    ctx.lineTo(-14, -3);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-18, 3);
    ctx.lineTo(-25, 13);
    ctx.lineTo(-14, 3);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    // 轮廓光
    ctx.strokeStyle = 'rgba(255,110,115,0.5)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(0, 0, 25, 8, 0, 0, Math.PI * 2);
    ctx.stroke();
    // 发动机螺旋桨
    ctx.strokeStyle = 'rgba(200,205,230,0.4)';
    ctx.lineWidth = 2;
    const pr = 6 + Math.sin(now * 36 + e.id) * 1.5;
    ctx.beginPath();
    ctx.moveTo(8, -12 - pr);
    ctx.lineTo(8, -12 + pr);
    ctx.moveTo(8, 12 - pr);
    ctx.lineTo(8, 12 + pr);
    ctx.stroke();
    // 座舱微光
    ctx.fillStyle = 'rgba(111,232,255,0.8)';
    ctx.beginPath();
    ctx.ellipse(12, 0, 5.5, 3.0, 0, 0, Math.PI * 2);
    ctx.fill();
    // 红色机徽
    ctx.fillStyle = '#ff4d5e';
    ctx.shadowColor = '#ff4d5e';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.arc(-4, 0, 2.6, 0, Math.PI * 2);
    ctx.fill();
    // 机腹炸弹
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#141a2c';
    ctx.beginPath();
    ctx.ellipse(4, -6, 5.5, 2.3, 0, 0, Math.PI * 2);
    ctx.ellipse(4, 6, 5.5, 2.3, 0, 0, Math.PI * 2);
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
      ctx.fillStyle = 'rgba(0,0,10,0.32)';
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
    drawHpBar(ctx, 0, ui.hpY, ui.hpW, e.hp / e.maxHp, '#ff5c6c');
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
      ctx.shadowBlur = 12;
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
      ctx.shadowColor = r.color;
      ctx.shadowBlur = 8;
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
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 5;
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
      ctx.strokeStyle = 'rgba(4,6,20,0.9)';
      ctx.strokeText(f.text, fx, fy);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, fx, fy);
    }
    ctx.restore();
  }

  function drawToast(ctx, sim, view) {
    if (!sim.msg) return;
    const cam = (view && view.cam) || { zoom: 1, x: 0, y: 0 };
    const vis = (view && view.vis) || { x0: 0, y0: 0, x1: W, y1: H };
    const z = cam.zoom || 1;
    // 提示条固定显示在当前可见区域的顶部中央(不随相机缩放/裁剪而偏移)
    const cxWorld = (((vis.x0 + vis.x1) / 2) - cam.x) / z;
    const topWorld = (vis.y0 - cam.y) / z;
    const inv = 1 / z;
    ctx.save();
    ctx.translate(cxWorld, topWorld);
    ctx.scale(inv, inv);
    ctx.font = 'bold 20px "STKaiti","KaiTi","Songti SC",Georgia,serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(sim.msg).width + 52;
    ctx.globalAlpha = Math.min(1, sim.msgTimer / 0.4);
    rr(ctx, -tw / 2, 14, tw, 40, 20);
    ctx.fillStyle = 'rgba(8,10,32,0.86)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(150,180,255,0.75)';
    ctx.lineWidth = 1.5;
    ctx.shadowColor = '#7fb4ff';
    ctx.shadowBlur = 12;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#fff0c2';
    ctx.fillText(sim.msg, 0, 34);
    ctx.restore();
  }

  G.Renderer = Renderer;
  G.RENDER_INFO = { M: M, W: W, H: H };
})(typeof window !== 'undefined' ? window : globalThis);
