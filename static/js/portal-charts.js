/**
 * Shared Bar & Pie/Donut Chart renderers for Admin, Cashier, Student, and Registrar dashboards.
 */

let tooltipEl = null;

function ensureTooltip() {
  if (tooltipEl) return tooltipEl;
  tooltipEl = document.createElement("div");
  tooltipEl.className = "registrar-chart-tooltip";
  tooltipEl.setAttribute("role", "tooltip");
  tooltipEl.hidden = true;
  document.body.appendChild(tooltipEl);
  return tooltipEl;
}

function hideTooltip() {
  if (tooltipEl) tooltipEl.hidden = true;
}

function showTooltip(event, html) {
  const tip = ensureTooltip();
  tip.innerHTML = html;
  tip.hidden = false;

  const pad = 12;
  const rect = tip.getBoundingClientRect();
  let left = event.clientX + pad;
  let top = event.clientY + pad;

  if (left + rect.width > window.innerWidth - 8) left = event.clientX - rect.width - pad;
  if (top + rect.height > window.innerHeight - 8) top = event.clientY - rect.height - pad;

  tip.style.left = `${Math.max(8, left)}px`;
  tip.style.top = `${Math.max(8, top)}px`;
}

function polar(cx, cy, r, deg) {
  const rad = ((deg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function pieSlicePath(cx, cy, r, start, end) {
  const sweep = end - start;
  if (sweep >= 359.99) {
    return [
      `M ${cx} ${cy}`,
      `L ${cx} ${cy - r}`,
      `A ${r} ${r} 0 1 1 ${cx} ${cy + r}`,
      `A ${r} ${r} 0 1 1 ${cx} ${cy - r}`,
      "Z",
    ].join(" ");
  }
  const s = polar(cx, cy, r, end);
  const e = polar(cx, cy, r, start);
  const large = sweep <= 180 ? 0 : 1;
  return `M ${cx} ${cy} L ${s.x} ${s.y} A ${r} ${r} 0 ${large} 0 ${e.x} ${e.y} Z`;
}

function niceAxisMax(dataMax) {
  if (dataMax <= 0) return 4;
  if (dataMax <= 4) return 4;
  if (dataMax <= 100) return Math.ceil(dataMax / 4) * 4;
  const mag = Math.pow(10, Math.floor(Math.log10(dataMax)));
  return Math.ceil(dataMax / mag) * mag;
}

function formatTickValue(val, valueFormatter) {
  if (typeof valueFormatter === "function") return valueFormatter(val, true);
  return String(Math.round(val));
}

export function renderBarChart({
  rootEl,
  data = [],
  currentMonthIndex = -1,
  valueFormatter = null,
  unitLabel = "items",
  metaLabel = "",
}) {
  const yAxis = rootEl?.querySelector(".registrar-chart__yaxis");
  const bars = rootEl?.querySelector(".registrar-chart__bars");
  if (!bars || !yAxis) return;

  const dataMax = Math.max(...data.map((d) => Number(d.value || 0)), 0);
  const axisMax = niceAxisMax(dataMax);
  const step = axisMax / 4;
  const ticks = [axisMax, axisMax - step, axisMax - step * 2, axisMax - step * 3, 0];

  yAxis.innerHTML = "";
  ticks.forEach((tick) => {
    const span = document.createElement("span");
    span.className = "registrar-chart__ytick";
    span.textContent = formatTickValue(tick, valueFormatter);
    yAxis.appendChild(span);
  });

  bars.innerHTML = "";
  data.forEach((item, i) => {
    const val = Number(item.value || 0);
    const col = document.createElement("div");
    col.className = "registrar-chart__col";

    const bar = document.createElement("div");
    bar.className = "registrar-chart__bar";
    if (val <= 0) bar.classList.add("registrar-chart__bar--empty");
    const heightPct = dataMax > 0 ? Math.max(4, (val / axisMax) * 100) : 4;
    bar.style.setProperty("--h", `${heightPct}%`);
    if (i === currentMonthIndex && val > 0) {
      bar.classList.add("registrar-chart__bar--current");
    }
    bar.setAttribute("tabindex", "0");

    const label = document.createElement("span");
    label.textContent = item.month || item.label || "";

    const formattedVal =
      typeof valueFormatter === "function" ? valueFormatter(val, false) : `${val} ${unitLabel}`;

    const onEnter = (e) => {
      bar.classList.add("is-hovered");
      showTooltip(
        e,
        `<strong>${item.month || item.label || ""}</strong>` +
          `<span class="registrar-chart-tooltip__value">${formattedVal}</span>` +
          (metaLabel ? `<span class="registrar-chart-tooltip__meta">${metaLabel}</span>` : "")
      );
    };
    const onLeave = () => {
      bar.classList.remove("is-hovered");
      hideTooltip();
    };

    bar.addEventListener("mouseenter", onEnter);
    bar.addEventListener("mouseleave", onLeave);
    bar.addEventListener("focus", onEnter);
    bar.addEventListener("blur", onLeave);

    col.appendChild(bar);
    col.appendChild(label);
    bars.appendChild(col);
  });
}

export function renderPieChart({
  wrapEl,
  legendEl,
  emptyEl,
  slices = [],
  valueFormatter = null,
  totalLabel = "of total",
}) {
  const svg = wrapEl?.querySelector(".registrar-pie-svg");
  if (!wrapEl || !svg) return;

  const nonZero = slices.filter((s) => Number(s.value || 0) > 0);
  if (!nonZero.length) {
    svg.innerHTML = "";
    if (legendEl) legendEl.innerHTML = "";
    emptyEl?.classList.remove("d-none");
    return;
  }

  emptyEl?.classList.add("d-none");
  const total = nonZero.reduce((n, s) => n + Number(s.value || 0), 0);
  const cx = 100;
  const cy = 100;
  const r = 88;
  let angle = 0;

  svg.innerHTML = "";
  if (legendEl) legendEl.innerHTML = "";

  const g = document.createElementNS("http://www.w3.org/2000/svg", "g");

  nonZero.forEach((slice, i) => {
    const val = Number(slice.value || 0);
    const sweep = total ? (val / total) * 360 : 0;
    if (sweep <= 0) return;

    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", pieSlicePath(cx, cy, r, angle, angle + sweep));
    path.setAttribute("fill", slice.color || "#00a859");
    path.setAttribute("class", "registrar-pie-svg__slice");
    path.setAttribute("data-pie-index", String(i));
    path.setAttribute("tabindex", "0");

    const pct = total ? Math.round((val / total) * 100) : 0;
    const formattedVal = typeof valueFormatter === "function" ? valueFormatter(val) : String(val);

    const onEnter = (e) => {
      path.classList.add("is-hovered");
      legendEl?.querySelector(`[data-pie-index="${i}"]`)?.classList.add("is-hovered");
      showTooltip(
        e,
        `<strong>${slice.label}</strong>` +
          `<span class="registrar-chart-tooltip__value">${formattedVal}</span>` +
          `<span class="registrar-chart-tooltip__meta">${pct}% ${totalLabel}</span>`
      );
    };
    const onLeave = () => {
      path.classList.remove("is-hovered");
      legendEl?.querySelector(`[data-pie-index="${i}"]`)?.classList.remove("is-hovered");
      hideTooltip();
    };

    path.addEventListener("mouseenter", onEnter);
    path.addEventListener("mouseleave", onLeave);
    path.addEventListener("focus", onEnter);
    path.addEventListener("blur", onLeave);

    g.appendChild(path);
    angle += sweep;

    const li = document.createElement("li");
    li.setAttribute("data-pie-index", String(i));
    li.innerHTML = `<span class="registrar-chart-legend__swatch" style="background:${slice.color || "#00a859"}"></span>${slice.label} (${formattedVal})`;
    li.addEventListener("mouseenter", onEnter);
    li.addEventListener("mouseleave", onLeave);
    legendEl?.appendChild(li);
  });

  svg.appendChild(g);
}

export function renderAreaLineChart({
  rootEl,
  data,
  valueFormatter = (v) => `${Math.round(v)}%`,
  metaLabel = "Stage completion",
}) {
  if (!rootEl) return;
  const list = Array.isArray(data) && data.length ? data : [];
  if (!list.length) {
    rootEl.innerHTML = '<p class="text-muted small text-center py-4 mb-0">No milestone data available yet.</p>';
    return;
  }

  const W = 680;
  const H = 220;
  const padL = 46;
  const padR = 32;
  const padT = 26;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const maxVal = 100;

  const pts = list.map((d, i) => {
    const val = Math.max(0, Math.min(100, Number(d.value) || 0));
    const x = list.length === 1 ? padL + plotW / 2 : padL + (i / (list.length - 1)) * plotW;
    const y = padT + plotH - (val / maxVal) * plotH;
    return { x, y, val, label: d.month || "" };
  });

  const buildSmoothLine = (points) => {
    if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
    let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[i];
      const p1 = points[i + 1];
      const cx = ((p0.x + p1.x) / 2).toFixed(1);
      d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
    }
    return d;
  };

  const linePath = buildSmoothLine(pts);
  const baseY = (padT + plotH).toFixed(1);
  const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${baseY} L ${pts[0].x.toFixed(1)} ${baseY} Z`;

  const gradId = `areaGrad-${Math.random().toString(36).slice(2, 8)}`;
  const ticks = [0, 25, 50, 75, 100];
  const gridHtml = ticks
    .map((t) => {
      const y = (padT + plotH - (t / maxVal) * plotH).toFixed(1);
      return `
        <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="#e2e8f0" stroke-dasharray="${t === 0 ? "0" : "4 4"}" stroke-width="1" />
        <text x="${padL - 8}" y="${Number(y) + 4}" text-anchor="end" font-size="11" fill="#64748b">${t}%</text>`;
    })
    .join("");

  const nodesHtml = pts
    .map((p, idx) => {
      const labelY = Math.max(14, p.y - 12).toFixed(1);
      return `
        <g class="portal-line-node" data-node-idx="${idx}" tabindex="0" style="cursor:pointer;">
          <text x="${p.x.toFixed(1)}" y="${labelY}" text-anchor="middle" font-size="11" font-weight="600" fill="#0f766e">${valueFormatter(p.val)}</text>
          <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="12" fill="transparent" />
          <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="5.5" fill="#ffffff" stroke="#00a859" stroke-width="3" />
          <text x="${p.x.toFixed(1)}" y="${H - 10}" text-anchor="middle" font-size="12" font-weight="500" fill="#334155">${p.label}</text>
        </g>`;
    })
    .join("");

  rootEl.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" class="w-100" style="height:auto;max-height:240px;display:block;" role="img" aria-label="Milestone completion trend">
      <defs>
        <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#00a859" stop-opacity="0.28" />
          <stop offset="100%" stop-color="#00a859" stop-opacity="0.02" />
        </linearGradient>
      </defs>
      ${gridHtml}
      <path d="${areaPath}" fill="url(#${gradId})" />
      <path d="${linePath}" fill="none" stroke="#00a859" stroke-width="3" stroke-linecap="round" />
      ${nodesHtml}
    </svg>`;

  rootEl.querySelectorAll(".portal-line-node").forEach((node) => {
    const idx = Number(node.getAttribute("data-node-idx"));
    const p = pts[idx];
    if (!p) return;
    const onEnter = (e) => {
      showTooltip(
        e,
        `<strong>${p.label}</strong>` +
          `<span class="registrar-chart-tooltip__value">${valueFormatter(p.val)}</span>` +
          `<span class="registrar-chart-tooltip__meta">${metaLabel}</span>`
      );
    };
    node.addEventListener("mouseenter", onEnter);
    node.addEventListener("mouseleave", hideTooltip);
    node.addEventListener("focus", onEnter);
    node.addEventListener("blur", hideTooltip);
  });
}
