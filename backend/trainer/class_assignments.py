"""Finalized registrar batches assigned to the logged-in trainer."""

from __future__ import annotations

from datetime import date, datetime
from typing import Optional
from django.utils import timezone

from django.db.models import Q

from backend.registrar.batch_schedule_sync import (
    _schedule_display,
    _template_option_label,
    profiles_for_finalized_course,
)
from backend.registrar.models import RegistrarScheduleTemplate
from backend.student.models import StudentRegistration
from backend.trainer.models import TrainerAccountRequest


def _trainer_display_name(req: TrainerAccountRequest) -> str:
    parts = [req.first_name, req.middle_name, req.last_name]
    return " ".join(p for p in parts if p).strip()


def trainer_account_request_for_user(user):
    if not user or not getattr(user, "is_authenticated", False):
        return None
    email = (getattr(user, "email", None) or "").strip()
    if not email:
        return None
    return TrainerAccountRequest.objects.filter(
        email__iexact=email,
        status=TrainerAccountRequest.Status.APPROVED,
    ).first()


def _trainer_name_for_lookup(
    trainer_req: Optional[TrainerAccountRequest], user=None
) -> str:
    if trainer_req:
        name = _trainer_display_name(trainer_req)
        if name:
            return name
    if user and getattr(user, "is_authenticated", False):
        return (user.get_full_name() or "").strip()
    return ""

def get_batch_display_status(template: RegistrarScheduleTemplate) -> str:
    """
    Determine the trainer-facing status of a finalized batch
    based on its scheduled start and end dates.
    """
    if template.status == RegistrarScheduleTemplate.Status.DRAFT:
        return "draft"

    today = timezone.localdate()

    start_date = template.available_from
    end_date = template.available_until

    # If there is no start date, treat it as active once finalized.
    if not start_date:
        if end_date and today > end_date:
            return "completed"
        return "active"

    # Batch has not started yet.
    if today < start_date:
        return "upcoming"

    # Batch is currently within its scheduled period.
    if not end_date or today <= end_date:
        return "active"

    # Batch end date has passed.
    return "completed"


def finalized_batches_for_trainer(
    trainer_req: Optional[TrainerAccountRequest], *, user=None
):
    qs = RegistrarScheduleTemplate.objects.filter(
        status__in=[
            RegistrarScheduleTemplate.Status.ACTIVE,
            RegistrarScheduleTemplate.Status.COMPLETED,
        ],
    )
    if trainer_req:
        name = _trainer_name_for_lookup(trainer_req, user)
        if name:
            qs = qs.filter(
                Q(trainer_request=trainer_req) | Q(trainer_name__iexact=name)
            )
        else:
            qs = qs.filter(trainer_request=trainer_req)
    else:
        name = _trainer_name_for_lookup(None, user)
        if not name:
            return qs.none()
        qs = qs.filter(trainer_name__iexact=name)
    return qs.order_by("-finalized_at", "-updated_at")


def _format_date(value) -> str:
    if not value:
        return ""
    if hasattr(value, "strftime"):
        return value.strftime("%b %d, %Y")
    return str(value)


def _batch_student_count(template: RegistrarScheduleTemplate) -> int:
    if isinstance(template.students_snapshot, list) and template.students_snapshot:
        return len(template.students_snapshot)
    return profiles_for_finalized_course(template.course_name).count()


def _format_trainer_batch_label(raw_label: str) -> str:
    label = (raw_label or "").strip()
    if not label:
        return "Batch 1"
    if "·" in label:
        parts = [p.strip() for p in label.split("·", 1)]
        first = parts[0]
        second = parts[1]
        if first.upper().startswith("AY "):
            year_part = first[3:].strip().replace("–", "-")
            return f"{second} - {year_part}" if year_part else second
    if label.upper().startswith("AY "):
        return label[3:].strip().replace("–", "-")
    return label


def batch_to_dashboard_dict(template: RegistrarScheduleTemplate) -> dict:
    days = template.days if isinstance(template.days, list) else []
    day_display = _schedule_display(days, template.schedule_type)
    time_display = ""
    if template.time_from and template.time_to:
        time_display = f"{template.time_from} – {template.time_to}"
    schedule_display = f"{day_display} · {time_display}" if time_display else day_display
    students_list = _students_for_batch(template)
    return {
        "id": template.pk,
        "course_name": template.course_name,
        "batch_label": _format_trainer_batch_label(template.batch_label),
        "name": template.name or "",
        "label": _template_option_label(template),
        "day_display": day_display,
        "time_from": template.time_from,
        "time_to": template.time_to,
        "daily_hours": float(template.daily_hours or 0),
        "schedule_display": schedule_display,
        "start_date_display": _format_date(template.available_from),
        "end_date_display": _format_date(template.available_until),
        "assessment_at_display": _format_date(template.assessment_at.date() if template.assessment_at else None),
        "assessment_time_display": template.assessment_at.strftime("%I:%M %p") if template.assessment_at else "",
        "trainer_name": template.trainer_name or "Assigned Trainer",
        "examiner_name": template.examiner_name or "TESDA Accredited Assessor",
        "student_count": len(students_list) or _batch_student_count(template),
        "students": students_list,
        "finalized_at_display": _format_date(
            template.finalized_at.date() if template.finalized_at else None
        ),
        "has_conflict": False,
        "conflict_count": 0,
        "status": template.status,
        "display_status": get_batch_display_status(template),
    }


def _effective_days(template: RegistrarScheduleTemplate) -> set[str]:
    schedule_type = (template.schedule_type or "").strip().lower()
    if schedule_type == "weekdays":
        return {"mon", "tue", "wed", "thu", "fri"}
    if schedule_type == "weekends":
        return {"sat", "sun"}
    days = template.days if isinstance(template.days, list) else []
    return {str(day).strip().lower() for day in days if str(day).strip()}


def _parse_time(value: str):
    raw = (value or "").strip()
    if not raw:
        return None
    for fmt in ("%H:%M", "%I:%M %p", "%I:%M%p"):
        try:
            return datetime.strptime(raw, fmt).time()
        except ValueError:
            continue
    return None


def _date_overlap(
    start_a: date | None, end_a: date | None, start_b: date | None, end_b: date | None
) -> bool:
    # Treat open-ended ranges as potentially overlapping.
    if not start_a or not end_a or not start_b or not end_b:
        return True
    return start_a <= end_b and start_b <= end_a


def _time_overlap(template_a: RegistrarScheduleTemplate, template_b: RegistrarScheduleTemplate) -> bool:
    start_a = _parse_time(template_a.time_from)
    end_a = _parse_time(template_a.time_to)
    start_b = _parse_time(template_b.time_from)
    end_b = _parse_time(template_b.time_to)
    # If a time cannot be parsed, assume overlap to avoid missing conflicts.
    if not start_a or not end_a or not start_b or not end_b:
        return True
    return start_a < end_b and start_b < end_a


def _templates_conflict(
    template_a: RegistrarScheduleTemplate, template_b: RegistrarScheduleTemplate
) -> bool:
    if not _date_overlap(
        template_a.available_from,
        template_a.available_until,
        template_b.available_from,
        template_b.available_until,
    ):
        return False
    if not (_effective_days(template_a) & _effective_days(template_b)):
        return False
    return _time_overlap(template_a, template_b)


def _conflict_map_for_batches(
    batches: list[RegistrarScheduleTemplate],
) -> dict[int, set[int]]:
    conflicts: dict[int, set[int]] = {}
    for i, current in enumerate(batches):
        for other in batches[i + 1 :]:
            if not _templates_conflict(current, other):
                continue
            conflicts.setdefault(current.pk, set()).add(other.pk)
            conflicts.setdefault(other.pk, set()).add(current.pk)
    return conflicts


def _assigned_students_from_batches(batches: list[RegistrarScheduleTemplate]) -> list[dict]:
    seen: set[tuple] = set()
    rows: list[dict] = []

    for template in batches:
        schedule_display = batch_to_dashboard_dict(template)["schedule_display"]
        for entry in _students_for_batch(template):
            key = _student_dedupe_key(entry, template.course_name)
            if key in seen:
                continue
            seen.add(key)
            rows.append(_student_row(entry, template, schedule_display))

    rows.sort(key=lambda r: (r["name"].split()[-1].lower(), r["name"].lower()))
    return rows


def _student_filter_options(students: list[dict]) -> dict:
    programs = sorted({s["program"] for s in students if s.get("program")})
    batches = sorted({s["batch_label"] for s in students if s.get("batch_label")})
    schedules = sorted({s["schedule"] for s in students if s.get("schedule")})
    return {
        "student_filter_programs": programs,
        "student_filter_batches": batches,
        "student_filter_schedules": schedules,
    }


def trainer_class_schedule_context(user, start_date=None, end_date=None) -> dict:
    """Shared batch + student data for dashboard and My Students."""
    trainer_req = trainer_account_request_for_user(user)
    raw_batches = list(
        finalized_batches_for_trainer(
            trainer_req,
            user=user,
        )
    )

    from django.utils.dateparse import parse_date
    start_d = parse_date(str(start_date).strip()[:10]) if start_date else None
    end_d = parse_date(str(end_date).strip()[:10]) if end_date else None

    if start_d or end_d:
        filtered = []
        for b in raw_batches:
            if start_d and b.end_date and b.end_date < start_d:
                continue
            if end_d and b.start_date and b.start_date > end_d:
                continue
            filtered.append(b)
        batches = filtered
    else:
        batches = raw_batches

    batch_cards = [
        batch_to_dashboard_dict(batch)
        for batch in batches
    ]

    conflicts = _conflict_map_for_batches(batches)

    for card in batch_cards:
        linked = conflicts.get(card["id"], set())
        card["has_conflict"] = bool(linked)
        card["conflict_count"] = len(linked)

    active_batches = [
        batch
        for batch in batch_cards
        if batch["display_status"] == "active"
    ]

    upcoming_batches = [
        batch
        for batch in batch_cards
        if batch["display_status"] == "upcoming"
    ]

    completed_batches = [
        batch
        for batch in batch_cards
        if batch["display_status"] == "completed"
    ]

    students = _assigned_students_from_batches(batches)

    total_students = (
        len(students)
        or sum(
            card["student_count"]
            for card in batch_cards
        )
    )

    return {
        "has_assigned_classes": bool(batch_cards),
        "assigned_batches": batch_cards,
        "active_batches": active_batches,
        "upcoming_batches": upcoming_batches,
        "completed_batches": completed_batches,
        "active_batch_count": len(active_batches),
        "upcoming_batch_count": len(upcoming_batches),
        "completed_batch_count": len(completed_batches),
        "assigned_class_count": len(batch_cards),
        "total_assigned_students": total_students,
        "assigned_students": students,
        "has_assigned_students": bool(students),
        **_student_filter_options(students),
    }


def _students_for_batch(template: RegistrarScheduleTemplate) -> list[dict]:
    if isinstance(template.students_snapshot, list) and template.students_snapshot:
        return template.students_snapshot
    return [
        {
            "firstName": row.first_name,
            "lastName": row.last_name,
            "program": row.selected_program,
        }
        for row in StudentRegistration.objects.filter(
            status=StudentRegistration.Status.APPROVED,
            selected_program=template.course_name,
        ).order_by("last_name", "first_name", "id")
    ]


def _student_initials(name: str) -> str:
    parts = [p for p in name.split() if p]
    if len(parts) >= 2:
        return f"{parts[0][0]}{parts[-1][0]}".upper()
    return name[:2].upper() if name else "?"


def _student_dedupe_key(entry: dict, program: str) -> tuple:
    first = (entry.get("firstName") or entry.get("first_name") or "").strip().lower()
    last = (entry.get("lastName") or entry.get("last_name") or "").strip().lower()
    prog = (entry.get("program") or program or "").strip().lower()
    return last, first, prog


def _registration_for_student(first: str, last: str, program: str):
    if not first or not last:
        return None
    return (
        StudentRegistration.objects.filter(
            status=StudentRegistration.Status.APPROVED,
            selected_program=program,
            first_name__iexact=first,
            last_name__iexact=last,
        )
        .order_by("-created_at")
        .first()
    )


def _student_row(entry: dict, template: RegistrarScheduleTemplate, schedule_display: str) -> dict:
    first = (entry.get("firstName") or entry.get("first_name") or "").strip()
    last = (entry.get("lastName") or entry.get("last_name") or "").strip()
    middle = (entry.get("middleName") or entry.get("middle_name") or "").strip()
    program = (entry.get("program") or template.course_name or "").strip()
    name = " ".join(p for p in (first, middle, last) if p).strip() or "—"
    registration = _registration_for_student(first, last, program)
    if registration and not middle:
        middle = (registration.middle_name or "").strip()
    return {
        "name": name,
        "first_name": first,
        "middle_name": middle,
        "last_name": last,
        "initials": _student_initials(name),
        "program": program,
        "schedule": schedule_display,
        "batch_label": _format_trainer_batch_label(template.batch_label),
        "batch_id": str(template.pk),
        "reference_id": registration.reference_id if registration else "",
        "enrolled_date": registration.created_at.strftime("%Y-%m-%d") if registration and registration.created_at else (template.available_from.strftime("%Y-%m-%d") if template.available_from else ""),
        "search_text": f"{name} {program} {schedule_display}".lower(),
    }


def trainer_assigned_students(user) -> list[dict]:
    """Students in finalized batches assigned to this trainer."""
    return trainer_class_schedule_context(user)["assigned_students"]


def assigned_students_by_batch(user, start_date=None, end_date=None) -> tuple[list[dict], list[dict]]:
    """Per-batch student roster (no cross-batch dedupe) for record sheets."""
    trainer_req = trainer_account_request_for_user(user)
    raw_batches = list(finalized_batches_for_trainer(trainer_req, user=user))

    from django.utils.dateparse import parse_date
    start_d = parse_date(str(start_date).strip()[:10]) if start_date else None
    end_d = parse_date(str(end_date).strip()[:10]) if end_date else None

    if start_d or end_d:
        filtered = []
        for b in raw_batches:
            if start_d and b.end_date and b.end_date < start_d:
                continue
            if end_d and b.start_date and b.start_date > end_d:
                continue
            filtered.append(b)
        batches = filtered
    else:
        batches = raw_batches

    batch_cards = [batch_to_dashboard_dict(b) for b in batches]
    students: list[dict] = []
    for template, card in zip(batches, batch_cards):
        schedule_display = card["schedule_display"]
        for entry in _students_for_batch(template):
            students.append(_student_row(entry, template, schedule_display))
    return students, batch_cards


def trainer_assigned_grading_keys(user) -> set[str]:
    """Student keys the trainer may grade (from finalized assigned batches)."""
    from .grading_sample import student_grading_key

    students, _batch_cards = assigned_students_by_batch(user)
    return {student_grading_key(student) for student in students}
