/**
 * 2D pan/zoom camera with smooth animated transitions and viewport bounds helpers.
 */
export class Viewport {
  constructor() {
    this.x = 0; // screen offset X of world origin
    this.y = 0; // screen offset Y of world origin
    this.scale = 1;
    this.minScale = 0.12;
    this.maxScale = 4.5;
    this._animFrame = null;
  }

  fitToBounds(worldW, worldH, viewW, viewH, padding = 28) {
    if (!viewW || !viewH) return;
    this.cancelAnimation();
    const scaleX = (viewW - padding * 2) / worldW;
    const scaleY = (viewH - padding * 2) / worldH;
    const fitScale = Math.min(scaleX, scaleY);
    this.minScale = Math.min(0.12, fitScale * 0.75);
    this.scale = fitScale;
    this.x = (viewW - worldW * this.scale) / 2;
    this.y = (viewH - worldH * this.scale) / 2;
  }

  worldToScreen(wx, wy) {
    return {
      x: wx * this.scale + this.x,
      y: wy * this.scale + this.y,
    };
  }

  screenToWorld(sx, sy) {
    return {
      x: (sx - this.x) / this.scale,
      y: (sy - this.y) / this.scale,
    };
  }

  getVisibleWorldBounds(viewW, viewH, margin = 80) {
    const tl = this.screenToWorld(-margin, -margin);
    const br = this.screenToWorld(viewW + margin, viewH + margin);
    return { minX: tl.x, minY: tl.y, maxX: br.x, maxY: br.y };
  }

  zoomAt(sx, sy, factor) {
    this.cancelAnimation();
    const nextScale = Math.max(this.minScale, Math.min(this.maxScale, this.scale * factor));
    const ratio = nextScale / this.scale;
    this.x = sx - (sx - this.x) * ratio;
    this.y = sy - (sy - this.y) * ratio;
    this.scale = nextScale;
  }

  panBy(dx, dy) {
    this.cancelAnimation();
    this.x += dx;
    this.y += dy;
  }

  animateTo(wx, wy, targetScale, viewW, viewH, onTick, onDone) {
    this.cancelAnimation();
    const startX = this.x;
    const startY = this.y;
    const startScale = this.scale;
    const clampedScale = Math.max(this.minScale, Math.min(this.maxScale, targetScale));
    const endX = viewW / 2 - wx * clampedScale;
    const endY = viewH / 2 - wy * clampedScale;

    const duration = 380;
    const startTime = performance.now();

    const step = (now) => {
      const t = Math.min(1, (now - startTime) / duration);
      // Ease out cubic
      const ease = 1 - Math.pow(1 - t, 3);
      this.scale = startScale + (clampedScale - startScale) * ease;
      this.x = startX + (endX - startX) * ease;
      this.y = startY + (endY - startY) * ease;
      onTick?.();
      if (t < 1) {
        this._animFrame = requestAnimationFrame(step);
      } else {
        this._animFrame = null;
        onDone?.();
      }
    };

    this._animFrame = requestAnimationFrame(step);
  }

  cancelAnimation() {
    if (this._animFrame !== null) {
      cancelAnimationFrame(this._animFrame);
      this._animFrame = null;
    }
  }
}
