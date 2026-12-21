/**
 * Cashier dashboard — stats and recent transactions from server (DB).
 */

import { escapeHtml } from "./registrar-student-detail.js";
import { formatPeso } from "./cashier-store.js";
import { initPaymentModal, openPaymentModal } from "./cashier-payment.js";
import { renderBarChart, renderPieChart } from "./portal-charts.js";

function renderSummaryList(elId, items) {
  const el = document.getElementById(elId);
  if (!el) return;
  if (!items || !items.length) {
    el.innerHTML = `<p class="text-muted small mb-0">No records in this category.</p>`;
    return;
  }
  el.innerHTML = `
    <ul class="list-unstyled mb-0">
      ${items
        .map(
          (p) => `
        <li class="border-bottom py-2">
          <div class="d-flex justify-content-between gap-2">
            <div>
              <strong>${escapeHtml(p.studentName)}</strong>
              <span class="text-muted small d-block">${escapeHtml(p.controlNumber)} · ${escapeHtml(p.dateTime)}</span>
            </div>
            <div class="text-end">
              <span class="text-success fw-semibold">${formatPeso(p.paidAmount)}</span>
              <span class="text-muted small d-block">of ${formatPeso(p.totalPayable)}</span>
            </div>
          </div>
        </li>
      `
        )
        .join("")}
    </ul>
  `;
}

function renderDashboard(stats) {
  const elTotal = document.getElementById("totalCollections");
  const elToday = document.getElementById("todayTransactions");
  const elActive = document.getElementById("activeStudents");
  const elWeek = document.getElementById("weeklyTotal");
  const elRecent = document.getElementById("recentTransactions");

  if (elTotal) elTotal.textContent = formatPeso(stats.totalCollections || 0);
  if (elToday) elToday.textContent = String(stats.todayTransactions ?? 0);
  if (elActive) elActive.textContent = String(stats.activeStudents ?? 0);
  if (elWeek) elWeek.textContent = formatPeso(stats.weeklyTotal || 0);

  renderBarChart({
    rootEl: document.getElementById("cashier-monthly-collections-chart"),
    data: stats.monthlyCollections || [],
    currentMonthIndex: stats.currentMonthIndex ?? 0,
    valueFormatter: (v, isTick) => (isTick ? `₱${Math.round(v).toLocaleString()}` : formatPeso(v)),
    metaLabel: "Total collected",
  });

  renderPieChart({
    wrapEl: document.getElementById("cashier-accounts-pie-chart"),
    legendEl: document.getElementById("cashier-accounts-pie-legend"),
    emptyEl: document.getElementById("cashier-accounts-pie-empty"),
    slices: stats.pieAccounts || [],
    valueFormatter: (v) => `${v} account${v === 1 ? "" : "s"}`,
    totalLabel: "of accounts",
  });

  const full = stats.fullPayments || {};
  const partial = stats.partialPayments || {};
  const setTxt = (id, v) => {
    const node = document.getElementById(id);
    if (node) node.textContent = v;
  };
  setTxt("fullPaymentCount", String(full.count ?? 0));
  setTxt("fullPaymentAmount", `${formatPeso(full.amount || 0)} collected`);
  setTxt("partialPaymentCount", String(partial.count ?? 0));
  setTxt("partialPaymentAmount", `${formatPeso(partial.amount || 0)} collected`);
  setTxt("totalRevenue", formatPeso(stats.totalRevenue ?? stats.totalCollections ?? 0));
  renderSummaryList("fullPaymentList", full.items);
  renderSummaryList("partialPaymentList", partial.items);

  const totalLabel = elTotal?.closest(".cashier-stat-card")?.querySelector(".cashier-stat-label");
  const todayLabel = elToday?.closest(".cashier-stat-card")?.querySelector(".cashier-stat-label");
  if (stats.isFiltered) {
    if (totalLabel) totalLabel.textContent = "Collections in date range";
    if (todayLabel) todayLabel.textContent = "Transactions in date range";
  } else {
    if (totalLabel) totalLabel.textContent = "Total amount collected";
    if (todayLabel) todayLabel.textContent = "Payments processed today";
  }

  const dailyTotalEl = document.getElementById("dailyTodayTotal");
  const dailyLabelEl = document.getElementById("dailyTodayLabel");
  if (dailyTotalEl) dailyTotalEl.textContent = formatPeso(stats.todayTotal || 0);
  if (dailyLabelEl) dailyLabelEl.textContent = stats.isFiltered ? "Selected day" : "Today";

  const dailyChartEl = document.getElementById("cashierDailyChart");
  if (dailyChartEl) {
    const days = stats.dailyCollections || [];
    const maxVal = Math.max(...days.map((d) => Number(d.value) || 0), 1);
    dailyChartEl.innerHTML = `
      <div class="d-flex align-items-end justify-content-between gap-2 px-1" style="height: 118px; border-bottom: 1px solid #e2e8f0;">
        ${days
          .map((d) => {
            const val = Number(d.value) || 0;
            const pct = val > 0 ? Math.max(12, Math.round((val / maxVal) * 100)) : 8;
            const bg = d.isToday ? "#0A7C3D" : "#b8dfd0";
            return `
              <div class="flex-fill d-flex flex-column align-items-center justify-content-end h-100">
                <div
                  title="${escapeHtml(d.label)} (${escapeHtml(d.date || "")}): ${escapeHtml(formatPeso(val))}"
                  style="width: 100%; max-width: 34px; height: ${pct}%; background: ${bg}; border-radius: 6px 6px 2px 2px; transition: height 0.25s ease;"
                ></div>
              </div>
            `;
          })
          .join("")}
      </div>
      <div class="d-flex align-items-center justify-content-between gap-2 px-1 pt-2">
        ${days
          .map(
            (d) =>
              `<div class="flex-fill text-center small text-muted" style="font-size: 0.75rem;">${escapeHtml(d.label)}</div>`
          )
          .join("")}
      </div>
    `;
  }

  if (!elRecent) return;

  const recent = stats.recentTransactions || [];
  if (!recent.length) {
    elRecent.innerHTML = `<p class="text-muted small mb-0 py-2">${stats.isFiltered ? "No transactions found in this date range." : "No transactions yet. Click <strong>New Payment</strong> to process one."}</p>`;
    return;
  }

  elRecent.innerHTML = recent
    .map((t, idx) => {
      const borderClass = idx < recent.length - 1 ? "border-bottom" : "";
      return `
        <div class="d-flex align-items-center justify-content-between py-2 ${borderClass}" style="gap: 0.75rem;">
          <span class="fw-semibold text-dark small text-truncate" style="flex: 1.2; min-width: 0;">${escapeHtml(t.studentName)}</span>
          <span class="text-muted small text-center" style="flex: 0.7; font-variant-numeric: tabular-nums;">${escapeHtml(t.controlNumber)}</span>
          <span class="fw-bold text-success small text-end" style="flex: 0.8; font-variant-numeric: tabular-nums;">${formatPeso(t.paidAmount)}</span>
        </div>
      `;
    })
    .join("");
}

async function fetchDashboard(startDate = "", endDate = "") {
  try {
    const params = new URLSearchParams();
    if (startDate) params.set("start_date", startDate);
    if (endDate) params.set("end_date", endDate);
    const qs = params.toString();
    const url = qs ? `/cashier/api/dashboard/?${qs}` : "/cashier/api/dashboard/";
    const res = await fetch(url, { credentials: "same-origin" });
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

export function initCashierDashboard() {
  initPaymentModal();

  document.getElementById("newPaymentBtn")?.addEventListener("click", (e) => {
    e.preventDefault();
    openPaymentModal();
  });

  const startEl = document.getElementById("cashier-start-date");
  const endEl = document.getElementById("cashier-end-date");
  const applyBtn = document.getElementById("cashier-apply-filter");
  const clearBtn = document.getElementById("cashier-clear-filter");

  let currentStart = "";
  let currentEnd = "";

  const refresh = async () => {
    const stats = await fetchDashboard(currentStart, currentEnd);
    if (stats) {
      renderDashboard(stats);
    } else {
      renderDashboard({
        totalCollections: 0,
        todayTransactions: 0,
        activeStudents: 0,
        weeklyTotal: 0,
        recentTransactions: [],
      });
    }
  };

  applyBtn?.addEventListener("click", () => {
    const start = startEl?.value || "";
    const end = endEl?.value || "";

    if (start && end && start > end) {
      window.alert("From date must be on or before To date.");
      return;
    }

    currentStart = start;
    currentEnd = end;
    refresh();
  });

  clearBtn?.addEventListener("click", () => {
    if (startEl) startEl.value = "";
    if (endEl) endEl.value = "";
    currentStart = "";
    currentEnd = "";
    refresh();
  });

  refresh();
  window.addEventListener("cashier:transaction-saved", refresh);

  document.getElementById("showPartialPaymentsBtn")?.addEventListener("click", () => {
    document.getElementById("partialPaymentDetails")?.classList.remove("hidden");
    document.getElementById("fullPaymentDetails")?.classList.add("hidden");
  });
  document.getElementById("hideFullPaymentDetailsBtn")?.addEventListener("click", () => {
    document.getElementById("fullPaymentDetails")?.classList.add("hidden");
  });
  document.getElementById("hidePartialPaymentDetailsBtn")?.addEventListener("click", () => {
    document.getElementById("partialPaymentDetails")?.classList.add("hidden");
  });
}
