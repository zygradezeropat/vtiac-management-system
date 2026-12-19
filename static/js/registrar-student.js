/**
 * Registrar — student list (approved / enrolled trainees from database).
 */

import { escapeHtml, initStudentViewModal } from "./registrar-student-detail.js";
import {
  renderLearnerProfileModalBody,
  renderDocumentSubmissionIndicatorsSection,
  printCandidateAssessmentForm,
  confirmHardCopyLock,
} from "./registrar-enrollment-profile-view.js?v=20261219ap";
import { initFilePreviewTriggers } from "./file-upload-preview.js";
import { initEnrollmentDocReview } from "./registrar-enrollment-doc-review.js?v=20261219e";

const FALLBACK_PROGRAMS = [
  "Automotive Servicing (Engine Repair) NC II",
  "Automotive Servicing NC I",
  "Driving NC II",
  "Driving NC III (Passenger Bus / Straight Truck)",
  "Rice Machinery Operations NC II",
];

const TABS = [
  { key: "training", label: "Training with Assessment" },
  { key: "assessment", label: "Assessment Only (Candidates)" },
  { key: "graduates", label: "Graduated Students" },
];

function getCsrfToken() {
  const input = document.querySelector("[name=csrfmiddlewaretoken]");
  if (input?.value) return input.value;
  const match = document.cookie.match(/csrftoken=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : "";
}

function loadRegistrarStudentsData() {
  const el = document.getElementById("registrar-students-data");
  if (!el?.textContent) {
    return {
      programs: FALLBACK_PROGRAMS,
      modules: [
        { key: "training", title: "Training with Assessment", badgeLabel: "0 students", students: [] },
        { key: "assessment", title: "Assessment Only (Candidates)", badgeLabel: "0 candidates", students: [] },
        { key: "graduates", title: "Graduated Students", badgeLabel: "0 graduates", students: [] },
      ],
    };
  }
  try {
    return JSON.parse(el.textContent);
  } catch {
    return { programs: FALLBACK_PROGRAMS, modules: [] };
  }
}

let MODULE_DATA = [];
let PROGRAMS = FALLBACK_PROGRAMS;

function refreshServerData() {
  const serverData = loadRegistrarStudentsData();
  MODULE_DATA = serverData.modules || [];
  PROGRAMS = serverData.programs?.length ? serverData.programs : FALLBACK_PROGRAMS;
}

const ROWS_PER_PAGE = 10;

function findStudent(moduleKey, studentId, registrationId) {
  if (!MODULE_DATA.length) refreshServerData();
  const mod = MODULE_DATA.find((m) => m.key === moduleKey);
  if (!mod) return null;
  if (studentId) {
    const row = mod.students.find((s) => s.id === Number(studentId));
    if (row) return row;
  }
  if (registrationId) {
    return mod.students.find((s) => s.registrationId === registrationId) ?? null;
  }
  return null;
}

function statusBadgeClass(status) {
  const s = (status || "").toLowerCase();
  if (s.includes("graduat")) {
    return "bg-success text-white border-0";
  }
  if (s.includes("enrolled") || s.includes("verified") || s.includes("assessed")) {
    return "bg-success-subtle text-success";
  }
  if (s.includes("pending")) return "bg-warning-subtle text-warning";
  return "bg-primary-subtle text-primary";
}

function initRegistrarStudents() {
  try {
    refreshServerData();
  } catch (err) {
    console.error("Failed to load registrar students server data:", err);
  }
  let activeTab = "training";
  const filters = { training: "All Programs", assessment: "All Programs", graduates: "All Programs" };
  const batchFilters = { training: "all", assessment: "all", graduates: "all" };
  const scholarFilters = { training: "all", assessment: "all", graduates: "all" };
  const docFilters = { training: "all", assessment: "all", graduates: "all" };
  const sortOrders = { training: "name_asc", assessment: "name_asc", graduates: "name_asc" };
  const searchQueries = { training: "", assessment: "", graduates: "" };
  const pages = { training: 1, assessment: 1, graduates: 1 };

  const tabsEl = document.getElementById("module-tabs");
  const titleEl = document.getElementById("module-title");
  const badgeEl = document.getElementById("module-badge");
  const searchEl = document.getElementById("student-search");
  const filterEl = document.getElementById("program-filter");
  const batchFilterEl = document.getElementById("batch-filter");
  const scholarFilterEl = document.getElementById("scholar-filter");
  const docFilterEl = document.getElementById("doc-status-filter");
  const sortEl = document.getElementById("student-sort");
  const sortDirBtn = document.getElementById("studentSortDirBtn");
  const sortDirIcon = document.getElementById("studentSortDirIcon");
  const tableContainer = document.getElementById("student-table-container");
  const paginationContainer = document.getElementById("pagination-container");
  const viewModal = initStudentViewModal(document.getElementById("view-student-modal"));
  const viewBodyEl = document.getElementById("view-student-body");
  const hardCopiesModalEl = document.getElementById("hard-copies-modal");
  const hardCopiesNameEl = document.getElementById("hard-copies-modal-name");
  const hardCopiesMetaEl = document.getElementById("hard-copies-modal-meta");
  const hardCopiesBodyEl = document.getElementById("hard-copies-modal-body");
  const hardCopiesModal = hardCopiesModalEl && window.bootstrap?.Modal
    ? new window.bootstrap.Modal(hardCopiesModalEl)
    : null;
  let currentStudentContext = null;
  let currentDetailContext = null;
  let actionInFlight = false;
  const studentDetailCache = {};

  const docReview = initEnrollmentDocReview({
    viewBodyEl,
    getItem: () => currentStudentContext,
    onUpdated: (detail) => {
      currentDetailContext = detail;
      if (currentStudentContext) {
        syncStudentHardCopyState(currentStudentContext, detail);
      }
      renderTable();
    },
  });

  function studentRowKey(s) {
    if (!s) return "";
    return `${s.id != null ? s.id : ""}:${s.registrationId || ""}`;
  }

  async function fetchStudentDetail(student) {
    const params = new URLSearchParams();
    if (student.id != null) params.set("profile_id", String(student.id));
    else if (student.registrationId) params.set("registration_id", student.registrationId);

    const res = await fetch(`/registrar/api/enrollment/detail/?${params}`, {
      headers: { Accept: "application/json" },
      credentials: "same-origin",
    });
    const detail = await res.json();
    if (!res.ok) throw new Error(detail.error || "Could not load profile.");
    studentDetailCache[studentRowKey(student)] = detail;
    return detail;
  }

  function syncStudentHardCopyState(student, detail) {
    if (!student || !detail) return;
    studentDetailCache[studentRowKey(student)] = detail;
    if (detail.docIndicators) {
      student.hardCopyStatus = detail.docIndicators.hardCopy?.status;
      student.hardCopyLabel = detail.docIndicators.hardCopy?.label;
      student.hardCopyBadgeClass = detail.docIndicators.hardCopy?.badgeClass;
      student.hardCopiesSubmitted = detail.docIndicators.hardCopy?.isSubmitted;
      student.hardCopySubmittedAt = detail.docIndicators.hardCopy?.submittedAt;
      student.docIndicators = detail.docIndicators;
    }
  }

  function updateHardCopyBadgeUI(cb) {
    const label = cb.closest(".registrar-hard-copies-item");
    const badge = label?.querySelector(".hard-copy-item-badge");
    const iconBox = label?.querySelector(".hard-copy-item-icon");
    if (label) {
      label.classList.toggle("border-success", cb.checked);
      label.classList.toggle("border-warning-subtle", !cb.checked);
      label.style.setProperty("background-color", cb.checked ? "#f0fdf4" : "#fefce8", "important");
    }
    if (iconBox) {
      iconBox.className = `rounded-3 ${cb.checked ? "bg-success-subtle text-success" : "bg-warning-subtle text-warning-emphasis"} d-flex align-items-center justify-content-center flex-shrink-0 hard-copy-item-icon`;
    }
    if (!badge) return;
    if (cb.checked) {
      badge.className = "badge rounded-pill px-2 py-1 flex-shrink-0 bg-success-subtle text-success border border-success-subtle text-2xs hard-copy-item-badge";
      badge.innerHTML = '<i class="bi bi-check-circle-fill me-1"></i>Received';
    } else {
      badge.className = "badge rounded-pill px-2 py-1 flex-shrink-0 bg-warning-subtle text-warning-emphasis border border-warning-subtle text-2xs hard-copy-item-badge";
      badge.innerHTML = '<i class="bi bi-clock me-1"></i>Pending';
    }
  }

  async function openViewStudentModal(moduleKey, studentId, registrationId) {
    const student = findStudent(moduleKey, studentId, registrationId);
    if (!student) return;
    currentStudentContext = student;

    const params = new URLSearchParams();
    if (student.id != null) params.set("profile_id", String(student.id));
    else if (student.registrationId) params.set("registration_id", student.registrationId);

    viewModal.open(
      { name: student.name, status: student.status, metaHtml: "Loading learner profile…" },
      `<div class="text-center py-5 text-muted"><div class="spinner-border spinner-border-sm me-2" role="status"></div>Loading…</div>`
    );

    try {
      const res = await fetch(`/registrar/api/enrollment/detail/?${params}`, {
        headers: { Accept: "application/json" },
        credentials: "same-origin",
      });
      const detail = await res.json();
      if (!res.ok) throw new Error(detail.error || "Could not load profile.");
      currentDetailContext = detail;
      const metaHtml = `${escapeHtml(detail.referenceId || student.referenceId || "—")} · ${escapeHtml(detail.program || student.program)} · <span class="badge bg-success-subtle text-success">${escapeHtml(student.status)}</span>`;
      viewModal.open(
        { name: detail.name || student.name, status: student.status, metaHtml },
        renderLearnerProfileModalBody(detail)
      );
      docReview.onDetailLoaded?.(detail);
    } catch (err) {
      if (viewBodyEl) {
        viewBodyEl.innerHTML = `<div class="alert alert-danger mb-0">${escapeHtml(err.message || "Failed to load profile.")}</div>`;
      }
    }
  }

  async function handlePrintStudent(moduleKey, studentId, registrationId, btnEl) {
    const student = findStudent(moduleKey, studentId, registrationId);
    if (!student) return;

    // Reuse context if already open
    const matches =
      currentDetailContext &&
      ((student.id != null && String(currentDetailContext.id) === String(student.id)) ||
        (student.registrationId && currentDetailContext.registrationId === student.registrationId));

    if (matches) {
      printCandidateAssessmentForm(currentDetailContext);
      return;
    }

    const originalHtml = btnEl ? btnEl.innerHTML : "";
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.innerHTML = '<span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>';
    }

    try {
      const params = new URLSearchParams();
      if (student.id != null) params.set("profile_id", String(student.id));
      else if (student.registrationId) params.set("registration_id", student.registrationId);

      const res = await fetch(`/registrar/api/enrollment/detail/?${params}`, {
        headers: { Accept: "application/json" },
        credentials: "same-origin",
      });
      const detail = await res.json();
      if (!res.ok) throw new Error(detail.error || "Could not load candidate profile.");
      currentDetailContext = detail;
      printCandidateAssessmentForm(detail);
    } catch (err) {
      alert(err.message || "Failed to load document for printing.");
    } finally {
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.innerHTML = originalHtml;
      }
    }
  }

  async function postHardCopiesAction(extra = {}, studentCtx = currentStudentContext) {
    if (!studentCtx) throw new Error("No student record selected.");

    const body = new URLSearchParams();
    if (studentCtx.id != null) body.set("profile_id", String(studentCtx.id));
    if (studentCtx.registrationId) body.set("registration_id", studentCtx.registrationId);
    Object.entries(extra).forEach(([k, v]) => body.set(k, v));

    const res = await fetch("/registrar/api/enrollment/hard-copies/update/", {
      method: "POST",
      headers: {
        "X-CSRFToken": getCsrfToken(),
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      credentials: "same-origin",
      body: body.toString(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Request failed.");
    return data;
  }

  async function handleHardCopyAction(scopeEl, studentCtx, e, onAfterUpdate) {
    const toggleHardCopiesBtn = e.target.closest(".hard-copies-toggle-btn");
    const saveChecklistBtn = e.target.closest(".hard-copies-save-checklist-btn");
    if (!toggleHardCopiesBtn && !saveChecklistBtn) return false;
    if (actionInFlight || !studentCtx) return true;

    if (toggleHardCopiesBtn) {
      const isMark = toggleHardCopiesBtn.dataset.action === "mark";
      if (isMark) {
        const confirmed = await confirmHardCopyLock(
          "Confirm Hard Copies Received",
          "Once marked as received, this student's hard-copy submission status will be locked and cannot be reverted to pending."
        );
        if (!confirmed) return true;
      }
      actionInFlight = true;
      const origHtml = toggleHardCopiesBtn.innerHTML;
      toggleHardCopiesBtn.disabled = true;
      toggleHardCopiesBtn.innerHTML = `<span class="spinner-border spinner-border-sm me-1" role="status"></span> Updating...`;
      try {
        const detail = await postHardCopiesAction({ hard_copies_submitted: isMark ? "1" : "0" }, studentCtx);
        syncStudentHardCopyState(studentCtx, detail);
        onAfterUpdate(detail, false);
        renderTable();
      } catch (err) {
        window.alert(err.message || "Could not update hard copies status.");
        toggleHardCopiesBtn.disabled = false;
        toggleHardCopiesBtn.innerHTML = origHtml;
      } finally {
        actionInFlight = false;
      }
      return true;
    }

    if (saveChecklistBtn) {
      const checks = {};
      scopeEl.querySelectorAll(".hard-copy-doc-check").forEach((cb) => {
        checks[cb.dataset.key] = cb.checked;
      });
      const notes = (scopeEl.querySelector(".hard-copies-notes-input")?.value || "").trim();
      const requiredCbs = Array.from(scopeEl.querySelectorAll(".hard-copy-doc-check")).filter((cb) =>
        Boolean(cb.closest(".registrar-hard-copies-item")?.querySelector(".text-danger"))
      );
      const hasRequiredChecked = requiredCbs.length
        ? requiredCbs.every((cb) => cb.checked)
        : ["birth_certificate", "valid_id", "photo_2x2"].every((k) => checks[k]);

      const confirmed = await confirmHardCopyLock(
        hasRequiredChecked ? "Confirm Hard Copies Received" : "Confirm Save Checklist",
        hasRequiredChecked
          ? "All required hard-copy items are checked. Saving will mark hard copies as received and lock this record."
          : "Save the selected hard-copy checklist items and notes? Checked items will be recorded as received while overall status remains pending.",
        hasRequiredChecked ? "Yes, Mark as Received" : "Yes, Save Checklist"
      );
      if (!confirmed) return true;

      actionInFlight = true;
      const origHtml = saveChecklistBtn.innerHTML;
      saveChecklistBtn.disabled = true;
      saveChecklistBtn.innerHTML = `<span class="spinner-border spinner-border-sm me-1" role="status"></span> Saving...`;
      try {
        const detail = await postHardCopiesAction(
          {
            hard_copies_submitted: hasRequiredChecked ? "1" : "0",
            notes,
            documents: JSON.stringify(checks),
          },
          studentCtx
        );
        syncStudentHardCopyState(studentCtx, detail);
        onAfterUpdate(detail, true, origHtml);
        renderTable();
      } catch (err) {
        window.alert(err.message || "Could not save checklist.");
        saveChecklistBtn.disabled = false;
        saveChecklistBtn.innerHTML = origHtml;
      } finally {
        actionInFlight = false;
      }
      return true;
    }
    return false;
  }

  async function openHardCopiesModal(moduleKey, studentId, registrationId) {
    const student = findStudent(moduleKey, studentId, registrationId);
    if (!student || !hardCopiesModal) return;
    currentStudentContext = student;
    if (hardCopiesNameEl) hardCopiesNameEl.textContent = student.name || "Hard-Copy Document Submissions";
    if (hardCopiesMetaEl) {
      hardCopiesMetaEl.textContent = `${student.referenceId || "—"} · ${student.program || ""}`;
    }
    const rKey = studentRowKey(student);
    const cached = studentDetailCache[rKey];
    if (hardCopiesBodyEl) {
      hardCopiesBodyEl.innerHTML = cached
        ? renderDocumentSubmissionIndicatorsSection(cached)
        : `<div class="text-center py-5 text-muted"><div class="spinner-border spinner-border-sm me-2" role="status"></div>Loading hard-copy checklist…</div>`;
    }
    hardCopiesModal.show();

    if (cached && hardCopiesBodyEl) {
      initFilePreviewTriggers(hardCopiesBodyEl);
      return;
    }

    try {
      const detail = await fetchStudentDetail(student);
      if (hardCopiesBodyEl) {
        hardCopiesBodyEl.innerHTML = renderDocumentSubmissionIndicatorsSection(detail);
        initFilePreviewTriggers(hardCopiesBodyEl);
      }
    } catch (err) {
      if (hardCopiesBodyEl) {
        hardCopiesBodyEl.innerHTML = `<div class="alert alert-danger mb-0">${escapeHtml(err.message || "Failed to load hard-copy checklist.")}</div>`;
      }
    }
  }

  hardCopiesBodyEl?.addEventListener("change", (e) => {
    const cb = e.target.closest(".hard-copy-doc-check");
    if (cb) updateHardCopyBadgeUI(cb);
  });

  hardCopiesBodyEl?.addEventListener("click", async (e) => {
    if (!currentStudentContext) return;
    const scrollTop = hardCopiesBodyEl.scrollTop;
    await handleHardCopyAction(hardCopiesBodyEl, currentStudentContext, e, (detail, showSaved, origHtml) => {
      currentDetailContext = detail;
      hardCopiesBodyEl.innerHTML = renderDocumentSubmissionIndicatorsSection(detail);
      initFilePreviewTriggers(hardCopiesBodyEl);
      hardCopiesBodyEl.scrollTop = scrollTop;
      if (showSaved) {
        const newSaveBtn = hardCopiesBodyEl.querySelector(".hard-copies-save-checklist-btn");
        if (newSaveBtn) {
          newSaveBtn.className = "btn btn-sm btn-outline-success hard-copies-save-checklist-btn";
          newSaveBtn.innerHTML = `<i class="bi bi-check-circle-fill me-1"></i>Saved!`;
          setTimeout(() => {
            if (newSaveBtn) {
              newSaveBtn.className = "btn btn-sm btn-outline-secondary hard-copies-save-checklist-btn";
              newSaveBtn.innerHTML = origHtml;
            }
          }, 2000);
        }
      }
    });
  });

  function getFilteredModule(key) {
    const mod = MODULE_DATA.find((m) => m.key === key) || {
      key,
      title: key,
      badgeLabel: "0 students",
      students: [],
    };
    const selectedProgram = filters[key] || "All Programs";
    const selectedBatch = batchFilters[key] || "all";
    const selectedScholarFilter = scholarFilters[key] || "all";
    const selectedDocFilter = docFilters[key] || "all";
    const query = (searchQueries[key] || "").trim().toLowerCase();
    const students = (mod.students || []).filter((s) => {
      const matchesProgram = selectedProgram === "All Programs" || s.program === selectedProgram;
      const studentBatch = s.batchLabel || "No batch yet";
      const matchesBatch = selectedBatch === "all" || studentBatch === selectedBatch;
      const matchesQuery =
        query === "" ||
        s.name.toLowerCase().includes(query) ||
        s.program.toLowerCase().includes(query) ||
        (s.batchLabel || "").toLowerCase().includes(query) ||
        s.status.toLowerCase().includes(query) ||
        (s.email && s.email.toLowerCase().includes(query));

      const isScholarStudent =
        (s.scholarship && s.scholarship.toLowerCase().includes("scholar")) ||
        Boolean(s.scholarshipType && s.scholarshipType.toLowerCase() !== "none" && s.scholarshipType !== "");

      let matchesScholar = true;
      if (selectedScholarFilter === "scholar") {
        matchesScholar = isScholarStudent;
      } else if (selectedScholarFilter === "regular") {
        matchesScholar = !isScholarStudent;
      }

      let matchesDoc = true;
      if (selectedDocFilter === "hard_submitted") {
        matchesDoc = Boolean(s.hardCopiesSubmitted);
      } else if (selectedDocFilter === "hard_pending") {
        matchesDoc = !s.hardCopiesSubmitted;
      } else if (selectedDocFilter === "digital_uploaded") {
        matchesDoc = Boolean(s.isDigitalUploaded);
      }

      return matchesProgram && matchesBatch && matchesQuery && matchesScholar && matchesDoc;
    });

    const sortOrder = sortOrders[key] || "name_asc";
    students.sort((a, b) => {
      if (sortOrder === "date_desc" || sortOrder === "date_asc") {
        const isGrad = key === "graduates";
        const valA = isGrad ? (a.graduatedAt || a.date) : a.date;
        const valB = isGrad ? (b.graduatedAt || b.date) : b.date;
        const timeA = valA && valA !== "—" ? new Date(valA).getTime() : 0;
        const timeB = valB && valB !== "—" ? new Date(valB).getTime() : 0;
        return sortOrder === "date_asc" ? timeA - timeB : timeB - timeA;
      }
      const nameA = String(a.name || "").trim().toLowerCase();
      const nameB = String(b.name || "").trim().toLowerCase();
      return sortOrder === "name_desc" ? nameB.localeCompare(nameA) : nameA.localeCompare(nameB);
    });

    return { ...mod, students };
  }

  function renderTabs() {
    tabsEl.innerHTML = "";
    TABS.forEach((tab) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = tab.label;
      btn.className = "module-tab-btn btn btn-sm border-0" + (tab.key === activeTab ? " active" : "");
      btn.addEventListener("click", () => {
        activeTab = tab.key;
        searchEl.value = searchQueries[activeTab] || "";
        renderTabs();
        renderFilterOptions();
        renderTable();
      });
      tabsEl.appendChild(btn);
    });
  }

  function renderFilterOptions() {
    filterEl.innerHTML = '<option>All Programs</option>';
    PROGRAMS.forEach((p) => {
      const o = document.createElement("option");
      o.value = p;
      o.textContent = p;
      filterEl.appendChild(o);
    });
    filterEl.value = filters[activeTab];
    if (batchFilterEl) {
      const mod = MODULE_DATA.find((m) => m.key === activeTab) || { students: [] };
      const selectedProgram = filters[activeTab] || "All Programs";
      const batchSet = new Set();
      (mod.students || []).forEach((s) => {
        if (selectedProgram === "All Programs" || s.program === selectedProgram) {
          batchSet.add(s.batchLabel || "No batch yet");
        }
      });
      const hasNoBatch = batchSet.delete("No batch yet");
      const sortedBatches = Array.from(batchSet).sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
      );
      if (hasNoBatch) sortedBatches.push("No batch yet");

      batchFilterEl.innerHTML = '<option value="all">All Batches</option>';
      sortedBatches.forEach((b) => {
        const o = document.createElement("option");
        o.value = b;
        o.textContent = b;
        batchFilterEl.appendChild(o);
      });
      const curBatch = batchFilters[activeTab] || "all";
      if (curBatch !== "all" && !sortedBatches.includes(curBatch)) {
        batchFilters[activeTab] = "all";
      }
      batchFilterEl.value = batchFilters[activeTab] || "all";
    }
    if (scholarFilterEl) scholarFilterEl.value = scholarFilters[activeTab] || "all";
    if (docFilterEl) docFilterEl.value = docFilters[activeTab] || "all";
  }

  function renderTable() {
    const mod = getFilteredModule(activeTab);
    titleEl.textContent = mod.title;
    const count = mod.students.length;
    badgeEl.textContent =
      count === 0
        ? activeTab === "assessment"
          ? "0 clients"
          : activeTab === "graduates"
          ? "0 graduates"
          : "0 students"
        : activeTab === "assessment"
          ? `${count} client${count === 1 ? "" : "s"}`
          : activeTab === "graduates"
          ? `${count} graduate${count === 1 ? "" : "s"}`
          : `${count} student${count === 1 ? "" : "s"}`;
    badgeEl.className = "registrar-pill registrar-pill--primary";

    if (mod.students.length === 0) {
      const emptyMsg =
        activeTab === "graduates"
          ? "No graduated students yet. Trainees appear here once all competency requirements are completed."
          : activeTab === "assessment"
          ? "No assessment-only clients enrolled yet."
          : "No enrolled students yet. Students appear here after you approve their enrollment.";
      tableContainer.innerHTML =
        `<div class="alert alert-light border text-center text-secondary mb-0">${emptyMsg}</div>`;
      paginationContainer.classList.add("d-none");
      return;
    }

    const totalPages = Math.ceil(mod.students.length / ROWS_PER_PAGE);
    const currentPage = Math.min(pages[activeTab] || 1, totalPages);
    pages[activeTab] = currentPage;
    const start = (currentPage - 1) * ROWS_PER_PAGE;
    const pageRows = mod.students.slice(start, start + ROWS_PER_PAGE);

    const rows = pageRows
      .map((s, i) => {
        const isScholar =
          (s.scholarship && s.scholarship.toLowerCase().includes("scholar")) ||
          Boolean(s.scholarshipType && s.scholarshipType.toLowerCase() !== "none" && s.scholarshipType !== "");

        const scholarBadge = isScholar
          ? `<span class="badge border rounded-pill px-2 py-1 mt-1 d-inline-flex align-items-center gap-1" style="font-size:0.7rem; background-color:#fff3cd !important; color:#856404 !important; border-color:#ffeeba !important;"><i class="bi bi-mortarboard-fill me-1" style="color:#d39e00 !important;" aria-hidden="true"></i><strong>Scholar</strong>${s.scholarshipDetail ? ` (${escapeHtml(s.scholarshipDetail)})` : ""}</span>`
          : `<span class="badge bg-secondary-subtle text-secondary rounded-pill px-2 py-1 mt-1" style="font-size:0.68rem">Regular</span>`;

        const digitalBadge = `<span class="badge registrar-doc-badge ${s.digitalBadgeClass || 'registrar-doc-badge--uploaded'}"><i class="bi ${s.isDigitalUploaded ? 'bi-cloud-check-fill' : 'bi-cloud-arrow-up'} me-1"></i>${escapeHtml(s.digitalLabel || 'Uploaded')}</span>`;
        const hardBadge = `
          <button
            type="button"
            class="btn btn-sm p-0 border-0 bg-transparent hard-copies-modal-btn"
            data-module-key="${activeTab}"
            data-student-id="${s.id != null ? s.id : ""}"
            data-registration-id="${escapeHtml(s.registrationId || "")}"
            title="Click to view or update Hard-Copy Document Submissions"
          >
            <span class="badge registrar-doc-badge ${s.hardCopyBadgeClass || (s.hardCopiesSubmitted ? 'registrar-doc-badge--hard-submitted' : 'registrar-doc-badge--hard-pending')}">
              <i class="bi ${s.hardCopiesSubmitted ? 'bi-file-earmark-check-fill' : 'bi-file-earmark-x'} me-1"></i>${escapeHtml(s.hardCopyLabel || (s.hardCopiesSubmitted ? 'Hard Copies: Submitted' : 'Hard Copies: Pending'))}
            </span>
          </button>`;

        const isAssessmentClient = Boolean(s.isAssessmentOnly) || s.programType === "assessment_only" || activeTab === "assessment";
        const isCompetentAssessment = isAssessmentClient && (Boolean(s.isGraduated) || (s.status || "").toLowerCase() === "competent");
        const isGrad = !isAssessmentClient && (activeTab === "graduates" || Boolean(s.isGraduated) || (s.status || "").toLowerCase().includes("graduat"));

        let statusBadge = "";
        if (isCompetentAssessment) {
          statusBadge = `<span class="badge bg-success text-white rounded-pill px-2.5 py-1 d-inline-flex align-items-center gap-1"><i class="bi bi-patch-check-fill"></i>Competent</span>
            ${s.daysRemaining !== null && s.daysRemaining !== undefined ? `
            <div class="mt-1">
              <span class="badge ${s.daysRemaining <= 30 ? 'bg-danger-subtle text-danger border border-danger-subtle' : s.daysRemaining <= 90 ? 'bg-warning-subtle text-warning-emphasis border border-warning-subtle' : 'bg-primary-subtle text-primary border border-primary-subtle'} rounded-pill" style="font-size:0.68rem;" title="1-year portal access retention before automatic deactivation">
                <i class="bi bi-hourglass-split me-0.5"></i>${s.daysRemaining} days remaining
              </span>
            </div>` : ''}`;
        } else if (isGrad) {
          statusBadge = `<span class="badge bg-success text-white rounded-pill px-2.5 py-1 d-inline-flex align-items-center gap-1"><i class="bi bi-mortarboard-fill"></i>Graduated</span>
            ${s.daysRemaining !== null && s.daysRemaining !== undefined ? `
            <div class="mt-1">
              <span class="badge ${s.daysRemaining <= 30 ? 'bg-danger-subtle text-danger border border-danger-subtle' : s.daysRemaining <= 90 ? 'bg-warning-subtle text-warning-emphasis border border-warning-subtle' : 'bg-primary-subtle text-primary border border-primary-subtle'} rounded-pill" style="font-size:0.68rem;" title="1-year portal access retention before automatic deactivation">
                <i class="bi bi-hourglass-split me-0.5"></i>${s.daysRemaining} days remaining
              </span>
            </div>` : ''}`;
        } else {
          statusBadge = `<span class="badge ${statusBadgeClass(s.status)}">${escapeHtml(s.status)}</span>`;
        }

        const displayDate = ((isGrad || isCompetentAssessment) && s.graduatedAt && s.graduatedAt !== "—") ? s.graduatedAt : s.date;

        return `
      <tr>
        <td>${start + i + 1}</td>
        <td>
          <div class="fw-semibold d-inline-flex align-items-center gap-1">
            <span>${escapeHtml(s.name)}</span>
            ${isScholar ? `<span class="badge rounded-pill ms-1" style="background-color:#ffc107 !important; color:#212529 !important; font-size:0.65rem;" title="Scholarship Beneficiary"><i class="bi bi-award-fill me-1"></i>Scholar</span>` : ""}
            ${isGrad && activeTab !== "graduates" ? `<span class="badge bg-success-subtle text-success rounded-pill ms-1" style="font-size:0.65rem;" title="Graduated Trainee"><i class="bi bi-mortarboard-fill me-1"></i>Graduate</span>` : ""}
            ${isCompetentAssessment ? `<span class="badge bg-success-subtle text-success rounded-pill ms-1" style="font-size:0.65rem;" title="Competency Certified"><i class="bi bi-patch-check-fill me-1"></i>Competent</span>` : ""}
          </div>
          <div>${scholarBadge}</div>
        </td>
        <td class="text-secondary">${escapeHtml(s.program)}</td>
        <td class="text-nowrap"><span class="badge ${s.batchLabel && s.batchLabel !== "No batch yet" && s.batchLabel !== "N/A" ? "bg-success-subtle text-success border border-success-subtle" : "bg-secondary-subtle text-secondary"} rounded-pill">${escapeHtml(s.batchLabel || "No batch yet")}</span></td>
        <td>${statusBadge}</td>
        <td>
          <div class="d-flex flex-column gap-1 align-items-start">
            ${digitalBadge}
            ${hardBadge}
          </div>
        </td>
        <td class="text-secondary">${escapeHtml(displayDate)}</td>
        <td class="text-center text-nowrap">
          <button type="button" class="btn registrar-table-action registrar-table-action--view btn-sm view-student-btn" data-module-key="${activeTab}" data-student-id="${s.id != null ? s.id : ""}" data-registration-id="${escapeHtml(s.registrationId || "")}" aria-label="View ${escapeHtml(s.name)}" title="View Profile"><i class="bi bi-eye" aria-hidden="true"></i></button>
          <button type="button" class="btn registrar-table-action registrar-table-action--print btn-sm print-student-btn ms-1" data-module-key="${activeTab}" data-student-id="${s.id != null ? s.id : ""}" data-registration-id="${escapeHtml(s.registrationId || "")}" aria-label="Print ${escapeHtml(s.name)}" title="Print TESDA Form & Admission Slip"><i class="bi bi-printer" aria-hidden="true"></i></button>
        </td>
      </tr>`;
      })
      .join("");

    const currentSort = sortOrders[activeTab] || "name_asc";
    if (sortEl) sortEl.value = currentSort;
    if (sortDirIcon) {
      if (currentSort === "name_desc") {
        sortDirIcon.className = "bi bi-sort-alpha-down-alt";
      } else if (currentSort === "name_asc") {
        sortDirIcon.className = "bi bi-sort-alpha-down";
      } else if (currentSort === "date_asc") {
        sortDirIcon.className = "bi bi-sort-up";
      } else {
        sortDirIcon.className = "bi bi-sort-down";
      }
    }

    tableContainer.innerHTML = `
      <div class="table-responsive">
        <table class="table registrar-table table-hover align-middle mb-0">
          <thead>
            <tr>
              <th style="width:3rem">#</th>
              <th class="th-sortable" id="th-sort-name" style="cursor: pointer; user-select: none;">
                Name <i class="bi ${currentSort === 'name_desc' ? 'bi-arrow-down text-primary' : (currentSort === 'name_asc' ? 'bi-arrow-up text-primary' : 'bi-arrow-down-up text-muted')} ms-1"></i>
              </th>
              <th>Program</th>
              <th>Batch</th>
              <th>Status</th>
              <th>Document Submissions</th>
              <th class="th-sortable" id="th-sort-date" style="cursor: pointer; user-select: none;">
                ${activeTab === "graduates" ? "Graduation Date" : "Date Enrolled"} <i class="bi ${currentSort === 'date_desc' ? 'bi-arrow-down text-primary' : (currentSort === 'date_asc' ? 'bi-arrow-up text-primary' : 'bi-arrow-down-up text-muted')} ms-1"></i>
              </th>
              <th class="text-center">Actions</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;

    if (totalPages > 1) {
      paginationContainer.classList.remove("d-none");
      paginationContainer.innerHTML = `
        <button type="button" id="page-prev" class="btn btn-outline-secondary btn-sm" ${currentPage === 1 ? "disabled" : ""}>Previous</button>
        <span class="align-self-center text-muted small px-2">Page ${currentPage} of ${totalPages}</span>
        <button type="button" id="page-next" class="btn btn-outline-secondary btn-sm" ${currentPage === totalPages ? "disabled" : ""}>Next</button>`;
      document.getElementById("page-prev")?.addEventListener("click", () => {
        pages[activeTab] = Math.max(1, currentPage - 1);
        renderTable();
      });
      document.getElementById("page-next")?.addEventListener("click", () => {
        pages[activeTab] = Math.min(totalPages, currentPage + 1);
        renderTable();
      });
    } else {
      paginationContainer.classList.add("d-none");
    }
  }

  tableContainer?.addEventListener("click", (e) => {
    const thName = e.target.closest("#th-sort-name");
    if (thName) {
      sortOrders[activeTab] = sortOrders[activeTab] === "name_asc" ? "name_desc" : "name_asc";
      pages[activeTab] = 1;
      renderTable();
      return;
    }
    const thDate = e.target.closest("#th-sort-date");
    if (thDate) {
      sortOrders[activeTab] = sortOrders[activeTab] === "date_desc" ? "date_asc" : "date_desc";
      pages[activeTab] = 1;
      renderTable();
      return;
    }
    const printBtn = e.target.closest(".print-student-btn");
    if (printBtn) {
      e.preventDefault();
      e.stopPropagation();
      handlePrintStudent(printBtn.dataset.moduleKey, printBtn.dataset.studentId, printBtn.dataset.registrationId, printBtn);
      return;
    }
    const hardCopiesBtn = e.target.closest(".hard-copies-modal-btn");
    if (hardCopiesBtn) {
      e.preventDefault();
      e.stopPropagation();
      openHardCopiesModal(hardCopiesBtn.dataset.moduleKey, hardCopiesBtn.dataset.studentId, hardCopiesBtn.dataset.registrationId);
      return;
    }
    const btn = e.target.closest(".view-student-btn");
    if (!btn) return;
    openViewStudentModal(btn.dataset.moduleKey, btn.dataset.studentId, btn.dataset.registrationId);
  });

  document.getElementById("modal-print-student-btn")?.addEventListener("click", () => {
    if (currentDetailContext) {
      printCandidateAssessmentForm(currentDetailContext);
    } else if (currentStudentContext) {
      handlePrintStudent(
        activeTab,
        currentStudentContext.id,
        currentStudentContext.registrationId,
        document.getElementById("modal-print-student-btn")
      );
    }
  });

  sortEl?.addEventListener("change", (e) => {
    sortOrders[activeTab] = e.target.value;
    pages[activeTab] = 1;
    renderTable();
  });

  sortDirBtn?.addEventListener("click", () => {
    const cur = sortOrders[activeTab] || "name_asc";
    let next = "name_asc";
    if (cur === "name_asc") next = "name_desc";
    else if (cur === "name_desc") next = "name_asc";
    else if (cur === "date_desc") next = "date_asc";
    else if (cur === "date_asc") next = "date_desc";
    sortOrders[activeTab] = next;
    pages[activeTab] = 1;
    renderTable();
  });

  searchEl?.addEventListener("input", (e) => {
    searchQueries[activeTab] = e.target.value;
    pages[activeTab] = 1;
    renderTable();
  });

  filterEl?.addEventListener("change", (e) => {
    filters[activeTab] = e.target.value;
    pages[activeTab] = 1;
    renderFilterOptions();
    renderTable();
  });

  batchFilterEl?.addEventListener("change", (e) => {
    batchFilters[activeTab] = e.target.value;
    pages[activeTab] = 1;
    renderTable();
  });

  scholarFilterEl?.addEventListener("change", (e) => {
    scholarFilters[activeTab] = e.target.value;
    pages[activeTab] = 1;
    renderTable();
  });

  docFilterEl?.addEventListener("change", (e) => {
    docFilters[activeTab] = e.target.value;
    pages[activeTab] = 1;
    renderTable();
  });

  renderTabs();
  renderFilterOptions();
  renderTable();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initRegistrarStudents);
} else {
  initRegistrarStudents();
}
