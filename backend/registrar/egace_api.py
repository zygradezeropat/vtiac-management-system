"""Registrar API — manual E.G.A.C.E employment and certificate milestones."""

from __future__ import annotations

import json
import uuid

from django.conf import settings
from django.contrib.auth.decorators import login_required
from django.contrib.auth.models import User
from django.core.mail import send_mail
from django.http import JsonResponse
from django.views.decorators.http import require_POST

from backend.accounts.services import require_portal_access
from backend.core.models import PortalNotification
from backend.core.notification_service import create_notification
from backend.registrar.models import RegistrarScheduleTemplate
from backend.student.models import StudentRegistration

from .services import REGISTRAR_ROLE


def _parse_bool(value) -> bool | None:
    if value is None:
        return None
    if isinstance(value, bool):
        return value
    text = str(value).strip().lower()
    if text in {"1", "true", "yes", "on"}:
        return True
    if text in {"0", "false", "no", "off"}:
        return False
    return None


def _find_registration(registration_id: str) -> StudentRegistration | None:
    """Lookup registration by UUID PK, integer PK, or reference ID (across any status)."""
    rid = (registration_id or "").strip()
    if not rid:
        return None

    # Try UUID primary key
    try:
        val = uuid.UUID(rid)
        reg = StudentRegistration.objects.filter(pk=val).first()
        if reg:
            return reg
    except (ValueError, AttributeError):
        pass

    # Try reference_id
    reg = StudentRegistration.objects.filter(reference_id__iexact=rid).first()
    if reg:
        return reg

    # Try integer primary key
    if rid.isdigit():
        try:
            reg = StudentRegistration.objects.filter(pk=int(rid)).first()
            if reg:
                return reg
        except Exception:
            pass

    return None


def _update_template_snapshot_fields(identifier: str, updates: dict) -> dict | None:
    """Update one or more fields in national assessment template snapshots and return matched student dict."""
    ident = (identifier or "").strip().lower()
    if not ident:
        return None

    matched_student = None
    templates = RegistrarScheduleTemplate.objects.filter(
        batch_kind=RegistrarScheduleTemplate.BatchKind.NATIONAL_ASSESSMENT
    )
    for t in templates:
        snapshot = list(t.students_snapshot or [])
        changed = False
        for s in snapshot:
            if not isinstance(s, dict):
                continue
            sid = str(
                s.get("registrationId")
                or s.get("registration_id")
                or s.get("id")
                or s.get("student_id")
                or ""
            ).strip().lower()
            ref = str(s.get("referenceId") or s.get("reference_id") or "").strip().lower()
            full_name = (
                s.get("fullName") or s.get("name") or s.get("studentName") or ""
            ).strip().lower()

            if (
                sid == ident
                or ref == ident
                or (ident.startswith("assessment-") and str(t.pk) in ident)
                or (ident in full_name and len(ident) > 3)
            ):
                for k, v in updates.items():
                    s[k] = v
                matched_student = dict(s)
                if not matched_student.get("course_name"):
                    matched_student["course_name"] = t.course_name
                changed = True

        if changed:
            t.students_snapshot = snapshot
            t.save(update_fields=["students_snapshot", "updated_at"])

    return matched_student


def _update_template_snapshot_candidate(
    identifier: str, field: str, value: bool
) -> bool:
    """Update milestone in national assessment template snapshots."""
    return _update_template_snapshot_fields(identifier, {field: value}) is not None


def _send_egace_result_notification(
    reg: StudentRegistration | None,
    *,
    outcome: str,
    student_name: str = "",
    program_name: str = "",
    fallback_email: str = "",
    source: str = "certificate",
) -> tuple[bool, str, str]:
    """Send portal notification and email for Passed/Certified or Failed (Not Yet Competent)."""
    recipient_email = (getattr(reg, "email", "") or fallback_email or "").strip()
    if not student_name and reg:
        student_name = f"{reg.first_name or ''} {reg.last_name or ''}".strip()
    student_name = student_name or "Candidate"

    if not program_name and reg:
        program_name = (reg.program or "").strip()
    program_name = program_name or "National Competency Assessment"

    student_user = getattr(reg, "user", None) if reg else None
    if not student_user and recipient_email:
        student_user = User.objects.filter(email__iexact=recipient_email).first()

    if outcome == "passed":
        portal_title = (
            "National Certificate Ready / Issued"
            if source == "certificate"
            else "Assessment Result: COMPETENT (PASSED)"
        )
        portal_message = (
            f"Congratulations! Your National Certificate for {program_name} has been marked as issued/ready."
            if source == "certificate"
            else f"Congratulations! Your assessment result for {program_name} is COMPETENT (PASSED)."
        )
        subject = f"VTIAC Official Assessment & Certificate Notice — {program_name} (PASSED)"
        msg_body = (
            f"Dear {student_name},\n\n"
            f"This is an official advisory from Valiant Technical Institute and Assessment Center, Inc. (VTIAC).\n\n"
            f"Program / Qualification: {program_name}\n"
            f"Result: COMPETENT (PASSED)\n"
        )
        if source == "certificate":
            msg_body += "Certificate Status: ISSUED / READY\n\n"
        else:
            msg_body += "\n"
        msg_body += (
            "Congratulations! You have passed your National Competency Assessment.\n"
            "You may view your status and request your official credentials through your VTIAC Portal under My Documents.\n\n"
            "Best regards,\nVTIAC Assessment & Certification Office"
        )
    else:
        portal_title = "Assessment Result: NOT YET COMPETENT"
        portal_message = (
            f"Your assessment result for {program_name} has been recorded as NOT YET COMPETENT. "
            "Please contact the Registrar's Office or your assessor for re-assessment schedules."
        )
        subject = f"VTIAC Official Assessment Notice — {program_name} (NOT YET COMPETENT)"
        msg_body = (
            f"Dear {student_name},\n\n"
            f"This is an official advisory from Valiant Technical Institute and Assessment Center, Inc. (VTIAC).\n\n"
            f"Program / Qualification: {program_name}\n"
            f"Result: NOT YET COMPETENT\n\n"
            "Your assessment rating has been evaluated as NOT YET COMPETENT.\n"
            "Please reach out to the Registrar's Office or your designated assessor for re-assessment details and schedules.\n\n"
            "Best regards,\nVTIAC Assessment & Certification Office"
        )

    if student_user:
        try:
            create_notification(
                student_user,
                category=PortalNotification.Category.GENERAL,
                title=portal_title,
                message=portal_message,
                link_url="/dashboard/student/documents/",
            )
        except Exception:
            pass

    if not recipient_email:
        return False, "", "No email address on file for this student."

    try:
        send_mail(
            subject=subject,
            message=msg_body,
            from_email=getattr(settings, "DEFAULT_FROM_EMAIL", "noreply@vtiac.online"),
            recipient_list=[recipient_email],
            fail_silently=False,
        )
        return True, recipient_email, ""
    except Exception:
        return False, recipient_email, "Server busy — email could not be sent."


@login_required(login_url="/")
@require_POST
def egace_set_employment(request):
    denied = require_portal_access(request, REGISTRAR_ROLE)
    if denied:
        return JsonResponse({"ok": False, "message": "Access denied."}, status=403)

    registration_id = (request.POST.get("registration_id") or "").strip()
    employment_raw = request.POST.get("employment")

    if request.content_type and "application/json" in request.content_type:
        try:
            body = json.loads(request.body.decode("utf-8") or "{}")
            registration_id = (body.get("registration_id") or registration_id).strip()
            if "employment" in body:
                employment_raw = body.get("employment")
        except json.JSONDecodeError:
            return JsonResponse({"ok": False, "message": "Invalid JSON."}, status=400)

    if not registration_id:
        return JsonResponse(
            {"ok": False, "message": "registration_id is required."},
            status=400,
        )

    employment = _parse_bool(employment_raw)
    if employment is None:
        return JsonResponse(
            {"ok": False, "message": "employment must be true or false."},
            status=400,
        )

    reg = _find_registration(registration_id)
    if reg:
        reg.egace_employment = employment
        reg.save(update_fields=["egace_employment"])
        _update_template_snapshot_candidate(str(reg.pk), "employment", employment)
        if reg.reference_id:
            _update_template_snapshot_candidate(reg.reference_id, "employment", employment)

        return JsonResponse(
            {
                "ok": True,
                "registration_id": str(reg.pk),
                "employment": reg.egace_employment,
                "message": "Employment status updated.",
            }
        )

    snapshot_updated = _update_template_snapshot_candidate(
        registration_id, "employment", employment
    )
    if snapshot_updated:
        return JsonResponse(
            {
                "ok": True,
                "registration_id": registration_id,
                "employment": employment,
                "message": "Employment status updated.",
            }
        )

    return JsonResponse(
        {"ok": False, "message": "Student record not found."},
        status=404,
    )


@login_required(login_url="/")
@require_POST
def egace_set_certificate(request):
    denied = require_portal_access(request, REGISTRAR_ROLE)
    if denied:
        return JsonResponse({"ok": False, "message": "Access denied."}, status=403)

    registration_id = (request.POST.get("registration_id") or "").strip()
    certificate_raw = request.POST.get("certificate")

    if request.content_type and "application/json" in request.content_type:
        try:
            body = json.loads(request.body.decode("utf-8") or "{}")
            registration_id = (body.get("registration_id") or registration_id).strip()
            if "certificate" in body:
                certificate_raw = body.get("certificate")
        except json.JSONDecodeError:
            return JsonResponse({"ok": False, "message": "Invalid JSON."}, status=400)

    if not registration_id:
        return JsonResponse(
            {"ok": False, "message": "registration_id is required."},
            status=400,
        )

    certificate = _parse_bool(certificate_raw)
    if certificate is None:
        return JsonResponse(
            {"ok": False, "message": "certificate must be true or false."},
            status=400,
        )

    reg = _find_registration(registration_id)
    if reg:
        reg.egace_certificate = certificate
        reg.save(update_fields=["egace_certificate"])
        _update_template_snapshot_candidate(str(reg.pk), "certificate", certificate)
        if reg.reference_id:
            _update_template_snapshot_candidate(reg.reference_id, "certificate", certificate)

        email_attempted = False
        email_sent = False
        recipient_email = (reg.email or "").strip()
        email_error = ""
        if certificate:
            email_attempted = True
            email_sent, recipient_email, email_error = _send_egace_result_notification(
                reg,
                outcome="passed",
                source="certificate",
            )

        return JsonResponse(
            {
                "ok": True,
                "registration_id": str(reg.pk),
                "certificate": reg.egace_certificate,
                "email_attempted": email_attempted,
                "email_sent": email_sent,
                "recipient_email": recipient_email,
                "email_error": email_error,
                "message": "Certificate status updated.",
            }
        )

    matched_snap = _update_template_snapshot_fields(
        registration_id, {"certificate": certificate}
    )
    if matched_snap is not None:
        email_attempted = False
        email_sent = False
        recipient_email = str(matched_snap.get("email") or "").strip()
        email_error = ""
        if certificate:
            email_attempted = True
            snap_name = (
                matched_snap.get("fullName")
                or matched_snap.get("name")
                or matched_snap.get("studentName")
                or ""
            )
            email_sent, recipient_email, email_error = _send_egace_result_notification(
                None,
                outcome="passed",
                student_name=snap_name,
                program_name=str(matched_snap.get("course_name") or ""),
                fallback_email=recipient_email,
                source="certificate",
            )

        return JsonResponse(
            {
                "ok": True,
                "registration_id": registration_id,
                "certificate": certificate,
                "email_attempted": email_attempted,
                "email_sent": email_sent,
                "recipient_email": recipient_email,
                "email_error": email_error,
                "message": "Certificate status updated.",
            }
        )

    return JsonResponse(
        {"ok": False, "message": "Student record not found."},
        status=404,
    )


@login_required(login_url="/")
@require_POST
def egace_set_assessment_result(request):
    """Set assessment result (Competent / Not Yet Competent / Pending) from E.G.A.C.E. and email candidate."""
    denied = require_portal_access(request, REGISTRAR_ROLE)
    if denied:
        return JsonResponse({"ok": False, "message": "Access denied."}, status=403)

    registration_id = (request.POST.get("registration_id") or "").strip()
    result_raw = (request.POST.get("result") or "").strip()

    if request.content_type and "application/json" in request.content_type:
        try:
            body = json.loads(request.body.decode("utf-8") or "{}")
            registration_id = (body.get("registration_id") or registration_id).strip()
            result_raw = (body.get("result") or result_raw).strip()
        except json.JSONDecodeError:
            return JsonResponse({"ok": False, "message": "Invalid JSON."}, status=400)

    if not registration_id:
        return JsonResponse(
            {"ok": False, "message": "registration_id is required."},
            status=400,
        )

    norm = result_raw.lower()
    if norm in {"competent", "passed", "pass", "yes", "true", "1"}:
        assessment_flag = True
        assessment_result = "Competent"
        competency_status = "Competent"
        outcome = "passed"
    elif norm in {"not yet competent", "not_yet_competent", "incompetent", "failed", "fail", "nyc", "no", "false", "0"}:
        assessment_flag = False
        assessment_result = "Not Yet Competent"
        competency_status = "Incompetent"
        outcome = "failed"
    elif norm in {"pending", "reset", "clear", ""}:
        assessment_flag = False
        assessment_result = ""
        competency_status = "Pending"
        outcome = ""
    else:
        return JsonResponse(
            {"ok": False, "message": "Invalid assessment result value."},
            status=400,
        )

    updates = {
        "assessment": assessment_flag,
        "assessment_result": assessment_result,
        "competencyStatus": competency_status,
        "competency_status_override": True,
    }

    reg = _find_registration(registration_id)
    matched_snap = None
    if reg:
        matched_snap = _update_template_snapshot_fields(str(reg.pk), updates)
        if not matched_snap and reg.reference_id:
            matched_snap = _update_template_snapshot_fields(reg.reference_id, updates)
        if not matched_snap:
            full_name = f"{reg.first_name or ''} {reg.last_name or ''}".strip()
            if full_name:
                matched_snap = _update_template_snapshot_fields(full_name, updates)
    else:
        matched_snap = _update_template_snapshot_fields(registration_id, updates)

    if not reg and matched_snap is None:
        return JsonResponse(
            {"ok": False, "message": "Student record not found."},
            status=404,
        )

    email_attempted = False
    email_sent = False
    recipient_email = (getattr(reg, "email", "") or (matched_snap or {}).get("email") or "").strip()
    email_error = ""

    if outcome in {"passed", "failed"}:
        email_attempted = True
        snap_name = (
            (matched_snap or {}).get("fullName")
            or (matched_snap or {}).get("name")
            or (matched_snap or {}).get("studentName")
            or ""
        )
        email_sent, recipient_email, email_error = _send_egace_result_notification(
            reg,
            outcome=outcome,
            student_name=snap_name,
            program_name=str((matched_snap or {}).get("course_name") or ""),
            fallback_email=recipient_email,
            source="assessment",
        )

    return JsonResponse(
        {
            "ok": True,
            "registration_id": str(reg.pk) if reg else registration_id,
            "assessment": assessment_flag,
            "assessmentResult": assessment_result,
            "email_attempted": email_attempted,
            "email_sent": email_sent,
            "recipient_email": recipient_email,
            "email_error": email_error,
            "message": f"Assessment result updated to {assessment_result or 'Pending'}.",
        }
    )


@login_required(login_url="/")
@require_POST
def egace_set_graduate(request):
    denied = require_portal_access(request, REGISTRAR_ROLE)
    if denied:
        return JsonResponse({"ok": False, "message": "Access denied."}, status=403)

    registration_id = (request.POST.get("registration_id") or "").strip()
    graduate_raw = request.POST.get("graduate")

    if request.content_type and "application/json" in request.content_type:
        try:
            body = json.loads(request.body.decode("utf-8") or "{}")
            registration_id = (body.get("registration_id") or registration_id).strip()
            if "graduate" in body:
                graduate_raw = body.get("graduate")
        except json.JSONDecodeError:
            return JsonResponse({"ok": False, "message": "Invalid JSON."}, status=400)

    if not registration_id:
        return JsonResponse(
            {"ok": False, "message": "registration_id is required."},
            status=400,
        )

    graduate = _parse_bool(graduate_raw)
    if graduate is None:
        return JsonResponse(
            {"ok": False, "message": "graduate must be true or false."},
            status=400,
        )

    reg = _find_registration(registration_id)
    if reg:
        reg.is_graduated = graduate
        if graduate and not reg.graduated_at:
            from django.utils import timezone

            reg.graduated_at = timezone.now()
        elif not graduate:
            reg.graduated_at = None
        reg.save(update_fields=["is_graduated", "graduated_at"])
        _update_template_snapshot_candidate(str(reg.pk), "graduate", graduate)
        if reg.reference_id:
            _update_template_snapshot_candidate(reg.reference_id, "graduate", graduate)

        return JsonResponse(
            {
                "ok": True,
                "registration_id": str(reg.pk),
                "graduate": reg.is_graduated,
                "message": "Graduate status updated.",
            }
        )

    snapshot_updated = _update_template_snapshot_candidate(
        registration_id, "graduate", graduate
    )
    if snapshot_updated:
        return JsonResponse(
            {
                "ok": True,
                "registration_id": registration_id,
                "graduate": graduate,
                "message": "Graduate status updated.",
            }
        )

    return JsonResponse(
        {"ok": False, "message": "Student record not found."},
        status=404,
    )
