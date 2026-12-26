// tools/gen-assets.mjs
// 使用免费的 Pollinations 图片接口生成「炽天工坊」游戏素材(无需任何 API Key)
// 用法:在项目根目录执行  node tools/gen-assets.mjs
// 说明:
//   - 已存在的文件不会覆盖(想重新生成请先手动删除对应文件)
//   - 每张图失败后重试 3 次,间隔 2000ms
//   - 接口可能返回 PNG / JPEG / WEBP 字节流,统一按 assets/<name>.png 保存,浏览器按内容自动识别

import { mkdir, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'assets');

const API = 'https://image.pollinations.ai/prompt/';
const RETRY_COUNT = 3;          // 失败后重试次数
const RETRY_DELAY_MS = 2000;    // 重试间隔
const REQUEST_TIMEOUT_MS = 120000;
const BETWEEN_DELAY_MS = 600;   // 两张图之间的间隔,避免过快请求

// 素材清单:文件名、提示词、尺寸(默认 64×64,背景 512×512)
const ASSETS = [
  { name: 'building_quarry.png',  prompt: 'pixel art, heavenly crystal quarry machine, 64x64, game sprite, transparent background' },
  { name: 'building_furnace.png', prompt: 'pixel art, golden furnace with holy flame, 64x64, game sprite, transparent background' },
  { name: 'building_wing.png',    prompt: 'pixel art, machine weaving white angel wings, 64x64, game sprite, transparent background' },
  { name: 'building_eye.png',     prompt: 'pixel art, machine with many glowing eyes, 64x64, game sprite, transparent background' },
  { name: 'building_altar.png',   prompt: 'pixel art, circular altar with halo, gold and blue, 64x64, game sprite, transparent background' },
  { name: 'building_armor.png',   prompt: 'pixel art, anvil forging holy armor, 64x64, game sprite, transparent background' },
  { name: 'building_rune.png',    prompt: 'pixel art, rune seal press machine, 64x64, game sprite, transparent background' },
  { name: 'angel_guardian.png',   prompt: 'pixel art, armored guardian angel with halo and sword, 64x64, game sprite, transparent background' },
  { name: 'angel_seraph.png',     prompt: 'pixel art, six-winged seraph with one giant glowing eye and halo, 64x64, game sprite, transparent background' },
  { name: 'angel_multieye.png',   prompt: 'pixel art, angel with many eyes and wings, 64x64, game sprite, transparent background' },
  { name: 'enemy_tank.png',       prompt: 'pixel art, WWII tank side view, olive green, 64x64, game sprite, transparent background' },
  { name: 'enemy_plane.png',      prompt: 'pixel art, WWII P-51 fighter plane, side view, 64x64, game sprite, transparent background' },
  { name: 'enemy_infantry.png',   prompt: 'pixel art, WWII soldier, 64x64, game sprite, transparent background' },
  { name: 'background.png',       prompt: 'pixel art, heavenly cloud sea, blue sky, 512x512', size: 512 },
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function exists(file) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

// 校验内容确实是图片字节流(PNG / JPEG / WEBP / GIF)
function looksLikeImage(buf) {
  if (!buf || buf.length < 200) return false;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true; // PNG
  if (buf[0] === 0xff && buf[1] === 0xd8) return true;                                     // JPEG
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return true; // WEBP
  if (buf.toString('ascii', 0, 3) === 'GIF') return true;                                  // GIF
  return false;
}

function buildUrl(asset) {
  const size = asset.size || 64;
  const prompt = encodeURIComponent(asset.prompt);
  return API + prompt + '?width=' + size + '&height=' + size + '&nologo=true&model=flux';
}

async function downloadOnce(asset) {
  const url = buildUrl(asset);
  const res = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const type = res.headers.get('content-type') || '';
  if (!type.startsWith('image/')) throw new Error('返回的不是图片(content-type: ' + type + ')');
  const buf = Buffer.from(await res.arrayBuffer());
  if (!looksLikeImage(buf)) throw new Error('图片内容校验失败(' + buf.length + ' 字节)');
  return buf;
}

async function generateOne(asset) {
  const outFile = path.join(OUT_DIR, asset.name);
  if (await exists(outFile)) return { status: 'skipped', name: asset.name };

  let lastErr = null;
  let current = asset;
  // 首次请求 + 最多重试 3 次
  for (let attempt = 1; attempt <= 1 + RETRY_COUNT; attempt++) {
    try {
      const buf = await downloadOnce(current);
      await writeFile(outFile, buf);
      return { status: 'ok', name: asset.name, bytes: buf.length, attempts: attempt };
    } catch (err) {
      lastErr = err;
      if (attempt <= RETRY_COUNT) {
        console.log('  ↻ ' + asset.name + ' 第 ' + attempt + ' 次失败(' + err.message + '),' + RETRY_DELAY_MS + 'ms 后重试…');
        await sleep(RETRY_DELAY_MS);
      }
    }
  }
  return { status: 'failed', name: asset.name, error: lastErr ? lastErr.message : '未知错误' };
}

async function main() {
  console.log('炽天工坊 · 素材生成(tools/gen-assets.mjs)');
  console.log('输出目录:' + OUT_DIR + '\n');
  await mkdir(OUT_DIR, { recursive: true });

  const okList = [];
  const skipList = [];
  const failList = [];

  for (let i = 0; i < ASSETS.length; i++) {
    const asset = ASSETS[i];
    console.log('[' + (i + 1) + '/' + ASSETS.length + '] ' + asset.name);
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
  console.log('成功 ' + okList.length + ' 个:');
  for (const s of okList) console.log('  ✓ ' + s);
  console.log('跳过 ' + skipList.length + ' 个(已存在):');
  for (const s of skipList) console.log('  - ' + s);
  console.log('失败 ' + failList.length + ' 个:');
  for (const s of failList) console.log('  ✗ ' + s);

  if (failList.length > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error('脚本运行出错:' + err.message);
  process.exitCode = 1;
});
