#!/usr/bin/env node
// Builds reference/render comparison images for the Cook Loop.
//
// Modes:
//   --out <file>        Single stacked image (reference left, render right, one row per shot)
//   --per-shot <dir>    One full-resolution side-by-side image per shot (S01.jpg, S02.jpg, ...)
//                       Recommended for Gemini and vision critics to avoid downsampling detail.
//   --crops <dir>       Per-shot 3-band 1:1 detail crop sheets (horizon, center, foreground)
//                       for inspecting far-distance foliage, materials, and typography.
//   --diff <dir>        Per-shot spatial difference heatmaps (S01_diff.jpg, ...) overlaid on
//                       a dimmed reference guide. Use ONLY for "recreate closely" runs with
//                       locked framing (never for "same quality, own style" or with --blind).
//   --blind             Randomly swap left/right per shot for true blind-pair testing.
//                       Prints JSON answer key to stdout (or writes to --key <file>).
//
// Options:
//   --height <px>       Cell height in px (default: 540 for --out, 720 for --per-shot/--diff)
//   --aspect <w:h|auto> Cell aspect ratio (default: 16:9; use "auto" to match each reference)
//   --crop-height <px>  Cell height for --crops sheets (default: 360)
//   --crop-frac <0-1>   Fraction of frame height/width per crop window (default: 0.35)
//   --prefix <str>      Shot filename prefix for --per-shot/--crops/--diff (default: S)
//   --ext <jpg|png>     Output format for --per-shot/--crops/--diff (default: jpg)
//   --seed <str>        Deterministic seed for --blind L/R assignment
//   --key <file>        Write --blind JSON answer key to file instead of stdout
//
// Needs Node 18+ and ffmpeg/ffprobe on PATH.

import { spawnSync } from 'node:child_process';
import { createHash, randomInt } from 'node:crypto';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const DEFAULTS = Object.freeze({
  STACK_HEIGHT: 540,
  PER_SHOT_HEIGHT: 720,
  MIN_HEIGHT: 64,
  ASPECT: '16:9',
  CROP_HEIGHT: 360,
  CROP_FRAC: 0.35,
  MIN_CROP_FRAC: 0.1,
  MAX_CROP_FRAC: 0.8,
  PREFIX: 'S',
  EXT: 'jpg',
  JPEG_QUALITY: '2',
  DIFF_BG_DIM: 0.35,
  DIFF_GAIN_R: 5,
  DIFF_GAIN_G: 4,
  DIFF_OFFSET_G: 40,
  DIFF_GAIN_B: 4,
  DIFF_OFFSET_B: 105,
  CROP_BANDS: [
    { name: 'horizon', cx: 0.5, cy: 0.3 },
    { name: 'center', cx: 0.5, cy: 0.5 },
    { name: 'foreground', cx: 0.5, cy: 0.78 },
  ],
});

const USAGE = [
  'usage: node side-by-side.mjs [options] ref1.png render1.png [ref2.png render2.png ...]',
  '  --out <file>         Stacked overview image (reference left, render right)',
  '  --per-shot <dir>     Individual side-by-side image per shot (S01.jpg, ...)',
  '  --crops <dir>        Individual 3-band detail crop sheets per shot (S01_crops.jpg, ...)',
  '  --diff <dir>         Spatial diff heatmap per shot (S01_diff.jpg; "recreate closely" only)',
  '  --blind              Randomize left/right order per shot and emit JSON key',
  '  --seed <str>         Deterministic seed for --blind order',
  '  --key <file>         Write --blind JSON key to file instead of stdout',
  '  --height <px>        Cell height (default 540 for --out, 720 for --per-shot/--diff)',
  '  --aspect <w:h|auto>  Cell aspect ratio (default 16:9; "auto" matches reference)',
  '  --crop-height <px>   Crop cell height (default 360)',
  '  --crop-frac <float>  Normalized crop size 0.1-0.8 (default 0.35)',
  '  --prefix <str>       Shot prefix for per-shot/crop/diff files (default S)',
  '  --ext <jpg|png>      File extension for per-shot/crop/diff outputs (default jpg)',
].join('\n');

function fail(msg) {
  console.error(`side-by-side: ${msg}`);
  console.error(USAGE);
  process.exit(1);
}

function nextArg(args, i, flag) {
  if (i + 1 >= args.length) fail(`missing value for ${flag}`);
  return args[i + 1];
}

function parseNonEmpty(raw, flag) {
  if (String(raw).trim() === '') fail(`${flag} must be non-empty`);
  return raw;
}

function parseStrictNumber(raw, flag) {
  if (String(raw).trim() === '') fail(`${flag} must be a number`);
  const n = Number(raw);
  if (!Number.isFinite(n)) fail(`${flag} must be a finite number`);
  return n;
}

function even(n) {
  const rounded = Math.round(n);
  return Math.max(2, rounded - (rounded % 2));
}

function parseAspect(aspect) {
  if (aspect === 'auto') return null;
  const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(aspect || '');
  if (!m) fail('--aspect must be <w>:<h> (e.g. 16:9) or "auto"');
  const aw = Number(m[1]);
  const ah = Number(m[2]);
  if (!Number.isFinite(aw) || !Number.isFinite(ah) || aw <= 0 || ah <= 0) {
    fail('--aspect dimensions must be positive');
  }
  return aw / ah;
}

function probeDimensions(file) {
  const res = spawnSync(
    'ffprobe',
    [
      '-v', 'error',
      '-select_streams', 'v:0',
      '-show_entries', 'stream=width,height',
      '-of', 'csv=s=x:p=0',
      file,
    ],
    { encoding: 'utf8' }
  );
  if (res.error || res.status !== 0) {
    fail(`ffprobe failed on ${file}: ${res.stderr || res.error?.message}`);
  }
  const [wStr, hStr] = res.stdout.trim().split('x');
  const w = Number(wStr);
  const h = Number(hStr);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
    fail(`could not read image dimensions for ${file}: "${res.stdout.trim()}"`);
  }
  return { w, h };
}

function decideSwap(blind, seed, shotIndex) {
  if (!blind) return false;
  if (seed !== null) {
    const digest = createHash('sha256').update(`${seed}:${shotIndex}`).digest();
    return (digest[0] & 1) === 1;
  }
  return randomInt(0, 2) === 1;
}

function ensureParentDir(filePath) {
  const dir = dirname(filePath);
  if (dir && dir !== '.') mkdirSync(dir, { recursive: true });
}

function runFfmpeg(ffArgs) {
  const run = spawnSync('ffmpeg', ffArgs, { encoding: 'utf8' });
  if (run.error || run.status !== 0) {
    fail(`ffmpeg failed:\n${run.stderr || run.error?.message}`);
  }
}

function qualityArgs(outPath) {
  return /\.png$/i.test(outPath) ? [] : ['-q:v', DEFAULTS.JPEG_QUALITY];
}

function formatShotId(prefix, idx) {
  return `${prefix}${String(idx + 1).padStart(2, '0')}`;
}

function fitFilter(w, h) {
  return `format=rgb24,scale=w=${w}:h=${h}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1`;
}

function renderPairImage(leftFile, rightFile, w, h, outFile) {
  ensureParentDir(outFile);
  const fit = fitFilter(w, h);
  const graph = [
    `[0:v]${fit}[c0]`,
    `[1:v]${fit}[c1]`,
    '[c0][c1]hstack=inputs=2[outv]',
  ].join(';');
  runFfmpeg([
    '-hide_banner', '-loglevel', 'error', '-y',
    '-i', leftFile, '-i', rightFile,
    '-filter_complex', graph,
    '-map', '[outv]', '-frames:v', '1',
    ...qualityArgs(outFile),
    outFile,
  ]);
}

function renderStackedOverview(orderedPairs, w, h, outFile) {
  ensureParentDir(outFile);
  const fit = fitFilter(w, h);
  const graph = [];
  const inputs = [];
  for (let r = 0; r < orderedPairs.length; r++) {
    inputs.push(orderedPairs[r].leftFile, orderedPairs[r].rightFile);
    const i0 = 2 * r;
    const i1 = 2 * r + 1;
    graph.push(
      `[${i0}:v]${fit}[c${i0}]`,
      `[${i1}:v]${fit}[c${i1}]`,
      `[c${i0}][c${i1}]hstack=inputs=2[row${r}]`
    );
  }
  if (orderedPairs.length === 1) {
    graph.push('[row0]null[outv]');
  } else {
    const rows = Array.from({ length: orderedPairs.length }, (_, r) => `[row${r}]`).join('');
    graph.push(`${rows}vstack=inputs=${orderedPairs.length}[outv]`);
  }
  const ffArgs = ['-hide_banner', '-loglevel', 'error', '-y'];
  for (const f of inputs) ffArgs.push('-i', f);
  ffArgs.push('-filter_complex', graph.join(';'), '-map', '[outv]', '-frames:v', '1', ...qualityArgs(outFile), outFile);
  runFfmpeg(ffArgs);
}

function renderCropSheet(leftFile, rightFile, refDims, cropHeight, cropFrac, outFile) {
  ensureParentDir(outFile);
  const baseW = even(refDims.w);
  const baseH = even(refDims.h);
  const cw = Math.min(baseW, Math.max(2, even(baseW * cropFrac)));
  const ch = Math.min(baseH, Math.max(2, even(baseH * cropFrac)));
  const outH = even(cropHeight);
  const outW = even((outH * cw) / ch);

  const bands = DEFAULTS.CROP_BANDS;
  const splitL = bands.map((_, i) => `[l${i}]`).join('');
  const splitR = bands.map((_, i) => `[r${i}]`).join('');

  const graph = [
    `[0:v]format=rgb24,scale=${baseW}:${baseH}:flags=lanczos,setsar=1,split=${bands.length}${splitL}`,
    `[1:v]format=rgb24,scale=${baseW}:${baseH}:flags=lanczos,setsar=1,split=${bands.length}${splitR}`,
  ];

  for (let i = 0; i < bands.length; i++) {
    const b = bands[i];
    const x = Math.max(0, Math.min(baseW - cw, Math.round(b.cx * baseW - cw / 2)));
    const y = Math.max(0, Math.min(baseH - ch, Math.round(b.cy * baseH - ch / 2)));
    graph.push(
      `[l${i}]crop=${cw}:${ch}:${x}:${y},scale=${outW}:${outH}:flags=lanczos,setsar=1[lc${i}]`,
      `[r${i}]crop=${cw}:${ch}:${x}:${y},scale=${outW}:${outH}:flags=lanczos,setsar=1[rc${i}]`,
      `[lc${i}][rc${i}]hstack=inputs=2[crow${i}]`
    );
  }
  const allRows = bands.map((_, i) => `[crow${i}]`).join('');
  graph.push(`${allRows}vstack=inputs=${bands.length}[outv]`);

  runFfmpeg([
    '-hide_banner', '-loglevel', 'error', '-y',
    '-i', leftFile, '-i', rightFile,
    '-filter_complex', graph.join(';'),
    '-map', '[outv]', '-frames:v', '1',
    ...qualityArgs(outFile),
    outFile,
  ]);
  return { outW, outH, cropW: cw, cropH: ch, bands: bands.map((b) => b.name) };
}

function renderDiffHeatmap(refFile, renderFile, w, h, outFile) {
  ensureParentDir(outFile);
  // Keep scale+pad in rgb24 (pad does not support gbrp), then convert to planar gbrp
  // right before blend so ffmpeg never silently falls back to yuv420p.
  const fitGbrp = `${fitFilter(w, h)},format=gbrp`;
  const dim = DEFAULTS.DIFF_BG_DIM;
  const rExpr = `clip(val*${DEFAULTS.DIFF_GAIN_R},0,255)`;
  const gExpr = `clip((val-${DEFAULTS.DIFF_OFFSET_G})*${DEFAULTS.DIFF_GAIN_G},0,255)`;
  const bExpr = `clip((val-${DEFAULTS.DIFF_OFFSET_B})*${DEFAULTS.DIFF_GAIN_B},0,255)`;
  // Equal 1/3 RGB weighting preserves blue sky/water differences that BT.601 luma underweights.
  const avgRgb = 'colorchannelmixer=rr=0.333:rg=0.333:rb=0.333:gr=0.333:gg=0.333:gb=0.333:br=0.333:bg=0.333:bb=0.333';

  const graph = [
    `[0:v]${fitGbrp},split=2[ref_d][ref_bg]`,
    `[1:v]${fitGbrp}[ren_d]`,
    `[ref_bg]format=gray,format=gbrp,lutrgb=r='val*${dim}':g='val*${dim}':b='val*${dim}'[bg]`,
    `[ref_d][ren_d]blend=all_mode=difference,${avgRgb},lutrgb=r='${rExpr}':g='${gExpr}':b='${bExpr}'[heat]`,
    '[bg][heat]blend=all_mode=addition,format=rgb24[outv]',
  ].join(';');

  runFfmpeg([
    '-hide_banner', '-loglevel', 'error', '-y',
    '-i', refFile, '-i', renderFile,
    '-filter_complex', graph,
    '-map', '[outv]', '-frames:v', '1',
    ...qualityArgs(outFile),
    outFile,
  ]);
}

// Parse CLI arguments
const args = process.argv.slice(2);
let out = null;
let perShotDir = null;
let cropsDir = null;
let diffDir = null;
let height = null;
let aspect = DEFAULTS.ASPECT;
let cropHeight = DEFAULTS.CROP_HEIGHT;
let cropFrac = DEFAULTS.CROP_FRAC;
let prefix = DEFAULTS.PREFIX;
let ext = DEFAULTS.EXT;
let blind = false;
let seed = null;
let keyFile = null;
const inputs = [];

for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--out') out = parseNonEmpty(nextArg(args, i++, a), a);
  else if (a === '--per-shot') perShotDir = parseNonEmpty(nextArg(args, i++, a), a);
  else if (a === '--crops') cropsDir = parseNonEmpty(nextArg(args, i++, a), a);
  else if (a === '--diff') diffDir = parseNonEmpty(nextArg(args, i++, a), a);
  else if (a === '--height') height = parseStrictNumber(nextArg(args, i++, a), a);
  else if (a === '--aspect') aspect = nextArg(args, i++, a);
  else if (a === '--crop-height') cropHeight = parseStrictNumber(nextArg(args, i++, a), a);
  else if (a === '--crop-frac') cropFrac = parseStrictNumber(nextArg(args, i++, a), a);
  else if (a === '--prefix') prefix = nextArg(args, i++, a);
  else if (a === '--ext') ext = nextArg(args, i++, a).replace(/^\./, '').toLowerCase();
  else if (a === '--blind') blind = true;
  else if (a === '--seed') seed = parseNonEmpty(nextArg(args, i++, a), a);
  else if (a === '--key') keyFile = parseNonEmpty(nextArg(args, i++, a), a);
  else if (a === '-h' || a === '--help') { console.log(USAGE); process.exit(0); }
  else if (a.startsWith('-')) fail(`unknown option: ${a}`);
  else inputs.push(a);
}

if (!out && !perShotDir && !cropsDir && !diffDir) {
  fail('specify at least one output: --out <file>, --per-shot <dir>, --crops <dir>, or --diff <dir>');
}
if (blind && diffDir) {
  fail('--diff cannot be combined with --blind (spatial diff overlays the reference landmark guide and would leak blind order)');
}
if (height !== null && (!Number.isInteger(height) || height < DEFAULTS.MIN_HEIGHT)) {
  fail(`--height must be an integer >= ${DEFAULTS.MIN_HEIGHT}`);
}
if (!Number.isInteger(cropHeight) || cropHeight < DEFAULTS.MIN_HEIGHT) {
  fail(`--crop-height must be an integer >= ${DEFAULTS.MIN_HEIGHT}`);
}
if (!Number.isFinite(cropFrac) || cropFrac < DEFAULTS.MIN_CROP_FRAC || cropFrac > DEFAULTS.MAX_CROP_FRAC) {
  fail(`--crop-frac must be between ${DEFAULTS.MIN_CROP_FRAC} and ${DEFAULTS.MAX_CROP_FRAC}`);
}
if (ext !== 'jpg' && ext !== 'png') fail('--ext must be "jpg" or "png"');
if (!/^[A-Za-z0-9_-]+$/.test(prefix)) fail('--prefix must be alphanumeric, hyphen, or underscore');

const fixedRatio = parseAspect(aspect);
if (inputs.length < 2 || inputs.length % 2 !== 0) {
  fail('give images in pairs: reference first, then render');
}
for (const f of inputs) {
  if (!existsSync(f) || !statSync(f).isFile()) fail(`not a file: ${f}`);
}

const probeFf = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' });
if (probeFf.error || probeFf.status !== 0) fail('ffmpeg not found on PATH');

const needsProbe = fixedRatio === null || cropsDir !== null;
if (needsProbe) {
  const probeFp = spawnSync('ffprobe', ['-version'], { encoding: 'utf8' });
  if (probeFp.error || probeFp.status !== 0) fail('ffprobe not found on PATH (needed for --aspect auto and --crops)');
}

const pairCount = inputs.length / 2;
const pairs = [];
for (let r = 0; r < pairCount; r++) {
  const ref = inputs[2 * r];
  const render = inputs[2 * r + 1];
  const swapped = decideSwap(blind, seed, r);
  const refDims = needsProbe ? probeDimensions(ref) : null;
  pairs.push({
    shot: formatShotId(prefix, r),
    ref,
    render,
    refDims,
    swapped,
    leftRole: swapped ? 'render' : 'ref',
    rightRole: swapped ? 'ref' : 'render',
    leftFile: swapped ? render : ref,
    rightFile: swapped ? ref : render,
  });
}

const keyEntries = pairs.map((p) => ({
  shot: p.shot,
  left: p.leftRole,
  right: p.rightRole,
  ref: p.ref,
  render: p.render,
  files: {},
}));

if (perShotDir) {
  mkdirSync(perShotDir, { recursive: true });
  const h = even(height ?? DEFAULTS.PER_SHOT_HEIGHT);
  for (let i = 0; i < pairs.length; i++) {
    const p = pairs[i];
    const ratio = fixedRatio ?? p.refDims.w / p.refDims.h;
    const w = even(h * ratio);
    const dest = join(perShotDir, `${p.shot}.${ext}`);
    renderPairImage(p.leftFile, p.rightFile, w, h, dest);
    keyEntries[i].files.pair = dest;
  }
  if (!blind || keyFile) {
    console.log(`wrote ${pairs.length} per-shot comparison${pairs.length > 1 ? 's' : ''} to ${perShotDir}/ (height ${h}px${blind ? ', BLIND order' : ', ref left / render right'})`);
  }
}

if (cropsDir) {
  mkdirSync(cropsDir, { recursive: true });
  for (let i = 0; i < pairs.length; i++) {
    const p = pairs[i];
    const dest = join(cropsDir, `${p.shot}_crops.${ext}`);
    renderCropSheet(p.leftFile, p.rightFile, p.refDims, cropHeight, cropFrac, dest);
    keyEntries[i].files.crops = dest;
  }
  if (!blind || keyFile) {
    console.log(`wrote ${pairs.length} detail crop sheet${pairs.length > 1 ? 's' : ''} to ${cropsDir}/ (bands: ${DEFAULTS.CROP_BANDS.map((b) => b.name).join(', ')})`);
  }
}

if (diffDir) {
  mkdirSync(diffDir, { recursive: true });
  const h = even(height ?? DEFAULTS.PER_SHOT_HEIGHT);
  for (let i = 0; i < pairs.length; i++) {
    const p = pairs[i];
    const ratio = fixedRatio ?? p.refDims.w / p.refDims.h;
    const w = even(h * ratio);
    const dest = join(diffDir, `${p.shot}_diff.${ext}`);
    renderDiffHeatmap(p.ref, p.render, w, h, dest);
    keyEntries[i].files.diff = dest;
  }
  console.log(`wrote ${pairs.length} spatial diff heatmap${pairs.length > 1 ? 's' : ''} to ${diffDir}/ (height ${h}px, "recreate closely" mode)`);
}

if (out) {
  const h = even(height ?? DEFAULTS.STACK_HEIGHT);
  const ratio = fixedRatio ?? pairs[0].refDims.w / pairs[0].refDims.h;
  const w = even(h * ratio);
  renderStackedOverview(pairs, w, h, out);
  for (const e of keyEntries) e.files.overview = out;
  if (!blind || keyFile) {
    console.log(`wrote ${out}: ${pairs.length} row${pairs.length > 1 ? 's' : ''} of ${w}x${h} cells${blind ? ', BLIND order' : ', reference left, render right'}`);
  }
}

if (blind) {
  const payload = JSON.stringify({ mode: 'blind', seed, pairs: keyEntries }, null, 2);
  if (keyFile) {
    ensureParentDir(keyFile);
    writeFileSync(keyFile, `${payload}\n`, 'utf8');
    console.log(`wrote blind answer key to ${keyFile} (keep out of critic prompts)`);
  } else {
    console.log(payload);
  }
}
