import { Constants } from '../utils/constants.js';

function formatOrigins(n) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function escapeHtml(str) {
  return String(str || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function escapeRegex(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

function buildDetectionRuleUrl(name) {
  const query = `repo:HTTPArchive/wappalyzer path:src/technologies/ /^  "${escapeRegex(name)}": \\{/`;
  const params = new URLSearchParams({ q: query, type: 'code' });
  return `https://github.com/search?${params.toString()}`;
}

/**
 * Floating HTML tooltip with hover preview and docked, collapsible click-to-pin inspector.
 */
export class LandscapeTooltip {
  constructor(el, { onSelectTechName, onClose }) {
    this.el = el;
    this.onSelectTechName = onSelectTechName;
    this.onClose = onClose;
    this.pinned = false;
    this.collapsed = false;
    this.currentId = null;
    this._lastArgs = null;

    this.el.addEventListener('click', (e) => {
      const closeBtn = e.target.closest('[data-tooltip-close]');
      if (closeBtn) {
        this.hide();
        this.onClose?.();
        return;
      }
      const toggleBtn = e.target.closest('[data-tooltip-toggle]');
      if (toggleBtn) {
        this.collapsed = !this.collapsed;
        if (this._lastArgs) {
          const { node, adjacency, groupColorMap, totalNodes, screenX, screenY, containerRect, pinned, metric } =
            this._lastArgs;
          this.show(node, adjacency, groupColorMap, totalNodes, screenX, screenY, containerRect, pinned, metric);
        }
        return;
      }
      const chip = e.target.closest('[data-jump-tech]');
      if (chip) {
        const name = chip.getAttribute('data-jump-tech');
        if (name) this.onSelectTechName?.(name);
      }
    });
  }

  show(node, adjacency, groupColorMap, totalNodes, screenX, screenY, containerRect, pinned = false, metric = 'cwv') {
    this.pinned = pinned;
    this._lastArgs = { node, adjacency, groupColorMap, totalNodes, screenX, screenY, containerRect, pinned, metric };
    this.el.classList.toggle('is-pinned', pinned);
    this.el.classList.toggle('is-collapsed', pinned && this.collapsed);
    this.el.style.pointerEvents = pinned ? 'auto' : 'none';

    if (
      this.currentId !== node.id ||
      this._lastPinned !== pinned ||
      this._lastCollapsed !== this.collapsed ||
      this._lastMetric !== metric
    ) {
      this.currentId = node.id;
      this._lastPinned = pinned;
      this._lastCollapsed = this.collapsed;
      this._lastMetric = metric;
      this.el.innerHTML = this._buildHtml(node, adjacency, groupColorMap, totalNodes, pinned, metric);
    }

    this.el.classList.remove('hidden');
    if (pinned) {
      // Dock pinned inspector to top-right so selected node & neighbor links stay unobstructed
      this.el.style.transform = '';
    } else {
      this.position(screenX, screenY, containerRect);
    }
  }

  position(screenX, screenY, containerRect) {
    if (this.pinned) {
      this.el.style.transform = '';
      return;
    }
    const pad = 16;
    const tipW = this.el.offsetWidth || 320;
    const tipH = this.el.offsetHeight || 220;

    let left = screenX + 18;
    let top = screenY - 24;

    if (left + tipW + pad > containerRect.width) {
      left = screenX - tipW - 18;
    }
    if (left < pad) left = pad;

    if (top + tipH + pad > containerRect.height) {
      top = containerRect.height - tipH - pad;
    }
    if (top < pad) top = pad;

    this.el.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
  }

  hide() {
    this.pinned = false;
    this.currentId = null;
    this._lastArgs = null;
    this.el.classList.add('hidden');
    this.el.classList.remove('is-pinned', 'is-collapsed');
  }

  _buildHtml(node, adjacency, groupColorMap, totalNodes, pinned, metric = 'cwv') {
    const groupColor = groupColorMap.get(node.group) || '#64748b';
    const medallionColor = groupColor;
    const nodeGroups = Array.isArray(node.groups) && node.groups.length > 0 ? node.groups : [node.group];
    const groupBadgesHtml = nodeGroups
      .map(
        (g) =>
          `<span class="tl-group-badge" style="background-color: ${escapeHtml(groupColorMap.get(g) || '#64748b')};">${escapeHtml(g)}</span>`
      )
      .join('');
    const iconUrl = node.icon
      ? `${Constants.apiBase}/static/icons/${encodeURIComponent(node.icon)}`
      : '';
    const momHtml =
      node.momPct === null || node.momPct === undefined
        ? '<span class="tl-mom-neutral">—</span>'
        : node.momPct > 0
          ? `<span class="tl-mom-up">+${node.momPct}%</span>`
          : node.momPct < 0
            ? `<span class="tl-mom-down">${node.momPct}%</span>`
            : '<span class="tl-mom-neutral">0.0%</span>';

    const toggleLabel = this.collapsed ? 'Expand' : 'Collapse';
    const headerControls = pinned
      ? `<div class="tl-header-actions">
          <button type="button" class="tl-toggle" data-tooltip-toggle aria-expanded="${!this.collapsed}">${toggleLabel}</button>
          <button type="button" class="tl-close" data-tooltip-close aria-label="Close">×</button>
        </div>`
      : '';

    const hasCwv = node.cwv !== null && node.cwv !== undefined;
    const cwvClass = node.cwvTier === 'good' || node.cwvTier === 'mid' || node.cwvTier === 'poor' ? `tl-cwv-${node.cwvTier}` : 'tl-mom-neutral';
    const cwvHtml = hasCwv ? `<strong class="${cwvClass}">${node.cwv}%</strong>` : '<span class="tl-mom-neutral">—</span>';
    const subMetrics = [
      node.lcp !== null && node.lcp !== undefined
        ? metric === 'lcp' ? `<strong>LCP ${node.lcp}%</strong>` : `LCP ${node.lcp}%`
        : null,
      node.inp !== null && node.inp !== undefined
        ? metric === 'inp' ? `<strong>INP ${node.inp}%</strong>` : `INP ${node.inp}%`
        : null,
      node.cls !== null && node.cls !== undefined
        ? metric === 'cls' ? `<strong>CLS ${node.cls}%</strong>` : `CLS ${node.cls}%`
        : null,
    ].filter(Boolean);

    const statsHtml = `
      <div class="tl-stats">
        <div><span class="tl-stat-label">Good CWV</span>${cwvHtml}</div>
        <div><span class="tl-stat-label">Origins</span><strong>${formatOrigins(node.origins)}</strong> <small>(${node.origins.toLocaleString()})</small></div>
        <div><span class="tl-stat-label">Rank</span><strong>#${node.rank}</strong> <small>/ ${totalNodes.toLocaleString()}</small></div>
        <div><span class="tl-stat-label">MoM</span>${momHtml}</div>
      </div>
      ${subMetrics.length > 0 ? `<div class="tl-cwv-breakdown">Mobile pass rate: ${subMetrics.join(' · ')}</div>` : ''}`;

    if (pinned && this.collapsed) {
      const totalLinks =
        (adjacency.implies?.length || 0) +
        (adjacency.requires?.length || 0) +
        (adjacency.impliedBy?.length || 0) +
        (adjacency.requiredBy?.length || 0);
      const cwvPart = hasCwv ? `${node.cwv}% CWV · ` : '';
      return `
        <div class="tl-header">
          <div class="tl-medallion" style="border-color: ${escapeHtml(medallionColor)};">
            ${iconUrl ? `<img src="${iconUrl}" alt="" width="24" height="24" loading="lazy" />` : `<span>${escapeHtml(node.name.slice(0, 2).toUpperCase())}</span>`}
          </div>
          <div class="tl-title-block">
            <div class="tl-title-row">
              <strong>${escapeHtml(node.name)}</strong>
              ${groupBadgesHtml}
            </div>
            <div class="tl-cats">${cwvPart}${formatOrigins(node.origins)} origins · #${node.rank} · ${totalLinks} links</div>
          </div>
          ${headerControls}
        </div>
        <div class="tl-actions tl-actions-compact">
          <a class="cta-link" href="/reports/techreport/tech?tech=${encodeURIComponent(node.name)}">Open report</a>
        </div>
      `;
    }

    const relDefs = {
      implies: 'Detecting this technology automatically implies the target is also present.',
      requires: 'This technology is only detected when the target technology is also present.',
      'implied-by': 'Technologies whose detection automatically implies this technology.',
      'required-by': 'Technologies that require this technology to be present to be detected.',
    };

    const renderChips = (label, list, kind) => {
      if (!list || list.length === 0) return '';
      const shown = pinned ? list.slice(0, 12) : list.slice(0, 5);
      const extra = list.length - shown.length;
      const items = shown
        .map((name) =>
          pinned
            ? `<button type="button" class="tl-chip tl-chip-${kind}" data-jump-tech="${escapeHtml(name)}">${escapeHtml(name)}</button>`
            : `<span class="tl-chip tl-chip-${kind}">${escapeHtml(name)}</span>`
        )
        .join('');
      const more = extra > 0 ? `<span class="tl-chip-more">+${extra}</span>` : '';
      const defTip = relDefs[kind] || '';
      return `<div class="tl-rel-row"><span class="tl-rel-label tl-has-tip" title="${escapeHtml(defTip)}" data-tip="${escapeHtml(defTip)}">${label}:</span><div class="tl-rel-chips">${items}${more}</div></div>`;
    };

    const linksHtml =
      renderChips('Implies', adjacency.implies, 'implies') +
      renderChips('Requires', adjacency.requires, 'requires') +
      renderChips('Implied by', adjacency.impliedBy, 'implied-by') +
      renderChips('Required by', adjacency.requiredBy, 'required-by');

    const ruleUrl = buildDetectionRuleUrl(node.name);
    const actionsHtml = pinned
      ? `<div class="tl-actions">
          <a class="cta-link" href="/reports/techreport/tech?tech=${encodeURIComponent(node.name)}">Open report</a>
          <a class="tl-btn-secondary" href="${ruleUrl}" target="_blank" rel="noopener noreferrer">Detection Rule</a>
        </div>`
      : '<p class="tl-hint">Click to open report or explore links</p>';

    return `
      <div class="tl-header">
        <div class="tl-medallion" style="border-color: ${escapeHtml(medallionColor)};">
          ${iconUrl ? `<img src="${iconUrl}" alt="" width="24" height="24" loading="lazy" />` : `<span>${escapeHtml(node.name.slice(0, 2).toUpperCase())}</span>`}
        </div>
        <div class="tl-title-block">
          <div class="tl-title-row">
            <strong>${escapeHtml(node.name)}</strong>
            ${groupBadgesHtml}
          </div>
          <div class="tl-cats">${escapeHtml((node.categories || []).join(' · '))}</div>
        </div>
        ${headerControls}
      </div>
      ${statsHtml}
      ${pinned ? actionsHtml : ''}
      ${node.desc ? `<p class="tl-desc">${escapeHtml(node.desc)}</p>` : ''}
      ${linksHtml ? `<div class="tl-rels">${linksHtml}</div>` : ''}
      ${!pinned ? actionsHtml : ''}
    `;
  }
}
