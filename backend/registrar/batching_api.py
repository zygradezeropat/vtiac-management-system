"""Registrar batching & scheduling API (DB-backed course cards and templates)."""

import json
from datetime import date, datetime, timedelta
from decimal import Decimal

from django.contrib.auth.decorators import login_required
from django.http import JsonResponse
from django.utils import timezone
from django.utils.dateparse import parse_date
from django.utils.text import slugify
from django.views.decorators.http import require_http_methods

from backend.accounts.services import require_portal_access
from backend.student.models import StudentRegistration
from backend.trainer.models import TrainerAccountRequest, TrainerStudentGrade
from backend.trainer.egace_progress import (
    grade_payload_for_registration,
    student_is_graduate,
)

from .batching_student_pool import available_students_for_course
from .models import RegistrarScheduleTemplate
from .services import REGISTRAR_ROLE


BatchKind = RegistrarScheduleTemplate.BatchKind

MIN_STUDENTS_TO_ACTIVATE = 3


DAY_DISPLAY = {
    "mon": "Monday",
    "tue": "Tuesday",
    "wed": "Wednesday",
    "thu": "Thursday",
    "fri": "Friday",
    "sat": "Saturday",
    "sun": "Sunday",
}


COURSE_DURATIONS = {
    "Driving NC II": 19,
    "Driving NC III (Passenger Bus / Straight Truck)": 24,
    "Automotive Servicing NC I": 61,
    "Automotive Servicing NC II": 37,
    "Automotive Servicing (Engine Repair) NC II": 37,
    "Rice Machinery Operations NC II": 29,
    "Assessment": 1,
    "Competency Assessment": 1,
}


DEFAULT_BATCHING_COURSES = (
    "Driving NC II",
    "Driving NC III (Passenger Bus / Straight Truck)",
    "Automotive Servicing NC I",
    "Automotive Servicing (Engine Repair) NC II",
    "Rice Machinery Operations NC II",
    "Assessment",
)


BATCHING_CATEGORY_INSTITUTIONAL = "institutional"
BATCHING_CATEGORY_NATIONAL = "national"


def _course_catalog():
    """Only courses that currently exist in DB data."""

    from .pending_enrollment import pending_programs_by_type

    from_templates = list(
        RegistrarScheduleTemplate.objects.exclude(
            course_name=""
        )
        .values_list(
            "course_name",
            flat=True,
        )
        .distinct()
    )

    from_registrations = list(
        StudentRegistration.objects.exclude(
            selected_program=""
        )
        .filter(
            status=StudentRegistration.Status.APPROVED
        )
        .values_list(
            "selected_program",
            flat=True,
        )
        .distinct()
    )

    try:
        from backend.system_admin.models import ProgramConfig
        from_program_configs = list(
            ProgramConfig.objects.filter(is_active=True).values_list("name", flat=True)
        )
    except Exception:
        from_program_configs = []

    seen = set()
    out = []

    for name in [
        *DEFAULT_BATCHING_COURSES,
        *from_program_configs,
        *from_registrations,
        *from_templates,
    ]:
        key = name.strip()

        if not key or key in seen:
            continue

        seen.add(key)
        out.append(key)

    return sorted(out)


def _course_id(
    name: str,
    *,
    batch_kind: str = BatchKind.TRAINING,
) -> str:
    base = slugify(name)[:80] or "course"

    if batch_kind == BatchKind.NATIONAL_ASSESSMENT:
        suffix = "-national-assessment"

        return (
            f"{base[: max(1, 80 - len(suffix))]}"
            f"{suffix}"
        )

    return base


def batching_courses_payload():
    from backend.system_admin.models import NcProgram, SystemSettings
    from .pending_enrollment import pending_programs_by_type

    sys_settings = SystemSettings.load()
    default_min_students = int(sys_settings.min_batch_students or MIN_STUDENTS_TO_ACTIVATE)
    default_max_students = int(sys_settings.max_batch_students or 25)

    pending_training, pending_assessment = (
        pending_programs_by_type()
    )

    # Fetch active programs directly from the NcProgram model
    active_nc_programs = list(
        NcProgram.objects.filter(is_active=True).order_by("sort_order", "name")
    )
    nc_prog_map = {p.name.strip(): p for p in active_nc_programs}

    # Distinct list of program names: active NcPrograms first, then any catalog names
    catalog_names = []
    seen = set()
    for p in active_nc_programs:
        key = p.name.strip()
        if key and key not in seen:
            seen.add(key)
            catalog_names.append(key)

    for name in _course_catalog():
        key = name.strip()
        if key and key not in seen:
            seen.add(key)
            catalog_names.append(key)

    courses = []

    for name in catalog_names:

        # ---------------------------------------------------------
        # TRAINING / INSTITUTIONAL
        # ---------------------------------------------------------

        training_students = available_students_for_course(
            name,
            batch_kind=BatchKind.TRAINING,
        )

        duration_days = COURSE_DURATIONS.get(name, 0)
        nc_prog = nc_prog_map.get(name)
        prog_min_students = int(nc_prog.min_batch_students) if nc_prog and nc_prog.min_batch_students else default_min_students
        prog_max_students = int(nc_prog.max_batch_students) if nc_prog and nc_prog.max_batch_students else default_max_students

        if name not in {"Assessment", "Competency Assessment"}:
            courses.append(
                {
                    "id": _course_id(
                        name,
                        batch_kind=BatchKind.TRAINING,
                    ),
                    "name": name,
                    "category": BATCHING_CATEGORY_INSTITUTIONAL,
                    "batchKind": BatchKind.TRAINING.value,
                    "durationDays": duration_days,
                    "minStudents": prog_min_students,
                    "maxStudents": prog_max_students,
                    "batches": [
                        {
                            "id": "b1",
                            "label": "Batch 1",
                            "studentCount": len(
                                training_students
                            ),
                            "students": training_students,
                        }
                    ],
                }
            )

        # ---------------------------------------------------------
        # NATIONAL ASSESSMENT
        # ---------------------------------------------------------

        national_students = available_students_for_course(
            name,
            batch_kind=BatchKind.NATIONAL_ASSESSMENT,
        )

        if (
            national_students
            or name in pending_assessment
        ):
            courses.append(
                {
                    "id": _course_id(
                        name,
                        batch_kind=BatchKind.NATIONAL_ASSESSMENT,
                    ),
                    "name": name,
                    "category": BATCHING_CATEGORY_NATIONAL,
                    "batchKind": BatchKind.NATIONAL_ASSESSMENT.value,
                    "durationDays": COURSE_DURATIONS.get(
                        name,
                        1,
                    ),
                    "batches": [
                        {
                            "id": "b1",
                            "label": "Batch 1",
                            "studentCount": len(
                                national_students
                            ),
                            "students": national_students,
                        }
                    ],
                }
            )

    return courses


def _parse_optional_date(raw) -> date | None:
    if not raw:
        return None

    if isinstance(raw, date):
        return raw

    value = str(raw).strip()

    if not value:
        return None

    return parse_date(value)


def _format_optional_date(value) -> str:
    if not value:
        return ""

    if isinstance(value, date):
        return value.isoformat()

    parsed = parse_date(
        str(value).strip()
    )

    return (
        parsed.isoformat()
        if parsed
        else str(value).strip()
    )


def _calculate_scheduled_days(start_date: date | None, end_date: date | None, days: list | None) -> int | None:
    if not start_date or not end_date or end_date < start_date:
        return None
    day_map = {"mon": 0, "tue": 1, "wed": 2, "thu": 3, "fri": 4, "sat": 5, "sun": 6}
    selected_weekdays = {day_map[d.lower()] for d in days if isinstance(d, str) and d.lower() in day_map} if days else set()
    count = 0
    curr = start_date
    one_day = timedelta(days=1)
    while curr <= end_date:
        if not selected_weekdays or curr.weekday() in selected_weekdays:
            count += 1
        curr += one_day
    return count


def _parse_template_db_id(
    raw: str,
) -> int | None:
    """
    Return integer pk only.

    Ignore client-only IDs such as:
    tpl-1234567890
    """

    value = (raw or "").strip()

    if (
        not value
        or value.startswith("tpl-")
    ):
        return None

    try:
        return int(value)

    except (
        TypeError,
        ValueError,
    ):
        return None


def _schedule_display(
    days: list,
    schedule_type: str,
) -> str:

    if schedule_type == "weekdays":
        return "Monday – Friday"

    if schedule_type == "weekends":
        return "Saturday – Sunday"

    if not days:
        return "—"

    labels = [
        DAY_DISPLAY.get(
            d,
            d,
        )
        for d in days
        if isinstance(d, str)
    ]

    if len(labels) <= 1:
        return (
            labels[0]
            if labels
            else "—"
        )

    if len(labels) == 2:
        return (
            f"{labels[0]} – {labels[1]}"
        )

    return ", ".join(labels)


def _effective_days(
    days: list,
    schedule_type: str,
) -> set[str]:

    stype = (
        schedule_type
        or ""
    ).strip().lower()

    if stype == "weekdays":
        return {
            "mon",
            "tue",
            "wed",
            "thu",
            "fri",
        }

    if stype == "weekends":
        return {
            "sat",
            "sun",
        }

    return {
        str(day).strip().lower()
        for day in (days or [])
        if str(day).strip()
    }


def _parse_time(value: str):
    raw = (
        value
        or ""
    ).strip()

    if not raw:
        return None

    for fmt in (
        "%H:%M",
        "%I:%M %p",
        "%I:%M%p",
    ):
        try:
            return datetime.strptime(
                raw,
                fmt,
            ).time()

        except ValueError:
            continue

    return None


def _date_overlap(
    start_a: date | None,
    end_a: date | None,
    start_b: date | None,
    end_b: date | None,
) -> bool:

    if (
        not start_a
        or not end_a
        or not start_b
        or not end_b
    ):
        return True

    return (
        start_a <= end_b
        and start_b <= end_a
    )


def _schedule_conflicts(
    template: RegistrarScheduleTemplate,
    other: RegistrarScheduleTemplate,
) -> bool:

    # Check date overlap
    if not _date_overlap(
        template.available_from,
        template.available_until,
        other.available_from,
        other.available_until,
    ):
        return False

    # Check day overlap
    if not (
        _effective_days(
            template.days,
            template.schedule_type,
        )
        &
        _effective_days(
            other.days,
            other.schedule_type,
        )
    ):
        return False

    start_a = _parse_time(
        template.time_from
    )

    end_a = _parse_time(
        template.time_to
    )

    start_b = _parse_time(
        other.time_from
    )

    end_b = _parse_time(
        other.time_to
    )

    # If time is incomplete,
    # assume conflict to be safe.
    if (
        not start_a
        or not end_a
        or not start_b
        or not end_b
    ):
        return True

    return (
        start_a < end_b
        and start_b < end_a
    )


def _conflicting_active_batch(
    template: RegistrarScheduleTemplate,
    *,
    exclude_id: int | None = None,
):
    """
    Find another batch (active or draft in another course) using the same trainer
    with an overlapping schedule.
    """

    qs = RegistrarScheduleTemplate.objects.exclude(
        status=RegistrarScheduleTemplate.Status.COMPLETED,
    )

    if exclude_id:
        qs = qs.exclude(
            pk=exclude_id
        )

    # Exclude drafts for the exact same course if updating/saving a draft for that course
    if template.course_id:
        qs = qs.exclude(
            course_id=template.course_id,
            status=RegistrarScheduleTemplate.Status.DRAFT,
        )
    elif template.course_name:
        qs = qs.exclude(
            course_name__iexact=template.course_name,
            status=RegistrarScheduleTemplate.Status.DRAFT,
        )

    trainer_name = (
        template.trainer_name
        or ""
    ).strip()

    trainer_req_id = (
        template.trainer_request_id
    )

    if trainer_req_id:

        qs = qs.filter(
            trainer_request_id=trainer_req_id
        )

    elif trainer_name:

        qs = qs.filter(
            trainer_name__iexact=trainer_name
        )

    else:
        return None

    for existing in qs:

        if _schedule_conflicts(
            template,
            existing,
        ):
            return existing

    return None


def _students_for_course(
    course_name: str,
    *,
    batch_kind: str = BatchKind.TRAINING,
) -> list[dict]:
    """
    Students eligible to be placed
    in the next batch.
    """

    return available_students_for_course(
        course_name,
        batch_kind=batch_kind,
    )


def _is_snapshot_student_paid_on_cashier(s: dict, course_name: str) -> bool:
    from .batching_student_pool import is_student_paid_on_cashier
    from backend.student.models import StudentRegistration, StudentEnrollmentProfile
    import uuid

    sid = s.get("id") or s.get("studentId") or s.get("registration_id")
    ref = s.get("referenceId") or s.get("reference_id")
    email = s.get("email")
    last_name = s.get("lastName") or s.get("last_name")
    first_name = s.get("firstName") or s.get("first_name")

    reg = None
    if sid:
        try:
            u = uuid.UUID(str(sid))
            reg = StudentRegistration.objects.filter(id=u).first()
        except (ValueError, TypeError):
            pass
        if not reg:
            prof = StudentEnrollmentProfile.objects.filter(id=sid).first()
            if prof:
                reg = prof.registration
    if not reg and ref:
        reg = StudentRegistration.objects.filter(reference_id__iexact=str(ref)).first()
    if not reg and email:
        reg = StudentRegistration.objects.filter(email__iexact=str(email)).first()
    if not reg and last_name and first_name:
        reg = StudentRegistration.objects.filter(
            last_name__iexact=last_name,
            first_name__iexact=first_name,
        ).first()

    if reg:
        return is_student_paid_on_cashier(reg, course_name)
    return False


def _students_for_template(
    t: RegistrarScheduleTemplate,
) -> list[dict]:
    """
    Active batches use their saved student snapshot.

    Draft batches dynamically load currently
    available students merged with any manually overridden students.
    """

    if (
        t.status
        == RegistrarScheduleTemplate.Status.ACTIVE
        and isinstance(
            t.students_snapshot,
            list,
        )
    ):
        if t.batch_kind == BatchKind.NATIONAL_ASSESSMENT:
            return [
                s for s in t.students_snapshot
                if _is_snapshot_student_paid_on_cashier(s, t.course_name)
            ]
        return t.students_snapshot

    dynamic = _students_for_course(
        t.course_name,
        batch_kind=t.batch_kind,
    )

    snapshot = list(t.students_snapshot or [])
    if t.batch_kind == BatchKind.NATIONAL_ASSESSMENT:
        snapshot = [
            s for s in snapshot
            if _is_snapshot_student_paid_on_cashier(s, t.course_name)
        ]

    if not snapshot:
        return dynamic

    snapshot_by_key = {
        (
            (s.get("lastName") or s.get("last_name") or "").strip().lower(),
            (s.get("firstName") or s.get("first_name") or "").strip().lower(),
        ): s
        for s in snapshot
    }

    seen = set()
    merged = []
    for d in dynamic:
        key = (
            (d.get("lastName") or d.get("last_name") or "").strip().lower(),
            (d.get("firstName") or d.get("first_name") or "").strip().lower(),
        )
        seen.add(key)
        if key in snapshot_by_key:
            merged_item = dict(d)
            merged_item.update(snapshot_by_key[key])
            merged.append(merged_item)
        else:
            merged.append(d)

    for s in snapshot:
        key = (
            (s.get("lastName") or s.get("last_name") or "").strip().lower(),
            (s.get("firstName") or s.get("first_name") or "").strip().lower(),
        )
        if key not in seen:
            seen.add(key)
            merged.append(s)

    return merged


# ================================================================
# STUDENT COMPETENCY STATUS
# ================================================================


def _add_competency_status_to_students(
    students: list[dict],
    course_name: str,
    template_id: int | None = None,
) -> list[dict]:
    """
    Add the student's actual institutional competency status
    connected to the Trainer Record Sheet (TrainerStudentGrade)
    and TESDA EGACE completion logic.
    """
    result = []

    for student in students:
        student_data = dict(student)

        first_name = (
            student.get("firstName")
            or student.get("first_name")
            or ""
        ).strip()

        last_name = (
            student.get("lastName")
            or student.get("last_name")
            or ""
        ).strip()

        program = (
            student.get("program")
            or course_name
            or ""
        ).strip()

        ref = (
            student.get("referenceId")
            or student.get("reference_id")
            or student.get("studentId")
            or ""
        ).strip()

        student_id = student.get("id") or student.get("registrationId")

        registration = None
        if ref:
            registration = StudentRegistration.objects.filter(
                reference_id__iexact=ref
            ).first()

        if not registration and student_id:
            try:
                registration = StudentRegistration.objects.filter(
                    pk=student_id
                ).first()
            except Exception:
                pass

        if not registration and first_name and last_name:
            registration = (
                StudentRegistration.objects.filter(
                    status=StudentRegistration.Status.APPROVED,
                    selected_program=program,
                    first_name__iexact=first_name,
                    last_name__iexact=last_name,
                )
                .order_by("-created_at")
                .first()
            )

        if not registration and first_name and last_name:
            registration = (
                StudentRegistration.objects.filter(
                    status=StudentRegistration.Status.APPROVED,
                    first_name__iexact=first_name,
                    last_name__iexact=last_name,
                )
                .order_by("-created_at")
                .first()
            )

        ref_id = (registration.reference_id if registration else ref) or ""

        # Fetch grade payload from Trainer's Record Sheet
        payload = None
        if ref_id and template_id:
            grade_rec = (
                TrainerStudentGrade.objects.filter(
                    student_key=f"{ref_id}|{template_id}"
                )
                .order_by("-updated_at")
                .first()
            )
            if grade_rec and isinstance(grade_rec.payload, dict):
                payload = grade_rec.payload

        if payload is None and registration:
            payload = grade_payload_for_registration(registration)

        if payload is None and first_name and last_name:
            grade_rec = (
                TrainerStudentGrade.objects.filter(
                    program=program,
                    student_name__icontains=last_name,
                )
                .order_by("-updated_at")
                .first()
            )
            if grade_rec and isinstance(grade_rec.payload, dict):
                payload = grade_rec.payload

        is_competent = student_is_graduate(
            payload,
            program or (registration.selected_program if registration else ""),
        )

        manual_status = student.get("competencyStatus") or student.get("competency_status")
        if student.get("competency_status_override") and manual_status:
            student_data["competencyStatus"] = manual_status
        elif manual_status in ("Competent", "Incompetent", "Not Yet Competent"):
            student_data["competencyStatus"] = manual_status
        else:
            student_data["competencyStatus"] = (
                "Competent" if is_competent else "Incompetent"
            )

        result.append(student_data)

    return result


# ================================================================
# SERIALIZATION
# ================================================================


def _serialize_template(
    t: RegistrarScheduleTemplate,
):

    students = _students_for_template(
        t
    )

    students = _add_competency_status_to_students(
        students,
        t.course_name,
        template_id=t.pk,
    )

    return {
        "id": str(
            t.pk
        ),

        "name": (
            t.name
            or ""
        ),

        "courseId": t.course_id,

        "courseName": t.course_name,

        "scheduleType": t.schedule_type,

        "days": (
            t.days
            if isinstance(
                t.days,
                list,
            )
            else []
        ),

        "timeFrom": t.time_from,

        "timeTo": t.time_to,

        "dailyHours": float(
            t.daily_hours
            or 0
        ),

        "availableFrom": _format_optional_date(
            t.available_from
        ),

        "availableUntil": _format_optional_date(
            t.available_until
        ),

        "trainerId": (
            str(
                t.trainer_request_id
            )
            if t.trainer_request_id
            else ""
        ),

        "trainerName": (
            t.trainer_name
            or ""
        ),

        "examinerName": (
            t.examiner_name
            if t.batch_kind == BatchKind.NATIONAL_ASSESSMENT
            else ""
        ),

        "assessmentVenue": (
            t.examination_course
            if t.batch_kind == BatchKind.NATIONAL_ASSESSMENT
            else ""
        ),

        "batchLabel": (
            t.batch_label
            or f"{t.academic_year or 'AY 2026–2027'} · {t.term or '1st Semester'}"
        ),

        "academicYear": (
            t.academic_year
            or "AY 2026–2027"
        ),

        "term": (
            t.term
            or "1st Semester"
        ),

        "batchKind": (
            t.batch_kind
            or BatchKind.TRAINING.value
        ),

        "category": (
            BATCHING_CATEGORY_NATIONAL
            if (
                t.batch_kind
                == BatchKind.NATIONAL_ASSESSMENT
            )
            else BATCHING_CATEGORY_INSTITUTIONAL
        ),

        # This is now expected to be:
        # "draft" or "active"
        "status": t.status,

        # Keep this database field for now.
        # The frontend can display it as "Activated".
        "finalizedAt": (
            t.finalized_at.isoformat()
            if t.finalized_at
            else ""
        ),

        "durationDays": (
            _calculate_scheduled_days(
                t.available_from,
                t.available_until,
                t.days if isinstance(t.days, list) else None,
            )
            or COURSE_DURATIONS.get(
                t.course_name,
                0,
            )
        ),
        "nominalDurationDays": COURSE_DURATIONS.get(
            t.course_name,
            0,
        ),
        "scheduledDurationDays": _calculate_scheduled_days(
            t.available_from,
            t.available_until,
            t.days if isinstance(t.days, list) else None,
        ),

        "studentCount": len(
            students
        ),

        "students": students,

        "startDate": _format_optional_date(
            t.available_from
        ),

        "endDate": _format_optional_date(
            t.available_until
        ),

        "trainer": (
            t.trainer_name
            or ""
        ),

        "schedule": {
            "day": _schedule_display(
                t.days
                if isinstance(
                    t.days,
                    list,
                )
                else [],
                t.schedule_type,
            ),

            "timeFrom": t.time_from,

            "timeTo": t.time_to,
        },
    }


def _serialize_batch_card(
    t: RegistrarScheduleTemplate,
):
    """
    Payload for the Active/Draft Batches
    repository page.
    """

    data = _serialize_template(
        t
    )

    return {
        "id": data["id"],

        "courseId": data["courseId"],

        "courseName": data["courseName"],

        "batchLabel": data["batchLabel"],

        "academicYear": data.get("academicYear", "AY 2026–2027"),

        "term": data.get("term", "1st Semester"),

        "batchId": "b1",

        "durationDays": data["durationDays"],

        "schedule": data["schedule"],

        "startDate": data["startDate"],

        "endDate": data["endDate"],

        "trainer": data["trainer"],

        "students": data["students"],

        "studentCount": data["studentCount"],

        "status": data["status"],

        "finalizedAt": data["finalizedAt"],

        "name": data["name"],

        "examinerName": data.get("examinerName", ""),

        "assessmentVenue": data.get("assessmentVenue", ""),

        "batchKind": data["batchKind"],

        "category": data["category"],
    }


# ================================================================
# PAYLOADS
# ================================================================


def batching_templates_payload():

    grouped = {}

    for t in (
        RegistrarScheduleTemplate.objects.all()
        .order_by(
            "-updated_at",
            "-created_at",
        )
    ):

        grouped.setdefault(
            t.course_id,
            [],
        ).append(
            _serialize_template(t)
        )

    return grouped


def batching_batches_payload():

    return [
        _serialize_batch_card(t)
        for t in (
            RegistrarScheduleTemplate.objects.all()
            .order_by(
                "-updated_at",
                "-created_at",
            )
        )
    ]


# ================================================================
# GET ALL BATCHES
# ================================================================


@login_required(login_url="/")
@require_http_methods(["GET"])
def batching_batches_list(request):

    denied = require_portal_access(
        request,
        REGISTRAR_ROLE,
    )

    if denied:
        return denied

    return JsonResponse(
        {
            "batches": batching_batches_payload()
        }
    )


# ================================================================
# ACTIVATE BATCH
# ================================================================


@login_required(login_url="/")
@require_http_methods(["POST"])
def batching_template_activate(
    request,
    template_id,
):

    denied = require_portal_access(
        request,
        REGISTRAR_ROLE,
    )

    if denied:
        return denied

    db_template_id = _parse_template_db_id(
        template_id
    )

    if db_template_id is None:

        return JsonResponse(
            {
                "error": "Template not found."
            },
            status=404,
        )

    try:

        obj = RegistrarScheduleTemplate.objects.get(
            pk=db_template_id
        )

    except RegistrarScheduleTemplate.DoesNotExist:

        return JsonResponse(
            {
                "error": "Template not found."
            },
            status=404,
        )

    # ---------------------------------------------------------
    # ALREADY ACTIVE
    # ---------------------------------------------------------

    if (
        obj.status
        == RegistrarScheduleTemplate.Status.ACTIVE
    ):

        return JsonResponse(
            {
                "error": "This batch is already active."
            },
            status=400,
        )

    # ---------------------------------------------------------
    # GET STUDENTS
    # ---------------------------------------------------------

    students = _students_for_template(obj)

    # ---------------------------------------------------------
    # MINIMUM STUDENTS
    # ---------------------------------------------------------

    from backend.system_admin.models import NcProgram, SystemSettings

    nc_prog = NcProgram.objects.filter(name__iexact=(obj.course_name or "").strip()).first()
    if nc_prog and nc_prog.min_batch_students:
        min_students = int(nc_prog.min_batch_students)
    else:
        sys_settings = SystemSettings.load()
        min_students = int(sys_settings.min_batch_students or MIN_STUDENTS_TO_ACTIVATE)

    if (
        obj.batch_kind != BatchKind.NATIONAL_ASSESSMENT
        and len(students) < min_students
    ):

        return JsonResponse(
            {
                "error": (
                    f"At least "
                    f"{min_students} "
                    f"approved students are required "
                    f"before activating this batch "
                    f"(currently {len(students)})."
                )
            },
            status=400,
        )

    # ---------------------------------------------------------
    # TRAINER REQUIRED
    # ---------------------------------------------------------

    if not obj.trainer_name:

        return JsonResponse(
            {
                "error": (
                    "Assign a trainer before "
                    "activating this batch."
                )
            },
            status=400,
        )

    # ---------------------------------------------------------
    # CHECK TRAINER SCHEDULE CONFLICT
    # ---------------------------------------------------------

    conflict = _conflicting_active_batch(
        obj,
        exclude_id=obj.pk,
    )

    if conflict:

        return JsonResponse(
            {
                "error": (
                    "Schedule conflict: trainer is "
                    "already assigned to "
                    f"{conflict.course_name} "
                    f"({conflict.batch_label or 'Batch 1'}) "
                    "on overlapping day/time."
                )
            },
            status=400,
        )

    # ---------------------------------------------------------
    # SAVE STUDENT SNAPSHOT
    # ---------------------------------------------------------

    obj.students_snapshot = students

    # ---------------------------------------------------------
    # DRAFT → ACTIVE
    # ---------------------------------------------------------

    obj.status = (
        RegistrarScheduleTemplate.Status.ACTIVE
    )

    # Keep existing database field for compatibility.
    obj.finalized_at = timezone.now()

    obj.save(
        update_fields=[
            "students_snapshot",
            "status",
            "finalized_at",
            "updated_at",
        ]
    )

    # ---------------------------------------------------------
    # ASSIGN STUDENTS TO BATCH
    # ---------------------------------------------------------

    from .batch_schedule_sync import (
        assign_finalized_template_to_students,
    )

    assigned_count = (
        assign_finalized_template_to_students(
            obj,
            assigned_by=(
                request.user.get_full_name()
                or request.user.email
                or "Registrar"
            ),
        )
    )

    # ---------------------------------------------------------
    # RETURN UPDATED CARD
    # ---------------------------------------------------------

    batch_payload = _serialize_batch_card(
        obj
    )

    batch_payload[
        "studentsAssigned"
    ] = assigned_count

    return JsonResponse(
        {
            "ok": True,
            "batch": batch_payload,
        }
    )


# ================================================================
# CREATE / UPDATE DRAFT
# ================================================================


@login_required(login_url="/")
@require_http_methods(["POST"])
def batching_template_upsert(request):

    denied = require_portal_access(
        request,
        REGISTRAR_ROLE,
    )

    if denied:
        return denied

    data = request.POST

    template_id = (
        data.get(
            "id",
            "",
        ).strip()
    )

    course_id = (
        data.get(
            "course_id",
            "",
        ).strip()
    )

    course_name = (
        data.get(
            "course_name",
            "",
        ).strip()
    )

    if (
        not course_id
        or not course_name
    ):

        return JsonResponse(
            {
                "error": "Course is required."
            },
            status=400,
        )

    # ---------------------------------------------------------
    # TRAINER
    # ---------------------------------------------------------

    trainer_id = (
        data.get(
            "trainer_request_id",
            "",
        ).strip()
        or None
    )

    trainer = None

    if trainer_id:

        try:

            trainer = (
                TrainerAccountRequest.objects.get(
                    pk=trainer_id
                )
            )

        except TrainerAccountRequest.DoesNotExist:

            return JsonResponse(
                {
                    "error": "Trainer not found."
                },
                status=400,
            )

    # ---------------------------------------------------------
    # FIND EXISTING TEMPLATE
    # ---------------------------------------------------------

    obj = None

    db_template_id = _parse_template_db_id(
        template_id
    )

    if db_template_id is not None:

        try:

            obj = (
                RegistrarScheduleTemplate.objects.get(
                    pk=db_template_id
                )
            )

        except RegistrarScheduleTemplate.DoesNotExist:

            return JsonResponse(
                {
                    "error": "Template not found."
                },
                status=404,
            )

        # -----------------------------------------------------
        # ACTIVE BATCHES ARE LOCKED
        # -----------------------------------------------------

        if (
            obj.status
            == RegistrarScheduleTemplate.Status.ACTIVE
        ):

            return JsonResponse(
                {
                    "error": (
                        "Active batches cannot be edited. "
                        "View them in Active Batches."
                    )
                },
                status=400,
            )

    # ---------------------------------------------------------
    # CREATE NEW DRAFT
    # ---------------------------------------------------------

    if obj is None:

        obj = RegistrarScheduleTemplate(
            created_by=request.user
        )

    # ---------------------------------------------------------
    # BATCH KIND
    # ---------------------------------------------------------

    batch_kind = (
        data.get(
            "batch_kind"
        )
        or BatchKind.TRAINING
    ).strip()

    if batch_kind not in {
        BatchKind.TRAINING,
        BatchKind.NATIONAL_ASSESSMENT,
    }:

        batch_kind = BatchKind.TRAINING

    # ---------------------------------------------------------
    # BASIC INFORMATION
    # ---------------------------------------------------------

    obj.course_id = course_id

    obj.course_name = course_name

    obj.batch_kind = batch_kind

    academic_year = (
        data.get("academic_year")
        or data.get("academicYear")
        or "AY 2026–2027"
    ).strip()

    term = (
        data.get("term")
        or "1st Semester"
    ).strip()

    name = (
        data.get(
            "name",
            "",
        ).strip()
    )

    batch_label = (
        data.get("batch_label")
        or data.get("batchLabel")
        or ""
    ).strip()

    if not batch_label:
        batch_name = name if (name and len(name) <= 30) else "Batch 1"
        batch_label = f"{academic_year} · {batch_name}"

    obj.academic_year = academic_year[:32]

    obj.term = term[:32]

    obj.batch_label = batch_label[:128].strip()

    obj.name = name[:200].strip()

    # ---------------------------------------------------------
    # CHECK DUPLICATE BATCH NAME / LABEL
    # ---------------------------------------------------------

    clean_batch_name = (name or "Batch 1").strip()
    norm_current_ay = academic_year.replace("–", "-").strip().lower()

    dup_candidates = RegistrarScheduleTemplate.objects.filter(
        course_name__iexact=course_name.strip(),
        batch_kind=batch_kind,
    )
    if obj.pk:
        dup_candidates = dup_candidates.exclude(pk=obj.pk)

    for cand in dup_candidates:
        cand_ay = (cand.academic_year or "").replace("–", "-").strip().lower()
        if not cand_ay or not norm_current_ay or cand_ay == norm_current_ay:
            cand_name = (cand.name or "").strip().lower()
            if cand_name and cand_name == clean_batch_name.lower():
                return JsonResponse(
                    {
                        "error": (
                            f"Batch name '{clean_batch_name}' is already occupied for {course_name} "
                            f"in {academic_year} ({cand.batch_label or cand.name}). "
                            "Please choose another batch name to avoid duplicate batches."
                        )
                    },
                    status=400,
                )
            if not cand_name and cand.batch_label and clean_batch_name.lower() in cand.batch_label.lower():
                return JsonResponse(
                    {
                        "error": (
                            f"Batch name '{clean_batch_name}' is already occupied for {course_name} "
                            f"in {academic_year} ({cand.batch_label}). "
                            "Please choose another batch name to avoid duplicate batches."
                        )
                    },
                    status=400,
                )

    # ---------------------------------------------------------
    # SCHEDULE
    # ---------------------------------------------------------

    obj.schedule_type = (
        data.get(
            "schedule_type",
            "",
        ).strip()
    )

    obj.days = data.getlist(
        "days"
    )

    obj.time_from = (
        data.get(
            "time_from",
            "",
        ).strip()
    )

    obj.time_to = (
        data.get(
            "time_to",
            "",
        ).strip()
    )

    obj.daily_hours = Decimal(
        data.get(
            "daily_hours",
            "0",
        )
        or "0"
    )

    # ---------------------------------------------------------
    # DATES
    # ---------------------------------------------------------

    obj.available_from = (
        _parse_optional_date(
            data.get(
                "available_from"
            )
        )
    )

    obj.available_until = (
        _parse_optional_date(
            data.get(
                "available_until"
            )
        )
    )

    # ---------------------------------------------------------
    # ASSESSMENT
    # ---------------------------------------------------------

    examiner_name = (
        data.get("examiner_name")
        or data.get("examinerName")
        or data.get("assessor_name")
        or data.get("assessorName")
        or ""
    ).strip()

    assessment_venue = (
        data.get("assessment_venue")
        or data.get("assessmentVenue")
        or data.get("place")
        or ""
    ).strip()

    obj.assessment_at = None
    obj.examiner_name = examiner_name[:150]
    obj.examination_course = assessment_venue[:200]

    # ---------------------------------------------------------
    # TRAINER
    # ---------------------------------------------------------

    if batch_kind == BatchKind.NATIONAL_ASSESSMENT:
        obj.trainer_request = None
        obj.trainer_name = examiner_name[:150]
        if not obj.schedule_type:
            obj.schedule_type = "custom"
        if not obj.days:
            obj.days = ["mon"]
    else:
        obj.trainer_request = trainer
        obj.trainer_name = (
            data.get(
                "trainer_name",
                "",
            ).strip()
        )

    # ---------------------------------------------------------
    # CHECK ACTIVE TRAINER SCHEDULE CONFLICT
    # ---------------------------------------------------------

    if batch_kind != BatchKind.NATIONAL_ASSESSMENT and (
        obj.trainer_request_id
        or obj.trainer_name
    ):

        conflict = _conflicting_active_batch(
            obj,
            exclude_id=(
                obj.pk
                if obj.pk
                else None
            ),
        )

        if conflict:

            return JsonResponse(
                {
                    "error": (
                        "Schedule conflict: trainer is "
                        "already assigned to "
                        f"{conflict.course_name} "
                        f"({conflict.batch_label or 'Batch 1'}) "
                        "on overlapping day/time."
                    )
                },
                status=400,
            )

    # ---------------------------------------------------------
    # SAVE
    # ---------------------------------------------------------

    students_raw = data.get("students") or data.get("students_snapshot")
    if students_raw:
        try:
            if isinstance(students_raw, str):
                obj.students_snapshot = json.loads(students_raw)
            elif isinstance(students_raw, list):
                obj.students_snapshot = students_raw
        except (json.JSONDecodeError, TypeError):
            pass

    if not obj.students_snapshot:
        available_pool = available_students_for_course(
            obj.course_name,
            batch_kind=obj.batch_kind,
        )
        obj.students_snapshot = available_pool[:25]

    if obj.batch_kind == BatchKind.NATIONAL_ASSESSMENT and isinstance(obj.students_snapshot, list):
        obj.students_snapshot = [
            s for s in obj.students_snapshot
            if _is_snapshot_student_paid_on_cashier(s, obj.course_name)
        ]

    obj.save()

    return JsonResponse(
        {
            "ok": True,
            "template": _serialize_template(
                obj
            ),
        }
    )


# ================================================================
# DELETE DRAFT
# ================================================================


@login_required(login_url="/")
@require_http_methods(["POST"])
def batching_template_delete(
    request,
    template_id,
):

    denied = require_portal_access(
        request,
        REGISTRAR_ROLE,
    )

    if denied:
        return denied

    db_template_id = _parse_template_db_id(
        template_id
    )

    if db_template_id is None:

        return JsonResponse(
            {
                "error": "Template not found."
            },
            status=404,
        )

    try:

        obj = (
            RegistrarScheduleTemplate.objects.get(
                pk=db_template_id
            )
        )

    except RegistrarScheduleTemplate.DoesNotExist:

        return JsonResponse(
            {
                "error": "Template not found."
            },
            status=404,
        )

    # ---------------------------------------------------------
    # ACTIVE BATCHES CANNOT BE DELETED
    # ---------------------------------------------------------

    if (
        obj.status
        == RegistrarScheduleTemplate.Status.ACTIVE
    ):

        return JsonResponse(
            {
                "error": (
                    "Active batches cannot be deleted."
                )
            },
            status=400,
        )

    # ---------------------------------------------------------
    # DELETE DRAFT
    # ---------------------------------------------------------

    obj.delete()

    return JsonResponse(
        {
            "ok": True,
            "template_id": str(
                db_template_id
            ),
        }
    )


# ================================================================
# MANUAL OVERRIDE FUNCTIONS
# ================================================================


@login_required(login_url="/")
@require_http_methods(["GET"])
def batching_override_candidates(request):
    """List approved and enrolled students who can be manually inserted into a batch via override."""
    denied = require_portal_access(request, REGISTRAR_ROLE)
    if denied:
        return denied

    q = (request.GET.get("q") or "").strip().lower()
    course_name = (request.GET.get("course") or "").strip()

    from backend.student.models import StudentRegistration, StudentEnrollmentProfile
    from .pending_enrollment import _profile_for_registration

    regs = StudentRegistration.objects.filter(
        status=StudentRegistration.Status.APPROVED
    ).order_by("last_name", "first_name")

    results = []
    seen = set()
    for reg in regs:
        last = (reg.last_name or "").strip()
        first = (reg.first_name or "").strip()
        full_name = f"{first} {last}".strip()
        ref_id = reg.reference_id or ""
        email = reg.email or ""
        prog = reg.selected_program or ""

        if q:
            if (
                q not in full_name.lower()
                and q not in ref_id.lower()
                and q not in email.lower()
                and q not in prog.lower()
            ):
                continue

        profile = _profile_for_registration(reg)
        key = (last.lower(), first.lower())
        if key in seen:
            continue
        seen.add(key)

        current_batch = ""
        if profile and profile.preferred_schedule:
            current_batch = (
                profile.preferred_schedule.batch_label
                or profile.preferred_schedule.label
                or "Assigned"
            )

        results.append(
            {
                "registrationId": str(reg.pk),
                "profileId": profile.pk if profile else None,
                "studentId": ref_id,
                "firstName": first,
                "lastName": last,
                "fullName": full_name,
                "email": email,
                "program": prog,
                "programType": reg.program_type or "training",
                "currentBatch": current_batch,
            }
        )

    return JsonResponse({"ok": True, "students": results[:100]})


@login_required(login_url="/")
@require_http_methods(["POST"])
def batching_override_insert_student(request):
    """Manually insert any student into a batch (override functionality)."""
    denied = require_portal_access(request, REGISTRAR_ROLE)
    if denied:
        return denied

    import json
    try:
        body = json.loads(request.body.decode("utf-8") or "{}")
    except Exception:
        body = request.POST

    template_id = body.get("templateId") or body.get("template_id")
    student_data = body.get("student") or {}
    if not isinstance(student_data, dict):
        student_data = {}

    db_template_id = _parse_template_db_id(template_id)
    if db_template_id is None:
        return JsonResponse({"error": "Batch template not found."}, status=404)

    try:
        template = RegistrarScheduleTemplate.objects.get(pk=db_template_id)
    except RegistrarScheduleTemplate.DoesNotExist:
        return JsonResponse({"error": "Batch template not found."}, status=404)

    first_name = (
        student_data.get("firstName")
        or student_data.get("first_name")
        or ""
    ).strip()
    last_name = (
        student_data.get("lastName")
        or student_data.get("last_name")
        or ""
    ).strip()
    registration_id = student_data.get("registrationId") or student_data.get("registration_id")
    profile_id = student_data.get("profileId") or student_data.get("profile_id")
    program = (student_data.get("program") or template.course_name).strip()
    program_type = (
        student_data.get("programType")
        or student_data.get("program_type")
        or "training"
    ).strip()

    if not first_name or not last_name:
        return JsonResponse({"error": "Student first name and last name are required."}, status=400)

    snapshot = list(template.students_snapshot or [])
    # Check if student already in snapshot
    already_in = False
    for s in snapshot:
        s_last = (s.get("lastName") or s.get("last_name") or "").strip().lower()
        s_first = (s.get("firstName") or s.get("first_name") or "").strip().lower()
        if s_last == last_name.lower() and s_first == first_name.lower():
            already_in = True
            break

    if already_in:
        return JsonResponse({"error": f"{first_name} {last_name} is already in this batch."}, status=400)

    new_entry = {
        "lastName": last_name,
        "firstName": first_name,
        "program": program,
        "programType": program_type,
        "registrationId": str(registration_id) if registration_id else None,
        "profileId": profile_id,
        "override": True,
        "insertedAt": timezone.now().isoformat(),
    }
    snapshot.append(new_entry)
    template.students_snapshot = snapshot
    template.save(update_fields=["students_snapshot", "updated_at"])

    # If active or completed, sync schedule to profile
    if template.status in (
        RegistrarScheduleTemplate.Status.ACTIVE,
        RegistrarScheduleTemplate.Status.COMPLETED,
    ):
        from .batch_schedule_sync import _apply_template_to_profile, template_to_option_data
        from backend.student.models import StudentEnrollmentProfile, StudentRegistration
        from .pending_enrollment import _profile_for_registration

        profile = None
        if profile_id:
            profile = StudentEnrollmentProfile.objects.filter(pk=profile_id).first()
        if not profile and registration_id:
            reg = StudentRegistration.objects.filter(pk=registration_id).first()
            if reg:
                profile = _profile_for_registration(reg)
        if not profile:
            profile = StudentEnrollmentProfile.objects.filter(
                last_name__iexact=last_name,
                first_name__iexact=first_name,
            ).first()

        if profile:
            option_data = template_to_option_data(template)
            _apply_template_to_profile(
                profile,
                template,
                option_data,
                assigned_by=request.user.get_full_name() or request.user.email or "Registrar (Override)",
            )

    return JsonResponse(
        {
            "ok": True,
            "message": f"{first_name} {last_name} successfully inserted into batch via override.",
            "batch": _serialize_batch_card(template),
        }
    )


@login_required(login_url="/")
@require_http_methods(["POST"])
def batching_override_remove_student(request):
    """Manually remove a student from a batch (override functionality)."""
    denied = require_portal_access(request, REGISTRAR_ROLE)
    if denied:
        return denied

    import json
    try:
        body = json.loads(request.body.decode("utf-8") or "{}")
    except Exception:
        body = request.POST

    template_id = body.get("templateId") or body.get("template_id")
    first_name = (body.get("firstName") or body.get("first_name") or "").strip().lower()
    last_name = (body.get("lastName") or body.get("last_name") or "").strip().lower()

    db_template_id = _parse_template_db_id(template_id)
    if db_template_id is None:
        return JsonResponse({"error": "Batch template not found."}, status=404)

    try:
        template = RegistrarScheduleTemplate.objects.get(pk=db_template_id)
    except RegistrarScheduleTemplate.DoesNotExist:
        return JsonResponse({"error": "Batch template not found."}, status=404)

    snapshot = list(template.students_snapshot or [])
    new_snapshot = [
        s
        for s in snapshot
        if not (
            (s.get("lastName") or s.get("last_name") or "").strip().lower() == last_name
            and (s.get("firstName") or s.get("first_name") or "").strip().lower() == first_name
        )
    ]

    removed = len(snapshot) - len(new_snapshot)
    if removed == 0:
        return JsonResponse({"error": "Student was not found in this batch."}, status=404)

    template.students_snapshot = new_snapshot
    template.save(update_fields=["students_snapshot", "updated_at"])

    # If active, remove batch schedule option from student profile
    if template.status in (
        RegistrarScheduleTemplate.Status.ACTIVE,
        RegistrarScheduleTemplate.Status.COMPLETED,
    ):
        from .batch_schedule_sync import clear_program_schedule_for_profile
        from backend.student.models import StudentEnrollmentProfile

        profile = StudentEnrollmentProfile.objects.filter(
            last_name__iexact=last_name,
            first_name__iexact=first_name,
        ).first()
        if profile:
            clear_program_schedule_for_profile(profile, template.course_name)

    return JsonResponse(
        {
            "ok": True,
            "message": "Student successfully removed from batch.",
            "batch": _serialize_batch_card(template),
        }
    )


@login_required(login_url="/")
@require_http_methods(["POST"])
def batching_update_competency_status(request):
    """Update competency status (Competent / Incompetent) of a student in a batch."""
    denied = require_portal_access(request, REGISTRAR_ROLE)
    if denied:
        return denied

    import json
    try:
        body = json.loads(request.body.decode("utf-8") or "{}")
    except Exception:
        body = request.POST

    template_id = body.get("templateId") or body.get("template_id")
    first_name = (body.get("firstName") or body.get("first_name") or "").strip().lower()
    last_name = (body.get("lastName") or body.get("last_name") or "").strip().lower()
    new_status = (body.get("status") or "").strip()

    if new_status not in ("Competent", "Incompetent", "Not Yet Competent"):
        return JsonResponse({"error": "Invalid competency status. Must be Competent or Incompetent."}, status=400)

    std_status = "Competent" if new_status == "Competent" else "Incompetent"

    db_template_id = _parse_template_db_id(template_id)
    if db_template_id is None:
        return JsonResponse({"error": "Batch template not found."}, status=404)

    try:
        template = RegistrarScheduleTemplate.objects.get(pk=db_template_id)
    except RegistrarScheduleTemplate.DoesNotExist:
        return JsonResponse({"error": "Batch template not found."}, status=404)

    snapshot = list(template.students_snapshot or [])
    updated = False
    for s in snapshot:
        s_first = (s.get("firstName") or s.get("first_name") or "").strip().lower()
        s_last = (s.get("lastName") or s.get("last_name") or "").strip().lower()
        if s_first == first_name and s_last == last_name:
            s["competencyStatus"] = std_status
            s["competency_status_override"] = True
            updated = True
            break

    if not updated:
        # Check dynamic students for this course and add to snapshot
        dynamic = _students_for_course(template.course_name, batch_kind=template.batch_kind)
        matching_dyn = next(
            (
                d for d in dynamic
                if (d.get("firstName") or d.get("first_name") or "").strip().lower() == first_name
                and (d.get("lastName") or d.get("last_name") or "").strip().lower() == last_name
            ),
            None,
        )
        if matching_dyn:
            new_s = dict(matching_dyn)
            new_s["competencyStatus"] = std_status
            new_s["competency_status_override"] = True
            snapshot.append(new_s)
            updated = True
        else:
            snapshot.append({
                "firstName": first_name.title(),
                "lastName": last_name.title(),
                "program": template.course_name,
                "competencyStatus": std_status,
                "competency_status_override": True,
            })
            updated = True

    template.students_snapshot = snapshot
    template.save(update_fields=["students_snapshot", "updated_at"])

    # Update StudentRegistration is_graduated if student exists
    from backend.student.models import StudentRegistration
    reg = StudentRegistration.objects.filter(
        first_name__iexact=first_name,
        last_name__iexact=last_name,
    ).order_by("-created_at").first()
    if reg:
        if std_status == "Competent":
            reg.is_graduated = True
            reg.graduated_at = timezone.now()
            reg.save(update_fields=["is_graduated", "graduated_at"])
        else:
            reg.is_graduated = False
            reg.save(update_fields=["is_graduated"])

    return JsonResponse(
        {
            "ok": True,
            "message": f"Status updated to {std_status}.",
            "batch": _serialize_batch_card(template),
        }
    )


@login_required(login_url="/")
@require_http_methods(["POST"])
def batching_send_assessment_result(request):
    """Send assessment exam result to student via email and portal notification."""
    denied = require_portal_access(request, REGISTRAR_ROLE)
    if denied:
        return denied

    import json
    try:
        body = json.loads(request.body.decode("utf-8") or "{}")
    except Exception:
        body = request.POST

    template_id = body.get("templateId") or body.get("template_id")
    first_name = (body.get("firstName") or body.get("first_name") or "").strip()
    last_name = (body.get("lastName") or body.get("last_name") or "").strip()
    status = (body.get("status") or "Incompetent").strip()

    db_template_id = _parse_template_db_id(template_id)
    if db_template_id is None:
        return JsonResponse({"error": "Batch template not found."}, status=404)

    try:
        template = RegistrarScheduleTemplate.objects.get(pk=db_template_id)
    except RegistrarScheduleTemplate.DoesNotExist:
        return JsonResponse({"error": "Batch template not found."}, status=404)

    snapshot = list(template.students_snapshot or [])
    target_student = None
    for s in snapshot:
        s_first = (s.get("firstName") or s.get("first_name") or "").strip().lower()
        s_last = (s.get("lastName") or s.get("last_name") or "").strip().lower()
        if s_first == first_name.lower() and s_last == last_name.lower():
            s["resultSent"] = True
            s["resultSentAt"] = timezone.now().strftime("%b %d, %Y %I:%M %p")
            target_student = s
            break

    if not target_student:
        return JsonResponse({"error": "Student not found in this batch."}, status=404)

    template.students_snapshot = snapshot
    template.save(update_fields=["students_snapshot", "updated_at"])

    # Locate student user & registration for email/portal notification
    from backend.student.models import StudentRegistration
    from django.contrib.auth.models import User
    from backend.core.notification_service import create_notification
    from backend.core.models import PortalNotification
    from django.core.mail import send_mail
    from django.conf import settings

    reg = StudentRegistration.objects.filter(
        first_name__iexact=first_name,
        last_name__iexact=last_name,
    ).order_by("-created_at").first()

    student_user = None
    recipient_email = target_student.get("email") or ""
    if reg:
        if not recipient_email and reg.email:
            recipient_email = reg.email
        student_user = getattr(reg, "user", None)

    if not student_user and recipient_email:
        student_user = User.objects.filter(email__iexact=recipient_email).first()

    # 1. Portal Notification
    if student_user:
        try:
            create_notification(
                student_user,
                category=PortalNotification.Category.GENERAL,
                title=f"Assessment Exam Result: {status.upper()}",
                message=(
                    f"Your official assessment result for {template.course_name} ({template.batch_label or template.name}) "
                    f"has been released: {status.upper()}."
                ),
                link_url="/dashboard/student/documents/",
            )
        except Exception:
            pass

    # 2. Email Notification
    email_sent = False
    email_error = ""
    if recipient_email:
        subject = f"Official Assessment Exam Result — {template.course_name} ({status.upper()})"
        msg_body = (
            f"Dear {first_name} {last_name},\n\n"
            f"This is an official advisory from VTIAC regarding your National Competency Assessment.\n\n"
            f"Program: {template.course_name}\n"
            f"Batch: {template.batch_label or template.name}\n"
            f"Official Result: {status.upper()}\n\n"
        )
        if status.lower() == "competent":
            msg_body += (
                "Congratulations! You have been certified as COMPETENT.\n"
                "You may now request your official Certificate of Competency / Assessment credentials "
                "through your VTIAC Student Portal under My Documents.\n\n"
            )
        else:
            msg_body += (
                "Your assessment rating has been evaluated as NOT YET COMPETENT.\n"
                "Please reach out to the Registrar's Office or your designated assessor for re-assessment details and schedules.\n\n"
            )
        msg_body += "Best regards,\nVTIAC Assessment & Certification Office"

        try:
            send_mail(
                subject=subject,
                message=msg_body,
                from_email=getattr(settings, "DEFAULT_FROM_EMAIL", "noreply@vtiac.online"),
                recipient_list=[recipient_email],
                fail_silently=False,
            )
            email_sent = True
        except Exception:
            email_sent = False
            email_error = "Server busy — email could not be sent."
    else:
        email_error = "No email address on file for this student."

    return JsonResponse(
        {
            "ok": True,
            "message": f"Assessment result ({status}) successfully saved for {first_name} {last_name}.",
            "emailSent": email_sent,
            "email_sent": email_sent,
            "recipient_email": recipient_email,
            "email_error": email_error,
            "batch": _serialize_batch_card(template),
        }
    )