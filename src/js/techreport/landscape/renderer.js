/**
 * HiDPI 2D Canvas renderer for the HTTP Archive Technology Landscape.
 * Renders adoption contour lines, category group columns, hover-only Bézier dependency arcs,
 * and uniform circular medallions with semantic zoom (LOD).
 */
import { CWV_TIER_MAP } from './layout.js';
const SHORT_GROUP_LABELS = {
  'Web development': 'Web dev',
  Communication: 'Comms',
  Security: 'Sec.',
  Utilities: 'Util.',
  Privacy: 'Priv.',
  Analytics: 'Analyt.',
  Marketing: 'Mktg',
};

function getThemePalette() {
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  return isDark
    ? {
        bg: '#141517',
        contourLine: 'rgba(191, 225, 231, 0.09)',
        contourText: 'rgba(191, 225, 231, 0.55)',
        bandDivider: 'rgba(255, 255, 255, 0.04)',
        bandLabel: 'rgba(226, 232, 240, 0.45)',
        linkImplies: 'rgba(148, 163, 184, 0.22)',
        linkRequires: 'rgba(148, 163, 184, 0.22)',
        linkHighlightImplies: '#38bdf8',
        linkHighlightRequires: '#f59e0b',
        medallionBg: '#ffffff',
        labelBg: 'rgba(17, 17, 17, 0.86)',
        labelText: '#f1f5f9',
        hoverGlow: '#bfe1e7',
      }
    : {
        bg: '#f7f9fa',
        contourLine: 'rgba(28, 71, 80, 0.08)',
        contourText: 'rgba(28, 71, 80, 0.52)',
        bandDivider: 'rgba(28, 71, 80, 0.05)',
        bandLabel: 'rgba(30, 30, 30, 0.42)',
        linkImplies: 'rgba(58, 92, 99, 0.16)',
        linkRequires: 'rgba(100, 116, 139, 0.16)',
        linkHighlightImplies: '#0284c7',
        linkHighlightRequires: '#d97706',
        medallionBg: '#ffffff',
        labelBg: 'rgba(255, 255, 255, 0.9)',
        labelText: '#1e293b',
        hoverGlow: '#1c818d',
      };
}

function getMonogram(name) {
  const words = String(name || '?').trim().split(/[\s.\-_]+/).filter(Boolean);
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  return String(name || '?').slice(0, 2).toUpperCase();
}

export class LandscapeRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.viewW = 0;
    this.viewH = 0;
    this.dpr = 1;
  }

  resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewW = Math.max(1, Math.floor(rect.width));
    this.viewH = Math.max(1, Math.floor(rect.height));
    this.canvas.width = Math.floor(this.viewW * this.dpr);
    this.canvas.height = Math.floor(this.viewH * this.dpr);
    this.canvas.style.width = `${this.viewW}px`;
    this.canvas.style.height = `${this.viewH}px`;
  }

  render(state) {
    const {
      meta,
      nodes,
      edges,
      nodeById,
      viewport,
      iconLoader,
      activeGroup,
      activeCwvTier,
      colorMode,
      hoveredNode,
      selectedNode,
      neighborSet,
      showImplies,
      showRequires,
      hoverOnlyLinks,
      groupColorMap,
    } = state;

    const ctx = this.ctx;
    const palette = getThemePalette();
    const scale = viewport.scale;
    const focusNode = selectedNode || hoveredNode;
    const hasFocus = Boolean(focusNode);

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Background
    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    // Apply camera transform
    ctx.translate(viewport.x, viewport.y);
    ctx.scale(scale, scale);

    const bounds = viewport.getVisibleWorldBounds(this.viewW, this.viewH, 160);

    // 1. Category group subtle vertical dividers & labels
    if (meta.groups) {
      ctx.lineWidth = 1 / scale;
      ctx.strokeStyle = palette.bandDivider;
      ctx.font = `600 ${Math.max(9.5 / scale, 18)}px "Open Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';

      for (let i = 0; i < meta.groups.length; i++) {
        const g = meta.groups[i];
        if (i > 0) {
          ctx.beginPath();
          ctx.moveTo(g.xStart - 12, 40);
          ctx.lineTo(g.xStart - 12, meta.worldHeight - 40);
          ctx.stroke();
        }
        const bandWidthWorld = g.xEnd - g.xStart;
        const maxW = bandWidthWorld - 6 / scale;
        let labelText = g.name.toUpperCase();
        if (ctx.measureText(labelText).width > maxW && SHORT_GROUP_LABELS[g.name]) {
          labelText = SHORT_GROUP_LABELS[g.name].toUpperCase();
        }
        while (labelText.length > 3 && ctx.measureText(labelText).width > maxW) {
          labelText = `${labelText.slice(0, -2)}.`;
        }
        if (ctx.measureText(labelText).width <= maxW) {
          ctx.fillStyle = activeGroup && activeGroup !== g.id ? palette.bandDivider : palette.bandLabel;
          ctx.fillText(labelText, g.xCenter, 46);
        }
      }
    }

    // 2. Horizontal adoption contour lines (largest at top) with dedicated left gutter
    if (meta.contours) {
      ctx.lineWidth = 1 / scale;
      ctx.setLineDash([6 / scale, 6 / scale]);
      ctx.font = `600 ${Math.max(9.5 / scale, 18)}px "Open Sans", sans-serif`;
      ctx.textAlign = 'left';

      ctx.textBaseline = 'top';
      ctx.fillStyle = palette.bandLabel;
      ctx.fillText('ORIGINS', 48, 46);

      ctx.textBaseline = 'middle';
      for (const c of meta.contours) {
        ctx.strokeStyle = palette.contourLine;
        ctx.beginPath();
        ctx.moveTo(200, c.y);
        ctx.lineTo(meta.worldWidth - 60, c.y);
        ctx.stroke();

        ctx.fillStyle = palette.contourText;
        ctx.fillText(`${c.label}+`, 48, c.y);
      }
      ctx.setLineDash([]);
    }

    // 3. Thin links for `implies` and `requires`
    if (showImplies || showRequires) {
      const drawEdgeList = (onlyHighlighted) => {
        for (let i = 0; i < edges.length; i++) {
          const e = edges[i];
          if (e.type === 'implies' && !showImplies) continue;
          if (e.type === 'requires' && !showRequires) continue;

          const sNode = nodeById.get(e.s);
          const tNode = nodeById.get(e.t);
          if (!sNode || !tNode) continue;

          if (
            activeGroup &&
            !sNode.groups?.includes(activeGroup) &&
            !tNode.groups?.includes(activeGroup)
          ) {
            continue;
          }

          const isHighlighted = hasFocus && (e.s === focusNode.id || e.t === focusNode.id);
          if (onlyHighlighted !== isHighlighted) continue;
          if (!isHighlighted && hoverOnlyLinks) continue;

          // Viewport culling for edges
          const minEx = Math.min(sNode.x, tNode.x);
          const maxEx = Math.max(sNode.x, tNode.x);
          const minEy = Math.min(sNode.y, tNode.y);
          const maxEy = Math.max(sNode.y, tNode.y);
          if (
            maxEx < bounds.minX ||
            minEx > bounds.maxX ||
            maxEy < bounds.minY ||
            minEy > bounds.maxY
          ) {
            continue;
          }

          const dx = tNode.x - sNode.x;
          const dy = tNode.y - sNode.y;
          const dist = Math.hypot(dx, dy) || 1;

          // Offset start/end to circle perimeter when highlighted
          const sx = sNode.x + (dx / dist) * sNode.r;
          const sy = sNode.y + (dy / dist) * sNode.r;
          const tx = tNode.x - (dx / dist) * (tNode.r + (isHighlighted ? 5 / scale : 0));
          const ty = tNode.y - (dy / dist) * (tNode.r + (isHighlighted ? 5 / scale : 0));

          // Gentle perpendicular curve
          const mx = (sx + tx) * 0.5 - dy * 0.12;
          const my = (sy + ty) * 0.5 + dx * 0.12;

          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.quadraticCurveTo(mx, my, tx, ty);

          if (e.type === 'requires') {
            ctx.setLineDash([4 / scale, 4 / scale]);
          } else {
            ctx.setLineDash([]);
          }

          if (isHighlighted) {
            ctx.globalAlpha = 0.92;
            ctx.lineWidth = 1.85 / scale;
            ctx.strokeStyle =
              e.type === 'implies' ? palette.linkHighlightImplies : palette.linkHighlightRequires;
            ctx.stroke();

            // Draw small arrowhead at target
            const angle = Math.atan2(ty - my, tx - mx);
            const arrowLen = Math.min(9 / scale, Math.max(4 / scale, tNode.r * 0.35));
            ctx.setLineDash([]);
            ctx.fillStyle = ctx.strokeStyle;
            ctx.beginPath();
            ctx.moveTo(tx, ty);
            ctx.lineTo(
              tx - arrowLen * Math.cos(angle - Math.PI / 7),
              ty - arrowLen * Math.sin(angle - Math.PI / 7)
            );
            ctx.lineTo(
              tx - arrowLen * Math.cos(angle + Math.PI / 7),
              ty - arrowLen * Math.sin(angle + Math.PI / 7)
            );
            ctx.closePath();
            ctx.fill();
          } else {
            ctx.globalAlpha = hasFocus ? 0.04 : 1;
            ctx.lineWidth = 0.75 / scale;
            ctx.strokeStyle =
              e.type === 'implies' ? palette.linkImplies : palette.linkRequires;
            ctx.stroke();
          }
        }
      };

      drawEdgeList(false);
      if (hasFocus) {
        drawEdgeList(true);
      }
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }

    // 4. Nodes (Uniform circular medallions)
    const labelNodes = [];
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (
        n.x + n.r < bounds.minX ||
        n.x - n.r > bounds.maxX ||
        n.y + n.r < bounds.minY ||
        n.y - n.r > bounds.maxY
      ) {
        continue;
      }

      const isFocus = focusNode && n.id === focusNode.id;
      const isNeighbor = hasFocus && neighborSet.has(n.id);
      const matchesActiveGroup = !activeGroup || (n.groups ? n.groups.includes(activeGroup) : n.group === activeGroup);
      const matchesCwvTier = !activeCwvTier || n.cwvTier === activeCwvTier;
      const isDimmedByFilter = (activeGroup && !matchesActiveGroup) || (activeCwvTier && !matchesCwvTier);
      const isSecondaryGroupMatch = activeGroup && matchesActiveGroup && n.group !== activeGroup;
      const isDimmedByFocus = hasFocus && !isFocus && !isNeighbor;

      const alpha = isDimmedByFilter ? 0.1 : isDimmedByFocus ? 0.16 : 1;
      ctx.globalAlpha = alpha;

      const screenR = n.r * scale;
      const color =
        colorMode === 'cwv'
          ? CWV_TIER_MAP.get(n.cwvTier)?.color || '#64748b'
          : groupColorMap.get(n.group) || '#64748b';

      // Secondary-group accent halo when highlighting across columns
      if (isSecondaryGroupMatch && !isFocus) {
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r + 3 / scale, 0, Math.PI * 2);
        ctx.strokeStyle = groupColorMap.get(activeGroup) || palette.hoverGlow;
        ctx.lineWidth = 2 / scale;
        ctx.stroke();
      }

      // Focus glow ring
      if (isFocus) {
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r + 4 / scale, 0, Math.PI * 2);
        ctx.strokeStyle = palette.hoverGlow;
        ctx.lineWidth = 2.5 / scale;
        ctx.stroke();
      }

      if (screenR < 10) {
        // Ultra-fast LOD dot when zoomed far out
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
      } else {
        // Uniform circular medallion: bold colored outer ring + crisp white inner disk
        const ringW = Math.max(2.6 / scale, n.r * 0.2);
        const innerR = Math.max(1, n.r - ringW * 0.5);

        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
        ctx.fillStyle = palette.medallionBg;
        ctx.fill();

        ctx.lineWidth = ringW;
        ctx.strokeStyle = color;
        ctx.stroke();

        // Draw normalized logo inside inscribed safe square, or always fall back to monogram
        const img = iconLoader.getImage(n.icon);
        if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
          const safeBox = innerR * 1.28;
          const aspect = img.naturalWidth / img.naturalHeight;
          let drawW = safeBox;
          let drawH = safeBox;
          if (aspect > 1) {
            drawH = safeBox / aspect;
          } else if (aspect < 1) {
            drawW = safeBox * aspect;
          }

          ctx.save();
          ctx.beginPath();
          ctx.arc(n.x, n.y, Math.max(1, innerR - ringW * 0.5), 0, Math.PI * 2);
          ctx.clip();
          ctx.drawImage(img, n.x - drawW / 2, n.y - drawH / 2, drawW, drawH);
          ctx.restore();
        } else {
          // Crisp fallback monogram
          ctx.fillStyle = color;
          ctx.font = `700 ${Math.max(8, n.r * 0.54)}px "Open Sans", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(getMonogram(n.name), n.x, n.y + n.r * 0.04);
        }
      }

      if (isFocus || isNeighbor) {
        labelNodes.push({ node: n, isFocus });
      }
    }

    // 5. Crisp non-overlapping labels for focused node and its 1-hop neighbors
    ctx.globalAlpha = 1;
    const fontSize = 11.5 / scale;
    ctx.font = `600 ${fontSize}px "Open Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    labelNodes.sort((a, b) => {
      if (a.isFocus !== b.isFocus) return a.isFocus ? -1 : 1;
      return b.node.origins - a.node.origins;
    });

    const placedBoxes = [];
    const padX = 5 / scale;
    const padY = 2 / scale;
    const gap = 3 / scale;

    for (let i = 0; i < labelNodes.length; i++) {
      const { node: n, isFocus } = labelNodes[i];
      const text = n.name.length > 22 ? `${n.name.slice(0, 21)}…` : n.name;
      const ly = n.y + n.r + 4 / scale;
      const metrics = ctx.measureText(text);
      const boxW = metrics.width + padX * 2;
      const boxH = fontSize + padY * 2;
      const left = n.x - boxW / 2;
      const top = ly - padY;
      const right = left + boxW;
      const bottom = top + boxH;

      if (!isFocus) {
        let collides = false;
        for (let j = 0; j < placedBoxes.length; j++) {
          const b = placedBoxes[j];
          if (left < b.right + gap && right + gap > b.left && top < b.bottom + gap && bottom + gap > b.top) {
            collides = true;
            break;
          }
        }
        if (collides) continue;
      }

      placedBoxes.push({ left, top, right, bottom });

      ctx.fillStyle = palette.labelBg;
      ctx.beginPath();
      if (ctx.roundRect) {
        ctx.roundRect(left, top, boxW, boxH, 4 / scale);
      } else {
        ctx.rect(left, top, boxW, boxH);
      }
      ctx.fill();

      ctx.fillStyle = palette.labelText;
      ctx.fillText(text, n.x, ly);
    }

    ctx.restore();
  }
}
