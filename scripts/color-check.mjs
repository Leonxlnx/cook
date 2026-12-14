#!/usr/bin/env node
// Objective per-region color, saturation, brightness, hue, contrast, optional
// spatial SSIM/PSNR ("recreate closely" only), and pre-critic regression gate.
// Uses Node 18+ and ffmpeg/ffprobe (zero Python/NumPy/Pillow dependencies).
//
// Usage:
//   node color-check.mjs [options] ref1.png render1.png [ref2.png render2.png ...]
// Options:
//   --grid <N>             Grid cells per axis (default: 4 -> 4x4 = 16 regions)
//   --width <px>           Color analysis sample width (default: 256)
//   --spatial              Compute SSIM & PSNR via ffmpeg (ONLY for "recreate closely" runs)
//   --spatial-width <px>   Max width for --spatial analysis (default: 1024; 0 = native ref)
//   --out-json <file>      Save structured JSON report to file (for --prev in next round)
//   --prev <file>          Compare against previous round JSON report (regression gate)
//   --fail-on-regression   Exit with code 2 when --prev detects any objective regression
//   --warn-sat <float>     Saturation delta flag threshold (default: 0.05)
//   --warn-val <float>     Brightness delta flag threshold (default: 0.05)
//   --warn-con <float>     Luma contrast delta flag threshold (default: 0.04)
//   --reg-sat <float>      Regression delta tolerance for saturation mean (default: 0.025)
//   --reg-val <float>      Regression delta tolerance for brightness mean (default: 0.025)
//   --reg-con <float>      Regression delta tolerance for contrast (default: 0.020)
//   --reg-worst <float>    Regression delta tolerance for worst-cell sat/val (default: 0.060)
//   --reg-ssim <float>     Regression drop tolerance for --spatial SSIM (default: 0.015)
//   --prefix <str>         Shot label prefix (default: S)
//   --json                 Print JSON report to stdout instead of text summary

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const DEFAULTS = Object.freeze({
  SCHEMA_VERSION: 2,
  GRID: 4,
  MIN_GRID: 2,
  MAX_GRID: 16,
  SAMPLE_WIDTH: 256,
  MIN_SAMPLE_WIDTH: 32,
  SPATIAL_MAX_WIDTH: 1024,
  MIN_SPATIAL_DIM: 16,
  ASPECT_MISMATCH_RATIO: 0.02,
  WARN_SAT: 0.05,
  WARN_VAL: 0.05,
  WARN_CONTRAST: 0.04,
  REG_SAT_TOL: 0.025,
  REG_SAT_FLOOR: 0.035,
  REG_VAL_TOL: 0.025,
  REG_VAL_FLOOR: 0.035,
  REG_CON_TOL: 0.02,
  REG_CON_FLOOR: 0.03,
  REG_WORST_TOL: 0.06,
  REG_WORST_FLOOR: 0.12,
  REG_SSIM_TOL: 0.015,
  IMPROVE_TOL: 0.015,
  IMPROVE_SSIM_TOL: 0.01,
  HUE_SAT_WEIGHT_FLOOR: 0.12,
  PREFIX: 'S',
  EXIT_REGRESSION: 2,
});

const USAGE = [
  'usage: node color-check.mjs [options] ref1.png render1.png [ref2.png render2.png ...]',
  '  --grid <N>             Grid size per axis (default 4 -> 4x4)',
  '  --width <px>           Color analysis width (default 256; height preserves aspect)',
  '  --spatial              Compute SSIM & PSNR ("recreate closely" runs ONLY)',
  '  --spatial-width <px>   Max width for --spatial analysis (default 1024; 0 = native)',
  '  --out-json <file>      Write structured JSON report to file',
  '  --prev <file>          Compare against previous round JSON (pre-critic regression gate)',
  '  --fail-on-regression   Exit code 2 if --prev detects regressions (requires --prev)',
  '  --warn-sat <float>     Saturation delta flag threshold (default 0.05)',
  '  --warn-val <float>     Brightness delta flag threshold (default 0.05)',
  '  --warn-con <float>     Contrast (luma std) delta flag threshold (default 0.04)',
  '  --reg-sat <float>      Regression tolerance for saturation mean (default 0.025)',
  '  --reg-val <float>      Regression tolerance for brightness mean (default 0.025)',
  '  --reg-con <float>      Regression tolerance for contrast (default 0.020)',
  '  --reg-worst <float>    Regression tolerance for worst-cell sat/val (default 0.060)',
  '  --reg-ssim <float>     Regression drop tolerance for SSIM (default 0.015)',
  '  --prefix <str>         Shot label prefix (default S)',
  '  --json                 Print JSON report to stdout instead of text summary',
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

function parseNonEmpty(raw, flag) {
  if (String(raw).trim() === '') fail(`${flag} must be a non-empty path`);
  return raw;
}

function parsePositiveNumber(raw, flag) {
  if (String(raw).trim() === '') fail(`${flag} must be a positive finite number`);
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) fail(`${flag} must be a positive finite number`);
  return n;
}

function parseStrictInt(raw, flag) {
  if (String(raw).trim() === '') fail(`${flag} must be an integer`);
  const n = Number(raw);
  if (!Number.isInteger(n)) fail(`${flag} must be an integer`);
  return n;
}

function even(n) {
  const rounded = Math.round(n);
  return Math.max(2, rounded - (rounded % 2));
}

function round3(n) {
  return Math.round(n * 1000) / 1000;
}

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

function fmtSigned(n, digits = 3) {
  return `${n >= 0 ? '+' : ''}${n.toFixed(digits)}`;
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
      '-vf', `format=rgb24,scale=${width}:${height}:flags=area`,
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

function measureSpatial(refPath, renderPath, refDims, maxWidth) {
  let targetW = refDims.w;
  if (maxWidth > 0 && targetW > maxWidth) targetW = maxWidth;
  targetW = Math.max(DEFAULTS.MIN_SPATIAL_DIM, even(targetW));
  let targetH = Math.round((targetW * refDims.h) / refDims.w);
  targetH = Math.max(DEFAULTS.MIN_SPATIAL_DIM, even(targetH));

  // Trim to frame 0 (consistent with decodeRgb and side-by-side.mjs for multi-frame GIF/WebP),
  // keep scale+pad in rgb24 (pad does not support gbrp), then convert to planar gbrp
  // for lossless RGB SSIM/PSNR without silent yuv420p fallback.
  const fit = `trim=end_frame=1,setpts=PTS-STARTPTS,format=rgb24,scale=w=${targetW}:h=${targetH}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,format=gbrp`;
  const graph = [
    `[0:v]${fit},split=2[r1][r2]`,
    `[1:v]${fit},split=2[n1][n2]`,
    '[r1][n1]ssim',
    '[r2][n2]psnr',
  ].join(';');

  const res = spawnSync(
    'ffmpeg',
    [
      '-hide_banner',
      '-i', refPath,
      '-i', renderPath,
      '-filter_complex', graph,
      '-f', 'null', '-',
    ],
    { encoding: 'utf8' }
  );
  if (res.error || res.status !== 0) {
    fail(`ffmpeg spatial check failed on ${refPath} vs ${renderPath}:\n${res.stderr || res.error?.message}`);
  }

  const out = `${res.stderr || ''}\n${res.stdout || ''}`;
  const ssimMatch = /SSIM\s+.*?\bAll:(-?[0-9.]+)\s+\(([^)]+)\)/.exec(out);
  const psnrMatch = /PSNR\s+.*?\baverage:(inf|[0-9.]+)/i.exec(out);
  if (!ssimMatch || !psnrMatch) {
    fail(`could not parse ffmpeg SSIM/PSNR output for ${refPath} vs ${renderPath}`);
  }

  const ssim = Number(ssimMatch[1]);
  if (!Number.isFinite(ssim)) {
    fail(`non-finite SSIM parsed for ${refPath} vs ${renderPath}`);
  }
  const psnrRaw = psnrMatch[1].toLowerCase();
  const identical = psnrRaw === 'inf';
  const psnrDb = identical ? null : Number(psnrRaw);
  if (!identical && !Number.isFinite(psnrDb)) {
    fail(`non-finite PSNR parsed for ${refPath} vs ${renderPath}`);
  }

  return {
    sampleSize: `${targetW}x${targetH}`,
    ssim: round4(ssim),
    psnrDb: psnrDb === null ? null : Math.round(psnrDb * 100) / 100,
    identical,
  };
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

function loadPrevReport(filePath) {
  if (!existsSync(filePath) || !statSync(filePath).isFile()) {
    fail(`--prev file not found: ${filePath}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (err) {
    fail(`--prev is not valid JSON (${filePath}): ${err.message}`);
  }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.pairs)) {
    fail(`--prev JSON must contain a "pairs" array (${filePath})`);
  }
  for (const p of parsed.pairs) {
    if (
      !p || typeof p.shot !== 'string' ||
      !p.saturation || !Number.isFinite(p.saturation.meanDelta) || !Number.isFinite(p.saturation.worstDelta) ||
      !p.brightness || !Number.isFinite(p.brightness.meanDelta) || !Number.isFinite(p.brightness.worstDelta) ||
      !p.contrast || !Number.isFinite(p.contrast.delta)
    ) {
      fail(`--prev entry for shot "${p?.shot ?? 'unknown'}" is missing required numeric fields`);
    }
    if (p.flags !== undefined && !Array.isArray(p.flags)) {
      fail(`--prev entry for shot "${p.shot}" has non-array "flags"`);
    }
    if (p.spatial !== undefined && p.spatial !== null && (typeof p.spatial !== 'object' || !Number.isFinite(p.spatial.ssim))) {
      fail(`--prev entry for shot "${p.shot}" has invalid "spatial" object (expected numeric ssim)`);
    }
  }
  return parsed;
}

function evaluateRegression(prevReport, currPairs, opts) {
  const prevByShot = new Map();
  for (const p of prevReport.pairs) prevByShot.set(p.shot, p);
  const currShotIds = new Set(currPairs.map((c) => c.shot));

  const warnings = [];
  if (opts.samePrevAndOut) {
    warnings.push('--prev and --out-json point to the same file (overwriting previous baseline)');
  }
  const missingShots = prevReport.pairs.map((p) => p.shot).filter((id) => !currShotIds.has(id));
  if (missingShots.length > 0) {
    warnings.push(`shots present in --prev but missing now: ${missingShots.join(', ')}`);
  }

  const shots = [];
  let regressedCount = 0;
  let improvedCount = 0;

  for (const curr of currPairs) {
    const prev = prevByShot.get(curr.shot);
    if (!prev) {
      shots.push({ shot: curr.shot, status: 'NEW_SHOT', reasons: [], improvements: [] });
      continue;
    }

    if (prev.grid && curr.grid && prev.grid !== curr.grid) {
      warnings.push(`${curr.shot}: grid changed (${prev.grid} -> ${curr.grid}); cell comparisons may shift`);
    }

    const reasons = [];
    const improvements = [];

    const satAbsChange = round3(Math.abs(curr.saturation.meanDelta) - Math.abs(prev.saturation.meanDelta));
    const valAbsChange = round3(Math.abs(curr.brightness.meanDelta) - Math.abs(prev.brightness.meanDelta));
    const conAbsChange = round3(Math.abs(curr.contrast.delta) - Math.abs(prev.contrast.delta));
    const worstSatChange = round3(Math.abs(curr.saturation.worstDelta) - Math.abs(prev.saturation.worstDelta));
    const worstValChange = round3(Math.abs(curr.brightness.worstDelta) - Math.abs(prev.brightness.worstDelta));

    const satFloor = Math.min(opts.warnSat, DEFAULTS.REG_SAT_FLOOR);
    const valFloor = Math.min(opts.warnVal, DEFAULTS.REG_VAL_FLOOR);
    const conFloor = Math.min(opts.warnCon, DEFAULTS.REG_CON_FLOOR);

    if (satAbsChange >= opts.regSat && Math.abs(curr.saturation.meanDelta) >= satFloor) {
      reasons.push(`saturation worsened (${fmtSigned(prev.saturation.meanDelta)} -> ${fmtSigned(curr.saturation.meanDelta)})`);
    } else if (satAbsChange <= -DEFAULTS.IMPROVE_TOL) {
      improvements.push(`saturation closer (${fmtSigned(prev.saturation.meanDelta)} -> ${fmtSigned(curr.saturation.meanDelta)})`);
    }

    if (valAbsChange >= opts.regVal && Math.abs(curr.brightness.meanDelta) >= valFloor) {
      reasons.push(`brightness worsened (${fmtSigned(prev.brightness.meanDelta)} -> ${fmtSigned(curr.brightness.meanDelta)})`);
    } else if (valAbsChange <= -DEFAULTS.IMPROVE_TOL) {
      improvements.push(`brightness closer (${fmtSigned(prev.brightness.meanDelta)} -> ${fmtSigned(curr.brightness.meanDelta)})`);
    }

    if (conAbsChange >= opts.regCon && Math.abs(curr.contrast.delta) >= conFloor) {
      reasons.push(`contrast worsened (${fmtSigned(prev.contrast.delta)} -> ${fmtSigned(curr.contrast.delta)})`);
    } else if (conAbsChange <= -DEFAULTS.IMPROVE_TOL) {
      improvements.push(`contrast closer (${fmtSigned(prev.contrast.delta)} -> ${fmtSigned(curr.contrast.delta)})`);
    }

    if (worstSatChange >= opts.regWorst && Math.abs(curr.saturation.worstDelta) >= DEFAULTS.REG_WORST_FLOOR) {
      reasons.push(`localized saturation spike (${fmtSigned(prev.saturation.worstDelta)} -> ${fmtSigned(curr.saturation.worstDelta)} at ${curr.saturation.worstRegion})`);
    }
    if (worstValChange >= opts.regWorst && Math.abs(curr.brightness.worstDelta) >= DEFAULTS.REG_WORST_FLOOR) {
      reasons.push(`localized brightness spike (${fmtSigned(prev.brightness.worstDelta)} -> ${fmtSigned(curr.brightness.worstDelta)} at ${curr.brightness.worstRegion})`);
    }

    let ssimDelta = null;
    if (curr.spatial && prev.spatial && Number.isFinite(prev.spatial.ssim)) {
      ssimDelta = round4(curr.spatial.ssim - prev.spatial.ssim);
      if (ssimDelta <= -opts.regSsim) {
        reasons.push(`SSIM dropped (${prev.spatial.ssim.toFixed(4)} -> ${curr.spatial.ssim.toFixed(4)}, ${fmtSigned(ssimDelta, 4)})`);
      } else if (ssimDelta >= DEFAULTS.IMPROVE_SSIM_TOL) {
        improvements.push(`SSIM improved (${prev.spatial.ssim.toFixed(4)} -> ${curr.spatial.ssim.toFixed(4)}, ${fmtSigned(ssimDelta, 4)})`);
      }
    } else if (curr.spatial && !prev.spatial) {
      warnings.push(`${curr.shot}: spatial comparison skipped (--prev lacks --spatial metrics)`);
    } else if (!curr.spatial && prev.spatial) {
      warnings.push(`${curr.shot}: spatial comparison skipped (current run omitted --spatial)`);
    }

    const prevFlags = Array.isArray(prev.flags) ? prev.flags : [];
    if (curr.flags.includes('ASPECT_MISMATCH') && !prevFlags.includes('ASPECT_MISMATCH')) {
      reasons.push('new aspect ratio mismatch between reference and render');
    }

    let status = 'UNCHANGED';
    if (reasons.length > 0) {
      status = 'REGRESSED';
      regressedCount++;
    } else if (improvements.length > 0) {
      status = 'IMPROVED';
      improvedCount++;
    }

    shots.push({
      shot: curr.shot,
      status,
      deltas: {
        satAbsChange: round3(satAbsChange),
        valAbsChange: round3(valAbsChange),
        conAbsChange: round3(conAbsChange),
        ssimDelta,
      },
      reasons,
      improvements,
    });
  }

  return {
    prevFile: opts.prevFile,
    regressed: regressedCount > 0,
    regressedCount,
    improvedCount,
    missingShots,
    warnings,
    shots,
  };
}

// Parse CLI arguments
const args = process.argv.slice(2);
let grid = DEFAULTS.GRID;
let sampleWidth = DEFAULTS.SAMPLE_WIDTH;
let spatial = false;
let spatialMaxWidth = DEFAULTS.SPATIAL_MAX_WIDTH;
let outJson = null;
let prevFile = null;
let failOnRegression = false;
let warnSat = DEFAULTS.WARN_SAT;
let warnVal = DEFAULTS.WARN_VAL;
let warnCon = DEFAULTS.WARN_CONTRAST;
let regSat = DEFAULTS.REG_SAT_TOL;
let regVal = DEFAULTS.REG_VAL_TOL;
let regCon = DEFAULTS.REG_CON_TOL;
let regWorst = DEFAULTS.REG_WORST_TOL;
let regSsim = DEFAULTS.REG_SSIM_TOL;
let prefix = DEFAULTS.PREFIX;
let asJson = false;
const inputs = [];

for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--grid') grid = parseStrictInt(nextArg(args, i++, a), a);
  else if (a === '--width') sampleWidth = parseStrictInt(nextArg(args, i++, a), a);
  else if (a === '--spatial') spatial = true;
  else if (a === '--spatial-width') spatialMaxWidth = parseStrictInt(nextArg(args, i++, a), a);
  else if (a === '--out-json') outJson = parseNonEmpty(nextArg(args, i++, a), a);
  else if (a === '--prev') prevFile = parseNonEmpty(nextArg(args, i++, a), a);
  else if (a === '--fail-on-regression') failOnRegression = true;
  else if (a === '--warn-sat') warnSat = parsePositiveNumber(nextArg(args, i++, a), a);
  else if (a === '--warn-val') warnVal = parsePositiveNumber(nextArg(args, i++, a), a);
  else if (a === '--warn-con') warnCon = parsePositiveNumber(nextArg(args, i++, a), a);
  else if (a === '--reg-sat') regSat = parsePositiveNumber(nextArg(args, i++, a), a);
  else if (a === '--reg-val') regVal = parsePositiveNumber(nextArg(args, i++, a), a);
  else if (a === '--reg-con') regCon = parsePositiveNumber(nextArg(args, i++, a), a);
  else if (a === '--reg-worst') regWorst = parsePositiveNumber(nextArg(args, i++, a), a);
  else if (a === '--reg-ssim') regSsim = parsePositiveNumber(nextArg(args, i++, a), a);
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
if (!Number.isInteger(spatialMaxWidth) || (spatialMaxWidth !== 0 && spatialMaxWidth < DEFAULTS.MIN_SPATIAL_DIM)) {
  fail(`--spatial-width must be 0 (native) or an integer >= ${DEFAULTS.MIN_SPATIAL_DIM}`);
}
if (failOnRegression && !prevFile) {
  fail('--fail-on-regression requires --prev <file>');
}
if (!/^[A-Za-z0-9_-]+$/.test(prefix)) {
  fail('--prefix must be alphanumeric, hyphen, or underscore');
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

// Load --prev BEFORE doing any output writes (handles in-place path safely)
const prevReport = prevFile ? loadPrevReport(prevFile) : null;
const samePrevAndOut = Boolean(prevFile && outJson && resolve(prevFile) === resolve(outJson));

const results = [];
const pairCount = inputs.length / 2;

for (let i = 0; i < pairCount; i++) {
  const refPath = inputs[2 * i];
  const renderPath = inputs[2 * i + 1];
  const shot = `${prefix}${String(i + 1).padStart(2, '0')}`;

  const refDims = probeDimensions(refPath);
  const renDims = probeDimensions(renderPath);
  const refAspect = refDims.w / refDims.h;
  const renAspect = renDims.w / renDims.h;
  const aspectMismatch = Math.abs(refAspect - renAspect) / refAspect > DEFAULTS.ASPECT_MISMATCH_RATIO;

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
  if (aspectMismatch) flags.push('ASPECT_MISMATCH');
  if (satMean <= -warnSat) flags.push('TOO_GREY');
  else if (satMean >= warnSat) flags.push('OVERSATURATED');
  if (valMean <= -warnVal) flags.push('TOO_DARK');
  else if (valMean >= warnVal) flags.push('TOO_BRIGHT');
  if (contrastDelta <= -warnCon) flags.push('LOW_CONTRAST');
  else if (contrastDelta >= warnCon) flags.push('HIGH_CONTRAST');

  const entry = {
    shot,
    ref: refPath,
    render: renderPath,
    refSize: `${refDims.w}x${refDims.h}`,
    renderSize: `${renDims.w}x${renDims.h}`,
    sampleSize: `${w}x${h}`,
    grid: `${grid}x${grid}`,
    saturation: { meanDelta: round3(satMean), worstDelta: round3(worstSat.delta), worstRegion: worstSat.label },
    brightness: { meanDelta: round3(valMean), worstDelta: round3(worstVal.delta), worstRegion: worstVal.label },
    contrast: { delta: round3(contrastDelta), ref: round3(refData.contrast), render: round3(renData.contrast) },
    hueShiftDeg: hueShiftDeg === null ? null : Math.round(hueShiftDeg * 10) / 10,
    flags,
  };

  if (spatial) {
    entry.spatial = measureSpatial(refPath, renderPath, refDims, spatialMaxWidth);
  }

  results.push(entry);
}

const regression = prevReport
  ? evaluateRegression(prevReport, results, {
      prevFile,
      samePrevAndOut,
      warnSat,
      warnVal,
      warnCon,
      regSat,
      regVal,
      regCon,
      regWorst,
      regSsim,
    })
  : null;

const report = {
  schemaVersion: DEFAULTS.SCHEMA_VERSION,
  spatialEnabled: spatial,
  pairs: results,
  ...(regression ? { regression } : {}),
};

// Always write --out-json BEFORE any regression exit so measured data is preserved
if (outJson) {
  const dir = dirname(outJson);
  if (dir && dir !== '.') mkdirSync(dir, { recursive: true });
  writeFileSync(outJson, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
}

if (asJson) {
  console.log(JSON.stringify(report, null, 2));
} else {
  for (const r of results) {
    const flagStr = r.flags.length > 0 ? ` [${r.flags.join(', ')}]` : ' [OK]';
    const hueStr = r.hueShiftDeg === null ? 'n/a' : `${r.hueShiftDeg >= 0 ? '+' : ''}${r.hueShiftDeg.toFixed(1)}deg`;
    console.log(`${r.shot}${flagStr} (${r.sampleSize}, ${r.grid} grid)`);
    console.log(`  saturation: mean ${fmtSigned(r.saturation.meanDelta)}, worst ${fmtSigned(r.saturation.worstDelta)} at ${r.saturation.worstRegion}`);
    console.log(`  brightness: mean ${fmtSigned(r.brightness.meanDelta)}, worst ${fmtSigned(r.brightness.worstDelta)} at ${r.brightness.worstRegion}`);
    console.log(`  contrast:   luma std ${fmtSigned(r.contrast.delta)} (ref ${r.contrast.ref.toFixed(3)}, render ${r.contrast.render.toFixed(3)}) | hue shift: ${hueStr}`);
    if (r.spatial) {
      const psnrStr = r.spatial.identical ? 'inf (identical)' : `${r.spatial.psnrDb.toFixed(2)} dB`;
      console.log(`  spatial:    SSIM ${r.spatial.ssim.toFixed(4)} | PSNR ${psnrStr} (${r.spatial.sampleSize})`);
    }
  }

  if (regression) {
    const verdict = regression.regressed
      ? `FAILED (${regression.regressedCount} regressed, ${regression.improvedCount} improved)`
      : `PASS (0 regressed, ${regression.improvedCount} improved)`;
    console.log(`REGRESSION GATE: ${verdict} vs ${regression.prevFile}`);
    for (const w of regression.warnings) {
      console.log(`  warn: ${w}`);
    }
    for (const s of regression.shots) {
      if (s.status === 'REGRESSED') {
        console.log(`  ${s.shot} [REGRESSED]: ${s.reasons.join('; ')}`);
      } else if (s.status === 'IMPROVED') {
        console.log(`  ${s.shot} [IMPROVED]: ${s.improvements.join('; ')}`);
      } else if (s.status === 'NEW_SHOT') {
        console.log(`  ${s.shot} [NEW_SHOT]: no baseline in --prev`);
      }
    }
  }
}

if (failOnRegression && regression?.regressed) {
  process.exit(DEFAULTS.EXIT_REGRESSION);
}
