const MIN_ORIGINS = 1000;
const WORLD_WIDTH = 4000;
const WORLD_HEIGHT = 2100;
const PAD_LEFT = 200;
const PAD_RIGHT = 120;
const PAD_TOP = 150;
const PAD_BOTTOM = 140;
const R_MIN = 8;
const R_MAX = 54;
const CIRCLE_GAP = 3.5;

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

export const GROUP_SHORT_LABELS = {
  'Web development': 'Web dev',
  Communication: 'Comms',
};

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

export const METRICS = {
  cwv: { id: 'cwv', label: 'CWV', axisLabel: 'Mobile Good CWV %' },
  lcp: { id: 'lcp', label: 'LCP', axisLabel: 'Mobile Good LCP %' },
  inp: { id: 'inp', label: 'INP', axisLabel: 'Mobile Good INP %' },
  cls: { id: 'cls', label: 'CLS', axisLabel: 'Mobile Good CLS %' },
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

/**
 * Computes deterministic non-overlapping 2D positions for the active metric:
 * X = Good metric % (0..100), Y = log10(origins) (largest at top).
 */
export function computeMetricPositions(nodes, metricKey = 'cwv') {
  const rand = mulberry32(421337);
  const maxOrigins = Math.max(...nodes.map((n) => n.origins), MIN_ORIGINS);
  const minLog = Math.log10(MIN_ORIGINS);
  const maxLog = Math.log10(maxOrigins);
  const logSpan = maxLog - minLog || 1;

  const usableWidth = WORLD_WIDTH - PAD_LEFT - PAD_RIGHT;
  const usableHeight = WORLD_HEIGHT - PAD_TOP - PAD_BOTTOM;

  const pts = nodes.map((n) => {
    const rawPct = n[metricKey];
    const pct =
      rawPct !== null && rawPct !== undefined && !Number.isNaN(Number(rawPct))
        ? Math.max(0, Math.min(100, Number(rawPct)))
        : 50;
    const norm = Math.max(0, Math.min(1, (Math.log10(n.origins) - minLog) / logSpan));
    const xTarget = PAD_LEFT + (pct / 100) * usableWidth;
    const yTarget = PAD_TOP + (1 - norm) * usableHeight;
    return {
      r: n.r,
      xTarget,
      yTarget,
      x: xTarget + (rand() - 0.5) * 20,
      y: yTarget + (rand() - 0.5) * 20,
    };
  });

  const CELL = 120;
  function resolveCollisions(strength) {
    const grid = new Map();
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const cx = Math.floor(p.x / CELL);
      const cy = Math.floor(p.y / CELL);
      const key = `${cx},${cy}`;
      let bucket = grid.get(key);
      if (!bucket) {
        bucket = [];
        grid.set(key, bucket);
      }
      bucket.push(i);
    }

    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const cx = Math.floor(a.x / CELL);
      const cy = Math.floor(a.y / CELL);

      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const bucket = grid.get(`${cx + dx},${cy + dy}`);
          if (!bucket) continue;
          for (const j of bucket) {
            if (j <= i) continue;
            const b = pts[j];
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

  const minY = PAD_TOP * 0.72;
  const maxY = WORLD_HEIGHT - PAD_BOTTOM * 0.72;
  function clampBounds(p) {
    p.x = Math.max(PAD_LEFT + p.r, Math.min(WORLD_WIDTH - PAD_RIGHT - p.r, p.x));
    p.y = Math.max(minY + p.r, Math.min(maxY - p.r, p.y));
  }

  for (let iter = 0; iter < 220; iter++) {
    for (const p of pts) {
      p.x += (p.xTarget - p.x) * 0.22;
      p.y += (p.yTarget - p.y) * 0.12;
    }
    resolveCollisions(0.85);
    for (const p of pts) clampBounds(p);
  }

  for (let iter = 0; iter < 120; iter++) {
    for (const p of pts) {
      p.x += (p.xTarget - p.x) * 0.04;
      p.y += (p.yTarget - p.y) * 0.02;
    }
    resolveCollisions(1.0);
    for (const p of pts) clampBounds(p);
  }

  return pts.map((p) => ({ x: p.x, y: p.y }));
}

/**
 * Merges GCS `tech_report_landscape.json` rows with Tech Report `/v1/technologies` metadata
 * and computes deterministic 2D CWV × Adoption coordinates.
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

  const maxOrigins = Math.max(...sortedRows.map((r) => Number(r.origins) || MIN_ORIGINS), MIN_ORIGINS);
  const minLog = Math.log10(MIN_ORIGINS);
  const maxLog = Math.log10(maxOrigins);
  const logSpan = maxLog - minLog || 1;

  const nodes = sortedRows.map((row, index) => {
    const apiMeta = techMetaByName.get(row.technology) || {};
    const origins = Number(row.origins);
    const norm = Math.max(0, Math.min(1, (Math.log10(origins) - minLog) / logSpan));
    const r = R_MIN + (R_MAX - R_MIN) * Math.pow(norm, 1.15);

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
      origins,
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
      r,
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

  const initialPositions = computeMetricPositions(nodes, 'cwv');
  for (let i = 0; i < nodes.length; i++) {
    nodes[i].x = initialPositions[i].x;
    nodes[i].y = initialPositions[i].y;
  }

  const usableWidth = WORLD_WIDTH - PAD_LEFT - PAD_RIGHT;
  const usableHeight = WORLD_HEIGHT - PAD_TOP - PAD_BOTTOM;

  const metricTicks = [0, 20, 40, 60, 80, 100].map((v) => ({
    value: v,
    label: `${v}%`,
    x: Math.round(PAD_LEFT + (v / 100) * usableWidth),
  }));

  const contourLevels = [10_000_000, 1_000_000, 100_000, 10_000, 1_000].filter(
    (v) => v <= maxOrigins * 1.15
  );
  const contours = contourLevels.map((val) => {
    const norm = Math.max(0, Math.min(1, (Math.log10(val) - minLog) / logSpan));
    return {
      origins: val,
      label: val >= 1_000_000 ? `${val / 1_000_000}M` : `${val / 1_000}K`,
      y: Math.round(PAD_TOP + (1 - norm) * usableHeight),
    };
  });

  const groupCounts = new Map();
  const groupMatchCounts = new Map();
  for (const g of GROUP_ORDER) {
    groupCounts.set(g, 0);
    groupMatchCounts.set(g, 0);
  }
  for (const n of nodes) {
    groupCounts.set(n.group, (groupCounts.get(n.group) || 0) + 1);
    for (const g of n.groups || [n.group]) {
      groupMatchCounts.set(g, (groupMatchCounts.get(g) || 0) + 1);
    }
  }

  const groups = GROUP_ORDER.filter((g) => (groupCounts.get(g) || 0) > 0).map((g) => ({
    id: g,
    name: g,
    shortName: GROUP_SHORT_LABELS[g] || g,
    color: GROUP_COLORS[g] || GROUP_COLORS.Other,
    count: groupCounts.get(g),
    matchCount: groupMatchCounts.get(g) || groupCounts.get(g),
  }));

  return {
    meta: {
      date: sortedRows[0]?.date || null,
      minOrigins: MIN_ORIGINS,
      maxOrigins,
      totalNodes: nodes.length,
      totalEdges: edges.length,
      worldWidth: WORLD_WIDTH,
      worldHeight: WORLD_HEIGHT,
      plotBounds: {
        left: PAD_LEFT,
        right: WORLD_WIDTH - PAD_RIGHT,
        top: Math.round(PAD_TOP * 0.6),
        bottom: Math.round(WORLD_HEIGHT - PAD_BOTTOM * 0.6),
      },
      metricTicks,
      contours,
      groups,
    },
    initialPositions,
    nodes,
    edges,
  };
}
