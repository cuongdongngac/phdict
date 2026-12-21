#!/usr/bin/env node
// Convert the Lexonomy XML export (phdict.xml) into entries.json for the
// VitePress dictionary site. Re-run after every new Lexonomy export:
//
//   npm run convert        (from site/)   or   node _tools/lexonomy-to-json.mjs  (from root)
//
// Outputs:
//   site/public/data/entries.json   full entries [{id, hw, viTerm, en, vi}]
//   site/public/img/*               dictionary images downloaded for offline use
//   site/public/vendor/katex/*      KaTeX CSS + fonts (math is pre-rendered)
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, copyFileSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(HERE);
const SITE = join(ROOT, 'site');
const XML_PATH = join(ROOT, 'phdict.xml');
const OUT_PATH = join(SITE, 'public', 'data', 'entries.json');
const IMG_DIR = join(SITE, 'public', 'img');
const KATEX_DIR = join(SITE, 'public', 'vendor', 'katex');

let FIGURES = [];
try {
  FIGURES = JSON.parse(readFileSync(join(HERE, 'figures.json'), 'utf8'));
} catch {
  FIGURES = [];
}
const FIG_BY_ID = new Map(FIGURES.map((f) => [String(f.id), f]));

const { normalizeText } = await import(
  pathToFileURL(join(SITE, '.vitepress', 'theme', 'lib', 'dictSearch.mjs')).href
);

const stats = {
  entries: 0,
  lineEntries: 0,
  flatEntries: 0,
  multiBlock: [],
  missingViTerm: 0,
  missingViTermHw: [],
  emptyVi: 0,
  emptyEn: 0,
  merges: 0,
  xrefs: 0,
  seeRefs: 0,
  xrefUnmatched: new Set(),
  xrefUnmatchedCount: 0,
  xrefSingularFix: 0,
  xrefPrefixFix: 0,
  math: { total: 0, rendered: 0, failed: 0, raw: 0, samples: [], mixedFailed: [] },
  katexErrors: 0,
  bareLatex: new Set(),
  images: { found: 0, downloaded: 0, keptRemote: [] },
  figuresApplied: 0,
  figuresMissed: [],
  unknownTags: new Set(),
  dupHw: 0,
  dupViTerm: 0,
};

// ---------------------------------------------------------------------------
// Minimal XML parser (this export uses a tiny tag set, no CDATA/processing ins).
// ---------------------------------------------------------------------------

function decodeEntities(s) {
  return s.replace(/&(lt|gt|amp|quot|apos|#(\d+)|#x([0-9a-fA-F]+));/g, (m, name, dec, hex) => {
    if (name === 'lt') return '<';
    if (name === 'gt') return '>';
    if (name === 'amp') return '&';
    if (name === 'quot') return '"';
    if (name === 'apos') return "'";
    if (dec) return String.fromCodePoint(Number(dec));
    if (hex) return String.fromCodePoint(parseInt(hex, 16));
    return m;
  });
}

function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function parseXml(xml) {
  const root = { tag: '#root', attrs: {}, kids: [] };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<(\/?)([A-Za-z_][\w.:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(xml))) {
    if (m[1] === undefined && m[2] === undefined) {
      if (m[5] !== undefined) stack[stack.length - 1].kids.push(m[5]);
      continue; // comment / processing instruction / text handled above
    }
    const closing = m[1];
    const tag = m[2];
    const attrStr = m[3] || '';
    const selfClose = m[4];
    if (closing) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const attrs = {};
    const are = /([\w.:-]+)\s*=\s*("[^"]*"|'[^']*')/g;
    let am;
    while ((am = are.exec(attrStr))) attrs[am[1]] = decodeEntities(am[2].slice(1, -1));
    const node = { tag, attrs, kids: [] };
    stack[stack.length - 1].kids.push(node);
    if (!selfClose) stack.push(node);
  }
  return root;
}

const isWs = (s) => /^\s*$/.test(s);

function nodeText(n) {
  if (typeof n === 'string') return decodeEntities(n);
  return n.kids.map(nodeText).join('');
}

const clean = (s) => s.replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------------------
// KaTeX (optional): pre-render $...$ math to static HTML so the site stays
// dependency-free at runtime and works offline.
// ---------------------------------------------------------------------------

let katex = null;
let katexDir = null;

async function loadKatex() {
  const bases = [import.meta.url];
  try {
    bases.push(pathToFileURL(join(process.cwd(), 'package.json')).href);
  } catch { /* ignore */ }
  for (const base of bases) {
    try {
      const req = createRequire(base);
      const mod = req('katex');
      katexDir = dirname(req.resolve('katex'));
      return mod;
    } catch { /* try next */ }
  }
  return null;
}

function rawMath(latex, display) {
  stats.math.raw++;
  const raw = display ? `$$${latex}$$` : `$${latex}$`;
  return `<span class="dict-math">${escapeHtml(raw)}</span>`;
}

/**
 * Formulas mixing math with Vietnamese prose (KaTeX fonts lack Vietnamese
 * glyphs): temporarily swap each non-ASCII \text{...} for an ASCII placeholder,
 * render the whole formula, then substitute the prose back into the HTML.
 * Returns null when nothing was swapped or KaTeX rejects the formula.
 */
function renderMathPlaceholder(latex, display) {
  const token = 'ZZVNQ';
  const spans = [];
  let out = '';
  let last = 0;
  const re = /\\text\{/g;
  let m;
  while ((m = re.exec(latex))) {
    let depth = 1;
    let i = m.index + m[0].length;
    while (i < latex.length && depth > 0) {
      if (latex[i] === '{') depth++;
      else if (latex[i] === '}') depth--;
      i++;
    }
    if (depth !== 0) return null; // unbalanced braces
    const inner = latex.slice(m.index + m[0].length, i - 1);
    re.lastIndex = i;
    if (!hasProseUnicode(inner)) continue; // ASCII \text stays as-is
    out += latex.slice(last, m.index) + `\\text{${token}${spans.length}ZZ}`;
    spans.push(inner);
    last = i;
  }
  if (!spans.length) return null;
  out += latex.slice(last);
  let html;
  try {
    html = katex.renderToString(out, { displayMode: display, throwOnError: true, strict: false });
  } catch {
    return null;
  }
  spans.forEach((inner, i) => {
    html = html.split(`${token}${i}ZZ`).join(escapeHtml(inner));
  });
  return html;
}

/** Non-ASCII letters (Vietnamese prose inside \text{}); math symbols pass. */
function hasProseUnicode(latex) {
  return /\p{L}/u.test(latex.replace(/[\x00-\x7F]/g, ''));
}

function renderMath(latexRaw, display) {
  stats.math.total++;
  // Source mixes single and doubled backslashes; normalize \\letter -> \letter.
  let latex = latexRaw.replace(/\s+/g, ' ').replace(/\\\\(?=[a-zA-Z])/g, '\\').trim();
  // Inline-$ spans wrapping \[...\]: treat as display math, drop the brackets.
  if (!display && latex.startsWith('\\[') && latex.endsWith('\\]')) {
    latex = latex.slice(2, -2).trim();
    display = true;
  }
  if (stats.math.samples.length < 3) stats.math.samples.push((display ? '$$' : '$') + latex.slice(0, 90));
  if (!katex) return rawMath(latex, display);
  if (hasProseUnicode(latex)) {
    const placed = renderMathPlaceholder(latex, display);
    if (placed) {
      stats.math.rendered++;
      return placed;
    }
    if (stats.math.mixedFailed.length < 5) stats.math.mixedFailed.push(latex.slice(0, 120));
    return rawMath(latex, display);
  }
  try {
    stats.math.rendered++;
    return katex.renderToString(latex, { displayMode: display, throwOnError: false, strict: false });
  } catch {
    stats.math.failed++;
    return `<span class="dict-math">${escapeHtml(latex)}</span>`;
  }
}

function copyKatexVendor() {
  if (!katexDir) return;
  const cssSrc = join(katexDir, 'katex.min.css');
  const fontsSrc = join(katexDir, 'fonts');
  if (!existsSync(cssSrc) || !existsSync(fontsSrc)) {
    console.warn('[warn] KaTeX dist files not found, skipping vendor copy');
    return;
  }
  mkdirSync(KATEX_DIR, { recursive: true });
  mkdirSync(join(KATEX_DIR, 'fonts'), { recursive: true });
  copyFileSync(cssSrc, join(KATEX_DIR, 'katex.min.css'));
  for (const f of readdirSync(fontsSrc)) {
    if (f.endsWith('.woff2') || f.endsWith('.woff') || f.endsWith('.ttf')) {
      copyFileSync(join(fontsSrc, f), join(KATEX_DIR, 'fonts', f));
    }
  }
  console.log('[info] KaTeX CSS + fonts copied to public/vendor/katex/');
}

// ---------------------------------------------------------------------------
// Inline rendering: text (math + *cross-refs), b/i/bi, images.
// ---------------------------------------------------------------------------

const MATH_RE = /\$\$([\s\S]+?)\$\$|\$([^$]+?)\$/g;
// *term runs until punctuation, parenthesis, quote or end (multi-word allowed).
const REF_RE = /\*([A-Za-zÀ-ỹĐđ][^*]*?)(?=$|\*|[.,;:!?()[\]{}"“”‘’'«»—–])/g;

function linkRefs(seg, sets, entryHw) {
  // sets: [{map, lang}] tried in order; map: normalized term -> entry id.
  let out = '';
  let last = 0;
  REF_RE.lastIndex = 0;
  let m;
  while ((m = REF_RE.exec(seg))) {
    out += escapeHtml(seg.slice(last, m.index));
    const candidate = clean(m[1].replace(/\s+/g, ' '));
    const words = candidate.split(' ').filter(Boolean).slice(0, 6);
    let linked = false;
    for (let len = Math.min(6, words.length); len >= 1 && !linked; len--) {
      for (const set of sets) {
        const key = normalizeText(words.slice(0, len).join(' '));
        const label = words.slice(0, len).join(' ');
        let id = set.map.get(key);
        if (!id && key.endsWith('s') && key.length > 3) {
          // Plural fallback: "*vegans" / "*biomarkers in ..." -> "vegan" / "biomarker".
          const singular = key.replace(/s$/, '');
          if (set.map.has(singular)) {
            id = set.map.get(singular);
            stats.xrefSingularFix++;
          }
        }
        if (!id && len === 1 && !key.includes(' ')) {
          // Unique-prefix fallback: "*Rhesus" -> headword "Rhesus factor".
          const cands = [];
          for (const k of set.map.keys()) {
            if (k.startsWith(`${key} `)) {
              cands.push(k);
              if (cands.length > 1) break;
            }
          }
          if (cands.length === 1) {
            id = set.map.get(cands[0]);
            stats.xrefPrefixFix++;
          }
        }
        if (id) {
          out += `<a class="dict-xref" href="#" data-xref-id="${id}">${escapeHtml(label)}</a>`;
          const rest = words.slice(len).join(' ');
          if (rest) out += escapeHtml(` ${rest}`);
          stats.xrefs++;
          linked = true;
          break;
        }
      }
    }
    if (!linked) {
      // Not a real headword: drop the marker, keep the words as plain text.
      stats.xrefUnmatchedCount++;
      if (stats.xrefUnmatched.size < 40) stats.xrefUnmatched.add(`[${entryHw}] *${words.slice(0, 4).join(' ')}`);
      out += escapeHtml(candidate);
    }
    last = m.index + m[0].length;
  }
  out += escapeHtml(seg.slice(last));
  return out;
}

function renderText(decoded, ctx) {
  // 1) carve out math spans (protected from escaping + ref linking)
  const parts = [];
  let last = 0;
  MATH_RE.lastIndex = 0;
  let m;
  while ((m = MATH_RE.exec(decoded))) {
    if (m.index > last) parts.push({ t: 'text', s: decoded.slice(last, m.index) });
    parts.push({ t: 'html', h: renderMath(m[1] !== undefined ? m[1] : m[2], m[1] !== undefined) });
    last = m.index + m[0].length;
  }
  if (last < decoded.length) parts.push({ t: 'text', s: decoded.slice(last) });
  // 2) link cross-refs inside text parts, escape everything else
  return parts.map((p) => (p.t === 'html' ? p.h : linkRefs(p.s, ctx.sets, ctx.hw))).join('');
}

function renderKids(kids, ctx) {
  let html = '';
  for (const k of kids) {
    if (typeof k === 'string') {
      html += renderText(decodeEntities(k), ctx);
      continue;
    }
    const inner = renderKids(k.kids, ctx);
    if (k.tag === 'b') html += `<strong>${inner}</strong>`;
    else if (k.tag === 'i') html += `<em>${inner}</em>`;
    else if (k.tag === 'bi') html += `<strong><em>${inner}</em></strong>`;
    else if (k.tag === 'image') html += renderImage(nodeText(k));
    else if (k.tag === 'br') html += '<br>';
    else if (k.tag === 'line') html += `${inner}<br>`;
    else {
      stats.unknownTags.add(k.tag);
      html += inner;
    }
  }
  return html;
}

/** Merge split formatting (<b>per</b> <b>word</b>) and normalize whitespace. */
function tidy(html) {
  let h = html.replace(/\s+/g, ' ');
  h = h.replace(/<(strong|em)>\s*<\/\1>/g, ' '); // empty fragments = spacing
  h = h.replace(/<\/(strong|em)><\1>/g, ''); // truly adjacent fragments
  h = h.replace(/<\/(strong|em)> <\1>/g, ' '); // space-separated fragments
  // Trim padding inside tags only when the outer side already has a gap.
  h = h.replace(/(?<=^|[\s>])(<(?:strong|em)>)\s+/g, '$1');
  h = h.replace(/\s+(<\/(?:strong|em)>)(?=$|[\s<])/g, '$1');
  h = h.replace(/(<br>\s*){3,}/g, '<br><br>'); // keep paragraph gaps, collapse runs
  h = h.replace(/^(<br>\s*)+/, '').replace(/(<br>\s*)+$/, '');
  return h.replace(/\s+/g, ' ').trim();
}

/**
 * Link "See X" / "Xem X" pointers (whole remainder must equal one headword).
 * Runs on rendered HTML of one language side; `sets` ordered by side.
 */
function linkSeeRefs(html, sets) {
  const tryLink = (word, rest, end) => {
    const term = clean(rest.replace(/\s*\.\s*$/, ''));
    if (!term || term.length > 80 || /[<>&]/.test(term)) return null;
    const id = sets.map((s) => s.map.get(normalizeText(term))).find(Boolean);
    if (!id) return null;
    stats.seeRefs++;
    return `<em>${word}</em> <a class="dict-xref" href="#" data-xref-id="${id}">${escapeHtml(term)}</a>${end}`;
  };
  // <em>See</em> TERM.  (pointer + term in separate nodes)
  html = html.replace(
    /<em>\s*(See|Xem)\s*<\/em>\s*([^<]+?)(\.|(?=<br>)|$)/g,
    (m, word, rest, end) => tryLink(word, rest, end === '<br>' ? '<br>' : end) || m,
  );
  // <em>See TERM.</em>  (pointer + term inside one node)
  html = html.replace(
    /<em>\s*(See|Xem)\s+([^<]+?)\s*<\/em>/g,
    (m, word, rest) => {
      if (/^also\b/i.test(rest.trim())) return m;
      return tryLink(word, rest, '') || m;
    },
  );
  return html;
}

const downloadedImages = new Map(); // remote URL -> local /img file

async function fetchImage(url) {
  if (downloadedImages.has(url)) return downloadedImages.get(url);
  const file = basename(new URL(url).pathname) || 'image.jpg';
  if (existsSync(join(IMG_DIR, file))) {
    console.log(`[info] reuse local image img/${file}`);
    downloadedImages.set(url, `/img/${file}`);
    return downloadedImages.get(url);
  }
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 100) throw new Error('empty body');
    mkdirSync(IMG_DIR, { recursive: true });
    writeFileSync(join(IMG_DIR, file), buf);
    stats.images.downloaded++;
    console.log(`[info] downloaded image ${url} -> img/${file} (${buf.length} bytes)`);
    downloadedImages.set(url, `/img/${file}`);
  } catch (err) {
    stats.images.keptRemote.push(url);
    console.warn(`[warn] keep remote image ${url}: ${String(err && err.message || err)}`);
    downloadedImages.set(url, url);
  }
  return downloadedImages.get(url);
}

function renderImage(decodedInner) {
  stats.images.found++;
  const m = decodedInner.match(/<img\b[^>]*>/i);
  if (!m) return '';
  const src = (m[0].match(/\ssrc="([^"]*)"/) || [])[1] || '';
  const alt = (m[0].match(/\salt="([^"]*)"/) || [])[1] || '';
  const local = downloadedImages.get(src) || src;
  return `<img src="${escapeHtml(local)}" alt="${escapeHtml(alt)}" loading="lazy">`;
}

// ---------------------------------------------------------------------------
// Entry splitting: structured <line> entries vs legacy flat entries.
// ---------------------------------------------------------------------------

const BR = { tag: 'br', attrs: {}, kids: [] };

const VI_DIACRITICS_G = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/gi;
const hasVi = (s) => ((s.match(VI_DIACRITICS_G) || []).length >= 2);

/**
 * Split a structured definition into EN/VI nodes.
 * - 2 content blocks (the standard case): positional, EN first then VI.
 * - More blocks (multi-paragraph entries): classify each block by language so
 *   interleaved EN/VI paragraphs land on the right side.
 * Non-line children (<image>) keep their position via a sequential walk.
 */
function classifyLines(def) {
  const lineNodes = def.kids.filter((k) => typeof k !== 'string' && k.tag === 'line');
  const nonEmpty = lineNodes.filter((l) => !isWs(nodeText(l)));
  const enSet = new Set();
  const viSet = new Set();
  let method;
  if (nonEmpty.length <= 2) {
    nonEmpty.slice(0, 1).forEach((l) => enSet.add(l));
    nonEmpty.slice(1).forEach((l) => viSet.add(l));
    method = 'positional';
  } else {
    for (const l of nonEmpty) (hasVi(nodeText(l)) ? viSet : enSet).add(l);
    method = 'language';
    if (viSet.size === 0 || enSet.size === 0) {
      // Degenerate: fall back to splitting at the first empty line.
      const idx = lineNodes.findIndex((l) => isWs(nodeText(l)));
      lineNodes.forEach((l, i) => {
        if (isWs(nodeText(l))) return;
        (idx !== -1 && i > idx ? viSet : enSet).add(l);
      });
      method = 'fallback-empty';
    }
  }
  const enNodes = [];
  const viNodes = [];
  let lastSide = null;
  for (const k of def.kids) {
    if (typeof k !== 'string' && k.tag === 'line') {
      if (enSet.has(k)) {
        enNodes.push(...k.kids, BR);
        lastSide = enNodes;
      } else if (viSet.has(k)) {
        viNodes.push(...k.kids, BR);
        lastSide = viNodes;
      } else if (lastSide) {
        lastSide.push(BR, BR); // paragraph gap inside the current side
      }
      continue;
    }
    (lastSide || enNodes).push(k);
  }
  return { enNodes, viNodes, lineCount: lineNodes.length, nonEmpty: nonEmpty.length, method };
}

/**
 * Merge adjacent same-tag fragments (Lexonomy splits formatting per word:
 * <i>blood</i> <i>groups;</i>). Joined first so multi-word *cross-refs match.
 */
function mergeSameTag(nodes) {
  const out = [];
  let merges = 0;
  for (const k of nodes) {
    const prev = out.length ? out[out.length - 1] : null;
    if (typeof k !== 'string' && (k.tag === 'b' || k.tag === 'i' || k.tag === 'bi')) {
      if (prev && typeof prev !== 'string' && prev.tag === k.tag) {
        prev.kids.push(...k.kids);
        merges++;
        continue;
      }
      const prev2 = out.length > 1 ? out[out.length - 2] : null;
      if (
        typeof prev === 'string' && isWs(decodeEntities(prev))
        && prev2 && typeof prev2 !== 'string' && prev2.tag === k.tag
      ) {
        prev2.kids.push(' ', ...k.kids);
        merges++;
        continue;
      }
    }
    out.push(k);
  }
  stats.merges += merges;
  return out;
}

function splitFlat(def, hw) {
  const kids = def.kids;
  const firstB = kids.findIndex((k) => typeof k !== 'string' && k.tag === 'b');
  const secondB = firstB === -1 ? -1 : kids.findIndex(
    (k, i) => i > firstB && typeof k !== 'string' && k.tag === 'b',
  );
  if (firstB === -1) return { enNodes: kids, viNodes: [], note: 'no-b' };
  if (secondB === -1) return { enNodes: kids, viNodes: [], note: 'single-b' };
  return { enNodes: kids.slice(firstB, secondB), viNodes: kids.slice(secondB), note: '' };
}

/** Vietnamese search term = leading bold run of the VI part ("sự ruồng bỏ / sự bỏ rơi"). */
function extractViTerm(viNodes) {
  const parts = [];
  for (const k of viNodes) {
    if (typeof k === 'string') {
      if (!isWs(decodeEntities(k))) break;
      continue;
    }
    if (k.tag === 'b' || k.tag === 'bi') {
      const t = clean(nodeText(k));
      if (t) parts.push(t);
      continue;
    }
    break;
  }
  return clean(parts.join(' '))
    .replace(/\s+([,.;:!?%)\]}])/g, '$1')
    .replace(/([(\[{])\s+/g, '$1');
}

const VI_DIACRITICS = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;

// ---------------------------------------------------------------------------
// Main flow: parse -> pass 1 (terms) -> prefetch images -> pass 2 (HTML).
// ---------------------------------------------------------------------------

function collectEntries(root) {
  const out = [];
  const walk = (n) => {
    if (typeof n === 'string') return;
    if (n.tag === 'entry') out.push(n);
    else n.kids.forEach(walk);
  };
  walk(root);
  return out;
}

function getChild(node, tag) {
  return node.kids.find((k) => typeof k !== 'string' && k.tag === tag);
}

const rawXml = readFileSync(XML_PATH, 'utf8');
console.log(`[info] parsing ${XML_PATH} (${(rawXml.length / 1024 / 1024).toFixed(2)} MB)...`);
const xml = parseXml(rawXml);
const entryNodes = collectEntries(xml);
console.log(`[info] found ${entryNodes.length} entries`);

// ---- Pass 1: headwords + VI terms (needed to resolve *cross-refs) ----
const staged = [];
const enSet = new Map(); // normalized headword -> id
const viSet = new Map(); // normalized VI term -> id

for (const node of entryNodes) {
  const id = String(node.attrs['lxnm:id'] || node.attrs.id || `e${staged.length}`);
  const hwNode = getChild(node, 'headword');
  const defNode = getChild(node, 'definition');
  const hw = hwNode ? clean(nodeText(hwNode)) : '';
  if (!hw || !defNode) {
    console.warn(`[warn] skip entry id=${id}: missing headword/definition`);
    continue;
  }
  const hasLines = defNode.kids.some((k) => typeof k !== 'string' && k.tag === 'line');
  let enNodes;
  let viNodes;
  if (hasLines) {
    const s = classifyLines(defNode);
    enNodes = mergeSameTag(s.enNodes);
    viNodes = mergeSameTag(s.viNodes);
    stats.lineEntries++;
    if (s.nonEmpty > 2) {
      stats.multiBlock.push(`[${hw}] lines=${s.lineCount} blocks=${s.nonEmpty} method=${s.method}`);
    }
  } else {
    const s = splitFlat(defNode, hw);
    enNodes = mergeSameTag(s.enNodes);
    viNodes = mergeSameTag(s.viNodes);
    stats.flatEntries++;
    if (s.note) console.warn(`[warn] flat entry [${hw}]: ${s.note}`);
  }
  const viTerm = extractViTerm(viNodes);
  if (!viTerm) {
    stats.missingViTerm++;
    if (stats.missingViTermHw.length < 10) stats.missingViTermHw.push(hw);
  }
  staged.push({ id, hw, viTerm, enNodes, viNodes });
  const hwKey = normalizeText(hw);
  if (enSet.has(hwKey)) stats.dupHw++;
  else enSet.set(hwKey, id);
  // Alternate key for "(s)" plurals: "determinant(s)" -> also "determinants".
  const hwAlt = normalizeText(hw.replace(/\(\s*s\s*\)/g, 's'));
  if (hwAlt !== hwKey && !enSet.has(hwAlt)) enSet.set(hwAlt, id);
  if (viTerm) {
    const viKey = normalizeText(viTerm);
    if (viSet.has(viKey)) stats.dupViTerm++;
    else viSet.set(viKey, id);
    const viAlt = normalizeText(viTerm.replace(/\(\s*s\s*\)/g, 's'));
    if (viAlt !== viKey && !viSet.has(viAlt)) viSet.set(viAlt, id);
  }
}

// ---- Prefetch remote images so entries can point at local copies ----
const remoteImgs = new Set();
const imgRe = /&lt;img\b[^>]*?\ssrc="(https?:[^"]*)"/g;
let im;
while ((im = imgRe.exec(rawXml))) remoteImgs.add(im[1]);
for (const url of remoteImgs) await fetchImage(url);

// ---- KaTeX (optional) ----
katex = await loadKatex();
if (katex) {
  console.log('[info] KaTeX loaded: math will be pre-rendered');
  copyKatexVendor();
} else {
  console.warn('[warn] KaTeX not installed: math kept as raw $...$ (npm install in site/)');
}

// ---- Pass 2: render HTML ----
const enSets = [{ map: enSet, lang: 'en' }];
const viSets = [{ map: viSet, lang: 'vi' }, { map: enSet, lang: 'en' }];
/**
 * Place curated figures from _tools/figures.json: either appended at the end
 * of both sides, or spliced inline by replacing marked text spans.
 */
function applyFigures(html, fig, side) {
  const img = `<br><img src="/img/${fig.file}" alt="${escapeHtml(fig.alt || fig.hw)}" loading="lazy">`;
  if (fig.placement === 'append') {
    stats.figuresApplied++;
    return `${html}${img}`;
  }
  const rule = side === 'en' ? fig.enReplace : fig.viReplace;
  if (!rule) {
    stats.figuresMissed.push(`[${fig.hw}] no ${side} rule`);
    return html;
  }
  const [start, end] = rule;
  const si = html.indexOf(start);
  if (si === -1) {
    stats.figuresMissed.push(`[${fig.hw}] ${side} start marker missing`);
    return html;
  }
  stats.figuresApplied++;
  if (!end) return html.slice(0, si) + img + html.slice(si + start.length);
  const ei = html.indexOf(end, si + start.length);
  if (ei === -1) {
    stats.figuresMissed.push(`[${fig.hw}] ${side} end marker missing`);
    return html;
  }
  return `${html.slice(0, si + start.length)}${img} ${html.slice(ei)}`;
}

const entries = staged.map((s) => {
  let en = linkSeeRefs(tidy(renderKids(s.enNodes, { sets: enSets, hw: s.hw })), enSets);
  let vi = linkSeeRefs(tidy(renderKids(s.viNodes, { sets: viSets, hw: s.hw })), viSets);
  const fig = FIG_BY_ID.get(s.id);
  if (fig) {
    en = applyFigures(en, fig, 'en');
    vi = applyFigures(vi, fig, 'vi');
  }
  if (!en) {
    stats.emptyEn++;
    console.warn(`[warn] empty EN [${s.hw}]`);
  }
  if (!vi) {
    stats.emptyVi++;
    console.warn(`[warn] empty VI [${s.hw}]`);
  } else {
    const viText = vi.replace(/<[^>]*>/g, ' ');
    if (viText.length > 150 && !VI_DIACRITICS.test(viText)) {
      console.warn(`[warn] long VI without diacritics (split suspect) [${s.hw}]`);
    }
  }
  stats.katexErrors += (en.match(/katex-error/g) || []).length + (vi.match(/katex-error/g) || []).length;
  // Bare LaTeX commands outside rendered math (annotations + errors stripped first).
  for (const side of [en, vi]) {
    const stripped = side
      .replace(/<annotation[\s\S]*?<\/annotation>/g, '')
      .replace(/<span class="katex-error"[\s\S]*?<\/span><\/span>/g, '')
      .replace(/<span class="dict-math"[\s\S]*?<\/span>/g, '');
    const bare = stripped.match(/\\[a-zA-Z]{3,}/g);
    if (bare && stats.bareLatex.size < 20) {
      for (const b of bare.slice(0, 3)) stats.bareLatex.add(`[${s.hw}] ${b}`);
    }
  }
  return { id: s.id, hw: s.hw, viTerm: s.viTerm, en, vi };
});

mkdirSync(dirname(OUT_PATH), { recursive: true });
const payload = {
  meta: {
    title: 'Oxford Dictionary of Public Health (EN-VI)',
    count: entries.length,
    builtAt: new Date().toISOString(),
    source: basename(XML_PATH),
  },
  entries,
};
writeFileSync(OUT_PATH, JSON.stringify(payload));
const kb = Math.round(Buffer.byteLength(JSON.stringify(payload)) / 1024);
console.log(`[info] wrote ${OUT_PATH} (${kb} KB, ${entries.length} entries)`);

// ---- Report ----
stats.entries = entries.length;
console.log('\n---- convert stats ----');
console.log(`entries: ${stats.entries} (lines=${stats.lineEntries}, flat=${stats.flatEntries})`);
console.log(`same-tag merges: ${stats.merges}`);
console.log(`multi-block entries: ${stats.multiBlock.length}`);
for (const s of stats.multiBlock.slice(0, 10)) console.log(`  ${s}`);
console.log(`missing viTerm: ${stats.missingViTerm} ${stats.missingViTermHw.join(', ')}, empty EN: ${stats.emptyEn}, empty VI: ${stats.emptyVi}`);
console.log(`xrefs linked: *refs=${stats.xrefs} seeAlso=${stats.seeRefs} (plural fix: ${stats.xrefSingularFix}, prefix fix: ${stats.xrefPrefixFix}), unmatched=${stats.xrefUnmatchedCount}`);
for (const s of [...stats.xrefUnmatched].slice(0, 15)) console.log(`  ${s}`);
console.log(`math spans: total=${stats.math.total} rendered=${stats.math.rendered} failed=${stats.math.failed} raw=${stats.math.raw} katexErrors=${stats.katexErrors}`);
for (const s of stats.math.mixedFailed) console.log(`  mixed failed: ${s}`);
for (const s of stats.math.samples) console.log(`  math sample: ${s}`);
console.log(`bare LaTeX outside math: ${stats.bareLatex.size}`);
for (const s of [...stats.bareLatex].slice(0, 10)) console.log(`  ${s}`);
console.log(`images: found=${stats.images.found} downloaded=${stats.images.downloaded} keptRemote=${stats.images.keptRemote.length}`);
console.log(`figures placed: applied=${stats.figuresApplied} missed=${stats.figuresMissed.length}`);
for (const s of stats.figuresMissed.slice(0, 10)) console.log(`  ${s}`);
console.log(`unknown tags: ${[...stats.unknownTags].join(', ') || '(none)'}`);
console.log(`dup headwords: ${stats.dupHw}, dup viTerms: ${stats.dupViTerm}`);
