const MIN_ORIGINS = 1000;
const WORLD_WIDTH = 5200;
const WORLD_HEIGHT = 2600;
const PAD_LEFT = 240;
const PAD_RIGHT = 120;
const PAD_Y = 140;
const R_MIN = 10;
const R_MAX = 46;
const CIRCLE_GAP = 4;
const MIN_BAND_WIDTH = 180;
const BAND_GAP = 24;

const GROUP_ORDER = [
  'Servers',
  'Security',
  'Web development',
  'Content',
  'Sales',
  'Marketing',
  'Analytics',
  'Media',
  'Communication',
  'Utilities',
  'Privacy',
  'Other',
];

const GROUP_COLORS = {
  Servers: '#3b82f6',
  Security: '#ef4444',
  'Web development': '#14b8a6',
  Content: '#6366f1',
  Sales: '#f59e0b',
  Marketing: '#ec4899',
  Analytics: '#8b5cf6',
  Media: '#06b6d4',
  Communication: '#10b981',
  Utilities: '#f97316',
  Privacy: '#84cc16',
  Other: '#64748b',
};

export const CWV_TIERS = [
  { id: 'good', label: 'Good CWV (≥60%)', shortLabel: '≥60%', color: '#38894f' },
  { id: 'mid', label: 'Moderate CWV (40–59%)', shortLabel: '40–59%', color: '#ba8d1e' },
  { id: 'poor', label: 'Poor CWV (<40%)', shortLabel: '<40%', color: '#c94635' },
  { id: 'unknown', label: 'No CrUX data', shortLabel: 'N/A', color: '#64748b' },
];

export const CWV_TIER_MAP = new Map(CWV_TIERS.map((t) => [t.id, t]));

export function getCwvTier(cwvPct) {
  if (cwvPct === null || cwvPct === undefined || Number.isNaN(Number(cwvPct))) {
    return 'unknown';
  }
  const val = Number(cwvPct);
  if (val >= 60) return 'good';
  if (val >= 40) return 'mid';
  return 'poor';
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function computeLayout(nodes, edges) {
  const rand = mulberry32(421337);
  const maxOrigins = Math.max(...nodes.map((n) => n.origins), MIN_ORIGINS);
  const minLog = Math.log10(MIN_ORIGINS);
  const maxLog = Math.log10(maxOrigins);
  const logSpan = maxLog - minLog || 1;

  const groupCounts = new Map();
  for (const g of GROUP_ORDER) groupCounts.set(g, 0);
  for (const n of nodes) {
    groupCounts.set(n.group, (groupCounts.get(n.group) || 0) + 1);
  }

  const activeGroups = GROUP_ORDER.filter((g) => (groupCounts.get(g) || 0) > 0);
  const weights = activeGroups.map((g) => Math.max(0.6, Math.sqrt(groupCounts.get(g))));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const totalGaps = Math.max(0, activeGroups.length - 1) * BAND_GAP;
  const usableWidth = WORLD_WIDTH - PAD_LEFT - PAD_RIGHT - totalGaps;

  const rawWidths = activeGroups.map((_, idx) => (weights[idx] / totalWeight) * usableWidth);
  const bandWidths = rawWidths.map((w) => Math.max(MIN_BAND_WIDTH, w));
  const extraWidth = bandWidths.reduce((a, b) => a + b, 0) - usableWidth;
  if (extraWidth > 0) {
    const flexibleIndices = bandWidths
      .map((w, idx) => (w > MIN_BAND_WIDTH ? idx : -1))
      .filter((idx) => idx !== -1);
    const flexTotal = flexibleIndices.reduce((sum, idx) => sum + (bandWidths[idx] - MIN_BAND_WIDTH), 0);
    if (flexTotal > 0) {
      for (const idx of flexibleIndices) {
        const share = (bandWidths[idx] - MIN_BAND_WIDTH) / flexTotal;
        bandWidths[idx] -= extraWidth * share;
      }
    }
  }

  const groupMeta = new Map();
  let cursorX = PAD_LEFT;
  activeGroups.forEach((g, idx) => {
    const bandW = bandWidths[idx];
    const xStart = cursorX;
    const xEnd = cursorX + bandW;
    const xCenter = (xStart + xEnd) / 2;
    groupMeta.set(g, {
      id: g,
      name: g,
      color: GROUP_COLORS[g] || GROUP_COLORS.Other,
      count: groupCounts.get(g),
      xStart,
      xEnd,
      xCenter,
    });
    cursorX = xEnd + BAND_GAP;
  });

  const usableHeight = WORLD_HEIGHT - PAD_Y * 2;
  for (const n of nodes) {
    const norm = Math.max(0, Math.min(1, (Math.log10(n.origins) - minLog) / logSpan));
    n.r = R_MIN + (R_MAX - R_MIN) * Math.pow(norm, 1.35);
    n.yTarget = PAD_Y + (1 - norm) * usableHeight;
    const gm = groupMeta.get(n.group);
    const bandWidth = gm.xEnd - gm.xStart;
    n.xTarget = gm.xCenter;
    n.x = gm.xCenter + (rand() - 0.5) * Math.max(10, bandWidth - n.r * 2 - 12);
    n.y = n.yTarget + (rand() - 0.5) * 30;
  }

  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const neighbors = new Map(nodes.map((n) => [n.id, []]));
  for (const e of edges) {
    neighbors.get(e.s)?.push(e.t);
    neighbors.get(e.t)?.push(e.s);
  }

  const CELL = 110;
  function resolveCollisions(strength) {
    const grid = new Map();
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const cx = Math.floor(n.x / CELL);
      const cy = Math.floor(n.y / CELL);
      const key = `${cx},${cy}`;
      let bucket = grid.get(key);
      if (!bucket) {
        bucket = [];
        grid.set(key, bucket);
      }
      bucket.push(i);
    }

    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      const cx = Math.floor(a.x / CELL);
      const cy = Math.floor(a.y / CELL);

      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const bucket = grid.get(`${cx + dx},${cy + dy}`);
          if (!bucket) continue;
          for (const j of bucket) {
            if (j <= i) continue;
            const b = nodes[j];
            let vx = b.x - a.x;
            let vy = b.y - a.y;
            const distSq = vx * vx + vy * vy;
            const minDist = a.r + b.r + CIRCLE_GAP;
            if (distSq < minDist * minDist) {
              const dist = Math.sqrt(distSq) || 0.01;
              if (distSq === 0) {
                vx = 0.5;
                vy = 0.5;
              }
              const overlap = ((minDist - dist) / dist) * 0.5 * strength;
              const ox = vx * overlap;
              const oy = vy * overlap;
              a.x -= ox;
              a.y -= oy;
              b.x += ox;
              b.y += oy;
            }
          }
        }
      }
    }
  }

  function clampBounds(n) {
    const gm = groupMeta.get(n.group);
    const minX = gm ? gm.xStart + n.r + 6 : PAD_LEFT + n.r;
    const maxX = gm ? gm.xEnd - n.r - 6 : WORLD_WIDTH - PAD_RIGHT - n.r;
    n.x = Math.max(minX, Math.min(maxX, n.x));
    n.y = Math.max(PAD_Y * 0.6 + n.r, Math.min(WORLD_HEIGHT - PAD_Y * 0.6 - n.r, n.y));
  }

  for (let iter = 0; iter < 240; iter++) {
    for (const n of nodes) {
      n.y += (n.yTarget - n.y) * 0.18;
      n.x += (n.xTarget - n.x) * 0.035;

      const nbrs = neighbors.get(n.id);
      if (nbrs && nbrs.length > 0 && nbrs.length <= 16) {
        let sumX = 0;
        let sameGroupCount = 0;
        for (const tid of nbrs) {
          const targetNode = nodeById.get(tid);
          if (targetNode && targetNode.group === n.group) {
            sumX += targetNode.x;
            sameGroupCount++;
          }
        }
        if (sameGroupCount > 0) {
          n.x += (sumX / sameGroupCount - n.x) * 0.015;
        }
      }
    }
    resolveCollisions(0.85);
    for (const n of nodes) clampBounds(n);
  }

  for (let iter = 0; iter < 140; iter++) {
    for (const n of nodes) {
      n.y += (n.yTarget - n.y) * 0.02;
    }
    resolveCollisions(1.0);
    for (const n of nodes) clampBounds(n);
  }

  const contourLevels = [10_000_000, 1_000_000, 100_000, 10_000, 1_000].filter(
    (v) => v <= maxOrigins * 1.15
  );
  const contours = contourLevels.map((val) => {
    const norm = Math.max(0, Math.min(1, (Math.log10(val) - minLog) / logSpan));
    return {
      origins: val,
      label: val >= 1_000_000 ? `${val / 1_000_000}M` : `${val / 1_000}K`,
      y: Math.round(PAD_Y + (1 - norm) * usableHeight),
    };
  });

  const groupMatchCounts = new Map();
  for (const g of GROUP_ORDER) groupMatchCounts.set(g, 0);
  for (const n of nodes) {
    for (const g of n.groups || [n.group]) {
      groupMatchCounts.set(g, (groupMatchCounts.get(g) || 0) + 1);
    }
  }

  return {
    maxOrigins,
    contours,
    groups: activeGroups.map((g) => {
      const m = groupMeta.get(g);
      return {
        id: m.id,
        name: m.name,
        color: m.color,
        count: m.count,
        matchCount: groupMatchCounts.get(g) || m.count,
        xStart: Math.round(m.xStart),
        xEnd: Math.round(m.xEnd),
        xCenter: Math.round(m.xCenter),
      };
    }),
  };
}

/**
 * Merges GCS `tech_report_landscape.json` rows with Tech Report `/v1/technologies` metadata
 * and computes deterministic centered-beeswarm coordinates.
 */
export function buildLandscapeData(landscapeRows, techApiRows) {
  const techMetaByName = new Map();
  if (Array.isArray(techApiRows)) {
    for (const row of techApiRows) {
      if (row?.technology) {
        techMetaByName.set(row.technology, row);
      }
    }
  }

  const sortedRows = [...landscapeRows].sort(
    (a, b) => Number(b.origins) - Number(a.origins) || String(a.technology).localeCompare(String(b.technology))
  );

  const nodes = sortedRows.map((row, index) => {
    const apiMeta = techMetaByName.get(row.technology) || {};
    const group = GROUP_COLORS[row.group] ? row.group : 'Other';
    const rawGroups = Array.isArray(row.groups) ? row.groups : [group];
    const mappedGroups = [];
    for (const g of [group, ...rawGroups]) {
      const normalized = GROUP_COLORS[g] ? g : 'Other';
      if (!mappedGroups.includes(normalized)) {
        mappedGroups.push(normalized);
      }
    }
    const categories = apiMeta.category
      ? String(apiMeta.category).split(',').map((c) => c.trim()).filter(Boolean)
      : [];
    const cwv = row.cwv !== null && row.cwv !== undefined ? Number(row.cwv) : null;
    const lcp = row.lcp !== null && row.lcp !== undefined ? Number(row.lcp) : null;
    const inp = row.inp !== null && row.inp !== undefined ? Number(row.inp) : null;
    const cls = row.cls !== null && row.cls !== undefined ? Number(row.cls) : null;

    return {
      id: row.technology,
      name: row.technology,
      origins: Number(row.origins),
      rank: index + 1,
      momPct: row.mom_pct !== null && row.mom_pct !== undefined ? Number(row.mom_pct) : null,
      cwv,
      lcp,
      inp,
      cls,
      cwvTier: getCwvTier(cwv),
      group,
      groups: mappedGroups,
      categories,
      icon: apiMeta.icon || '',
      desc: apiMeta.description || '',
      _implies: Array.isArray(row.implies) ? row.implies : [],
      _requires: Array.isArray(row.requires) ? row.requires : [],
      x: 0,
      y: 0,
      r: R_MIN,
    };
  });

  const activeSet = new Set(nodes.map((n) => n.id));
  const edgeSet = new Set();
  const edges = [];

  for (const n of nodes) {
    for (const target of n._implies) {
      if (target && target !== n.id && activeSet.has(target)) {
        const key = `${n.id}->${target}:implies`;
        if (!edgeSet.has(key)) {
          edgeSet.add(key);
          edges.push({ s: n.id, t: target, type: 'implies' });
        }
      }
    }
    for (const target of n._requires) {
      if (target && target !== n.id && activeSet.has(target)) {
        const key = `${n.id}->${target}:requires`;
        if (!edgeSet.has(key)) {
          edgeSet.add(key);
          edges.push({ s: n.id, t: target, type: 'requires' });
        }
      }
    }
    delete n._implies;
    delete n._requires;
  }

  const layout = computeLayout(nodes, edges);

  const cwvCounts = new Map(CWV_TIERS.map((t) => [t.id, 0]));
  for (const n of nodes) {
    cwvCounts.set(n.cwvTier, (cwvCounts.get(n.cwvTier) || 0) + 1);
  }

  return {
    meta: {
      date: sortedRows[0]?.date || null,
      minOrigins: MIN_ORIGINS,
      maxOrigins: layout.maxOrigins,
      totalNodes: nodes.length,
      totalEdges: edges.length,
      worldWidth: WORLD_WIDTH,
      worldHeight: WORLD_HEIGHT,
      contours: layout.contours,
      groups: layout.groups,
      cwvTiers: CWV_TIERS.map((t) => ({ ...t, count: cwvCounts.get(t.id) || 0 })),
    },
    nodes,
    edges,
  };
}
