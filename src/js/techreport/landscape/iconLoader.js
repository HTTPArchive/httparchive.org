import { Constants } from '../utils/constants.js';

const MAX_CONCURRENT = 20;

/**
 * Viewport-prioritized, concurrency-capped icon loader with in-memory cache.
 * Uses cdn.httparchive.org/v1/static/icons/<icon> with crossOrigin="anonymous".
 */
export class IconLoader {
  constructor(onBatchLoaded) {
    this.onBatchLoaded = onBatchLoaded;
    this.cache = new Map(); // icon -> { status: 'loading' | 'loaded' | 'failed', img?: HTMLImageElement }
    this.queue = [];
    this.queuedSet = new Set();
    this.activeCount = 0;
    this._notifyTimer = null;
  }

  getImage(iconName) {
    if (!iconName) return null;
    const entry = this.cache.get(iconName);
    return entry?.status === 'loaded' ? entry.img : null;
  }

  preloadTop(nodes, count = 150) {
    const slice = nodes.slice(0, count);
    for (const n of slice) {
      this._enqueue(n.icon);
    }
    this._pump();
  }

  requestVisible(nodes, viewport, viewW, viewH) {
    const bounds = viewport.getVisibleWorldBounds(viewW, viewH, 120);
    const minWorldR = 9.5 / viewport.scale;

    const candidates = [];
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (!n.icon) continue;
      if (n.r < minWorldR) continue;
      if (
        n.x + n.r < bounds.minX ||
        n.x - n.r > bounds.maxX ||
        n.y + n.r < bounds.minY ||
        n.y - n.r > bounds.maxY
      ) {
        continue;
      }
      const existing = this.cache.get(n.icon);
      if (!existing && !this.queuedSet.has(n.icon)) {
        candidates.push(n);
      }
    }

    // Prioritize larger nodes first
    candidates.sort((a, b) => b.r - a.r);
    for (const n of candidates) {
      this._enqueue(n.icon);
    }
    this._pump();
  }

  _enqueue(iconName) {
    if (!iconName) return;
    if (this.cache.has(iconName) || this.queuedSet.has(iconName)) return;
    this.queuedSet.add(iconName);
    this.queue.push(iconName);
  }

  _pump() {
    while (this.activeCount < MAX_CONCURRENT && this.queue.length > 0) {
      const iconName = this.queue.shift();
      this.queuedSet.delete(iconName);
      if (this.cache.has(iconName)) continue;

      this.cache.set(iconName, { status: 'loading' });
      this.activeCount++;

      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';

      const finish = (status) => {
        this.activeCount--;
        this.cache.set(iconName, status === 'loaded' ? { status, img } : { status });
        if (status === 'loaded') {
          this._scheduleNotify();
        }
        this._pump();
      };

      img.onload = () => finish('loaded');
      img.onerror = () => finish('failed');
      img.src = `${Constants.apiBase}/static/icons/${encodeURIComponent(iconName)}`;
    }
  }

  _scheduleNotify() {
    if (this._notifyTimer !== null) return;
    this._notifyTimer = requestAnimationFrame(() => {
      this._notifyTimer = null;
      this.onBatchLoaded?.();
    });
  }
}
