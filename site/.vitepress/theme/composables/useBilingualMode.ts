import { ref, nextTick } from 'vue';

export type BilingualMode = 'vi' | 'en';

const STORAGE_KEY = 'bilingual-book-mode';
const VALID_MODES: readonly BilingualMode[] = ['vi', 'en'];

const mode = ref<BilingualMode>('vi');
let initialized = false;

function isValidMode(v: unknown): v is BilingualMode {
  return typeof v === 'string' && (VALID_MODES as readonly string[]).includes(v);
}

function applyDomMode(next: BilingualMode) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.bilingualMode = next;
  root.classList.remove('bilingual-mode-vi', 'bilingual-mode-en', 'bilingual-mode-both');
  root.classList.add(`bilingual-mode-${next}`);
}

function getHeaderOffset(): number {
  if (typeof document === 'undefined') return 72;
  let offset = 0;
  const nav = document.querySelector<HTMLElement>('.VPNav');
  if (nav) {
    const r = nav.getBoundingClientRect();
    offset = Math.max(offset, r.bottom);
  }
  const localNav = document.querySelector<HTMLElement>('.VPLocalNav');
  if (localNav) {
    const style = window.getComputedStyle(localNav);
    if (style.display !== 'none') {
      const r = localNav.getBoundingClientRect();
      if (r.top <= offset + 2 && r.bottom > offset) {
        offset = r.bottom;
      }
    }
  }
  // Pinned dictionary nav strip (NAVIGATION_RULE.md layer 2 equivalent).
  const strip = document.querySelector<HTMLElement>('.dict-sticky');
  if (strip) {
    const style = window.getComputedStyle(strip);
    if (style.position === 'sticky' || style.position === 'fixed') {
      const r = strip.getBoundingClientRect();
      if (r.height > 0 && r.top <= offset + 2 && r.bottom > offset) {
        offset = r.bottom;
      }
    }
  }
  return offset + 12;
}

function findScrollAnchor(thresholdY: number): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const candidates = document.querySelectorAll<HTMLElement>(
    '[data-bilingual-block], figure[id], h2[id], h3[id]',
  );
  if (!candidates.length) return null;

  let bestBelow: HTMLElement | null = null;
  let bestBelowDist = Infinity;
  let bestIntersecting: HTMLElement | null = null;
  let bestIntersectingDist = Infinity;

  for (const el of candidates) {
    const rect = el.getBoundingClientRect();
    if (rect.height === 0 && rect.width === 0) continue;

    // Element straddling the top threshold line is the exact block the user is reading.
    if (rect.top <= thresholdY && rect.bottom > thresholdY) {
      const dist = Math.abs(rect.top - thresholdY);
      if (dist < bestIntersectingDist) {
        bestIntersectingDist = dist;
        bestIntersecting = el;
      }
    } else if (rect.top > thresholdY) {
      const dist = rect.top - thresholdY;
      if (dist < bestBelowDist) {
        bestBelowDist = dist;
        bestBelow = el;
      }
    }
  }

  return bestIntersecting || bestBelow;
}

export function initBilingualMode() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (isValidMode(saved)) {
      mode.value = saved;
    }
  } catch {
    /* ignore storage errors */
  }
  applyDomMode(mode.value);
}

export function useBilingualMode() {
  async function setMode(next: BilingualMode) {
    if (!isValidMode(next) || next === mode.value) return;

    const isClient = typeof window !== 'undefined' && typeof document !== 'undefined';
    const isNearTop = isClient ? window.scrollY < 40 : true;
    const thresholdY = isClient && !isNearTop ? getHeaderOffset() : 0;
    const anchor = isClient && !isNearTop ? findScrollAnchor(thresholdY) : null;
    const anchorTopBefore = anchor ? anchor.getBoundingClientRect().top : 0;

    mode.value = next;
    applyDomMode(next);

    if (isClient) {
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {
        /* ignore storage errors */
      }
    }

    if (anchor && isClient) {
      await nextTick();
      requestAnimationFrame(() => {
        if (!anchor.isConnected) return;
        const delta = anchor.getBoundingClientRect().top - anchorTopBefore;
        if (Math.abs(delta) > 1) {
          window.scrollBy({ top: delta, behavior: 'instant' as ScrollBehavior });
        }
      });
    }
  }

  return {
    mode,
    setMode,
  };
}
