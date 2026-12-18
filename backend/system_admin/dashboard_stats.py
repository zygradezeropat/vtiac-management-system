"""Admin dashboard aggregates — NC program cards, EGACE summary, pending counts."""

from collections import defaultdict
from datetime import date

from django.utils import timezone
from django.utils.dateparse import parse_date

from backend.cashier.balance import fee_balance_for_profile
from backend.cashier.fees import resolve_program
from backend.registrar.models import RegistrarScheduleTemplate
from backend.registrar.pending_enrollment import (
    _profile_for_registration,
    _program_for_profile,
    pending_enrollment_count,
)
from backend.student.document_review import (
    all_reviewable_documents_approved,
    reviewable_document_keys,
)
from backend.student.models import StudentEnrollmentProfile, StudentRegistration
from backend.system_admin.program_config import enrollment_program_options
from backend.trainer.egace_records import egace_rows_for_registrar


def _nc_level(program_name: str) -> str:
    name = program_name or ""
    if " NC III" in name:
        return "nc3"
    if " NC II" in name:
        return "nc2"
    if " NC I" in name:
        return "nc1"
    return "other"


def _empty_metrics() -> dict:
    return {
        "enrolled": 0,
        "graduated": 0,
        "assessed": 0,
        "certified": 0,
        "employed": 0,
    }


def _coerce_date(value) -> date | None:
    if value is None or value == "":
        return None
    if isinstance(value, date):
        return value
    return parse_date(str(value).strip()[:10])


def _in_date_range(dt, start_date: date | None, end_date: date | None) -> bool:
    if not dt:
        return False
    day = dt.date() if hasattr(dt, "date") else dt
    if start_date and day < start_date:
        return False
    if end_date and day > end_date:
        return False
    return True


def _enrolled_by_program(
    start_date: date | None = None,
    end_date: date | None = None,
) -> dict[str, int]:
    counts: dict[str, int] = defaultdict(int)
    approved_regs = StudentRegistration.objects.filter(
        status=StudentRegistration.Status.APPROVED,
    ).select_related("user")

    for reg in approved_regs:
        profile = _profile_for_registration(reg)
        dt = (
            timezone.localtime(profile.updated_at)
            if profile and profile.updated_at
            else (timezone.localtime(reg.created_at) if reg.created_at else None)
        )
        if (start_date or end_date) and not _in_date_range(dt, start_date, end_date):
            continue
        program = resolve_program(_program_for_profile(profile, reg) or reg.selected_program or "")
        if program:
            counts[program] += 1
    return counts


def _egace_metrics_by_course() -> dict[str, dict]:
    """Aggregate trainer EGACE records by canonical course name."""
    by_course: dict[str, dict] = defaultdict(_empty_metrics)

    for record in egace_rows_for_registrar():
        course = resolve_program(record.get("course") or "") or (record.get("course") or "Unspecified")
        metrics = by_course[course]
        if record.get("enrolled"):
            metrics["enrolled"] += 1
        if record.get("graduate"):
            metrics["graduated"] += 1
        if record.get("assessment"):
            metrics["assessed"] += 1
        if record.get("certificate"):
            metrics["certified"] += 1
        if record.get("employment"):
            metrics["employed"] += 1

    return by_course


def _program_cards_payload(
    start_date: date | None = None,
    end_date: date | None = None,
) -> list[dict]:
    enrolled_counts = _enrolled_by_program(start_date=start_date, end_date=end_date)
    egace_by_course = _egace_metrics_by_course()
    cards = []

    for program in enrollment_program_options():
        egace = egace_by_course.get(program, _empty_metrics())
        cards.append(
            {
                "name": program,
                "ncLevel": _nc_level(program),
                "enrolled": enrolled_counts.get(program, 0),
                "graduated": egace["graduated"],
                "assessed": egace["assessed"],
                "certified": egace["certified"],
                "employed": egace["employed"],
            }
        )
    return cards


def _egace_summary_payload() -> list[dict]:
    by_course = _egace_metrics_by_course()
    rows = []

    for program in enrollment_program_options():
        metrics = by_course.get(program, _empty_metrics())
        if metrics["enrolled"] == 0 and program not in by_course:
            continue
        rows.append({"course": program, **metrics})

    extra_courses = sorted(set(by_course.keys()) - set(enrollment_program_options()))
    for course in extra_courses:
        rows.append({"course": course, **by_course[course]})

    return rows


def _pct_of_enrolled(count: int, enrolled: int) -> int:
    if enrolled <= 0:
        return 0
    return round(count * 100 / enrolled)


def _metrics_with_percentages(metrics: dict) -> dict:
    enrolled = metrics["enrolled"]
    return {
        "enrolled": {"actual": enrolled, "percent": 100 if enrolled else 0},
        "graduated": {
            "actual": metrics["graduated"],
            "percent": _pct_of_enrolled(metrics["graduated"], enrolled),
        },
        "assessed": {
            "actual": metrics["assessed"],
            "percent": _pct_of_enrolled(metrics["assessed"], enrolled),
        },
        "certified": {
            "actual": metrics["certified"],
            "percent": _pct_of_enrolled(metrics["certified"], enrolled),
        },
        "employed": {
            "actual": metrics["employed"],
            "percent": _pct_of_enrolled(metrics["employed"], enrolled),
        },
    }


def _batch_display_label(batch_key: str, index: int) -> str:
    text = (batch_key or "").strip()
    if not text or text.lower() == "unassigned":
        return f"BATCH {index + 1}"
    upper = text.upper()
    if upper.startswith("BATCH"):
        return upper
    return f"BATCH {text}" if text.isdigit() else upper


def _egace_batch_report_payload() -> dict:
    """Per-qualification batch rows with Actual / % columns (admin EGACE summary)."""
    rows = egace_rows_for_registrar()
    by_course_batches: dict[str, dict[str, dict]] = defaultdict(
        lambda: defaultdict(_empty_metrics)
    )

    for record in rows:
        course = resolve_program(record.get("course") or "") or (
            record.get("course") or ""
        )
        if not course or course == "—":
            continue
        batch_key = (record.get("batchLabel") or "Unassigned").strip() or "Unassigned"
        metrics = by_course_batches[course][batch_key]
        if record.get("enrolled"):
            metrics["enrolled"] += 1
        if record.get("graduate"):
            metrics["graduated"] += 1
        if record.get("assessment"):
            metrics["assessed"] += 1
        if record.get("certificate"):
            metrics["certified"] += 1
        if record.get("employment"):
            metrics["employed"] += 1

    courses = sorted(by_course_batches.keys(), key=str.lower)
    reports: dict[str, dict] = {}

    for course in courses:
        batches_raw = by_course_batches[course]
        batch_rows = []
        total = _empty_metrics()

        for index, (batch_key, metrics) in enumerate(
            sorted(batches_raw.items(), key=lambda item: item[0].lower())
        ):
            for key in total:
                total[key] += metrics[key]
            batch_rows.append(
                {
                    "label": _batch_display_label(batch_key, index),
                    "isTotal": False,
                    **_metrics_with_percentages(metrics),
                }
            )

        reports[course] = {
            "qualification": course,
            "batches": batch_rows,
            "total": {
                "label": "TOTAL",
                "isTotal": True,
                **_metrics_with_percentages(total),
            },
        }

    default_course = ""
    for course in courses:
        if reports[course]["total"]["enrolled"]["actual"] > 0:
            default_course = course
            break
    if not default_course and courses:
        default_course = courses[0]

    return {
        "courses": courses,
        "defaultCourse": default_course,
        "reports": reports,
    }


def outstanding_balance_count() -> int:
    count = 0
    approved_regs = StudentRegistration.objects.filter(
        status=StudentRegistration.Status.APPROVED,
    ).select_related("user")

    for reg in approved_regs:
        profile = _profile_for_registration(reg)
        program = _program_for_profile(profile, reg)
        balance = fee_balance_for_profile(profile, program)
        if balance["hasBalanceDue"] and balance["totalAssessed"] > 0:
            count += 1
    return count


def pending_document_review_count() -> int:
    count = 0
    profiles = StudentEnrollmentProfile.objects.filter(
        requirements_submitted=True,
        documents_review_released=False,
    ).prefetch_related("documents")

    for profile in profiles:
        if not reviewable_document_keys(profile):
            continue
        if not all_reviewable_documents_approved(profile):
            count += 1
    return count


def unfinalized_batch_count() -> int:
    return RegistrarScheduleTemplate.objects.filter(
        status=RegistrarScheduleTemplate.Status.DRAFT,
    ).count()


def pending_counts_payload() -> list[dict]:
    items = [
        {
            "key": "enrollments",
            "label": "Enrollment approvals",
            "count": pending_enrollment_count(),
            "icon": "bi-person-plus-fill",
        },
        {
            "key": "balances",
            "label": "Outstanding balances",
            "count": outstanding_balance_count(),
            "icon": "bi-cash-stack",
        },
        {
            "key": "documents",
            "label": "Document reviews",
            "count": pending_document_review_count(),
            "icon": "bi-file-earmark-text-fill",
        },
        {
            "key": "batches",
            "label": "Unfinalized batches",
            "count": unfinalized_batch_count(),
            "icon": "bi-calendar-week-fill",
        },
    ]
    return items


def _admin_accounts_by_role_payload() -> list[dict]:
    from django.contrib.auth import get_user_model
    from django.db.models import Q
    from backend.student.models import CandidateProfile, StudentProfile

    User = get_user_model()
    students_count = StudentProfile.objects.filter(user__is_active=True).count()
    candidates_count = CandidateProfile.objects.filter(user__is_active=True).count()
    trainers_count = User.objects.filter(is_active=True, staff_profile__role="trainer").count()
    registrars_count = User.objects.filter(is_active=True, staff_profile__role="registrar").count()
    cashiers_count = User.objects.filter(is_active=True, staff_profile__role="cashier").count()
    admins_count = (
        User.objects.filter(is_active=True)
        .filter(Q(staff_profile__role="admin") | Q(is_superuser=True))
        .distinct()
        .count()
    )
    return [
        {"month": "Students", "value": students_count},
        {"month": "Candidates", "value": candidates_count},
        {"month": "Trainers", "value": trainers_count},
        {"month": "Registrars", "value": registrars_count},
        {"month": "Cashiers", "value": cashiers_count},
        {"month": "Admins", "value": admins_count},
    ]


def admin_dashboard_stats(
    start_date: str | date | None = None,
    end_date: str | date | None = None,
) -> dict:
    start_d = _coerce_date(start_date)
    end_d = _coerce_date(end_date)
    pending = pending_counts_payload()
    queue_colors = ("#00a859", "#f59e0b", "#2d5bff", "#8b5cf6")
    pie_queue = [
        {
            "label": item.get("label", "Pending"),
            "value": int(item.get("count") or 0),
            "color": queue_colors[idx % len(queue_colors)],
        }
        for idx, item in enumerate(pending)
        if int(item.get("count") or 0) > 0
    ]
    return {
        "pendingCounts": pending,
        "programs": _program_cards_payload(start_date=start_d, end_date=end_d),
        "egaceSummary": _egace_summary_payload(),
        "egaceBatchReport": _egace_batch_report_payload(),
        "accountsByRole": _admin_accounts_by_role_payload(),
        "piePortalQueue": pie_queue,
        "filterStart": start_d.isoformat() if start_d else "",
        "filterEnd": end_d.isoformat() if end_d else "",
    }
