<template>
  <div class="dict-search">
    <div class="dict-sticky">
      <div class="dict-controls">
        <input
          ref="inputEl"
          v-model="query"
          type="search"
          class="dict-input"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          :placeholder="t.searchPh"
          :aria-label="t.searchPh"
          @keydown="onKeydown"
        />
        <button v-if="query" type="button" class="dict-clear" :title="t.clear" @click="clearQuery">×</button>
      </div>

      <div v-if="!loading && !loadError" class="dict-letters" role="group" :aria-label="t.browse">
        <button
          v-for="letter in letters"
          :key="letter"
          type="button"
          class="dict-letter"
          :class="{ active: browseLetter === letter }"
          :disabled="!counts[letter]"
          :title="counts[letter] ? `${letter} · ${counts[letter]}` : letter"
          @click="pickLetter(letter)"
        >
          {{ letter }}
        </button>
      </div>
    </div>

    <div class="dict-status">
      <span class="dict-direction">{{ directionLabel }}</span>
      <span class="dict-count-line">{{ statusText }}</span>
    </div>

    <div v-if="loadError" class="dict-load-error">
      <p>{{ t.loadError }}</p>
      <button type="button" class="dict-retry" @click="loadData">{{ t.retry }}</button>
    </div>

    <div v-else class="dict-main">
      <div class="dict-results-wrap">
      <div ref="resultsEl" class="dict-results" role="listbox" :aria-label="t.resultsLabel" @scroll="updateScrollHint">
        <button
          v-for="(hit, i) in hits"
          :key="hit.entry.id"
          ref="hitEls"
          type="button"
          role="option"
          class="dict-hit"
          :class="{ selected: hit.entry.id === selectedId, active: i === activeIdx }"
          :aria-selected="hit.entry.id === selectedId"
          @click="select(hit.entry)"
          @mouseenter="activeIdx = i"
        >
          <span class="dict-hit-top">
            <span class="dict-hit-primary" v-html="primaryHtml(hit)"></span>
          </span>
          <span v-if="secondaryOf(hit)" class="dict-hit-secondary">{{ secondaryOf(hit) }}</span>
          <span v-if="hit.snippet" class="dict-hit-snippet">{{ hit.snippet }}</span>
        </button>
        <div v-if="!loading && !hits.length" class="dict-empty">{{ emptyText }}</div>
      </div>
      <button
        v-if="showMoreHint"
        type="button"
        class="dict-more-hint"
        @click="scrollResultsDown"
      >
        <span aria-hidden="true">▼</span> {{ t.moreBelow }}
      </button>
      </div>

      <div ref="detailEl" class="dict-detail">
        <Parallel v-if="selected" compact>
          <template #en>
            <div class="dict-entry" @click="onEntryClick" v-html="selected.en"></div>
          </template>
          <template #vi>
            <div class="dict-entry" @click="onEntryClick" v-html="selected.vi"></div>
          </template>
        </Parallel>
        <div v-else class="dict-empty">{{ t.pickHint }}</div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';
import { withBase } from 'vitepress';
import Parallel from './Parallel.vue';
import { useBilingualMode } from '../composables/useBilingualMode';
import {
  LETTERS,
  buildIndex,
  search,
  browseByLetter,
  letterCounts,
  highlight,
  escapeHtml,
} from '../lib/dictSearch.mjs';

interface DictEntry {
  id: string;
  hw: string;
  viTerm: string;
  en: string;
  vi: string;
}

interface Hit {
  entry: DictEntry;
  score: number;
  side: 'en' | 'vi';
  snippet: string;
}

type SearchRow = { e: DictEntry; hwN: string; termN: string; enN: string; viN: string };

const STR = {
  vi: {
    searchPh: 'Gõ từ cần tra… (không dấu vẫn được)',
    clear: 'Xóa ô tìm kiếm',
    browse: 'Duyệt theo chữ cái',
    resultsLabel: 'Danh sách kết quả',
    moreBelow: 'Cuộn xuống để xem thêm',
    pickHint: 'Chọn một mục từ trong danh sách để xem nghĩa đầy đủ.',
    idle: 'Gõ từ cần tra ở trên, hoặc chọn một chữ cái để duyệt toàn bộ từ điển.',
    noResults: 'Không tìm thấy mục từ nào khớp.',
    noLetter: 'Không có mục từ nào bắt đầu bằng chữ này.',
    loading: 'Đang tải dữ liệu từ điển…',
    loadError: 'Không tải được dữ liệu từ điển. Kiểm tra mạng rồi thử lại.',
    retry: 'Thử lại',
    results: (n: number) => `${n} kết quả`,
    entries: (n: number) => `${n.toLocaleString('vi-VN')} mục từ`,
    dirVi: 'Đang tra Việt → Anh',
    dirEn: 'Đang tra Anh → Việt',
  },
  en: {
    searchPh: 'Type a word… (diacritics optional)',
    clear: 'Clear search',
    browse: 'Browse alphabetically',
    resultsLabel: 'Result list',
    moreBelow: 'Scroll down for more',
    pickHint: 'Pick an entry from the list to see the full definition.',
    idle: 'Type a word above, or pick a letter to browse the whole dictionary.',
    noResults: 'No matching entries found.',
    noLetter: 'No entries start with this letter.',
    loading: 'Loading dictionary data…',
    loadError: 'Could not load dictionary data. Check your connection and retry.',
    retry: 'Retry',
    results: (n: number) => `${n} result${n === 1 ? '' : 's'}`,
    entries: (n: number) => `${n.toLocaleString('en-US')} entries`,
    dirVi: 'Searching Vietnamese → English',
    dirEn: 'Searching English → Vietnamese',
  },
};

const { mode } = useBilingualMode();
const lang = computed(() => (mode.value === 'en' ? 'en' : 'vi'));
const t = computed(() => STR[lang.value]);

const letters = LETTERS;
const query = ref('');
const browseLetter = ref<string | null>(null);
const hits = ref<Hit[]>([]);
const selectedId = ref<string | null>(null);
const activeIdx = ref(-1);
const loading = ref(true);
const loadError = ref(false);
const totalEntries = ref(0);

const inputEl = ref<HTMLInputElement | null>(null);
const detailEl = ref<HTMLElement | null>(null);
const resultsEl = ref<HTMLElement | null>(null);
const hitEls = ref<HTMLElement[]>([]);
const showMoreHint = ref(false);

let index: SearchRow[] = [];
let byId = new Map<string, DictEntry>();
let debounceTimer = 0;

const selected = computed(() => (selectedId.value ? byId.get(selectedId.value) || null : null));

const directionLabel = computed(() => {
  const s = t.value;
  if (mode.value === 'vi') return s.dirVi;
  return s.dirEn;
});

const counts = computed(() => letterCounts(index, mode.value));

const statusText = computed(() => {
  if (loading.value) return t.value.loading;
  if (query.value.trim()) return t.value.results(hits.value.length);
  if (browseLetter.value) return `${browseLetter.value} · ${t.value.results(hits.value.length)}`;
  return t.value.entries(totalEntries.value);
});

const emptyText = computed(() => {
  if (loading.value) return t.value.loading;
  if (query.value.trim()) return t.value.noResults;
  if (browseLetter.value) return t.value.noLetter;
  return t.value.idle;
});

function primaryOf(hit: Hit): string {
  if (mode.value === 'vi') return hit.entry.viTerm || hit.entry.hw;
  return hit.entry.hw;
}

function secondaryOf(hit: Hit): string {
  if (mode.value === 'vi') return hit.entry.viTerm ? hit.entry.hw : '';
  return hit.entry.viTerm;
}

function primaryHtml(hit: Hit): string {
  const text = primaryOf(hit);
  return query.value.trim() ? highlight(text, query.value) : escapeHtml(text);
}

function updateScrollHint() {
  const el = resultsEl.value;
  if (!el) {
    showMoreHint.value = false;
    return;
  }
  showMoreHint.value = el.scrollHeight - el.scrollTop - el.clientHeight > 24;
}

function scrollResultsDown() {
  const el = resultsEl.value;
  if (!el) return;
  el.scrollBy({ top: Math.max(120, el.clientHeight * 0.8), behavior: 'smooth' });
}

function runSearch() {
  activeIdx.value = -1;
  const q = query.value.trim();
  if (q) {
    hits.value = search(index, q, mode.value, 40) as Hit[];
  } else if (browseLetter.value) {
    const side = mode.value;
    hits.value = browseByLetter(index, browseLetter.value, mode.value).map((entry) => ({
      entry: entry as DictEntry,
      score: 0,
      side,
      snippet: '',
    }));
  } else {
    hits.value = [];
  }
  void nextTick(updateScrollHint);
}

function scheduleSearch() {
  window.clearTimeout(debounceTimer);
  debounceTimer = window.setTimeout(runSearch, 120);
}

function syncUrl() {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams();
  if (query.value.trim()) params.set('q', query.value.trim());
  if (!query.value.trim() && browseLetter.value) params.set('l', browseLetter.value);
  if (selectedId.value) params.set('id', selectedId.value);
  const qs = params.toString();
  window.history.replaceState(null, '', qs ? `${window.location.pathname}?${qs}` : window.location.pathname);
}

function select(entry: DictEntry) {
  selectedId.value = entry.id;
  syncUrl();
  // Both panes scroll locally: a new pick rewinds the reading pane, the list stays put.
  requestAnimationFrame(() => {
    detailEl.value?.scrollTo({ top: 0 });
  });
}

function openById(id: string) {
  const entry = byId.get(id);
  if (!entry) return;
  if (!query.value.trim() && !browseLetter.value) {
    query.value = mode.value === 'vi' ? entry.viTerm || entry.hw : entry.hw;
    runSearch();
  }
  select(entry);
}

function onEntryClick(e: MouseEvent) {
  const target = e.target as HTMLElement | null;
  const link = target?.closest?.('a.dict-xref') as HTMLAnchorElement | null;
  if (!link) return;
  e.preventDefault();
  const id = link.dataset.xrefId;
  if (id) openById(id);
}

function pickLetter(letter: string) {
  if (browseLetter.value === letter) {
    browseLetter.value = null;
  } else {
    browseLetter.value = letter;
    query.value = '';
  }
  runSearch();
  syncUrl();
}

function clearQuery() {
  query.value = '';
  browseLetter.value = null;
  runSearch();
  syncUrl();
  inputEl.value?.focus();
}

function scrollActiveIntoView() {
  requestAnimationFrame(() => {
    hitEls.value[activeIdx.value]?.scrollIntoView({ block: 'nearest' });
  });
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter') {
    if (hits.value.length) select(hits.value[Math.max(0, activeIdx.value)].entry);
  } else if (e.key === 'ArrowDown') {
    e.preventDefault();
    if (!hits.value.length) return;
    activeIdx.value = Math.min(hits.value.length - 1, activeIdx.value + 1);
    scrollActiveIntoView();
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    if (!hits.value.length) return;
    activeIdx.value = Math.max(0, activeIdx.value - 1);
    scrollActiveIntoView();
  } else if (e.key === 'Escape') {
    clearQuery();
  }
}

async function loadData() {
  loading.value = true;
  loadError.value = false;
  try {
    const res = await fetch(withBase('/data/entries.json'));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const payload = await res.json();
    const entries = payload.entries as DictEntry[];
    byId = new Map(entries.map((e) => [e.id, e]));
    index = buildIndex(entries) as SearchRow[];
    totalEntries.value = entries.length;
    restoreFromUrl();
    runSearch();
  } catch {
    loadError.value = true;
  } finally {
    loading.value = false;
  }
}

function restoreFromUrl() {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search);
  const q = params.get('q') || '';
  const l = (params.get('l') || '').toUpperCase();
  const id = params.get('id') || '';
  if (q) {
    query.value = q;
  } else if (l && /^[A-Z]$/.test(l)) {
    browseLetter.value = l;
  }
  if (id && byId.has(id)) {
    selectedId.value = id;
    if (!q && !browseLetter.value) {
      const entry = byId.get(id)!;
      query.value = mode.value === 'vi' ? entry.viTerm || entry.hw : entry.hw;
    }
  }
}

watch(query, () => {
  if (query.value.trim()) browseLetter.value = null;
  scheduleSearch();
  syncUrl();
});

watch(mode, () => {
  runSearch();
});

onMounted(() => {
  loadData();
  window.addEventListener('resize', updateScrollHint);
});

onBeforeUnmount(() => {
  window.removeEventListener('resize', updateScrollHint);
});
</script>

<style scoped>
.dict-search {
  max-width: 100%;
  min-width: 0;
}

.dict-controls {
  position: relative;
  margin: 0 0 8px;
}

.dict-input {
  width: 100%;
  box-sizing: border-box;
  font-size: 16px;
  line-height: 1.4;
  padding: 11px 40px 11px 14px;
  border-radius: 10px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
  outline: none;
  transition: border-color 0.15s ease;
}

.dict-input:focus {
  border-color: var(--vp-c-brand-1);
}

.dict-clear {
  position: absolute;
  top: 50%;
  right: 8px;
  transform: translateY(-50%);
  width: 26px;
  height: 26px;
  border: none;
  border-radius: 50%;
  background: var(--vp-c-bg-soft);
  color: var(--vp-c-text-2);
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
}

.dict-clear:hover {
  color: var(--vp-c-text-1);
  background: var(--vp-c-bg-mute);
}

.dict-status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 0 0 10px;
  font-size: 12.5px;
  color: var(--vp-c-text-3);
}

.dict-direction {
  font-weight: 700;
  color: var(--vp-c-brand-1);
}

.dict-letters {
  display: flex;
  flex-wrap: nowrap;
  gap: 4px;
  margin: 0 0 14px;
  overflow-x: auto;
  overflow-y: hidden;
  padding-bottom: 2px;
  scrollbar-width: thin;
  scrollbar-color: var(--vp-c-brand-1) transparent;
  overscroll-behavior-x: contain;
}

.dict-letter {
  min-width: 30px;
  flex: 0 0 auto;
  padding: 4px 6px;
  font-size: 12.5px;
  font-weight: 700;
  text-align: center;
  border-radius: 7px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-soft);
  color: var(--vp-c-text-2);
  cursor: pointer;
  transition: background-color 0.12s ease, color 0.12s ease;
}

.dict-letter:hover:not(:disabled):not(.active) {
  color: var(--vp-c-text-1);
  border-color: var(--vp-c-text-3);
}

.dict-letter.active {
  background: var(--vp-c-brand-1);
  border-color: var(--vp-c-brand-1);
  color: #ffffff;
}

.dict-letter:disabled {
  opacity: 0.35;
  cursor: default;
}

.dict-load-error {
  text-align: center;
  padding: 28px 16px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 10px;
  background: var(--vp-c-bg-soft);
  color: var(--vp-c-text-2);
}

.dict-retry {
  margin-top: 8px;
  padding: 7px 18px;
  border-radius: 8px;
  border: 1px solid var(--vp-c-brand-1);
  background: var(--vp-c-brand-1);
  color: #ffffff;
  font-weight: 700;
  cursor: pointer;
}

.dict-main {
  display: grid;
  grid-template-columns: minmax(0, 460px) minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}

.dict-results {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 56vh;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: var(--vp-c-brand-1) transparent;
  padding-right: 2px;
}

.dict-hit {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 1px;
  text-align: left;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid transparent;
  background: transparent;
  cursor: pointer;
}

.dict-hit:hover,
.dict-hit.active {
  background: var(--vp-c-bg-soft);
}

.dict-hit.selected {
  background: var(--vp-c-brand-soft);
  border-color: var(--vp-c-brand-1);
}

.dict-hit-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.dict-hit-primary {
  font-weight: 700;
  font-size: 14.5px;
  color: var(--vp-c-text-1);
  overflow-wrap: break-word;
}

.dict-hit-primary :deep(mark) {
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
  border-radius: 3px;
  padding: 0 1px;
}

.dict-hit-secondary {
  font-size: 12.5px;
  color: var(--vp-c-text-2);
  overflow-wrap: break-word;
}

.dict-hit-snippet {
  font-size: 12px;
  color: var(--vp-c-text-3);
  overflow-wrap: break-word;
}

.dict-detail {
  min-width: 0;
  scroll-margin-top: calc(var(--book-nav-offset, 64px) + 12px);
  max-height: calc(100dvh - var(--book-nav-offset, 64px) - 210px);
  min-height: 240px;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: var(--vp-c-brand-1) transparent;
}

.dict-detail :deep(.parallel-block) {
  margin-top: 0;
}

.dict-empty {
  padding: 26px 16px;
  text-align: center;
  font-size: 13.5px;
  color: var(--vp-c-text-3);
  border: 1px dashed var(--vp-c-divider);
  border-radius: 10px;
}

/* Thin styled scrollbars so users can spot scrollable panes (mobile browsers
 * still auto-hide them when idle — the peeked row + hint pill are the visible
 * affordance there). */
.dict-results::-webkit-scrollbar,
.dict-detail::-webkit-scrollbar,
.dict-letters::-webkit-scrollbar {
  width: 8px;
  height: 6px;
}

.dict-results::-webkit-scrollbar-thumb,
.dict-detail::-webkit-scrollbar-thumb,
.dict-letters::-webkit-scrollbar-thumb {
  background: var(--vp-c-brand-1);
  border-radius: 4px;
}

.dict-results::-webkit-scrollbar-track,
.dict-detail::-webkit-scrollbar-track,
.dict-letters::-webkit-scrollbar-track {
  background: transparent;
}

.dict-results-wrap {
  position: relative;
  min-width: 0;
  min-height: 0;
}

.dict-more-hint {
  position: absolute;
  left: 50%;
  bottom: 8px;
  transform: translateX(-50%);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 12px;
  border-radius: 999px;
  border: 1px solid var(--vp-c-brand-1);
  background: var(--vp-c-brand-1);
  color: #ffffff;
  font-size: 12px;
  font-weight: 700;
  line-height: 1.4;
  white-space: nowrap;
  cursor: pointer;
  box-shadow: 0 6px 16px rgba(0, 102, 204, 0.35);
  z-index: 2;
}

@media (max-width: 900px) {
  /* App shell: the lookup view owns exactly one viewport height; the search
   * strip + status take what they need and the two panes split the rest,
   * each scrolling locally (NAVIGATION_RULE.md). */
  .dict-search {
    display: flex;
    flex-direction: column;
    height: calc(100dvh - var(--book-nav-offset) - 24px - env(safe-area-inset-bottom, 0px));
    min-height: 0;
  }

  .dict-sticky,
  .dict-status {
    flex: 0 0 auto;
  }

  .dict-letters {
    flex-wrap: wrap;
    overflow-x: visible;
    overflow-y: auto;
    /* ~2 rows + a peek of the third so users can tell the strip scrolls */
    max-height: 78px;
    overscroll-behavior-y: contain;
  }

  .dict-main {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .dict-results-wrap {
    flex: 0 1 auto;
    min-height: 0;
    max-height: 38%;
    display: flex;
    flex-direction: column;
  }

  .dict-results {
    flex: 1 1 auto;
    min-height: 0;
    max-height: none;
  }

  .dict-detail {
    flex: 1 1 auto;
    min-height: 0;
    max-height: none;
    overflow-y: auto;
  }
}

/*
 * Pinned dictionary nav strip (search + A–Z letters) on ALL screen sizes,
 * following NAVIGATION_RULE.md layering: sticky under .VPNav at the same
 * top offset and z-index the rule reserves for the chapter strip (25).
 */
.dict-sticky {
  position: sticky;
  top: calc(var(--vp-nav-height) + env(safe-area-inset-top, 0px));
  z-index: 25;
  background-color: var(--vp-c-bg);
  border-bottom: 1px solid var(--vp-c-divider);
  padding: 8px 0 10px;
}

.dict-letters {
  margin-bottom: 0;
}
</style>
