/**
 * Fixed-cell spatial hash grid for O(1) circle hit-testing across thousands of nodes.
 */
export class SpatialIndex {
  constructor(cellSize = 100) {
    this.cellSize = cellSize;
    this.grid = new Map();
  }

  build(nodes) {
    this.grid.clear();
    const cs = this.cellSize;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const minX = Math.floor((n.x - n.r) / cs);
      const maxX = Math.floor((n.x + n.r) / cs);
      const minY = Math.floor((n.y - n.r) / cs);
      const maxY = Math.floor((n.y + n.r) / cs);

      for (let cx = minX; cx <= maxX; cx++) {
        for (let cy = minY; cy <= maxY; cy++) {
          const key = `${cx},${cy}`;
          let bucket = this.grid.get(key);
          if (!bucket) {
            bucket = [];
            this.grid.set(key, bucket);
          }
          bucket.push(n);
        }
      }
    }
  }

  hitTest(wx, wy, filterFn = null) {
    const cx = Math.floor(wx / this.cellSize);
    const cy = Math.floor(wy / this.cellSize);
    const bucket = this.grid.get(`${cx},${cy}`);
    if (!bucket) return null;

    let best = null;
    for (let i = bucket.length - 1; i >= 0; i--) {
      const n = bucket[i];
      if (filterFn && !filterFn(n)) continue;
      const dx = wx - n.x;
      const dy = wy - n.y;
      if (dx * dx + dy * dy <= n.r * n.r) {
        if (!best || n.r < best.r) {
          best = n;
        }
      }
    }
    return best;
  }
}
