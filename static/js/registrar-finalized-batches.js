/**
 * Registrar — batch repository (draft + active)
 * from saved schedule templates.
 *
 * Status flow:
 *   draft  →  active
 *
 * Draft batches:
 *   - Editable
 *   - Can be deleted
 *   - Can be activated
 *
 * Active batches:
 *   - Locked
 *   - Read-only
 *   - Cannot be edited
 *   - Cannot be deleted
 */

import { showFinalizeBatchConfirm } from "./registrar-batch-finalize-modal.js";
import { escapeHtml, scheduleLabel } from "./registrar-batch-store.js";

const BATCHING_URL = "/registrar/batching-scheduling/";

/**
 * Get Django CSRF token.
 */
function getCsrfToken() {
  const input = document.querySelector("[name=csrfmiddlewaretoken]");

  if (input?.value) {
    return input.value;
  }

  const match = document.cookie.match(/csrftoken=([^;]+)/);

  return match
    ? decodeURIComponent(match[1])
    : "";
}

/**
 * Non-blocking toast notification to replace browser native alert().
 */
function showToast(message, type = "success") {
  const existing = document.getElementById("registrarToast");
  if (existing) existing.remove();

  const isSuccess = type === "success";
  const isDanger = type === "danger" || type === "error";
  const icon = isSuccess
    ? "bi-check-circle-fill text-success"
    : isDanger
    ? "bi-exclamation-octagon-fill text-danger"
    : "bi-info-circle-fill text-warning";

  const toast = document.createElement("div");
  toast.id = "registrarToast";
  toast.className = "position-fixed top-0 end-0 p-3";
  toast.style.zIndex = "2150";
  toast.innerHTML = `
    <div class="toast align-items-center text-white bg-dark border-0 show shadow-lg rounded-3" role="alert" aria-live="assertive" aria-atomic="true">
      <div class="d-flex">
        <div class="toast-body d-flex align-items-center gap-2 py-2 px-3">
          <i class="bi ${icon} fs-5"></i>
          <span class="small fw-semibold">${escapeHtml(message)}</span>
        </div>
        <button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast" aria-label="Close"></button>
      </div>
    </div>
  `;
  document.body.appendChild(toast);
  setTimeout(() => {
    if (toast.parentNode) toast.remove();
  }, 4000);
}

let actionConfirmCallback = null;

/**
 * Modern Bootstrap modal confirmation replacing browser native confirm().
 */
function showActionConfirm({
  title = "Confirm Action",
  message = "Are you sure you want to proceed?",
  icon = "bi-send-fill",
  iconBgClass = "bg-primary-subtle text-primary",
  confirmText = "Confirm",
  confirmBtnClass = "btn-primary",
  onConfirm = null,
} = {}) {
  initActionConfirmModal();

  const modalEl = document.getElementById("finalized-action-confirm-modal");
  if (!modalEl || !window.bootstrap?.Modal) {
    if (window.confirm(message)) {
      if (typeof onConfirm === "function") onConfirm();
    }
    return;
  }

  const titleEl = document.getElementById("finalized-confirm-title");
  const msgEl = document.getElementById("finalized-confirm-message");
  const iconEl = document.getElementById("finalized-confirm-icon");
  const iconBgEl = document.getElementById("finalized-confirm-icon-bg");
  const actionBtn = document.getElementById("finalized-confirm-action-btn");

  if (titleEl) titleEl.textContent = title;
  if (msgEl) msgEl.textContent = message;
  if (iconEl) iconEl.className = `bi ${icon} fs-3`;
  if (iconBgEl) {
    iconBgEl.className = `d-inline-flex align-items-center justify-content-center rounded-circle ${iconBgClass}`;
  }
  if (actionBtn) {
    actionBtn.textContent = confirmText;
    actionBtn.className = `btn ${confirmBtnClass} px-4 fw-semibold`;
    actionBtn.disabled = false;
  }

  actionConfirmCallback = onConfirm;
  const modalInstance = bootstrap.Modal.getOrCreateInstance(modalEl);
  modalInstance.show();
}

function initActionConfirmModal() {
  const confirmModalEl = document.getElementById("finalized-action-confirm-modal");
  const confirmActionBtn = document.getElementById("finalized-confirm-action-btn");
  if (!confirmModalEl || confirmModalEl.dataset.initialized === "1") return;
  confirmModalEl.dataset.initialized = "1";

  confirmActionBtn?.addEventListener("click", async () => {
    if (typeof actionConfirmCallback === "function") {
      const fn = actionConfirmCallback;
      actionConfirmCallback = null;
      confirmActionBtn.disabled = true;
      try {
        await fn();
        const modalInstance = bootstrap.Modal.getInstance(confirmModalEl);
        modalInstance?.hide();
      } finally {
        confirmActionBtn.disabled = false;
      }
    }
  });

  confirmModalEl.addEventListener("show.bs.modal", () => {
    setTimeout(() => {
      const backdrops = document.querySelectorAll(".modal-backdrop");
      if (backdrops.length > 1) {
        backdrops[backdrops.length - 1].style.zIndex = "2055";
      }
    }, 10);
  });

  confirmModalEl.addEventListener("hidden.bs.modal", () => {
    actionConfirmCallback = null;
    const detailModal = document.getElementById("finalized-detail-modal");
    if (detailModal && detailModal.classList.contains("show")) {
      document.body.classList.add("modal-open");
    }
  });
}

/**
 * Format date for display.
 */
function formatDate(iso) {
  if (!iso) {
    return "—";
  }

  return new Date(`${iso}T12:00:00`).toLocaleDateString(
    "en-PH",
    {
      year: "numeric",
      month: "short",
      day: "numeric",
    }
  );
}

/**
 * Format date and time for display.
 */
function formatDateTime(iso) {
  if (!iso) {
    return "—";
  }

  return new Date(iso).toLocaleString(
    "en-PH",
    {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }
  );
}

/**
 * Fetch all saved batches from Django.
 *
 * Backend returns:
 * {
 *   batches: [...]
 * }
 */
async function fetchBatches() {
  const res = await fetch(
    "/registrar/api/batching/batches/",
    {
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
      },
    }
  );

  const data = await res.json().catch(
    () => ({})
  );

  if (!res.ok) {
    throw new Error(
      data.error ||
      "Could not load batches."
    );
  }

  return Array.isArray(data.batches)
    ? data.batches
    : [];
}

/**
 * Activate a draft batch.
 *
 * NOTE:
 * The backend URL is still named "finalize"
 * because your current Django urls.py uses:
 *
 * /registrar/api/batching/template/finalize/<id>/
 *
 * The UI terminology is now "Activate".
 */
async function activateBatch(id) {
  const res = await fetch(
    `/registrar/api/batching/template/finalize/${encodeURIComponent(id)}/`,
    {
      method: "POST",

      headers: {
        "X-CSRFToken": getCsrfToken(),
        Accept: "application/json",
      },

      credentials: "same-origin",
    }
  );

  const data = await res.json().catch(
    () => ({})
  );

  if (!res.ok) {
    throw new Error(
      data.error ||
      "Could not activate batch."
    );
  }

  return data.batch;
}


document.addEventListener(
  "DOMContentLoaded",
  () => {

    /*
    |--------------------------------------------------------------------------
    | DOM ELEMENTS
    |--------------------------------------------------------------------------
    */

    const statsEl =
      document.getElementById(
        "finalized-stats"
      );

    const listEl =
      document.getElementById(
        "finalized-list"
      );

    const emptyEl =
      document.getElementById(
        "finalized-empty"
      );

    const searchEl =
      document.getElementById(
        "finalized-search"
      );

    const courseFilterEl =
      document.getElementById(
        "finalized-course-filter"
      );

    const statusFilterEl =
      document.getElementById(
        "finalized-status-filter"
      );

    const countEl =
      document.getElementById(
        "finalized-count"
      );

    const modalEl =
      document.getElementById(
        "finalized-detail-modal"
      );

    const modalBodyEl =
      document.getElementById(
        "finalized-detail-body"
      );

    const modalTitleEl =
      document.getElementById(
        "finalized-detail-title"
      );

    const modalMetaEl =
      document.getElementById(
        "finalized-detail-meta"
      );

    const modalFooterEl =
      document.getElementById(
        "finalized-detail-footer"
      );


    /*
    |--------------------------------------------------------------------------
    | BOOTSTRAP MODAL
    |--------------------------------------------------------------------------
    */

    const modal =
      modalEl
        ? bootstrap.Modal.getOrCreateInstance(
            modalEl
          )
        : null;

    const categoryTabsEl =
      document.getElementById(
        "finalized-category-tabs"
      );

    const FINALIZED_CATEGORY_TABS = [
      {
        key: "training",
        label: "Training with Assessment",
      },
      {
        key: "assessment",
        label: "Assessment Only",
      },
      {
        key: "all",
        label: "All Schedules",
      },
    ];

    let activeCategoryTab = "training";

    function isAssessmentBatch(b) {
      if (!b) return false;
      const kind = String(b.batchKind || "").toLowerCase().trim();
      const cat = String(b.category || "").toLowerCase().trim();
      return (
        kind === "national_assessment" ||
        kind === "assessment" ||
        cat === "national"
      );
    }


    /*
    |--------------------------------------------------------------------------
    | STATE
    |--------------------------------------------------------------------------
    */

    let allBatches = [];

    let currentModalBatch = null;

    let searchQuery = "";

    let courseFilter = "";

    let ayFilter = "";

    let termFilter = "";

    /*
     * Default tab is "All" ("") to automatically display all saved batches
     * (both draft schedules and active/finalized batches) on initial load.
     */
    let activeTab = "";

    /*
     * Fixed:
     * Your previous JS used statusFilter
     * without declaring it.
     */
    let statusFilter = "";


    /*
    |--------------------------------------------------------------------------
    | FILTER BATCHES
    |--------------------------------------------------------------------------
    */

    function filteredBatches() {

      const q =
        searchQuery
          .trim()
          .toLowerCase();

      return allBatches.filter(
        (b) => {

          /*
           * Filter by category tab (Training vs Assessment).
           */
          if (activeCategoryTab === "training") {
            if (isAssessmentBatch(b)) {
              return false;
            }
          } else if (activeCategoryTab === "assessment") {
            if (!isAssessmentBatch(b)) {
              return false;
            }
          }

          /*
           * Filter by active tab.
           *
           * Expected values:
           * "" (All)
           * "draft"
           * "active"
           * "completed"
           */
          if (activeTab) {
            if (activeTab === "active") {
              if (
                b.status !== "active" &&
                b.status !== "finalized"
              ) {
                return false;
              }
            } else if (b.status !== activeTab) {
              return false;
            }
          }


          /*
           * Filter by course.
           */
          if (
            courseFilter &&
            b.courseName !== courseFilter
          ) {
            return false;
          }


          /*
           * Filter by Academic Year.
           */
          if (ayFilter) {
            const batchAy = (b.academicYear || "AY 2026–2027").toLowerCase().replace("–", "-");
            const filterAy = ayFilter.toLowerCase().replace("–", "-");
            if (!batchAy.includes(filterAy)) {
              return false;
            }
          }


          /*
           * Filter by Term / Semester.
           */
          if (termFilter) {
            const batchTerm = (b.term || "1st Semester").toLowerCase();
            const filterTerm = termFilter.toLowerCase();
            if (!batchTerm.includes(filterTerm)) {
              return false;
            }
          }


          /*
           * Optional status filter.
           *
           * This is only applied if
           * your HTML has a status filter.
           */
          if (
            statusFilter &&
            b.status !== statusFilter
          ) {
            return false;
          }


          /*
           * No search query.
           */
          if (!q) {
            return true;
          }


          /*
           * Search course.
           */
          const courseName =
            (
              b.courseName ||
              ""
            ).toLowerCase();


          /*
           * Search batch label.
           */
          const batchLabel =
            (
              b.batchLabel ||
              ""
            ).toLowerCase();


          /*
           * Search trainer.
           */
          const trainer =
            (
              b.trainer ||
              ""
            ).toLowerCase();


          /*
           * Search batch name.
           */
          const batchName =
            (
              b.name ||
              ""
            ).toLowerCase();


          /*
           * Search students safely.
           */
          const students =
            Array.isArray(
              b.students
            )
              ? b.students
              : [];


          const studentMatch =
            students.some(
              (s) => {

                const lastName =
                  (
                    s.lastName ||
                    ""
                  ).toLowerCase();

                const firstName =
                  (
                    s.firstName ||
                    ""
                  ).toLowerCase();

                return (
                  lastName.includes(q) ||
                  firstName.includes(q)
                );
              }
            );


          return (
            courseName.includes(q) ||
            batchLabel.includes(q) ||
            trainer.includes(q) ||
            batchName.includes(q) ||
            studentMatch
          );
        }
      );
    }


    /*
    |--------------------------------------------------------------------------
    | CATEGORY TABS (Training vs Assessment)
    |--------------------------------------------------------------------------
    */

    function renderCategoryTabs() {
      if (!categoryTabsEl) {
        return;
      }

      const trainingCount = allBatches.filter((b) => !isAssessmentBatch(b)).length;
      const assessmentCount = allBatches.filter((b) => isAssessmentBatch(b)).length;
      const allCount = allBatches.length;

      const counts = {
        training: trainingCount,
        assessment: assessmentCount,
        all: allCount,
      };

      const existingButtons = categoryTabsEl.querySelectorAll("[data-category-tab]");
      if (existingButtons.length === 3) {
        existingButtons.forEach((btn) => {
          const cat = btn.getAttribute("data-category-tab");
          const isActive = activeCategoryTab === cat;
          btn.classList.toggle("is-active", isActive);
          btn.setAttribute("aria-selected", String(isActive));
          const countEl = btn.querySelector(".registrar-batch-tab__count");
          if (countEl && counts[cat] !== undefined) {
            countEl.textContent = counts[cat];
          }
        });
      } else {
        categoryTabsEl.innerHTML = FINALIZED_CATEGORY_TABS.map((tab) => {
          const isActive = activeCategoryTab === tab.key;
          const count = counts[tab.key] ?? 0;

          return `
            <button
              type="button"
              class="registrar-batch-tab${isActive ? " is-active" : ""}"
              role="tab"
              aria-selected="${isActive}"
              data-category-tab="${tab.key}"
            >
              ${tab.label}
              <span class="registrar-batch-tab__count">${count}</span>
            </button>
          `;
        }).join("");
      }

      categoryTabsEl.querySelectorAll("[data-category-tab]").forEach((btn) => {
        btn.onclick = () => {
          const cat = btn.getAttribute("data-category-tab");
          if (cat && cat !== activeCategoryTab) {
            activeCategoryTab = cat;
            renderCategoryTabs();
            populateCourseFilter();
            render();
          }
        };
      });
    }


    /*
    |--------------------------------------------------------------------------
    | POPULATE COURSE FILTER
    |--------------------------------------------------------------------------
    */

    function populateCourseFilter() {

      if (!courseFilterEl) {
        return;
      }

      const categoryBatches = activeCategoryTab === "all"
        ? allBatches
        : allBatches.filter((b) =>
            activeCategoryTab === "assessment" ? isAssessmentBatch(b) : !isAssessmentBatch(b)
          );

      const courses =
        [
          ...new Set(
            categoryBatches
              .map(
                (b) =>
                  b.courseName
              )
              .filter(Boolean)
          ),
        ].sort();


      courseFilterEl.innerHTML =
        '<option value="">All courses</option>' +
        courses
          .map(
            (c) =>
              `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`
          )
          .join("");


      if (courseFilter && !courses.includes(courseFilter)) {
        courseFilter = "";
      }

      courseFilterEl.value =
        courseFilter;

      const ayEl = document.getElementById("finalized-ay-filter");
      if (ayEl) {
        const academicYears = [
          ...new Set(
            categoryBatches
              .map((b) => String(b.academicYear || "").trim())
              .filter(Boolean)
          ),
        ].sort();
        ayEl.innerHTML =
          '<option value="">All Academic Years</option>' +
          academicYears
            .map((ay) => `<option value="${escapeHtml(ay)}">${escapeHtml(ay)}</option>`)
            .join("");
        if (ayFilter && !academicYears.includes(ayFilter)) {
          ayFilter = "";
        }
        ayEl.value = ayFilter;
      }
    }


    /*
    |--------------------------------------------------------------------------
    | RENDER STATISTICS
    |--------------------------------------------------------------------------
    */

    function renderStats(batches) {

      if (!statsEl) {
        return;
      }

      /*
       * Overview statistics are computed from the active category batches.
       */
      const categoryBatches = activeCategoryTab === "all"
        ? allBatches
        : allBatches.filter((b) =>
            activeCategoryTab === "assessment" ? isAssessmentBatch(b) : !isAssessmentBatch(b)
          );
      const source = categoryBatches.length > 0 ? categoryBatches : [];

      const activeBatches =
        source.filter(
          (b) =>
            b.status === "active" || b.status === "finalized"
        );

      const drafts =
        source.filter(
          (b) =>
            b.status === "draft"
        );

      const students =
        source.reduce(
          (
            total,
            b
          ) =>
            total +
            Number(
              b.studentCount || 0
            ),
          0
        );

      statsEl.innerHTML = `
        <div class="col-sm-6 col-xl-3">
          <div class="card border-0 shadow-sm rounded-4 p-3 bg-white h-100">
            <div class="d-flex align-items-center justify-content-between mb-2">
              <span class="text-xs text-uppercase fw-bold text-muted">Total Batches</span>
              <div class="bg-success-subtle text-success rounded-circle p-2 d-flex align-items-center justify-content-center" style="width: 38px; height: 38px;">
                <i class="bi bi-collection-fill fs-5" aria-hidden="true"></i>
              </div>
            </div>
            <div class="d-flex align-items-baseline gap-2">
              <h2 class="h3 fw-bold text-dark mb-0">${source.length}</h2>
            </div>
          </div>
        </div>

        <div class="col-sm-6 col-xl-3">
          <div class="card border-0 shadow-sm rounded-4 p-3 bg-white h-100">
            <div class="d-flex align-items-center justify-content-between mb-2">
              <span class="text-xs text-uppercase fw-bold text-muted">Draft (Editable)</span>
              <div class="bg-warning-subtle text-warning-emphasis rounded-circle p-2 d-flex align-items-center justify-content-center" style="width: 38px; height: 38px;">
                <i class="bi bi-pencil-square fs-5" aria-hidden="true"></i>
              </div>
            </div>
            <div class="d-flex align-items-baseline gap-2">
              <h2 class="h3 fw-bold text-dark mb-0">${drafts.length}</h2>
            </div>
          </div>
        </div>

        <div class="col-sm-6 col-xl-3">
          <div class="card border-0 shadow-sm rounded-4 p-3 bg-white h-100">
            <div class="d-flex align-items-center justify-content-between mb-2">
              <span class="text-xs text-uppercase fw-bold text-muted">Active (Locked)</span>
              <div class="bg-primary-subtle text-primary rounded-circle p-2 d-flex align-items-center justify-content-center" style="width: 38px; height: 38px;">
                <i class="bi bi-play-circle-fill fs-5" aria-hidden="true"></i>
              </div>
            </div>
            <div class="d-flex align-items-baseline gap-2">
              <h2 class="h3 fw-bold text-dark mb-0">${activeBatches.length}</h2>
            </div>
          </div>
        </div>

        <div class="col-sm-6 col-xl-3">
          <div class="card border-0 shadow-sm rounded-4 p-3 bg-white h-100">
            <div class="d-flex align-items-center justify-content-between mb-2">
              <span class="text-xs text-uppercase fw-bold text-muted">${activeCategoryTab === "assessment" ? "Candidates" : "Students"}</span>
              <div class="bg-info-subtle text-info rounded-circle p-2 d-flex align-items-center justify-content-center" style="width: 38px; height: 38px;">
                <i class="bi bi-people-fill fs-5" aria-hidden="true"></i>
              </div>
            </div>
            <div class="d-flex align-items-baseline gap-2">
              <h2 class="h3 fw-bold text-dark mb-0">${students}</h2>
            </div>
          </div>
        </div>
      `;
    }


    /*
    |--------------------------------------------------------------------------
    | EDIT URL
    |--------------------------------------------------------------------------
    */

    function editUrl(batch) {

      const params =
        new URLSearchParams(
          {
            course:
              batch.courseId,

            template:
              batch.id,
          }
        );

      if (isAssessmentBatch(batch)) {
        params.set("category", "national");
      }


      return (
        `${BATCHING_URL}?` +
        params.toString()
      );
    }


    /*
    |--------------------------------------------------------------------------
    | RENDER BATCH CARD
    |--------------------------------------------------------------------------
    */

    function renderCard(batch) {

      const isAssessment = isAssessmentBatch(batch);

      /*
       * IMPORTANT:
       * Backend now uses "active".
       */
      const isActive =
        batch.status === "active";


      /*
       * Status badge.
       */
      const badge =
        isActive

          ? `
            <div class="registrar-finalized-card__badge">

              <i
                class="bi bi-check-circle-fill"
                aria-hidden="true"
              ></i>

              Active

            </div>
          `

          : `
            <div class="registrar-finalized-card__badge registrar-finalized-card__badge--draft">

              <i
                class="bi bi-pencil-square"
                aria-hidden="true"
              ></i>

              Draft

            </div>
          `;


      /*
       * Saved / activated information.
       */
      const when =
        isActive

          ? `
            <p class="registrar-finalized-card__when small text-muted mb-3">

              Activated
              ${escapeHtml(
                formatDateTime(
                  batch.finalizedAt
                )
              )}

            </p>
          `

          : `
            <p class="registrar-finalized-card__when small text-muted mb-3">

              Saved
              ${escapeHtml(
                formatDateTime(
                  batch.finalizedAt ||
                  batch.updatedAt ||
                  ""
                )
              )}

              · not active yet

            </p>
          `;


      /*
       * Actions.
       *
       * Active:
       *   View details only
       *
       * Draft:
       *   View
       *   Edit
       *   Activate
       */
      const actions =
        isActive

          ? `
            <button
              type="button"
              class="btn btn-outline-primary btn-sm finalized-view-btn"
              data-id="${escapeHtml(batch.id)}"
            >

              <i
                class="bi bi-eye me-1"
                aria-hidden="true"
              ></i>

              View details

            </button>
          `

          : `
            <div class="d-flex flex-wrap gap-2">

              <button
                type="button"
                class="btn btn-outline-primary btn-sm finalized-view-btn"
                data-id="${escapeHtml(batch.id)}"
              >
                View
              </button>


              <a
                href="${editUrl(batch)}"
                class="btn btn-outline-secondary btn-sm"
              >
                Edit
              </a>


              <button
                type="button"
                class="btn btn-success btn-sm finalized-finalize-btn"
                data-id="${escapeHtml(batch.id)}"
              >

                Activate

              </button>

            </div>
          `;


      return `

        <article
          class="registrar-finalized-card${
            isActive
              ? ""
              : " registrar-finalized-card--draft"
          }"
        >

          ${badge}

          <div class="d-flex flex-wrap gap-1 mb-2">
            <span class="badge ${isAssessment ? 'bg-info-subtle text-info border border-info-subtle' : 'bg-primary-subtle text-primary border border-primary-subtle'} fw-medium">
              <i class="bi ${isAssessment ? 'bi-patch-check-fill' : 'bi-book-fill'} me-1"></i>${isAssessment ? 'Assessment Only' : 'Training with Assessment'}
            </span>
            <span class="badge bg-secondary-subtle text-secondary border border-secondary-subtle fw-medium">
              <i class="bi bi-calendar-event me-1"></i>${escapeHtml(batch.academicYear || "AY 2026–2027")}
            </span>
            ${!isAssessment ? `
            <span class="badge bg-info-subtle text-info-emphasis border border-info-subtle fw-medium">
              ${escapeHtml(batch.term || "1st Semester")}
            </span>` : ''}
          </div>

          <h3 class="registrar-finalized-card__course">

            ${escapeHtml(
              batch.courseName
            )}

          </h3>


          <p class="registrar-finalized-card__batch mb-1">

            ${escapeHtml(
              batch.batchLabel
            )}

          </p>


          ${
            batch.name

              ? `
                <p class="small text-muted mb-2">

                  ${escapeHtml(
                    batch.name
                  )}

                </p>
              `

              : ""
          }


          <ul class="registrar-finalized-card__meta list-unstyled mb-3">

            ${isAssessment ? `
            <li>
              <i class="bi bi-calendar-check me-2 text-primary" aria-hidden="true"></i>
              Assessment Date: <strong>${formatDate(batch.startDate || batch.endDate)}</strong>
            </li>
            <li>
              <i class="bi bi-clock me-2" aria-hidden="true"></i>
              ${escapeHtml(scheduleLabel(batch.schedule))}
            </li>
            ${batch.assessmentVenue ? `
            <li>
              <i class="bi bi-geo-alt me-2 text-danger" aria-hidden="true"></i>
              Venue: ${escapeHtml(batch.assessmentVenue)}
            </li>` : ''}
            <li>
              <i class="bi bi-person-badge me-2" aria-hidden="true"></i>
              Assessor: <strong>${escapeHtml(batch.examinerName || batch.trainer || "—")}</strong>
            </li>
            <li>
              <i class="bi bi-people me-2" aria-hidden="true"></i>
              ${batch.studentCount} candidate${batch.studentCount === 1 ? "" : "s"}
            </li>
            ` : `
            <li>
              <i class="bi bi-calendar-range me-2" aria-hidden="true"></i>
              ${formatDate(batch.startDate)} – ${formatDate(batch.endDate)}
            </li>
            <li>
              <i class="bi bi-clock me-2" aria-hidden="true"></i>
              ${escapeHtml(scheduleLabel(batch.schedule))}
            </li>
            <li>
              <i class="bi bi-person-badge me-2" aria-hidden="true"></i>
              ${escapeHtml(batch.trainer || "—")}
            </li>
            <li>
              <i class="bi bi-people me-2" aria-hidden="true"></i>
              ${batch.studentCount} student${batch.studentCount === 1 ? "" : "s"} · ${batch.durationDays} training days
            </li>
            `}

          </ul>


          ${when}


          ${actions}

        </article>

      `;
    }


    function openBatchModal(batchOrId) {
      if (!batchOrId) return;
      const id = typeof batchOrId === "object" ? batchOrId.id : batchOrId;
      openDetail(id);
    }
    window.openBatchModal = openBatchModal;
    window.openDetail = openDetail;

    /*
    |--------------------------------------------------------------------------
    | OPEN BATCH DETAILS MODAL
    |--------------------------------------------------------------------------
    */

    function openDetail(id) {

      const batch =
        allBatches.find(
          (b) =>
            String(b.id) === String(id)
        );


      if (
        !batch ||
        !modal
      ) {
        return;
      }

      currentModalBatch = String(id);


      /*
       * Backend status:
       * active / draft
       */
      const isActive =
        batch.status === "active";

      const isAssessment =
        isAssessmentBatch(batch);


      /*
       * Modal title.
       */
      if (modalTitleEl) {

        modalTitleEl.textContent =
          `${batch.courseName} — ${batch.batchLabel}`;

      }


      /*
       * Modal status text.
       */
      if (modalMetaEl) {

        modalMetaEl.textContent =
          isActive

            ? `Activated ${formatDateTime(
                batch.finalizedAt
              )} · read-only`

            : "Draft · you can edit or activate from this page";

      }


      /*
       * Build student table.
       */
      const students =
        Array.isArray(
          batch.students
        )
          ? batch.students
          : [];


      const studentRows =
        students
          .map(
            (
              s,
              i
            ) => `

              <tr>

                <td style="width: 45px;">
                  ${i + 1}
                </td>

                <td style="width: 140px;">
                  <strong>${escapeHtml(
                    s.lastName ||
                    ""
                  )}</strong>
                </td>

                <td style="width: 140px;">
                  <strong>${escapeHtml(
                    s.firstName ||
                    ""
                  )}</strong>
                </td>

                <td style="min-width: 200px;">
                  <span class="badge text-bg-light border text-wrap text-start text-break">${escapeHtml(
                    s.program ||
                    ""
                  )}</span>
                </td>

                <td style="width: 185px;">
                  <div class="d-inline-flex align-items-center gap-1">
                    ${
                      s.override
                        ? '<span class="badge text-bg-warning-subtle text-warning-emphasis border border-warning-subtle" title="Manual Override"><i class="bi bi-shield-lock me-1"></i>Override</span>'
                        : ""
                    }
                    ${
                      isAssessment
                        ? `
                    <div class="dropdown d-inline-block">
                      <button class="btn btn-sm dropdown-toggle d-inline-flex align-items-center gap-1 py-1 px-2 border ${
                        s.competencyStatus === "Competent" || s.competency_status === "Competent"
                          ? "btn-outline-success bg-success-subtle text-success border-success-subtle"
                          : "btn-outline-danger bg-danger-subtle text-danger border-danger-subtle"
                      }" type="button" data-bs-toggle="dropdown" aria-expanded="false" style="font-size: 0.775rem;">
                        <i class="bi ${
                          s.competencyStatus === "Competent" || s.competency_status === "Competent"
                            ? "bi-check-circle-fill"
                            : "bi-x-circle-fill"
                        }"></i>
                        <span class="fw-semibold">${
                          s.competencyStatus === "Competent" || s.competency_status === "Competent"
                            ? "Competent"
                            : "Incompetent"
                        }</span>
                      </button>
                      <ul class="dropdown-menu shadow-sm" style="font-size: 0.8rem;">
                        <li><h6 class="dropdown-header small text-muted py-1">Set Competency Status:</h6></li>
                        <li>
                          <button class="dropdown-item d-flex align-items-center gap-2 py-1 text-success competency-status-btn ${
                            s.competencyStatus === "Competent" || s.competency_status === "Competent" ? "active" : ""
                          }" type="button"
                            data-template-id="${escapeHtml(batch.id)}"
                            data-first="${escapeHtml(s.firstName || "")}"
                            data-last="${escapeHtml(s.lastName || "")}"
                            data-status="Competent">
                            <i class="bi bi-check-circle-fill text-success"></i> Competent
                          </button>
                        </li>
                        <li>
                          <button class="dropdown-item d-flex align-items-center gap-2 py-1 text-danger competency-status-btn ${
                            s.competencyStatus !== "Competent" && s.competency_status !== "Competent" ? "active" : ""
                          }" type="button"
                            data-template-id="${escapeHtml(batch.id)}"
                            data-first="${escapeHtml(s.firstName || "")}"
                            data-last="${escapeHtml(s.lastName || "")}"
                            data-status="Incompetent">
                            <i class="bi bi-x-circle-fill text-danger"></i> Incompetent
                          </button>
                        </li>
                      </ul>
                    </div>
                        `
                        : (() => {
                            const statusVal = s.competencyStatus || s.competency_status || "";
                            if (statusVal === "Competent") {
                              return `<span class="badge d-inline-flex align-items-center gap-1 py-1 px-2 border bg-success-subtle text-success border-success-subtle" style="font-size: 0.775rem;"><i class="bi bi-check-circle-fill"></i><span class="fw-semibold">Competent</span></span>`;
                            }
                            if (statusVal === "Incompetent") {
                              return `<span class="badge d-inline-flex align-items-center gap-1 py-1 px-2 border bg-danger-subtle text-danger border-danger-subtle" style="font-size: 0.775rem;"><i class="bi bi-x-circle-fill"></i><span class="fw-semibold">Incompetent</span></span>`;
                            }
                            return `<span class="badge d-inline-flex align-items-center gap-1 py-1 px-2 border bg-secondary-subtle text-secondary border-secondary-subtle" style="font-size: 0.775rem;"><i class="bi bi-clock"></i><span class="fw-semibold">${escapeHtml(statusVal || "Pending")}</span></span>`;
                          })()
                    }
                  </div>
                </td>

                <td class="text-end">
                  <div class="d-inline-flex align-items-center gap-1">
                    <button
                      type="button"
                      class="btn btn-sm ${s.resultSent ? 'btn-success' : 'btn-outline-primary'} p-1 px-2 send-result-btn"
                      data-template-id="${escapeHtml(batch.id)}"
                      data-first="${escapeHtml(s.firstName || '')}"
                      data-last="${escapeHtml(s.lastName || '')}"
                      data-status="${s.competencyStatus === 'Competent' || s.competency_status === 'Competent' ? 'Competent' : 'Incompetent'}"
                      title="${s.resultSent ? `Result already sent ${escapeHtml(s.resultSentAt || '')} (click to resend)` : 'Send assessment result to student via email & portal'}"
                      style="font-size: 0.75rem;"
                    >
                      <i class="bi ${s.resultSent ? 'bi-check2-all' : 'bi-send'} me-1"></i>
                      <span>${s.resultSent ? 'Sent' : 'Send'}</span>
                    </button>
                    <button
                      type="button"
                      class="btn btn-outline-danger btn-sm p-1 px-2 override-remove-btn"
                      data-template-id="${escapeHtml(batch.id)}"
                      data-first="${escapeHtml(s.firstName || "")}"
                      data-last="${escapeHtml(s.lastName || "")}"
                      title="Remove from batch"
                    >
                      <i class="bi bi-trash" aria-hidden="true"></i>
                    </button>
                  </div>
                </td>

              </tr>

            `
          )
          .join("");


      /*
       * Modal body.
       */
      if (modalBodyEl) {

        modalBodyEl.innerHTML = `

          <section
            class="registrar-student-detail__section"
          >

            <h4
              class="registrar-student-detail__heading"
            >

              <i
                class="bi bi-journal-check"
                aria-hidden="true"
              ></i>

              Batch summary

            </h4>


            <div
              class="registrar-student-detail__grid"
            >


              <div
                class="registrar-student-detail__field"
              >

                <label>
                  Status
                </label>

                <p>
                  ${
                    isActive
                      ? "Active (locked)"
                      : "Draft (editable)"
                  }
                </p>

              </div>


              <div
                class="registrar-student-detail__field"
              >

                <label>
                  Program
                </label>

                <p>
                  ${escapeHtml(
                    batch.courseName
                  )}
                </p>

              </div>


              <div
                class="registrar-student-detail__field"
              >

                <label>
                  Academic Year
                </label>

                <p>
                  <span class="badge bg-primary-subtle text-primary border border-primary-subtle">
                    ${escapeHtml(batch.academicYear || "AY 2026–2027")}
                  </span>
                  <span class="badge bg-info-subtle text-info-emphasis border border-info-subtle ms-1">
                    ${escapeHtml(batch.term || "1st Semester")}
                  </span>
                </p>

              </div>


              <div
                class="registrar-student-detail__field"
              >

                <label>
                  Batch Identifier
                </label>

                <p>
                  ${escapeHtml(
                    batch.batchLabel
                  )}
                </p>

              </div>


              ${isAssessment ? `
              <div
                class="registrar-student-detail__field"
              >
                <label>
                  Assessment Venue
                </label>
                <p>
                  ${escapeHtml(
                    batch.assessmentVenue || "—"
                  )}
                </p>
              </div>

              <div
                class="registrar-student-detail__field"
              >
                <label>
                  Assessor
                </label>
                <p>
                  ${escapeHtml(
                    batch.examinerName ||
                    batch.trainer ||
                    "—"
                  )}
                </p>
              </div>

              <div
                class="registrar-student-detail__field"
              >
                <label>
                  Assessment Date
                </label>
                <p>
                  ${formatDate(
                    batch.startDate || batch.endDate
                  )}
                </p>
              </div>
              ` : `
              <div
                class="registrar-student-detail__field"
              >

                <label>
                  Class duration
                </label>

                <p>
                  ${batch.durationDays}

                  training day${
                    batch.durationDays === 1
                      ? ""
                      : "s"
                  }
                </p>

              </div>


              <div
                class="registrar-student-detail__field"
              >

                <label>
                  Trainer
                </label>

                <p>
                  ${escapeHtml(
                    batch.trainer ||
                    "—"
                  )}
                </p>

              </div>


              <div
                class="registrar-student-detail__field"
              >

                <label>
                  Start date
                </label>

                <p>
                  ${formatDate(
                    batch.startDate
                  )}
                </p>

              </div>


              <div
                class="registrar-student-detail__field"
              >

                <label>
                  End date
                </label>

                <p>
                  ${formatDate(
                    batch.endDate
                  )}
                </p>

              </div>
              `}


              <div
                class="registrar-student-detail__field"
              >

                <label>
                  Schedule
                </label>

                <p>
                  ${escapeHtml(
                    scheduleLabel(
                      batch.schedule
                    )
                  )}
                </p>

              </div>


              ${
                isActive

                  ? `
                    <div
                      class="registrar-student-detail__field"
                    >

                      <label>
                        Activated on
                      </label>

                      <p>
                        ${formatDateTime(
                          batch.finalizedAt
                        )}
                      </p>

                    </div>
                  `

                  : ""
              }


            </div>

          </section>


          <section
            class="registrar-student-detail__section mb-0"
          >

            <h4
              class="registrar-student-detail__heading"
            >

              <i
                class="bi bi-people-fill"
                aria-hidden="true"
              ></i>

              ${isAssessment ? "Candidates" : "Students"}
              (${batch.studentCount})

            </h4>


            <div
              class="table-responsive"
            >

              <table
                class="table registrar-table align-middle mb-0"
                style="table-layout: auto; width: 100%;"
              >

                <thead>

                  <tr>

                    <th style="width: 45px; min-width: 45px;">
                      #
                    </th>

                    <th style="width: 140px; min-width: 120px;">
                      Last Name
                    </th>

                    <th style="width: 140px; min-width: 120px;">
                      First Name
                    </th>

                    <th style="min-width: 200px;">
                      Program
                    </th>

                    <th style="width: 185px; min-width: 175px;">
                      Status
                    </th>

                    <th style="width: 130px; min-width: 125px;" class="text-end">
                      Action
                    </th>

                  </tr>

                </thead>


                <tbody>

                  ${
                    studentRows ||

                    `
                      <tr>

                        <td
                          colspan="6"
                          class="text-muted"
                        >
                          ${isAssessment ? "No candidates" : "No students"}
                        </td>

                      </tr>
                    `
                  }

                </tbody>

              </table>

            </div>

          </section>

        `;
      }


      /*
       * Modal footer.
       */
      if (modalFooterEl) {
        modalFooterEl.innerHTML = `
          <div class="d-flex w-100 justify-content-between align-items-center">
            <button
              type="button"
              class="btn btn-outline-primary btn-sm"
              id="finalized-override-open-btn"
              data-template-id="${escapeHtml(batch.id)}"
              data-batch-name="${escapeHtml(batch.batchLabel || batch.batchName || "")}"
              data-course-id="${escapeHtml(batch.courseId || "")}"
              data-course-name="${escapeHtml(batch.courseName || "")}"
            >
              <i class="bi bi-person-plus-fill me-1" aria-hidden="true"></i>
              ${isAssessment ? "Insert Candidate" : "Insert Student"}
            </button>
            <div class="d-flex gap-2">
              <button
                type="button"
                class="btn btn-outline-secondary px-4"
                data-bs-dismiss="modal"
              >
                Close
              </button>
              ${
                isActive
                  ? ""
                  : `
                    <a
                      href="${editUrl(batch)}"
                      class="btn btn-outline-dark px-4"
                    >
                      Edit schedule
                    </a>
                    <button
                      type="button"
                      class="btn btn-success px-4 finalized-finalize-btn"
                      data-id="${escapeHtml(batch.id)}"
                    >
                      Activate batch
                    </button>
                  `
              }
            </div>
          </div>
        `;
      }


      modal.show();
    }


    /*
    |--------------------------------------------------------------------------
    | HANDLE BATCH ACTIVATION
    |--------------------------------------------------------------------------
    */

    function handleActivate(id) {

      const batch =
        allBatches.find(
          (b) =>
            b.id === id
        );


      /*
       * Do nothing if:
       * - batch does not exist
       * - batch is already active
       */
      if (
        !batch ||
        batch.status === "active"
      ) {
        return;
      }


      /*
       * Reuse your existing confirmation modal.
       *
       * The modal file may still use "Finalize"
       * terminology internally, but the actual
       * backend action is now activation.
       */
      showFinalizeBatchConfirm(
        batch,

        async () => {

          try {

            /*
             * Activate through backend.
             */
            const saved =
              await activateBatch(
                id
              );


            /*
             * Update local batch list.
             */
            const idx =
              allBatches.findIndex(
                (b) =>
                  b.id === id
              );


            if (idx >= 0) {

              allBatches[idx] =
                saved;

            } else {

              allBatches.unshift(
                saved
              );

            }


            /*
             * Close modal.
             */
            modal?.hide();


            /*
             * Re-render UI.
             */
            render();

          } catch (err) {

            /*
             * Show activation error.
             */
            showToast(
              err.message ||
              "Could not activate batch.",
              "danger"
            );

          }

        }
      );
    }


    /*
    |--------------------------------------------------------------------------
    | RENDER PAGE
    |--------------------------------------------------------------------------
    */

    function render() {

      renderCategoryTabs();

      const batches =
        filteredBatches();


      /*
       * Count ACTIVE batches.
       */
      const activeCount =
        allBatches.filter(
          (b) =>
            b.status === "active"
        ).length;


      if (countEl) {

        countEl.textContent =
          String(
            activeCount
          );

      }


      /*
       * Render statistics
       * based on currently filtered batches.
       */
      renderStats(
        filteredBatches()
      );


      /*
       * Populate course dropdown.
       */
      populateCourseFilter();


      /*
       * Empty state.
       */
      if (
        batches.length === 0
      ) {

        if (listEl) {

          listEl.innerHTML =
            "";

          listEl.classList.add(
            "d-none"
          );

        }


        if (emptyEl) {
          const titleEl = emptyEl.querySelector(".fw-semibold");
          const descEl = emptyEl.querySelector(".text-muted");
          if (titleEl && descEl) {
            if (allBatches.length > 0) {
              titleEl.textContent = "No batches found";
              descEl.textContent = "No batches match the selected tab or search criteria.";
            } else {
              titleEl.textContent = "No finalized batches yet";
              descEl.textContent = "Save a schedule in Batching & Scheduling first — it will appear here as a draft.";
            }
          }
          emptyEl.classList.remove(
            "d-none"
          );
        }

        return;
      }


      /*
       * Display cards.
       */
      listEl?.classList.remove(
        "d-none"
      );


      emptyEl?.classList.add(
        "d-none"
      );


      if (listEl) {

        listEl.innerHTML = `

          <div
            class="row g-3"
          >

            ${batches
              .map(
                (b) =>
                  `
                    <div
                      class="col-md-6 col-xl-4"
                    >
                      ${renderCard(b)}
                    </div>
                  `
              )
              .join("")}

          </div>

        `;

      }
    }


    /*
    |--------------------------------------------------------------------------
    | LOAD DATA
    |--------------------------------------------------------------------------
    */

    async function load() {

      try {

        allBatches =
          await fetchBatches();


        render();

      } catch (err) {

        if (emptyEl) {

          emptyEl.classList.remove(
            "d-none"
          );


          const errorText =
            emptyEl.querySelector(
              "p.text-muted"
            );


          if (errorText) {

            errorText.textContent =
              err.message;

          }

        }


        listEl?.classList.add(
          "d-none"
        );

      }
    }


    /*
    |--------------------------------------------------------------------------
    | BATCH LIST CLICK EVENTS
    |--------------------------------------------------------------------------
    */

    listEl?.addEventListener(
      "click",
      (e) => {

        /*
         * View details.
         */
        const viewBtn =
          e.target.closest(
            ".finalized-view-btn"
          );


        if (viewBtn) {

          openDetail(
            viewBtn.dataset.id
          );

          return;
        }


        /*
         * Activate batch.
         */
        const activateBtn =
          e.target.closest(
            ".finalized-finalize-btn"
          );


        if (activateBtn) {

          handleActivate(
            activateBtn.dataset.id
          );

        }

      }
    );


    /*
    |--------------------------------------------------------------------------
    | MODAL FOOTER CLICK EVENTS
    |--------------------------------------------------------------------------
    */

    modalFooterEl?.addEventListener(
      "click",
      (e) => {

        const activateBtn =
          e.target.closest(
            ".finalized-finalize-btn"
          );


        if (activateBtn) {

          handleActivate(
            activateBtn.dataset.id
          );

        }

      }
    );


    /*
    |--------------------------------------------------------------------------
    | SEARCH
    |--------------------------------------------------------------------------
    */

    searchEl?.addEventListener(
      "input",
      (e) => {

        searchQuery =
          e.target.value;

        render();

      }
    );


    /*
    |--------------------------------------------------------------------------
    | COURSE FILTER
    |--------------------------------------------------------------------------
    */

    courseFilterEl?.addEventListener(
      "change",
      (e) => {

        courseFilter =
          e.target.value;

        render();

      }
    );


    /*
    |--------------------------------------------------------------------------
    | STATUS TABS
    |--------------------------------------------------------------------------
    */

    const statusTabEls =
      document.querySelectorAll(
        ".registrar-status-tab"
      );


    statusTabEls.forEach(
      (tab) => {

        tab.addEventListener(
          "click",
          () => {

            /*
             * Expected values:
             *
             * data-status="active"
             * data-status="draft"
             */
            activeTab =
              tab.dataset.status;


            /*
             * Update active tab styling.
             */
            statusTabEls.forEach(
              (item) => {

                const isActive =
                  item === tab;


                item.classList.toggle(
                  "active",
                  isActive
                );


                item.setAttribute(
                  "aria-selected",
                  String(
                    isActive
                  )
                );

              }
            );


            /*
             * Reset course filter
             * when switching tabs.
             */
            courseFilter =
              "";


            if (courseFilterEl) {

              courseFilterEl.value =
                "";

            }


            /*
             * Re-render.
             */
            render();

          }
        );

      }
    );


    /*
    |--------------------------------------------------------------------------
    | STATUS FILTER
    |--------------------------------------------------------------------------
    */

    statusFilterEl?.addEventListener(
      "change",
      (e) => {

        statusFilter =
          e.target.value;

        render();

      }
    );


    const ayFilterEl =
      document.getElementById(
        "finalized-ay-filter"
      );

    const termFilterEl =
      document.getElementById(
        "finalized-term-filter"
      );

    ayFilterEl?.addEventListener(
      "change",
      (e) => {
        ayFilter = e.target.value;
        render();
      }
    );

    termFilterEl?.addEventListener(
      "change",
      (e) => {
        termFilter = e.target.value;
        render();
      }
    );

    // -------------------------------------------------------------
    // FINALIZED BATCH OVERRIDE MODAL & ACTIONS
    // -------------------------------------------------------------
    function openBatchModal(batchOrId) {
      if (!batchOrId) return;
      const id = typeof batchOrId === "object" ? batchOrId.id : batchOrId;
      openDetail(id);
    }
    window.openBatchModal = openBatchModal;
    window.openDetail = openDetail;

    const finalizedOverrideModalEl =
      document.getElementById(
        "finalized-override-modal"
      );

    const finalizedOverrideModal =
      finalizedOverrideModalEl && window.bootstrap
        ? bootstrap.Modal.getOrCreateInstance(
            finalizedOverrideModalEl
          )
        : null;

    const finalizedOverrideSearchEl =
      document.getElementById(
        "finalized-override-search"
      );

    const finalizedOverrideListEl =
      document.getElementById(
        "finalized-override-students-list"
      );

    async function loadFinalizedOverrideCandidates(q = "") {
      if (!finalizedOverrideListEl) return;
      finalizedOverrideListEl.innerHTML =
        '<tr><td colspan="5" class="text-center text-muted py-3"><i class="bi bi-hourglass-split me-1"></i>Searching students...</td></tr>';
      try {
        const res = await fetch(
          `/registrar/api/batching/override-candidates/?q=${encodeURIComponent(
            q
          )}`
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load candidates.");
        const students = data.students || [];

        if (!students.length) {
          finalizedOverrideListEl.innerHTML =
            '<tr><td colspan="5" class="text-center text-muted py-3">No matching students found.</td></tr>';
          return;
        }

        finalizedOverrideListEl.innerHTML = students
          .map(
            (s) => `
          <tr>
            <td class="fw-bold">${escapeHtml(s.fullName)}</td>
            <td><code class="text-muted">${escapeHtml(s.studentId || "—")}</code></td>
            <td><span class="badge text-bg-light border">${escapeHtml(s.program || "—")}</span></td>
            <td>
              ${
                s.currentBatch
                  ? `<span class="badge text-bg-info text-dark">${escapeHtml(
                      s.currentBatch
                    )}</span>`
                  : '<span class="badge text-bg-secondary">Unassigned</span>'
              }
            </td>
            <td class="text-end">
              <button type="button" class="btn btn-primary btn-sm px-2 finalized-override-insert-btn"
                data-regid="${escapeHtml(s.registrationId || "")}"
                data-profid="${escapeHtml(s.profileId || "")}"
                data-first="${escapeHtml(s.firstName)}"
                data-last="${escapeHtml(s.lastName)}"
                data-prog="${escapeHtml(s.program)}"
                data-progtype="${escapeHtml(s.programType || "training")}">
                <i class="bi bi-plus-circle me-1"></i>Insert into Batch
              </button>
            </td>
          </tr>`
          )
          .join("");
      } catch (err) {
        finalizedOverrideListEl.innerHTML = `<tr><td colspan="5" class="text-center text-danger py-3">${escapeHtml(
          err.message
        )}</td></tr>`;
      }
    }

    document.addEventListener("click", (e) => {
      const openBtn = e.target.closest("#finalized-override-open-btn");
      if (openBtn) {
        currentModalBatch = openBtn.dataset.templateId;
        if (finalizedOverrideSearchEl) finalizedOverrideSearchEl.value = "";
        loadFinalizedOverrideCandidates("");
        finalizedOverrideModal?.show();
        return;
      }

      const removeBtn = e.target.closest(".override-remove-btn");
      if (removeBtn) {
        const templateId = removeBtn.dataset.templateId;
        const firstName = removeBtn.dataset.first;
        const lastName = removeBtn.dataset.last;

        showActionConfirm({
          title: "Remove Student from Batch",
          message: `Are you sure you want to remove ${firstName} ${lastName} from this batch?`,
          icon: "bi-trash-fill",
          iconBgClass: "bg-danger-subtle text-danger",
          confirmText: "Yes, Remove",
          confirmBtnClass: "btn-danger",
          onConfirm: async () => {
            removeBtn.disabled = true;
            try {
              const res = await fetch("/registrar/api/batching/override-remove/", {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  "X-CSRFToken": getCsrfToken(),
                },
                body: JSON.stringify({
                  templateId,
                  firstName,
                  lastName,
                }),
              });
              const data = await res.json().catch(() => ({}));
              if (!res.ok || !data.ok) throw new Error(data.error || "Failed to remove student.");

              const idx = allBatches.findIndex((b) => String(b.id) === String(templateId));
              if (idx !== -1 && data.batch) {
                allBatches[idx] = data.batch;
                openDetail(data.batch.id);
              }
              render();
              showToast("Student removed from batch.", "success");
            } catch (err) {
              showToast(err.message || "Failed to remove student.", "danger");
              removeBtn.disabled = false;
            }
          },
        });
        return;
      }

      const statusBtn = e.target.closest(".competency-status-btn");
      if (statusBtn) {
        const templateId = statusBtn.dataset.templateId;
        const firstName = statusBtn.dataset.first;
        const lastName = statusBtn.dataset.last;
        const status = statusBtn.dataset.status;

        statusBtn.disabled = true;
        (async () => {
          try {
            const res = await fetch("/registrar/api/batching/update-competency-status/", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "X-CSRFToken": getCsrfToken(),
              },
              body: JSON.stringify({
                templateId,
                firstName,
                lastName,
                status,
              }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.ok) throw new Error(data.error || "Failed to update status.");

            const idx = allBatches.findIndex((b) => String(b.id) === String(templateId));
            if (idx !== -1 && data.batch) {
              allBatches[idx] = data.batch;
              openDetail(data.batch.id);
            }
            render();
            showToast(data.message || `Status updated to ${status}.`, "success");
          } catch (err) {
            showToast(err.message || "Failed to update competency status.", "danger");
            statusBtn.disabled = false;
          }
        })();
        return;
      }

      const sendBtn = e.target.closest(".send-result-btn");
      if (sendBtn) {
        const templateId = sendBtn.dataset.templateId;
        const firstName = sendBtn.dataset.first;
        const lastName = sendBtn.dataset.last;
        const status = sendBtn.dataset.status;

        showActionConfirm({
          title: "Send Assessment Result",
          message: `Send official assessment result (${status}) to ${firstName} ${lastName} via email and student portal account?`,
          icon: "bi-send-fill",
          iconBgClass: "bg-primary-subtle text-primary",
          confirmText: "Confirm & Send",
          confirmBtnClass: "btn-primary",
          onConfirm: async () => {
            const originalHtml = sendBtn.innerHTML;
            sendBtn.disabled = true;
            sendBtn.innerHTML = '<span class="spinner-border spinner-border-sm me-1" role="status"></span>Sending...';

            const controller = new AbortController();
            const timer = window.setTimeout(() => controller.abort(), 30000);
            try {
              const res = await fetch("/registrar/api/batching/send-assessment-result/", {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  "X-CSRFToken": getCsrfToken(),
                },
                body: JSON.stringify({
                  templateId,
                  firstName,
                  lastName,
                  status,
                }),
                signal: controller.signal,
              });
              const data = await res.json().catch(() => ({}));
              if (!res.ok || !data.ok) throw new Error(data.error || "Server busy — failed to send assessment result.");

              const idx = allBatches.findIndex((b) => String(b.id) === String(templateId));
              if (idx !== -1 && data.batch) {
                allBatches[idx] = data.batch;
                openDetail(data.batch.id);
              }
              render();
              if (window.VtiacToast) {
                window.VtiacToast.notifyEmail(data, "Assessment Result Updated");
              } else if (data.emailSent || data.email_sent) {
                showToast(`Result saved & email sent to ${data.recipient_email || firstName + " " + lastName}.`, "success");
              } else {
                showToast(data.email_error || "Result saved, but server is busy — email could not be sent.", "warning");
              }
            } catch (err) {
              const msg = err && err.name === "AbortError"
                ? "Server busy — email request timed out. Please try again."
                : (err.message || "Server busy — failed to send assessment result.");
              if (window.VtiacToast) {
                window.VtiacToast.show("error", "Request Failed", msg);
              } else {
                showToast(msg, "danger");
              }
              sendBtn.disabled = false;
              sendBtn.innerHTML = originalHtml;
            } finally {
              window.clearTimeout(timer);
            }
          },
        });
        return;
      }
    });

    finalizedOverrideSearchEl?.addEventListener("input", (e) => {
      loadFinalizedOverrideCandidates(e.target.value);
    });

    finalizedOverrideListEl?.addEventListener("click", async (e) => {
      const btn = e.target.closest(".finalized-override-insert-btn");
      if (!btn) return;
      btn.disabled = true;

      const student = {
        firstName: btn.dataset.first,
        lastName: btn.dataset.last,
        registrationId: btn.dataset.regid,
        profileId: btn.dataset.profid,
        program: btn.dataset.prog,
        programType: btn.dataset.progtype,
      };

      if (!currentModalBatch) {
        showToast("Batch not found.", "danger");
        btn.disabled = false;
        return;
      }

      try {
        const res = await fetch("/registrar/api/batching/override-insert/", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRFToken": getCsrfToken(),
          },
          body: JSON.stringify({
            templateId: currentModalBatch,
            student,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) throw new Error(data.error || "Failed to insert student.");

        finalizedOverrideModal?.hide();

        // Update batch locally and re-render cards
        const idx = allBatches.findIndex((b) => String(b.id) === String(currentModalBatch));
        if (idx !== -1 && data.batch) {
          allBatches[idx] = data.batch;
        }
        render();

        setTimeout(() => {
          if (currentModalBatch) {
            openDetail(currentModalBatch);
          }
          showToast(data.message || "Student inserted into batch successfully.", "success");
        }, 250);
      } catch (err) {
        showToast(err.message || "Failed to insert student.", "danger");
        btn.disabled = false;
      }
    });

    /*
    |--------------------------------------------------------------------------
    | INITIAL LOAD
    |--------------------------------------------------------------------------
    */

    const urlParams = new URLSearchParams(window.location.search);
    const catParam = (urlParams.get("category") || "").toLowerCase();
    if (catParam === "assessment" || catParam === "national") {
      activeCategoryTab = "assessment";
    } else if (catParam === "all") {
      activeCategoryTab = "all";
    } else if (catParam === "training" || catParam === "institutional") {
      activeCategoryTab = "training";
    }

    renderCategoryTabs();
    load();

  }
);