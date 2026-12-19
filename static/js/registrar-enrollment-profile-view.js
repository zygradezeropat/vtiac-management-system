/**
 * TESDA Learner's Profile Form — read-only view for registrar enrollment modal.
 */

import { FILE_PREVIEW_ICON } from "./file-upload-preview.js";
import { escapeHtml } from "./registrar-student-detail.js";

function reviewStatusBadge(status, rejectionReason, doc = {}) {
  const isMissing = Boolean(doc.isMissing || !doc.uploaded || status === "missing");
  if (isMissing) {
    if (doc.required) {
      return `<span class="badge registrar-doc-review__badge registrar-doc-review__badge--missing"><i class="bi bi-exclamation-circle me-1"></i>Missing (Required)</span>`;
    }
    return `<span class="badge registrar-doc-review__badge registrar-doc-review__badge--optional"><i class="bi bi-dash-circle me-1"></i>Not uploaded (Optional)</span>`;
  }
  const s = status || "pending";
  if (s === "approved") {
    return `<span class="badge registrar-doc-review__badge registrar-doc-review__badge--approved"><i class="bi bi-check-circle me-1"></i>Approved</span>`;
  }
  if (s === "rejected") {
    const reason = rejectionReason
      ? `<p class="registrar-doc-review__reject-reason mb-0 mt-1"><strong>Reason:</strong> ${escapeHtml(rejectionReason)}</p>`
      : "";
    return `<span class="badge registrar-doc-review__badge registrar-doc-review__badge--rejected"><i class="bi bi-x-circle me-1"></i>Rejected</span>${reason}`;
  }
  return `<span class="badge registrar-doc-review__badge registrar-doc-review__badge--pending"><i class="bi bi-clock me-1"></i>Pending review</span>`;
}

function docReviewActions(doc, released) {
  if (!doc.reviewable || released) return "";
  const status = (doc.reviewStatus || "").toLowerCase();

  // Once a document is reviewed (approved or rejected), hide the action buttons
  if (status === "approved" || status === "rejected") return "";

  return `<div class="registrar-doc-review__actions" role="group" aria-label="Review ${escapeHtml(doc.title)}">
    <button
      type="button"
      class="registrar-doc-review__btn registrar-doc-review__btn--approve doc-review-approve-btn"
      data-doc-key="${escapeHtml(doc.key)}"
      title="Approve document"
      aria-label="Approve ${escapeHtml(doc.title)}"
    >
      <i class="bi bi-check-lg" aria-hidden="true"></i>
    </button>
    <button
      type="button"
      class="registrar-doc-review__btn registrar-doc-review__btn--reject doc-review-reject-btn"
      data-doc-key="${escapeHtml(doc.key)}"
      data-doc-title="${escapeHtml(doc.title)}"
      title="Reject document"
      aria-label="Reject ${escapeHtml(doc.title)}"
    >
      <i class="bi bi-x-lg" aria-hidden="true"></i>
    </button>
  </div>`;
}

function renderDocumentRows(docs, released) {
  return docs
    .filter((doc) => doc.required || doc.uploaded || !doc.isMissing)
    .map((doc) => {
      const isMissing = Boolean(doc.isMissing || !doc.uploaded || doc.reviewStatus === "missing");
      const isRequired = Boolean(doc.required);

      let metaHtml = "";
      if (isMissing) {
        metaHtml = isRequired
          ? `<span class="text-danger fw-semibold"><i class="bi bi-exclamation-triangle me-1"></i>Required document not uploaded by student</span>`
          : `<span class="text-muted"><i class="bi bi-info-circle me-1"></i>Optional document — not uploaded</span>`;
      } else {
        const metaParts = [doc.filename, doc.subtitle, doc.uploadedAt ? `Uploaded ${doc.uploadedAt}` : ""]
          .filter(Boolean);
        metaHtml = escapeHtml(metaParts.join(" · "));
      }

      const itemClass = isMissing && isRequired
        ? "registrar-doc-review__item registrar-doc-review__item--missing"
        : isMissing
        ? "registrar-doc-review__item registrar-doc-review__item--optional"
        : "registrar-doc-review__item";

      const titleSuffix = isRequired
        ? '<span class="text-danger ms-1 fw-bold" title="Required">*</span>'
        : '<span class="text-muted fw-normal small ms-1">(optional)</span>';

      // Action buttons and view button ONLY appear when document is uploaded
      const actions = (!isMissing && doc.reviewable) ? docReviewActions(doc, released) : "";
      const previewBtn = (!isMissing && doc.fileUrl)
        ? `<button
            type="button"
            class="file-preview-btn"
            data-doc-key="${escapeHtml(doc.key)}"
            data-preview-url="${escapeHtml(doc.fileUrl)}"
            data-preview-name="${escapeHtml(doc.filename || doc.title)}"
            aria-label="Preview ${escapeHtml(doc.title)}"
            title="View ${escapeHtml(doc.title)}"
          >
            ${FILE_PREVIEW_ICON}
          </button>`
        : "";

      const toolsHtml = (actions || previewBtn)
        ? `<div class="registrar-doc-review__tools">${actions}${previewBtn}</div>`
        : `<div class="registrar-doc-review__tools"><span class="badge bg-light text-muted border text-2xs px-2 py-1">No file attached</span></div>`;

      return `<li class="${itemClass}" data-doc-key="${escapeHtml(doc.key)}">
        <div class="registrar-doc-review__info">
          <p class="registrar-doc-review__title mb-0">${escapeHtml(doc.title)} ${titleSuffix}</p>
          <p class="registrar-doc-review__meta mb-0">${metaHtml}</p>
          ${reviewStatusBadge(doc.reviewStatus, doc.rejectionReason, doc)}
        </div>
        ${toolsHtml}
      </li>`;
    })
    .join("");
}

export function renderDocumentSubmissionIndicatorsSection(detail) {
  const docIndicators = detail?.docIndicators;
  const digital = docIndicators?.digital;
  const hardCopy = docIndicators?.hardCopy;

  const isDigitalUploaded = Boolean(digital?.isUploaded);
  const digitalBadgeClass = digital?.badgeClass || (isDigitalUploaded ? "registrar-doc-badge--uploaded" : "registrar-doc-badge--pending");
  const digitalLabel = digital?.label || (isDigitalUploaded ? "Uploaded" : "Pending");

  const isHardSubmitted = Boolean(hardCopy?.isSubmitted);
  const hardBadgeClass = hardCopy?.badgeClass || (isHardSubmitted ? "registrar-doc-badge--hard-submitted" : "registrar-doc-badge--hard-pending");
  const hardLabel = hardCopy?.label || (isHardSubmitted ? "Hard Copies: Submitted" : "Hard Copies: Pending");

  const hardCopyItems = (hardCopy?.items || []).filter((item) => item.required || item.isUploaded);
  const itemsHtml = hardCopyItems
    .map((item) => {
      const checked = item.received ? "checked" : "";
      const isUploaded = Boolean(item.isUploaded);
      const filename = item.filename || "";
      const fileUrl = item.fileUrl || "";
      const iconClass = item.icon_bi || "bi-file-earmark-text";
      const canCheckWithoutUpload = item.key === "photo_2x2";
      const isDisabled = isHardSubmitted || item.received || (!isUploaded && !canCheckWithoutUpload);

      let fileLine = "";
      if (isUploaded && fileUrl) {
        fileLine = `
          <div class="d-flex align-items-center justify-content-between gap-2 mt-2 pt-2 border-top border-light-subtle">
            <div class="d-flex align-items-center gap-2 min-w-0">
              <span class="badge bg-primary-subtle text-primary border border-primary-subtle rounded-pill px-2 py-1" style="font-size:0.7rem;">
                <i class="bi bi-cloud-arrow-up-fill me-1"></i>Uploaded
              </span>
              <span class="text-muted text-truncate small" style="max-width: 11rem; font-size:0.78rem;" title="${escapeHtml(filename)}">
                ${escapeHtml(filename)}
              </span>
            </div>
            <button
              type="button"
              class="btn btn-sm btn-light border rounded-circle d-inline-flex align-items-center justify-content-center text-secondary file-preview-btn flex-shrink-0"
              style="width:28px;height:28px;"
              data-preview-url="${escapeHtml(fileUrl)}"
              data-preview-name="${escapeHtml(filename || item.title)}"
              title="View uploaded ${escapeHtml(item.title)}"
              aria-label="View ${escapeHtml(item.title)}"
              onclick="event.stopPropagation();"
            >
              <i class="bi bi-eye" aria-hidden="true"></i>
            </button>
          </div>`;
      } else if (canCheckWithoutUpload) {
        fileLine = `<div class="text-muted text-2xs mt-2 pt-2 border-top border-light-subtle"><i class="bi bi-image me-1"></i>Physical prints only (online upload not required)</div>`;
      } else if (item.required) {
        fileLine = `<div class="text-danger text-2xs mt-2 pt-2 border-top border-light-subtle"><i class="bi bi-exclamation-triangle me-1"></i>Required document not uploaded by applicant</div>`;
      } else {
        fileLine = `<div class="text-muted text-2xs mt-2 pt-2 border-top border-light-subtle"><i class="bi bi-dash-circle me-1"></i>Not uploaded (optional)</div>`;
      }

      const isMissingUpload = !isUploaded && !canCheckWithoutUpload && !item.received;
      const stateBorderClass = item.received
        ? "border-success"
        : isMissingUpload
          ? "border-danger-subtle"
          : "border-warning-subtle";
      const stateBgColor = item.received ? "#f0fdf4" : isMissingUpload ? "#fef2f2" : "#fefce8";
      const stateIconClass = item.received
        ? "bg-success-subtle text-success"
        : isMissingUpload
          ? "bg-danger-subtle text-danger"
          : "bg-warning-subtle text-warning-emphasis";
      const stateBadgeClass = item.received
        ? "bg-success-subtle text-success border border-success-subtle"
        : isMissingUpload
          ? "bg-danger-subtle text-danger border border-danger-subtle"
          : "bg-warning-subtle text-warning-emphasis border border-warning-subtle";

      return `
        <div class="col-md-6">
          <label class="registrar-hard-copies-item d-flex flex-column justify-content-between p-3 rounded-4 border shadow-sm h-100 mb-0 overflow-hidden ${isDisabled ? "" : "cursor-pointer"} ${stateBorderClass}" style="transition: box-shadow 0.15s ease, border-color 0.15s ease, background-color 0.15s ease; background-color: ${stateBgColor} !important;">
            <input class="visually-hidden hard-copy-doc-check" type="checkbox" data-key="${escapeHtml(item.key)}" ${checked}${isDisabled ? " disabled" : ""}>
            <div class="d-flex align-items-start justify-content-between gap-2 w-100" style="min-width:0;">
              <div class="d-flex align-items-start gap-2 flex-grow-1" style="min-width:0;">
                <div class="rounded-3 ${stateIconClass} d-flex align-items-center justify-content-center flex-shrink-0 hard-copy-item-icon" style="width:36px;height:36px;">
                  <i class="bi ${escapeHtml(iconClass)} fs-5" aria-hidden="true"></i>
                </div>
                <div class="flex-grow-1" style="min-width:0;">
                  <div class="fw-semibold text-dark small" style="word-break:break-word;line-height:1.25;">
                    ${escapeHtml(item.title)} ${item.required ? '<span class="text-danger">*</span>' : '<span class="text-muted text-2xs">(optional)</span>'}
                  </div>
                  ${item.hint ? `<div class="text-muted text-2xs mt-0.5" style="word-break:break-word;line-height:1.3;">${escapeHtml(item.hint)}</div>` : ""}
                </div>
              </div>
              <span class="badge rounded-pill px-2 py-1 flex-shrink-0 ${stateBadgeClass} text-2xs hard-copy-item-badge">
                ${item.received ? '<i class="bi bi-check-circle-fill me-1"></i>Received' : isMissingUpload ? '<i class="bi bi-x-circle me-1"></i>Pending' : '<i class="bi bi-clock me-1"></i>Pending'}
              </span>
            </div>
            ${fileLine}
          </label>
        </div>`;
    })
    .join("");

  const receivedMeta = isHardSubmitted
    ? `<span class="text-muted small"><i class="bi bi-calendar-check me-1"></i>Received on: <strong>${escapeHtml(hardCopy?.submittedAt || "On file")}</strong>${hardCopy?.receivedBy ? ` by <strong>${escapeHtml(hardCopy.receivedBy)}</strong>` : ""}</span>`
    : `<span class="text-muted small"><i class="bi bi-clock me-1"></i>Waiting for student to submit physical copies to the registrar office.</span>`;

  return `
    <section class="tesda-view-section mt-3 p-3 p-md-4 rounded-4 bg-white border shadow-sm" data-hard-copies-section>
      <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
        <div class="d-flex align-items-center gap-3">
          <div class="rounded-circle bg-success-subtle text-success d-flex align-items-center justify-content-center flex-shrink-0" style="width:42px;height:42px;">
            <i class="bi bi-file-earmark-check-fill fs-5" aria-hidden="true"></i>
          </div>
          <div>
            <h4 class="tesda-view-section__title mb-0">Document Submission Indicators</h4>
            <p class="text-muted small mb-0" style="font-size:0.78rem;">Track submission status and ensure all required documents are complete.</p>
          </div>
        </div>
        <div class="d-flex flex-wrap gap-2 align-items-center">
          <span class="badge rounded-pill px-2.5 py-1.5 registrar-doc-badge ${digitalBadgeClass}">
            <i class="bi ${isDigitalUploaded ? "bi-cloud-check-fill" : "bi-cloud-arrow-up"} me-1"></i>${escapeHtml(digitalLabel)}
          </span>
          <span class="badge rounded-pill px-2.5 py-1.5 registrar-doc-badge ${hardBadgeClass}">
            <i class="bi ${isHardSubmitted ? "bi-file-earmark-check-fill" : "bi-file-earmark-x"} me-1"></i>${escapeHtml(hardLabel)}
          </span>
        </div>
      </div>

      <div class="rounded-4 p-3 mb-3 border ${isHardSubmitted ? "border-success-subtle" : "border-warning-subtle"}" style="${isHardSubmitted ? "background: linear-gradient(90deg, rgba(220,252,231,0.55) 0%, rgba(209,250,229,0.85) 100%);" : "background: linear-gradient(90deg, rgba(254,249,195,0.45) 0%, rgba(254,243,199,0.75) 100%);"}">
        <div class="d-flex flex-wrap align-items-center justify-content-between gap-3">
          <div class="d-flex align-items-center gap-3">
            <div class="rounded-circle d-flex align-items-center justify-content-center flex-shrink-0 ${isHardSubmitted ? "bg-success text-white" : "bg-warning text-dark"}" style="width:40px;height:40px;">
              <i class="bi ${isHardSubmitted ? "bi-check-lg fs-5" : "bi-exclamation-lg fs-5"}" aria-hidden="true"></i>
            </div>
            <div>
              <div class="fw-bold text-dark">${isHardSubmitted ? "Hard Copies Submitted to Organization" : "Physical Hard Copies Not Yet Received"}</div>
              <div class="mt-0.5">${receivedMeta}</div>
            </div>
          </div>
          <div class="d-flex gap-2">
            ${isHardSubmitted ? `
              <span class="badge bg-success-subtle text-success border border-success-subtle rounded-pill px-3 py-2 d-inline-flex align-items-center gap-1 fw-semibold">
                <i class="bi bi-lock-fill"></i>Received
              </span>
            ` : `
              <button type="button" class="btn btn-success btn-sm rounded-pill px-3 fw-semibold hard-copies-toggle-btn" data-action="mark">
                <i class="bi bi-file-earmark-check-fill me-1"></i>Mark All Hard Copies Received
              </button>
            `}
          </div>
        </div>
      </div>

      <div class="row g-3 mb-3">
        ${itemsHtml}
      </div>

      <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 p-2 px-3 rounded-3 border border-primary-subtle" style="background-color: #f0f7ff;">
        <div class="d-flex align-items-center gap-2 flex-grow-1">
          <i class="bi bi-info-circle-fill text-primary flex-shrink-0" aria-hidden="true"></i>
          <input type="text" class="form-control form-control-sm border-0 bg-transparent shadow-none hard-copies-notes-input" placeholder="Optional notes (e.g. Received by Registrar, 1 PSA + 2 valid IDs)..." value="${escapeHtml(hardCopy?.notes || "")}"${isHardSubmitted ? " readonly" : ""}>
        </div>
        ${isHardSubmitted ? "" : `
        <button type="button" class="btn btn-sm btn-outline-primary rounded-pill px-3 hard-copies-save-checklist-btn">
          <i class="bi bi-save me-1"></i>Save Checklist & Notes
        </button>
        `}
      </div>
    </section>`;
}

export function confirmHardCopyLock(
  title = "Confirm Hard Copies Received",
  message = "Once marked as received, this student's hard-copy submission status will be locked and cannot be reverted to pending.",
  confirmLabel = "Yes, Mark as Received"
) {
  return new Promise((resolve) => {
    const backdrop = document.createElement("div");
    backdrop.className = "d-flex align-items-center justify-content-center p-3";
    backdrop.style.cssText =
      "position:fixed;inset:0;z-index:2000;background:rgba(15,23,42,0.55);";

    backdrop.innerHTML = `
      <div class="card border-0 shadow-lg rounded-4" style="max-width:420px;width:100%;" role="dialog" aria-modal="true">
        <div class="card-body p-4">
          <div class="d-flex align-items-start gap-3 mb-3">
            <div class="bg-warning-subtle text-warning rounded-circle d-flex align-items-center justify-content-center flex-shrink-0" style="width:40px;height:40px;">
              <i class="bi bi-exclamation-triangle-fill fs-5" aria-hidden="true"></i>
            </div>
            <div>
              <h5 class="fw-bold mb-1 text-dark">${escapeHtml(title)}</h5>
              <p class="text-muted small mb-0">${escapeHtml(message)}</p>
            </div>
          </div>
          <div class="d-flex justify-content-end gap-2 pt-2">
            <button type="button" class="btn btn-sm btn-outline-secondary" data-confirm-cancel>Cancel</button>
            <button type="button" class="btn btn-sm btn-success" data-confirm-ok>
              <i class="bi bi-check-circle-fill me-1"></i>${escapeHtml(confirmLabel)}
            </button>
          </div>
        </div>
      </div>`;

    const cleanup = (result) => {
      document.removeEventListener("keydown", onKey);
      backdrop.remove();
      resolve(result);
    };
    const onKey = (e) => {
      if (e.key === "Escape") cleanup(false);
    };
    document.addEventListener("keydown", onKey);
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) cleanup(false);
    });
    backdrop.querySelector("[data-confirm-cancel]")?.addEventListener("click", () => cleanup(false));
    backdrop.querySelector("[data-confirm-ok]")?.addEventListener("click", () => cleanup(true));

    document.body.appendChild(backdrop);
    backdrop.querySelector("[data-confirm-ok]")?.focus();
  });
}

export function renderUploadedDocumentsSection(detail) {
  const docs = detail?.uploadedDocuments || [];
  const paymentDocs = detail?.paymentDocuments || [];
  const isLocked = detail?.currentUserPrimaryRole === "cashier" && Boolean(detail?.registrarStaffTouched);
  const released = Boolean(detail?.documentsReviewReleased) || isLocked;

  if (!docs.length && !paymentDocs.length) {
    return `<section class="tesda-view-section registrar-doc-review mt-3">
      <h4 class="tesda-view-section__title"><i class="bi bi-folder2-open me-2" aria-hidden="true"></i>Uploaded Documents</h4>
      <p class="text-muted small mb-0">No documents have been uploaded yet.</p>
    </section>`;
  }

  let html = `<section class="tesda-view-section registrar-doc-review mt-3" data-doc-review-section>
    <h4 class="tesda-view-section__title"><i class="bi bi-folder2-open me-2" aria-hidden="true"></i>Uploaded Documents</h4>`;

  if (docs.length) {
    const hint = released
      ? "All documents were approved. The student may proceed to payment."
      : "Approve each file with the check button, or reject with X and provide a reason.";
    html += `<p class="tesda-view-section__hint mb-3">${escapeHtml(hint)}</p>
    <ul class="registrar-doc-review__list list-unstyled mb-0">${renderDocumentRows(docs, released)}</ul>`;
  }

  if (paymentDocs.length) {
    html += `<h5 class="tesda-view-section__subtitle mt-3 mb-2">Payment proofs</h5>
    <ul class="registrar-doc-review__list list-unstyled mb-0">${renderDocumentRows(paymentDocs, true)}</ul>`;
  }

  html += `</section>`;
  return html;
}

export function updateEnrollmentDocReviewFooter(detail) {
  const nextBtn = document.getElementById("view-enrollment-doc-next");
  if (!nextBtn) return;
  const isLocked = detail?.currentUserPrimaryRole === "cashier" && Boolean(detail?.registrarStaffTouched);
  if (isLocked) {
    nextBtn.classList.remove("d-none");
    nextBtn.disabled = true;
    nextBtn.classList.add("disabled");
    nextBtn.style.cursor = "not-allowed";
    nextBtn.style.opacity = "0.75";
    nextBtn.title = "Locked: This application was processed by Registrar Staff and cannot be modified while acting as Registrar.";
    nextBtn.innerHTML = '<i class="bi bi-lock-fill me-1"></i>Locked (Registrar Touch)';
    return;
  }
  const docs = detail?.uploadedDocuments || [];
  const hasReviewable = docs.some((d) => d.reviewable !== false);
  const hasMissingRequired = docs.some((d) => d.required && (d.isMissing || !d.uploaded));
  const allApproved = Boolean(detail?.allDocumentsApproved);
  const released = Boolean(detail?.documentsReviewReleased);

  if (!hasReviewable || released) {
    nextBtn.classList.add("d-none");
    nextBtn.disabled = true;
    return;
  }

  nextBtn.classList.remove("d-none");
  nextBtn.disabled = !allApproved;
  if (hasMissingRequired) {
    nextBtn.title = "Cannot release: required document(s) not uploaded by student";
  } else if (!allApproved) {
    nextBtn.title = "Approve every uploaded document before releasing to payment";
  } else {
    nextBtn.title = "Release student to the payment step";
  }
}

function fieldRow(label, value, cols = "col-md-4") {
  return `<div class="${cols} tesda-view-field">
    <span class="tesda-view-field__label">${escapeHtml(label)}</span>
    <p class="tesda-view-field__value">${escapeHtml(value || "—")}</p>
  </div>`;
}

function checkGrid(title, hint, options, selected, sectionNum) {
  const selectedSet = new Set(selected || []);
  const cells = (options || [])
    .map(
      (opt) => `<div class="col-md-4">
      <div class="tesda-view-check${selectedSet.has(opt) ? " tesda-view-check--on" : ""}">
        <i class="bi ${selectedSet.has(opt) ? "bi-check-square-fill" : "bi-square"}" aria-hidden="true"></i>
        <span>${escapeHtml(opt)}</span>
      </div>
    </div>`
    )
    .join("");
  return `<section class="tesda-view-section">
    <h4 class="tesda-view-section__title">${sectionNum}. ${escapeHtml(title)}</h4>
    ${hint ? `<p class="tesda-view-section__hint">${escapeHtml(hint)}</p>` : ""}
    <div class="row g-2">${cells}</div>
  </section>`;
}

export function renderTrainingLearnerProfile(detail) {
  const s1 = detail.section1;
  const s2 = detail.section2;
  const s3 = detail.section3;
  const s10 = detail.section10;

  const photoHtml = s10.photoUrl
    ? `<img src="${escapeHtml(s10.photoUrl)}" alt="Learner photo" class="tesda-view-photo__img" />`
    : `<span class="tesda-view-photo__placeholder text-muted small">Passport-size picture<br />taken within the<br />last 6 months</span>`;

  return `
    <div class="tesda-view-form">
      <header class="tesda-view-header text-center mb-3">
        <p class="tesda-view-header__agency mb-0 small text-muted">Technical Education and Skills Development Authority</p>
        <p class="tesda-view-header__agency-fil mb-1 small text-muted">Pangasiwaan sa Edukasyong Teknikal at Pagpapaunlad ng Kasanayan</p>
        <h2 class="tesda-view-header__title mb-0">Registration Form</h2>
        <h3 class="tesda-view-header__subtitle">LEARNER'S PROFILE FORM</h3>
        <p class="tesda-view-header__meta small text-muted mb-0">Ref. ${escapeHtml(detail.referenceId || "—")} · ${escapeHtml(detail.programTypeLabel || "")}</p>
      </header>

      <div class="tesda-view-layout">
        <div class="tesda-view-layout__main">
          <section class="tesda-view-section">
            <h4 class="tesda-view-section__title">1. T2MIS Auto Generated</h4>
            <div class="row g-2">
              ${fieldRow("TSMIS", s1.tsmis, "col-md-4")}
              ${
                detail?.id && detail?.currentUserPrimaryRole !== "cashier"
                  ? (() => {
                      const uliVal = s1.uli && s1.uli !== "—" ? String(s1.uli).trim() : "";
                      const hasUli = Boolean(uliVal);
                      return `<div class="col-md-4">
                        <div class="tesda-view-field">
                          <span class="tesda-view-field__label">Unique Learner Identifier (ULI)</span>
                          <div class="input-group input-group-sm mt-1">
                            <input type="text" class="form-control form-control-sm registrar-uli-input ${hasUli ? "bg-light" : ""}" maxlength="64" placeholder="Enter ULI..." value="${escapeHtml(uliVal)}" aria-label="Unique Learner Identifier"${hasUli ? " readonly" : ""}>
                            <button type="button" class="btn ${hasUli ? "btn-outline-secondary registrar-uli-edit-btn" : "btn-outline-success registrar-uli-save-btn"} btn-sm" data-profile-id="${escapeHtml(String(detail.id))}">${hasUli ? "Edit" : "Save"}</button>
                          </div>
                          <div class="text-danger small mt-1 d-none registrar-uli-error" style="font-size:0.75rem;"></div>
                        </div>
                      </div>`;
                    })()
                  : fieldRow("Unique Learner Identifier (ULI)", s1.uli, "col-md-4")
              }
              ${fieldRow("Entry Date (MM/DD/YY)", s1.entryDate, "col-md-4")}
            </div>
          </section>

          <section class="tesda-view-section">
            <h4 class="tesda-view-section__title">2. Learner / Manpower Profile</h4>
            <div class="row g-2 mb-2">
              ${fieldRow("Last Name", s2.lastName, "col-md-3")}
              ${fieldRow("First Name", s2.firstName, "col-md-3")}
              ${fieldRow("Middle Name", s2.middleName, "col-md-3")}
              ${fieldRow("Extension", s2.nameExtension, "col-md-3")}
            </div>
            <p class="tesda-view-section__hint mb-2">Complete Permanent Mailing Address</p>
            <div class="row g-2 mb-2">
              ${fieldRow("Number, Street", s2.street, "col-md-6")}
              ${fieldRow("District", s2.district, "col-md-6")}
              ${fieldRow("Barangay", s2.barangay, "col-md-6")}
              ${fieldRow("City / Municipality", s2.city, "col-md-6")}
              ${fieldRow("Province", s2.province, "col-md-6")}
              ${fieldRow("Region", s2.region, "col-md-6")}
            </div>
            <div class="row g-2">
              ${fieldRow("Email Address / Facebook Account", s2.email, "col-md-4")}
              ${fieldRow("Contact No.", s2.contact, "col-md-4")}
              ${fieldRow("Nationality", s2.nationality, "col-md-4")}
            </div>
          </section>

          <section class="tesda-view-section">
            <h4 class="tesda-view-section__title">3. Personal Information</h4>
            <div class="row g-2">
              ${fieldRow("Sex", s3.sex, "col-md-3")}
              ${fieldRow("Civil Status", s3.civilStatus, "col-md-3")}
              ${fieldRow("Employment Status (before training)", s3.employmentStatus, "col-md-3")}
              ${fieldRow("Employment Type", s3.employmentType, "col-md-3")}
              ${fieldRow("Birthdate", s3.birthDate, "col-md-4")}
              ${fieldRow("Birthplace", s3.birthplace, "col-md-8")}
              ${fieldRow("Educational Attainment Before the Training", s3.education, "col-12")}
              ${fieldRow("Parent / Guardian Name", s3.guardianName, "col-md-6")}
              ${fieldRow("Parent / Guardian Complete Address", s3.guardianAddress, "col-md-6")}
            </div>
          </section>

          ${checkGrid(
            "Learner / Trainee / Student (Client) Classification",
            "Selected classifications",
            detail.section4.options,
            detail.section4.selected,
            4
          )}

          ${checkGrid(
            "Type of Disability",
            "For persons with disability only",
            detail.section5.options,
            detail.section5.selected,
            5
          )}
          ${
            detail.section5.otherSpecify
              ? `<p class="tesda-view-section__hint ms-1 mb-3"><strong>Multiple disabilities specify:</strong> ${escapeHtml(detail.section5.otherSpecify)}</p>`
              : ""
          }

          ${checkGrid(
            "Causes of Disability",
            "For persons with disability only",
            detail.section6.options,
            detail.section6.selected,
            6
          )}

          <section class="tesda-view-section">
            <h4 class="tesda-view-section__title">7. Name of Course / Qualification</h4>
            <p class="tesda-view-field__value tesda-view-field__value--emphasis mb-0">${escapeHtml(detail.section7.course)}</p>
          </section>

          <section class="tesda-view-section">
            <h4 class="tesda-view-section__title">8. Scholarship Package (TWSP, PESFA, STEP, others)</h4>
            ${fieldRow("Scholarship type", detail.section8.scholarship, "col-12")}
          </section>

          <section class="tesda-view-section">
            <h4 class="tesda-view-section__title">9. Privacy Consent and Disclaimer</h4>
            <div class="tesda-view-consent">
              <i class="bi ${detail.section9.privacyConsent ? "bi-check-circle-fill text-success" : "bi-x-circle text-danger"}" aria-hidden="true"></i>
              <span>${detail.section9.privacyConsent ? "Applicant agreed to TESDA privacy notice and data processing." : "Privacy consent not recorded."}</span>
            </div>
          </section>

          <section class="tesda-view-section">
            <h4 class="tesda-view-section__title">10. Applicant's Signature</h4>
            <p class="tesda-view-section__hint">This is to certify that the information stated above is true and correct.</p>
            <div class="row g-2 align-items-end">
              ${fieldRow("Applicant's Signature (printed name)", s10.signature, "col-md-4")}
              ${fieldRow("Date Accomplished", s10.dateAccomplished, "col-md-4")}
              ${fieldRow("Noted by (Registrar / School Administrator)", s10.notedBy, "col-md-4")}
              ${fieldRow("Date Received", s10.dateReceived, "col-md-4")}
            </div>
          </section>
        </div>

        <aside class="tesda-view-layout__photo" aria-label="Learner photo">
          <div class="tesda-view-photo">${photoHtml}</div>
          <div class="tesda-view-thumb" aria-hidden="true">
            <span class="small text-muted">Right Thumbmark</span>
          </div>
        </aside>
      </div>
    </div>`;
}

function renderCheck(label, isChecked) {
  return `<span class="tesda-form-check ${isChecked ? 'tesda-form-check--on' : ''}">
    <span class="tesda-box">${isChecked ? '✔' : '&nbsp;'}</span>
    <span class="tesda-form-check__label">${escapeHtml(label)}</span>
  </span>`;
}

function renderLetterBoxes(text, totalBoxes = 30) {
  const clean = (text || "").toUpperCase().replace(/[^A-Z0-9 ]/g, "");
  const chars = clean.split("");
  let boxes = "";
  for (let i = 0; i < totalBoxes; i++) {
    const ch = chars[i] ? escapeHtml(chars[i]) : "&nbsp;";
    boxes += `<span class="tesda-char-box">${ch}</span>`;
  }
  return `<div class="tesda-char-boxes">${boxes}</div>`;
}

function renderRefBoxes() {
  const groups = [
    { cls: "tesda-ref-box--y", count: 2, label: "Qual-alpha<br>code" },
    { cls: "tesda-ref-box--b", count: 2, label: "YY" },
    { cls: "tesda-ref-box--pink", count: 2, label: "Region" },
    { cls: "tesda-ref-box--g", count: 2, label: "Province" },
    { cls: "tesda-ref-box--o", count: 4, label: "Number Series<br>Assigned to AC" },
    { cls: "tesda-ref-box--p", count: 6, label: "Number Series" },
  ];
  return `<div style="display:flex;flex:1 1 0;min-width:0;flex-wrap:nowrap;align-items:flex-start;gap:0;">` + groups
    .map((grp) => {
      let bHtml = "";
      for (let i = 0; i < grp.count; i++) {
        bHtml += `<span class="tesda-ref-box ${grp.cls}" style="flex:1 1 0;min-width:0;height:18px;font-size:8px;display:inline-block;border:1px solid #000;margin-left:-1px;">&nbsp;</span>`;
      }
      return `<div style="display:flex;flex-direction:column;align-items:center;flex:${grp.count} 1 0;min-width:0;">
        <div style="display:flex;width:100%;flex-wrap:nowrap;">${bHtml}</div>
        <div class="text-center text-muted tesda-ref-sublabel" style="font-size:6.5px;line-height:1.05;margin-top:1px;padding:0 1px;">${grp.label}</div>
      </div>`;
    })
    .join("") + `</div>`;
}

function renderUliBoxes() {
  const groups = [
    { cls: "tesda-ref-box--o", count: 3 },
    { cls: "tesda-ref-box--g", count: 2 },
    { cls: "tesda-ref-box--b", count: 3 },
    { cls: "tesda-ref-box--pink", count: 3 },
    { cls: "tesda-ref-box--p", count: 3 },
  ];
  return `<div style="display:flex;width:100%;flex-wrap:nowrap;align-items:center;gap:0;">` + groups
    .map((grp, idx) => {
      let bHtml = "";
      for (let i = 0; i < grp.count; i++) {
        bHtml += `<span class="tesda-ref-box tesda-uli-box ${grp.cls}" style="flex:1 1 0;min-width:0;height:22px;display:inline-block;border:1px solid #000;margin-left:-1px;">&nbsp;</span>`;
      }
      return `${idx > 0 ? '<span class="tesda-uli-sep fw-bold text-dark d-inline-flex align-items-center justify-content-center" style="flex:0 0 22px;height:22px;border:1px solid #000;margin-left:-1px;font-size:10px;background:#fff;">-</span>' : ""}<div style="display:flex;flex:${grp.count} 1 0;min-width:0;flex-wrap:nowrap;">${bHtml}</div>`;
    })
    .join("") + `</div>`;
}

function renderWorkExperienceRows(rows) {
  const validRows = (rows || []).filter((r) => r && Object.values(r).some((v) => String(v).trim()));
  const displayRows = [...validRows];
  while (displayRows.length < 4) displayRows.push({});
  return displayRows
    .slice(0, 4)
    .map(
      (r) => `<tr>
        <td>${escapeHtml(r.company || "—")}</td>
        <td>${escapeHtml(r.position || "—")}</td>
        <td>${escapeHtml(r.inclusive_dates || "—")}</td>
        <td>${escapeHtml(r.monthly_salary || "—")}</td>
        <td>${escapeHtml(r.appointment_status || "—")}</td>
        <td>${escapeHtml(r.years_experience || "—")}</td>
      </tr>`
    )
    .join("");
}

function renderTrainingRows(rows) {
  const validRows = (rows || []).filter((r) => r && Object.values(r).some((v) => String(v).trim()));
  const displayRows = [...validRows];
  while (displayRows.length < 4) displayRows.push({});
  return displayRows
    .slice(0, 4)
    .map(
      (r) => `<tr>
        <td>${escapeHtml(r.title || "—")}</td>
        <td>${escapeHtml(r.venue || "—")}</td>
        <td>${escapeHtml(r.inclusive_dates || "—")}</td>
        <td>${escapeHtml(r.hours || "—")}</td>
        <td>${escapeHtml(r.conducted_by || "—")}</td>
      </tr>`
    )
    .join("");
}

function renderLicenseRows(rows) {
  const validRows = (rows || []).filter((r) => r && Object.values(r).some((v) => String(v).trim()));
  const displayRows = [...validRows];
  while (displayRows.length < 3) displayRows.push({});
  return displayRows
    .slice(0, 3)
    .map(
      (r) => `<tr>
        <td>${escapeHtml(r.title || "—")}</td>
        <td>${escapeHtml(r.year_taken || "—")}</td>
        <td>${escapeHtml(r.venue || "—")}</td>
        <td>${escapeHtml(r.rating || "—")}</td>
        <td>${escapeHtml(r.remarks || "—")}</td>
        <td>${escapeHtml(r.expiry_date || "—")}</td>
      </tr>`
    )
    .join("");
}

function renderCompetencyRows(rows) {
  const validRows = (rows || []).filter((r) => r && Object.values(r).some((v) => String(v).trim()));
  const displayRows = [...validRows];
  while (displayRows.length < 2) displayRows.push({});
  return displayRows
    .slice(0, 2)
    .map(
      (r) => `<tr>
        <td>${escapeHtml(r.title || "—")}</td>
        <td>${escapeHtml(r.qualification_level || "—")}</td>
        <td>${escapeHtml(r.industry_sector || "—")}</td>
        <td>${escapeHtml(r.certificate_number || "—")}</td>
        <td>${escapeHtml(r.date_issued || "—")}</td>
        <td>${escapeHtml(r.expiration_date || "—")}</td>
      </tr>`
    )
    .join("");
}

export function renderAdmissionSlip(detail, { school, contact, nameObj, assessmentTypes } = {}) {
  const aa = detail?.assessmentApplication || {};
  const admissionData = aa.admissionSlip || {};
  const orNumber = admissionData.orNumber || detail?.officialReceiptNumber || detail?.orNumber || "";
  const dateIssued = admissionData.dateIssued || detail?.receiptDateIssued || detail?.dateIssued || "";
  const assessmentDate = admissionData.assessmentDate || detail?.assessmentDate || "";
  const assessmentTime = admissionData.assessmentTime || detail?.assessmentTime || "";

  const nameParts = [nameObj?.firstName, nameObj?.middleName, nameObj?.surname].filter(Boolean);
  const fullName = nameParts.length ? nameParts.join(" ") : (detail?.name || "—");
  const phone = contact?.mobile || contact?.tel || detail?.section2?.contact || "—";
  const assessmentTitle = school?.assessmentTitle || detail?.program || "—";
  const centerName = school?.name || "Valiant Technical Institute and Assessment Center, Inc.";

  return `
    <div class="tesda-admission-slip">
      <!-- Cut line with scissors -->
      <div class="tesda-cut-line">
        <div class="tesda-cut-dashes"></div>
        <span class="tesda-cut-scissors">✂</span>
        <div class="tesda-cut-dashes"></div>
      </div>

      <div class="border border-dark">
        <!-- Header banner -->
        <div class="tesda-slip-header border-bottom border-dark">
          ADMISSION SLIP
        </div>

        <!-- Reference Number and Photo Box Row -->
        <div class="tesda-flex-row border-bottom border-dark">
          <div style="flex: 1 1 auto; min-width: 0;" class="border-end border-dark d-flex flex-column">
            <!-- Reference Number -->
            <div class="p-1 border-bottom border-dark d-flex align-items-start gap-1 flex-nowrap">
              <span class="fw-bold text-uppercase text-2xs" style="white-space: nowrap; border: 1px solid #000; padding: 1px 6px; height: 18px; display: inline-flex; align-items: center;">REFERENCE NUMBER :</span>
              ${renderRefBoxes()}
            </div>

            <!-- Name of Applicant & Tel Number -->
            <div class="tesda-flex-row border-bottom border-dark">
              <div style="flex: 0 0 60%; max-width: 60%;" class="p-1 border-end border-dark">
                <span class="text-2xs fw-bold text-dark">Name of Applicant:</span>
                <span class="fw-bold text-dark ms-1">${escapeHtml(fullName)}</span>
              </div>
              <div style="flex: 0 0 40%; max-width: 40%;" class="p-1">
                <span class="text-2xs fw-bold text-dark">Tel. Number:</span>
                <span class="fw-bold text-dark ms-1">${escapeHtml(phone)}</span>
              </div>
            </div>

            <!-- Assessment Applied for & OR / Date Issued -->
            <div class="tesda-flex-row flex-grow-1 align-items-stretch">
              <div style="flex: 0 0 60%; max-width: 60%;" class="p-1 border-end border-dark">
                <span class="text-2xs fw-bold text-dark">Assessment Applied for:</span>
                <div class="fw-bold text-dark mt-0.5">${escapeHtml(assessmentTitle)}</div>
              </div>
              <div style="flex: 0 0 40%; max-width: 40%;" class="p-1 d-flex flex-column justify-content-center gap-1">
                <div>
                  <span class="text-2xs fw-bold text-dark">Official Receipt Number:</span>
                  <span class="d-inline-block border-bottom border-dark ms-1" style="min-width: 75px;">&nbsp;</span>
                </div>
                <div>
                  <span class="text-2xs fw-bold text-dark">Date Issued:</span>
                  <span class="d-inline-block border-bottom border-dark ms-1" style="min-width: 95px;">&nbsp;</span>
                </div>
              </div>
            </div>
          </div>

          <!-- Passport Picture Box on Right -->
          <div class="p-1 d-flex flex-column align-items-center justify-content-center text-center flex-shrink-0" style="width: 115px; flex: 0 0 115px; background: #fff;">
            <div class="border border-dark w-100 h-100 d-flex flex-column align-items-center justify-content-center p-1" style="min-height: 115px;">
              <div class="fw-bold text-dark" style="font-size: 0.8rem; letter-spacing: 0.05em;">PICTURE</div>
              <div class="fst-italic text-dark mt-1" style="font-size: 0.65rem; line-height: 1.2;">
                (Passport<br>size)
              </div>
            </div>
          </div>
        </div>

        <!-- Banner: To be accomplished by the Processing Officer -->
        <div class="bg-light px-2 py-0.5 border-bottom border-dark fw-bold fst-italic text-dark" style="font-size: 0.68rem;">
          To be accomplished by the Processing Officer
        </div>

        <!-- Name of Assessment Center -->
        <div class="p-1 border-bottom border-dark">
          <span class="text-2xs fw-bold text-dark">Name of Assessment Center:</span>
          <span class="fw-bold text-dark text-uppercase ms-1">${escapeHtml(String(centerName || "").toUpperCase())}</span>
        </div>

        <!-- Check submitted requirements & Remarks -->
        <div class="tesda-flex-row border-bottom border-dark">
          <div style="flex: 0 0 50%; max-width: 50%;" class="p-1 border-end border-dark">
            <div class="text-2xs fw-bold text-dark mb-0.5">Check submitted requirements:</div>
            <div class="d-flex flex-column gap-0.5 ms-1">
              <div class="d-flex align-items-center gap-1">
                <span class="tesda-box">&nbsp;</span>
                <span class="text-2xs text-dark">Accomplished Self-Assessment Guide</span>
              </div>
              <div class="d-flex align-items-center gap-1">
                <span class="tesda-box">&nbsp;</span>
                <span class="text-2xs text-dark">Three (3) pieces colored passport size pictures</span>
              </div>
            </div>
          </div>

          <div style="flex: 0 0 50%; max-width: 50%;" class="p-1">
            <div class="text-2xs fw-bold text-dark mb-0.5">Remarks:</div>
            <div class="d-flex flex-column gap-0.5 ms-1">
              <div class="d-flex align-items-center gap-1">
                <span class="tesda-box">&nbsp;</span>
                <span class="text-2xs text-dark">Bring own Personal Protective Equipment</span>
              </div>
              <div class="d-flex align-items-center gap-1">
                <span class="tesda-box">&nbsp;</span>
                <span class="text-2xs text-dark">Others. Pls. specify</span>
              </div>
            </div>
          </div>
        </div>

        <!-- Assessment Date & Time -->
        <div class="tesda-flex-row border-bottom border-dark">
          <div style="flex: 0 0 50%; max-width: 50%;" class="p-1 border-end border-dark d-flex align-items-end">
            <span class="text-2xs fw-bold text-dark text-nowrap">Assessment Date:</span>
            <span class="border-bottom border-dark ms-1 flex-grow-1" style="min-height: 12px;">${assessmentDate ? escapeHtml(assessmentDate) : "&nbsp;"}</span>
          </div>
          <div style="flex: 0 0 50%; max-width: 50%;" class="p-1 d-flex align-items-end">
            <span class="text-2xs fw-bold text-dark text-nowrap">Assessment Time:</span>
            <span class="border-bottom border-dark ms-1 flex-grow-1" style="min-height: 12px;">${assessmentTime ? escapeHtml(assessmentTime) : "&nbsp;"}</span>
          </div>
        </div>

        <!-- Signatures Row -->
        <div class="tesda-flex-row border-bottom border-dark">
          <div style="flex: 0 0 50%; max-width: 50%;" class="p-1 border-end border-dark d-flex flex-column justify-content-between text-center" style="min-height: 40px;">
            <div class="mt-auto">
              <div class="border-bottom border-dark mx-auto" style="width: 80%; height: 14px;"></div>
              <div class="text-2xs fw-bold text-dark mt-0.5">Printed Name & Signature of Processing Officer</div>
            </div>
            <div class="text-start mt-0.5">
              <span class="text-2xs fw-bold text-dark">Date:</span>
              <span class="text-2xs text-dark ms-1">________________</span>
            </div>
          </div>

          <div style="flex: 0 0 50%; max-width: 50%;" class="p-1 d-flex flex-column justify-content-between text-center" style="min-height: 40px;">
            <div class="mt-auto">
              <div class="border-bottom border-dark mx-auto fw-bold text-dark small" style="width: 80%; min-height: 13px;">
                ${escapeHtml(fullName)}
              </div>
              <div class="text-2xs fw-bold text-dark mt-0.5">Printed Name & Signature of Applicant</div>
            </div>
            <div class="text-start mt-0.5">
              <span class="text-2xs fw-bold text-dark">Date:</span>
              <span class="text-2xs text-dark ms-1">________________</span>
            </div>
          </div>
        </div>

        <!-- Footer note -->
        <div class="text-center py-0.5 fst-italic fw-semibold text-primary" style="font-size: 0.72rem;">
          Note: Please bring this Admission Slip on your assessment date.
        </div>
      </div>
    </div>
  `;
}

function renderMisCheck(label, isChecked) {
  return `<div class="d-flex align-items-start gap-1" style="line-height:1.18;">
    <span class="tesda-box" style="margin-top:1px;flex-shrink:0;">${isChecked ? "✔" : "&nbsp;"}</span>
    <span class="text-dark" style="font-size:7.2pt;">${escapeHtml(label)}</span>
  </div>`;
}

function renderMisUliBoxes(uliStr) {
  const clean = String(uliStr && uliStr !== "—" ? uliStr : "").replace(/\s+/g, "").split("");
  // MIS 03-01 has 11 boxes, '-', 3 boxes
  let html = "";
  let idx = 0;
  for (let i = 0; i < 11; i++) {
    const ch = clean[idx] && clean[idx] !== "-" ? escapeHtml(clean[idx++]) : "&nbsp;";
    if (clean[idx] === "-") idx++;
    html += `<span style="flex:1 1 0;min-width:0;height:20px;border:1px solid #000;margin-left:-1px;display:inline-flex;align-items:center;justify-content:center;font-weight:700;font-size:8pt;background:#fff;">${ch}</span>`;
  }
  html += `<span style="flex:0 0 18px;height:20px;border:1px solid #000;margin-left:-1px;display:inline-flex;align-items:center;justify-content:center;font-weight:700;font-size:9pt;background:#fff;">-</span>`;
  for (let i = 0; i < 3; i++) {
    const ch = clean[idx] && clean[idx] !== "-" ? escapeHtml(clean[idx++]) : "&nbsp;";
    html += `<span style="flex:1 1 0;min-width:0;height:20px;border:1px solid #000;margin-left:-1px;display:inline-flex;align-items:center;justify-content:center;font-weight:700;font-size:8pt;background:#fff;">${ch}</span>`;
  }
  return `<div style="display:flex;flex:1 1 0;min-width:0;flex-wrap:nowrap;">${html}</div>`;
}

function parseMisBirthdate(birthStr) {
  const raw = String(birthStr || "").trim();
  if (!raw || raw === "—") return { month: "", day: "", year: "", age: "" };
  const d = new Date(raw);
  if (!Number.isNaN(d.getTime())) {
    const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    const today = new Date();
    let age = today.getFullYear() - d.getFullYear();
    const m = today.getMonth() - d.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < d.getDate())) age--;
    return {
      month: months[d.getMonth()],
      day: String(d.getDate()).padStart(2, "0"),
      year: String(d.getFullYear()),
      age: age >= 0 && age < 120 ? String(age) : "",
    };
  }
  return { month: raw, day: "", year: "", age: "" };
}

export function renderTrainingRegistrationPrintForm(detail) {
  const s1 = detail?.section1 || {};
  const s2 = detail?.section2 || {};
  const s3 = detail?.section3 || {};
  const s4 = detail?.section4 || {};
  const s5 = detail?.section5 || {};
  const s6 = detail?.section6 || {};
  const s7 = detail?.section7 || {};
  const s8 = detail?.section8 || {};
  const s9 = detail?.section9 || {};
  const s10 = detail?.section10 || {};

  const valOrBlank = (v) => (v && String(v).trim() !== "—" ? escapeHtml(v) : "&nbsp;");
  const sex = String(s3.sex || "").toLowerCase();
  const civil = String(s3.civilStatus || "").toLowerCase();
  const empStatus = String(s3.employmentStatus || "").toLowerCase();
  const empType = String(s3.employmentType || "").toLowerCase();
  const edu = String(s3.education || "").toLowerCase();
  const birth = parseMisBirthdate(s3.birthDate);

  const selectedClients = Array.isArray(s4.selected) ? s4.selected.map((x) => String(x).toLowerCase()) : [];
  const hasClient = (needle) => selectedClients.some((x) => x.includes(needle));
  const selectedDisabilities = Array.isArray(s5.selected) ? s5.selected.map((x) => String(x).toLowerCase()) : [];
  const hasDisability = (needle) => selectedDisabilities.some((x) => x.includes(needle));
  const selectedCauses = Array.isArray(s6.selected) ? s6.selected.map((x) => String(x).toLowerCase()) : [];
  const hasCause = (needle) => selectedCauses.some((x) => x.includes(needle));

  const lastNameExt = [s2.lastName, s2.nameExtension].filter((v) => v && v !== "—").join(", ");
  const idPhotoHtml = `<span class="text-dark fw-semibold" style="font-size:8pt;">ID PICTURE</span>`;
  const thumbPhotoHtml = `<span class="text-center text-dark" style="font-size:7.2pt;line-height:1.2;">1x1 picture taken<br>within the last 6<br>months</span>`;

  return `
    <!-- PAGE 1: MIS 03-01 (ver. 2021) -->
    <div class="tesda-official-form tesda-print-page tesda-print-page--1 tesda-mis03-page">
      <div class="border border-dark">
        <!-- Top Agency Header -->
        <div class="tesda-flex-row border-bottom border-dark" style="display:flex;align-items:stretch;">
          <div style="flex:0 0 15%;padding:6px 8px;" class="border-end border-dark d-flex align-items-center justify-content-center">
            <img src="/static/img/TESDA%20Logo%20official.png" alt="TESDA Logo" style="width:48px;height:48px;object-fit:contain;" onerror="this.style.display='none'" />
          </div>
          <div style="flex:1 1 0;padding:6px 10px;" class="border-end border-dark d-flex flex-column justify-content-center text-center">
            <div class="fw-bold text-dark" style="font-size:11pt;line-height:1.25;">Technical Education and Skills Development Authority</div>
            <div class="text-dark" style="font-size:9.5pt;line-height:1.25;">Pangasiwaan sa Edukasyong Teknikal at Pagpapaunlad ng Kasanayan</div>
          </div>
          <div style="flex:0 0 17%;padding:6px 8px;font-size:8.5pt;" class="d-flex flex-column align-items-center justify-content-center text-center fw-bold fst-italic">
            <div>MIS 03-01</div>
            <div>(ver. 2021)</div>
          </div>
        </div>

        <!-- Registration Form Title -->
        <div class="border-bottom border-dark text-center fw-bold text-dark" style="font-size:22pt;letter-spacing:0.03em;line-height:1.15;padding:3px 4px;">
          Registration Form
        </div>

        <!-- LEARNERS PROFILE FORM + 1x1 inch ID PICTURE -->
        <div class="tesda-flex-row border-bottom border-dark px-2 py-1" style="display:flex;align-items:center;">
          <div style="flex:1 1 0;" class="text-center fw-bold text-dark text-uppercase">
            <span style="font-size:18pt;letter-spacing:0.08em;">LEARNERS PROFILE FORM</span>
          </div>
          <div style="flex:0 0 1in;width:1in;height:1in;border:1px solid #000;" class="d-flex align-items-center justify-content-center bg-white">
            ${idPhotoHtml}
          </div>
        </div>

        <!-- 1. T2MIS Auto Generated -->
        <div class="tesda-mis-section-bar border-bottom border-dark fw-bold px-2 py-0.5">
          1. T2MIS Auto Generated
        </div>
        <div class="tesda-flex-row border-bottom border-dark px-2 py-1" style="display:flex;align-items:center;gap:8px;">
          <div class="fw-bold text-dark d-flex align-items-start gap-1" style="font-size:7.5pt;line-height:1.15;flex:0 0 138px;">
            <span>1.1.</span>
            <span>Unique Learner<br>Identifier (ULI) Number:</span>
          </div>
          ${renderMisUliBoxes("")}
          <div class="fw-bold text-dark text-nowrap" style="font-size:7.5pt;margin-left:4px;">1.2. Entry Date:</div>
          <div style="flex:0 0 105px;height:20px;border:1px solid #000;" class="d-flex align-items-center justify-content-center text-dark fw-semibold">
            ${s1.entryDate && s1.entryDate !== "—" ? escapeHtml(s1.entryDate) : '<span class="text-muted">mm/dd/yy</span>'}
          </div>
        </div>

        <!-- 2. Learner/Manpower Profile -->
        <div class="tesda-mis-section-bar border-bottom border-dark fw-bold px-2 py-0.5">
          2. Learner/Manpower Profile
        </div>
        <div class="px-2 py-1 border-bottom border-dark">
          <!-- 2.1 Name -->
          <div class="tesda-flex-row mb-1" style="display:flex;align-items:flex-start;gap:8px;">
            <div class="fw-bold text-dark text-nowrap pt-1" style="flex:0 0 95px;font-size:7.5pt;">2.1. &nbsp;Name:</div>
            <div style="flex:1 1 0;display:flex;gap:8px;">
              <div style="flex:1.4 1 0;">
                <div style="border:1px solid #000;height:40px;padding:1px 4px;" class="fw-semibold text-dark d-flex align-items-center justify-content-center text-center text-truncate">${valOrBlank(lastNameExt)}</div>
                <div class="text-center fw-bold text-dark" style="font-size:6.8pt;">Last Name, Extension Name (Jr., Sr.)</div>
              </div>
              <div style="flex:1 1 0;">
                <div style="border:1px solid #000;height:40px;padding:1px 4px;" class="fw-semibold text-dark d-flex align-items-center justify-content-center text-center text-truncate">${valOrBlank(s2.firstName)}</div>
                <div class="text-center fw-bold text-dark" style="font-size:6.8pt;">First</div>
              </div>
              <div style="flex:0.85 1 0;">
                <div style="border:1px solid #000;height:40px;padding:1px 4px;" class="fw-semibold text-dark d-flex align-items-center justify-content-center text-center text-truncate">${valOrBlank(s2.middleName)}</div>
                <div class="text-center fw-bold text-dark" style="font-size:6.8pt;">Middle</div>
              </div>
            </div>
          </div>

          <!-- 2.2 Complete Permanent Mailing Address -->
          <div class="tesda-flex-row mb-1" style="display:flex;align-items:flex-start;gap:8px;">
            <div class="fw-bold text-dark" style="flex:0 0 95px;font-size:7.5pt;line-height:1.25;">
              &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Complete<br>2.2. Permanent<br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Mailing<br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Address:
            </div>
            <div style="flex:1 1 0;">
              <div style="display:flex;gap:8px;margin-bottom:4px;">
                <div style="flex:1.4 1 0;">
                  <div style="border:1px solid #000;height:40px;padding:1px 4px;" class="fw-semibold text-dark d-flex align-items-center justify-content-center text-center text-truncate">${valOrBlank(s2.street)}</div>
                  <div class="text-center fw-bold text-dark" style="font-size:6.8pt;">Number, Street</div>
                </div>
                <div style="flex:1 1 0;">
                  <div style="border:1px solid #000;height:40px;padding:1px 4px;" class="fw-semibold text-dark d-flex align-items-center justify-content-center text-center text-truncate">${valOrBlank(s2.barangay)}</div>
                  <div class="text-center fw-bold text-dark" style="font-size:6.8pt;">Barangay</div>
                </div>
                <div style="flex:0.85 1 0;">
                  <div style="border:1px solid #000;height:40px;padding:1px 4px;" class="fw-semibold text-dark d-flex align-items-center justify-content-center text-center text-truncate">${valOrBlank(s2.district)}</div>
                  <div class="text-center fw-bold text-dark" style="font-size:6.8pt;">District</div>
                </div>
              </div>
              <div style="display:flex;gap:8px;margin-bottom:4px;">
                <div style="flex:1.4 1 0;">
                  <div style="border:1px solid #000;height:40px;padding:1px 4px;" class="fw-semibold text-dark d-flex align-items-center justify-content-center text-center text-truncate">${valOrBlank(s2.city)}</div>
                  <div class="text-center fw-bold text-dark" style="font-size:6.8pt;">City/Municipality</div>
                </div>
                <div style="flex:1 1 0;">
                  <div style="border:1px solid #000;height:40px;padding:1px 4px;" class="fw-semibold text-dark d-flex align-items-center justify-content-center text-center text-truncate">${valOrBlank(s2.province)}</div>
                  <div class="text-center fw-bold text-dark" style="font-size:6.8pt;">Province</div>
                </div>
                <div style="flex:0.85 1 0;">
                  <div style="border:1px solid #000;height:40px;padding:1px 4px;" class="fw-semibold text-dark d-flex align-items-center justify-content-center text-center text-truncate">${valOrBlank(s2.region)}</div>
                  <div class="text-center fw-bold text-dark" style="font-size:6.8pt;">Region</div>
                </div>
              </div>
              <div style="display:flex;gap:8px;">
                <div style="flex:1.4 1 0;">
                  <div style="border:1px solid #000;height:40px;padding:1px 4px;" class="fw-semibold text-dark d-flex align-items-center justify-content-center text-center text-truncate">${valOrBlank(s2.email)}</div>
                  <div class="text-center fw-bold text-dark" style="font-size:6.8pt;">Email Address/Facebook Account:</div>
                </div>
                <div style="flex:1 1 0;">
                  <div style="border:1px solid #000;height:40px;padding:1px 4px;" class="fw-semibold text-dark d-flex align-items-center justify-content-center text-center text-truncate">${valOrBlank(s2.contact)}</div>
                  <div class="text-center fw-bold text-dark" style="font-size:6.8pt;">Contact No:</div>
                </div>
                <div style="flex:0.85 1 0;">
                  <div style="border:1px solid #000;height:40px;padding:1px 4px;" class="fw-semibold text-dark d-flex align-items-center justify-content-center text-center text-truncate">${valOrBlank(s2.nationality)}</div>
                  <div class="text-center fw-bold text-dark" style="font-size:6.8pt;">Nationality</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- 3. Personal Information -->
        <div class="tesda-mis-section-bar border-bottom border-dark fw-bold px-2 py-0.5">
          3. Personal Information
        </div>
        <!-- 3.1, 3.2, 3.3 -->
        <div class="tesda-flex-row border-bottom border-dark" style="display:flex;align-items:stretch;">
          <div style="flex:0 0 15%;padding:4px 6px;" class="border-end border-dark">
            <div class="fw-bold text-dark mb-1" style="font-size:7.5pt;">3.1. Sex</div>
            <div class="d-flex flex-column gap-1">
              ${renderMisCheck("Male", sex === "male")}
              ${renderMisCheck("Female", sex === "female")}
            </div>
          </div>
          <div style="flex:0 0 26%;padding:4px 6px;" class="border-end border-dark">
            <div class="fw-bold text-dark mb-1" style="font-size:7.5pt;">3.2. Civil Status</div>
            <div class="d-flex flex-column gap-1">
              ${renderMisCheck("Single", civil === "single")}
              ${renderMisCheck("Married", civil === "married")}
              ${renderMisCheck("Separated/ Divorced/ Annulled", civil.includes("separated") || civil.includes("divorced") || civil.includes("annulled"))}
              ${renderMisCheck("Widow/er", civil.includes("widow"))}
              ${renderMisCheck("Common Law/ Live-in", civil.includes("common") || civil.includes("live"))}
            </div>
          </div>
          <div style="flex:1 1 0;padding:4px 6px;">
            <div class="fw-bold text-dark mb-1" style="font-size:7.5pt;">3.3 Employment (before the training)</div>
            <div style="display:flex;gap:8px;">
              <div style="flex:0 0 38%;" class="d-flex flex-column justify-content-between">
                <div>
                  <div class="fw-semibold text-dark mb-1" style="font-size:7pt;">Employment Status</div>
                  <div class="d-flex flex-column gap-1">
                    ${renderMisCheck("Wage- Employed", empStatus.includes("wage"))}
                    ${renderMisCheck("Underemployed", empStatus.includes("underemployed"))}
                  </div>
                </div>
                <div class="d-flex flex-column gap-1 mt-2">
                  ${renderMisCheck("Self-Employed", empStatus.includes("self"))}
                  ${renderMisCheck("Unemployed", empStatus.includes("unemployed"))}
                </div>
              </div>
              <div style="flex:1 1 0;">
                <div class="fw-semibold text-dark" style="font-size:7pt;line-height:1.1;">Employment Type</div>
                <div class="fst-italic text-dark mb-1" style="font-size:6.3pt;">(if Wage-employed or Underemployed)</div>
                <div style="display:flex;gap:6px;">
                  <div style="flex:1 1 0;" class="d-flex flex-column gap-1">
                    ${renderMisCheck("None", empType === "none")}
                    ${renderMisCheck("Casual", empType.includes("casual"))}
                    ${renderMisCheck("Probationary", empType.includes("probationary"))}
                    ${renderMisCheck("Contractual", empType.includes("contractual"))}
                  </div>
                  <div style="flex:1 1 0;" class="d-flex flex-column gap-1">
                    ${renderMisCheck("Regular", empType.includes("regular"))}
                    ${renderMisCheck("Job Order", empType.includes("job"))}
                    ${renderMisCheck("Permanent", empType.includes("permanent"))}
                    ${renderMisCheck("Temporary", empType.includes("temporary"))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- 3.4 Birthdate & 3.5 Birthplace -->
        <div class="px-2 py-1 border-bottom border-dark">
          <div class="tesda-flex-row mb-1" style="display:flex;align-items:flex-start;gap:8px;">
            <div class="fw-bold text-dark text-nowrap pt-1" style="flex:0 0 95px;font-size:7.5pt;">3.4 Birthdate</div>
            <div style="flex:1 1 0;display:flex;gap:8px;">
              <div style="flex:1.2 1 0;">
                <div style="border:1px solid #000;height:30px;padding:1px 4px;" class="fw-semibold text-dark d-flex align-items-center justify-content-center">${valOrBlank(birth.month)}</div>
                <div class="text-center fw-bold text-dark" style="font-size:6.8pt;">Month of Birth</div>
              </div>
              <div style="flex:1 1 0;">
                <div style="border:1px solid #000;height:30px;padding:1px 4px;" class="fw-semibold text-dark d-flex align-items-center justify-content-center">${valOrBlank(birth.day)}</div>
                <div class="text-center fw-bold text-dark" style="font-size:6.8pt;">Day of Birth</div>
              </div>
              <div style="flex:1 1 0;">
                <div style="border:1px solid #000;height:30px;padding:1px 4px;" class="fw-semibold text-dark d-flex align-items-center justify-content-center">${valOrBlank(birth.year)}</div>
                <div class="text-center fw-bold text-dark" style="font-size:6.8pt;">Year of Birth</div>
              </div>
              <div style="flex:0.8 1 0;">
                <div style="border:1px solid #000;height:30px;padding:1px 4px;" class="fw-semibold text-dark d-flex align-items-center justify-content-center">${valOrBlank(birth.age)}</div>
                <div class="text-center fw-bold text-dark" style="font-size:6.8pt;">Age</div>
              </div>
            </div>
          </div>

          <div class="tesda-flex-row" style="display:flex;align-items:flex-start;gap:8px;">
            <div class="fw-bold text-dark text-nowrap pt-1" style="flex:0 0 95px;font-size:7.5pt;">3.5 Birthplace</div>
            <div style="flex:1 1 0;display:flex;gap:8px;">
              <div style="flex:1.4 1 0;">
                <div style="border:1px solid #000;height:30px;padding:1px 4px;" class="fw-semibold text-dark d-flex align-items-center justify-content-center text-center text-truncate">${valOrBlank(s3.birthplace)}</div>
                <div class="text-center fw-bold text-dark" style="font-size:6.8pt;">City/Municipality</div>
              </div>
              <div style="flex:1 1 0;">
                <div style="border:1px solid #000;height:30px;padding:1px 4px;" class="fw-semibold text-dark d-flex align-items-center justify-content-center text-center text-truncate">&nbsp;</div>
                <div class="text-center fw-bold text-dark" style="font-size:6.8pt;">Province</div>
              </div>
              <div style="flex:0.85 1 0;">
                <div style="border:1px solid #000;height:30px;padding:1px 4px;" class="fw-semibold text-dark d-flex align-items-center justify-content-center text-center text-truncate">&nbsp;</div>
                <div class="text-center fw-bold text-dark" style="font-size:6.8pt;">Region</div>
              </div>
            </div>
          </div>
        </div>

        <!-- 3.6 Educational Attainment Before the Training (Trainee) -->
        <div class="bg-white border-bottom border-dark fw-bold px-2 py-1 text-dark" style="font-size:7.8pt;">
          3.6 &nbsp;Educational Attainment Before the Training (Trainee)
        </div>
        <div class="px-2 py-1 border-bottom border-dark">
          <table class="w-100 mb-0" style="border-collapse:collapse;">
            <tbody>
              <tr>
                <td style="width:28%;padding:3.5px 4px;vertical-align:top;">${renderMisCheck("No Grade Completed", edu.includes("no grade"))}</td>
                <td style="width:42%;padding:3.5px 4px;vertical-align:top;">${renderMisCheck("Junior High (K-12)", edu.includes("junior high"))}</td>
                <td style="width:30%;padding:3.5px 4px;vertical-align:top;">${renderMisCheck("College Undergraduate", edu.includes("college under") || edu.includes("college level"))}</td>
              </tr>
              <tr>
                <td style="padding:3.5px 4px;vertical-align:top;">${renderMisCheck("Elementary Undergraduate", edu.includes("elementary under"))}</td>
                <td style="padding:3.5px 4px;vertical-align:top;">${renderMisCheck("Senior High (K-12)", edu.includes("senior high"))}</td>
                <td style="padding:3.5px 4px;vertical-align:top;">${renderMisCheck("College Graduate", edu.includes("college grad"))}</td>
              </tr>
              <tr>
                <td style="padding:3.5px 4px;vertical-align:top;">${renderMisCheck("Elementary Graduate", edu.includes("elementary grad"))}</td>
                <td style="padding:3.5px 4px;vertical-align:top;">${renderMisCheck("Post-Secondary Non-Tertiary/ Technical Vocational Course Undergraduate", edu.includes("post-secondary") && edu.includes("under"))}</td>
                <td style="padding:3.5px 4px;vertical-align:top;">${renderMisCheck("Masteral", edu.includes("master"))}</td>
              </tr>
              <tr>
                <td style="padding:3.5px 4px;vertical-align:top;">${renderMisCheck("High School Undergraduate", edu.includes("high school under") || edu.includes("secondary under"))}</td>
                <td style="padding:3.5px 4px;vertical-align:top;">${renderMisCheck("Post-Secondary Non-Tertiary/ Technical Vocational Course Graduate", (edu.includes("post-secondary") || edu.includes("tvet") || edu.includes("vocational")) && edu.includes("grad"))}</td>
                <td style="padding:3.5px 4px;vertical-align:top;">${renderMisCheck("Doctorate", edu.includes("doctor"))}</td>
              </tr>
              <tr>
                <td style="padding:3.5px 4px;vertical-align:top;">${renderMisCheck("High School Graduate", edu === "high school graduate" || (edu.includes("high school grad") && !edu.includes("senior") && !edu.includes("junior")))}</td>
                <td></td>
                <td></td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- 3.7 Parent/Guardian -->
        <div class="px-2 py-1">
          <div class="tesda-flex-row" style="display:flex;align-items:flex-start;gap:8px;">
            <div class="fw-bold text-dark text-nowrap pt-1" style="flex:0 0 95px;font-size:7.5pt;">3.7 Parent/Guardian</div>
            <div style="flex:1 1 0;display:flex;gap:8px;">
              <div style="flex:1 1 0;">
                <div style="border:1px solid #000;height:44px;padding:1px 4px;" class="fw-semibold text-dark d-flex align-items-center justify-content-center text-center text-truncate">${valOrBlank(s3.guardianName)}</div>
                <div class="text-center fw-bold text-dark" style="font-size:6.8pt;">Name</div>
              </div>
              <div style="flex:1.3 1 0;">
                <div style="border:1px solid #000;height:44px;padding:1px 4px;" class="fw-semibold text-dark d-flex align-items-center justify-content-center text-center text-truncate">${valOrBlank(s3.guardianAddress)}</div>
                <div class="text-center fw-bold text-dark" style="font-size:6.8pt;">Complete Permanent Mailing Address</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Page 2 separator (screen only) -->
    <div class="d-flex align-items-center justify-content-between my-2 text-muted text-2xs px-1 no-print">
      <span class="border-top border-secondary-subtle flex-grow-1 me-2"></span>
      <span class="fw-bold text-uppercase text-secondary"><i class="bi bi-file-earmark-text me-1"></i>Page 2 — MIS 03-01 Classification, Disability &amp; Signature</span>
      <span class="border-top border-secondary-subtle flex-grow-1 ms-2"></span>
    </div>

    <!-- PAGE 2: MIS 03-01 (ver. 2021) — No cut line -->
    <div class="tesda-official-form tesda-print-page tesda-print-page--2 tesda-mis03-page tesda-mis03-page--2">
      <div class="border border-dark d-flex flex-column" style="flex:1 1 auto;">
        <!-- 4. Learner/Trainee/Student (Clients) Classification -->
        <div class="tesda-mis-section-bar border-bottom border-dark fw-bold px-2 py-0.5">
          4. Learner/Trainee/Student (Clients) Classification:
        </div>
        <table class="tesda-official-table w-100 mb-0" style="border:none;">
          <tbody>
            <tr>
              <td style="width:33.3%;border-left:none;">${renderMisCheck("4Ps Beneficiary", hasClient("4ps"))}</td>
              <td style="width:33.3%;">${renderMisCheck("Agrarian Reform Beneficiary", hasClient("agrarian"))}</td>
              <td style="width:33.4%;border-right:none;">${renderMisCheck("Balik Probinsya", hasClient("balik"))}</td>
            </tr>
            <tr>
              <td style="border-left:none;">${renderMisCheck("Displaced Workers", hasClient("displaced"))}</td>
              <td>${renderMisCheck("Drug Dependents Surrenderees/Surrenderers", hasClient("drug"))}</td>
              <td style="border-right:none;">${renderMisCheck("Family Members of AFP and PNP Killed-in-Action", hasClient("killed"))}</td>
            </tr>
            <tr>
              <td style="border-left:none;">${renderMisCheck("Family Members of AFP and PNP Wounded in-Action", hasClient("wounded in-action") || hasClient("afp and pnp wounded"))}</td>
              <td>${renderMisCheck("Farmers and Fishermen", hasClient("farmer"))}</td>
              <td style="border-right:none;">${renderMisCheck("Indigenous People & Cultural Communities", hasClient("indigenous"))}</td>
            </tr>
            <tr>
              <td style="border-left:none;">${renderMisCheck("Industry Workers", hasClient("industry"))}</td>
              <td>${renderMisCheck("Inmates and Detainees", hasClient("inmate"))}</td>
              <td style="border-right:none;">${renderMisCheck("MILF Beneficiary", hasClient("milf"))}</td>
            </tr>
            <tr>
              <td style="border-left:none;">${renderMisCheck("Out-of-School-Youth", hasClient("out-of-school"))}</td>
              <td>${renderMisCheck("Overseas Filipino Workers (OFW) Dependent", hasClient("dependent"))}</td>
              <td style="border-right:none;">${renderMisCheck("RCEF-RESP", hasClient("rcef"))}</td>
            </tr>
            <tr>
              <td style="border-left:none;">${renderMisCheck("Rebel Returnees/Decommissioned Combatants", hasClient("rebel"))}</td>
              <td>${renderMisCheck("Returning/Repatriated Overseas Filipino Workers (OFW)", hasClient("returning") || hasClient("repatriated"))}</td>
              <td style="border-right:none;">${renderMisCheck("Student", selectedClients.includes("student"))}</td>
            </tr>
            <tr>
              <td style="border-left:none;">${renderMisCheck("TESDA Alumni", hasClient("alumni"))}</td>
              <td>${renderMisCheck("TVET Trainers", hasClient("trainer"))}</td>
              <td style="border-right:none;">${renderMisCheck("Uniformed Personnel", hasClient("uniformed"))}</td>
            </tr>
            <tr>
              <td style="border-left:none;">${renderMisCheck("Victim of Natural Disasters and Calamities", hasClient("victim") || hasClient("disaster"))}</td>
              <td>${renderMisCheck("Wounded-in-Action AFP & PNP Personnel", hasClient("wounded-in-action afp"))}</td>
              <td style="border-right:none;">${renderMisCheck("Others: " + (hasClient("other") ? escapeHtml(s4.selected.find((x) => String(x).toLowerCase().includes("other")) || "") : "________________"), hasClient("other"))}</td>
            </tr>
          </tbody>
        </table>

        <!-- 5. Type of Disability -->
        <div class="tesda-mis-section-bar border-bottom border-dark fw-bold px-2 py-0.5">
          5. Type of Disability (for Persons with Disability Only): <span class="fst-italic fw-normal">To be filled up by the TESDA personnel</span>
        </div>
        <table class="tesda-official-table w-100 mb-0" style="border:none;">
          <tbody>
            <tr>
              <td style="width:33.3%;border-left:none;">${renderMisCheck("Mental/Intellectual", hasDisability("mental"))}</td>
              <td style="width:33.3%;">${renderMisCheck("Visual Disability", hasDisability("visual"))}</td>
              <td style="width:33.4%;border-right:none;">${renderMisCheck("Orthopedic (Musculoskeletal) Disability", hasDisability("orthopedic"))}</td>
            </tr>
            <tr>
              <td style="border-left:none;">${renderMisCheck("Hearing Disability", hasDisability("hearing"))}</td>
              <td>${renderMisCheck("Speech Impairment", hasDisability("speech"))}</td>
              <td style="border-right:none;">${renderMisCheck("Multiple Disabilities, specify" + (s5.otherSpecify ? ": " + s5.otherSpecify : ""), hasDisability("multiple"))}</td>
            </tr>
            <tr>
              <td style="border-left:none;">${renderMisCheck("Psychosocial Disability", hasDisability("psychosocial"))}</td>
              <td>${renderMisCheck("Disability Due to Chronic Illness", hasDisability("chronic"))}</td>
              <td style="border-right:none;">${renderMisCheck("Learning Disability", hasDisability("learning"))}</td>
            </tr>
          </tbody>
        </table>

        <!-- 6. Causes of Disability -->
        <div class="tesda-mis-section-bar border-bottom border-dark fw-bold px-2 py-0.5">
          6. Causes of Disability (for Persons with Disability Only): <span class="fst-italic fw-normal">To be filled up by the TESDA personnel</span>
        </div>
        <div class="tesda-flex-row border-bottom border-dark px-2 py-1" style="display:flex;">
          <div style="flex:1 1 0;">${renderMisCheck("Congenital/Inborn", hasCause("congenital"))}</div>
          <div style="flex:1 1 0;">${renderMisCheck("Illness", hasCause("illness"))}</div>
          <div style="flex:1 1 0;">${renderMisCheck("Injury", hasCause("injury"))}</div>
        </div>

        <!-- 7. Name of Course/Qualification -->
        <div class="tesda-mis-section-bar border-bottom border-dark fw-bold px-2 py-0.5">
          7. Name of Course/Qualification
        </div>
        <div class="border-bottom border-dark px-2 py-1 fw-bold text-dark" style="min-height:24px;">
          ${valOrBlank(s7.course || detail?.program)}
        </div>

        <!-- 8. Scholarship Package -->
        <div class="tesda-mis-section-bar border-bottom border-dark fw-bold px-2 py-0.5">
          8. If Scholar, What Type of Scholarship Package (TWSP, PESFA, STEP, others)?
        </div>
        <div class="border-bottom border-dark px-2 py-1 fw-semibold text-dark" style="min-height:24px;">
          ${valOrBlank(s8.scholarship)}
        </div>

        <!-- 9. Privacy Consent and Disclaimer -->
        <div class="tesda-mis-section-bar border-bottom border-dark fw-bold px-2 py-0.5">
          9. Privacy Consent and Disclaimer
        </div>
        <div class="border-bottom border-dark px-2 py-1">
          <div class="fst-italic fw-bold text-dark" style="font-size:7.2pt;line-height:1.25;">
            I hereby attest that I have read and understood the Privacy Notice of TESDA through its website (<span class="text-decoration-underline" style="color:#1d4ed8;">https://www.tesda.gov.ph</span>)
            and thereby giving my consent in the processing of my personal information indicated in this Learners Profile. The
            processing includes scholarships, employment, survey, and all other related TESDA programs that may be beneficial to my
            qualifications.
          </div>
          <div class="d-flex justify-content-center gap-5 mt-1">
            ${renderMisCheck("Agree", Boolean(s9.privacyConsent))}
            ${renderMisCheck("Disagree", s9.privacyConsent === false)}
          </div>
        </div>

        <!-- 10. Applicant's Signature -->
        <div class="tesda-mis-section-bar border-bottom border-dark fw-bold px-2 py-0.5">
          10. Applicant's Signature
        </div>
        <div class="px-3 py-2 flex-grow-1 d-flex flex-column justify-content-between">
          <div class="text-center fst-italic text-dark" style="font-size:7.5pt;">
            This is to certify that the information stated above is true and correct.
          </div>
          <div class="tesda-flex-row flex-grow-1" style="display:flex;align-items:center;gap:18px;">
            <div style="flex:1 1 0;padding:8px 8px 4px 4px;" class="d-flex flex-column justify-content-center">
              <div style="display:flex;gap:20px;align-items:flex-start;margin-top:18px;margin-bottom:20px;">
                <div style="flex:1.5 1 0;" class="text-center">
                  <div class="border-bottom border-dark fw-bold text-dark text-uppercase" style="min-height:18px;">${escapeHtml(String((s10.signature && s10.signature !== "—" ? s10.signature : "") || detail?.name || [s2.firstName, s2.middleName, s2.lastName, s2.nameExtension].filter((v) => v && v !== "—").join(" ") || "").toUpperCase())}&nbsp;</div>
                  <div class="fw-bold text-dark mt-1" style="font-size:7.2pt;">APPLICANT'S SIGNATURE OVER PRINTED NAME</div>
                </div>
                <div style="flex:1 1 0;" class="text-center">
                  <div class="border-bottom border-dark fw-semibold text-dark" style="min-height:18px;">${escapeHtml(s10.dateAccomplished && s10.dateAccomplished !== "—" ? s10.dateAccomplished : "")}&nbsp;</div>
                  <div class="fw-bold text-dark mt-1" style="font-size:7.2pt;">DATE ACCOMPLISHED</div>
                </div>
              </div>
              <div class="fw-bold text-dark mb-2" style="font-size:7.5pt;">Noted by:</div>
              <div style="display:flex;gap:20px;align-items:flex-start;margin-top:10px;">
                <div style="flex:1.5 1 0;" class="text-center">
                  <div class="border-bottom border-dark fw-semibold text-dark" style="min-height:18px;">${escapeHtml(s10.notedBy && s10.notedBy !== "—" ? s10.notedBy : "")}&nbsp;</div>
                  <div class="fw-bold text-dark mt-1" style="font-size:7.2pt;line-height:1.2;">REGISTRAR/SCHOOL ADMINISTRATOR<br>(Signature Over Printed Name)</div>
                </div>
                <div style="flex:1 1 0;" class="text-center">
                  <div class="border-bottom border-dark fw-semibold text-dark" style="min-height:18px;">${escapeHtml(s10.dateReceived && s10.dateReceived !== "—" ? s10.dateReceived : "")}&nbsp;</div>
                  <div class="fw-bold text-dark mt-1" style="font-size:7.2pt;">DATE RECEIVED</div>
                </div>
              </div>
            </div>
            <div style="flex:0 0 135px;width:135px;" class="d-flex flex-column align-items-center gap-2">
              <div style="width:1in;height:1in;border:1px solid #000;" class="d-flex align-items-center justify-content-center p-1 bg-white">
                ${thumbPhotoHtml}
              </div>
              <div class="text-center">
                <div style="width:1in;height:0.85in;border:1px solid #000;" class="bg-white"></div>
                <div class="fw-bold text-dark mt-1" style="font-size:7.5pt;">Right Thumbmark</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

export function printCandidateAssessmentForm(detail) {
  if (!detail) return;
  let printArea = document.getElementById("registrarPrintArea");
  if (!printArea) {
    printArea = document.createElement("div");
    printArea.id = "registrarPrintArea";
    document.body.appendChild(printArea);
  } else if (printArea.parentElement !== document.body) {
    document.body.appendChild(printArea);
  }

  printArea.classList.remove("d-none");
  const isAssessmentOnly = detail.formType === "assessment_only" || Boolean(detail.isAssessmentOnly);
  printArea.innerHTML = isAssessmentOnly
    ? renderAssessmentApplicationProfile(detail)
    : renderTrainingRegistrationPrintForm(detail);

  const rawName =
    detail.name ||
    detail.assessmentApplication?.header?.signature ||
    [detail.section2?.firstName, detail.section2?.middleName, detail.section2?.lastName].filter(Boolean).join(" ") ||
    "applicant";
  const nameSlug = String(rawName)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "applicant";
  const prevTitle = document.title;
  document.title = `${nameSlug}-vtiac`;

  const bodyClass = "registrar-print-candidate";
  const cleanup = () => {
    document.body.classList.remove(bodyClass);
    document.title = prevTitle;
    if (printArea) {
      printArea.innerHTML = "";
      printArea.classList.add("d-none");
    }
    window.removeEventListener("afterprint", cleanup);
  };

  document.body.classList.add(bodyClass);
  window.addEventListener("afterprint", cleanup);

  setTimeout(() => {
    window.print();
  }, 150);
}

export function renderAssessmentApplicationProfile(detail) {
  const aa = detail?.assessmentApplication || {};
  const header = aa.header || {};
  const school = aa.school || {};
  const sec1 = aa.section1_clientType || {};
  const sec2 = aa.section2_profile || {};
  const nameObj = sec2.name || {
    surname: detail.section2?.lastName || "",
    firstName: detail.section2?.firstName || "",
    middleName: detail.section2?.middleName || "",
    middleInitial: "",
    nameExtension: detail.section2?.nameExtension || "",
  };
  const addr = sec2.address || {
    street: detail.section2?.street || "—",
    barangay: detail.section2?.barangay || "—",
    district: detail.section2?.district || "—",
    city: detail.section2?.city || "—",
    province: detail.section2?.province || "—",
    region: detail.section2?.region || "—",
    zipCode: "—",
  };
  const parents = sec2.parents || { motherName: "—", fatherName: "—" };
  const contact = sec2.contact || {
    tel: "—",
    mobile: detail.section2?.contact || "—",
    email: detail.section2?.email || "—",
    fax: "—",
    others: "—",
  };
  const edu = sec2.education || {
    value: "",
    label: detail.section3?.education || "—",
  };
  const emp = sec2.employment || {
    value: "",
    label: detail.section3?.employmentStatus || "—",
  };
  const birth = sec2.birth || {
    date: detail.section3?.birthDate || "—",
    mm: "",
    dd: "",
    yy: "",
    birthplace: detail.section3?.birthplace || "—",
    age: "—",
  };

  const workRows = aa.section3_workExperience || [];
  const trainingRows = aa.section4_trainingSeminars || [];
  const licenseRows = aa.section5_licensureExams || [];
  const competencyRows = aa.section6_competencyAssessments || [];

  const assessmentTypes = Array.isArray(school.assessmentTypes) ? school.assessmentTypes : [];
  const clientTypes = Array.isArray(sec1.selected) ? sec1.selected : [];

  const photoHtml = `<div class="border border-dark w-100 h-100 d-flex flex-column align-items-center justify-content-center p-2" style="min-height: 140px; background: #fff;">
    <div class="fw-bold text-dark" style="font-size: 0.92rem; letter-spacing: 0.04em;">PICTURE</div>
    <div class="fst-italic text-dark mt-2 text-center" style="font-size: 0.72rem; line-height: 1.35;">
      colored,<br>
      passport size,<br>
      white<br>
      background
    </div>
  </div>`;

  const incompleteBanner = detail.source === "registration"
    ? `<div class="alert alert-warning mb-2 no-print"><strong>Candidate profile not yet completed.</strong> Showing initial registration data. The candidate must submit the full TESDA Application Form (Step 1).</div>`
    : "";

  // Education matching
  const rawEdu = (edu.value || "").toLowerCase();
  const isElementary = rawEdu.includes("elementary");
  const isHighSchool = rawEdu.includes("high_school") || rawEdu.includes("secondary_undergrad");
  const isTvet = rawEdu.includes("tvet") || rawEdu.includes("post_secondary");
  const isCollegeLevel = rawEdu.includes("college_level") || rawEdu.includes("college_undergrad");
  const isCollegeGrad = rawEdu.includes("college_grad") || rawEdu.includes("masteral") || rawEdu.includes("doctorate");
  const isEduOther = Boolean(rawEdu && !isElementary && !isHighSchool && !isTvet && !isCollegeLevel && !isCollegeGrad);

  // Employment matching
  const rawEmp = (emp.value || "").toLowerCase();
  const isCasual = rawEmp === "casual";
  const isJobOrder = rawEmp === "job_order" || rawEmp.includes("job");
  const isProbationary = rawEmp === "probationary";
  const isPermanent = rawEmp === "permanent";
  const isSelfEmployed = rawEmp === "self_employed" || rawEmp.includes("self");
  const isOfw = rawEmp === "ofw";

  const sex = (sec2.sex || detail.section3?.sex || "").toLowerCase();
  const civilStatus = (sec2.civilStatus || "").toLowerCase();

  return `
    ${incompleteBanner}
    <div class="tesda-official-form tesda-print-page tesda-print-page--1">
      <!-- Top header line -->
      <div class="tesda-official-form__top-bar mb-1" style="display:flex;justify-content:flex-end;">
        <div class="text-end fw-bold" style="font-size:8px;line-height:1.15;">
          <div>TESDA-OP-CO-05-F26</div>
          <div>Rev. 00 &ndash; 03/01/17</div>
        </div>
      </div>

      <!-- Main agency header -->
      <header class="tesda-official-form__header mb-0" style="display:flex;align-items:center;gap:12px;border:1px solid #000;border-bottom:2.5px solid #000;padding:6px 10px;">
        <img src="/static/img/TESDA%20Logo%20official.png" alt="TESDA Logo" class="tesda-official-form__logo" style="width:52px;height:52px;object-fit:contain;flex-shrink:0;" onerror="this.style.display='none'" />
        <div style="flex:1 1 auto;">
          <p class="tesda-official-form__agency-en mb-0" style="font-size:10.5px;font-weight:800;letter-spacing:0.01em;">TECHNICAL EDUCATION AND SKILLS DEVELOPMENT AUTHORITY</p>
          <p class="tesda-official-form__agency-fil mb-0" style="font-size:9px;">Pangasiwaan sa Edukasyong Teknikal at Pagpapaunlad ng Kasanayan</p>
        </div>
      </header>

      <!-- APPLICATION FORM title, Reference number, ULI, Signature & Photo header box -->
      <div class="border border-dark border-top-0 mb-0">
        <div class="tesda-flex-row" style="display:flex;flex-wrap:nowrap;align-items:stretch;">
          <div style="flex: 1 1 0; min-width: 0;" class="p-2 d-flex flex-column justify-content-between">
            <div>
              <div style="display:flex;align-items:center;gap:6px;margin-bottom:6px;">
                <span style="display:inline-block;width:9px;height:9px;border:1.5px solid #1d4ed8;flex-shrink:0;"></span>
                <h2 class="tesda-official-form__title mb-0" style="font-size:20px;font-weight:800;color:#1d4ed8;line-height:1;">APPLICATION FORM</h2>
              </div>

              <div style="display:flex;flex-wrap:nowrap;align-items:flex-start;gap:0;margin-bottom:10px;">
                <span class="fw-bold text-uppercase" style="font-size:9px;white-space:nowrap;border:1px solid #000;padding:2px 8px;height:18px;display:inline-flex;align-items:center;margin-right:2px;">REFERENCE NUMBER :</span>
                ${renderRefBoxes()}
              </div>

              <div style="margin-bottom:4px;">
                <div class="fw-bold text-uppercase" style="font-size:8.5px;margin-bottom:3px;">UNIQUE LEARNERS IDENTIFIER (ULI):</div>
                ${renderUliBoxes()}
              </div>
              <div class="text-end fst-italic text-dark mb-3" style="font-size: 8px; padding-right: 12px;">to be filled &ndash; out by the Processing Officer</div>
            </div>

            <div class="tesda-flex-row pt-2" style="display:flex;flex-wrap:nowrap;align-items:flex-end;">
              <div style="flex: 0 0 50%; max-width: 50%;" class="text-center px-3">
                <div class="border-bottom border-dark pb-0.5 fw-bold small text-dark" style="min-height: 16px;">&nbsp;</div>
                <div class="text-dark mt-0.5" style="font-size: 0.72rem;">Applicant's Signature</div>
              </div>
              <div style="flex: 0 0 50%; max-width: 50%;" class="text-center px-3">
                <div class="border-bottom border-dark pb-0.5 fw-bold small text-dark" style="min-height: 16px;">${escapeHtml(header.dateOfApplication || detail.section1?.entryDate || "—")}</div>
                <div class="text-dark mt-0.5" style="font-size: 0.72rem;">Date of Application</div>
              </div>
            </div>
          </div>

          <div class="p-2 d-flex align-items-center justify-content-center flex-shrink-0" style="width: 128px; flex: 0 0 128px; background: #fff;">
            ${photoHtml}
          </div>
        </div>
      </div>

      <!-- Training Center & Assessment Applied for -->
      <div class="border border-dark border-top-0">
        <div class="p-1 border-bottom border-dark"><span class="fw-bold text-primary">Name of School/Training Center/Company:</span> <span class="fw-semibold text-dark ms-1">${escapeHtml(school.name || "Valiant Technical Institute and Assessment Center, Inc.")}</span></div>
        <div class="p-1 border-bottom border-dark"><span class="fw-bold text-primary">Address:</span> <span class="fw-semibold text-dark ms-1">${escapeHtml(school.address || "Bangoy St., Salvacion, Panabo, Philippines, 8105")}</span></div>
        <div class="p-1 border-bottom border-dark"><span class="fw-bold text-primary">Title of Assessment applied for:</span> <span class="fw-bold text-dark ms-1">${escapeHtml(school.assessmentTitle || detail.program || "—")}</span></div>
        <div class="tesda-flex-row" style="display:flex;flex-wrap:nowrap;">
          <div style="flex:1 1 0;" class="p-1 border-end border-dark d-flex justify-content-center">${renderCheck("Full Qualification", assessmentTypes.includes("full_qualification"))}</div>
          <div style="flex:1 1 0;" class="p-1 border-end border-dark d-flex justify-content-center">${renderCheck("COC", assessmentTypes.includes("coc"))}</div>
          <div style="flex:1 1 0;" class="p-1 d-flex justify-content-center">${renderCheck("Renewal", assessmentTypes.includes("renewal"))}</div>
        </div>
      </div>

      <!-- 1. Client Type -->
      <div class="border border-dark border-top-0">
        <div class="bg-light px-2 py-0.5 border-bottom border-dark fw-bold text-primary tesda-section-title">
          1. Client Type
        </div>
        <div class="tesda-flex-row" style="display:flex;flex-wrap:nowrap;">
          <div style="flex:1.4 1 0;white-space:nowrap;" class="p-1 border-end border-dark">${renderCheck("TVET Graduating Student", clientTypes.includes("tvet_graduating"))}</div>
          <div style="flex:1 1 0;white-space:nowrap;" class="p-1 border-end border-dark">${renderCheck("TVET graduate", clientTypes.includes("tvet_graduate"))}</div>
          <div style="flex:1.1 1 0;white-space:nowrap;" class="p-1 border-end border-dark">${renderCheck("Industry worker", clientTypes.includes("industry_worker"))}</div>
          <div style="flex:0.7 1 0;white-space:nowrap;" class="p-1 border-end border-dark">${renderCheck("K-12", clientTypes.includes("k12"))}</div>
          <div style="flex:0.7 1 0;white-space:nowrap;" class="p-1">${renderCheck("OFW", clientTypes.includes("ofw"))}</div>
        </div>
      </div>

      <!-- 2. Profile -->
      <div class="border border-dark border-top-0">
        <div class="bg-light px-2 py-0.5 border-bottom border-dark fw-bold text-primary tesda-section-title">
          2. Profile
        </div>

        <!-- 2.1 Name -->
        <div class="p-1 border-bottom border-dark">
          <div class="fw-bold text-2xs text-muted mb-0.5">2.1. Name:</div>
          <table class="tesda-name-table w-100 mb-0">
            <tbody>
              <tr>
                <td class="tesda-name-label" style="width: 85px;">SURNAME</td>
                <td class="p-0.5">${renderLetterBoxes(nameObj.surname, 30)}</td>
              </tr>
              <tr>
                <td class="tesda-name-label">FIRST NAME</td>
                <td class="p-0.5">${renderLetterBoxes(nameObj.firstName, 30)}</td>
              </tr>
              <tr>
                <td class="tesda-name-label">MIDDLE NAME</td>
                <td class="p-0.5" style="overflow: hidden;">
                  <div class="d-flex flex-nowrap align-items-center gap-1 w-100" style="min-width: 0;">
                    <div style="flex: 1 1 0; min-width: 0;">${renderLetterBoxes(nameObj.middleName, 18)}</div>
                    <div class="d-flex align-items-center gap-1 flex-shrink-0">
                      <span class="text-2xs text-muted" style="white-space: nowrap;">middle initial:</span>
                      <span class="tesda-char-box bg-light fw-bold" style="width: auto !important; min-width: 18px; padding: 0 2px;">${escapeHtml(nameObj.middleInitial || (nameObj.middleName ? nameObj.middleName[0] : ""))}</span>
                    </div>
                    <div class="d-flex align-items-center gap-1 flex-shrink-0">
                      <span class="text-2xs text-muted" style="white-space: nowrap;">extension:</span>
                      <span class="tesda-char-box bg-light fw-bold px-1" style="width: auto !important; min-width: 1.6rem;">${escapeHtml(nameObj.nameExtension || "")}</span>
                    </div>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- 2.2 Mailing Address -->
        <div class="border-bottom border-dark">
          <div class="px-2 py-0.5 bg-light-subtle text-2xs fw-bold text-muted border-bottom border-dark">2.2. Mailing Address:</div>
          <!-- Row 1: Street, Barangay, District -->
          <div class="tesda-flex-row border-bottom border-dark">
            <div style="flex: 0 0 34%; max-width: 34%;" class="p-1 border-end border-dark">
              <span class="text-2xs text-muted d-block">Number, Street</span>
              <span class="fw-semibold text-dark small text-truncate d-block">${escapeHtml(addr.street)}</span>
            </div>
            <div style="flex: 0 0 33%; max-width: 33%;" class="p-1 border-end border-dark">
              <span class="text-2xs text-muted d-block">Barangay</span>
              <span class="fw-semibold text-dark small text-truncate d-block">${escapeHtml(addr.barangay)}</span>
            </div>
            <div style="flex: 0 0 33%; max-width: 33%;" class="p-1">
              <span class="text-2xs text-muted d-block">District</span>
              <span class="fw-semibold text-dark small text-truncate d-block">${escapeHtml(addr.district)}</span>
            </div>
          </div>
          <!-- Row 2: City / Municipality, Province, Region, Zip Code -->
          <div class="tesda-flex-row">
            <div style="flex: 0 0 28%; max-width: 28%;" class="p-1 border-end border-dark">
              <span class="text-2xs text-muted d-block">City / Municipality</span>
              <span class="fw-semibold text-dark small text-truncate d-block">${escapeHtml(addr.city)}</span>
            </div>
            <div style="flex: 0 0 28%; max-width: 28%;" class="p-1 border-end border-dark">
              <span class="text-2xs text-muted d-block">Province</span>
              <span class="fw-semibold text-dark small text-truncate d-block">${escapeHtml(addr.province)}</span>
            </div>
            <div style="flex: 0 0 28%; max-width: 28%;" class="p-1 border-end border-dark">
              <span class="text-2xs text-muted d-block">Region</span>
              <span class="fw-semibold text-dark small text-truncate d-block">${escapeHtml(addr.region)}</span>
            </div>
            <div style="flex: 0 0 16%; max-width: 16%;" class="p-1">
              <span class="text-2xs text-muted d-block">Zip Code</span>
              <span class="fw-semibold text-dark small text-truncate d-block">${escapeHtml(addr.zipCode)}</span>
            </div>
          </div>
        </div>

        <!-- 2.3 & 2.4 Parents -->
        <div class="tesda-flex-row border-bottom border-dark">
          <div style="flex: 0 0 50%; max-width: 50%;" class="p-1 border-end border-dark">
            <span class="text-2xs text-muted d-block">2.3. Mother's Name</span>
            <span class="fw-semibold text-dark small text-truncate d-block">${escapeHtml(parents.motherName)}</span>
          </div>
          <div style="flex: 0 0 50%; max-width: 50%;" class="p-1">
            <span class="text-2xs text-muted d-block">2.4. Father's Name</span>
            <span class="fw-semibold text-dark small text-truncate d-block">${escapeHtml(parents.fatherName)}</span>
          </div>
        </div>

        <!-- 2.5 - 2.9 (5-Column Grid side-by-side) -->
        <div class="tesda-flex-row border-bottom border-dark tesda-profile-5col">
          <!-- 2.5 Sex -->
          <div style="flex: 0 0 10%; max-width: 10%;" class="p-1 border-end border-dark">
            <span class="text-2xs text-muted d-block mb-0.5 fw-bold">2.5. Sex</span>
            <div class="d-flex flex-column gap-0.5">
              ${renderCheck("Male", sex === "male")}
              ${renderCheck("Female", sex === "female")}
            </div>
          </div>

          <!-- 2.6 Civil Status -->
          <div style="flex: 0 0 13%; max-width: 13%;" class="p-1 border-end border-dark">
            <span class="text-2xs text-muted d-block mb-0.5 fw-bold">2.6. Civil Status</span>
            <div class="d-flex flex-column gap-0.5">
              ${renderCheck("Single", civilStatus === "single")}
              ${renderCheck("Married", civilStatus === "married")}
              ${renderCheck("Widow/er", civilStatus === "widow" || civilStatus === "widowed")}
              ${renderCheck("Separated", civilStatus === "separated")}
            </div>
          </div>

          <!-- 2.7 Contact Number(s) -->
          <div style="flex: 0 0 28%; max-width: 28%;" class="border-end border-dark d-flex flex-column">
            <span class="text-2xs text-muted d-block px-1 py-0.5 fw-bold border-bottom border-dark">2.7. Contact Number(s)</span>
            <div class="d-flex flex-column small flex-grow-1">
              <div class="px-1 py-0.5 border-bottom border-dark"><span class="text-muted text-2xs">Tel:</span> <span class="fw-medium">${escapeHtml(contact.tel)}</span></div>
              <div class="px-1 py-0.5 border-bottom border-dark"><span class="text-muted text-2xs">Mobile:</span> <span class="fw-bold">${escapeHtml(contact.mobile)}</span></div>
              <div class="px-1 py-0.5 border-bottom border-dark text-truncate" title="${escapeHtml(contact.email)}"><span class="text-muted text-2xs">E-mail:</span> <span class="fw-medium">${escapeHtml(contact.email)}</span></div>
              <div class="px-1 py-0.5 border-bottom border-dark"><span class="text-muted text-2xs">Fax:</span> <span class="fw-medium">${escapeHtml(contact.fax)}</span></div>
              <div class="px-1 py-0.5"><span class="text-muted text-2xs">Others:</span> <span class="fw-medium">${escapeHtml(contact.others)}</span></div>
            </div>
          </div>

          <!-- 2.8 Highest Educational Attainment -->
          <div style="flex: 0 0 27%; max-width: 27%;" class="p-1 border-end border-dark">
            <span class="text-2xs text-muted d-block mb-0.5 fw-bold">2.8. Highest Educational Attainment</span>
            <div class="d-flex flex-column gap-0.5">
              ${renderCheck("Elementary Graduate", isElementary)}
              ${renderCheck("High School Graduate", isHighSchool)}
              ${renderCheck("TVET Graduate", isTvet)}
              ${renderCheck("College Level", isCollegeLevel)}
              ${renderCheck("College Graduate", isCollegeGrad)}
              ${renderCheck("Others: " + (isEduOther ? escapeHtml(edu.label) : "__________"), isEduOther)}
            </div>
          </div>

          <!-- 2.9 Employment Status -->
          <div style="flex: 0 0 22%; max-width: 22%;" class="p-1">
            <span class="text-2xs text-muted d-block mb-0.5 fw-bold">2.9. Employment Status</span>
            <div class="d-flex flex-column gap-0.5">
              ${renderCheck("Casual", isCasual)}
              ${renderCheck("Job Order", isJobOrder)}
              ${renderCheck("Probationary", isProbationary)}
              ${renderCheck("Permanent", isPermanent)}
              ${renderCheck("Self-Employed", isSelfEmployed)}
              ${renderCheck("OFW", isOfw)}
            </div>
          </div>
        </div>

        <!-- 2.10 - 2.12 Birth Date, Birth Place, Age -->
        ${(() => {
          const mm = String(birth.mm || "").padStart(2, "0").slice(-2);
          const dd = String(birth.dd || "").padStart(2, "0").slice(-2);
          const yy = String(birth.yy || "").slice(-2).padStart(2, "0");
          const hasBirth = Boolean(birth.mm || birth.dd || birth.yy);
          const bChars = hasBirth ? [mm[0], mm[1], dd[0], dd[1], yy[0], yy[1]] : ["M", "M", "D", "D", "Y", "Y"];
          return `<div class="tesda-flex-row align-items-stretch" style="display:flex;flex-wrap:nowrap;">
            <div class="px-1 py-0.5 border-end border-dark d-flex align-items-center text-nowrap">
              <span class="text-2xs text-dark">2.10 &nbsp;Birth date (mm/dd/yy):</span>
            </div>
            ${bChars.map((ch) => `<div style="flex:0 0 22px;width:22px;" class="border-end border-dark d-flex align-items-center justify-content-center fw-bold small ${hasBirth ? "text-dark" : "text-muted"}">${escapeHtml(ch)}</div>`).join("")}
            <div class="px-1 py-0.5 border-end border-dark d-flex align-items-center text-nowrap">
              <span class="text-2xs text-dark">2.11 &nbsp;Birth place:</span>
            </div>
            <div style="flex: 1 1 0; min-width: 0;" class="px-1 py-0.5 border-end border-dark d-flex align-items-center">
              <span class="fw-semibold small text-dark text-truncate">${escapeHtml(birth.birthplace)}</span>
            </div>
            <div style="flex: 0 0 14%; max-width: 14%;" class="px-1 py-0.5 d-flex align-items-center gap-1">
              <span class="text-2xs text-dark text-nowrap">2.12 &nbsp;Age:</span>
              <span class="fw-bold small text-dark">${escapeHtml(birth.age)}</span>
            </div>
          </div>`;
        })()}
      </div>

      <!-- 3. Work Experience -->
      <div class="border border-dark border-top-0 mb-0">
        <div class="bg-light px-2 py-0.5 border-bottom border-dark fw-bold text-primary tesda-section-title">
          3. Work Experience <span class="fw-bold text-primary" style="font-size: 0.85em;">(National Qualification-related)</span>
        </div>
        <div class="table-responsive mb-0">
          <table class="tesda-official-table w-100 mb-0">
            <thead>
              <tr>
                <th style="width: 25%;">3.1 Name of Company</th>
                <th style="width: 20%;">3.2 Position</th>
                <th style="width: 15%;">3.3 Inclusive Dates</th>
                <th style="width: 12%;">3.4 Monthly Salary</th>
                <th style="width: 14%;">3.5 Status of Appointment</th>
                <th style="width: 14%;">3.6 No. of Yrs. Working Exp.</th>
              </tr>
            </thead>
            <tbody>
              ${renderWorkExperienceRows(workRows)}
            </tbody>
          </table>
        </div>
      </div>
      <div class="px-1 pt-0.5 text-dark fst-italic" style="font-size: 0.68rem;">(For more information, please use separate sheet)</div>
    </div>

    <!-- Page 2 separator (screen only) -->
    <div class="d-flex align-items-center justify-content-between my-2 text-muted text-2xs px-1 no-print">
      <span class="border-top border-secondary-subtle flex-grow-1 me-2"></span>
      <span class="fw-bold text-uppercase text-secondary"><i class="bi bi-file-earmark-text me-1"></i>Page 2 — Qualifications & History & Admission Slip</span>
      <span class="border-top border-secondary-subtle flex-grow-1 ms-2"></span>
    </div>

    <div class="tesda-official-form tesda-print-page tesda-print-page--2">
      <!-- TOP HALF: Qualifications & History -->
      <div class="tesda-page-2-top-half">
        <!-- 4. Other Training/Seminars Attended -->
        <div class="border border-dark mb-0">
          <div class="bg-light px-2 py-0.5 border-bottom border-dark fw-bold text-primary tesda-section-title">
            4. Other Training/Seminars Attended <span class="fw-normal text-muted" style="font-size: 0.72rem;">(National Qualification-related)</span>
          </div>
          <div class="table-responsive mb-0">
            <table class="tesda-official-table w-100 mb-0">
              <thead>
                <tr>
                  <th style="width: 30%;">4.1 Title</th>
                  <th style="width: 25%;">4.2 Venue</th>
                  <th style="width: 15%;">4.3 Inclusive Dates</th>
                  <th style="width: 12%;">4.4 No. of Hours</th>
                  <th style="width: 18%;">4.5 Conducted By</th>
                </tr>
              </thead>
              <tbody>
                ${renderTrainingRows(trainingRows)}
              </tbody>
            </table>
          </div>
          <div class="px-2 py-0.5 text-muted fst-italic" style="font-size: 0.62rem;">(For more information, please use separate sheet)</div>
        </div>

        <!-- 5. Licensure Examination(s) Passed -->
        <div class="border border-dark border-top-0 mb-0">
          <div class="bg-light px-2 py-0.5 border-bottom border-dark fw-bold text-primary tesda-section-title">
            5. Licensure Examination(s) Passed
          </div>
          <div class="table-responsive mb-0">
            <table class="tesda-official-table w-100 mb-0">
              <thead>
                <tr>
                  <th style="width: 26%;">5.1 Title</th>
                  <th style="width: 12%;">5.2 Year Taken</th>
                  <th style="width: 26%;">5.3 Examination Venue</th>
                  <th style="width: 12%;">5.4 Rating</th>
                  <th style="width: 12%;">5.5 Remarks</th>
                  <th style="width: 12%;">5.6 Expiry Date</th>
                </tr>
              </thead>
              <tbody>
                ${renderLicenseRows(licenseRows)}
              </tbody>
            </table>
          </div>
          <div class="px-2 py-0.5 text-muted fst-italic" style="font-size: 0.62rem;">(For more information, please use separate sheet)</div>
        </div>

        <!-- 6. Competency Assessment(s) Passed -->
        <div class="border border-dark border-top-0">
          <div class="bg-light px-2 py-0.5 border-bottom border-dark fw-bold text-primary tesda-section-title">
            6. Competency Assessment(s) Passed
          </div>
          <div class="table-responsive mb-0">
            <table class="tesda-official-table w-100 mb-0">
              <thead>
                <tr>
                  <th style="width: 25%;">6.1 Title</th>
                  <th style="width: 15%;">6.2 Qualification Level</th>
                  <th style="width: 18%;">6.3 Industry Sector</th>
                  <th style="width: 18%;">6.4 Certificate Number</th>
                  <th style="width: 12%;">6.5 Date of Issuance</th>
                  <th style="width: 12%;">6.6 Expiration Date</th>
                </tr>
              </thead>
              <tbody>
                ${renderCompetencyRows(competencyRows)}
              </tbody>
            </table>
          </div>
          <div class="px-2 py-0.5 text-muted fst-italic" style="font-size: 0.62rem;">(For more information, please use separate sheet)</div>
        </div>
      </div>

      <!-- BOTTOM HALF: ADMISSION SLIP ("half to half cut") -->
      ${renderAdmissionSlip(detail, { school, contact, nameObj, assessmentTypes })}
    </div>`;
}

export function renderIncompleteProfileNotice(detail) {
  return `<div class="alert alert-warning mb-3">
    <strong>Learner profile not yet completed.</strong> Showing data from initial registration only. Fields below may be incomplete until the student submits the full TESDA form.
  </div>
  ${renderTrainingLearnerProfile(detail)}`;
}

export function renderLearnerProfileModalBody(detail) {
  if (!detail) return "<p class=\"text-muted mb-0\">No data available.</p>";
  const submissionIndicatorsBlock = renderDocumentSubmissionIndicatorsSection(detail);
  const documentsBlock = renderUploadedDocumentsSection(detail);
  let body;
  if (detail.formType === "assessment_only") {
    body = renderAssessmentApplicationProfile(detail);
  } else if (detail.source === "registration") {
    body = renderIncompleteProfileNotice(detail);
  } else {
    body = renderTrainingLearnerProfile(detail);
  }
  return `${body}${submissionIndicatorsBlock}${documentsBlock}`;
}
