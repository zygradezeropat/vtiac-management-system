"""Cashier JSON API."""

import json
import re

from django.contrib.auth.decorators import login_required
from django.core.cache import cache
from django.core.exceptions import PermissionDenied
from django.http import HttpResponse, JsonResponse
from django.views.decorators.http import require_GET, require_http_methods

from backend.accounts.services import require_portal_access

from .payment_record import record_cashier_payment
from .services import CASHIER_ROLE
from .student_search import (
    calculate_receivables_aging_summary,
    get_student_fees,
    list_students_for_cashier,
    search_students,
)
from .report_export import build_report_workbook
from .transactions import dashboard_stats, list_transactions, reports_summary, _parse_date_param

CONTROL_NUMBER_CACHE_KEY = "cashier_control_number_seq"


def _format_control_number(seq: int) -> str:
    return f"CN-{seq:04d}"


def _parse_control_seq(value: str) -> int:
    match = re.match(r"^CN-(\d+)$", (value or "").strip(), re.IGNORECASE)
    return int(match.group(1)) if match else 0


def _max_control_sequence_from_db() -> int:
    from .models import CashierPayment

    max_seq = 0
    for control_number in CashierPayment.objects.values_list("control_number", flat=True):
        max_seq = max(max_seq, _parse_control_seq(control_number))
    return max_seq


def _ensure_control_cache_floor() -> None:
    floor = _max_control_sequence_from_db()
    current = cache.get(CONTROL_NUMBER_CACHE_KEY)
    if current is None or int(current) < floor:
        cache.set(CONTROL_NUMBER_CACHE_KEY, floor, timeout=None)


def _next_control_sequence() -> int:
    """Atomically reserve the next control number sequence (shared across cashiers)."""
    _ensure_control_cache_floor()
    try:
        return cache.incr(CONTROL_NUMBER_CACHE_KEY)
    except ValueError:
        next_seq = _max_control_sequence_from_db() + 1
        cache.set(CONTROL_NUMBER_CACHE_KEY, next_seq, timeout=None)
        return next_seq


@login_required(login_url="/")
@require_GET
def students_search(request):
    denied = require_portal_access(request, CASHIER_ROLE)
    if denied:
        return denied

    query = request.GET.get("q", "")
    students = search_students(query)
    primary_role = getattr(getattr(request.user, "staff_profile", None), "role", "")
    return JsonResponse({"students": students, "currentUserPrimaryRole": primary_role})


@login_required(login_url="/")
@require_GET
def students_list(request):
    denied = require_portal_access(request, CASHIER_ROLE)
    if denied:
        return denied

    students = list_students_for_cashier()
    aging = calculate_receivables_aging_summary(students)
    primary_role = getattr(getattr(request.user, "staff_profile", None), "role", "")
    return JsonResponse({
        "students": students,
        "aging": aging,
        "summary": aging,
        "currentUserPrimaryRole": primary_role,
    })


@login_required(login_url="/")
@require_GET
def receivables_aging(request):
    denied = require_portal_access(request, CASHIER_ROLE)
    if denied:
        return denied

    students = list_students_for_cashier()
    aging = calculate_receivables_aging_summary(students)
    return JsonResponse({"aging": aging, "students": students})


@login_required(login_url="/")
@require_GET
def student_fees(request):
    denied = require_portal_access(request, CASHIER_ROLE)
    if denied:
        return denied

    registration_id = request.GET.get("registration_id", "")
    payload = get_student_fees(registration_id)
    if not payload:
        return JsonResponse({"error": "Student not found."}, status=404)
    return JsonResponse(payload)


@login_required(login_url="/")
@require_http_methods(["POST"])
def send_payment_notice(request):
    denied = require_portal_access(request, CASHIER_ROLE)
    if denied:
        return denied

    registration_id = request.POST.get("registration_id") or request.POST.get("registrationId")
    profile_id = request.POST.get("profile_id") or request.POST.get("studentId")

    from backend.student.enrollment_notifications import send_payment_notice_email
    from backend.student.models import StudentEnrollmentProfile, StudentRegistration

    profile = None
    if profile_id:
        try:
            profile = StudentEnrollmentProfile.objects.select_related("registration", "user").get(pk=int(profile_id))
        except (StudentEnrollmentProfile.DoesNotExist, ValueError):
            profile = None

    if not profile and registration_id:
        try:
            reg = StudentRegistration.objects.get(pk=registration_id)
            from backend.registrar.pending_enrollment import _profile_for_registration
            profile = _profile_for_registration(reg)
        except (StudentRegistration.DoesNotExist, ValueError):
            profile = None

    if not profile:
        return JsonResponse({"error": "Student profile not found."}, status=404)

    recipient = profile.email or (profile.user.email if profile.user else "")
    if not recipient and hasattr(profile, "registration") and profile.registration:
        recipient = profile.registration.email

    sent, email_error = send_payment_notice_email(profile)
    if sent:
        return JsonResponse({
            "success": True,
            "email_sent": True,
            "message": f"Payment notice sent to {recipient or 'student'}.",
            "recipient": recipient,
        })
    return JsonResponse({
        "success": False,
        "email_sent": False,
        "error": email_error or "Server busy — email could not be sent.",
        "recipient": recipient,
    }, status=503)


@login_required(login_url="/")
@require_GET
def fee_schedule(request):
    denied = require_portal_access(request, CASHIER_ROLE)
    if denied:
        return denied

    return JsonResponse({"paymentList": payment_list_display()})


@login_required(login_url="/")
@require_GET
def payments_list(request):
    denied = require_portal_access(request, CASHIER_ROLE)
    if denied:
        return denied

    return JsonResponse({"transactions": list_transactions()})


def _can_access_cashier_reports(request):
    if not request.user.is_authenticated:
        return False
    portal_role = (request.session.get("portal_role") or "").lower()
    staff_role = (getattr(getattr(request.user, "staff_profile", None), "role", None) or "").lower()
    if portal_role in (CASHIER_ROLE, "admin") or staff_role in (CASHIER_ROLE, "admin") or request.user.is_superuser:
        return True
    return False


@login_required(login_url="/")
@require_GET
def reports_data(request):
    if not _can_access_cashier_reports(request):
        denied = require_portal_access(request, CASHIER_ROLE)
        if denied:
            return denied

    return JsonResponse(
        reports_summary(
            start_date=request.GET.get("start_date"),
            end_date=request.GET.get("end_date"),
        )
    )


@login_required(login_url="/")
@require_GET
def reports_export(request):
    if not _can_access_cashier_reports(request):
        denied = require_portal_access(request, CASHIER_ROLE)
        if denied:
            return denied

    report_type = request.GET.get("type", "").strip().lower()
    day = _parse_date_param(request.GET.get("date"))
    start_date = _parse_date_param(request.GET.get("start_date"))
    end_date = _parse_date_param(request.GET.get("end_date"))
    year_param = request.GET.get("year", "").strip()
    month_param = request.GET.get("month", "").strip()

    year = int(year_param) if year_param.isdigit() else None
    month = int(month_param) if month_param.isdigit() else None

    if month_param and "-" in month_param:
        try:
            parts = month_param.split("-", 1)
            year = int(parts[0])
            month = int(parts[1])
        except (ValueError, IndexError):
            return JsonResponse({"error": "Invalid month format. Use YYYY-MM."}, status=400)

    try:
        buffer, filename = build_report_workbook(
            report_type,
            day=day,
            year=year,
            month=month,
            start_date=start_date,
            end_date=end_date,
        )
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)

    response = HttpResponse(
        buffer.getvalue(),
        content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )
    response["Content-Disposition"] = f'attachment; filename="{filename}"'
    return response


@login_required(login_url="/")
@require_GET
def dashboard_data(request):
    denied = require_portal_access(request, CASHIER_ROLE)
    if denied:
        return denied

    return JsonResponse(
        dashboard_stats(
            start_date=request.GET.get("start_date"),
            end_date=request.GET.get("end_date"),
        )
    )


@login_required(login_url="/")
@require_http_methods(["POST"])
def record_payment(request):
    denied = require_portal_access(request, CASHIER_ROLE)
    if denied:
        return denied

    try:
        payload = json.loads(request.body.decode("utf-8") or "{}")
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON body."}, status=400)

    try:
        result = record_cashier_payment(user=request.user, payload=payload)
        return JsonResponse({"ok": True, "payment": result})
    except PermissionDenied as exc:
        return JsonResponse({"error": str(exc)}, status=403)
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)


@login_required(login_url="/")
@require_GET
def next_control_number(request):
    denied = require_portal_access(request, CASHIER_ROLE)
    if denied:
        return denied

    seq = _next_control_sequence()
    return JsonResponse({"controlNumber": _format_control_number(seq)})
