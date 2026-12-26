// js/main.js
// 主循环、输入处理(鼠标 / 键盘)与 UI 绑定
(function (G) {
  'use strict';
  const CFG = G.CONFIG;
  const T = CFG.TILE;
  const M = CFG.MARGIN;

  // SVG 轮廓图标(与画布共用 js/icons.js 中的路径与配色)
  function iconColor(type) {
    return (G.ICON_COLORS && G.ICON_COLORS[type]) || '#ffe27a';
  }
  function iconSvg(type, cls) {
    const ic = G.GAME_ICONS && G.GAME_ICONS[type];
    if (!ic) return '';
    let inner = '';
    for (const d of ic.fills) inner += '<path d="' + d + '" fill="currentColor" fill-rule="evenodd"/>';
    for (const ln of (ic.lines || [])) {
      inner += '<path d="' + ln.d + '" fill="none" stroke="' + (ln.cut ? 'rgba(7,9,26,0.8)' : 'currentColor') +
        '" stroke-width="' + ln.w + '" stroke-linecap="round" stroke-linejoin="round"/>';
    }
    for (const c of (ic.circles || [])) {
      inner += '<circle cx="' + c[0] + '" cy="' + c[1] + '" r="' + c[2] + '" fill="currentColor"/>';
    }
    return '<svg class="icon-svg ' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true">' + inner + '</svg>';
  }

  // ---------- DOM 引用 ----------
  const canvas = document.getElementById('game');
  const overlay = document.getElementById('overlay');
  const sidebar = document.getElementById('sidebar');
  const buildMenuEl = document.getElementById('build-menu');
  const infoPanelEl = document.getElementById('info-panel');
  const recipeListEl = document.getElementById('recipe-list');
  const hpBarEl = document.getElementById('hud-hp-bar');
  const purityBarEl = document.getElementById('hud-purity-bar');
  const btnPause = document.getElementById('btn-pause');
  const btnNextWave = document.getElementById('btn-next-wave');
  const btnRestart = document.getElementById('btn-restart');
  const btnSpeed1 = document.getElementById('btn-speed-1');
  const btnSpeed2 = document.getElementById('btn-speed-2');
  const btnSpeed3 = document.getElementById('btn-speed-3');
  // 触屏工具栏按钮(手机 / 平板)
  const tbPan = document.getElementById('tb-pan');
  const tbRotate = document.getElementById('tb-rotate');
  const tbDemolish = document.getElementById('tb-demolish');
  const tbCancel = document.getElementById('tb-cancel');
  const tbZoomIn = document.getElementById('tb-zoom-in');
  const tbZoomOut = document.getElementById('tb-zoom-out');
  const tbFit = document.getElementById('tb-fit');
  const tbFitLabel = document.getElementById('tb-fit-label');
  const tbUndo = document.getElementById('tb-undo');
  // 手机端:底部可折叠「建造/信息」面板 + 可拖动操作悬浮窗
  const sheetEl = document.getElementById('sidebar');
  const sheetToggle = document.getElementById('sheet-toggle');
  const sheetSummary = document.getElementById('sheet-summary');
  const touchFloat = document.getElementById('touch-float');
  const tfHandle = document.getElementById('tf-handle');
  const tfToggle = document.getElementById('tf-toggle');
  const stageEl = document.getElementById('stage');
  const wrapEl = document.getElementById('stage-wrap');
  // 音效(Web Audio 合成,见 js/audio.js)与总音量 / 静音控件
  const audio = new G.AudioFX();
  const btnMute = document.getElementById('btn-mute');
  const volSlider = document.getElementById('volume-slider');

  // ---------- 游戏状态 ----------
  const state = {
    world: null,
    sim: null,
    renderer: null,
    paused: false,
    speed: 1,
    started: false,       // 是否已点击「开始铸造」
    gameOverShown: false,
    acc: 0,
    buildButtons: {},
    hudCache: {},
    view: {
      tool: null,         // 当前选中的建筑类型;null = 选择模式
      dir: 0,             // 建造朝向(0 右 / 1 下 / 2 左 / 3 上)
      beltTier: 1,        // 当前选中的传送带等级(1~3)
      selected: null,     // 选中的建筑对象
      selectedCore: false,
      hover: null,        // 鼠标所在格 {x, y}
      drag: null,         // 传送带连铺拖拽 {type:'belt', last:{x,y}, stroke}
      rightDrag: false,   // 拆除工具(左键)拖动拆除中
      rightPending: null, // 鼠标右键按下待抬起确认(未滑动才视为右键单击,避免与浏览器右键手势冲突)
      pendingTunnel: null, // 地下隧道:已放置待配对的入口 {x, y, dir}
      previewDir: null,   // 拖拽 / 隧道预览时的虚影朝向(覆盖 view.dir)
      blockedMarks: [],   // 拖拽遇到阻挡格时的红色 ✕ 标记 [{x, y, until}]
      undoStack: [],      // 整段撤销栈(每段传送带铺设一条记录)
      panMode: false,     // 触屏「移动视图」模式:拖动平移,双指捏合缩放
      fit: null,          // 手机地图显示方式:null=自动(竖屏全览/横屏铺满)、'cover' 铺满、'contain' 全览
      pendingTap: null,   // 选择模式下的触屏手势(轻点选中 / 滑动平移 / 双指缩放)
      cam: { zoom: 1, x: 0, y: 0 },   // 视图相机(仅影响显示,不影响逻辑)
      activePointer: null,            // 当前按下的指针 id(兼容触屏拖拽)
      activeButton: 0,
      panDrag: null,                  // 平移 / 捏合拖拽状态
      touches: new Map(),             // 移动模式下按在画布上的触点
      recipe: {           // 各设备放置时使用的配方
        furnace: 'halo',
        wingMachine: 'wings',
        boneAltar: 'skeleton',
        foundry: 'seraphT1',
      },
      canPlace: false,
      ghostGlyph: '',
    },
  };

  // ---------- 音效观察(只读检测状态变化来触发音效,不修改任何游戏数据) ----------
  const ANGEL_BEAM_COLORS = new Set(Object.keys(CFG.ANGELS).map((k) => CFG.ANGELS[k].beamColor));
  let audioObs = { wave: 0, kills: 0, seenBeams: new WeakSet(), produced: new Map() };

  function resetAudioObs() {
    audioObs = { wave: 0, kills: 0, seenBeams: new WeakSet(), produced: new Map() };
  }

  // 音效控件 UI 刷新(静音按钮图标、音量滑块)
  function refreshAudioUI() {
    if (btnMute) {
      btnMute.textContent = audio.enabled ? '🔊' : '🔇';
      btnMute.classList.toggle('muted', !audio.enabled);
      btnMute.setAttribute('aria-pressed', String(!audio.enabled));
    }
    if (volSlider) {
      const v = Math.round(audio.volume * 100);
      if (Number(volSlider.value) !== v) volSlider.value = String(v);
    }
  }

  function observeAudioEvents() {
    const sim = state.sim;
    const w = state.world;
    if (!sim || !w) return;
    if (!state.started) { audio.setHum(false); return; }
    const obs = audioObs;
    // 敌方波次来袭 → 警报
    if (sim.wave !== obs.wave) {
      obs.wave = sim.wave;
      if (sim.phase === 'spawning') audio.alarm();
    }
    // 敌人被击毁 → 噪声爆裂
    if (sim.kills > obs.kills) {
      obs.kills = sim.kills;
      audio.kill();
    }
    // 天使发射圣光 → 扫频(按光束颜色识别天使光束)
    for (let i = 0; i < sim.beams.length; i++) {
      const bm = sim.beams[i];
      if (obs.seenBeams.has(bm)) continue;
      obs.seenBeams.add(bm);
      if (ANGEL_BEAM_COLORS.has(bm.color)) audio.beam();
    }
    // 铸造完成 → 上行和弦;并统计是否有设备在采料/生产(驱动低频嗡嗡声)
    let working = false;
    w.buildings.forEach((b) => {
      if (b.type === 'extractor') {
        if (b.working || b.buffer.length > 0) working = true;
        return;
      }
      if (b.type === 'belt') return;
      if (b.working || b.crafting) working = true;
      if (typeof b.produced === 'number') {
        const prev = obs.produced.get(b.id) || 0;
        if (b.produced > prev) {
          obs.produced.set(b.id, b.produced);
          if (b.type === 'foundry') audio.foundryDone();
        } else if (prev === 0) {
          obs.produced.set(b.id, 0);
        }
      }
    });
    audio.setHum(working && !state.paused && !sim.gameOver);
  }

  // ---------- 小工具 ----------
  function setText(id, text) {
    if (state.hudCache[id] === text) return;
    state.hudCache[id] = text;
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  function dirFromDelta(dx, dy) {
    if (dx === 1) return 0;
    if (dy === 1) return 1;
    if (dx === -1) return 2;
    return 3;
  }

  function recipeFor(type) {
    const def = CFG.DEVICES[type];
    if (!def.recipes) return null;
    return state.view.recipe[type] || def.recipes[0];
  }

  // 配方的可读文本:圣光尘×2 + 黄金泪×1 → 光环×1 · 2.4s
  function recipeFormula(rid) {
    const r = CFG.RECIPES[rid];
    const ins = Object.keys(r.inputs).map((k) => CFG.ITEMS[k].name + '×' + r.inputs[k]).join(' + ');
    let out;
    if (r.output.type === 'item') out = CFG.ITEMS[r.output.id].name + '×' + r.output.count;
    else out = CFG.ANGELS[r.output.id].name + '×' + r.output.count;
    let tail = ' · ' + r.time + 's';
    if (r.purityCost) tail += ' · 纯度-' + r.purityCost;
    return ins + ' → ' + out + tail;
  }

  // ---------- 新游戏 / 重开 ----------
  function newGame() {
    const world = new G.World();
    state.world = world;
    state.sim = new G.Simulation(world);
    state.renderer.setWorld(world);
    const v = state.view;
    v.tool = null;
    v.dir = 0;
    v.selected = null;
    v.selectedCore = false;
    v.hover = null;
    v.drag = null;
    v.rightDrag = false;
    v.canPlace = false;
    v.ghostGlyph = '';
    v.panMode = false;
    v.pendingTap = null;
    v.rightPending = null;
    v.rightDrag = false;
    v.pendingTunnel = null;
    v.previewDir = null;
    v.blockedMarks = [];
    v.undoStack = [];
    v.cam.zoom = 1;
    v.cam.x = 0;
    v.cam.y = 0;
    v.panDrag = null;
    v.touches.clear();
    v.activePointer = null;
    v.activeButton = 0;
    clampCamera();
    resetAudioObs();
    audio.setHum(false);
    state.paused = false;
    state.speed = 1;
    state.acc = 0;
    state.gameOverShown = false;
    state.hudCache = {};
    updateBuildStates();
    refreshInfoPanel();
    updateHud();
  }

  // ---------- 建造 / 拆除 ----------
  // 建造造价(传送带按等级计价)
  function buildCost(type, tier) {
    if (type === 'belt') {
      const t = Math.max(1, Math.min(CFG.BELT_LEVELS.length, tier || state.view.beltTier || 1));
      return CFG.BELT_LEVELS[t - 1].cost;
    }
    return CFG.DEVICES[type].cost;
  }

  // ---------- 整段撤销 / 阻挡标记 / 格子状态 ----------
  function strokePlace(stroke, b, cost) {
    if (!stroke) return;
    stroke.actions.push({ kind: 'place', x: b.x, y: b.y, cost: cost });
    stroke.placed[b.x + ',' + b.y] = true;
  }
  function strokeDir(stroke, b, prevDir) {
    if (!stroke || prevDir === b.dir) return;
    stroke.actions.push({ kind: 'dir', x: b.x, y: b.y, prevDir: prevDir });
  }
  function strokeUpgrade(stroke, x, y, prevTier, prevSpeed, cost) {
    if (!stroke) return;
    stroke.actions.push({ kind: 'upgrade', x: x, y: y, prevTier: prevTier, prevSpeed: prevSpeed, cost: cost });
  }
  function pushUndoStroke(stroke) {
    if (!stroke || !stroke.actions.length) return;
    const v = state.view;
    v.undoStack.push(stroke);
    if (v.undoStack.length > 40) v.undoStack.shift();
  }
  // 某格是否属于本段铺设(本段放置的格子,或拖拽起始格)
  function isStrokeCell(stroke, x, y) {
    if (!stroke) return false;
    return !!stroke.placed[x + ',' + y] || stroke.startKey === x + ',' + y;
  }

  // 整段撤销上一段传送带铺设(移除本段放置的格子并返还花费,恢复被转向 / 升级的传送带)
  function undoLastStroke() {
    const v = state.view;
    const stroke = v.undoStack.pop();
    if (!stroke || !state.world) {
      if (state.sim) state.sim.notify('没有可撤销的铺设记录');
      return;
    }
    const w = state.world;
    let removed = 0;
    let refund = 0;
    for (let i = stroke.actions.length - 1; i >= 0; i--) {
      const a = stroke.actions[i];
      if (a.kind === 'place') {
        const b = w.getBuilding(a.x, a.y);
        if (b && b.type === 'belt') {
          w.removeBuilding(a.x, a.y);
          if (v.selected === b) v.selected = null;
          removed++;
          refund += a.cost;
        }
      } else if (a.kind === 'dir') {
        const b = w.getBuilding(a.x, a.y);
        if (b && b.type === 'belt') b.dir = a.prevDir;
      } else if (a.kind === 'upgrade') {
        const b = w.getBuilding(a.x, a.y);
        if (b && b.type === 'belt') {
          b.tier = a.prevTier;
          b.speed = a.prevSpeed;
          refund += a.cost;
        }
      }
    }
    if (refund > 0) state.sim.addFaith(refund);
    state.sim.notify('已撤销上一段传送带:移除 ' + removed + ' 格' + (refund > 0 ? ',返还 ✦' + refund : ''));
    audio.demolish();
    updateBuildStates();
    refreshInfoPanel();
  }

  // 拖拽遇到阻挡格:红色 ✕ 标记(短暂显示)
  function markBlocked(x, y) {
    const v = state.view;
    const until = performance.now() / 1000 + 1.6;
    for (const m of v.blockedMarks) {
      if (m.x === x && m.y === y) { m.until = until; return; }
    }
    v.blockedMarks.push({ x: x, y: y, until: until });
    if (v.blockedMarks.length > 40) v.blockedMarks.shift();
  }

  // 悬停格状态:可建造 / 被占用 / 地形阻挡
  function cellStatus(x, y) {
    const w = state.world;
    if (!w || !w.inBounds(x, y)) return { kind: 'terrain', html: '<b class="st-bad">地形阻挡</b>' };
    if (w.isObstacle(x, y)) return { kind: 'terrain', html: '<b class="st-bad">地形阻挡</b>(圣域岩柱)' };
    if (w.isCore(x, y)) return { kind: 'occupied', html: '<b class="st-occ">被占用</b>(工坊核心)' };
    const b = w.getBuilding(x, y);
    if (b) return { kind: 'occupied', html: '<b class="st-occ">被占用</b>(' + b.def.name + ')' };
    const resId = w.getResource(x, y);
    if (resId) return { kind: 'occupied', html: '<b class="st-occ">仅采料机可建</b> · 矿点(' + CFG.RESOURCES[resId].name + ')' };
    return { kind: 'ok', html: '<b class="st-ok">可建造</b>' };
  }

  function placeBuilding(type, x, y, dir, recipeId, tier, opts, stroke, silent) {
    const w = state.world;
    const sim = state.sim;
    if (!w.inBounds(x, y) || w.isCore(x, y) || w.isObstacle(x, y) || w.getBuilding(x, y)) {
      if (!silent) {
        sim.notify(w.isObstacle(x, y) ? '地形阻挡,无法建造' : '这里无法建造');
        audio.fail();
      }
      return { ok: false, reason: w.isObstacle(x, y) ? 'terrain' : 'occupied' };
    }
    // 矿点(原料格)只能放采料机:传送带 / 隧道 / 加工设备等一律不可放在矿点上
    if (type !== 'extractor' && w.getResource(x, y)) {
      if (!silent) {
        sim.notify('矿点上不能建造(仅采料机可放在矿点上)');
        audio.fail();
      }
      return { ok: false, reason: 'resource' };
    }
    if (type === 'extractor' && !w.getResource(x, y)) {
      if (!silent) {
        sim.notify('采料机只能放在矿点上');
        audio.fail();
      }
      return { ok: false, reason: 'no-resource' };
    }
    const beltTier = type === 'belt'
      ? Math.max(1, Math.min(CFG.BELT_LEVELS.length, tier || state.view.beltTier || 1))
      : 0;
    const cost = buildCost(type, beltTier);
    if (!sim.canAfford(cost)) {
      if (!silent) {
        sim.notify('信仰配额不足(需要 ' + cost + ')');
        audio.fail();
      }
      return { ok: false, reason: 'faith' };
    }
    sim.spend(cost);
    const b = w.createBuilding(type, x, y, dir, recipeId, opts);
    audio.ding();   // 放置成功:清脆「叮」
    if (type === 'belt') {
      b.tier = beltTier;
      b.speed = CFG.BELT_LEVELS[beltTier - 1].speed;
      strokePlace(stroke, b, cost);
    }
    return { ok: true, building: b };
  }

  // 地下隧道放置:第一次点击放入口,第二次沿箭头方向 2~maxSpan 格放出口(中间格不占用)
  function handleTunnelClick(x, y) {
    const v = state.view;
    const w = state.world;
    const sim = state.sim;
    const def = CFG.DEVICES.tunnel;
    if (!w.inBounds(x, y) || w.isCore(x, y) || w.isObstacle(x, y) || w.getBuilding(x, y)) {
      sim.notify(w.isObstacle(x, y) ? '地形阻挡,无法放置隧道' : '这里无法放置隧道');
      audio.fail();
      return;
    }
    if (w.getResource(x, y)) {
      sim.notify('矿点上不能放置隧道(仅采料机可放在矿点上)');
      audio.fail();
      return;
    }
    if (!v.pendingTunnel) {
      const res = placeBuilding('tunnel', x, y, v.dir, null, 1, { role: 'in' });
      if (res.ok) {
        v.pendingTunnel = { x: x, y: y, dir: v.dir };
        v.selected = null;
        v.selectedCore = false;
        sim.notify('已放置隧道入口,请在箭头方向 2~' + def.maxSpan + ' 格处点击放置出口');
      }
      return;
    }
    const pt = v.pendingTunnel;
    const d = CFG.DIRS[pt.dir];
    const dx = x - pt.x, dy = y - pt.y;
    const dist = dx * d.x + dy * d.y;
    const aligned = (d.x !== 0) ? (dy === 0 && dx * d.x > 0) : (dx === 0 && dy * d.y > 0);
    if (!aligned || dist < 2 || dist > def.maxSpan) {
      sim.notify('出口必须位于入口箭头方向的 2~' + def.maxSpan + ' 格直线上');
      audio.fail();
      return;
    }
    const res = placeBuilding('tunnel', x, y, pt.dir, null, 1, { role: 'out' });
    if (res.ok) {
      v.pendingTunnel = null;
      sim.notify('地下隧道已连通(' + dist + ' 格):物料从入口直达出口,中间格不占用');
    }
  }

  function demolishAt(x, y) {
    const w = state.world;
    const sim = state.sim;
    const b = w.getBuilding(x, y);
    if (!b) return false;
    if (zombieSelected(b)) state.view.selected = null;
    w.removeBuilding(x, y);
    audio.demolish();
    const refund = Math.floor(b.def.cost * CFG.REFUND_RATE);
    sim.addFaith(refund);
    sim.addFloatText(x + 0.5, y + 0.3, '+' + refund + ' 返还', '#b8e986');
    return true;
  }

  // 用于判断选中的建筑是否还在世界里(即使已被移除,引用不会自动清空)
  function zombieSelected(b) {
    return !state.world.getBuilding(b.x, b.y) || state.world.getBuilding(b.x, b.y) !== b;
  }

  // 检查当前光标位置能否放置工具(同时计算预览虚影朝向)
  function updateGhostInfo() {
    const v = state.view;
    v.canPlace = false;
    v.ghostGlyph = '';
    v.previewDir = null;
    if (!v.tool || !v.hover || v.panMode) return;
    if (v.tool === 'demolish') return;   // 拆除工具只显示红色 ✕ 预览
    const w = state.world;
    const x = v.hover.x;
    const y = v.hover.y;
    const existing = w.getBuilding(x, y);
    // 拖拽铺传送带中:预览虚影方向跟随拖动路径;被占用 / 地形阻挡 / 短路时显示红色,不可放置
    if (v.tool === 'belt' && v.drag && v.drag.last) {
      const dl = v.drag.last;
      const dx = x - dl.x, dy = y - dl.y;
      v.previewDir = (Math.abs(dx) + Math.abs(dy) === 1 && w.inBounds(x, y)) ? dirFromDelta(dx, dy) : v.dir;
      v.canPlace = w.isBuildable(x, y) && !existing && !w.getResource(x, y) && state.sim.canAfford(buildCost('belt'));
      return;
    }
    // 地下隧道:未放入口时预览入口;已放入口时按出口规则判定(同一直线、2~maxSpan 格)
    if (v.tool === 'tunnel') {
      const def = CFG.DEVICES.tunnel;
      if (!v.pendingTunnel) {
        v.canPlace = w.isBuildable(x, y) && !existing && !w.getResource(x, y) && state.sim.canAfford(def.cost);
      } else {
        const pt = v.pendingTunnel;
        const d = CFG.DIRS[pt.dir];
        const dx = x - pt.x, dy = y - pt.y;
        const dist = dx * d.x + dy * d.y;
        const aligned = (d.x !== 0) ? (dy === 0 && dx * d.x > 0) : (dx === 0 && dy * d.y > 0);
        v.previewDir = pt.dir;
        v.canPlace = aligned && dist >= 2 && dist <= def.maxSpan && w.isBuildable(x, y) && !existing && !w.getResource(x, y) && state.sim.canAfford(def.cost);
      }
      return;
    }
    let ok = w.isBuildable(x, y) && !existing;
    if (ok && v.tool === 'extractor') {
      if (!w.getResource(x, y)) ok = false;
    } else if (ok && w.getResource(x, y)) {
      ok = false;   // 矿点只能放采料机
    }
    if (ok && !state.sim.canAfford(buildCost(v.tool))) ok = false;
    // 已存在同类型设备时,点击可切换配方 / 升级传送带 / 从该格继续拖拽,预览也显示为可点
    if (!ok && existing && existing.type === v.tool) {
      if (existing.def.recipes && existing.def.recipes.length > 1) ok = true;
      else if (existing.type === 'belt') ok = true;
    }
    v.canPlace = ok;
  }

  // ---------- 工具选择 ----------
  function selectTool(type) {
    const v = state.view;
    v.tool = (v.tool === type) ? null : type;
    v.panMode = false;
    v.panDrag = null;
    v.pendingTap = null;
    v.rightPending = null;
    v.pendingTunnel = null;
    v.touches.clear();
    v.drag = null;
    v.rightDrag = false;
    v.selected = null;
    v.selectedCore = false;
    // 选择建筑工具 → 建造音(方波 180→420Hz);取消 / 拆除等 → 普通点击音
    if (v.tool && v.tool !== 'demolish') audio.build();
    else audio.click();
    updateBuildStates();
    refreshInfoPanel();
  }

  // 触屏:开关「移动视图」模式(拖动画布平移,双指捏合缩放)
  function togglePanMode() {
    const v = state.view;
    v.panMode = !v.panMode;
    v.tool = null;
    v.drag = null;
    v.rightDrag = false;
    v.rightPending = null;
    v.panDrag = null;
    v.pendingTap = null;
    v.pendingTunnel = null;
    v.touches.clear();
    v.activePointer = null;
    v.activeButton = 0;
    v.selected = null;
    v.selectedCore = false;
    updateBuildStates();
    refreshInfoPanel();
  }

  // 触屏:清空当前工具与选择,回到「选择」模式
  function clearTools() {
    const v = state.view;
    v.tool = null;
    v.panMode = false;
    v.drag = null;
    v.rightDrag = false;
    v.rightPending = null;
    v.panDrag = null;
    v.pendingTap = null;
    v.pendingTunnel = null;
    v.touches.clear();
    v.activePointer = null;
    v.activeButton = 0;
    v.selected = null;
    v.selectedCore = false;
    updateBuildStates();
    refreshInfoPanel();
  }

  // 是否处于手机 / 窄屏布局
  function isMobileLayout() {
    return window.matchMedia('(max-width: 1100px)').matches;
  }

  // 手机地图显示方式:
  //   自动(null):竖屏 → 全览(整张地图完整显示,不裁剪);横屏 → 铺满(等比放大铺满屏幕,裁剪较少)
  //   也可通过悬浮窗「⛶」按钮手动切换 'cover' 铺满 / 'contain' 全览
  function effectiveFit(w, h) {
    const f = state.view.fit;
    if (f === 'cover' || f === 'contain') return f;
    return (w / h) >= 1.15 ? 'cover' : 'contain';
  }

  function updateFitBtn() {
    if (!tbFitLabel || !wrapEl) return;
    const r = wrapEl.getBoundingClientRect();
    const eff = effectiveFit(Math.max(1, r.width), Math.max(1, r.height));
    const txt = eff === 'cover' ? '铺满' : '全览';
    if (tbFitLabel.textContent !== txt) tbFitLabel.textContent = txt;
    if (tbFit) tbFit.classList.toggle('active', eff === 'cover');
  }

  // 手机 / 窄屏:按 全览(contain)或 铺满(cover)计算画布显示尺寸
  function layoutCanvas() {
    if (!wrapEl) return;
    if (isMobileLayout()) {
      const r = wrapEl.getBoundingClientRect();
      const w = Math.max(120, r.width);
      const h = Math.max(120, r.height);
      const fit = effectiveFit(w, h);
      const sc = (fit === 'cover')
        ? Math.max(w / canvas.width, h / canvas.height)
        : Math.min(w / canvas.width, h / canvas.height);
      canvas.style.width = Math.max(1, Math.floor(canvas.width * sc)) + 'px';
      canvas.style.height = Math.max(1, Math.floor(canvas.height * sc)) + 'px';
      canvas.style.maxWidth = 'none';
      canvas.style.maxHeight = 'none';
    } else {
      canvas.style.width = '';
      canvas.style.height = '';
      canvas.style.maxWidth = '';
      canvas.style.maxHeight = '';
    }
    clampCamera();
    updateFitBtn();
  }

  // 切换 全览 / 铺满(仅手机 / 窄屏生效)
  function toggleFit() {
    const v = state.view;
    if (!wrapEl) return;
    const r = wrapEl.getBoundingClientRect();
    const eff = effectiveFit(Math.max(1, r.width), Math.max(1, r.height));
    v.fit = (eff === 'cover') ? 'contain' : 'cover';
    v.cam.zoom = 1;
    v.cam.x = 0;
    v.cam.y = 0;
    layoutCanvas();
  }

  // 平移 / 捏合手势的统一处理(移动模式与选择模式共用)
  // pinchOnly=true 时不允许单指平移(由调用方单独处理轻点 / 滑动)
  function handleViewGesture(e, p, pinchOnly) {
    const v = state.view;
    if (e.pointerType === 'touch' && p) v.touches.set(e.pointerId, { x: p.px, y: p.py });
    const pd = v.panDrag;
    if (!pd) return;
    const cam = v.cam;
    if (v.touches.size >= 2) {
      // 双指捏合:按两指距离缩放,并按中点移动跟随平移
      const pts = Array.from(v.touches.values());
      const a = pts[0], b = pts[1];
      const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      if (!pd.pinch) {
        pd.pinch = { dist: dist, midX: mx, midY: my, zoom: cam.zoom, camX: cam.x, camY: cam.y };
        return;
      }
      const p0 = pd.pinch;
      const nz = Math.max(1, Math.min(3, p0.zoom * dist / p0.dist));
      cam.zoom = nz;
      cam.x = p0.midX - (p0.midX - p0.camX) * (nz / p0.zoom) + (mx - p0.midX);
      cam.y = p0.midY - (p0.midY - p0.camY) * (nz / p0.zoom) + (my - p0.midY);
      clampCamera();
    } else if (!pinchOnly && p && e.pointerId === pd.pointerId) {
      cam.x = pd.camX + (p.px - pd.px);
      cam.y = pd.camY + (p.py - pd.py);
      clampCamera();
    }
  }

  // 相机(缩放 / 平移视图,仅影响画布显示)
  // 可见窗口可能因 cover 裁剪而小于整张画布,这里按实际可见区域限制相机,避免平移时露出画布外空白
  function clampCamera() {
    const cam = state.view.cam;
    const vis = { x0: 0, y0: 0, x1: canvas.width, y1: canvas.height };
    if (wrapEl) {
      const wr = wrapEl.getBoundingClientRect();
      const cr = canvas.getBoundingClientRect();
      if (wr.width > 0 && wr.height > 0 && cr.width > 0 && cr.height > 0) {
        const vx0 = (wr.left - cr.left) / cr.width * canvas.width;
        const vy0 = (wr.top - cr.top) / cr.height * canvas.height;
        const visW = wr.width / cr.width * canvas.width;
        const visH = wr.height / cr.height * canvas.height;
        const x0 = Math.max(0, vx0);
        const y0 = Math.max(0, vy0);
        const x1 = Math.min(canvas.width, vx0 + visW);
        const y1 = Math.min(canvas.height, vy0 + visH);
        vis.x0 = x0;
        vis.y0 = y0;
        vis.x1 = Math.max(x1, x0 + 1);
        vis.y1 = Math.max(y1, y0 + 1);
      }
    }
    const z = cam.zoom;
    // 画面显示位置 = z * 世界坐标 + cam.x;让世界边缘始终盖住可见窗口
    const minX = vis.x1 - canvas.width * z;
    const maxX = vis.x0;
    cam.x = (minX <= maxX) ? Math.min(maxX, Math.max(minX, cam.x)) : (minX + maxX) / 2;
    const minY = vis.y1 - canvas.height * z;
    const maxY = vis.y0;
    cam.y = (minY <= maxY) ? Math.min(maxY, Math.max(minY, cam.y)) : (minY + maxY) / 2;
    state.view.vis = vis;
  }

  function setZoom(z, anchorX, anchorY) {
    const cam = state.view.cam;
    const ax = (anchorX == null) ? canvas.width / 2 : anchorX;
    const ay = (anchorY == null) ? canvas.height / 2 : anchorY;
    let nz = Math.max(1, Math.min(3, z));
    if (Math.abs(nz - 1) < 0.08) nz = 1;
    if (nz === cam.zoom) return;
    cam.x = ax - (ax - cam.x) * (nz / cam.zoom);
    cam.y = ay - (ay - cam.y) * (nz / cam.zoom);
    cam.zoom = nz;
    clampCamera();
  }

  // ---------- 输入(鼠标 + 触屏) ----------
  // 事件 → 画布像素坐标(不经过相机变换,用于平移 / 捏合)
  // 注:手机端画布会以 cover 方式超出舞台并被裁剪,「inside」以可见舞台区域为准
  function canvasPosFromEvent(e) {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    const wr = wrapEl ? wrapEl.getBoundingClientRect() : r;
    return {
      px: (e.clientX - r.left) / r.width * canvas.width,
      py: (e.clientY - r.top) / r.height * canvas.height,
      inside: e.clientX >= wr.left && e.clientX <= wr.right && e.clientY >= wr.top && e.clientY <= wr.bottom,
    };
  }

  // 事件 → 网格坐标(先按相机缩放换回世界像素)
  function cellFromEvent(e) {
    const p = canvasPosFromEvent(e);
    if (!p || !p.inside) return null;
    const cam = state.view.cam;
    const wx = (p.px - cam.x) / cam.zoom;
    const wy = (p.py - cam.y) / cam.zoom;
    return {
      x: Math.floor((wx - M) / T),
      y: Math.floor((wy - M) / T),
    };
  }

  function onPointerDown(e) {
    if (!state.started || state.sim.gameOver) return;
    const v = state.view;
    const w = state.world;
    const sim = state.sim;

    // 「移动视图」模式:单指拖动平移,双指捏合缩放(用于触屏)
    if (v.panMode) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const p = canvasPosFromEvent(e);
      if (!p) return;
      if (e.pointerType === 'touch') v.touches.set(e.pointerId, { x: p.px, y: p.py });
      v.activePointer = e.pointerId;
      v.panDrag = { pointerId: e.pointerId, px: p.px, py: p.py, camX: v.cam.x, camY: v.cam.y, pinch: null };
      if (v.touches.size >= 2) {
        const pts = Array.from(v.touches.values());
        const a = pts[0], b = pts[1];
        v.panDrag.pinch = {
          dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
          midX: (a.x + b.x) / 2, midY: (a.y + b.y) / 2,
          zoom: v.cam.zoom, camX: v.cam.x, camY: v.cam.y,
        };
      }
      return;
    }

    // 触屏「选择」模式(v.tool 为空):单指滑动平移地图 / 双指捏合缩放 / 轻点选中建筑
    // (轻点动作在 onPointerUp 中、且未发生滑动时才执行选中)
    if (!v.tool && e.pointerType === 'touch' && e.button === 0) {
      const p = canvasPosFromEvent(e);
      if (!p) return;
      v.touches.set(e.pointerId, { x: p.px, y: p.py });
      if (v.touches.size >= 2) {
        // 第二根手指按下 → 进入双指捏合缩放(取消本次轻点)
        v.pendingTap = null;
        const pts = Array.from(v.touches.values());
        const a = pts[0], b = pts[1];
        v.panDrag = {
          pointerId: e.pointerId, px: p.px, py: p.py, camX: v.cam.x, camY: v.cam.y,
          pinch: {
            dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
            midX: (a.x + b.x) / 2, midY: (a.y + b.y) / 2,
            zoom: v.cam.zoom, camX: v.cam.x, camY: v.cam.y,
          },
        };
      } else {
        const cr = canvas.getBoundingClientRect();
        const k = canvas.width / (cr.width || 1);   // CSS 像素 → 画布像素
        const c = cellFromEvent(e);
        v.pendingTap = {
          id: e.pointerId, sx: e.clientX, sy: e.clientY, k: k,
          camX: v.cam.x, camY: v.cam.y, moved: false,
          cell: (c && w.inBounds(c.x, c.y)) ? { x: c.x, y: c.y } : null,
        };
      }
      return;
    }

    v.pendingTap = null;
    v.activePointer = e.pointerId;
    v.activeButton = e.button;
    const c = cellFromEvent(e);
    v.hover = (c && w.inBounds(c.x, c.y)) ? c : null;

    // 右键:先记录按下位置,待抬起且「未滑动」时才执行拆除 / 取消。
    // (按住右键拖动会触发浏览器的鼠标手势 / 后退等快捷手势,这里不再让右键拖动执行游戏操作)
    if (e.button === 2) {
      e.preventDefault();
      v.rightPending = {
        id: e.pointerId,
        sx: e.clientX,
        sy: e.clientY,
        cell: v.hover ? { x: v.hover.x, y: v.hover.y } : null,
      };
      v.rightDrag = false;
      return;
    }

    // 触屏拆除工具:左键(触摸)点击 / 拖动拆除
    if (v.tool === 'demolish') {
      if (e.button !== 0) return;
      let removed = false;
      if (v.hover) removed = demolishAt(v.hover.x, v.hover.y);
      v.rightDrag = removed;
      refreshInfoPanel();
      return;
    }
    // 地下隧道工具:左键点击放置入口 / 出口
    if (v.tool === 'tunnel') {
      if (e.button !== 0 || !v.hover) return;
      handleTunnelClick(v.hover.x, v.hover.y);
      refreshInfoPanel();
      return;
    }
    if (e.button !== 0 || !v.hover) return;
    const x = v.hover.x;
    const y = v.hover.y;
    const existing = w.getBuilding(x, y);

    if (v.tool) {
      const type = v.tool;
      if (type === 'belt' && existing && existing.type === 'belt') {
        // 点击已有传送带:等级更低则升级(计入整段撤销),然后从该格继续拖拽铺设
        const stroke = { actions: [], placed: {}, startKey: x + ',' + y };
        if (existing.tier < v.beltTier) {
          const diff = CFG.BELT_LEVELS[v.beltTier - 1].cost - CFG.BELT_LEVELS[existing.tier - 1].cost;
          if (sim.canAfford(diff)) {
            const prevTier = existing.tier;
            const prevSpeed = existing.speed;
            sim.spend(diff);
            existing.tier = v.beltTier;
            existing.speed = CFG.BELT_LEVELS[v.beltTier - 1].speed;
            strokeUpgrade(stroke, x, y, prevTier, prevSpeed, diff);
            sim.addFloatText(x + 0.5, y - 0.1, '升级为 ' + CFG.BELT_LEVELS[v.beltTier - 1].name, '#ffe6a8');
          } else {
            sim.notify('信仰配额不足(升级需要 ' + diff + ')');
            audio.fail();
          }
        }
        v.drag = { type: 'belt', last: { x: x, y: y }, stroke: stroke };
        v.selected = existing;
        v.selectedCore = false;
      } else if (existing && existing.type === type && existing.def.recipes && existing.def.recipes.length > 1) {
        // 点击同类型多配方设备 → 切换配方
        const rid = recipeFor(type);
        if (sim.setRecipe(existing, rid)) {
          sim.addFloatText(x + 0.5, y - 0.1, '切换为 ' + CFG.RECIPES[rid].name, '#ffe6a8');
        }
        v.selected = existing;
        v.selectedCore = false;
      } else if (type === 'belt') {
        // 开始一段新的传送带铺设(整段可撤销)
        const stroke = { actions: [], placed: {}, startKey: x + ',' + y };
        const res = placeBuilding('belt', x, y, v.dir, recipeFor(type), v.beltTier, null, stroke);
        if (res.ok) {
          v.selected = null;
          v.selectedCore = false;
          v.drag = { type: 'belt', last: { x: x, y: y }, stroke: stroke };
        } else {
          markBlocked(x, y);
        }
      } else {
        const res = placeBuilding(type, x, y, v.dir, recipeFor(type), v.beltTier);
        if (res.ok) {
          v.selected = null;
          v.selectedCore = false;
        }
      }
    } else {
      // 选择模式:选中建筑或核心
      v.selected = existing || null;
      v.selectedCore = !existing && w.isCore(x, y);
    }
    refreshInfoPanel();
  }

  function onPointerMove(e) {
    if (!state.world) return;
    const v = state.view;
    const w = state.world;

    // 「移动视图」模式:单指拖动平移 / 双指捏合缩放
    if (v.panMode) {
      if (!v.panDrag) return;
      const p = canvasPosFromEvent(e);
      if (!p) return;
      handleViewGesture(e, p, false);
      return;
    }

    // 选择模式触屏手势:单指滑动平移 / 双指捏合缩放 / 轻点选中(在 onPointerUp 中判定)
    if (v.pendingTap || v.panDrag) {
      const p = canvasPosFromEvent(e);
      if (v.panDrag) {
        if (p) handleViewGesture(e, p, true);
        return;
      }
      if (v.pendingTap && e.pointerId === v.pendingTap.id && p) {
        const t = v.pendingTap;
        const dxs = e.clientX - t.sx;
        const dys = e.clientY - t.sy;
        if (!t.moved && Math.hypot(dxs, dys) > 10) t.moved = true;   // 超过 10px 视为滑动而非轻点
        if (t.moved) {
          v.cam.x = t.camX + dxs * t.k;
          v.cam.y = t.camY + dys * t.k;
          clampCamera();
        }
      }
      return;
    }

    // 鼠标右键按住后移动超过 6px → 视为浏览器右键滑动 / 鼠标手势,取消本次右键操作
    if (v.rightPending && e.pointerId === v.rightPending.id) {
      if (Math.hypot(e.clientX - v.rightPending.sx, e.clientY - v.rightPending.sy) > 6) {
        v.rightPending = null;
      }
      return;
    }

    const c = cellFromEvent(e);
    v.hover = (c && w.inBounds(c.x, c.y)) ? c : null;
    // 当前指针是否处于按下状态(用 pointerId 判断,兼容鼠标与触屏)
    const down = (e.pointerId === v.activePointer);

    // 拆除工具拖动拆除(左键 / 触屏)
    if (v.rightDrag && down) {
      if (v.hover && demolishAt(v.hover.x, v.hover.y)) refreshInfoPanel();
      return;
    }

    // 拖拽连续铺传送带(自动转向;被阻挡的格子标红并自动跳过,继续铺设后面的格子)
    if (v.drag && v.drag.type === 'belt' && down) {
      if (!c) return;
      const d = v.drag;
      const last = d.last;
      if (!last) return;
      if (c.x === last.x && c.y === last.y) return;
      const dx = c.x - last.x;
      const dy = c.y - last.y;
      if (!w.inBounds(c.x, c.y)) {
        // 超出地图:视为阻挡并跳过,不再中断整段
        markBlocked(c.x, c.y);
        return;
      }
      if (Math.abs(dx) + Math.abs(dy) !== 1) {
        // 快速划过不相邻的格子:忽略本次,拖拽继续
        return;
      }
      const dir = dirFromDelta(dx, dy);
      // 上一格若属于本段铺设(本段放置的格子或起始格),让它转向指向新格;被跳过的阻挡格不旋转
      const lastB = w.getBuilding(last.x, last.y);
      if (lastB && lastB.type === 'belt' && isStrokeCell(d.stroke, last.x, last.y)) {
        const prevDir = lastB.dir;
        if (prevDir !== dir) {
          lastB.dir = dir;
          strokeDir(d.stroke, lastB, prevDir);
        }
      }
      // 尝试在新格铺设;失败则标红并跳过本格,继续响应后续格子
      const res = placeBuilding('belt', c.x, c.y, dir, null, v.beltTier, null, d.stroke, true);
      if (!res.ok) {
        markBlocked(c.x, c.y);
      }
      d.last = { x: c.x, y: c.y };
      refreshInfoPanel();
    }
  }

  function onPointerUp(e) {
    const v = state.view;
    if (e && e.pointerType === 'touch') v.touches.delete(e.pointerId);
    // 鼠标右键单击(未滑动):取消待配对的隧道入口 → 拆除建筑,或在空地取消当前工具 / 选择
    if (v.rightPending && (!e || e.pointerId === v.rightPending.id)) {
      const rp = v.rightPending;
      v.rightPending = null;
      if (v.pendingTunnel) {
        v.pendingTunnel = null;
        if (state.sim) state.sim.notify('已取消隧道放置');
        refreshInfoPanel();
      } else if (rp && e && rp.cell && state.world && state.started && !state.sim.gameOver) {
        const removed = demolishAt(rp.cell.x, rp.cell.y);
        if (!removed) {
          v.tool = null;
          v.panMode = false;
          v.selected = null;
          v.selectedCore = false;
          v.drag = null;
          updateBuildStates();
        }
        refreshInfoPanel();
      }
    }
    // 选择模式触屏轻点:未发生滑动则选中该格建筑 / 核心
    if (v.pendingTap && (!e || e.pointerId === v.pendingTap.id)) {
      const t = v.pendingTap;
      v.pendingTap = null;
      if (t && !t.moved && e && state.started && !state.sim.gameOver && state.world) {
        const w = state.world;
        if (t.cell) {
          const b = w.getBuilding(t.cell.x, t.cell.y);
          v.selected = b || null;
          v.selectedCore = !b && w.isCore(t.cell.x, t.cell.y);
        } else {
          v.selected = null;
          v.selectedCore = false;
        }
        refreshInfoPanel();
      }
    }
    if (!e || e.pointerId === v.activePointer) {
      // 拖拽段结束:整段计入撤销栈
      if (v.drag && v.drag.stroke) pushUndoStroke(v.drag.stroke);
      v.drag = null;
      v.rightDrag = false;
      v.activePointer = null;
      v.activeButton = 0;
    }
    if (!e || !v.panDrag || e.pointerId === v.panDrag.pointerId || v.panDrag.pinch) {
      v.panDrag = null;
      if (!v.pendingTap) v.touches.clear();
    }
  }

  function onWheel(e) {
    if (!state.view.tool) return;
    e.preventDefault();
    if (state.view.pendingTunnel) state.view.pendingTunnel = null;   // 旋转朝向时取消待配对入口
    state.view.dir = (state.view.dir + (e.deltaY > 0 ? 1 : 3)) % 4;
    refreshInfoPanel();
  }

  // ---------- 键盘输入 ----------
  function onKeyDown(e) {
    const k = e.key.toLowerCase();
    if (k === ' ' || k === 'tab' || k.indexOf('arrow') === 0) e.preventDefault();

    // Ctrl+Z / Cmd+Z:整段撤销上一段传送带铺设
    if ((e.ctrlKey || e.metaKey) && k === 'z') {
      e.preventDefault();
      if (state.started) undoLastStroke();
      return;
    }

    if (!state.started) {
      if (k === 'enter' || k === ' ') startGame();
      return;
    }
    if (k === ' ') { togglePause(); return; }
    if (k === '1') { setSpeed(1); return; }
    if (k === '2') { setSpeed(2); return; }
    if (k === '3') { setSpeed(3); return; }
    if (k === 'escape') {
      const v = state.view;
      v.tool = null;
      v.selected = null;
      v.selectedCore = false;
      v.pendingTunnel = null;
      v.drag = null;
      updateBuildStates();
      refreshInfoPanel();
      return;
    }
    if (k === 'f') {
      if (state.view.pendingTunnel) state.view.pendingTunnel = null;   // 旋转朝向时取消待配对入口
      state.view.dir = (state.view.dir + 1) % 4;
      refreshInfoPanel();
      return;
    }
    if (k === 'x') {
      selectTool('demolish');
      return;
    }
    if (state.sim.gameOver) return;
    for (const type of CFG.BUILD_ORDER) {
      if (CFG.DEVICES[type].hotkey.toLowerCase() === k) {
        selectTool(type);
        return;
      }
    }
  }

  // ---------- 暂停 / 速度 / 重开 ----------
  function togglePause() {
    if (!state.started || state.sim.gameOver) return;
    state.paused = !state.paused;
    updateOverlay();
    updateHud();
  }

  function setSpeed(n) {
    if (!state.started) return;
    state.speed = n;
    updateHud();
  }

  function startGame() {
    // AudioContext 由全局 pointerdown / keydown 监听在用户手势中初始化(见 bindEvents)
    state.started = true;
    hideOverlay();
    updateHud();
  }

  function restartGame() {
    if (!window.confirm('确定要重新开始吗?当前工厂进度会丢失。')) return;
    newGame();
    state.started = true;
    hideOverlay();
    updateHud();
  }

  // ---------- 覆盖层(欢迎 / 暂停 / 失败) ----------
  function hideOverlay() {
    overlay.className = '';
    overlay.innerHTML = '';
    document.body.classList.remove('modal-open');
  }

  function showWelcome() {
    document.body.classList.add('modal-open');
    overlay.className = 'show';
    overlay.innerHTML =
      '<div class="card">' +
      '<div class="card-orn">✦ ✦ ✦</div>' +
      '<h1>炽天工坊</h1>' +
      '<p class="sub">第五重天 · 天使铸造厂</p>' +
      '<p>人类军队正从右侧云海逼近。在矿点上放置<b>采料机</b>,用<b>传送带</b>把八种神圣原料送进加工设备,制成<b>骨架、羽翼、光环、灵魂核</b>,再送进<b>铸造台</b>铸出天使迎击敌人。</p>' +
      '<p>用<b>信仰配额</b>建造与升级;进阶设备可铸造 <b>T2 守卫天使 → T3 独眼炽天使 → T4 多眼炽天使 → T5 梅塔特隆型</b>。注意<b>神学纯度</b>:铸造会消耗纯度,纯度越低越容易产出属性随机的<b>残次天使</b>。</p>' +
      '<p>敌人有步兵、坦克、防空炮、P-51、雷达站、探照灯与轰炸机——守不住<b>工坊核心</b>(左侧圣殿)就会陷落。</p>' +
      '<div class="keys">' +
      '<span><kbd>Q</kbd><kbd>W</kbd><kbd>E</kbd><kbd>R</kbd><kbd>T</kbd><kbd>U</kbd><kbd>I</kbd><kbd>O</kbd><kbd>Y</kbd> 选择建筑</span>' +
      '<span><kbd>左键</kbd> 建造 / 选中 · 拖动连铺</span>' +
      '<span><kbd>右键</kbd> 拆除 / 取消工具</span>' +
      '<span><kbd>F</kbd> / <kbd>滚轮</kbd> 旋转</span>' +
      '<span><kbd>空格</kbd> 暂停</span>' +
      '<span><kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> 切换速度</span>' +
      '</div>' +
      '<button class="big-btn" data-action="start">开始铸造</button>' +
      '</div>';
  }

  function showGameOver() {
    const sim = state.sim;
    document.body.classList.add('modal-open');
    overlay.className = 'show gameover';
    overlay.innerHTML =
      '<div class="card">' +
      '<div class="card-orn">✦ ✦ ✦</div>' +
      '<h1>工坊陷落</h1>' +
      '<p>人类军队攻破了圣殿,第五重天的钟声沉寂了……</p>' +
      '<p class="stats-line">坚守到第 ' + sim.wave + ' 波 · 累计击退 ' + sim.kills + ' 名敌人 · 铸出 ' + sim.angels.length + ' 名侍天使</p>' +
      '<button class="big-btn" data-action="restart">重新铸造</button>' +
      '</div>';
  }

  function updateOverlay() {
    if (!state.started || state.sim.gameOver) return;
    if (state.paused) {
      overlay.className = 'show paused';
      overlay.innerHTML = '<div class="pill">⏸ 已暂停 · 按空格继续</div>';
    } else {
      hideOverlay();
    }
  }

  // ---------- HUD ----------
  function updateHud() {
    const sim = state.sim;
    if (!sim) return;
    setText('hud-faith', String(Math.floor(sim.faith)));
    setText('hud-angels', String(sim.angels.length));
    setText('hud-enemies', String(sim.enemies.length));

    let waveText;
    if (sim.gameOver) waveText = '工坊陷落';
    else if (sim.phase === 'prep') waveText = '第 ' + (sim.wave + 1) + ' 波 · ' + Math.ceil(Math.max(0, sim.prepTimer)) + 's';
    else waveText = '第 ' + sim.wave + ' 波';
    setText('hud-wave', waveText);

    const hpRatio = sim.coreHp / CFG.CORE.maxHp;
    setText('hud-hp', Math.ceil(sim.coreHp) + ' / ' + CFG.CORE.maxHp);
    if (hpBarEl) {
      hpBarEl.style.width = (hpRatio * 100).toFixed(1) + '%';
      hpBarEl.classList.toggle('low', hpRatio <= 0.3);
    }

    // 神学纯度
    if (CFG.PURITY.enabled) {
      const p = sim.purity;
      setText('hud-purity', Math.floor(p) + '%');
      if (purityBarEl) {
        purityBarEl.style.width = p.toFixed(1) + '%';
        purityBarEl.classList.toggle('low', p < 40);
      }
    }

    btnPause.textContent = state.paused ? '▶ 继续' : '⏸ 暂停';
    btnPause.classList.toggle('active', state.paused);
    btnSpeed1.classList.toggle('active', state.speed === 1);
    btnSpeed2.classList.toggle('active', state.speed === 2);
    btnSpeed3.classList.toggle('active', state.speed === 3);
    btnNextWave.classList.toggle('hidden', !(state.started && !sim.gameOver && sim.phase === 'prep'));

    // 建造按钮的可负担状态
    for (const type of CFG.BUILD_ORDER) {
      const btn = state.buildButtons[type];
      if (!btn) continue;
      btn.classList.toggle('active', state.view.tool === type);
      btn.classList.toggle('poor', !sim.canAfford(buildCost(type)));
    }
  }

  // ---------- 侧边栏:建造菜单 ----------
  function buildBuildMenu() {
    if (!buildMenuEl) return;
    buildMenuEl.innerHTML = '';
    for (const type of CFG.BUILD_ORDER) {
      const def = CFG.DEVICES[type];
      const btn = document.createElement('button');
      btn.className = 'build-btn';
      btn.type = 'button';
      btn.dataset.tool = type;
      const sub = def.category + ((def.recipes && def.recipes.length > 1) ? ' · 双配方' : '');
      btn.innerHTML =
        '<span class="b-glyph" style="color:' + iconColor(type) + '">' + iconSvg(type) + '</span>' +
        '<span class="b-text"><span class="b-name">' + def.name + '</span><span class="b-desc">' + sub + '</span></span>' +
        '<span class="b-cost"><i>✦</i>' + def.cost + '</span>' +
        '<kbd class="b-key">' + def.hotkey + '</kbd>';
      btn.addEventListener('click', () => selectTool(type));
      buildMenuEl.appendChild(btn);
      state.buildButtons[type] = btn;
    }
  }

  function updateBuildStates() {
    for (const type of CFG.BUILD_ORDER) {
      const btn = state.buildButtons[type];
      if (btn) btn.classList.toggle('active', state.view.tool === type);
    }
    // 触屏工具栏选中状态
    const v = state.view;
    if (tbPan) tbPan.classList.toggle('active', !!v.panMode);
    if (tbDemolish) tbDemolish.classList.toggle('active', v.tool === 'demolish');
    updateFitBtn();
  }

  // 手机:底部面板展开 / 收起
  let sheetSwipedAt = -1e9;
  function setSheetCollapsed(collapsed) {
    if (!sheetEl) return;
    sheetEl.classList.toggle('collapsed', collapsed);
    if (sheetToggle) sheetToggle.setAttribute('aria-expanded', String(!collapsed));
  }

  // ---------- 侧边栏:配方速查(静态) ----------
  function buildRecipeList() {
    if (!recipeListEl) return;
    const groups = [
      { title: '原料 → 基础中间件', ids: ['halo', 'soulCore', 'wings', 'skeleton'] },
      { title: '第二阶段:进阶中间件', ids: ['radiance', 'greaterWings', 'seraphEye', 'holyArmor', 'rune'] },
      { title: '核心配件(每个天使需对应核心 ×1)', ids: ['featherCore', 'boneCore', 'pupilCore', 'myriadEyeCore', 'geoCore'] },
      { title: '最终铸造(T1 ~ T5)', ids: ['seraphT1', 'guardianT2', 'seraphT3', 'seraphT4', 'metatronT5'] },
    ];
    let h = '';
    for (const g of groups) {
      h += '<div class="rl-group"><div class="rl-title">' + g.title + '</div>';
      for (const rid of g.ids) {
        const r = CFG.RECIPES[rid];
        const dev = CFG.DEVICES[r.device];
        h += '<div class="rl-row">' + r.name + ': ' + recipeFormula(rid) + ' <span class="dim">(' + dev.name + ' ' + dev.hotkey + ')</span></div>';
      }
      h += '</div>';
    }
    h += '<div class="rl-group"><div class="rl-title">提示</div>' +
      '<div class="rl-row dim">设备箭头方向是输出口;原料从任意一侧的传送带送入即可。</div>' +
      '<div class="rl-row dim">矿点上的字:血·尘·骨·棉·泪·油·饼·灰</div>' +
      '<div class="rl-row dim">传送带 T1/T2/T3 速度 2.0 / 3.0 / 4.2 格每秒;铸造消耗神学纯度,纯度低会出残次品。</div>' +
      '<div class="rl-row dim">机器每种原料缓冲上限 = 需求量×2,输出堵(红)或输入满(琥珀)时暂停生产,物料留在传送带上;多余原料可送入回收站(H)销毁泄流。</div>' +
      '<div class="rl-row dim">反制:雷达站给附近敌人加速加攻速;探照灯锁定 6 格内天使使其增伤 35%;轰炸机范围轰炸。</div></div>';
    recipeListEl.innerHTML = h;
  }

  // ---------- 侧边栏:信息面板 ----------
  function recipeButtonsHtml(deviceType, currentRid, action) {
    const def = CFG.DEVICES[deviceType];
    let h = '<div class="recipe-opts">';
    for (const rid of def.recipes) {
      const r = CFG.RECIPES[rid];
      h += '<button type="button" class="recipe-btn' + (rid === currentRid ? ' active' : '') + '" data-action="' + action +
        '" data-device="' + deviceType + '" data-recipe="' + rid + '">' +
        '<span class="r-name">' + r.name + '</span><span class="r-formula">' + recipeFormula(rid) + '</span></button>';
    }
    h += '</div>';
    return h;
  }

  function toolInfoHtml(type) {
    if (type === 'demolish') {
      return '<div class="info-title"><span class="t-icon" style="color:#ff6b7d">✕</span>拆除工具<span class="tag">拆除</span></div>' +
        '<div class="info-line">点击或拖动拆除建筑,返还 <b class="cost">50%</b> 信仰。</div>' +
        '<div class="info-line dim">再次点击「拆除」或点「选择」可取消。</div>';
    }
    const def = CFG.DEVICES[type];
    let h = '<div class="info-title"><span class="t-icon" style="color:' + iconColor(type) + '">' + iconSvg(type) + '</span>' + def.name + '<span class="tag">' + def.category + '</span></div>';
    h += '<div class="info-line">造价:<b class="cost">✦ ' + def.cost + '</b> 信仰 · 快捷键 <kbd>' + def.hotkey + '</kbd></div>';
    h += '<div class="info-line dim">' + def.desc + '</div>';
    if (def.recipes && def.recipes.length > 1) {
      h += '<div class="buf-title">选择配方(点击已建成的同种设备也可切换)</div>';
      h += recipeButtonsHtml(type, state.view.recipe[type] || def.recipes[0], 'pick-recipe');
    } else if (def.recipes) {
      h += '<div class="info-line">配方:' + recipeFormula(def.recipes[0]) + '</div>';
    } else if (type === 'belt') {
      h += '<div class="buf-title">选择传送带等级(点击低等级传送带可升级)</div>';
      h += '<div class="recipe-opts">';
      for (const lv of CFG.BELT_LEVELS) {
        h += '<button type="button" class="recipe-btn' + (state.view.beltTier === lv.level ? ' active' : '') +
          '" data-action="pick-belt-tier" data-tier="' + lv.level + '">' +
          '<span class="r-name">T' + lv.level + ' · ' + lv.name + '</span>' +
          '<span class="r-formula">速度 ' + lv.speed + ' 格/秒 · 造价 ✦' + lv.cost + '</span></button>';
      }
      h += '</div>';
    } else if (type === 'extractor') {
      h += '<div class="info-line">采集间隔:' + def.speed + 's · 缓存上限:' + def.buffer + '</div>';
    } else if (type === 'tunnel') {
      const v = state.view;
      if (v.pendingTunnel) {
        h += '<div class="info-line">入口已放置 <span class="info-coord">(' + (v.pendingTunnel.x + 1) + ', ' + (v.pendingTunnel.y + 1) + ')</span> · 朝向 ' + CFG.DIRS[v.pendingTunnel.dir].name + '</div>';
        h += '<div class="info-line">请在箭头方向 <b>2~' + def.maxSpan + '</b> 格处点击放置<b>出口</b>(右键 / Esc 取消)</div>';
      } else {
        h += '<div class="info-line">点击空地放置<b>入口</b>,再沿箭头方向 2~' + def.maxSpan + ' 格处点击放置<b>出口</b>;中间格不占用</div>';
      }
    } else if (type === 'recycle') {
      h += '<div class="info-line">接收任意原料 / 零件并回收销毁,给堵塞的产线泄流</div>';
    }
    h += '<div class="info-line dim">朝向:' + CFG.DIRS[state.view.dir].name + '(F / 滚轮旋转)</div>';
    if (state.view.hover) {
      const st = cellStatus(state.view.hover.x, state.view.hover.y);
      h += '<div class="info-line dim">光标处 (' + (state.view.hover.x + 1) + ', ' + (state.view.hover.y + 1) + '):' + st.html + '</div>';
    }
    return h;
  }

  function buildingInfoHtml(b) {
    let h = '<div class="info-title"><span class="t-icon" style="color:' + iconColor(b.type) + '">' + iconSvg(b.type) + '</span>' +
      b.def.name + '<span class="info-coord">(' + (b.x + 1) + ', ' + (b.y + 1) + ')</span><span class="tag">' + CFG.DIRS[b.dir].name + '</span></div>';
    if (b.type === 'extractor') {
      const res = CFG.RESOURCES[b.resource];
      if (res) h += '<div class="info-line"><span class="dot" style="background:' + res.color + '"></span> 产出 ' + res.name + ' · 缓存 ' + b.buffer.length + '/' + b.def.buffer + '</div>';
      h += '<div class="info-line dim">' + b.def.desc + '</div>';
    } else if (b.type === 'belt') {
      const lv = CFG.BELT_LEVELS[b.tier - 1] || CFG.BELT_LEVELS[0];
      h += '<div class="info-line">T' + lv.level + ' ' + lv.name + ' · ' + b.speed + ' 格/秒</div>';
      const names = b.items.map((it) => CFG.ITEMS[it.id].name);
      h += '<div class="info-line dim">携带:' + (names.length ? names.join('、') : '空') + '</div>';
    } else if (b.type === 'tunnel') {
      h += '<div class="info-line">' + (b.role === 'out' ? '隧道出口(向箭头方向送出物料)' : '隧道入口(物料从箭头方向进入地下,2~' + (b.def.maxSpan || 8) + ' 格内的同向出口接出)') + '</div>';
      h += '<div class="info-line dim">' + b.def.desc + '</div>';
    } else if (b.type === 'recycle') {
      h += '<div class="info-line">已回收:<b class="cost">' + (b.recycled || 0) + '</b> 件</div>';
      h += '<div class="info-line dim">' + b.def.desc + '</div>';
    } else {
      const r = CFG.RECIPES[b.recipeId];
      if (!r) return h;
      h += recipeButtonsHtml(b.type, b.recipeId, 'switch-recipe');
      const mult = CFG.INPUT_CAP_MULT || 2;
      h += '<div class="buf-title">输入缓冲(每种原料上限 = 需求量×' + mult + ',满了不再接收)</div>';
      for (const k in r.inputs) {
        const cur = b.inputs[k] || 0;
        const need = r.inputs[k];
        const cap = Math.max(1, need * mult);
        const item = CFG.ITEMS[k];
        const pct = Math.min(100, cur / cap * 100);
        h += '<div class="buf-row"><span class="dot" style="background:' + item.color + '"></span>' +
          '<span class="buf-name">' + item.name + '</span>' +
          '<span class="buf-bar"><i style="width:' + pct.toFixed(0) + '%;background:' + item.color + '"></i></span>' +
          '<span class="buf-num">' + cur + '/' + cap + '</span>' +
          '<span class="buf-need">需' + need + '</span></div>';
      }
      // 状态:生产中 / 输出堵(暂停生产) / 输入满(缺其它原料) / 缺料 / 待命
      let st;
      if (b.crafting) {
        st = '生产中 ' + Math.floor(b.progress / r.time * 100) + '%';
      } else {
        let missing = false;
        let inputFull = false;
        for (const k in r.inputs) {
          const cur = b.inputs[k] || 0;
          if (cur < r.inputs[k]) missing = true;
          if (cur >= Math.max(1, r.inputs[k] * mult)) inputFull = true;
        }
        const outFull = r.output.type === 'item'
          ? ((b.output[r.output.id] || 0) >= CFG.OUTPUT_CAP)
          : ((b.unitOut ? b.unitOut.length : 0) >= (CFG.UNIT_OUTPUT_CAP || 2));
        if (outFull) st = '输出堵(暂停生产)';
        else if (missing && inputFull) st = '输入满(缺其它原料)';
        else if (missing) st = '缺料';
        else st = '待命';
      }
      let extra = '';
      if (r.output.type === 'item') extra += ' · 产出缓冲 ' + (b.output[r.output.id] || 0) + '/' + CFG.OUTPUT_CAP;
      else extra += ' · 待降生 ' + (b.unitOut ? b.unitOut.length : 0) + '/' + (CFG.UNIT_OUTPUT_CAP || 2);
      h += '<div class="info-line">状态:<b>' + st + '</b> · 累计 ' + (b.produced || 0) + extra + '</div>';
      if (r.output.type === 'unit' && CFG.ANGELS[r.output.id]) {
        const ad = CFG.ANGELS[r.output.id];
        if (CFG.PURITY.enabled) {
          const sim = state.sim;
          const dc = sim.defectChance();
          h += '<div class="info-line">纯度 -<b class="cost">' + (r.purityCost || 0) + '</b> · 残次率 <b class="' + (dc > 0.25 ? 'danger' : 'cost') + '">' + Math.floor(dc * 100) + '%</b> <span class="dim">(当前 ' + Math.floor(sim.purity) + '%)</span></div>';
        }
        let feat = '';
        if (ad.multiShot > 1) feat += '齐射 ' + ad.multiShot + ' 目标 ';
        if (ad.splash) feat += '溅射半径 ' + ad.splash + ' 格';
        h += '<div class="info-line dim">' + ad.desc + (feat ? ' · ' + feat : '') + '</div>';
      }
    }
    h += '<div class="info-line dim">右键拆除 · 返还 ✦' + Math.floor(b.def.cost * CFG.REFUND_RATE) + '</div>';
    return h;
  }

  function hoverInfoHtml() {
    const v = state.view;
    if (!v.hover) return '<div class="info-line dim">把鼠标移到网格上查看;左键建造或选中建筑。</div>';
    const w = state.world;
    const hx = v.hover.x;
    const hy = v.hover.y;
    const st = cellStatus(hx, hy);
    const coord = '<span class="info-coord">(' + (hx + 1) + ', ' + (hy + 1) + ')</span>';
    const b = w.getBuilding(hx, hy);
    if (b) {
      return '<div class="info-title">' + b.def.name + coord + '</div>' +
        '<div class="info-line">格子状态:' + st.html + '</div>' +
        '<div class="info-line dim">左键选中查看详情;右键单击拆除</div>';
    }
    const resId = w.getResource(hx, hy);
    if (resId) {
      const res = CFG.RESOURCES[resId];
      return '<div class="info-title">矿点 · <span class="dot" style="background:' + res.color + '"></span> ' + res.name + coord + '</div>' +
        '<div class="info-line">格子状态:' + st.html + '</div>' +
        '<div class="info-line dim">' + res.desc + '</div>' +
        '<div class="info-line">用采料机(<kbd>Q</kbd>)采集</div>';
    }
    if (w.isCore(hx, hy)) {
      return '<div class="info-title">工坊核心' + coord + '</div>' +
        '<div class="info-line">格子状态:' + st.html + '</div>' +
        '<div class="info-line">工厂生命:' + Math.ceil(state.sim.coreHp) + ' / ' + CFG.CORE.maxHp + '</div>' +
        '<div class="info-line dim">被人类军队攻破即告失败</div>';
    }
    return '<div class="info-line">格子状态:' + st.html + ' <span class="dim">(' + (hx + 1) + ', ' + (hy + 1) + ')</span></div>';
  }

  function refreshInfoPanel() {
    if (!infoPanelEl || !state.world) return;
    const v = state.view;
    let h;
    if (v.tool) {
      h = toolInfoHtml(v.tool);
    } else if (v.selected && !zombieSelected(v.selected)) {
      h = buildingInfoHtml(v.selected);
    } else if (v.selectedCore) {
      h = '<div class="info-title">工坊核心</div>' +
        '<div class="info-line">工厂生命:' + Math.ceil(state.sim.coreHp) + ' / ' + CFG.CORE.maxHp + '</div>' +
        '<div class="info-line dim">人类军队正从右侧云海逼近。</div>';
    } else {
      h = hoverInfoHtml();
    }
    infoPanelEl.innerHTML = h;
    updateSheetSummary();
  }

  // 手机底部折叠面板标题栏的摘要文字(当前工具 / 选中对象)
  function updateSheetSummary() {
    if (!sheetSummary) return;
    const v = state.view;
    let txt = '点击展开';
    if (v.panMode) txt = '移动视图中';
    else if (v.tool === 'demolish') txt = '拆除工具';
    else if (v.tool) {
      const def = CFG.DEVICES[v.tool];
      txt = def.name + ' ✦' + buildCost(v.tool);
    } else if (v.selected) txt = v.selected.def.name;
    else if (v.selectedCore) txt = '工坊核心';
    if (sheetSummary.textContent !== txt) sheetSummary.textContent = txt;
  }

  // ---------- 事件绑定 ----------
  function bindEvents() {
    // 画布:鼠标
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('pointerleave', () => { state.view.hover = null; });
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('blur', onPointerUp);
    window.addEventListener('keydown', onKeyDown);

    // HUD 按钮
    btnPause.addEventListener('click', togglePause);
    btnNextWave.addEventListener('click', () => { if (state.started) state.sim.startWaveNow(); });
    btnRestart.addEventListener('click', restartGame);
    btnSpeed1.addEventListener('click', () => setSpeed(1));
    btnSpeed2.addEventListener('click', () => setSpeed(2));
    btnSpeed3.addEventListener('click', () => setSpeed(3));

    // 触屏工具栏(手机 / 平板)
    if (tbPan) tbPan.addEventListener('click', togglePanMode);
    if (tbRotate) tbRotate.addEventListener('click', () => { state.view.dir = (state.view.dir + 1) % 4; refreshInfoPanel(); });
    if (tbDemolish) tbDemolish.addEventListener('click', () => { if (state.started && !state.sim.gameOver) selectTool('demolish'); });
    if (tbCancel) tbCancel.addEventListener('click', clearTools);
    if (tbZoomIn) tbZoomIn.addEventListener('click', () => setZoom(state.view.cam.zoom * 1.45));
    if (tbZoomOut) tbZoomOut.addEventListener('click', () => setZoom(state.view.cam.zoom / 1.45));
    if (tbFit) tbFit.addEventListener('click', toggleFit);
    if (tbUndo) tbUndo.addEventListener('click', () => undoLastStroke());

    // 手机:底部「建造 / 信息」可折叠面板(点击切换;面板上滑展开、下滑收起)
    if (sheetToggle && sheetEl) {
      let sw = null;
      sheetToggle.addEventListener('pointerdown', (e) => {
        sw = { id: e.pointerId, y: e.clientY };
      });
      sheetToggle.addEventListener('pointerup', (e) => {
        if (!sw || e.pointerId !== sw.id) return;
        const dy = e.clientY - sw.y;
        sw = null;
        if (Math.abs(dy) > 26) {
          sheetSwipedAt = performance.now();
          setSheetCollapsed(dy > 0);
        }
      });
      sheetToggle.addEventListener('pointercancel', () => { sw = null; });
      sheetToggle.addEventListener('click', () => {
        if (performance.now() - sheetSwipedAt < 350) return;
        setSheetCollapsed(!sheetEl.classList.contains('collapsed'));
      });
    }

    // 手机:「操作」悬浮窗 —— 拖动标题栏移动位置,点 — 收起 / 展开
    if (tfToggle && touchFloat) {
      tfToggle.addEventListener('click', () => {
        const collapsed = touchFloat.classList.toggle('collapsed');
        tfToggle.textContent = collapsed ? '▾' : '—';
      });
    }
    if (tfHandle && touchFloat && stageEl) {
      let drag = null;
      tfHandle.addEventListener('pointerdown', (e) => {
        if (e.target.closest('#tf-toggle')) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        const fr = touchFloat.getBoundingClientRect();
        const sr = stageEl.getBoundingClientRect();
        drag = { id: e.pointerId, dx: e.clientX - fr.left, dy: e.clientY - fr.top, sr: sr };
        // 切换为像素定位,消除默认的右下角定位
        touchFloat.style.transform = 'none';
        touchFloat.style.right = 'auto';
        touchFloat.style.bottom = 'auto';
        touchFloat.style.left = (fr.left - sr.left) + 'px';
        touchFloat.style.top = (fr.top - sr.top) + 'px';
        try { tfHandle.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        e.preventDefault();
      });
      tfHandle.addEventListener('pointermove', (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        const sr = drag.sr;
        const fr = touchFloat.getBoundingClientRect();
        let x = e.clientX - sr.left - drag.dx;
        let y = e.clientY - sr.top - drag.dy;
        x = Math.max(2, Math.min(sr.width - fr.width - 2, x));
        y = Math.max(2, Math.min(sr.height - fr.height - 2, y));
        touchFloat.style.left = x + 'px';
        touchFloat.style.top = y + 'px';
      });
      const endDrag = (e) => { if (drag && (!e || e.pointerId === drag.id)) drag = null; };
      tfHandle.addEventListener('pointerup', endDrag);
      tfHandle.addEventListener('pointercancel', endDrag);
    }

    // 视口变化(旋转屏幕 / 地址栏收起)时重新适配画布
    window.addEventListener('resize', layoutCanvas);
    window.addEventListener('orientationchange', () => setTimeout(layoutCanvas, 120));
    // 禁止 iOS 双指缩放页面
    document.addEventListener('gesturestart', (e) => e.preventDefault());

    // ---------- 音效:控件与全局触发 ----------
    // 静音按钮(总开关)
    if (btnMute) {
      btnMute.addEventListener('click', () => {
        audio.ensure();
        audio.toggleMute();
        refreshAudioUI();
      });
    }
    // 总音量滑块
    if (volSlider) {
      volSlider.addEventListener('input', () => {
        audio.ensure();
        audio.setVolume(Number(volSlider.value) / 100);
        refreshAudioUI();
      });
    }
    // 用户首次点击 / 触摸 / 按键时初始化 AudioContext(浏览器的用户手势要求)
    document.addEventListener('pointerdown', () => audio.ensure(), { capture: true });
    document.addEventListener('keydown', () => audio.ensure(), { capture: true });
    // 按钮点击 → 短促方波(建造菜单按钮由 selectTool 触发「建造」音,不再叠加点击音)
    document.addEventListener('click', (e) => {
      const btn = e.target.closest && e.target.closest('button');
      if (!btn) return;
      if (btn.classList.contains('build-btn')) return;
      audio.click();
    });
    // 按钮悬停 → 极轻提示音(仅鼠标 / 触控笔,触屏不响)
    document.addEventListener('pointerover', (e) => {
      if (e.pointerType === 'touch') return;
      const el = e.target.closest && e.target.closest('button');
      if (el) audio.hover();
    });

    // 覆盖层按钮(欢迎 / 重开)
    overlay.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const act = btn.dataset.action;
      if (act === 'start') startGame();
      else if (act === 'restart') restartGame();
    });

    // 侧边栏:配方选择按钮(用 pointerdown,避免面板定时刷新时吞掉点击)
    sidebar.addEventListener('pointerdown', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      e.preventDefault();
      const act = btn.dataset.action;
      const v = state.view;
      const sim = state.sim;
      const device = btn.dataset.device;
      const rid = btn.dataset.recipe;
      if (act === 'pick-recipe') {
        v.recipe[device] = rid;
        refreshInfoPanel();
      } else if (act === 'pick-belt-tier') {
        v.beltTier = Number(btn.dataset.tier) || 1;
        refreshInfoPanel();
      } else if (act === 'switch-recipe') {
        if (v.selected && v.selected.type === device) {
          if (sim.setRecipe(v.selected, rid)) {
            sim.addFloatText(v.selected.x + 0.5, v.selected.y - 0.1, '切换为 ' + CFG.RECIPES[rid].name, '#ffe6a8');
          }
        }
        if (v.tool === device) v.recipe[device] = rid;
        refreshInfoPanel();
      }
    });

    canvas.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
  }

  // ---------- 主循环 ----------
  let lastTs = 0;
  let lastPanelTs = 0;

  function frame(ts) {
    if (!lastTs) lastTs = ts;
    let real = (ts - lastTs) / 1000;
    lastTs = ts;
    if (real > 0.1) real = 0.1;   // 切后台等长帧限制

    const sim = state.sim;
    if (state.started && !state.paused && !sim.gameOver) {
      state.acc += real * state.speed;
      const STEP = 1 / 60;
      let n = 0;
      while (state.acc >= STEP && n < 15) {
        sim.update(STEP);
        state.acc -= STEP;
        n++;
      }
      if (n >= 15) state.acc = 0;
      if (sim.gameOver && !state.gameOverShown) {
        state.gameOverShown = true;
        showGameOver();
      }
    }

    observeAudioEvents();
    // 清理过期的拖拽阻挡红标
    if (state.view.blockedMarks.length) {
      const nowS = ts / 1000;
      state.view.blockedMarks = state.view.blockedMarks.filter((m) => m.until > nowS);
    }
    updateGhostInfo();
    state.renderer.draw(sim, state.view, ts / 1000);
    updateHud();

    // 信息面板每 180ms 刷新一次(显示进度、缓存等动态数据)
    if (ts - lastPanelTs > 180) {
      lastPanelTs = ts;
      refreshInfoPanel();
    }
    requestAnimationFrame(frame);
  }

  // ---------- 演示模式(地址后加 #demo 时触发,用于展示与自测) ----------
  function runDemo() {
    startGame();
    const sim = state.sim;
    const w = state.world;
    sim.faith = 9999;
    const put = (type, x, y, dir, rid) => placeBuilding(type, x, y, dir, rid);
    put('foundry', 19, 9, 0, 'seraphT1');
    put('furnace', 19, 8, 1, 'halo');
    put('wingMachine', 19, 10, 3, 'featherCore');   // 核心配件:羽核(T1 侍天使所需)
    put('wingMachine', 18, 9, 0, 'wings');
    put('boneAltar', 20, 9, 2, 'skeleton');
    for (let x = 13; x <= 17; x++) put('belt', x, 9, 0);
    // 给四台设备预填一批原料
    const feed = (bx, by, items) => {
      const b = w.getBuilding(bx, by);
      if (!b) return;
      for (const [id, n] of items) {
        for (let i = 0; i < n; i++) sim.machineAccept(b, id);
      }
    };
    feed(19, 8, [['lightDust', 2], ['goldenTear', 1], ['lightDust', 2], ['goldenTear', 1]]);
    feed(19, 10, [['cloudCotton', 2], ['lightDust', 1], ['cloudCotton', 2], ['lightDust', 1]]);
    feed(18, 9, [['cloudCotton', 2], ['cloudCotton', 2]]);
    feed(20, 9, [['priestBone', 2], ['priestBone', 2]]);
    // 传送带上摆一些物品
    const b14 = w.getBuilding(14, 9);
    const b15 = w.getBuilding(15, 9);
    if (b14) { sim.beltInsert(b14, 'cloudCotton', 0.1); sim.beltInsert(b14, 'cloudCotton', 0.5); }
    if (b15) { sim.beltInsert(b15, 'holyOil', 0.05); sim.beltInsert(b15, 'holyOil', 0.45); }
    // 待命天使 + 一队来袭敌人
    sim.spawnAngel('angel_t1', 23.5, 6.5);
    sim.spawnAngel('angel_t1', 24.5, 12.5);
    sim.wave = 1;
    sim.phase = 'prep';
    sim.prepTimer = 30;
    sim.spawnEnemy('infantry', 6);
    sim.spawnEnemy('tank', 12);
    sim.spawnEnemy('infantry', 3);
    const en = sim.enemies;
    if (en[0]) en[0].x = 27.5;
    if (en[1]) en[1].x = 26.0;
    if (en[2]) { en[2].x = 28.5; en[2].y = 3.5; en[2].laneY = 3.5; }
  }

  // 第二阶段演示模式(#demo2):新设备、三级传送带、T1~T5 天使与全部敌人
  function runDemo2() {
    startGame();
    const sim = state.sim;
    const w = state.world;
    sim.faith = 99999;
    const put = (type, x, y, dir, rid, tier, opts) => placeBuilding(type, x, y, dir, rid, tier, opts);
    // 铸造台(配方:梅塔特隆型)与四台直接供料的设备
    put('foundry', 17, 9, 0, 'metatronT5');
    put('eyeInfuser', 17, 8, 1, 'seraphEye');
    put('armorForge', 16, 9, 0, 'holyArmor');
    put('runePress', 18, 9, 2, 'rune');
    put('furnace', 17, 10, 3, 'radiance');
    put('wingMachine', 15, 9, 0, 'greaterWings');
    // 三级传送带各一条(放在无矿点的行上,避开下方云棉矿点)
    for (let x = 11; x <= 14; x++) put('belt', x, 9, 0, null, 1);
    for (let x = 11; x <= 14; x++) put('belt', x, 10, 0, null, 2);
    for (let x = 11; x <= 14; x++) put('belt', x, 11, 0, null, 3);
    // 转角传送带示例(右 → 下 → 左 的 Z 形路线,两个圆弧转角)
    put('belt', 22, 5, 0, null, 1);
    put('belt', 23, 5, 0, null, 1);
    put('belt', 24, 5, 1, null, 2);   // 转角格:从左侧进入,转向下方
    put('belt', 24, 6, 1, null, 2);
    put('belt', 24, 7, 2, null, 3);   // 转角格:从上方进入,转向左方
    put('belt', 23, 7, 2, null, 1);
    put('belt', 22, 7, 2, null, 1);
    const lc1 = w.getBuilding(22, 5);
    const lc2 = w.getBuilding(24, 6);
    const lc3 = w.getBuilding(23, 7);
    if (lc1) { sim.beltInsert(lc1, 'goldenTear', 0.2); sim.beltInsert(lc1, 'goldenTear', 0.7); }
    if (lc2) { sim.beltInsert(lc2, 'holyArmor', 0.15); sim.beltInsert(lc2, 'holyArmor', 0.6); }
    if (lc3) { sim.beltInsert(lc3, 'seraphEye', 0.25); sim.beltInsert(lc3, 'soulCore', 0.65); }
    // 地下隧道跨线示例:纵向传送带穿过横向隧道的中间格(中间格不被隧道占用)
    put('belt', 22, 8, 1, null, 1);
    put('belt', 22, 9, 1, null, 1);
    put('belt', 22, 10, 1, null, 1);
    put('tunnel', 20, 9, 0, null, 1, { role: 'in' });
    put('tunnel', 23, 9, 0, null, 1, { role: 'out' });
    put('belt', 24, 9, 0, null, 1);
    const tv1 = w.getBuilding(22, 8);
    const tv2 = w.getBuilding(20, 9);
    if (tv1) { sim.beltInsert(tv1, 'goldenTear', 0.2); sim.beltInsert(tv1, 'goldenTear', 0.65); }
    if (tv2) { sim.beltInsert(tv2, 'seraphEye', 0.25); sim.beltInsert(tv2, 'holyArmor', 0.6); }
    // 回收站示例:多余的原料送入回收站销毁泄流,避免产线堵塞
    put('belt', 25, 11, 0, null, 1);
    put('recycle', 26, 11, 0);
    const rv1 = w.getBuilding(25, 11);
    if (rv1) { sim.beltInsert(rv1, 'holyBlood', 0.2); sim.beltInsert(rv1, 'sinAsh', 0.6); }
    const b1 = w.getBuilding(13, 9);
    const b2 = w.getBuilding(13, 10);
    const b3 = w.getBuilding(13, 11);
    if (b1) { sim.beltInsert(b1, 'radiance', 0.1); sim.beltInsert(b1, 'seraphEye', 0.55); }
    if (b2) { sim.beltInsert(b2, 'greaterWings', 0.05); sim.beltInsert(b2, 'holyArmor', 0.5); }
    if (b3) { sim.beltInsert(b3, 'rune', 0.1); sim.beltInsert(b3, 'soulCore', 0.45); sim.beltInsert(b3, 'halo', 0.75); }
    // 给五台设备预填原料
    const feed = (bx, by, items) => {
      const b = w.getBuilding(bx, by);
      if (!b) return;
      for (const [id, n] of items) {
        for (let i = 0; i < n; i++) sim.machineAccept(b, id);
      }
    };
    feed(17, 8, [['lightDust', 1], ['soulCore', 1], ['lightDust', 1], ['soulCore', 1]]);
    feed(16, 9, [['priestBone', 2], ['goldenTear', 1], ['priestBone', 2], ['goldenTear', 1]]);
    feed(18, 9, [['sinAsh', 2], ['communionBread', 1], ['sinAsh', 2], ['communionBread', 1]]);
    feed(17, 10, [['lightDust', 2], ['goldenTear', 1], ['lightDust', 2], ['goldenTear', 1]]);
    feed(15, 9, [['cloudCotton', 2], ['holyOil', 2], ['cloudCotton', 2], ['holyOil', 2]]);
    feed(17, 9, [['greaterWings', 2], ['holyArmor', 2], ['seraphEye', 2], ['rune', 1], ['radiance', 1], ['geoCore', 1]]);
    // 各阶天使 + 两名残次品
    sim.spawnAngel('angel_t1', 30.5, 4.0);
    sim.spawnAngel('angel_t2', 31.0, 7.5);
    sim.spawnAngel('angel_t3', 31.5, 10.5);
    sim.spawnAngel('angel_t4', 32.0, 13.0);
    sim.spawnAngel('angel_t5', 32.5, 16.5);
    sim.spawnAngel('angel_t1', 29.0, 5.5, true);
    sim.spawnAngel('angel_t3', 29.5, 15.0, true);
    // 全部敌人(44×24 地图右侧)
    sim.wave = 1;
    sim.phase = 'prep';
    sim.prepTimer = 30;
    const place = (type, x, lane) => {
      const e = sim.spawnEnemy(type, lane);
      if (!e) return;
      e.x = x;
      if (!e.def.flying) { e.y = lane + 0.5; e.laneY = e.y; }
    };
    place('infantry', 38.2, 4);
    place('tank', 37.6, 8);
    place('aaGun', 39.8, 14);
    place('searchlight', 37.4, 16);
    place('radar', 39.4, 10);
    place('p51', 38.0, 6);
    place('bomber', 38.6, 18);
  }

  // ---------- 启动 ----------
  function init() {
    canvas.width = CFG.COLS * T + M * 2;
    canvas.height = CFG.ROWS * T + M * 2;
    state.renderer = new G.Renderer(canvas);
    buildBuildMenu();
    buildRecipeList();
    bindEvents();
    layoutCanvas();
    newGame();
    if (location.hash === '#demo') {
      runDemo();
    } else if (location.hash === '#demo2') {
      runDemo2();
    } else {
      showWelcome();
    }
    updateHud();
    refreshAudioUI();
    requestAnimationFrame(frame);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof window !== 'undefined' ? window : globalThis);
