<template>
  <!-- Compact bottom-left floating install button -->
  <div v-if="showInstallBtn" class="pwa-install-wrap" role="region" aria-label="Cài đặt ứng dụng từ điển">
    <button
      type="button"
      class="pwa-install-btn"
      :title="canNativeInstall ? 'Bấm để cài app 1 chạm' : 'Xem hướng dẫn cài đặt app'"
      @click="onInstallClick"
    >
      <span class="pwa-install-arrow" aria-hidden="true">⬇</span>
      <span>Cài app</span>
    </button>
    <button
      type="button"
      class="pwa-dismiss-btn"
      title="Ẩn trong 7 ngày"
      aria-label="Ẩn nút cài đặt 7 ngày"
      @click="dismissForWeek"
    >
      ×
    </button>
  </div>

  <!-- Service Worker update notification toast -->
  <div v-if="updateAvailable" class="pwa-update-toast" role="status" aria-live="polite">
    <span class="pwa-update-text">Đã có bản từ điển mới</span>
    <button type="button" class="pwa-update-reload" @click="applyUpdate">Tải lại</button>
    <button
      type="button"
      class="pwa-update-close"
      aria-label="Đóng thông báo cập nhật"
      @click="updateAvailable = false"
    >
      ×
    </button>
  </div>

  <!-- Install instructions bottom sheet (iOS Safari / fallback browsers) -->
  <Teleport to="body">
    <div v-if="showGuide" class="pwa-sheet-backdrop" @click.self="showGuide = false">
      <div class="pwa-sheet" role="dialog" aria-modal="true" aria-label="Hướng dẫn cài đặt ứng dụng">
        <div class="pwa-sheet-header">
          <h3>{{ isIos ? 'Cài App trên iPhone / iPad' : 'Cài App tra từ điển offline' }}</h3>
          <button type="button" class="pwa-sheet-x" aria-label="Đóng" @click="showGuide = false">
            ×
          </button>
        </div>

        <ol v-if="isIos" class="pwa-guide-steps">
          <li>
            Chạm nút <strong>Chia sẻ</strong> (biểu tượng hình vuông có mũi tên lên) trên thanh công cụ
            <strong>Safari</strong>.
          </li>
          <li>
            Cuộn xuống và chọn <strong>Thêm vào MH chính</strong> (<em>Add to Home Screen</em>).
          </li>
          <li>
            Chạm <strong>Thêm</strong> ở góc trên bên phải để hoàn tất.
          </li>
        </ol>

        <ol v-else class="pwa-guide-steps">
          <li>
            Mở biểu tượng <strong>Cài đặt (⤓ / ⋮)</strong> ở góc phải thanh địa chỉ Chrome/Edge, hoặc mở menu
            trình duyệt (<strong>⋮</strong>).
          </li>
          <li>
            Chọn <strong>Cài đặt ứng dụng</strong> (<em>Install Oxford Public Health Dict</em>) hoặc
            <strong>Thêm vào màn hình chính</strong> (<em>Add to Home Screen</em>).
          </li>
          <li>
            Xác nhận <strong>Cài đặt</strong> để mở từ điển toàn màn hình và tra cứu offline.
          </li>
        </ol>

        <p v-if="!isIos && !isSecureCtx" class="pwa-guide-note">
          Lưu ý: Cài đặt 1 chạm chỉ hoạt động qua <strong>HTTPS</strong> hoặc <code>localhost</code>.
        </p>

        <button type="button" class="pwa-sheet-done" @click="showGuide = false">Đã hiểu</button>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from 'vue';

const DISMISS_UNTIL_KEY = 'oxford-ph-dict-pwa-dismiss-until';
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

type PwaWindow = Window & {
  __pwaDeferredPrompt?: BeforeInstallPromptEvent | null;
  MSStream?: unknown;
};

const showInstallBtn = ref(false);
const showGuide = ref(false);
const updateAvailable = ref(false);
const isIos = ref(false);
const isSecureCtx = ref(true);
const canNativeInstall = ref(false);

// IMPORTANT: Keep native Event and ServiceWorker references outside Vue ref()
// so Vue's Proxy never wraps them (which would cause "Illegal invocation" on .prompt() / .postMessage()).
let deferredPrompt: BeforeInstallPromptEvent | null = null;
let waitingWorker: ServiceWorker | null = null;
let reloading = false;

function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isDismissed(): boolean {
  try {
    const raw = window.localStorage.getItem(DISMISS_UNTIL_KEY);
    if (!raw) return false;
    const until = Number(raw);
    return Number.isFinite(until) && Date.now() < until;
  } catch {
    return false;
  }
}

function dismissForWeek() {
  showInstallBtn.value = false;
  try {
    window.localStorage.setItem(DISMISS_UNTIL_KEY, String(Date.now() + SEVEN_DAYS_MS));
  } catch {
    /* ignore storage errors */
  }
}

function capturePrompt(ev: BeforeInstallPromptEvent | null | undefined) {
  if (!ev) return;
  deferredPrompt = ev;
  canNativeInstall.value = true;
  if (!isStandalone() && !isDismissed()) {
    showInstallBtn.value = true;
  }
}

function onBeforeInstallPrompt(e: Event) {
  e.preventDefault();
  const ev = e as BeforeInstallPromptEvent;
  (window as PwaWindow).__pwaDeferredPrompt = ev;
  capturePrompt(ev);
}

function onEarlyPromptReady() {
  capturePrompt((window as PwaWindow).__pwaDeferredPrompt);
}

function onAppInstalled() {
  showInstallBtn.value = false;
  showGuide.value = false;
  canNativeInstall.value = false;
  deferredPrompt = null;
  (window as PwaWindow).__pwaDeferredPrompt = null;
}

async function onInstallClick() {
  const promptEvent = deferredPrompt || (window as PwaWindow).__pwaDeferredPrompt || null;
  if (promptEvent) {
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice.outcome === 'accepted') {
        showInstallBtn.value = false;
      }
      deferredPrompt = null;
      (window as PwaWindow).__pwaDeferredPrompt = null;
      canNativeInstall.value = false;
      return;
    } catch {
      deferredPrompt = null;
      (window as PwaWindow).__pwaDeferredPrompt = null;
      canNativeInstall.value = false;
    }
  }
  showGuide.value = true;
}

function applyUpdate() {
  if (waitingWorker) {
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
  } else {
    window.location.reload();
  }
}

function watchRegistration(reg: ServiceWorkerRegistration) {
  if (reg.waiting && navigator.serviceWorker.controller) {
    waitingWorker = reg.waiting;
    updateAvailable.value = true;
  }

  reg.addEventListener('updatefound', () => {
    const installing = reg.installing;
    if (!installing) return;
    installing.addEventListener('statechange', () => {
      if (installing.state === 'installed' && navigator.serviceWorker.controller) {
        waitingWorker = reg.waiting || installing;
        updateAvailable.value = true;
      }
    });
  });
}

function onControllerChange() {
  if (reloading) return;
  reloading = true;
  window.location.reload();
}

onMounted(() => {
  if (typeof window === 'undefined') return;

  const win = window as PwaWindow;
  isSecureCtx.value = window.isSecureContext !== false;
  isIos.value = /iphone|ipad|ipod/i.test(window.navigator.userAgent) && !win.MSStream;

  window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
  window.addEventListener('pwa-prompt-ready', onEarlyPromptReady);
  window.addEventListener('appinstalled', onAppInstalled);
  window.addEventListener('pwa-app-installed', onAppInstalled);

  // Pick up beforeinstallprompt if it already fired before Vue mounted
  if (win.__pwaDeferredPrompt) {
    capturePrompt(win.__pwaDeferredPrompt);
  }

  if (!isStandalone() && !isDismissed()) {
    showInstallBtn.value = true;
  }

  // Register Service Worker in production builds and monitor updates
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => watchRegistration(reg))
      .catch(() => undefined);
  }
});

onBeforeUnmount(() => {
  if (typeof window === 'undefined') return;
  window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
  window.removeEventListener('pwa-prompt-ready', onEarlyPromptReady);
  window.removeEventListener('appinstalled', onAppInstalled);
  window.removeEventListener('pwa-app-installed', onAppInstalled);
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
  }
});
</script>

<style scoped>
.pwa-install-wrap {
  position: fixed;
  left: 14px;
  bottom: calc(14px + env(safe-area-inset-bottom, 0px));
  z-index: 60;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 4px 4px 4px 6px;
  border-radius: 999px;
  background: var(--vp-c-brand-1);
  color: #ffffff;
  box-shadow: 0 8px 24px rgba(0, 102, 204, 0.36);
  animation: pwa-fade-up 0.22s ease;
}

@keyframes pwa-fade-up {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.pwa-install-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: none;
  background: transparent;
  color: #ffffff;
  font-size: 13px;
  font-weight: 700;
  line-height: 1;
  padding: 6px 8px;
  cursor: pointer;
  white-space: nowrap;
}

.pwa-install-arrow {
  font-size: 13px;
  line-height: 1;
}

.pwa-dismiss-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: none;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.18);
  color: #ffffff;
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.pwa-dismiss-btn:hover {
  background: rgba(255, 255, 255, 0.32);
}

/* Update toast */
.pwa-update-toast {
  position: fixed;
  right: 14px;
  bottom: calc(14px + env(safe-area-inset-bottom, 0px));
  z-index: 65;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 9px 12px 9px 14px;
  border-radius: 12px;
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
  border: 1px solid var(--vp-c-brand-1);
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.22);
  font-size: 13px;
  font-weight: 600;
}

.pwa-update-reload {
  border: none;
  border-radius: 8px;
  padding: 5px 10px;
  background: var(--vp-c-brand-1);
  color: #ffffff;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
}

.pwa-update-close {
  border: none;
  background: transparent;
  color: var(--vp-c-text-2);
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
  padding: 2px 4px;
}

/* Guide bottom sheet */
.pwa-sheet-backdrop {
  position: fixed;
  inset: 0;
  z-index: 200;
  background: rgba(15, 23, 42, 0.55);
  backdrop-filter: blur(3px);
  display: flex;
  align-items: flex-end;
  justify-content: center;
  padding: 16px;
}

.pwa-sheet {
  width: min(440px, 100%);
  margin-bottom: env(safe-area-inset-bottom, 0px);
  border-radius: 16px;
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
  border: 1px solid var(--vp-c-divider);
  padding: 18px 20px 20px;
  box-shadow: 0 20px 52px rgba(0, 0, 0, 0.32);
}

.pwa-sheet-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.pwa-sheet-header h3 {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
}

.pwa-sheet-x {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-soft);
  color: var(--vp-c-text-1);
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
}

.pwa-guide-steps {
  margin: 0 0 14px;
  padding-left: 20px;
  font-size: 14px;
  line-height: 1.65;
  color: var(--vp-c-text-2);
}

.pwa-guide-steps li + li {
  margin-top: 6px;
}

.pwa-guide-steps strong {
  color: var(--vp-c-text-1);
}

.pwa-guide-note {
  margin: 0 0 14px;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--vp-c-bg-soft);
  border: 1px solid var(--vp-c-divider);
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--vp-c-text-2);
}

.pwa-sheet-done {
  width: 100%;
  padding: 10px 14px;
  border: none;
  border-radius: 10px;
  background: var(--vp-c-brand-1);
  color: #ffffff;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
}

@media (min-width: 960px) {
  .pwa-sheet-backdrop {
    align-items: center;
  }

  .pwa-sheet {
    margin-bottom: 0;
  }
}
</style>
