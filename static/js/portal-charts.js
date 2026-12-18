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
