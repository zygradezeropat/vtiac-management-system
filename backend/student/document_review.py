"""Registrar review of enrollment documents before payment."""

from django.utils import timezone

from .enrollment_requirements import (
    REQUIREMENT_SPECS,
    REQUIRED_DOC_KEYS,
    get_required_doc_keys,
    get_requirement_specs,
)
from .models import StudentEnrollmentDocument, StudentEnrollmentProfile

REVIEW_PENDING = "pending"
REVIEW_APPROVED = "approved"
REVIEW_REJECTED = "rejected"


def reviewable_document_keys(profile: StudentEnrollmentProfile) -> list[str]:
    """Enrollment document keys submitted by the student that registrar reviews."""
    if not profile:
        return []
    uploaded = set(
        profile.documents.filter(file__isnull=False)
        .exclude(file="")
        .values_list("document_type", flat=True)
    )
    keys = []
    specs = get_requirement_specs(profile)
    for spec in specs:
        if spec["key"] in uploaded:
            keys.append(spec["key"])
    return keys


def get_document_review_status(profile: StudentEnrollmentProfile, document_key: str) -> str:
    if document_key == "profile_photo":
        return profile.photo_registrar_status or REVIEW_PENDING
    doc = profile.documents.filter(document_type=document_key).first()
    if not doc or not doc.file:
        return REVIEW_PENDING
    return doc.registrar_status or REVIEW_PENDING


def all_reviewable_documents_approved(profile: StudentEnrollmentProfile) -> bool:
    if not profile:
        return False
    uploaded = set(
        profile.documents.filter(file__isnull=False)
        .exclude(file="")
        .values_list("document_type", flat=True)
    )
    # Every mandatory requirement document must be uploaded
    required_keys = get_required_doc_keys(profile)
    if not required_keys.issubset(uploaded):
        return False

    keys = reviewable_document_keys(profile)
    if not keys:
        return False
    return all(get_document_review_status(profile, key) == REVIEW_APPROVED for key in keys)


def documents_cleared_for_payment(profile: StudentEnrollmentProfile | None) -> bool:
    if not profile:
        return False
    if profile.documents_review_released:
        return True
    return all_reviewable_documents_approved(profile)


def approve_document(profile: StudentEnrollmentProfile, document_key: str, user=None):
    from .enrollment_notifications import notify_student_document_approved

    now = timezone.now()
    user_primary_role = getattr(getattr(user, "staff_profile", None), "role", "registrar") if user else ""
    if user and getattr(user, "is_authenticated", False):
        profile.last_touched_by = user
        profile.last_touched_at = now
        profile.last_touched_role = user_primary_role

    if document_key == "profile_photo":
        profile.photo_registrar_status = REVIEW_APPROVED
        profile.photo_rejection_reason = ""
        profile.save(
            update_fields=[
                "photo_registrar_status",
                "photo_rejection_reason",
                "last_touched_by",
                "last_touched_at",
                "last_touched_role",
                "updated_at",
            ]
            if user and getattr(user, "is_authenticated", False)
            else [
                "photo_registrar_status",
                "photo_rejection_reason",
                "updated_at",
            ]
        )
        notify_student_document_approved(profile, document_key)
        if not profile.documents_review_released and all_reviewable_documents_approved(profile):
            release_document_review(profile, user=user)
        return
    doc = profile.documents.filter(document_type=document_key).first()
    if not doc:
        raise ValueError("Document not found.")
    doc.registrar_status = REVIEW_APPROVED
    doc.rejection_reason = ""
    doc.reviewed_at = now
    doc.save(update_fields=["registrar_status", "rejection_reason", "reviewed_at"])
    if user and getattr(user, "is_authenticated", False):
        profile.save(update_fields=["last_touched_by", "last_touched_at", "last_touched_role", "updated_at"])
    notify_student_document_approved(profile, document_key)
    if not profile.documents_review_released and all_reviewable_documents_approved(profile):
        release_document_review(profile, user=user)


def reject_document(profile: StudentEnrollmentProfile, document_key: str, reason: str, user=None):
    from .enrollment_notifications import notify_student_document_rejected

    reason = (reason or "").strip()
    if not reason:
        raise ValueError("A rejection reason is required.")
    now = timezone.now()
    user_primary_role = getattr(getattr(user, "staff_profile", None), "role", "registrar") if user else ""
    if user and getattr(user, "is_authenticated", False):
        profile.last_touched_by = user
        profile.last_touched_at = now
        profile.last_touched_role = user_primary_role

    if document_key == "profile_photo":
        profile.photo_registrar_status = REVIEW_REJECTED
        profile.photo_rejection_reason = reason[:500]
        profile.documents_review_released = False
        update_fields = ["photo_registrar_status", "photo_rejection_reason", "documents_review_released", "updated_at"]
        if user and getattr(user, "is_authenticated", False):
            update_fields.extend(["last_touched_by", "last_touched_at", "last_touched_role"])
        profile.save(update_fields=update_fields)
        notify_student_document_rejected(profile, document_key, reason)
        return
    doc = profile.documents.filter(document_type=document_key).first()
    if not doc:
        raise ValueError("Document not found.")
    doc.registrar_status = REVIEW_REJECTED
    doc.rejection_reason = reason[:500]
    doc.reviewed_at = now
    doc.save(update_fields=["registrar_status", "rejection_reason", "reviewed_at"])
    profile.documents_review_released = False
    update_fields = ["documents_review_released", "updated_at"]
    if user and getattr(user, "is_authenticated", False):
        update_fields.extend(["last_touched_by", "last_touched_at", "last_touched_role"])
    profile.save(update_fields=update_fields)
    notify_student_document_rejected(profile, document_key, reason)


def release_document_review(profile: StudentEnrollmentProfile, user=None):
    from .enrollment_notifications import notify_student_documents_released

    if not all_reviewable_documents_approved(profile):
        raise ValueError("Approve every document before continuing.")
    now = timezone.now()
    profile.documents_review_released = True
    profile.documents_review_released_at = now
    update_fields = [
        "documents_review_released",
        "documents_review_released_at",
        "requirements_submitted",
        "requirements_submitted_at",
        "updated_at",
    ]
    if user and getattr(user, "is_authenticated", False):
        user_primary_role = getattr(getattr(user, "staff_profile", None), "role", "registrar")
        profile.documents_review_released_by = user
        profile.last_touched_by = user
        profile.last_touched_at = now
        profile.last_touched_role = user_primary_role
        update_fields.extend(["documents_review_released_by", "last_touched_by", "last_touched_at", "last_touched_role"])

    if not profile.requirements_submitted:
        profile.requirements_submitted = True
        profile.requirements_submitted_at = now
    profile.save(update_fields=update_fields)
    notify_student_documents_released(profile)


def reset_document_reviews(profile: StudentEnrollmentProfile):
    """Call when student replaces a file so registrar must review again."""
    if not profile.pk:
        return
    profile.photo_registrar_status = REVIEW_PENDING
    profile.photo_rejection_reason = ""
    profile.documents_review_released = False
    profile.documents_review_released_at = None
    profile.documents.update(
        registrar_status=REVIEW_PENDING,
        rejection_reason="",
        reviewed_at=None,
    )
    profile.save(
        update_fields=[
            "photo_registrar_status",
            "photo_rejection_reason",
            "documents_review_released",
            "documents_review_released_at",
            "updated_at",
        ]
    )
