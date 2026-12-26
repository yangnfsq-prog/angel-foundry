// tools/gen-resource-assets.mjs
// 使用免费的 Pollinations 图片接口生成 8 种原料(矿点)的图片素材(无需任何 API Key)
// 用法:在项目根目录执行  node tools/gen-resource-assets.mjs
// 说明:
//   - 已存在的文件不会覆盖(想重新生成请先手动删除对应文件)
//   - 每张图失败后重试 3 次,间隔 2000ms
//   - 接口可能返回 PNG / JPEG / WEBP 字节流,统一按 assets/resource_<id>.png 保存,浏览器按内容自动识别

import { mkdir, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'assets');

const API = 'https://image.pollinations.ai/prompt/';
const RETRY_COUNT = 3;
const RETRY_DELAY_MS = 2000;
const REQUEST_TIMEOUT_MS = 120000;
const BETWEEN_DELAY_MS = 600;

// 原料 id 与提示词(与 js/config.js 的 RESOURCES 对应)
const ASSETS = [
  { id: 'holyBlood',      prompt: 'pixel art, glowing red holy blood drop vial, 64x64, game icon' },
  { id: 'lightDust',      prompt: 'pixel art, golden glowing holy dust sparkles, 64x64, game icon' },
  { id: 'priestBone',     prompt: 'pixel art, ancient priest skull bone, 64x64, game icon' },
  { id: 'cloudCotton',    prompt: 'pixel art, fluffy white cloud cotton ball, 64x64, game icon' },
  { id: 'goldenTear',     prompt: 'pixel art, golden teardrop gem, 64x64, game icon' },
  { id: 'holyOil',        prompt: 'pixel art, green holy oil bottle, 64x64, game icon' },
  { id: 'communionBread', prompt: 'pixel art, loaf of holy communion bread, 64x64, game icon' },
  { id: 'sinAsh',         prompt: 'pixel art, pile of grey ash, 64x64, game icon' },
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function exists(file) {
  try { await access(file); return true; } catch { return false; }
}

function looksLikeImage(buf) {
  if (!buf || buf.length < 200) return false;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true;
  if (buf[0] === 0xff && buf[1] === 0xd8) return true;
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return true;
  if (buf.toString('ascii', 0, 3) === 'GIF') return true;
  return false;
}

async function downloadOnce(asset) {
  const url = API + encodeURIComponent(asset.prompt) + '?width=64&height=64&nologo=true&model=flux';
  const res = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const type = res.headers.get('content-type') || '';
  if (!type.startsWith('image/')) throw new Error('返回的不是图片(content-type: ' + type + ')');
  const buf = Buffer.from(await res.arrayBuffer());
  if (!looksLikeImage(buf)) throw new Error('图片内容校验失败(' + buf.length + ' 字节)');
  return buf;
}

async function generateOne(asset) {
  const name = 'resource_' + asset.id + '.png';
  const outFile = path.join(OUT_DIR, name);
  if (await exists(outFile)) return { status: 'skipped', name };

  let lastErr = null;
  for (let attempt = 1; attempt <= 1 + RETRY_COUNT; attempt++) {
    try {
      const buf = await downloadOnce(asset);
      await writeFile(outFile, buf);
      return { status: 'ok', name, bytes: buf.length, attempts: attempt };
    } catch (err) {
      lastErr = err;
      if (attempt <= RETRY_COUNT) {
        console.log('  ↻ ' + name + ' 第 ' + attempt + ' 次失败(' + err.message + '),' + RETRY_DELAY_MS + 'ms 后重试…');
        await sleep(RETRY_DELAY_MS);
      }
    }
  }
  return { status: 'failed', name, error: lastErr ? lastErr.message : '未知错误' };
}

async function main() {
  console.log('炽天工坊 · 原料素材生成(tools/gen-resource-assets.mjs)');
  console.log('输出目录:' + OUT_DIR + '\n');
  await mkdir(OUT_DIR, { recursive: true });

  const okList = [];
  const skipList = [];
  const failList = [];

  for (let i = 0; i < ASSETS.length; i++) {
    const asset = ASSETS[i];
    console.log('[' + (i + 1) + '/' + ASSETS.length + '] resource_' + asset.id + '.png');
    const r = await generateOne(asset);
    if (r.status === 'ok') {
      okList.push(r.name + '(' + Math.round(r.bytes / 1024) + 'KB,第' + r.attempts + '次成功)');
      console.log('  ✓ 已下载 ' + Math.round(r.bytes / 1024) + 'KB');
    } else if (r.status === 'skipped') {
      skipList.push(r.name);
      console.log('  - 已存在,跳过');
    } else {
      failList.push(r.name + '(' + r.error + ')');
      console.log('  ✗ 失败:' + r.error);
    }
    if (i < ASSETS.length - 1) await sleep(BETWEEN_DELAY_MS);
  }

  console.log('\n========== 结果汇总 ==========');
  console.log('成功 ' + okList.length + ' 个:'); for (const s of okList) console.log('  ✓ ' + s);
  console.log('跳过 ' + skipList.length + ' 个(已存在):'); for (const s of skipList) console.log('  - ' + s);
  console.log('失败 ' + failList.length + ' 个:'); for (const s of failList) console.log('  ✗ ' + s);
  if (failList.length > 0) process.exitCode = 1;
}

main().catch((err) => { console.error('脚本运行出错:' + err.message); process.exitCode = 1; });
