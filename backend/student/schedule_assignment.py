"""Registrar-assigned class schedules and student preference selection."""

from datetime import datetime

from django.utils import timezone

from .models import StudentEnrollmentProfile, StudentRegistration, StudentScheduleOption


def student_may_view_class_schedule(profile, registration=None) -> bool:
    """Students only see class schedule after registrar approves enrollment."""
    if registration and registration.status == StudentRegistration.Status.APPROVED:
        return True
    if profile and profile.registration_id and profile.registration:
        return profile.registration.status == StudentRegistration.Status.APPROVED
    if profile and profile.user_id:
        reg = getattr(profile.user, "registration_application", None)
        return bool(reg and reg.status == StudentRegistration.Status.APPROVED)
    return False


def _registration_for_profile(profile):
    if not profile:
        return None
    if profile.registration_id and profile.registration:
        return profile.registration
    if profile.user_id:
        return getattr(profile.user, "registration_application", None)
    return None


def format_time_12h(time_24):
    if not time_24:
        return ""
    try:
        h, m = map(int, str(time_24).split(":")[:2])
    except (ValueError, TypeError):
        return str(time_24)
    ampm = "PM" if h >= 12 else "AM"
    h12 = h % 12 or 12
    return f"{h12}:{m:02d} {ampm}"


def schedule_display_label(option):
    """Same format as registrar batching (day · start – end)."""
    if not option.day or not option.time_from or not option.time_to:
        return option.label or "—"
    return (
        f"{option.day} · {format_time_12h(option.time_from)} – "
        f"{format_time_12h(option.time_to)}"
    )


def _format_date_display(value):
    if not value:
        return ""
    if hasattr(value, "strftime"):
        return value.strftime("%b %d, %Y")
    return str(value)


def schedule_option_to_dict(option, *, selected=False):
    return {
        "id": str(option.pk),
        "label": option.label,
        "display": schedule_display_label(option),
        "day": option.day,
        "time_from": option.time_from,
        "time_to": option.time_to,
        "batch_label": option.batch_label,
        "course_name": option.course_name,
        "start_date": option.start_date.isoformat() if option.start_date else "",
        "end_date": option.end_date.isoformat() if option.end_date else "",
        "start_date_display": _format_date_display(option.start_date),
        "end_date_display": _format_date_display(option.end_date),
        "trainer": option.trainer,
        "selected": selected,
    }


def get_schedule_options_for_profile(profile):
    if not profile:
        return []
    preferred_id = profile.preferred_schedule_id
    return [
        schedule_option_to_dict(
            opt,
            selected=opt.pk == preferred_id,
        )
        for opt in profile.schedule_options.order_by("sort_order", "created_at")
    ]


def save_student_schedule_choice(profile, option_id):
    """Persist the student's preferred schedule from registrar-assigned options."""
    if not profile:
        raise ValueError("Enrollment profile is required.")
    try:
        option = profile.schedule_options.get(pk=option_id)
    except StudentScheduleOption.DoesNotExist as exc:
        raise ValueError("That schedule is not assigned to you.") from exc
    profile.preferred_schedule = option
    profile.schedule_selected_at = timezone.now()
    profile.save(update_fields=["preferred_schedule", "schedule_selected_at", "updated_at"])
    return option


def replace_schedule_options(profile, options_data, *, assigned_by=""):
    """
    Replace all registrar-assigned options for a profile.

    options_data: list of dicts with label, day, time_from, time_to, and optional
    batch_label, course_name, start_date, end_date, trainer, sort_order.
    """
    if not profile:
        raise ValueError("Profile is required.")

    profile.schedule_options.all().delete()
    if profile.preferred_schedule_id:
        profile.preferred_schedule = None
        profile.schedule_selected_at = None
        profile.save(
            update_fields=["preferred_schedule", "schedule_selected_at", "updated_at"]
        )

    created = []
    for i, raw in enumerate(options_data):
        start = raw.get("start_date") or None
        end = raw.get("end_date") or None
        if isinstance(start, str) and start:
            start = datetime.strptime(start, "%Y-%m-%d").date()
        if isinstance(end, str) and end:
            end = datetime.strptime(end, "%Y-%m-%d").date()

        opt = StudentScheduleOption.objects.create(
            profile=profile,
            label=raw.get("label") or f"Option {i + 1}",
            day=raw.get("day", ""),
            time_from=raw.get("time_from", ""),
            time_to=raw.get("time_to", ""),
            batch_label=raw.get("batch_label", ""),
            course_name=raw.get("course_name", "") or profile.selected_program,
            start_date=start,
            end_date=end,
            trainer=raw.get("trainer", ""),
            sort_order=raw.get("sort_order", i),
            assigned_by=assigned_by,
        )
        created.append(opt)
    return created


def get_student_batch_label(profile, registration=None) -> str:
    """Return the batch label assigned to this student/candidate, e.g. 'Batch 1'."""
    if not profile and not registration:
        return ""
    if profile and profile.preferred_schedule and profile.preferred_schedule.batch_label:
        return profile.preferred_schedule.batch_label

    # Check if student is in any active/completed RegistrarScheduleTemplate
    try:
        from backend.registrar.models import RegistrarScheduleTemplate

        first = ""
        last = ""
        prog = ""
        if registration:
            first = (registration.first_name or "").strip().lower()
            last = (registration.last_name or "").strip().lower()
            prog = (registration.selected_program or "").strip()
        elif profile:
            first = (profile.first_name or "").strip().lower()
            last = (profile.last_name or "").strip().lower()
            prog = (profile.selected_program or "").strip()

        templates = RegistrarScheduleTemplate.objects.all().order_by("-updated_at")
        if prog:
            templates = templates.filter(course_name__iexact=prog)

        for tpl in templates:
            for s in (tpl.students_snapshot or []):
                s_first = (s.get("firstName") or s.get("first_name") or "").strip().lower()
                s_last = (s.get("lastName") or s.get("last_name") or "").strip().lower()
                if s_first == first and s_last == last:
                    return tpl.batch_label or "Batch 1"
    except Exception:
        pass

    reg = registration or (_registration_for_profile(profile) if profile else None)
    if reg and reg.status == StudentRegistration.Status.APPROVED:
        return "Batch 1"
    return ""


def dashboard_schedule_context(profile, registration=None):
    reg = registration or _registration_for_profile(profile)
    can_view = student_may_view_class_schedule(profile, reg)

    if profile and can_view:
        from backend.registrar.batch_schedule_sync import (
            ensure_profile_schedule_from_finalized_batch,
        )

        ensure_profile_schedule_from_finalized_batch(profile)
        profile.refresh_from_db(fields=["preferred_schedule", "schedule_selected_at"])

    if can_view and profile:
        options = get_schedule_options_for_profile(profile)
        preferred = profile.preferred_schedule
    else:
        options = []
        preferred = None

    selected = schedule_option_to_dict(preferred, selected=True) if preferred else {}
    batch_label = (selected.get("batch_label") if selected else "") or get_student_batch_label(profile, reg)
    if selected and not selected.get("batch_label"):
        selected["batch_label"] = batch_label

    return {
        "can_view_class_schedule": can_view,
        "schedule_options": options,
        "has_schedule_options": bool(options),
        "schedule_selected": preferred is not None,
        "selected_schedule_display": schedule_display_label(preferred) if preferred else "",
        "selected_schedule_label": preferred.label if preferred else "",
        "selected_schedule": selected,
        "student_batch_label": batch_label,
    }
