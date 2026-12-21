// Pure dictionary search helpers, shared by the VitePress component and the
// Node-based check script. No framework imports: keep this file dependency-free.

export const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

/** Lowercase + strip Vietnamese diacritics so "ruong" matches "ruồng". */
export function normalizeText(s) {
  return (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stripTags(html) {
  return (html || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Precompute normalized fields once; entries: [{id, hw, viTerm, en, vi}]. */
export function buildIndex(entries) {
  return entries.map((e) => ({
    e,
    hwN: normalizeText(e.hw),
    termN: normalizeText(e.viTerm),
    enN: normalizeText(stripTags(e.en)),
    viN: normalizeText(stripTags(e.vi)),
  }));
}

function scoreTerm(termN, q) {
  if (!termN || !q) return 0;
  if (termN === q) return 100;
  if (termN.startsWith(q)) return 80;
  if (termN.split(' ').some((w) => w.startsWith(q))) return 60;
  if (termN.includes(q)) return 50;
  return 0;
}

/**
 * direction: 'en' (headword + EN body), 'vi' (VI term + VI body), 'both'.
 * Returns [{entry, score, side, snippet}] sorted by score then headword.
 */
export function search(index, query, direction = 'both', limit = 40) {
  const q = normalizeText(query);
  if (!q) return [];
  const out = [];
  for (const row of index) {
    let best = 0;
    let side = null;
    let bodyHit = false;
    if (direction !== 'vi') {
      const s = scoreTerm(row.hwN, q);
      const b = !s && row.enN.includes(q) ? 20 : 0;
      if (s > best || (b && b > best)) {
        best = Math.max(s, b);
        side = 'en';
        bodyHit = b > 0 && s === 0;
      }
    }
    if (direction !== 'en') {
      const s = scoreTerm(row.termN, q);
      const b = !s && row.viN.includes(q) ? 20 : 0;
      const candidate = Math.max(s, b);
      if (candidate > best) {
        best = candidate;
        side = 'vi';
        bodyHit = b > 0 && s === 0;
      }
    }
    if (side) {
      out.push({ entry: row.e, score: best, side, snippet: bodyHit ? makeSnippet(row.e, side) : '' });
    }
  }
  out.sort((a, b) => b.score - a.score || a.entry.hw.localeCompare(b.entry.hw, 'en'));
  return out.slice(0, limit);
}

function makeSnippet(entry, side) {
  const text = stripTags(side === 'vi' ? entry.vi : entry.en);
  return text.length > 150 ? `${text.slice(0, 150)}…` : text;
}

/** Alphabet browse for the current direction ('both' browses English headwords). */
export function browseByLetter(index, letter, direction = 'en', limit = 2000) {
  const l = normalizeText(letter);
  if (!l) return [];
  const useVi = direction === 'vi';
  const rows = index.filter((row) => (useVi ? row.termN : row.hwN).startsWith(l));
  rows.sort((a, b) =>
    useVi ? a.termN.localeCompare(b.termN, 'vi') : a.hwN.localeCompare(b.hwN, 'en'),
  );
  return rows.slice(0, limit).map((row) => row.e);
}

/** Count entries per letter for the letter bar (key: normalized headword/term). */
export function letterCounts(index, direction = 'en') {
  const useVi = direction === 'vi';
  const counts = {};
  for (const row of index) {
    const key = useVi ? row.termN : row.hwN;
    const ch = key.charAt(0).toUpperCase();
    if (ch >= 'A' && ch <= 'Z') counts[ch] = (counts[ch] || 0) + 1;
  }
  return counts;
}

/**
 * Highlight the normalized query inside the original text (diacritics-aware),
 * returning escaped HTML with <mark>. Falls back to plain escaped text.
 */
export function highlight(text, query) {
  const q = normalizeText(query);
  const src = text || '';
  if (!q) return escapeHtml(src);
  // Map each normalized char back to its source index.
  const normChars = [];
  const srcIdx = [];
  for (let i = 0; i < src.length; i++) {
    const n = normalizeText(src[i]);
    if (!n) {
      if (normChars.length && normChars[normChars.length - 1] !== ' ') {
        normChars.push(' ');
        srcIdx.push(i);
      }
      continue;
    }
    for (const ch of n) {
      normChars.push(ch);
      srcIdx.push(i);
    }
  }
  const at = normChars.join('').indexOf(q);
  if (at === -1) return escapeHtml(src);
  const from = srcIdx[at];
  const to = srcIdx[at + q.length - 1] + 1;
  return escapeHtml(src.slice(0, from)) + '<mark>' + escapeHtml(src.slice(from, to)) + '</mark>' + escapeHtml(src.slice(to));
}

export function escapeHtml(s) {
  return (s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
