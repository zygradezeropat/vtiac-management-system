/**
 * Admin Dashboard — NC program cards, EGACE summary, pending counts.
 */

import { initAdminEgaceReport } from "./admin-egace-report.js";
import { renderBarChart, renderPieChart } from "./portal-charts.js";

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text ?? "";
  return div.innerHTML;
}

function loadDashboardData() {
  const el = document.getElementById("admin-dashboard-stats");
  if (!el?.textContent) return null;
  try {
    return JSON.parse(el.textContent);
  } catch {
    return null;
  }
}

function metricValueClass(value) {
  return Number(value) > 0 ? "has-value" : "no-value";
}

function renderMetric(label, icon, value) {
  const num = Number(value) || 0;
  return `
    <div class="admin-metric-item">
      <span class="admin-metric-label">
        <i class="bi ${icon}" aria-hidden="true"></i>
        ${escapeHtml(label)}
      </span>
      <span class="admin-metric-value ${metricValueClass(num)}">${num}</span>
    </div>`;
}

function renderProgramCard(program) {
  return `
    <article class="admin-program-card" data-nc-level="${escapeHtml(program.ncLevel)}">
      <div class="admin-program-card-accent" aria-hidden="true"></div>
      <div class="admin-program-card__head">
        <h3 class="admin-program-card__title">${escapeHtml(program.name)}</h3>
      </div>
      <div class="admin-program-card__body">
        <div class="admin-program-metrics">
          ${renderMetric("Enrolled", "bi-people-fill", program.enrolled)}
          ${renderMetric("Graduated", "bi-mortarboard-fill", program.graduated)}
          ${renderMetric("Assessed", "bi-clipboard-check-fill", program.assessed)}
          ${renderMetric("Certified", "bi-award-fill", program.certified)}
          ${renderMetric("Employed", "bi-briefcase-fill", program.employed)}
        </div>
      </div>
    </article>`;
}

const PENDING_CARD_STYLES = [
  { circle: "bg-success-subtle text-success", badge: "bg-success-subtle text-success", tag: "Active" },
  { circle: "bg-warning-subtle text-warning-emphasis", badge: "bg-warning-subtle text-warning-emphasis", tag: "Review" },
  { circle: "bg-primary-subtle text-primary", badge: "bg-primary-subtle text-primary", tag: "Pending" },
  { circle: "bg-info-subtle text-info-emphasis", badge: "bg-info-subtle text-info-emphasis", tag: "Queue" },
];

function renderPendingCard(item, idx = 0) {
  const count = Number(item.count) || 0;
  const style = PENDING_CARD_STYLES[idx % PENDING_CARD_STYLES.length];
  return `
    <div class="col-sm-6 col-xl-3">
      <div class="card border-0 shadow-sm rounded-4 p-3 bg-white h-100">
        <div class="d-flex align-items-center justify-content-between mb-2">
          <span class="text-xs text-uppercase fw-bold text-muted">${escapeHtml(item.label)}</span>
          <div class="${style.circle} rounded-circle p-2 d-flex align-items-center justify-content-center" style="width: 38px; height: 38px;">
            <i class="bi ${escapeHtml(item.icon)} fs-5" aria-hidden="true"></i>
          </div>
        </div>
        <div class="d-flex align-items-baseline gap-2">
          <h2 class="h3 fw-bold text-dark mb-0">${count}</h2>
          <span class="badge ${style.badge} text-2xs rounded-pill">${count > 0 ? style.tag : "Clear"}</span>
        </div>
      </div>
    </div>`;
}

function filterPrograms(programs, tab) {
  if (tab === "all") return programs;
  return programs.filter((program) => program.ncLevel === tab);
}

function renderProgramCards(programs, tab) {
  const grid = document.getElementById("programCardsGrid");
  const emptyState = document.getElementById("emptyState");
  if (!grid) return;

  const filtered = filterPrograms(programs, tab);
  grid.innerHTML = filtered.map(renderProgramCard).join("");

  if (emptyState) {
    emptyState.classList.toggle("hidden", filtered.length > 0);
  }
}

function renderPendingCounts(items) {
  const grid = document.getElementById("pendingCountsGrid");
  if (!grid) return;
  grid.innerHTML = (items || []).map(renderPendingCard).join("");
}

function initProgramTabs(programs) {
  const buttons = document.querySelectorAll(".admin-tab-button[data-tab]");
  let activeTab = "all";

  buttons.forEach((button) => {
    button.addEventListener("click", () => {
      activeTab = button.dataset.tab || "all";
      buttons.forEach((btn) => btn.classList.toggle("is-active", btn === button));
      renderProgramCards(programs, activeTab);
    });
  });
}

function initAdminDateFilter(data) {
  const startEl = document.getElementById("admin-start-date");
  const endEl = document.getElementById("admin-end-date");
  const applyBtn = document.getElementById("admin-apply-filter");
  const clearBtn = document.getElementById("admin-clear-filter");
  if (!startEl || !endEl) return;

  if (!startEl.value && data?.filterStart) startEl.value = data.filterStart;
  if (!endEl.value && data?.filterEnd) endEl.value = data.filterEnd;

  applyBtn?.addEventListener("click", () => {
    const start = startEl.value;
    const end = endEl.value;

    if (start && end && start > end) {
      window.alert("From date must be on or before To date.");
      return;
    }

    const params = new URLSearchParams();
    if (start) params.set("start_date", start);
    if (end) params.set("end_date", end);
    const qs = params.toString();
    window.location.href = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
  });

  clearBtn?.addEventListener("click", () => {
    startEl.value = "";
    endEl.value = "";
    window.location.href = window.location.pathname;
  });
}

function initAdminDashboard() {
  const data = loadDashboardData();
  if (!data) return;

  renderPendingCounts(data.pendingCounts || []);
  renderProgramCards(data.programs || [], "all");
  initAdminEgaceReport(data.egaceBatchReport || {}, {
    filterId: "egace-qualification-filter",
    tbodyId: "egaceSummaryTableBody",
    titleWrapId: "egace-qualification-title",
    titleNameId: "egace-qualification-name",
  });
  initProgramTabs(data.programs || []);
  initAdminDateFilter(data);

  renderBarChart({
    rootEl: document.getElementById("admin-accounts-bar-chart"),
    data: data.accountsByRole || [],
    unitLabel: "accounts",
    metaLabel: "Active system users",
  });

  renderPieChart({
    wrapEl: document.getElementById("admin-queue-pie-chart"),
    legendEl: document.getElementById("admin-queue-pie-legend"),
    emptyEl: document.getElementById("admin-queue-pie-empty"),
    slices: data.piePortalQueue || [],
    valueFormatter: (v) => `${v} item${v === 1 ? "" : "s"}`,
    totalLabel: "of pending actions",
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initAdminDashboard);
} else {
  initAdminDashboard();
}
