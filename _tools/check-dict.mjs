#!/usr/bin/env node
// Verify entries.json integrity + the shared search logic. Run: npm run check
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(HERE);
const SITE = join(ROOT, 'site');

const lib = await import(pathToFileURL(join(SITE, '.vitepress', 'theme', 'lib', 'dictSearch.mjs')).href);
const { buildIndex, search, browseByLetter, letterCounts, highlight } = lib;

let failures = 0;
const ok = (cond, label) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`);
  if (!cond) failures++;
};

// ---- 1. entries.json integrity ----
const payload = JSON.parse(readFileSync(join(SITE, 'public', 'data', 'entries.json'), 'utf8'));
const xmlCount = (readFileSync(join(ROOT, 'phdict.xml'), 'utf8').match(/<entry[\s>]/g) || []).length;
ok(payload.entries.length === xmlCount, `entry count matches XML (${payload.entries.length}/${xmlCount})`);

const ids = new Set();
let emptyHw = 0;
let emptyEn = 0;
let emptyVi = 0;
let noViTerm = 0;
let leftoverRefs = [];
let xrefLinks = 0;
for (const e of payload.entries) {
  if (ids.has(e.id)) ok(false, `duplicate id ${e.id}`);
  ids.add(e.id);
  if (!e.hw || !e.hw.trim()) emptyHw++;
  if (!e.en || !e.en.trim()) emptyEn++;
  if (!e.vi || !e.vi.trim()) emptyVi++;
  if (!e.viTerm || !e.viTerm.trim()) noViTerm++;
  xrefLinks += (e.en.match(/dict-xref/g) || []).length + (e.vi.match(/dict-xref/g) || []).length;
  const text = `${e.en} ${e.vi}`.replace(/<[^>]*>/g, ' ');
  const left = text.match(/\*[A-Za-zÀ-ỹĐđ]/g);
  if (left && leftoverRefs.length < 10) leftoverRefs.push(`[${e.hw}] ${left.slice(0, 3).join(' ')}`);
}
ok(emptyHw === 0, `no empty headwords (empty=${emptyHw})`);
ok(emptyEn === 0, `no empty EN bodies (empty=${emptyEn})`);
ok(emptyVi === 0, `no empty VI bodies (empty=${emptyVi})`);

// Multi-paragraph entries must split on the right side (regression guards).
const byHw = new Map(payload.entries.map((e) => [e.hw, e]));
const ph = byHw.get('public health');
ok(
  !!ph && /y tế công cộng/i.test(ph.vi.replace(/<[^>]*>/g, ' ').slice(0, 700)) && !/y tế công cộng/i.test(ph.en),
  'public health: VI side starts with Vietnamese, EN side has none',
);
const sci = byHw.get('Science Citation Index');
ok(
  !!sci && /phương pháp khoa học/.test(sci.vi) && /scientific method/i.test(sci.en),
  'Science Citation Index: interleaved EN/VI paragraphs regrouped',
);
const odds = byHw.get('odds ratio');
ok(!!odds && odds.en.includes('<img'), 'odds ratio: embedded image kept in EN side');
const aids = byHw.get('AIDS');
ok(!!aids && aids.en.includes('dict-xref'), 'AIDS: "See X" pointer linked');
let katexErrors = 0;
for (const e of payload.entries) {
  katexErrors += (e.en.match(/katex-error/g) || []).length + (e.vi.match(/katex-error/g) || []).length;
}
ok(katexErrors === 0, `no KaTeX render errors (errors=${katexErrors})`);

// Curated figures from the original PDF must land in their entries.
const figures = JSON.parse(readFileSync(join(ROOT, '_tools', 'figures.json'), 'utf8'));
const byId = new Map(payload.entries.map((e) => [e.id, e]));
let figsOk = true;
for (const f of figures) {
  const e = byId.get(String(f.id));
  const inEn = !!e && e.en.includes(`/img/${f.file}`);
  const inVi = !!e && e.vi.includes(`/img/${f.file}`);
  const onDisk = existsSync(join(SITE, 'public', 'img', f.file));
  if (!inEn || !inVi || !onDisk) {
    figsOk = false;
    console.log(`  figure problem [${f.hw}]: en=${inEn} vi=${inVi} disk=${onDisk}`);
  }
}
ok(figsOk, `all ${figures.length} curated figures placed EN+VI and on disk`);
let garble = 0;
for (const e of payload.entries) {
  if (/ÍỊ/.test(`${e.en} ${e.vi}`.replace(/<[^>]*>/g, ' '))) garble++;
}
ok(garble === 0, `no garbled formula text left (entries=${garble})`);
ok(leftoverRefs.length === 0, `no leftover *ref markers (samples=${leftoverRefs.length})`);
for (const s of leftoverRefs) console.log(`  leftover: ${s}`);
console.log(`[info] xref links=${xrefLinks}, entries without viTerm=${noViTerm}`);

// ---- 2. search behavior (same lib the web UI uses) ----
const index = buildIndex(payload.entries);

const r1 = search(index, 'abandon', 'en');
ok(r1.length > 0 && r1[0].entry.hw === 'abandonment', 'EN prefix "abandon" -> abandonment first');

const r2 = search(index, 'ABANDONMENT', 'en');
ok(r2.length > 0 && r2[0].entry.hw === 'abandonment' && r2[0].score === 100, 'EN exact match scores 100');

const r3 = search(index, 'virus gay suy giam mien dich', 'vi');
ok(
  r3.length > 0 && r3[0].entry.hw === 'human immunodeficiency virus',
  'VI no-diacritics query finds "human immunodeficiency virus" first',
);

const r4 = search(index, 'ruong bo', 'vi');
ok(r4.some((r) => r.entry.hw === 'abandonment'), 'VI "ruong bo" matches "ruồng bỏ" (abandonment)');

const r5 = search(index, 'ruoi nha', 'both');
const r5hit = r5.find((r) => r.entry.hw === 'housefly');
ok(!!r5hit && r5hit.side === 'vi', 'both-direction "ruoi nha" tags housefly as VI match');

const r6 = search(index, 'housefly', 'both');
const r6hit = r6.find((r) => r.entry.hw === 'housefly');
ok(!!r6hit && r6hit.side === 'en', 'both-direction "housefly" tags housefly as EN match');

ok(search(index, '   ', 'en').length === 0, 'blank query returns no results');

const az = browseByLetter(index, 'a', 'en');
const countsA = letterCounts(index, 'en');
ok(
  az.length === countsA.A && az.every((e) => e.hw.toLowerCase().startsWith('a')),
  `browse EN letter A shows all ${az.length} entries`,
);

const counts = letterCounts(index, 'en');
ok(counts.A > 100 && counts.Z > 0, `letter counts look sane (A=${counts.A}, Z=${counts.Z})`);

const hl = highlight('sự ruồng bỏ', 'ruong bo');
ok(hl.includes('<mark>') && hl.includes('ruồng bỏ'), `diacritics-aware highlight (${hl})`);

console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
