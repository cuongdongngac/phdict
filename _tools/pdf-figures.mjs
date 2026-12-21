#!/usr/bin/env node
// Figure pipeline for the dictionary: scan the Oxford PDF for figures,
// render candidate pages, then crop figures into site/public/img/.
//
//   node ../_tools/pdf-figures.mjs scan    text-scan all pages, find Figure/Table captions
//   node ../_tools/pdf-figures.mjs images  list pages containing raster images
//   node ../_tools/pdf-figures.mjs vectors list pages with heavy vector drawing
//   node ../_tools/pdf-figures.mjs render  render candidate pages to _work/pages/
//   node ../_tools/pdf-figures.mjs crop    crop figures per _tools/figures.json
//
// PDF path: 1st CLI arg, or PDFFIG_PDF env, or the default below.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const WORK = path.join(ROOT, '_work');
const SCAN_PATH = path.join(WORK, 'pdf-scan.json');
const CROPS_PATH = path.join(HERE, 'figures.json');

const PDF_PATH = (
  process.env.PDFFIG_PDF
  || 'D:\\Dictionnaries\\The Oxford Dictionary of Public Health\\A  Oxford Dictionary of Public Health.pdf'
);

const cmd = process.argv[2] || 'scan';

async function loadPdf() {
  const data = new Uint8Array(fs.readFileSync(PDF_PATH));
  const doc = await getDocument({ data, useSystemFonts: true }).promise;
  console.log(`[info] ${PDF_PATH} — ${doc.numPages} pages`);
  return doc;
}

function pageText(items) {
  return items
    .filter((it) => 'str' in it && it.str)
    .map((it) => it.str)
    .join(' ');
}

async function cmdScan() {
  const doc = await loadPdf();
  const entries = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'site', 'public', 'data', 'entries.json'), 'utf8'),
  ).entries;
  const figures = [];
  const tables = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const text = pageText((await page.getTextContent()).items);
    for (const m of text.matchAll(/\b(Fig(?:ure)?s?\.?)\s*(\d+(?:\.\d+)?)/gi)) {
      figures.push({
        page: p,
        caption: m[0],
        context: text.slice(Math.max(0, m.index - 160), m.index + 160).replace(/\s+/g, ' '),
      });
    }
    for (const m of text.matchAll(/\b(Table)\s*(\d+(?:\.\d+)?)/gi)) {
      tables.push({
        page: p,
        caption: m[0],
        context: text.slice(Math.max(0, m.index - 120), m.index + 120).replace(/\s+/g, ' '),
      });
    }
    if (p % 200 === 0) console.log(`[info] scanned ${p}/${doc.numPages} pages`);
  }
  // Map each figure to entries whose headword appears on the same page text.
  const hwLower = entries.map((e) => ({ id: e.id, hw: e.hw, key: e.hw.toLowerCase() }));
  for (const f of figures) {
    const page = await doc.getPage(f.page);
    const text = pageText((await page.getTextContent()).items).toLowerCase();
    f.candidates = hwLower
      .filter(({ key }) => key.length > 3 && text.includes(key))
      .map(({ id, hw }) => ({ id, hw }))
      .slice(0, 8);
  }
  fs.mkdirSync(WORK, { recursive: true });
  fs.writeFileSync(SCAN_PATH, JSON.stringify({ pdf: PDF_PATH, pages: doc.numPages, figures, tables }, null, 2));
  console.log(`[info] figures=${figures.length} tables=${tables.length} -> ${SCAN_PATH}`);
  for (const f of figures.slice(0, 40)) {
    console.log(`  p${f.page} ${f.caption} :: ${(f.candidates || []).map((c) => c.hw).join(' / ')}`);
  }
  if (tables.length) {
    console.log(`[info] table captions (first 10 of ${tables.length}):`);
    for (const t of tables.slice(0, 10)) console.log(`  p${t.page} ${t.caption}`);
  }
}

async function cmdImages() {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await loadPdf();
  const OPS = pdfjs.OPS;
  const hits = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const ops = await page.getOperatorList();
    let n = 0;
    for (const op of ops.fnArray) {
      if (op === OPS.paintImageXObject || op === OPS.paintInlineImageXObject || op === OPS.paintJpegXObject) n++;
    }
    if (n > 0) hits.push({ page: p, images: n });
    if (p % 200 === 0) console.log(`[info] scanned ${p}/${doc.numPages} pages`);
  }
  console.log(`[info] pages with raster images: ${hits.length}`);
  for (const h of hits.slice(0, 60)) console.log(`  p${h.page} images=${h.images}`);
}

async function cmdVectors() {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await loadPdf();
  const OPS = pdfjs.OPS;
  const DRAW = new Set([OPS.constructPath, OPS.fill, OPS.stroke, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke]);
  const hits = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const ops = await page.getOperatorList();
    let n = 0;
    for (const op of ops.fnArray) if (DRAW.has(op)) n++;
    if (n > 60) hits.push({ page: p, drawOps: n });
  }
  console.log(`[info] pages with heavy vector drawing: ${hits.length}`);
  for (const h of hits.slice(0, 40)) console.log(`  p${h.page} drawOps=${h.drawOps}`);
}

async function cmdRender() {
  const { createCanvas } = await import('@napi-rs/canvas');
  const arg = process.argv[3] || '';
  let pages;
  if (/^[\d,\s]+$/.test(arg) && arg.trim()) {
    pages = [...new Set(arg.split(',').map((s) => Number(s.trim())).filter((n) => n > 0))].sort((a, b) => a - b);
  } else {
    const scan = JSON.parse(fs.readFileSync(SCAN_PATH, 'utf8'));
    pages = [...new Set(scan.figures.map((f) => f.page))].sort((a, b) => a - b);
  }
  if (!pages.length) {
    console.log('[info] no figure pages to render');
    return;
  }
  const doc = await loadPdf();
  const outDir = path.join(WORK, 'pages');
  fs.mkdirSync(outDir, { recursive: true });
  for (const p of pages) {
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale: 2.0 });
    const canvas = createCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
    await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
    const file = path.join(outDir, `p${String(p).padStart(4, '0')}.png`);
    fs.writeFileSync(file, canvas.toBuffer('image/png'));
    console.log(`[info] rendered ${file} (${Math.ceil(vp.width)}x${Math.ceil(vp.height)})`);
  }
}

async function cmdCrop() {
  const { createCanvas, loadImage } = await import('@napi-rs/canvas');
  // figures.json: [{ id, hw, page, box: [x, y, w, h] in scale-2 PNG pixels, alt }]
  const crops = JSON.parse(fs.readFileSync(CROPS_PATH, 'utf8'));
  const imgDir = path.join(ROOT, 'site', 'public', 'img');
  fs.mkdirSync(imgDir, { recursive: true });
  for (const c of crops) {
    const src = path.join(WORK, 'pages', `p${String(c.page).padStart(4, '0')}.png`);
    const img = await loadImage(fs.readFileSync(src));
    const [x, y, w, h] = c.box;
    const canvas = createCanvas(w, h);
    canvas.getContext('2d').drawImage(img, x, y, w, h, 0, 0, w, h);
    const file = `fig-${c.id}.png`;
    fs.writeFileSync(path.join(imgDir, file), canvas.toBuffer('image/png'));
    console.log(`[info] ${c.hw} -> img/${file} (${w}x${h})`);
  }
}

if (cmd === 'scan') await cmdScan();
else if (cmd === 'images') await cmdImages();
else if (cmd === 'vectors') await cmdVectors();
else if (cmd === 'render') await cmdRender();
else if (cmd === 'crop') await cmdCrop();
else {
  console.error(`unknown command: ${cmd} (scan|images|render|crop)`);
  process.exit(1);
}
