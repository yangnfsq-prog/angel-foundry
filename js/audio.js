// js/audio.js
// Web Audio API 合成的游戏音效(不引入任何音频文件)
// 音效清单:
//   click      点击(通用按钮):短促方波
//   build      建造建筑(选择建筑工具):短促「咚 + 上升音」,方波 180Hz→420Hz,0.12s
//   ding       放置成功:清脆「叮」,正弦波 880Hz,0.15s
//   demolish   拆除:下降音 400Hz→150Hz
//   fail       缺资源 / 放置失败:两声低音 200Hz
//   hum        采料/生产:低频循环嗡嗡声(有设备工作时淡入,可静音)
//   foundryDone 铸造完成:上行和弦
//   beam       天使发射圣光:扫频
//   kill       敌人被击毁:噪声爆裂
//   alarm      敌方波次来袭:警报
//   hover      按钮悬停:极轻提示音
// 音量:均保持很小(0.1~0.15)由总音量与静音按钮统一控制
// 说明:AudioContext 由用户首次点击/触摸/按键时创建(浏览器要求用户手势);
//       默认开启;总音量与静音状态保存在 localStorage(AudioFX 自身负责,不影响游戏逻辑)
(function (G) {
  'use strict';

  const PREF_KEY = 'angel-foundry-audio-v1';

  class AudioFX {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.enabled = true;     // 总开关(静音按钮):默认开启
      this.volume = 0.7;       // 总音量 0~1
      this.hum = null;         // 生产嗡鸣声节点
      this.humTarget = 0;
      // 节流时间戳初始为 -1:保证 AudioContext 刚创建(currentTime≈0)时的第一声不会被节流吞掉
      this.lastClick = -1;
      this.lastHover = -1;
      this.lastBuild = -1;
      this.lastDing = -1;
      this.lastFail = -1;
      this.lastDemolish = -1;
      this.lastBeam = -1;
      this.lastKill = -1;
      this.noiseBuf = null;
      this.loadPrefs();
    }

    loadPrefs() {
      try {
        const raw = window.localStorage && window.localStorage.getItem(PREF_KEY);
        if (!raw) return;
        const p = JSON.parse(raw);
        if (typeof p.enabled === 'boolean') this.enabled = p.enabled;
        if (typeof p.volume === 'number') this.volume = Math.max(0, Math.min(1, p.volume));
      } catch (e) { /* 忽略本地存储异常 */ }
    }

    savePrefs() {
      try {
        if (window.localStorage) {
          window.localStorage.setItem(PREF_KEY, JSON.stringify({ enabled: this.enabled, volume: this.volume }));
        }
      } catch (e) { /* 忽略 */ }
    }

    // 必须在用户手势中调用:创建 / 恢复 AudioContext
    ensure() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        try {
          this.ctx = new AC();
        } catch (e) {
          this.ctx = null;
          return null;
        }
        this.master = this.ctx.createGain();
        this.master.gain.value = this.enabled ? this.volume : 0;
        this.master.connect(this.ctx.destination);
        this.buildHum();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(function () { /* 忽略 */ });
      }
      return this.ctx;
    }

    // 是否可发声(AudioContext 已创建、未静音、音量不为 0)
    canPlay() {
      return !!(this.ctx && this.enabled && this.volume > 0);
    }

    // ---------- 总音量 / 静音 ----------
    setVolume(v) {
      this.volume = Math.max(0, Math.min(1, v));
      this.applyMaster();
      this.savePrefs();
    }

    toggleMute() {
      this.enabled = !this.enabled;
      this.applyMaster();
      this.savePrefs();
      return this.enabled;
    }

    applyMaster() {
      if (!this.ctx || !this.master) return;
      const target = this.enabled ? this.volume : 0;
      const t = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setTargetAtTime(target, t, 0.02);
    }

    // ---------- 基础发声:振荡器 + 指数包络 ----------
    tone(freq, dur, opts) {
      if (!this.canPlay()) return;
      const ctx = this.ctx;
      opts = opts || {};
      const t0 = ctx.currentTime + (opts.delay || 0);
      const osc = ctx.createOscillator();
      osc.type = opts.type || 'square';
      osc.frequency.setValueAtTime(freq, t0);
      if (opts.toFreq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.toFreq), t0 + dur);
      }
      const g = ctx.createGain();
      const vol = (opts.gain == null ? 0.12 : opts.gain);
      const atk = (opts.attack == null ? 0.005 : opts.attack);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + atk);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t0);
      osc.stop(t0 + dur + 0.03);
    }

    // ---------- 点击(通用按钮):短促方波 ----------
    click() {
      const ctx = this.ctx;
      if (!ctx || !this.enabled) return;
      const now = ctx.currentTime;
      if (now - this.lastClick < 0.025) return;
      this.lastClick = now;
      this.tone(620, 0.055, { type: 'square', gain: 0.10 });
    }

    // ---------- 建造建筑:短促「咚 + 上升音」,方波 180Hz→420Hz,持续 0.12s(音量 0.13) ----------
    build() {
      const ctx = this.ctx;
      if (!ctx || !this.enabled) return;
      const now = ctx.currentTime;
      if (now - this.lastBuild < 0.09) return;
      this.lastBuild = now;
      this.tone(180, 0.12, { type: 'square', gain: 0.13, toFreq: 420, attack: 0.006 });
    }

    // ---------- 放置成功:清脆「叮」,正弦波 880Hz,0.15s(音量 0.13) ----------
    ding() {
      const ctx = this.ctx;
      if (!ctx || !this.enabled) return;
      const now = ctx.currentTime;
      if (now - this.lastDing < 0.04) return;
      this.lastDing = now;
      this.tone(880, 0.15, { type: 'sine', gain: 0.13, attack: 0.004 });
    }

    // ---------- 拆除:下降音 400Hz→150Hz(音量 0.12) ----------
    demolish() {
      const ctx = this.ctx;
      if (!ctx || !this.enabled) return;
      const now = ctx.currentTime;
      if (now - this.lastDemolish < 0.07) return;
      this.lastDemolish = now;
      this.tone(400, 0.14, { type: 'square', gain: 0.12, toFreq: 150, attack: 0.004 });
    }

    // ---------- 缺资源 / 放置失败:两声低音 200Hz(音量 0.11) ----------
    fail() {
      const ctx = this.ctx;
      if (!ctx || !this.enabled) return;
      const now = ctx.currentTime;
      if (now - this.lastFail < 0.15) return;
      this.lastFail = now;
      this.tone(200, 0.085, { type: 'square', gain: 0.11, attack: 0.005 });
      this.tone(200, 0.085, { type: 'square', gain: 0.11, delay: 0.12, attack: 0.005 });
    }

    // ---------- 按钮悬停:极轻提示音 ----------
    hover() {
      const ctx = this.ctx;
      if (!ctx || !this.enabled) return;
      const now = ctx.currentTime;
      if (now - this.lastHover < 0.045) return;
      this.lastHover = now;
      this.tone(1046.5, 0.028, { type: 'sine', gain: 0.018, attack: 0.004 });
    }

    // ---------- 铸造完成:上行和弦 ----------
    foundryDone() {
      if (!this.canPlay()) return;
      const notes = [523.25, 659.25, 783.99, 1046.5];   // C5 E5 G5 C6
      for (let i = 0; i < notes.length; i++) {
        this.tone(notes[i], 0.44, { type: 'triangle', gain: 0.085, delay: i * 0.075, attack: 0.012 });
        this.tone(notes[i] * 2, 0.22, { type: 'sine', gain: 0.022, delay: i * 0.075, attack: 0.01 });
      }
    }

    // ---------- 天使发射圣光:扫频 ----------
    beam() {
      const ctx = this.ctx;
      if (!ctx || !this.enabled) return;
      const now = ctx.currentTime;
      if (now - this.lastBeam < 0.075) return;
      this.lastBeam = now;
      this.tone(1250, 0.13, { type: 'triangle', gain: 0.055, toFreq: 380, attack: 0.008 });
    }

    // ---------- 敌人被击毁:噪声爆裂 ----------
    kill() {
      const ctx = this.ctx;
      if (!ctx || !this.enabled) return;
      const now = ctx.currentTime;
      if (now - this.lastKill < 0.05) return;
      this.lastKill = now;
      // 缓存 0.3 秒白噪声
      if (!this.noiseBuf) {
        const len = Math.floor(ctx.sampleRate * 0.3);
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this.noiseBuf = buf;
      }
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.Q.value = 0.8;
      filt.frequency.setValueAtTime(1400, now);
      filt.frequency.exponentialRampToValueAtTime(220, now + 0.25);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.14, now + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
      src.connect(filt);
      filt.connect(g);
      g.connect(this.master);
      src.start(now);
      src.stop(now + 0.3);
    }

    // ---------- 敌方波次来袭:警报 ----------
    alarm() {
      if (!this.canPlay()) return;
      // 两轮「低 → 高」锯齿警报
      for (let i = 0; i < 2; i++) {
        const d = i * 0.36;
        this.tone(520, 0.34, { type: 'sawtooth', gain: 0.06, toFreq: 880, delay: d, attack: 0.02 });
        this.tone(880, 0.18, { type: 'square', gain: 0.022, toFreq: 520, delay: d + 0.34, attack: 0.01 });
      }
    }

    // ---------- 采料 / 生产:低频循环嗡嗡声(可静音) ----------
    buildHum() {
      const ctx = this.ctx;
      if (!ctx || this.hum) return;
      const g = ctx.createGain();
      g.gain.value = 0;
      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = 150;
      filt.Q.value = 2.5;
      const o1 = ctx.createOscillator();
      o1.type = 'sawtooth';
      o1.frequency.value = 52;
      const o2 = ctx.createOscillator();
      o2.type = 'square';
      o2.frequency.value = 78.5;
      const g2 = ctx.createGain();
      g2.gain.value = 0.32;
      // 轻微颤动:让滤波器频率缓慢起伏
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 5.2;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 28;
      lfo.connect(lfoGain);
      lfoGain.connect(filt.frequency);
      o1.connect(filt);
      o2.connect(g2);
      g2.connect(filt);
      filt.connect(g);
      g.connect(this.master);
      o1.start();
      o2.start();
      lfo.start();
      this.hum = { g: g, o1: o1, o2: o2, lfo: lfo, filt: filt };
      this.humTarget = 0;
    }

    // 有设备采料/生产时开启,否则淡出;静音由 master 统一处理
    setHum(on) {
      if (!this.hum) return;
      const target = on ? 0.055 : 0;
      if (this.humTarget === target) return;
      this.humTarget = target;
      const t = this.ctx.currentTime;
      this.hum.g.gain.cancelScheduledValues(t);
      this.hum.g.gain.setTargetAtTime(target, t, 0.25);
    }
  }

  G.AudioFX = AudioFX;
})(typeof window !== 'undefined' ? window : globalThis);
