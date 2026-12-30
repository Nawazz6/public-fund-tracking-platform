import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import { dismissToast, getToasts } from '@/lib/toast';

// Node 26 exposes an experimental `localStorage` global that is undefined without
// --localstorage-file and shadows jsdom's. Provide a deterministic in-memory Storage.
function createMemoryStorage(): Storage {
  let store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => {
      store = new Map();
    },
    getItem: (key) => store.get(key) ?? null,
    key: (index) => Array.from(store.keys())[index] ?? null,
    removeItem: (key) => {
      store.delete(key);
    },
    setItem: (key, value) => {
      store.set(key, String(value));
    },
  };
}

Object.defineProperty(globalThis, 'localStorage', { value: createMemoryStorage(), configurable: true });
Object.defineProperty(window, 'localStorage', { value: globalThis.localStorage, configurable: true });
Object.defineProperty(globalThis, 'sessionStorage', { value: createMemoryStorage(), configurable: true });
Object.defineProperty(window, 'sessionStorage', { value: globalThis.sessionStorage, configurable: true });

afterEach(() => {
  cleanup();
  getToasts().forEach((toast) => dismissToast(toast.id));
  localStorage.clear();
  sessionStorage.clear();
  document.documentElement.classList.remove('dark');
});

const noop = () => {};

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: noop,
    removeEventListener: noop,
    addListener: noop,
    removeListener: noop,
    dispatchEvent: () => false,
  }),
});

if (typeof HTMLElement !== 'undefined') {
  if (!HTMLElement.prototype.hasPointerCapture) {
    HTMLElement.prototype.hasPointerCapture = () => false;
  }
  if (!HTMLElement.prototype.releasePointerCapture) {
    HTMLElement.prototype.releasePointerCapture = noop;
  }
  if (!HTMLElement.prototype.scrollIntoView) {
    HTMLElement.prototype.scrollIntoView = noop;
  }
}

// jsdom has no pointer events, and without a position the pop-ups of a bar throw when left
window.PointerEvent ??= class extends MouseEvent {
  readonly pointerType = 'mouse';
} as unknown as typeof PointerEvent;

// jsdom has no layout, so charts only need the observer to exist
globalThis.ResizeObserver ??= class {
  observe = noop;
  unobserve = noop;
  disconnect = noop;
};
