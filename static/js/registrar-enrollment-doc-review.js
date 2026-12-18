/**
 * Registrar enrollment modal — per-document approve / reject / release.
 */

import { initFilePreviewTriggers } from "./file-upload-preview.js";
import {
  renderLearnerProfileModalBody,
  updateEnrollmentDocReviewFooter,
  confirmHardCopyLock,
} from "./registrar-enrollment-profile-view.js?v=20261218b";
function getCsrfToken() {
  const input = document.querySelector("[name=csrfmiddlewaretoken]");
  if (input?.value) return input.value;
  const match = document.cookie.match(/csrftoken=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : "";
}

export function initEnrollmentDocReview({ viewBodyEl, getItem, onReleased, onUpdated }) {
  const rejectModalEl = document.getElementById("doc-reject-reason-modal");
  const rejectTitleEl = document.getElementById("doc-reject-reason-title");
  const rejectInputEl = document.getElementById("doc-reject-reason-input");
  const rejectErrorEl = document.getElementById("doc-reject-reason-error");
  const rejectSubmitBtn = document.getElementById("doc-reject-reason-submit");
  const releaseModalEl = document.getElementById("release-confirm-modal");
  const releaseStudentNameEl = document.getElementById("release-confirm-student-name");
  const releaseSubmitBtn = document.getElementById("release-confirm-submit");
  const nextBtn = document.getElementById("view-enrollment-doc-next");

  const rejectModal = rejectModalEl ? bootstrap.Modal.getOrCreateInstance(rejectModalEl) : null;
  const releaseModal = releaseModalEl && typeof bootstrap !== "undefined"
    ? bootstrap.Modal.getOrCreateInstance(releaseModalEl)
    : null;

  releaseModalEl?.addEventListener("show.bs.modal", () => {
    setTimeout(() => {
      const backdrops = document.querySelectorAll(".modal-backdrop");
      if (backdrops.length > 1) {
        backdrops[backdrops.length - 1].style.zIndex = "1060";
      }
    }, 0);
  });
  let pendingRejectKey = "";
  let pendingRejectTitle = "";
  let currentDetail = null;
  let actionInFlight = false;
  const viewedDocsByProfile = new Map();

  function getViewedSet() {
    const item = getItem();
    const pid = String(item?.id ?? item?.registrationId ?? "current");
    if (!viewedDocsByProfile.has(pid)) {
      viewedDocsByProfile.set(pid, new Set());
    }
    return viewedDocsByProfile.get(pid);
  }

  function showDocViewRequiredPopup(message, previewBtn) {
    let popup = document.getElementById("doc-view-required-popup");
    if (!popup) {
      popup = document.createElement("div");
      popup.id = "doc-view-required-popup";
      popup.className = "alert alert-warning shadow-lg border border-warning rounded-3 d-flex align-items-center gap-2 py-2 px-3 position-fixed top-0 start-50 translate-middle-x mt-3";
      popup.style.zIndex = "1085";
      popup.setAttribute("role", "alert");
      document.body.appendChild(popup);
    }
    popup.innerHTML = `<i class="bi bi-exclamation-triangle-fill text-warning fs-5"></i><span class="fw-semibold small text-dark">${message}</span>`;
    popup.classList.remove("d-none");
    clearTimeout(popup._hideTimer);
    popup._hideTimer = setTimeout(() => popup.classList.add("d-none"), 3000);

    if (previewBtn) {
      previewBtn.classList.add("border-warning", "bg-warning-subtle");
      previewBtn.focus?.();
      setTimeout(() => {
        previewBtn.classList.remove("border-warning", "bg-warning-subtle");
      }, 2000);
    }
  }

  function syncDocViewState() {
    if (!viewBodyEl) return;
    const viewedSet = getViewedSet();
    viewBodyEl.querySelectorAll(".registrar-doc-review__item[data-doc-key]").forEach((row) => {
      const docKey = row.dataset.docKey;
      const previewBtn = row.querySelector(".file-preview-btn");
      const actionsWrap = row.querySelector(".registrar-doc-review__actions");
      if (!previewBtn || !actionsWrap) return;

      const isViewed = viewedSet.has(docKey);
      actionsWrap.classList.toggle("opacity-50", !isViewed);
      previewBtn.classList.toggle("text-success", isViewed);
      previewBtn.classList.toggle("border-success", isViewed);
    });
  }

  function applyDetail(detail) {
    currentDetail = detail;
    if (!viewBodyEl || !detail) return;
    viewBodyEl.innerHTML = renderLearnerProfileModalBody(detail);
    initFilePreviewTriggers(viewBodyEl);
    syncDocViewState();
    updateEnrollmentDocReviewFooter(detail);
  }

  async function postDocumentAction(action, extra = {}) {
    const item = getItem();
    if (!item) throw new Error("No enrollment record selected.");

    const body = new URLSearchParams();
    if (item.id != null) body.set("profile_id", String(item.id));
    if (item.registrationId) body.set("registration_id", item.registrationId);
    Object.entries(extra).forEach(([k, v]) => body.set(k, v));

    const res = await fetch(`/registrar/api/enrollment/document/${action}/`, {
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

  async function postHardCopiesAction(extra = {}) {
    const item = getItem();
    if (!item) throw new Error("No enrollment record selected.");

    const body = new URLSearchParams();
    if (item.id != null) body.set("profile_id", String(item.id));
    if (item.registrationId) body.set("registration_id", item.registrationId);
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

  viewBodyEl?.addEventListener("change", (e) => {
    const cb = e.target.closest(".hard-copy-doc-check");
    if (!cb) return;
    const label = cb.closest(".registrar-hard-copies-item");
    const badge = label?.querySelector(".hard-copy-item-badge");
    if (badge) {
      if (cb.checked) {
        badge.className = "badge bg-success-subtle text-success border border-success-subtle text-2xs ms-2 hard-copy-item-badge";
        badge.textContent = "Received";
      } else {
        badge.className = "badge bg-secondary-subtle text-secondary text-2xs ms-2 hard-copy-item-badge";
        badge.textContent = "Pending";
      }
    }
  });

  viewBodyEl?.addEventListener("click", async (e) => {
    const toggleHardCopiesBtn = e.target.closest(".hard-copies-toggle-btn");
    const saveChecklistBtn = e.target.closest(".hard-copies-save-checklist-btn");

    if (toggleHardCopiesBtn) {
      if (actionInFlight) return;
      const isMark = toggleHardCopiesBtn.dataset.action === "mark";
      if (isMark) {
        const confirmed = await confirmHardCopyLock(
          "Confirm Hard Copies Received",
          "Once marked as received, this student's hard-copy submission status will be locked and cannot be reverted to pending."
        );
        if (!confirmed) return;
      }
      actionInFlight = true;
      const origHtml = toggleHardCopiesBtn.innerHTML;
      toggleHardCopiesBtn.disabled = true;
      toggleHardCopiesBtn.innerHTML = `<span class="spinner-border spinner-border-sm me-1" role="status"></span> Updating...`;
      const scrollTop = viewBodyEl.scrollTop;
      try {
        const detail = await postHardCopiesAction({
          hard_copies_submitted: isMark ? "1" : "0",
        });
        applyDetail(detail);
        viewBodyEl.scrollTop = scrollTop;
        onUpdated?.(detail);
      } catch (err) {
        window.alert(err.message || "Could not update hard copies status.");
        toggleHardCopiesBtn.disabled = false;
        toggleHardCopiesBtn.innerHTML = origHtml;
      } finally {
        actionInFlight = false;
      }
      return;
    }

    if (saveChecklistBtn) {
      if (actionInFlight) return;
      const checks = {};
      viewBodyEl.querySelectorAll(".hard-copy-doc-check").forEach((cb) => {
        checks[cb.dataset.key] = cb.checked;
      });
      const notes = (viewBodyEl.querySelector(".hard-copies-notes-input")?.value || "").trim();
      const requiredCbs = Array.from(viewBodyEl.querySelectorAll(".hard-copy-doc-check")).filter((cb) => {
        const lbl = cb.closest(".registrar-hard-copies-item");
        return Boolean(lbl?.querySelector(".text-danger"));
      });
      const hasRequiredChecked = requiredCbs.length ? requiredCbs.every((cb) => cb.checked) : true;

      const confirmed = await confirmHardCopyLock(
        hasRequiredChecked ? "Confirm Hard Copies Received" : "Confirm Save Checklist",
        hasRequiredChecked
          ? "All required hard-copy items are checked. Saving will mark hard copies as received and lock this record."
          : "Save the selected hard-copy checklist items and notes? Checked items will be recorded as received while overall status remains pending.",
        hasRequiredChecked ? "Yes, Mark as Received" : "Yes, Save Checklist"
      );
      if (!confirmed) return;

      actionInFlight = true;
      const origHtml = saveChecklistBtn.innerHTML;
      saveChecklistBtn.disabled = true;
      saveChecklistBtn.innerHTML = `<span class="spinner-border spinner-border-sm me-1" role="status"></span> Saving...`;
      const scrollTop = viewBodyEl.scrollTop;
      try {
        const detail = await postHardCopiesAction({
          hard_copies_submitted: hasRequiredChecked ? "1" : "0",
          notes: notes,
          documents: JSON.stringify(checks),
        });
        applyDetail(detail);
        viewBodyEl.scrollTop = scrollTop;
        const newSaveBtn = viewBodyEl.querySelector(".hard-copies-save-checklist-btn");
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
        onUpdated?.(detail);
      } catch (err) {
        window.alert(err.message || "Could not save checklist.");
        saveChecklistBtn.disabled = false;
        saveChecklistBtn.innerHTML = origHtml;
      } finally {
        actionInFlight = false;
      }
      return;
    }

    const previewBtn = e.target.closest(".file-preview-btn");
    if (previewBtn) {
      const row = previewBtn.closest(".registrar-doc-review__item[data-doc-key]");
      const docKey = previewBtn.dataset.docKey || row?.dataset.docKey;
      if (docKey) {
        getViewedSet().add(docKey);
        syncDocViewState();
      }
      return;
    }

    const approveBtn = e.target.closest(".doc-review-approve-btn");
    const rejectBtn = e.target.closest(".doc-review-reject-btn");
    if (!approveBtn && !rejectBtn) return;
    if (actionInFlight) return;

    const targetKey = (approveBtn || rejectBtn)?.dataset.docKey || "";
    const row = (approveBtn || rejectBtn)?.closest(".registrar-doc-review__item");
    const rowPreviewBtn = row?.querySelector(".file-preview-btn");
    if (rowPreviewBtn && targetKey && !getViewedSet().has(targetKey)) {
      e.preventDefault();
      e.stopPropagation();
      showDocViewRequiredPopup("You need to view the document first.", rowPreviewBtn);
      return;
    }

    if (rejectBtn) {
      pendingRejectKey = rejectBtn.dataset.docKey || "";
      pendingRejectTitle = rejectBtn.dataset.docTitle || "Document";
      if (rejectTitleEl) {
        rejectTitleEl.textContent = `Rejecting: ${pendingRejectTitle}`;
      }
      if (rejectInputEl) rejectInputEl.value = "";
      if (rejectErrorEl) rejectErrorEl.classList.add("d-none");
      rejectModal?.show();
      return;
    }

    const documentKey = approveBtn?.dataset.docKey;
    if (!documentKey) return;

    actionInFlight = true;
    approveBtn.disabled = true;
    try {
      const detail = await postDocumentAction("approve", { document_key: documentKey });
      applyDetail(detail);
    } catch (err) {
      window.alert(err.message || "Could not approve document.");
    } finally {
      actionInFlight = false;
    }
  });

  rejectSubmitBtn?.addEventListener("click", async () => {
    const reason = (rejectInputEl?.value || "").trim();
    if (!reason) {
      if (rejectErrorEl) {
        rejectErrorEl.textContent = "Please enter a reason for rejection.";
        rejectErrorEl.classList.remove("d-none");
      }
      rejectInputEl?.focus();
      return;
    }
    if (rejectErrorEl) rejectErrorEl.classList.add("d-none");
    if (actionInFlight) return;

    actionInFlight = true;
    rejectSubmitBtn.disabled = true;
    try {
      const detail = await postDocumentAction("reject", {
        document_key: pendingRejectKey,
        reason,
      });
      applyDetail(detail);
      rejectModal?.hide();
    } catch (err) {
      if (rejectErrorEl) {
        rejectErrorEl.textContent = err.message || "Could not reject document.";
        rejectErrorEl.classList.remove("d-none");
      }
    } finally {
      actionInFlight = false;
      rejectSubmitBtn.disabled = false;
    }
  });

  async function performRelease() {
    actionInFlight = true;
    nextBtn.disabled = true;
    if (releaseSubmitBtn) {
      releaseSubmitBtn.disabled = true;
      releaseSubmitBtn.innerHTML = `<span class="spinner-border spinner-border-sm me-1" role="status"></span> Releasing...`;
    }
    try {
      const detail = await postDocumentAction("release");
      applyDetail(detail);
      onReleased?.(detail);
      releaseModal?.hide();
    } catch (err) {
      window.alert(err.message || "Could not continue.");
      updateEnrollmentDocReviewFooter(currentDetail);
    } finally {
      actionInFlight = false;
      if (releaseSubmitBtn) {
        releaseSubmitBtn.disabled = false;
        releaseSubmitBtn.textContent = "Yes, Release";
      }
      if (currentDetail && !currentDetail.documentsReviewReleased) {
        nextBtn.disabled = !currentDetail.allDocumentsApproved;
      }
    }
  }

  nextBtn?.addEventListener("click", () => {
    if (actionInFlight || nextBtn.disabled) return;
    const item = getItem();
    const studentName = currentDetail?.name || item?.name || "this student";
    if (releaseStudentNameEl) {
      releaseStudentNameEl.textContent = `"${studentName}"`;
    }

    if (releaseModal) {
      releaseModal.show();
    } else {
      if (window.confirm(`Are you sure to release student "${studentName}"?`)) {
        performRelease();
      }
    }
  });

  releaseSubmitBtn?.addEventListener("click", async () => {
    if (actionInFlight) return;
    await performRelease();
  });

  return {
    onDetailLoaded(detail) {
      currentDetail = detail;
      updateEnrollmentDocReviewFooter(detail);
    },
  };
}
