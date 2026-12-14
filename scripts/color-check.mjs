#!/usr/bin/env node
// Objective per-region color, saturation, brightness, hue, and contrast check.
// Compares one or more (reference, render) image pairs on an aspect-preserving
// grid using Node 18+ and ffmpeg/ffprobe (zero Python/NumPy/Pillow dependencies).
//
// Usage:
//   node color-check.mjs ref.png render.png [ref2.png render2.png ...]
// Options:
//   --grid <N>           Grid cells per axis (default: 4 -> 4x4 = 16 regions)
//   --width <px>         Analysis sample width (default: 256)
//   --warn-sat <float>   Flag saturation delta above this magnitude (default: 0.05)
//   --warn-val <float>   Flag brightness delta above this magnitude (default: 0.05)
//   --warn-con <float>   Flag luma contrast delta above this magnitude (default: 0.04)
//   --prefix <str>       Shot label prefix for multi-pair output (default: S)
//   --json               Emit structured JSON report

import { spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';

const DEFAULTS = Object.freeze({
  GRID: 4,
  MIN_GRID: 2,
  MAX_GRID: 16,
  SAMPLE_WIDTH: 256,
  MIN_SAMPLE_WIDTH: 32,
  WARN_SAT: 0.05,
  WARN_VAL: 0.05,
  WARN_CONTRAST: 0.04,
  HUE_SAT_WEIGHT_FLOOR: 0.12,
  PREFIX: 'S',
});

const USAGE = [
  'usage: node color-check.mjs [options] ref1.png render1.png [ref2.png render2.png ...]',
  '  --grid <N>           Grid size per axis (default 4 -> 4x4)',
  '  --width <px>         Analysis width (default 256; height preserves aspect)',
  '  --warn-sat <float>   Saturation delta flag threshold (default 0.05)',
  '  --warn-val <float>   Brightness delta flag threshold (default 0.05)',
  '  --warn-con <float>   Contrast (luma std) delta flag threshold (default 0.04)',
  '  --prefix <str>       Shot label prefix (default S)',
  '  --json               Print JSON report instead of text summary',
].join('\n');

function fail(msg) {
  console.error(`color-check: ${msg}`);
  console.error(USAGE);
  process.exit(1);
}

function nextArg(args, i, flag) {
  if (i + 1 >= args.length) fail(`missing value for ${flag}`);
  return args[i + 1];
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
    fail(`could not read dimensions for ${file}`);
  }
  return { w, h };
}

function decodeRgb(file, width, height) {
  const expectedBytes = width * height * 3;
  const res = spawnSync(
    'ffmpeg',
    [
      '-hide_banner', '-loglevel', 'error',
      '-i', file,
      '-frames:v', '1',
      '-vf', `scale=${width}:${height}:flags=area`,
      '-f', 'rawvideo',
      '-pix_fmt', 'rgb24',
      'pipe:1',
    ],
    { maxBuffer: expectedBytes + 1024 * 1024 }
  );
  if (res.error || res.status !== 0) {
    const errText = res.stderr ? res.stderr.toString('utf8') : res.error?.message;
    fail(`ffmpeg decode failed on ${file}: ${errText}`);
  }
  if (res.stdout.length !== expectedBytes) {
    fail(`unexpected raw RGB size for ${file}: got ${res.stdout.length}, expected ${expectedBytes}`);
  }
  return res.stdout;
}

function rgbToHsv(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const v = max;
  const s = max === 0 ? 0 : delta / max;
  let h = 0;
  if (delta !== 0) {
    if (max === r) h = ((g - b) / delta) % 6;
    else if (max === g) h = (b - r) / delta + 2;
    else h = (r - g) / delta + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s, v };
}

function regionLabel(row, col, grid) {
  const vPos = (row + 0.5) / grid;
  const hPos = (col + 0.5) / grid;
  const vBand = vPos < 1 / 3 ? 'top' : vPos >= 2 / 3 ? 'bottom' : 'mid';
  const hBand = hPos < 1 / 3 ? 'left' : hPos >= 2 / 3 ? 'right' : 'center';
  return `r${row + 1}c${col + 1} (${vBand}-${hBand})`;
}

function analyzeImage(buf, width, height, grid) {
  const cells = [];
  let sumLuma = 0;
  let sumLumaSq = 0;
  let hueSinSum = 0;
  let hueCosSum = 0;
  let hueWeightSum = 0;

  for (let gy = 0; gy < grid; gy++) {
    const y0 = Math.floor((gy * height) / grid);
    const y1 = Math.floor(((gy + 1) * height) / grid);
    for (let gx = 0; gx < grid; gx++) {
      const x0 = Math.floor((gx * width) / grid);
      const x1 = Math.floor(((gx + 1) * width) / grid);
      let sSum = 0;
      let vSum = 0;
      let count = 0;

      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const idx = (y * width + x) * 3;
          const r = buf[idx] / 255;
          const g = buf[idx + 1] / 255;
          const b = buf[idx + 2] / 255;
          const { h, s, v } = rgbToHsv(r, g, b);
          sSum += s;
          vSum += v;
          count++;

          const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          sumLuma += luma;
          sumLumaSq += luma * luma;

          if (s >= DEFAULTS.HUE_SAT_WEIGHT_FLOOR && v >= 0.08) {
            const rad = (h * Math.PI) / 180;
            const w = s * v;
            hueSinSum += Math.sin(rad) * w;
            hueCosSum += Math.cos(rad) * w;
            hueWeightSum += w;
          }
        }
      }
      cells.push({
        row: gy,
        col: gx,
        label: regionLabel(gy, gx, grid),
        sat: count > 0 ? sSum / count : 0,
        val: count > 0 ? vSum / count : 0,
      });
    }
  }

  const totalPixels = width * height;
  const meanLuma = sumLuma / totalPixels;
  const variance = Math.max(0, sumLumaSq / totalPixels - meanLuma * meanLuma);
  const contrast = Math.sqrt(variance);
  const meanHueDeg = hueWeightSum > 0
    ? ((Math.atan2(hueSinSum, hueCosSum) * 180) / Math.PI + 360) % 360
    : null;

  return { cells, contrast, meanHueDeg };
}

function signedAngleDeltaDeg(renderDeg, refDeg) {
  if (renderDeg === null || refDeg === null) return null;
  let d = ((renderDeg - refDeg + 540) % 360) - 180;
  if (d === -180) d = 180;
  return d;
}

function round3(n) {
  return Math.round(n * 1000) / 1000;
}

function fmtSigned(n) {
  return `${n >= 0 ? '+' : ''}${n.toFixed(3)}`;
}

// Parse CLI arguments
const args = process.argv.slice(2);
let grid = DEFAULTS.GRID;
let sampleWidth = DEFAULTS.SAMPLE_WIDTH;
let warnSat = DEFAULTS.WARN_SAT;
let warnVal = DEFAULTS.WARN_VAL;
let warnCon = DEFAULTS.WARN_CONTRAST;
let prefix = DEFAULTS.PREFIX;
let asJson = false;
const inputs = [];

for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--grid') grid = Number(nextArg(args, i++, a));
  else if (a === '--width') sampleWidth = Number(nextArg(args, i++, a));
  else if (a === '--warn-sat') warnSat = Number(nextArg(args, i++, a));
  else if (a === '--warn-val') warnVal = Number(nextArg(args, i++, a));
  else if (a === '--warn-con') warnCon = Number(nextArg(args, i++, a));
  else if (a === '--prefix') prefix = nextArg(args, i++, a);
  else if (a === '--json') asJson = true;
  else if (a === '-h' || a === '--help') { console.log(USAGE); process.exit(0); }
  else if (a.startsWith('-')) fail(`unknown option: ${a}`);
  else inputs.push(a);
}

if (!Number.isInteger(grid) || grid < DEFAULTS.MIN_GRID || grid > DEFAULTS.MAX_GRID) {
  fail(`--grid must be an integer between ${DEFAULTS.MIN_GRID} and ${DEFAULTS.MAX_GRID}`);
}
if (!Number.isInteger(sampleWidth) || sampleWidth < DEFAULTS.MIN_SAMPLE_WIDTH) {
  fail(`--width must be an integer >= ${DEFAULTS.MIN_SAMPLE_WIDTH}`);
}
if (inputs.length < 2 || inputs.length % 2 !== 0) {
  fail('give images in pairs: reference first, then render');
}
for (const f of inputs) {
  if (!existsSync(f) || !statSync(f).isFile()) fail(`not a file: ${f}`);
}

const probeFf = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' });
if (probeFf.error || probeFf.status !== 0) fail('ffmpeg not found on PATH');
const probeFp = spawnSync('ffprobe', ['-version'], { encoding: 'utf8' });
if (probeFp.error || probeFp.status !== 0) fail('ffprobe not found on PATH');

const results = [];
const pairCount = inputs.length / 2;

for (let i = 0; i < pairCount; i++) {
  const refPath = inputs[2 * i];
  const renderPath = inputs[2 * i + 1];
  const shot = `${prefix}${String(i + 1).padStart(2, '0')}`;

  const refDims = probeDimensions(refPath);
  const w = Math.max(grid * 4, Math.round(sampleWidth / grid) * grid);
  const rawH = Math.round((w * refDims.h) / refDims.w);
  const h = Math.max(grid * 4, Math.round(rawH / grid) * grid);

  const refData = analyzeImage(decodeRgb(refPath, w, h), w, h, grid);
  const renData = analyzeImage(decodeRgb(renderPath, w, h), w, h, grid);

  let satMean = 0;
  let valMean = 0;
  let worstSat = { delta: 0, label: refData.cells[0].label };
  let worstVal = { delta: 0, label: refData.cells[0].label };

  for (let c = 0; c < refData.cells.length; c++) {
    const ds = renData.cells[c].sat - refData.cells[c].sat;
    const dv = renData.cells[c].val - refData.cells[c].val;
    satMean += ds;
    valMean += dv;
    if (Math.abs(ds) > Math.abs(worstSat.delta)) {
      worstSat = { delta: ds, label: refData.cells[c].label };
    }
    if (Math.abs(dv) > Math.abs(worstVal.delta)) {
      worstVal = { delta: dv, label: refData.cells[c].label };
    }
  }

  satMean /= refData.cells.length;
  valMean /= refData.cells.length;
  const contrastDelta = renData.contrast - refData.contrast;
  const hueShiftDeg = signedAngleDeltaDeg(renData.meanHueDeg, refData.meanHueDeg);

  const flags = [];
  if (satMean <= -warnSat) flags.push('TOO_GREY');
  else if (satMean >= warnSat) flags.push('OVERSATURATED');
  if (valMean <= -warnVal) flags.push('TOO_DARK');
  else if (valMean >= warnVal) flags.push('TOO_BRIGHT');
  if (contrastDelta <= -warnCon) flags.push('LOW_CONTRAST');
  else if (contrastDelta >= warnCon) flags.push('HIGH_CONTRAST');

  results.push({
    shot,
    ref: refPath,
    render: renderPath,
    sampleSize: `${w}x${h}`,
    grid: `${grid}x${grid}`,
    saturation: { meanDelta: round3(satMean), worstDelta: round3(worstSat.delta), worstRegion: worstSat.label },
    brightness: { meanDelta: round3(valMean), worstDelta: round3(worstVal.delta), worstRegion: worstVal.label },
    contrast: { delta: round3(contrastDelta), ref: round3(refData.contrast), render: round3(renData.contrast) },
    hueShiftDeg: hueShiftDeg === null ? null : Math.round(hueShiftDeg * 10) / 10,
    flags,
  });
}

if (asJson) {
  console.log(JSON.stringify({ pairs: results }, null, 2));
} else {
  for (const r of results) {
    const flagStr = r.flags.length > 0 ? ` [${r.flags.join(', ')}]` : ' [OK]';
    const hueStr = r.hueShiftDeg === null ? 'n/a' : `${r.hueShiftDeg >= 0 ? '+' : ''}${r.hueShiftDeg.toFixed(1)}deg`;
    console.log(`${r.shot}${flagStr} (${r.sampleSize}, ${r.grid} grid)`);
    console.log(`  saturation: mean ${fmtSigned(r.saturation.meanDelta)}, worst ${fmtSigned(r.saturation.worstDelta)} at ${r.saturation.worstRegion}`);
    console.log(`  brightness: mean ${fmtSigned(r.brightness.meanDelta)}, worst ${fmtSigned(r.brightness.worstDelta)} at ${r.brightness.worstRegion}`);
    console.log(`  contrast:   luma std ${fmtSigned(r.contrast.delta)} (ref ${r.contrast.ref.toFixed(3)}, render ${r.contrast.render.toFixed(3)}) | hue shift: ${hueStr}`);
  }
}
