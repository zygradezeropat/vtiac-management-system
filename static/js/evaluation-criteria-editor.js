/**
 * Shared Dynamic Evaluation Criteria Editor (Admin & Registrar).
 * Uses the top Target Program selector to scope and save criteria per program
 * (or for All Programs), with 10-per-page pagination.
 */

const PAGE_SIZE = 10;

function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getCsrfToken() {
  const input = document.querySelector("[name=csrfmiddlewaretoken]");
  if (input?.value) return input.value;
  const match = document.cookie.match(/csrftoken=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : "";
}

export function initEvaluationCriteriaEditor({ rootEl, apiUrl }) {
  if (!rootEl || !apiUrl) return;

  const tbodyEl = rootEl.querySelector("[data-eval-criteria-tbody]");
  const programBadgeEl = rootEl.querySelector("[data-eval-criteria-program-badge]");
  const programFilterEl = rootEl.querySelector("[data-eval-criteria-program-filter]");
  const searchEl = rootEl.querySelector("[data-eval-criteria-search]");
  const paginationEl = rootEl.querySelector("[data-eval-criteria-pagination]");
  const addBtn = rootEl.querySelector("[data-eval-criteria-add]");
  const resetBtn = rootEl.querySelector("[data-eval-criteria-reset]");
  const saveBtn = rootEl.querySelector("[data-eval-criteria-save]");
  const statusEl = rootEl.querySelector("[data-eval-criteria-status]");

  let criteria = [];
  let programs = [];
  let currentPage = 1;
  let busy = false;

  function showStatus(msg, variant = "muted") {
    if (!statusEl) return;
    statusEl.className = `small mb-0 text-${variant}`;
    statusEl.textContent = msg;
  }

  function currentTargetProgram() {
    return (programFilterEl?.value || "").trim();
  }

  function updateProgramBadge() {
    if (!programBadgeEl) return;
    const prog = currentTargetProgram();
    const label = prog || "All Programs (General)";
    programBadgeEl.innerHTML = `<i class="bi bi-journal-bookmark me-1"></i>${escapeHtml(label)}`;
  }

  function populateFilterDropdown() {
    if (!programFilterEl) return;
    const prev = programFilterEl.value ?? "";
    const opts = [
      `<option value="">All Programs (General)</option>`,
      ...programs.map((p) => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`),
    ];
    programFilterEl.innerHTML = opts.join("");
    if (Array.from(programFilterEl.options).some((o) => o.value === prev)) {
      programFilterEl.value = prev;
    } else {
      programFilterEl.value = "";
    }
  }

  function getFilteredEntries() {
    const targetProg = currentTargetProgram().toLowerCase();
    const query = (searchEl?.value || "").trim().toLowerCase();

    return criteria
      .map((item, globalIdx) => ({ item, globalIdx }))
      .filter(({ item }) => {
        const itemProg = (item.program_name || "").trim().toLowerCase();
        if (itemProg !== targetProg) return false;
        if (query) {
          const hay = `${item.category || ""} ${item.question || ""}`.toLowerCase();
          if (!hay.includes(query)) return false;
        }
        return true;
      });
  }

  function syncFromDom() {
    if (!tbodyEl) return;
    const targetProg = currentTargetProgram();
    const rows = Array.from(tbodyEl.querySelectorAll("tr[data-global-idx]"));
    rows.forEach((tr) => {
      const idx = Number(tr.dataset.globalIdx);
      if (Number.isNaN(idx) || !criteria[idx]) return;
      criteria[idx] = {
        ...criteria[idx],
        order: Math.max(1, Number(tr.querySelector(".eval-crit-order")?.value || idx + 1)),
        category: (tr.querySelector(".eval-crit-category")?.value || "").trim(),
        program_name: targetProg,
        question: (tr.querySelector(".eval-crit-question")?.value || "").trim(),
        is_active: Boolean(tr.querySelector(".eval-crit-active")?.checked),
      };
    });
  }

  function renderPagination(totalItems, totalPages) {
    if (!paginationEl) return;
    if (totalItems === 0) {
      paginationEl.innerHTML = "";
      return;
    }
    const start = (currentPage - 1) * PAGE_SIZE + 1;
    const end = Math.min(currentPage * PAGE_SIZE, totalItems);

    if (totalPages <= 1) {
      paginationEl.innerHTML = `<span class="small text-muted">Showing <strong>${start}–${end}</strong> of <strong>${totalItems}</strong> criteria</span>`;
      return;
    }

    const pageBtns = [];
    for (let p = 1; p <= totalPages; p++) {
      pageBtns.push(
        `<button type="button" class="btn btn-sm ${
          p === currentPage ? "btn-success" : "btn-outline-secondary"
        }" data-eval-page="${p}">${p}</button>`
      );
    }

    paginationEl.innerHTML = `
      <span class="small text-muted">Showing <strong>${start}–${end}</strong> of <strong>${totalItems}</strong> criteria (10 per page)</span>
      <div class="d-flex align-items-center gap-1 flex-wrap">
        <button type="button" class="btn btn-sm btn-outline-secondary" data-eval-page="${currentPage - 1}" ${
          currentPage <= 1 ? "disabled" : ""
        }>Prev</button>
        ${pageBtns.join("")}
        <button type="button" class="btn btn-sm btn-outline-secondary" data-eval-page="${currentPage + 1}" ${
          currentPage >= totalPages ? "disabled" : ""
        }>Next</button>
      </div>
    `;
  }

  function renderRows() {
    updateProgramBadge();
    if (!tbodyEl) return;
    const filtered = getFilteredEntries();
    const totalItems = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
    if (currentPage > totalPages) currentPage = totalPages;
    if (currentPage < 1) currentPage = 1;

    const startIdx = (currentPage - 1) * PAGE_SIZE;
    const pageEntries = filtered.slice(startIdx, startIdx + PAGE_SIZE);

    if (!pageEntries.length) {
      const progLabel = currentTargetProgram() || "All Programs";
      tbodyEl.innerHTML = `
        <tr>
          <td colspan="5" class="text-center text-muted py-4">
            No evaluation criteria for <strong>${escapeHtml(progLabel)}</strong> yet. Click <strong>+ Add Criterion</strong> to add one.
          </td>
        </tr>`;
      renderPagination(0, 1);
      return;
    }

    tbodyEl.innerHTML = pageEntries
      .map(
        ({ item, globalIdx }) => `
        <tr data-global-idx="${globalIdx}">
          <td style="width: 72px;">
            <input
              type="number"
              min="1"
              class="form-control form-control-sm text-center eval-crit-order"
              value="${escapeHtml(item.order ?? globalIdx + 1)}"
              aria-label="Order"
            />
          </td>
          <td style="min-width: 210px;">
            <input
              type="text"
              maxlength="120"
              class="form-control form-control-sm eval-crit-category"
              value="${escapeHtml(item.category || "")}"
              placeholder="e.g. Workshop & Facility Safety"
              aria-label="Facility or Category"
            />
          </td>
          <td style="min-width: 300px;">
            <textarea
              rows="2"
              maxlength="500"
              class="form-control form-control-sm eval-crit-question"
              placeholder="Describe what trainees will rate for this facility or criterion..."
              aria-label="Evaluation Description"
            >${escapeHtml(item.question || "")}</textarea>
          </td>
          <td class="text-center" style="width: 75px;">
            <div class="form-check form-switch d-inline-flex justify-content-center mb-0">
              <input
                class="form-check-input eval-crit-active"
                type="checkbox"
                ${item.is_active !== false ? "checked" : ""}
                aria-label="Active"
              />
            </div>
          </td>
          <td class="text-end" style="width: 60px;">
            <button
              type="button"
              class="btn btn-outline-danger btn-sm eval-crit-delete"
              title="${item.responses_count ? 'Deactivate/remove (has past responses)' : 'Delete criterion'}"
            >
              <i class="bi bi-trash"></i>
            </button>
          </td>
        </tr>
      `
      )
      .join("");

    renderPagination(totalItems, totalPages);
  }

  async function loadCriteria() {
    showStatus("Loading criteria...", "muted");
    try {
      const res = await fetch(apiUrl, { headers: { Accept: "application/json" }, credentials: "same-origin" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Failed to load evaluation criteria.");
      criteria = Array.isArray(data.criteria) ? data.criteria : [];
      if (Array.isArray(data.programs)) {
        programs = data.programs;
        populateFilterDropdown();
      }
      currentPage = 1;
      renderRows();
      showStatus(`${criteria.filter((c) => c.is_active).length} active criteria loaded.`, "muted");
    } catch (err) {
      showStatus(err.message || "Could not load evaluation criteria.", "danger");
    }
  }

  async function saveCriteria(action = "save") {
    if (busy) return;
    if (action === "save") syncFromDom();
    busy = true;
    const origHtml = saveBtn ? saveBtn.innerHTML : "";
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span>Saving...`;
    }
    try {
      const res = await fetch(apiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": getCsrfToken(),
          Accept: "application/json",
        },
        credentials: "same-origin",
        body: JSON.stringify(action === "reset" ? { action: "reset" } : { action: "save", items: criteria }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Failed to save evaluation criteria.");
      criteria = Array.isArray(data.criteria) ? data.criteria : [];
      if (Array.isArray(data.programs)) {
        programs = data.programs;
        populateFilterDropdown();
      }
      renderRows();
      const targetLabel = currentTargetProgram() || "All Programs";
      showStatus(
        action === "reset"
          ? "Default evaluation criteria restored."
          : `Saved criteria for ${targetLabel}.`,
        "success"
      );
    } catch (err) {
      showStatus(err.message || "Could not save evaluation criteria.", "danger");
    } finally {
      busy = false;
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.innerHTML = origHtml;
      }
    }
  }

  programFilterEl?.addEventListener("change", () => {
    currentPage = 1;
    renderRows();
  });

  searchEl?.addEventListener("input", () => {
    syncFromDom();
    currentPage = 1;
    renderRows();
  });

  paginationEl?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-eval-page]");
    if (!btn || btn.disabled) return;
    const page = Number(btn.dataset.evalPage);
    if (Number.isNaN(page)) return;
    syncFromDom();
    currentPage = page;
    renderRows();
  });

  addBtn?.addEventListener("click", () => {
    syncFromDom();
    const targetProg = currentTargetProgram();
    const scoped = criteria.filter((c) => (c.program_name || "").trim().toLowerCase() === targetProg.toLowerCase());
    const nextOrder = scoped.reduce((m, c) => Math.max(m, Number(c.order || 0)), 0) + 1;
    criteria.push({
      id: null,
      order: nextOrder,
      category: "",
      program_name: targetProg,
      question: "",
      is_active: true,
      responses_count: 0,
    });
    const filtered = getFilteredEntries();
    currentPage = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    renderRows();
    const lastCat = tbodyEl?.querySelector("tr:last-child .eval-crit-category");
    lastCat?.focus();
    showStatus(
      `New criterion added for ${targetProg || "All Programs"}. Fill in details and click Save Criteria.`,
      "primary"
    );
  });

  tbodyEl?.addEventListener("click", (e) => {
    const delBtn = e.target.closest(".eval-crit-delete");
    if (!delBtn) return;
    syncFromDom();
    const tr = delBtn.closest("tr[data-global-idx]");
    const idx = Number(tr?.dataset.globalIdx);
    if (Number.isNaN(idx)) return;
    criteria.splice(idx, 1);
    renderRows();
    showStatus("Criterion removed. Click Save Criteria to apply.", "warning");
  });

  saveBtn?.addEventListener("click", () => saveCriteria("save"));
  resetBtn?.addEventListener("click", () => saveCriteria("reset"));

  loadCriteria();
  return { reload: loadCriteria };
}
