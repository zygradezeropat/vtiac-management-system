/**
 * Admin System Settings — NC programs, dynamic competencies, fees, schedules, fiscal year, enrollment toggle.
 */

function getCsrfToken() {
  const input = document.querySelector("[name=csrfmiddlewaretoken]");
  if (input?.value) return input.value;
  const match = document.cookie.match(/csrftoken=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : "";
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text ?? "";
  return div.innerHTML;
}

function formatPeso(value) {
  const num = Number(value);
  if (Number.isNaN(num)) return "₱0.00";
  return `₱${num.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const NC_LEVEL_LABELS = {
  nc1: "NC I",
  nc2: "NC II",
  nc3: "NC III",
  other: "Other",
};

let programs = [];
let editingProgramId = null;
let assessments = [];
let editingAssessmentId = null;
let schedules = [];
let editingScheduleId = null;

// Dynamic Program Competencies State (for Program Form Modal)
let progFormCompetencies = [];

// Dynamic Assessment Competencies State (for Assessment Form Modal)
let assessmentFormCompetencies = [];

// Dynamic Program Competencies State (for Standalone Competencies Modal)
let currentCompProgram = null;
let currentCompAssessment = null;
let currentCompetencies = [];
let competencyLibrary = { basic: [], common: [], core: [] };
let activeCompCategoryFilter = "all";

const alertEl = document.getElementById("systemSettingsAlert");
const programModalEl = document.getElementById("programFormModal");
const programModal = programModalEl ? new bootstrap.Modal(programModalEl) : null;
const assessmentModalEl = document.getElementById("assessmentFormModal");
const assessmentModal = assessmentModalEl ? new bootstrap.Modal(assessmentModalEl) : null;
const scheduleModalEl = document.getElementById("scheduleFormModal");
const scheduleModal = scheduleModalEl ? new bootstrap.Modal(scheduleModalEl) : null;
const compModalEl = document.getElementById("competenciesModal");
const compModal = compModalEl ? new bootstrap.Modal(compModalEl) : null;
const compAlertEl = document.getElementById("compModalAlert");

function showToastPopup(message, type = "success") {
  let container = document.getElementById("vtiacSettingsToastContainer");
  if (!container) {
    container = document.createElement("div");
    container.id = "vtiacSettingsToastContainer";
    container.className = "toast-container position-fixed top-0 end-0 p-3";
    container.style.zIndex = "1090";
    document.body.appendChild(container);
  }

  const iconMap = {
    success: "bi-check-circle-fill text-success",
    danger: "bi-exclamation-triangle-fill text-danger",
    warning: "bi-exclamation-circle-fill text-warning",
    info: "bi-info-circle-fill text-primary",
  };
  const titleMap = {
    success: "Saved",
    danger: "Error",
    warning: "Notice",
    info: "Updated",
  };

  const toastEl = document.createElement("div");
  toastEl.className = "toast border-0 shadow-lg rounded-3 bg-white";
  toastEl.setAttribute("role", "alert");
  toastEl.setAttribute("aria-live", "assertive");
  toastEl.setAttribute("aria-atomic", "true");

  const bodyWrap = document.createElement("div");
  bodyWrap.className = "d-flex align-items-center gap-2 p-3";

  const icon = document.createElement("i");
  icon.className = `bi ${iconMap[type] || iconMap.success} fs-5 flex-shrink-0`;

  const textWrap = document.createElement("div");
  textWrap.className = "flex-grow-1 small";
  const titleEl = document.createElement("div");
  titleEl.className = "fw-bold text-dark";
  titleEl.textContent = titleMap[type] || "Saved";
  const msgEl = document.createElement("div");
  msgEl.className = "text-secondary";
  msgEl.textContent = message;
  textWrap.append(titleEl, msgEl);

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "btn-close flex-shrink-0";
  closeBtn.setAttribute("data-bs-dismiss", "toast");
  closeBtn.setAttribute("aria-label", "Close");

  bodyWrap.append(icon, textWrap, closeBtn);
  toastEl.appendChild(bodyWrap);
  container.appendChild(toastEl);

  if (window.bootstrap?.Toast) {
    const t = new window.bootstrap.Toast(toastEl, { delay: 3800 });
    toastEl.addEventListener("hidden.bs.toast", () => toastEl.remove());
    t.show();
  } else {
    toastEl.classList.add("show");
    window.setTimeout(() => toastEl.remove(), 3800);
  }
}

function showAlert(message, type = "success") {
  showToastPopup(message, type);
  if (!alertEl) return;
  alertEl.textContent = message;
  alertEl.className = `alert alert-${type} mb-3`;
  alertEl.classList.remove("d-none");
  window.setTimeout(() => alertEl.classList.add("d-none"), 4000);
}

function showConfirmModal({
  title = "Confirm Deletion",
  message = "Are you sure you want to proceed?",
  subtext = "This action cannot be undone.",
  confirmText = "Delete",
  confirmClass = "btn-danger",
  icon = "bi-exclamation-triangle-fill",
  iconWrapBg = "#fef2f2",
  iconColor = "#dc2626",
} = {}) {
  return new Promise((resolve) => {
    const modalEl = document.getElementById("adminConfirmModal");
    if (!modalEl || typeof bootstrap === "undefined") {
      resolve(window.confirm(`${message}\n\n${subtext}`));
      return;
    }

    const titleEl = document.getElementById("adminConfirmModalLabel");
    const messageEl = document.getElementById("adminConfirmModalMessage");
    const subtextEl = document.getElementById("adminConfirmModalSubtext");
    const confirmBtn = document.getElementById("adminConfirmModalConfirmBtn");
    const iconWrap = document.getElementById("adminConfirmModalIconWrap");
    const iconEl = document.getElementById("adminConfirmModalIcon");

    if (titleEl) titleEl.textContent = title;
    if (messageEl) messageEl.textContent = message;
    if (subtextEl) {
      subtextEl.textContent = subtext || "";
      subtextEl.classList.toggle("d-none", !subtext);
    }
    if (iconWrap) {
      iconWrap.style.background = iconWrapBg;
      iconWrap.style.color = iconColor;
    }
    if (iconEl) {
      iconEl.className = `bi ${icon} fs-2`;
    }

    if (confirmBtn) {
      confirmBtn.className = `btn ${confirmClass} w-100 fw-semibold rounded-3 shadow-xs`;
      confirmBtn.innerHTML = confirmClass.includes("danger")
        ? `<i class="bi bi-trash3-fill me-1"></i> ${confirmText}`
        : `<i class="bi bi-check-lg me-1"></i> ${confirmText}`;
    }

    const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
    let resolved = false;

    const onConfirm = () => {
      if (resolved) return;
      resolved = true;
      cleanup();
      modal.hide();
      resolve(true);
    };

    const onCancel = () => {
      if (resolved) return;
      resolved = true;
      cleanup();
      resolve(false);
    };

    function cleanup() {
      confirmBtn?.removeEventListener("click", onConfirm);
      modalEl.removeEventListener("hidden.bs.modal", onCancel);
    }

    confirmBtn?.addEventListener("click", onConfirm);
    modalEl.addEventListener("hidden.bs.modal", onCancel, { once: true });

    modal.show();
  });
}

function showProgramError(message) {
  const el = document.getElementById("programFormError");
  if (!el) return;
  if (message) {
    el.textContent = message;
    el.classList.remove("d-none");
  } else {
    el.textContent = "";
    el.classList.add("d-none");
  }
}

function showScheduleError(message) {
  const el = document.getElementById("scheduleFormError");
  if (!el) return;
  if (message) {
    el.textContent = message;
    el.classList.remove("d-none");
  } else {
    el.textContent = "";
    el.classList.add("d-none");
  }
}

function showCompAlert(message) {
  if (!compAlertEl) return;
  if (message) {
    compAlertEl.textContent = message;
    compAlertEl.classList.remove("d-none");
  } else {
    compAlertEl.textContent = "";
    compAlertEl.classList.add("d-none");
  }
}

async function apiRequest(url, options = {}) {
  const response = await fetch(url, {
    headers: {
      "Content-Type": "application/json",
      "X-CSRFToken": getCsrfToken(),
      ...(options.headers || {}),
    },
    ...options,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || "Request failed.");
  }
  return data;
}

async function ensureCompetencyLibraryLoaded() {
  if (competencyLibrary.basic?.length && competencyLibrary.core?.length) {
    return competencyLibrary;
  }
  try {
    const data = await apiRequest("/admin/api/competencies/library/");
    if (data?.library) {
      competencyLibrary = data.library;
    }
  } catch (err) {
    console.error("Failed to load competency library:", err);
  }
  return competencyLibrary;
}

function renderProgramsTable() {
  const tbody = document.getElementById("programsTableBody");
  if (!tbody) return;

  const badgeEl = document.getElementById("badgeProgramsCount");
  if (badgeEl) badgeEl.textContent = String(programs.length);

  if (!programs.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="8" class="text-center text-muted py-4">No programs configured yet.</td>
      </tr>`;
    return;
  }

  tbody.innerHTML = programs
    .map((program) => {
      const status = program.isActive
        ? '<span class="admin-user-badge admin-user-badge--active">Active</span>'
        : '<span class="admin-user-badge admin-user-badge--inactive">Inactive</span>';

      const basicCount = program.basicCount ?? 0;
      const commonCount = program.commonCount ?? 0;
      const coreCount = program.coreCount ?? 0;
      const totalCount = program.competenciesCount ?? (basicCount + commonCount + coreCount);
      const minSlots = program.minBatchStudents ?? 3;
      const maxSlots = program.maxBatchStudents ?? 25;

      return `
        <tr>
          <td>
            <strong>${escapeHtml(program.name)}</strong>
          </td>
          <td>${escapeHtml(NC_LEVEL_LABELS[program.ncLevel] || "Other")}</td>
          <td class="text-end">${formatPeso(program.trainingFee)}</td>
          <td class="text-center">
            <button type="button" class="btn btn-sm btn-outline-success px-2.5 py-1 rounded-pill" data-manage-competencies="${program.id}" title="Configure Basic, Common, & Core Competencies">
              <i class="bi bi-journal-check me-1"></i>
              <strong>${totalCount} Units</strong>
              <span class="small text-muted ms-1">(${basicCount}B · ${commonCount}C · ${coreCount}Core)</span>
            </button>
          </td>
          <td class="text-center">
            <span class="badge bg-light text-dark border px-2.5 py-1 fw-semibold" title="Minimum – Maximum students per batch">${minSlots} – ${maxSlots}</span>
          </td>
          <td class="text-center">${Number(program.sortOrder) || 0}</td>
          <td class="text-center">${status}</td>
          <td class="text-end text-nowrap">
            <button type="button" class="btn btn-sm btn-light me-1" data-edit-program="${program.id}">Edit</button>
            <button type="button" class="btn btn-sm btn-outline-danger" data-delete-program="${program.id}" title="Delete Program">Delete</button>
          </td>
        </tr>`;
    })
    .join("");

  tbody.querySelectorAll("[data-edit-program]").forEach((button) => {
    button.addEventListener("click", () => openProgramModal(Number(button.dataset.editProgram)));
  });

  tbody.querySelectorAll("[data-delete-program]").forEach((button) => {
    button.addEventListener("click", () => deleteProgram(Number(button.dataset.deleteProgram)));
  });

  tbody.querySelectorAll("[data-manage-competencies]").forEach((button) => {
    button.addEventListener("click", () => openCompetenciesModal(Number(button.dataset.manageCompetencies)));
  });
}

async function deleteProgram(programId) {
  const prog = programs.find((p) => p.id === programId);
  const name = prog ? prog.name : "this program";
  const confirmed = await showConfirmModal({
    title: "Delete Program",
    message: `Are you sure you want to delete "${name}" and all its configured competencies?`,
    subtext: "This action cannot be undone.",
    confirmText: "Delete",
    confirmClass: "btn-danger",
  });
  if (!confirmed) {
    return;
  }
  try {
    await apiRequest(`/admin/api/programs/${programId}/delete/`, {
      method: "POST",
    });
    programs = programs.filter((p) => p.id !== programId);
    renderProgramsTable();
    showAlert(`Program "${name}" deleted successfully.`);
  } catch (error) {
    showAlert(error.message, "danger");
  }
}

function renderAssessmentsTable() {
  const tbody = document.getElementById("assessmentsTableBody");
  if (!tbody) return;

  const badgeEl = document.getElementById("badgeAssessmentsCount");
  if (badgeEl) badgeEl.textContent = String(assessments.length);

  if (!assessments.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" class="text-center text-muted py-4">No assessment programs configured yet.</td>
      </tr>`;
    return;
  }

  tbody.innerHTML = assessments
    .map((item) => {
      const status = item.isActive
        ? '<span class="admin-user-badge admin-user-badge--active">Active</span>'
        : '<span class="admin-user-badge admin-user-badge--inactive">Inactive</span>';

      const compCount = item.totalCompetencies ?? (Array.isArray(item.competencies) ? item.competencies.length : 0);

      return `
        <tr>
          <td>
            <strong>${escapeHtml(item.name)}</strong>
            <div class="mt-1">
              <span class="badge bg-light text-secondary border fs-8">
                <i class="bi bi-card-checklist text-success me-1"></i>${compCount} units
              </span>
            </div>
          </td>
          <td>${escapeHtml(NC_LEVEL_LABELS[item.ncLevel] || "Other")}</td>
          <td class="text-end">${formatPeso(item.assessmentFee)}</td>
          <td class="text-center">${Number(item.sortOrder) || 0}</td>
          <td class="text-center">${status}</td>
          <td class="text-end text-nowrap">
            <button type="button" class="btn btn-sm btn-outline-secondary me-1" data-manage-assessment-competencies="${item.id}" title="Manage Assessment Competencies">
              <i class="bi bi-journal-check text-success me-1"></i>Competencies
            </button>
            <button type="button" class="btn btn-sm btn-light me-1" data-edit-assessment="${item.id}">Edit</button>
            <button type="button" class="btn btn-sm btn-outline-danger" data-delete-assessment="${item.id}" title="Delete Assessment">Delete</button>
          </td>
        </tr>`;
    })
    .join("");

  tbody.querySelectorAll("[data-manage-assessment-competencies]").forEach((button) => {
    button.addEventListener("click", () => openAssessmentCompetenciesModal(Number(button.dataset.manageAssessmentCompetencies)));
  });

  tbody.querySelectorAll("[data-edit-assessment]").forEach((button) => {
    button.addEventListener("click", () => openAssessmentModal(Number(button.dataset.editAssessment)));
  });

  tbody.querySelectorAll("[data-delete-assessment]").forEach((button) => {
    button.addEventListener("click", () => deleteAssessment(Number(button.dataset.deleteAssessment)));
  });
}

function showAssessmentError(message) {
  const el = document.getElementById("assessmentFormError");
  if (!el) return;
  if (!message) {
    el.classList.add("d-none");
    el.textContent = "";
  } else {
    el.textContent = message;
    el.classList.remove("d-none");
  }
}

async function openAssessmentModal(assessmentId = null) {
  editingAssessmentId = assessmentId;
  showAssessmentError("");

  const title = document.getElementById("assessmentFormModalLabel");
  const item = assessments.find((row) => row.id === assessmentId);

  if (title) {
    title.innerHTML = item
      ? `<i class="bi bi-pencil-square text-primary me-2"></i>Edit Assessment &amp; Configure Competencies`
      : `<i class="bi bi-plus-circle-fill text-success me-2"></i>Add Assessment &amp; Configure Competencies`;
  }

  document.getElementById("assessmentName").value = item?.name || "";
  document.getElementById("assessmentFee").value = item?.assessmentFee ?? "";
  document.getElementById("assessmentSortOrder").value = item?.sortOrder ?? assessments.length + 1;
  document.getElementById("assessmentIsActive").checked = item ? item.isActive : true;

  resetAssessmentFormManualInputs();

  if (item) {
    if (Array.isArray(item.competencies) && item.competencies.length > 0) {
      assessmentFormCompetencies = item.competencies.map((c) => ({
        id: c.id,
        category: c.category || "core",
        code: c.code || "",
        title: c.title || "",
        nominalHours: c.nominalHours ?? c.nominal_hours ?? 40,
        learningOutcomes: Array.isArray(c.learningOutcomes) ? c.learningOutcomes : (c.learning_outcomes || []),
        sortOrder: c.sortOrder || c.sort_order || 0,
      }));
      updateAssessmentFormCompCounts();
      renderAssessmentFormCompsTable();
    } else {
      try {
        const compData = await apiRequest(`/admin/api/assessments/${assessmentId}/competencies/`);
        assessmentFormCompetencies = (compData.competencies || []).map((c) => ({
          id: c.id,
          category: c.category || "core",
          code: c.code || "",
          title: c.title || "",
          nominalHours: c.nominalHours ?? c.nominal_hours ?? 40,
          learningOutcomes: Array.isArray(c.learningOutcomes) ? c.learningOutcomes : (c.learning_outcomes || []),
          sortOrder: c.sortOrder || c.sort_order || 0,
        }));
      } catch {
        assessmentFormCompetencies = [];
      }
      updateAssessmentFormCompCounts();
      renderAssessmentFormCompsTable();
    }
  } else {
    assessmentFormCompetencies = [];
    updateAssessmentFormCompCounts();
    renderAssessmentFormCompsTable();
  }

  assessmentModal?.show();
}

async function saveAssessment() {
  const name = (document.getElementById("assessmentName")?.value || "").trim();
  const fee = document.getElementById("assessmentFee")?.value;
  const sortOrder = document.getElementById("assessmentSortOrder")?.value;
  const isActive = document.getElementById("assessmentIsActive")?.checked;

  if (!name) {
    showAssessmentError("Assessment name is required.");
    return;
  }
  if (fee === "" || fee === null || isNaN(Number(fee)) || Number(fee) < 0) {
    showAssessmentError("Please enter a valid assessment fee (cannot be negative).");
    return;
  }

  const payload = {
    name,
    assessment_fee: fee,
    sort_order: sortOrder,
    is_active: isActive,
    competencies: assessmentFormCompetencies.map((c, idx) => ({
      category: c.category,
      code: c.code,
      title: c.title,
      nominal_hours: c.nominalHours,
      learning_outcomes: c.learningOutcomes,
      sort_order: idx + 1,
    })),
  };

  const saveBtn = document.getElementById("saveAssessmentButton");
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>Saving...';
  }

  try {
    if (editingAssessmentId) {
      const data = await apiRequest(`/admin/api/assessments/${editingAssessmentId}/`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      assessments = assessments.map((row) => (row.id === editingAssessmentId ? data.assessment : row));
      showAlert("Assessment and competencies updated successfully.");
    } else {
      const data = await apiRequest("/admin/api/assessments/create/", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      assessments.push(data.assessment);
      assessments.sort((a, b) => (a.sortOrder - b.sortOrder) || a.name.localeCompare(b.name));
      showAlert("Assessment and competencies added successfully.");
    }

    assessmentModal?.hide();
    renderAssessmentsTable();
  } catch (error) {
    showAssessmentError(error.message);
  } finally {
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.innerHTML = '<i class="bi bi-check-circle-fill me-1"></i>Save Assessment &amp; Competencies';
    }
  }
}

async function deleteAssessment(assessmentId) {
  const item = assessments.find((a) => a.id === assessmentId);
  const name = item ? item.name : "this assessment";
  const confirmed = await showConfirmModal({
    title: "Delete Assessment",
    message: `Are you sure you want to delete "${name}" from the assessment list?`,
    subtext: "This action cannot be undone.",
    confirmText: "Delete",
    confirmClass: "btn-danger",
  });
  if (!confirmed) {
    return;
  }
  try {
    await apiRequest(`/admin/api/assessments/${assessmentId}/delete/`, {
      method: "POST",
    });
    assessments = assessments.filter((a) => a.id !== assessmentId);
    renderAssessmentsTable();
    showAlert(`Assessment "${name}" deleted successfully.`);
  } catch (error) {
    showAlert(error.message, "danger");
  }
}

function fillGeneralSettings(settings) {
  document.getElementById("fiscalYearLabel").value = settings.fiscalYearLabel || "";
  document.getElementById("registrationFee").value = settings.registrationFee ?? "";
  document.getElementById("enrollmentOpen").checked = settings.enrollmentOpen !== false;
  const minEl = document.getElementById("minBatchStudents");
  const maxEl = document.getElementById("maxBatchStudents");
  if (minEl) minEl.value = settings.minBatchStudents ?? 3;
  if (maxEl) maxEl.value = settings.maxBatchStudents ?? 25;
  fillEvaluationSettings(settings);
}

function fillEvaluationSettings(settings) {
  const startInput = document.getElementById("evaluationStartDate");
  const endInput = document.getElementById("evaluationEndDate");
  const instrInput = document.getElementById("evaluationInstructions");

  if (startInput) startInput.value = settings.evaluationStartDate || "";
  if (endInput) endInput.value = settings.evaluationEndDate || "";
  if (instrInput) instrInput.value = settings.evaluationInstructions || "";

  updateEvaluationStatusDisplay(settings);
}

function updateEvaluationStatusDisplay(settings) {
  const badgeContainer = document.getElementById("evaluationStatusBadgeContainer");
  const summaryEl = document.getElementById("evaluationScheduleSummary");

  const badgeClass = settings.evaluationBadgeClass || "bg-secondary";
  const badgeText = settings.evaluationBadgeText || "No Schedule Set";
  const message = settings.evaluationMessage || "Trainer evaluation is currently disabled.";
  const period = settings.evaluationFormattedPeriod;

  if (badgeContainer) {
    badgeContainer.innerHTML = `<span class="badge ${badgeClass} px-3 py-2 fs-7">${escapeHtml(badgeText)}</span>`;
  }

  if (summaryEl) {
    let summaryText = escapeHtml(message);
    if (period && period !== "No schedule set") {
      summaryText += ` (Schedule: ${escapeHtml(period)})`;
    }
    summaryEl.innerHTML = `<i class="bi bi-info-circle me-1"></i><span>${summaryText}</span>`;
  }
}

async function saveEvaluationSchedule() {
  const startDate = document.getElementById("evaluationStartDate")?.value || "";
  const endDate = document.getElementById("evaluationEndDate")?.value || "";
  const instructions = document.getElementById("evaluationInstructions")?.value.trim() || "";

  if (startDate && endDate && startDate > endDate) {
    showAlert("Evaluation start date cannot be after end date.", "danger");
    return;
  }

  const payload = {
    evaluation_start_date: startDate,
    evaluation_end_date: endDate,
    evaluation_instructions: instructions,
  };

  try {
    const res = await apiRequest("/admin/api/system-settings/update/", {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
    showAlert("Trainer evaluation schedule saved successfully.");
    if (res?.settings) {
      fillEvaluationSettings(res.settings);
    } else {
      await loadSettings();
    }
  } catch (error) {
    showAlert(error.message, "danger");
  }
}

function clearEvaluationSchedule() {
  const startInput = document.getElementById("evaluationStartDate");
  const endInput = document.getElementById("evaluationEndDate");
  if (startInput) startInput.value = "";
  if (endInput) endInput.value = "";
  showAlert("Evaluation schedule dates cleared. Click 'Save Evaluation Schedule' to apply.", "info");
}

// -----------------------------------------------------------------------------
// Program Form Modal Competency Helpers (Integrated Setup)
// -----------------------------------------------------------------------------

function updateProgFormCompCounts() {
  const allCount = progFormCompetencies.length;
  const basicCount = progFormCompetencies.filter((c) => c.category === "basic").length;
  const commonCount = progFormCompetencies.filter((c) => c.category === "common").length;
  const coreCount = progFormCompetencies.filter((c) => c.category === "core").length;

  const elAll = document.getElementById("progFormCountAll");
  const elBasic = document.getElementById("progFormCountBasic");
  const elCommon = document.getElementById("progFormCountCommon");
  const elCore = document.getElementById("progFormCountCore");

  if (elAll) elAll.textContent = allCount;
  if (elBasic) elBasic.textContent = basicCount;
  if (elCommon) elCommon.textContent = commonCount;
  if (elCore) elCore.textContent = coreCount;
}

function resetProgFormManualInputs() {
  const editIndex = document.getElementById("progFormManualEditIndex");
  if (editIndex) editIndex.value = -1;

  const titleEl = document.getElementById("progFormManualTitle");
  if (titleEl) titleEl.textContent = "Add / Configure Competency Unit";

  const btnText = document.getElementById("progFormApplyBtnText");
  if (btnText) btnText.textContent = "Add Unit";

  const codeInput = document.getElementById("progFormManualCode");
  const titleInput = document.getElementById("progFormManualTitleInput");
  const hoursInput = document.getElementById("progFormManualHours");
  const outcomesInput = document.getElementById("progFormManualOutcomes");

  if (codeInput) codeInput.value = "";
  if (titleInput) titleInput.value = "";
  if (hoursInput) hoursInput.value = 40;
  if (outcomesInput) outcomesInput.value = "";

  updateProgFormLoCountBadge();

  if (typeof updateProgFormManualAddButtonState === "function") {
    updateProgFormManualAddButtonState();
  }
}

function showProgFormManualCard(comp = null, index = -1) {
  const editIndex = document.getElementById("progFormManualEditIndex");
  if (editIndex) editIndex.value = index;

  const titleEl = document.getElementById("progFormManualTitle");
  if (titleEl) titleEl.textContent = comp ? `Edit Unit: ${comp.title}` : "Add / Configure Competency Unit";

  const btnText = document.getElementById("progFormApplyBtnText");
  if (btnText) btnText.textContent = comp ? "Update Unit" : "Add Unit";

  const catSelect = document.getElementById("progFormTargetCategory");
  if (catSelect && comp?.category) {
    catSelect.value = comp.category;
  }

  const codeInput = document.getElementById("progFormManualCode");
  const titleInput = document.getElementById("progFormManualTitleInput");
  const hoursInput = document.getElementById("progFormManualHours");
  const outcomesInput = document.getElementById("progFormManualOutcomes");

  if (codeInput) codeInput.value = comp?.code || "";
  if (titleInput) {
    titleInput.value = comp?.title || "";
    titleInput.focus();
  }
  if (hoursInput) hoursInput.value = comp?.nominalHours ?? 40;

  if (outcomesInput) {
    const los = comp?.learningOutcomes || [];
    outcomesInput.value = Array.isArray(los) ? los.join("\n") : "";
  }

  updateProgFormLoCountBadge();

  if (typeof updateProgFormManualAddButtonState === "function") {
    updateProgFormManualAddButtonState();
  }

  const card = document.getElementById("progFormManualCard");
  card?.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function applyProgFormManualUnit() {
  const titleInput = document.getElementById("progFormManualTitleInput");
  const title = (titleInput?.value || "").trim();
  if (!title) {
    alert("Please enter a competency title / descriptor.");
    titleInput?.focus();
    return;
  }
  const category = document.getElementById("progFormTargetCategory")?.value || "core";
  const code = (document.getElementById("progFormManualCode")?.value || "").trim();
  const nominalHours = parseInt(document.getElementById("progFormManualHours")?.value, 10) || 0;
  const rawOutcomes = document.getElementById("progFormManualOutcomes")?.value || "";
  const learningOutcomes = rawOutcomes
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

  const index = parseInt(document.getElementById("progFormManualEditIndex")?.value, 10);
  if (index >= 0 && index < progFormCompetencies.length) {
    progFormCompetencies[index] = {
      ...progFormCompetencies[index],
      category,
      code,
      title,
      nominalHours,
      learningOutcomes,
    };
  } else {
    progFormCompetencies.push({
      id: null,
      category,
      code,
      title,
      nominalHours,
      learningOutcomes,
      sortOrder: progFormCompetencies.length + 1,
    });
  }

  resetProgFormManualInputs();
  updateProgFormCompCounts();
  renderProgFormCompsTable();
}

function renderProgFormCompsTable() {
  const tbody = document.getElementById("progFormCompsTableBody");
  if (!tbody) return;

  if (!progFormCompetencies.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" class="text-center text-muted py-4">No competencies added yet. Enter manually above.</td>
      </tr>`;
    return;
  }

  const categoryBadges = {
    basic: '<span class="badge bg-success-subtle text-success border border-success-subtle">Basic</span>',
    common: '<span class="badge bg-primary-subtle text-primary border border-primary-subtle">Common</span>',
    core: '<span class="badge bg-warning-subtle text-dark border border-warning-subtle">Core</span>',
  };

  tbody.innerHTML = progFormCompetencies
    .map((comp, idx) => {
      const catBadge = categoryBadges[comp.category] || categoryBadges.core;
      const loCount = (comp.learningOutcomes || []).length;
      const loTooltip = escapeHtml((comp.learningOutcomes || []).join("\n") || "No LOs defined");

      return `
        <tr>
          <td class="text-center text-muted small fw-bold">${idx + 1}</td>
          <td>${catBadge}</td>
          <td><code class="small text-dark">${escapeHtml(comp.code || "—")}</code></td>
          <td><strong>${escapeHtml(comp.title)}</strong></td>
          <td class="text-center"><span class="badge bg-light text-dark border">${comp.nominalHours || 0} hrs</span></td>
          <td class="text-center">
            <button type="button" class="btn btn-sm p-0 border-0 bg-transparent" data-edit-prog-comp="${idx}" title="Click to view/edit LOs:&#10;${loTooltip}">
              <span class="badge ${loCount > 0 ? 'bg-success-subtle text-success border border-success-subtle' : 'bg-secondary-subtle text-secondary'}">${loCount} LOs</span>
            </button>
          </td>
          <td class="text-end text-nowrap">
            <button type="button" class="btn btn-sm btn-link text-secondary p-1" data-move-prog-up="${idx}" title="Move Up" ${idx === 0 ? "disabled" : ""}>
              <i class="bi bi-arrow-up"></i>
            </button>
            <button type="button" class="btn btn-sm btn-link text-secondary p-1" data-move-prog-down="${idx}" title="Move Down" ${idx === progFormCompetencies.length - 1 ? "disabled" : ""}>
              <i class="bi bi-arrow-down"></i>
            </button>
            <button type="button" class="btn btn-sm btn-link text-primary p-1" data-edit-prog-comp="${idx}" title="Edit Unit">
              <i class="bi bi-pencil"></i>
            </button>
            <button type="button" class="btn btn-sm btn-link text-danger p-1" data-delete-prog-comp="${idx}" title="Remove Unit">
              <i class="bi bi-trash"></i>
            </button>
          </td>
        </tr>`;
    })
    .join("");

  tbody.querySelectorAll("[data-move-prog-up]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.moveProgUp);
      if (idx > 0) {
        const temp = progFormCompetencies[idx];
        progFormCompetencies[idx] = progFormCompetencies[idx - 1];
        progFormCompetencies[idx - 1] = temp;
        renderProgFormCompsTable();
      }
    });
  });

  tbody.querySelectorAll("[data-move-prog-down]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.moveProgDown);
      if (idx < progFormCompetencies.length - 1) {
        const temp = progFormCompetencies[idx];
        progFormCompetencies[idx] = progFormCompetencies[idx + 1];
        progFormCompetencies[idx + 1] = temp;
        renderProgFormCompsTable();
      }
    });
  });

  tbody.querySelectorAll("[data-edit-prog-comp]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.editProgComp);
      showProgFormManualCard(progFormCompetencies[idx], idx);
    });
  });

  tbody.querySelectorAll("[data-delete-prog-comp]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.deleteProgComp);
      progFormCompetencies.splice(idx, 1);
      updateProgFormCompCounts();
      renderProgFormCompsTable();
    });
  });
}

// -----------------------------------------------------------------------------
// Assessment Form Modal Competency Helpers (Integrated Setup)
// -----------------------------------------------------------------------------

function updateAssessmentFormCompCounts() {
  const allCount = assessmentFormCompetencies.length;
  const basicCount = assessmentFormCompetencies.filter((c) => c.category === "basic").length;
  const commonCount = assessmentFormCompetencies.filter((c) => c.category === "common").length;
  const coreCount = assessmentFormCompetencies.filter((c) => c.category === "core").length;

  const elAll = document.getElementById("assessmentFormCountAll");
  const elBasic = document.getElementById("assessmentFormCountBasic");
  const elCommon = document.getElementById("assessmentFormCountCommon");
  const elCore = document.getElementById("assessmentFormCountCore");

  if (elAll) elAll.textContent = allCount;
  if (elBasic) elBasic.textContent = basicCount;
  if (elCommon) elCommon.textContent = commonCount;
  if (elCore) elCore.textContent = coreCount;
}

function updateAssessmentFormLoCountBadge() {
  const textarea = document.getElementById("assessmentFormManualOutcomes");
  const badge = document.getElementById("assessmentFormLoCountBadge");
  if (!textarea || !badge) return;
  const lines = (textarea.value || "")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  badge.textContent = `${lines.length} LOs`;
}

function resetAssessmentFormManualInputs() {
  const editIndex = document.getElementById("assessmentFormManualEditIndex");
  if (editIndex) editIndex.value = -1;

  const titleEl = document.getElementById("assessmentFormManualTitle");
  if (titleEl) titleEl.textContent = "Add / Configure Competency Unit";

  const btnText = document.getElementById("assessmentFormApplyBtnText");
  if (btnText) btnText.textContent = "Add Unit";

  const codeInput = document.getElementById("assessmentFormManualCode");
  const titleInput = document.getElementById("assessmentFormManualTitleInput");
  const hoursInput = document.getElementById("assessmentFormManualHours");
  const outcomesInput = document.getElementById("assessmentFormManualOutcomes");

  if (codeInput) codeInput.value = "";
  if (titleInput) titleInput.value = "";
  if (hoursInput) hoursInput.value = 40;
  if (outcomesInput) outcomesInput.value = "";

  updateAssessmentFormLoCountBadge();
}

function showAssessmentFormManualCard(comp = null, index = -1) {
  const editIndex = document.getElementById("assessmentFormManualEditIndex");
  if (editIndex) editIndex.value = index;

  const titleEl = document.getElementById("assessmentFormManualTitle");
  if (titleEl) titleEl.textContent = comp ? `Edit Unit: ${comp.title}` : "Add / Configure Competency Unit";

  const btnText = document.getElementById("assessmentFormApplyBtnText");
  if (btnText) btnText.textContent = comp ? "Update Unit" : "Add Unit";

  const catSelect = document.getElementById("assessmentFormTargetCategory");
  if (catSelect && comp?.category) {
    catSelect.value = comp.category;
  }

  const codeInput = document.getElementById("assessmentFormManualCode");
  const titleInput = document.getElementById("assessmentFormManualTitleInput");
  const hoursInput = document.getElementById("assessmentFormManualHours");
  const outcomesInput = document.getElementById("assessmentFormManualOutcomes");

  if (codeInput) codeInput.value = comp?.code || "";
  if (titleInput) {
    titleInput.value = comp?.title || "";
    titleInput.focus();
  }
  if (hoursInput) hoursInput.value = comp?.nominalHours ?? 40;

  if (outcomesInput) {
    const los = comp?.learningOutcomes || [];
    outcomesInput.value = Array.isArray(los) ? los.join("\n") : "";
  }

  updateAssessmentFormLoCountBadge();

  const card = document.getElementById("assessmentFormManualCard");
  card?.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function applyAssessmentFormManualUnit() {
  const titleInput = document.getElementById("assessmentFormManualTitleInput");
  const title = (titleInput?.value || "").trim();
  if (!title) {
    alert("Please enter a competency title / descriptor.");
    titleInput?.focus();
    return;
  }
  const category = document.getElementById("assessmentFormTargetCategory")?.value || "core";
  const code = (document.getElementById("assessmentFormManualCode")?.value || "").trim();
  const nominalHours = parseInt(document.getElementById("assessmentFormManualHours")?.value, 10) || 0;
  const rawOutcomes = document.getElementById("assessmentFormManualOutcomes")?.value || "";
  const learningOutcomes = rawOutcomes
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

  const index = parseInt(document.getElementById("assessmentFormManualEditIndex")?.value, 10);
  if (index >= 0 && index < assessmentFormCompetencies.length) {
    assessmentFormCompetencies[index] = {
      ...assessmentFormCompetencies[index],
      category,
      code,
      title,
      nominalHours,
      learningOutcomes,
    };
  } else {
    assessmentFormCompetencies.push({
      id: null,
      category,
      code,
      title,
      nominalHours,
      learningOutcomes,
      sortOrder: assessmentFormCompetencies.length + 1,
    });
  }

  resetAssessmentFormManualInputs();
  updateAssessmentFormCompCounts();
  renderAssessmentFormCompsTable();
}

function renderAssessmentFormCompsTable() {
  const tbody = document.getElementById("assessmentFormCompsTableBody");
  if (!tbody) return;

  if (!assessmentFormCompetencies.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" class="text-center text-muted py-4">No competencies added yet. Enter manually above or import from PDF.</td>
      </tr>`;
    return;
  }

  const categoryBadges = {
    basic: '<span class="badge bg-success-subtle text-success border border-success-subtle">Basic</span>',
    common: '<span class="badge bg-primary-subtle text-primary border border-primary-subtle">Common</span>',
    core: '<span class="badge bg-warning-subtle text-dark border border-warning-subtle">Core</span>',
  };

  tbody.innerHTML = assessmentFormCompetencies
    .map((comp, idx) => {
      const catBadge = categoryBadges[comp.category] || categoryBadges.core;
      const loCount = (comp.learningOutcomes || []).length;
      const loTooltip = escapeHtml((comp.learningOutcomes || []).join("\n") || "No LOs defined");

      return `
        <tr>
          <td class="text-center text-muted small fw-bold">${idx + 1}</td>
          <td>${catBadge}</td>
          <td><code class="small text-dark">${escapeHtml(comp.code || "—")}</code></td>
          <td><strong>${escapeHtml(comp.title)}</strong></td>
          <td class="text-center"><span class="badge bg-light text-dark border">${comp.nominalHours || 0} hrs</span></td>
          <td class="text-center">
            <button type="button" class="btn btn-sm p-0 border-0 bg-transparent" data-edit-assessment-comp="${idx}" title="Click to view/edit LOs:&#10;${loTooltip}">
              <span class="badge ${loCount > 0 ? 'bg-success-subtle text-success border border-success-subtle' : 'bg-secondary-subtle text-secondary'}">${loCount} LOs</span>
            </button>
          </td>
          <td class="text-end text-nowrap">
            <button type="button" class="btn btn-sm btn-link text-secondary p-1" data-move-assessment-up="${idx}" title="Move Up" ${idx === 0 ? "disabled" : ""}>
              <i class="bi bi-arrow-up"></i>
            </button>
            <button type="button" class="btn btn-sm btn-link text-secondary p-1" data-move-assessment-down="${idx}" title="Move Down" ${idx === assessmentFormCompetencies.length - 1 ? "disabled" : ""}>
              <i class="bi bi-arrow-down"></i>
            </button>
            <button type="button" class="btn btn-sm btn-link text-primary p-1" data-edit-assessment-comp="${idx}" title="Edit Unit">
              <i class="bi bi-pencil"></i>
            </button>
            <button type="button" class="btn btn-sm btn-link text-danger p-1" data-delete-assessment-comp="${idx}" title="Remove Unit">
              <i class="bi bi-trash"></i>
            </button>
          </td>
        </tr>`;
    })
    .join("");

  tbody.querySelectorAll("[data-move-assessment-up]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.moveAssessmentUp);
      if (idx > 0) {
        const temp = assessmentFormCompetencies[idx];
        assessmentFormCompetencies[idx] = assessmentFormCompetencies[idx - 1];
        assessmentFormCompetencies[idx - 1] = temp;
        renderAssessmentFormCompsTable();
      }
    });
  });

  tbody.querySelectorAll("[data-move-assessment-down]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.moveAssessmentDown);
      if (idx < assessmentFormCompetencies.length - 1) {
        const temp = assessmentFormCompetencies[idx];
        assessmentFormCompetencies[idx] = assessmentFormCompetencies[idx + 1];
        assessmentFormCompetencies[idx + 1] = temp;
        renderAssessmentFormCompsTable();
      }
    });
  });

  tbody.querySelectorAll("[data-edit-assessment-comp]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.editAssessmentComp);
      showAssessmentFormManualCard(assessmentFormCompetencies[idx], idx);
    });
  });

  tbody.querySelectorAll("[data-delete-assessment-comp]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.deleteAssessmentComp);
      assessmentFormCompetencies.splice(idx, 1);
      updateAssessmentFormCompCounts();
      renderAssessmentFormCompsTable();
    });
  });
}

async function openAssessmentCompetenciesModal(assessmentId) {
  currentCompAssessment = assessments.find((a) => a.id === assessmentId);
  currentCompProgram = null;
  const badgeEl = document.getElementById("compModalProgramBadge");
  if (badgeEl) badgeEl.textContent = currentCompAssessment ? `${currentCompAssessment.name} (Assessment Only)` : `Assessment #${assessmentId}`;

  resetCustomCompInputs();
  showCompAlert("");

  try {
    const compData = await apiRequest(`/admin/api/assessments/${assessmentId}/competencies/`);
    currentCompetencies = (compData.competencies || []).map((c) => ({
      id: c.id,
      category: c.category || "core",
      code: c.code || "",
      title: c.title || "",
      nominalHours: c.nominalHours || c.nominal_hours || 0,
      learningOutcomes: Array.isArray(c.learningOutcomes) ? c.learningOutcomes : (c.learning_outcomes || []),
      sortOrder: c.sortOrder || c.sort_order || 0,
    }));

    activeCompCategoryFilter = "all";
    updateCategoryFilterButtons();
    updateCompCountBadges();
    renderCompetenciesTable();
    compModal?.show();
  } catch (error) {
    showAlert(`Could not load competencies: ${error.message}`, "danger");
  }
}

async function openProgramModal(programId = null) {
  editingProgramId = programId;
  showProgramError("");
  resetProgFormManualInputs();

  const title = document.getElementById("programFormModalLabel");
  const program = programs.find((row) => row.id === programId);

  if (title) {
    title.innerHTML = program
      ? `<i class="bi bi-pencil-square text-primary me-2"></i>Edit Program &amp; Competencies`
      : `<i class="bi bi-plus-circle-fill text-success me-2"></i>Add Program &amp; Configure Competencies`;
  }

  document.getElementById("programName").value = program?.name || "";
  document.getElementById("programTrainingFee").value = program?.trainingFee ?? "";
  document.getElementById("programSortOrder").value = program?.sortOrder ?? programs.length + 1;
  const minBatchEl = document.getElementById("programMinBatch");
  const maxBatchEl = document.getElementById("programMaxBatch");
  if (minBatchEl) minBatchEl.value = program?.minBatchStudents ?? (document.getElementById("minBatchStudents")?.value || 3);
  if (maxBatchEl) maxBatchEl.value = program?.maxBatchStudents ?? (document.getElementById("maxBatchStudents")?.value || 25);
  document.getElementById("programIsActive").checked = program ? program.isActive : true;

  // Set target category dropdown default
  const targetCatEl = document.getElementById("progFormTargetCategory");
  if (targetCatEl) targetCatEl.value = "core";

  if (programId) {
    // Editing existing program: load its competencies
    try {
      const compData = await apiRequest(`/admin/api/programs/${programId}/competencies/`);
      progFormCompetencies = (compData.competencies || []).map((c) => ({
        id: c.id,
        category: c.category || "core",
        code: c.code || "",
        title: c.title || "",
        nominalHours: c.nominalHours || c.nominal_hours || 0,
        learningOutcomes: Array.isArray(c.learningOutcomes) ? c.learningOutcomes : (c.learning_outcomes || []),
        sortOrder: c.sortOrder || c.sort_order || 0,
      }));
    } catch {
      progFormCompetencies = [];
    }
  } else {
    // Adding new program: starts completely empty for manual competency registration
    progFormCompetencies = [];
  }

  updateProgFormCompCounts();
  renderProgFormCompsTable();
  updateSaveProgramButtonState();
  updateProgFormManualAddButtonState();
  programModal?.show();
}

function updateSaveProgramButtonState() {
  const saveBtn = document.getElementById("saveProgramButton");
  if (!saveBtn) return;

  const name = (document.getElementById("programName")?.value || "").trim();
  const fee = (document.getElementById("programTrainingFee")?.value || "").trim();
  const order = (document.getElementById("programSortOrder")?.value || "").trim();

  const isNameFilled = name.length > 0;
  const isFeeFilled = fee.length > 0 && !isNaN(Number(fee)) && Number(fee) >= 0;
  const isOrderFilled = order.length > 0 && !isNaN(Number(order)) && Number(order) >= 0;

  const allFilled = isNameFilled && isFeeFilled && isOrderFilled;

  saveBtn.disabled = !allFilled;

  if (!allFilled) {
    const missing = [];
    if (!isNameFilled) missing.push("Program Name");
    if (!isFeeFilled) missing.push("Training Fee (₱)");
    if (!isOrderFilled) missing.push("Display Order");
    saveBtn.title = `Please fill up all required fields: ${missing.join(", ")}`;
    saveBtn.classList.add("disabled");
  } else {
    saveBtn.removeAttribute("title");
    saveBtn.classList.remove("disabled");
  }
}

function updateProgFormManualAddButtonState() {
  const addBtn = document.getElementById("btnProgFormApplyManual");
  if (!addBtn) return;
  const title = (document.getElementById("progFormManualTitleInput")?.value || "").trim();
  addBtn.disabled = !title;
  if (!title) {
    addBtn.classList.add("disabled");
    addBtn.title = "Enter a competency title / descriptor first";
  } else {
    addBtn.classList.remove("disabled");
    addBtn.removeAttribute("title");
  }
}

function updateProgFormLoCountBadge() {
  const val = document.getElementById("progFormManualOutcomes")?.value || "";
  const lines = val.split("\n").map((s) => s.trim()).filter(Boolean);
  const badge = document.getElementById("progFormLoCountBadge");
  if (badge) {
    badge.textContent = `${lines.length} LO${lines.length === 1 ? "" : "s"}`;
    if (lines.length > 0) {
      badge.className = "badge bg-success-subtle text-success border border-success-subtle ms-1";
    } else {
      badge.className = "badge bg-secondary-subtle text-secondary ms-1";
    }
  }
}

function updateCustomCompLoCountBadge() {
  const val = document.getElementById("customCompOutcomes")?.value || "";
  const lines = val.split("\n").map((s) => s.trim()).filter(Boolean);
  const badge = document.getElementById("customCompLoCountBadge");
  if (badge) {
    badge.textContent = `${lines.length} LO${lines.length === 1 ? "" : "s"}`;
    if (lines.length > 0) {
      badge.className = "badge bg-primary-subtle text-primary border border-primary-subtle ms-1";
    } else {
      badge.className = "badge bg-secondary-subtle text-secondary ms-1";
    }
  }
}

async function saveProgram() {
  const name = document.getElementById("programName").value.trim();
  const fee = document.getElementById("programTrainingFee").value;
  if (!name) {
    showProgramError("Please enter a program name.");
    return;
  }
  if (fee === "" || Number(fee) < 0) {
    showProgramError("Please enter a valid training fee.");
    return;
  }

  const minBatch = parseInt(document.getElementById("programMinBatch")?.value || "3", 10);
  const maxBatch = parseInt(document.getElementById("programMaxBatch")?.value || "25", 10);
  if (!Number.isFinite(minBatch) || minBatch < 1) {
    showProgramError("Min students per batch must be at least 1.");
    return;
  }
  if (!Number.isFinite(maxBatch) || maxBatch < 1) {
    showProgramError("Max students per batch must be at least 1.");
    return;
  }
  if (minBatch > maxBatch) {
    showProgramError("Min students per batch cannot exceed max slots.");
    return;
  }

  const payload = {
    name,
    training_fee: fee,
    min_batch_students: minBatch,
    max_batch_students: maxBatch,
    sort_order: document.getElementById("programSortOrder").value,
    is_active: document.getElementById("programIsActive").checked,
    competencies: progFormCompetencies.map((c, idx) => ({
      category: c.category,
      code: c.code,
      title: c.title,
      nominal_hours: c.nominalHours,
      learning_outcomes: c.learningOutcomes,
      sort_order: idx + 1,
    })),
  };

  const saveBtn = document.getElementById("saveProgramButton");
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>Saving Program &amp; Sheets...';
  }

  try {
    if (editingProgramId) {
      const data = await apiRequest(`/admin/api/programs/${editingProgramId}/`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      programs = programs.map((row) => (row.id === editingProgramId ? data.program : row));
    } else {
      const data = await apiRequest("/admin/api/programs/create/", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      programs.push(data.program);
      programs.sort((a, b) => (a.sortOrder - b.sortOrder) || a.name.localeCompare(b.name));
    }

    programModal?.hide();
    renderProgramsTable();
    showAlert(editingProgramId ? "Program and competencies updated." : "Program registered and competencies configured successfully.");
  } catch (error) {
    showProgramError(error.message);
  } finally {
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.innerHTML = '<i class="bi bi-check-circle-fill me-1"></i>Save Program &amp; Competencies';
    }
  }
}

// -----------------------------------------------------------------------------
// Standalone Program Competencies Management Modal
// -----------------------------------------------------------------------------

function updateCompCountBadges() {
  const allCount = currentCompetencies.length;
  const basicCount = currentCompetencies.filter((c) => c.category === "basic").length;
  const commonCount = currentCompetencies.filter((c) => c.category === "common").length;
  const coreCount = currentCompetencies.filter((c) => c.category === "core").length;

  const elAll = document.getElementById("compCountAll");
  const elBasic = document.getElementById("compCountBasic");
  const elCommon = document.getElementById("compCountCommon");
  const elCore = document.getElementById("compCountCore");

  if (elAll) elAll.textContent = allCount;
  if (elBasic) elBasic.textContent = basicCount;
  if (elCommon) elCommon.textContent = commonCount;
  if (elCore) elCore.textContent = coreCount;
}

function updateCategoryFilterButtons() {
  document.querySelectorAll(".comp-filter-btn").forEach((btn) => {
    const cat = btn.dataset.category;
    if (cat === activeCompCategoryFilter) {
      btn.classList.add("active");
    } else {
      btn.classList.remove("active");
    }
  });
}

function resetCustomCompInputs() {
  const editIndex = document.getElementById("editCompIndex");
  if (editIndex) editIndex.value = -1;

  const titleEl = document.getElementById("customCompTitle");
  if (titleEl) titleEl.textContent = "Add / Configure Competency Unit";

  const btnText = document.getElementById("customCompBtnText");
  if (btnText) btnText.textContent = "Add Unit";

  const codeInput = document.getElementById("customCompCode");
  const titleInput = document.getElementById("customCompName");
  const hoursInput = document.getElementById("customCompHours");
  const outcomesInput = document.getElementById("customCompOutcomes");

  if (codeInput) codeInput.value = "";
  if (titleInput) titleInput.value = "";
  if (hoursInput) hoursInput.value = 40;
  if (outcomesInput) outcomesInput.value = "";

  updateCustomCompLoCountBadge();
}

function showCustomCompForm(comp = null, index = -1) {
  const editIndex = document.getElementById("editCompIndex");
  if (editIndex) editIndex.value = index;

  const titleEl = document.getElementById("customCompTitle");
  if (titleEl) titleEl.textContent = comp ? `Edit Unit: ${comp.title}` : "Add / Configure Competency Unit";

  const btnText = document.getElementById("customCompBtnText");
  if (btnText) btnText.textContent = comp ? "Update Unit" : "Add Unit";

  const catSelect = document.getElementById("compQuickCategory");
  if (catSelect && comp?.category) {
    catSelect.value = comp.category;
  }

  const codeInput = document.getElementById("customCompCode");
  const titleInput = document.getElementById("customCompName");
  const hoursInput = document.getElementById("customCompHours");
  const outcomesInput = document.getElementById("customCompOutcomes");

  if (codeInput) codeInput.value = comp?.code || "";
  if (titleInput) {
    titleInput.value = comp?.title || "";
    titleInput.focus();
  }
  if (hoursInput) hoursInput.value = comp?.nominalHours ?? 40;

  if (outcomesInput) {
    const los = comp?.learningOutcomes || [];
    outcomesInput.value = Array.isArray(los) ? los.join("\n") : "";
  }

  updateCustomCompLoCountBadge();

  const card = document.getElementById("customCompCard");
  card?.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function applyCustomComp() {
  const titleInput = document.getElementById("customCompName");
  const title = (titleInput?.value || "").trim();
  if (!title) {
    alert("Please enter a competency title / descriptor.");
    titleInput?.focus();
    return;
  }
  const category = document.getElementById("compQuickCategory")?.value || "core";
  const code = (document.getElementById("customCompCode")?.value || "").trim();
  const nominalHours = parseInt(document.getElementById("customCompHours")?.value, 10) || 0;
  const rawOutcomes = document.getElementById("customCompOutcomes")?.value || "";
  const learningOutcomes = rawOutcomes
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

  const index = parseInt(document.getElementById("editCompIndex")?.value, 10);
  if (index >= 0 && index < currentCompetencies.length) {
    currentCompetencies[index] = {
      ...currentCompetencies[index],
      category,
      code,
      title,
      nominalHours,
      learningOutcomes,
    };
  } else {
    currentCompetencies.push({
      id: null,
      category,
      code,
      title,
      nominalHours,
      learningOutcomes,
      sortOrder: currentCompetencies.length + 1,
    });
  }

  resetCustomCompInputs();
  updateCompCountBadges();
  renderCompetenciesTable();
}

function renderCompetenciesTable() {
  const tbody = document.getElementById("compUnitsTableBody");
  if (!tbody) return;

  const filtered = currentCompetencies
    .map((comp, originalIndex) => ({ comp, originalIndex }))
    .filter(({ comp }) => activeCompCategoryFilter === "all" || comp.category === activeCompCategoryFilter);

  if (!filtered.length) {
    const filterLabel = activeCompCategoryFilter === "all" ? "competencies" : `${activeCompCategoryFilter} competencies`;
    tbody.innerHTML = `
      <tr>
        <td colspan="7" class="text-center text-muted py-4">No ${filterLabel} configured yet. Enter unit details manually above.</td>
      </tr>`;
    return;
  }

  const categoryBadges = {
    basic: '<span class="badge bg-success-subtle text-success border border-success-subtle">Basic</span>',
    common: '<span class="badge bg-primary-subtle text-primary border border-primary-subtle">Common</span>',
    core: '<span class="badge bg-warning-subtle text-dark border border-warning-subtle">Core</span>',
  };

  tbody.innerHTML = filtered
    .map(({ comp, originalIndex }, displayIdx) => {
      const catBadge = categoryBadges[comp.category] || categoryBadges.core;
      const loCount = (comp.learningOutcomes || []).length;
      const loTooltip = escapeHtml((comp.learningOutcomes || []).join("\n") || "No LOs defined");

      return `
        <tr>
          <td class="text-center text-muted small fw-bold">${displayIdx + 1}</td>
          <td>${catBadge}</td>
          <td><code class="small text-dark">${escapeHtml(comp.code || "—")}</code></td>
          <td>
            <strong>${escapeHtml(comp.title)}</strong>
          </td>
          <td class="text-center">
            <span class="badge bg-light text-dark border">${comp.nominalHours || 0} hrs</span>
          </td>
          <td class="text-center">
            <button type="button" class="btn btn-sm p-0 border-0 bg-transparent" data-edit-comp="${originalIndex}" title="Click to view/edit LOs:&#10;${loTooltip}">
              <span class="badge ${loCount > 0 ? 'bg-success-subtle text-success border border-success-subtle' : 'bg-secondary-subtle text-secondary'}">
                ${loCount} LOs
              </span>
            </button>
          </td>
          <td class="text-end text-nowrap">
            <button type="button" class="btn btn-sm btn-link text-secondary p-1" data-move-comp-up="${originalIndex}" title="Move Up" ${originalIndex === 0 ? "disabled" : ""}>
              <i class="bi bi-arrow-up"></i>
            </button>
            <button type="button" class="btn btn-sm btn-link text-secondary p-1" data-move-comp-down="${originalIndex}" title="Move Down" ${originalIndex === currentCompetencies.length - 1 ? "disabled" : ""}>
              <i class="bi bi-arrow-down"></i>
            </button>
            <button type="button" class="btn btn-sm btn-link text-primary p-1" data-edit-comp="${originalIndex}" title="Edit Unit">
              <i class="bi bi-pencil"></i>
            </button>
            <button type="button" class="btn btn-sm btn-link text-danger p-1" data-delete-comp="${originalIndex}" title="Remove Unit">
              <i class="bi bi-trash"></i>
            </button>
          </td>
        </tr>`;
    })
    .join("");

  tbody.querySelectorAll("[data-move-comp-up]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.moveCompUp);
      if (idx > 0) {
        const temp = currentCompetencies[idx];
        currentCompetencies[idx] = currentCompetencies[idx - 1];
        currentCompetencies[idx - 1] = temp;
        renderCompetenciesTable();
      }
    });
  });

  tbody.querySelectorAll("[data-move-comp-down]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.moveCompDown);
      if (idx < currentCompetencies.length - 1) {
        const temp = currentCompetencies[idx];
        currentCompetencies[idx] = currentCompetencies[idx + 1];
        currentCompetencies[idx + 1] = temp;
        renderCompetenciesTable();
      }
    });
  });

  tbody.querySelectorAll("[data-edit-comp]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.editComp);
      showCustomCompForm(currentCompetencies[idx], idx);
    });
  });

  tbody.querySelectorAll("[data-delete-comp]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const idx = Number(btn.dataset.deleteComp);
      const unit = currentCompetencies[idx];
      const confirmed = await showConfirmModal({
        title: "Remove Competency",
        message: `Remove competency "${unit.title}" from this program?`,
        subtext: "This will remove the unit from this qualification.",
        confirmText: "Remove",
        confirmClass: "btn-danger",
      });
      if (confirmed) {
        currentCompetencies.splice(idx, 1);
        updateCompCountBadges();
        renderCompetenciesTable();
      }
    });
  });
}

async function openCompetenciesModal(programId) {
  currentCompProgram = programs.find((p) => p.id === programId);
  currentCompAssessment = null;
  const badgeEl = document.getElementById("compModalProgramBadge");
  if (badgeEl) badgeEl.textContent = currentCompProgram ? currentCompProgram.name : `Program #${programId}`;

  resetCustomCompInputs();
  showCompAlert("");

  try {
    const compData = await apiRequest(`/admin/api/programs/${programId}/competencies/`);
    currentCompetencies = (compData.competencies || []).map((c) => ({
      id: c.id,
      category: c.category || "core",
      code: c.code || "",
      title: c.title || "",
      nominalHours: c.nominalHours || c.nominal_hours || 0,
      learningOutcomes: Array.isArray(c.learningOutcomes) ? c.learningOutcomes : (c.learning_outcomes || []),
      sortOrder: c.sortOrder || c.sort_order || 0,
    }));

    activeCompCategoryFilter = "all";
    updateCategoryFilterButtons();
    updateCompCountBadges();
    renderCompetenciesTable();
    compModal?.show();
  } catch (error) {
    showAlert(`Could not load competencies: ${error.message}`, "danger");
  }
}

async function saveAllProgramCompetencies() {
  if (!currentCompProgram && !currentCompAssessment) return;

  const payload = {
    competencies: currentCompetencies.map((c, idx) => ({
      category: c.category,
      code: c.code,
      title: c.title,
      nominal_hours: c.nominalHours,
      learning_outcomes: c.learningOutcomes,
      sort_order: idx + 1,
    })),
  };

  const saveBtn = document.getElementById("btnSaveProgramCompetencies");
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>Saving...';
  }

  try {
    if (currentCompProgram) {
      await apiRequest(`/admin/api/programs/${currentCompProgram.id}/competencies/`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      showAlert(`Competencies for "${currentCompProgram.name}" updated successfully.`);
    } else if (currentCompAssessment) {
      await apiRequest(`/admin/api/assessments/${currentCompAssessment.id}/competencies/`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      showAlert(`Competencies for "${currentCompAssessment.name}" updated successfully.`);
    }

    compModal?.hide();
    await loadSettings();
  } catch (error) {
    showCompAlert(error.message);
  } finally {
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.innerHTML = '<i class="bi bi-save me-1"></i>Save All Competency Changes';
    }
  }
}

// -----------------------------------------------------------------------------
// Training Schedules Management
// -----------------------------------------------------------------------------

function renderSchedulesTable() {
  const tbody = document.getElementById("schedulesTableBody");
  if (!tbody) return;

  const badgeEl = document.getElementById("badgeSchedulesCount");
  if (badgeEl) badgeEl.textContent = String(schedules.length);

  if (!schedules.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" class="text-center text-muted py-4">No schedules configured yet.</td>
      </tr>`;
    return;
  }

  tbody.innerHTML = schedules
    .map((sched) => {
      const status = sched.isActive
        ? '<span class="admin-user-badge admin-user-badge--active">Active</span>'
        : '<span class="admin-user-badge admin-user-badge--inactive">Inactive</span>';
      return `
        <tr>
          <td>
            <strong>${escapeHtml(sched.name)}</strong>
            ${sched.code ? `<span class="d-block text-xs text-muted">Code: ${escapeHtml(sched.code)}</span>` : ""}
          </td>
          <td>${escapeHtml(sched.days || "—")}</td>
          <td>${escapeHtml(sched.timeSlot || "—")}</td>
          <td class="text-center">${Number(sched.sortOrder) || 0}</td>
          <td class="text-center">${status}</td>
          <td class="text-end">
            <button type="button" class="btn btn-sm btn-light me-1" data-edit-schedule="${sched.id}">Edit</button>
            <button type="button" class="btn btn-sm btn-outline-danger" data-delete-schedule="${sched.id}">Delete</button>
          </td>
        </tr>`;
    })
    .join("");

  tbody.querySelectorAll("[data-edit-schedule]").forEach((button) => {
    button.addEventListener("click", () => openScheduleModal(Number(button.dataset.editSchedule)));
  });

  tbody.querySelectorAll("[data-delete-schedule]").forEach((button) => {
    button.addEventListener("click", () => deleteSchedule(Number(button.dataset.deleteSchedule)));
  });
}

function openScheduleModal(scheduleId = null) {
  editingScheduleId = scheduleId;
  showScheduleError("");

  const title = document.getElementById("scheduleFormModalLabel");
  const sched = schedules.find((row) => row.id === scheduleId);

  if (title) title.textContent = sched ? "Edit Training Schedule" : "Add Training Schedule";

  document.getElementById("scheduleName").value = sched?.name || "";
  document.getElementById("scheduleDays").value = sched?.days || "";
  document.getElementById("scheduleTimeSlot").value = sched?.timeSlot || "";
  document.getElementById("scheduleCode").value = sched?.code || "";
  document.getElementById("scheduleSortOrder").value = sched?.sortOrder ?? schedules.length + 1;
  document.getElementById("scheduleIsActive").checked = sched ? sched.isActive : true;

  scheduleModal?.show();
}

async function saveSchedule() {
  const payload = {
    name: document.getElementById("scheduleName").value.trim(),
    days: document.getElementById("scheduleDays").value.trim(),
    time_slot: document.getElementById("scheduleTimeSlot").value.trim(),
    code: document.getElementById("scheduleCode").value.trim(),
    sort_order: document.getElementById("scheduleSortOrder").value,
    is_active: document.getElementById("scheduleIsActive").checked,
  };

  try {
    if (editingScheduleId) {
      const data = await apiRequest(`/admin/api/schedules/${editingScheduleId}/`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      schedules = schedules.map((row) => (row.id === editingScheduleId ? data.schedule : row));
    } else {
      const data = await apiRequest("/admin/api/schedules/create/", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      schedules.push(data.schedule);
      schedules.sort((a, b) => (a.sortOrder - b.sortOrder) || a.name.localeCompare(b.name));
    }

    scheduleModal?.hide();
    renderSchedulesTable();
    showAlert(editingScheduleId ? "Schedule updated." : "Schedule added.");
  } catch (error) {
    showScheduleError(error.message);
  }
}

async function deleteSchedule(scheduleId) {
  const sched = schedules.find((s) => s.id === scheduleId);
  const name = sched ? sched.name : "this schedule";
  const confirmed = await showConfirmModal({
    title: "Remove Schedule",
    message: `Are you sure you want to remove ${name}?`,
    subtext: "This action cannot be undone.",
    confirmText: "Remove",
    confirmClass: "btn-danger",
  });
  if (!confirmed) {
    return;
  }
  try {
    await apiRequest(`/admin/api/schedules/${scheduleId}/delete/`, {
      method: "POST",
    });
    schedules = schedules.filter((s) => s.id !== scheduleId);
    renderSchedulesTable();
    showAlert("Schedule removed.");
  } catch (error) {
    showAlert(error.message, "danger");
  }
}

async function loadSettings() {
  const data = await apiRequest("/admin/api/system-settings/");
  programs = data.programs || [];
  assessments = data.assessments || [];
  schedules = data.schedules || [];
  fillGeneralSettings(data.settings || {});
  renderProgramsTable();
  renderAssessmentsTable();
  renderSchedulesTable();
}

async function saveGeneralSettings() {
  const minBatchVal = parseInt(document.getElementById("minBatchStudents")?.value || "3", 10);
  const maxBatchVal = parseInt(document.getElementById("maxBatchStudents")?.value || "25", 10);
  if (!Number.isFinite(minBatchVal) || minBatchVal < 1) {
    showAlert("Min students per batch must be at least 1.", "danger");
    return;
  }
  if (!Number.isFinite(maxBatchVal) || maxBatchVal < 1) {
    showAlert("Max students per batch must be at least 1.", "danger");
    return;
  }
  if (minBatchVal > maxBatchVal) {
    showAlert("Min students per batch cannot exceed max slots per batch.", "danger");
    return;
  }

  const payload = {
    fiscal_year_label: document.getElementById("fiscalYearLabel").value.trim(),
    registration_fee: document.getElementById("registrationFee").value,
    enrollment_open: document.getElementById("enrollmentOpen").checked,
    min_batch_students: minBatchVal,
    max_batch_students: maxBatchVal,
  };

  try {
    await apiRequest("/admin/api/system-settings/update/", {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
    showAlert("General settings saved.");
    await loadSettings();
  } catch (error) {
    showAlert(error.message, "danger");
  }
}

// -----------------------------------------------------------------------------
// PDF Competency Curriculum Extractor Module
// -----------------------------------------------------------------------------

async function handlePdfUpload(file, targetModal = "programForm") {
  if (!file) return;

  let prefix = "progFormPdf";
  let btnUpload = document.getElementById("btnProgFormUploadPdf");
  if (targetModal === "assessmentForm") {
    prefix = "assessmentFormPdf";
    btnUpload = document.getElementById("btnAssessmentFormUploadPdf");
  } else if (targetModal === "compModal" || targetModal === false) {
    prefix = "compModalPdf";
    btnUpload = document.getElementById("btnCompModalUploadPdf");
  }

  const statusBox = document.getElementById(`${prefix}Status`);
  const statusText = document.getElementById(`${prefix}StatusText`);
  const spinner = document.getElementById(`${prefix}Spinner`);

  if (statusBox) {
    statusBox.className = "alert alert-info py-2 px-3 small d-flex mb-3 align-items-center justify-content-between";
    if (spinner) spinner.classList.remove("d-none");
    if (statusText) statusText.innerHTML = `<i class="bi bi-cpu me-1"></i>Scanning PDF curriculum for units of competency...`;
  }
  if (btnUpload) btnUpload.disabled = true;

  try {
    const formData = new FormData();
    formData.append("pdf_file", file);

    const response = await fetch("/admin/api/competencies/extract-pdf/", {
      method: "POST",
      headers: {
        "X-CSRFToken": getCsrfToken(),
      },
      body: formData,
    });

    const data = await response.json();
    if (!response.ok || !data.ok) {
      throw new Error(data.error || "Failed to extract competencies from the PDF.");
    }

    const extracted = data.competencies || [];
    if (!extracted.length) {
      throw new Error("No competencies were found in the uploaded PDF.");
    }

    if (targetModal === "assessmentForm") {
      const assessNameInput = document.getElementById("assessmentName");
      if (assessNameInput && !assessNameInput.value.trim() && data.program_name) {
        assessNameInput.value = data.program_name;
      }

      let replaceExisting = true;
      if (assessmentFormCompetencies.length > 0) {
        replaceExisting = await showConfirmModal({
          title: "Import Competencies from PDF",
          message: `Found ${data.count} competencies in the uploaded PDF.`,
          subtext: `Click "Replace Existing" to replace the current ${assessmentFormCompetencies.length} units, or "Cancel" to append them.`,
          confirmText: "Replace Existing",
          confirmClass: "btn-primary",
          icon: "bi-file-earmark-pdf-fill",
          iconWrapBg: "#eff6ff",
          iconColor: "#2563eb",
        });
      }

      if (replaceExisting) {
        assessmentFormCompetencies = [];
      }

      extracted.forEach((c) => {
        assessmentFormCompetencies.push({
          id: null,
          category: c.category || "core",
          code: c.code || "",
          title: c.title || "",
          nominalHours: c.nominal_hours || 40,
          learningOutcomes: Array.isArray(c.learning_outcomes) ? c.learning_outcomes : [],
          sortOrder: assessmentFormCompetencies.length + 1,
        });
      });

      updateAssessmentFormCompCounts();
      renderAssessmentFormCompsTable();
      setTimeout(() => {
        document.getElementById("assessmentFormCompsTableContainer")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }, 100);
    } else if (targetModal === "programForm" || targetModal === true) {
      // Suggest Program Name if currently empty
      const progNameInput = document.getElementById("programName");
      if (progNameInput && !progNameInput.value.trim() && data.program_name) {
        progNameInput.value = data.program_name;
      }

      let replaceExisting = true;
      if (progFormCompetencies.length > 0) {
        replaceExisting = await showConfirmModal({
          title: "Import Competencies from PDF",
          message: `Found ${data.count} competencies in the uploaded PDF.`,
          subtext: `Click "Replace Existing" to replace the current ${progFormCompetencies.length} units, or "Cancel" to append them.`,
          confirmText: "Replace Existing",
          confirmClass: "btn-primary",
          icon: "bi-file-earmark-pdf-fill",
          iconWrapBg: "#eff6ff",
          iconColor: "#2563eb",
        });
      }

      if (replaceExisting) {
        progFormCompetencies = [];
      }

      extracted.forEach((c) => {
        progFormCompetencies.push({
          id: null,
          category: c.category || "core",
          code: c.code || "",
          title: c.title || "",
          nominalHours: c.nominal_hours || 40,
          learningOutcomes: Array.isArray(c.learning_outcomes) ? c.learning_outcomes : [],
          sortOrder: progFormCompetencies.length + 1,
        });
      });

      updateProgFormCompCounts();
      renderProgFormCompsTable();
      updateSaveProgramButtonState();
      setTimeout(() => {
        document.getElementById("progFormCompsTableContainer")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }, 100);
    } else {
      let replaceExisting = true;
      if (currentCompetencies.length > 0) {
        replaceExisting = await showConfirmModal({
          title: "Import Competencies from PDF",
          message: `Found ${data.count} competencies in the uploaded PDF.`,
          subtext: `Click "Replace Existing" to replace the current ${currentCompetencies.length} units, or "Cancel" to append them.`,
          confirmText: "Replace Existing",
          confirmClass: "btn-primary",
          icon: "bi-file-earmark-pdf-fill",
          iconWrapBg: "#eff6ff",
          iconColor: "#2563eb",
        });
      }

      if (replaceExisting) {
        currentCompetencies = [];
      }

      extracted.forEach((c) => {
        currentCompetencies.push({
          id: null,
          category: c.category || "core",
          code: c.code || "",
          title: c.title || "",
          nominalHours: c.nominal_hours || 40,
          learningOutcomes: Array.isArray(c.learning_outcomes) ? c.learning_outcomes : [],
          sortOrder: currentCompetencies.length + 1,
        });
      });

      updateCompCountBadges();
      renderCompetenciesTable();
      setTimeout(() => {
        document.getElementById("compUnitsTableContainer")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }, 100);
    }

    if (statusBox) {
      statusBox.className = "alert alert-success py-2 px-3 small d-flex mb-3 align-items-center justify-content-between";
      if (spinner) spinner.classList.add("d-none");
      if (statusText) {
        statusText.innerHTML = `<i class="bi bi-check-circle-fill me-1"></i>Successfully scanned <strong>${data.count} competencies</strong> (${data.basic_count || 0} Basic, ${data.common_count || 0} Common, ${data.core_count || 0} Core) from PDF!`;
      }
    }
  } catch (err) {
    if (statusBox) {
      statusBox.className = "alert alert-danger py-2 px-3 small d-flex mb-3 align-items-center justify-content-between";
      if (spinner) spinner.classList.add("d-none");
      if (statusText) statusText.innerHTML = `<i class="bi bi-exclamation-triangle-fill me-1"></i>${escapeHtml(err.message)}`;
    }
  } finally {
    if (btnUpload) btnUpload.disabled = false;
  }
}

function initSystemSettings() {
  document.getElementById("saveGeneralSettingsBtn")?.addEventListener("click", saveGeneralSettings);
  document.getElementById("saveEvaluationScheduleBtn")?.addEventListener("click", saveEvaluationSchedule);
  document.getElementById("clearEvaluationScheduleBtn")?.addEventListener("click", clearEvaluationSchedule);
  document.getElementById("addProgramButton")?.addEventListener("click", () => openProgramModal());
  document.getElementById("saveProgramButton")?.addEventListener("click", saveProgram);
  document.getElementById("addAssessmentButton")?.addEventListener("click", () => openAssessmentModal());
  document.getElementById("saveAssessmentButton")?.addEventListener("click", saveAssessment);
  document.getElementById("addScheduleButton")?.addEventListener("click", () => openScheduleModal());
  document.getElementById("saveScheduleButton")?.addEventListener("click", saveSchedule);

  // Live Validation: Disable Save button until all fields are filled up
  ["input", "change", "keyup"].forEach((evt) => {
    document.getElementById("programName")?.addEventListener(evt, updateSaveProgramButtonState);
    document.getElementById("programTrainingFee")?.addEventListener(evt, updateSaveProgramButtonState);
    document.getElementById("programSortOrder")?.addEventListener(evt, updateSaveProgramButtonState);
    document.getElementById("progFormManualTitleInput")?.addEventListener(evt, updateProgFormManualAddButtonState);
    document.getElementById("progFormManualOutcomes")?.addEventListener(evt, updateProgFormLoCountBadge);
    document.getElementById("customCompOutcomes")?.addEventListener(evt, updateCustomCompLoCountBadge);
  });

  // PDF Upload Handlers
  document.getElementById("btnProgFormUploadPdf")?.addEventListener("click", () => {
    document.getElementById("progFormPdfUpload")?.click();
  });
  document.getElementById("progFormPdfUpload")?.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (file) {
      handlePdfUpload(file, "programForm");
    }
    e.target.value = "";
  });

  document.getElementById("btnAssessmentFormUploadPdf")?.addEventListener("click", () => {
    document.getElementById("assessmentFormPdfUpload")?.click();
  });
  document.getElementById("assessmentFormPdfUpload")?.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (file) {
      handlePdfUpload(file, "assessmentForm");
    }
    e.target.value = "";
  });

  document.getElementById("btnCompModalUploadPdf")?.addEventListener("click", () => {
    document.getElementById("compModalPdfUpload")?.click();
  });
  document.getElementById("compModalPdfUpload")?.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (file) {
      handlePdfUpload(file, "compModal");
    }
    e.target.value = "";
  });

  // Program Form Modal Competency events
  document.getElementById("btnProgFormClearInputs")?.addEventListener("click", resetProgFormManualInputs);
  document.getElementById("btnProgFormApplyManual")?.addEventListener("click", applyProgFormManualUnit);

  // Assessment Form Modal Competency events
  document.getElementById("btnAssessmentFormClearInputs")?.addEventListener("click", resetAssessmentFormManualInputs);
  document.getElementById("btnAssessmentFormApplyManual")?.addEventListener("click", applyAssessmentFormManualUnit);
  document.getElementById("assessmentFormManualOutcomes")?.addEventListener("input", updateAssessmentFormLoCountBadge);

  // Standalone Competencies Modal events
  document.querySelectorAll(".comp-filter-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeCompCategoryFilter = btn.dataset.category || "all";
      updateCategoryFilterButtons();
      renderCompetenciesTable();
    });
  });

  document.getElementById("btnClearCustomComp")?.addEventListener("click", resetCustomCompInputs);
  document.getElementById("btnSaveCustomComp")?.addEventListener("click", applyCustomComp);
  document.getElementById("btnSaveProgramCompetencies")?.addEventListener("click", saveAllProgramCompetencies);

  // Handle URL hash tab switching (e.g. #general, #programs, #assessments, #schedules)
  const hash = window.location.hash;
  if (hash) {
    const cleanHash = hash.replace("#", "").replace("panel-", "");
    const tabBtn = document.querySelector(`button[data-bs-target="#panel-${cleanHash}"]`);
    if (tabBtn && typeof bootstrap !== "undefined" && bootstrap.Tab) {
      bootstrap.Tab.getOrCreateInstance(tabBtn).show();
    }
  }

  // Sync URL hash when switching tabs
  document.querySelectorAll('#adminSettingsTabs button[data-bs-toggle="tab"]').forEach((btn) => {
    btn.addEventListener("shown.bs.tab", (e) => {
      const target = e.target.getAttribute("data-bs-target");
      if (target) {
        history.replaceState(null, "", target.replace("#panel-", "#"));
      }
    });
  });

  loadSettings().catch((error) => showAlert(error.message, "danger"));
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initSystemSettings);
} else {
  initSystemSettings();
}
