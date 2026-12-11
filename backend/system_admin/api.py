"""System admin JSON API."""

import io
import json

from django.contrib.auth.decorators import login_required
from django.http import JsonResponse
from django.views.decorators.http import require_GET, require_http_methods

from backend.accounts.services import require_portal_access

from .programs import (
    create_program,
    system_settings_payload,
    update_program,
    update_system_settings,
)
from .services import ADMIN_ROLE
from .user_management import (
    create_trainer_staff_user,
    create_user,
    list_users,
    reset_user_password,
    update_user,
)


def _json_body(request):
    try:
        return json.loads(request.body.decode("utf-8") or "{}")
    except json.JSONDecodeError:
        return None


def _admin_access(request):
    denied = require_portal_access(request, ADMIN_ROLE)
    if denied:
        return denied
    return None


@login_required(login_url="/")
@require_GET
def users_list(request):
    denied = _admin_access(request)
    if denied:
        return denied

    result = list_users(
        search=request.GET.get("q", ""),
        account_type=request.GET.get("account_type", ""),
        role=request.GET.get("role", ""),
        sort=request.GET.get("sort", "name_asc"),
        page=request.GET.get("page", 1),
    )
    return JsonResponse(result)


@login_required(login_url="/")
@require_http_methods(["POST"])
def users_create(request):
    denied = _admin_access(request)
    if denied:
        return denied

    data = _json_body(request)
    if data is None:
        return JsonResponse({"error": "Invalid JSON body."}, status=400)

    account_type = (data.get("account_type") or "").strip().lower()
    role = (data.get("role") or "").strip().lower()

    try:
        if account_type == "staff" and role == "trainer":
            user = create_trainer_staff_user(data.get("trainer") or data)
        else:
            user = create_user(
                account_type=account_type,
                email=data.get("email"),
                first_name=data.get("first_name"),
                last_name=data.get("last_name"),
                password=data.get("password"),
                role=role,
                additional_roles=data.get("additional_roles"),
                substitute_duration=data.get("substitute_duration"),
                expires_at=data.get("expires_at"),
                acting_user=request.user,
            )
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)

    return JsonResponse({"ok": True, "user": user}, status=201)


@login_required(login_url="/")
@require_http_methods(["PATCH", "PUT"])
def users_update(request, user_id):
    denied = _admin_access(request)
    if denied:
        return denied

    data = _json_body(request)
    if data is None:
        return JsonResponse({"error": "Invalid JSON body."}, status=400)

    if user_id == request.user.id and data.get("is_active") is False:
        return JsonResponse({"error": "You cannot deactivate your own account."}, status=400)

    try:
        user = update_user(
            user_id,
            email=data.get("email"),
            first_name=data.get("first_name"),
            last_name=data.get("last_name"),
            role=data.get("role"),
            is_active=data.get("is_active"),
            qualifications=data.get("qualifications"),
            additional_roles=data.get("additional_roles"),
            substitute_duration=data.get("substitute_duration"),
            expires_at=data.get("expires_at"),
            acting_user=request.user,
        )
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)

    return JsonResponse({"ok": True, "user": user})


@login_required(login_url="/")
@require_http_methods(["POST"])
def users_reset_password(request, user_id):
    denied = _admin_access(request)
    if denied:
        return denied

    data = _json_body(request)
    if data is None:
        return JsonResponse({"error": "Invalid JSON body."}, status=400)

    try:
        reset_user_password(user_id, data.get("password"))
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)

    return JsonResponse({"ok": True})


@login_required(login_url="/")
@require_GET
def system_settings_get(request):
    denied = _admin_access(request)
    if denied:
        return denied
    return JsonResponse(system_settings_payload())


@login_required(login_url="/")
@require_http_methods(["PATCH", "PUT"])
def system_settings_update(request):
    denied = _admin_access(request)
    if denied:
        return denied

    data = _json_body(request)
    if data is None:
        return JsonResponse({"error": "Invalid JSON body."}, status=400)

    try:
        settings = update_system_settings(
            fiscal_year_label=data.get("fiscal_year_label"),
            registration_fee=data.get("registration_fee"),
            enrollment_open=data.get("enrollment_open"),
            min_batch_students=data.get("min_batch_students"),
            max_batch_students=data.get("max_batch_students"),
            evaluation_enabled=data.get("evaluation_enabled"),
            evaluation_start_date=data.get("evaluation_start_date"),
            evaluation_end_date=data.get("evaluation_end_date"),
            evaluation_instructions=data.get("evaluation_instructions"),
            user=request.user,
        )
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)

    return JsonResponse({"ok": True, "settings": settings})


@login_required(login_url="/")
@require_http_methods(["POST"])
def programs_create(request):
    denied = _admin_access(request)
    if denied:
        return denied

    data = _json_body(request)
    if data is None:
        return JsonResponse({"error": "Invalid JSON body."}, status=400)

    try:
        program = create_program(
            name=data.get("name"),
            training_fee=data.get("training_fee"),
            min_batch_students=data.get("min_batch_students"),
            max_batch_students=data.get("max_batch_students"),
            sort_order=data.get("sort_order"),
            is_active=data.get("is_active", True),
            competencies=data.get("competencies"),
        )
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)

    return JsonResponse({"ok": True, "program": program}, status=201)


@login_required(login_url="/")
@require_http_methods(["PATCH", "PUT"])
def programs_update(request, program_id):
    denied = _admin_access(request)
    if denied:
        return denied

    data = _json_body(request)
    if data is None:
        return JsonResponse({"error": "Invalid JSON body."}, status=400)

    try:
        program = update_program(
            program_id,
            name=data.get("name"),
            training_fee=data.get("training_fee"),
            min_batch_students=data.get("min_batch_students"),
            max_batch_students=data.get("max_batch_students"),
            sort_order=data.get("sort_order"),
            is_active=data.get("is_active"),
            competencies=data.get("competencies"),
        )
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)

    return JsonResponse({"ok": True, "program": program})


@login_required(login_url="/")
@require_http_methods(["DELETE", "POST"])
def programs_delete(request, program_id):
    from .programs import delete_program

    denied = _admin_access(request)
    if denied:
        return denied

    try:
        delete_program(program_id)
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)

    return JsonResponse({"ok": True})


@login_required(login_url="/")
@require_http_methods(["GET", "POST", "PUT"])
def program_competencies_manage(request, program_id):
    from .programs import list_program_competencies, save_program_competencies

    denied = _admin_access(request)
    if denied:
        return denied

    if request.method == "GET":
        try:
            competencies = list_program_competencies(program_id)
            return JsonResponse({"ok": True, "competencies": competencies})
        except ValueError as exc:
            return JsonResponse({"error": str(exc)}, status=404)

    data = _json_body(request)
    if data is None or "competencies" not in data:
        return JsonResponse({"error": "Invalid JSON body, competencies array required."}, status=400)

    try:
        saved = save_program_competencies(program_id, data.get("competencies", []))
        return JsonResponse({"ok": True, "competencies": saved, "message": "Competencies updated successfully."})
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)


@login_required(login_url="/")
@require_http_methods(["GET"])
def competencies_library(request):
    from .programs import get_competency_library

    denied = _admin_access(request)
    if denied:
        return denied

    library = get_competency_library()
    return JsonResponse({"ok": True, "library": library})


@login_required(login_url="/")
@require_GET
def schedules_list(request):
    from .schedules import list_schedules

    denied = _admin_access(request)
    if denied:
        return denied

    schedules = list_schedules()
    return JsonResponse({"ok": True, "schedules": schedules})


@require_GET
def public_schedules_list(request):
    from .schedules import enrollment_schedule_options

    options = enrollment_schedule_options()
    return JsonResponse({"ok": True, "schedules": options})


@login_required(login_url="/")
@require_http_methods(["POST"])
def schedules_create(request):
    from .schedules import create_schedule

    denied = _admin_access(request)
    if denied:
        return denied

    data = _json_body(request)
    if data is None:
        return JsonResponse({"error": "Invalid JSON body."}, status=400)

    try:
        schedule = create_schedule(
            name=data.get("name"),
            days=data.get("days", ""),
            time_slot=data.get("time_slot", ""),
            code=data.get("code", ""),
            sort_order=data.get("sort_order"),
            is_active=data.get("is_active", True),
        )
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)

    return JsonResponse({"ok": True, "schedule": schedule}, status=201)


@login_required(login_url="/")
@require_http_methods(["PATCH", "PUT"])
def schedules_update(request, schedule_id):
    from .schedules import update_schedule

    denied = _admin_access(request)
    if denied:
        return denied

    data = _json_body(request)
    if data is None:
        return JsonResponse({"error": "Invalid JSON body."}, status=400)

    try:
        schedule = update_schedule(
            schedule_id,
            name=data.get("name"),
            days=data.get("days"),
            time_slot=data.get("time_slot"),
            code=data.get("code"),
            sort_order=data.get("sort_order"),
            is_active=data.get("is_active"),
        )
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)

    return JsonResponse({"ok": True, "schedule": schedule})


@login_required(login_url="/")
@require_http_methods(["DELETE", "POST"])
def schedules_delete(request, schedule_id):
    from .schedules import delete_schedule

    denied = _admin_access(request)
    if denied:
        return denied

    try:
        delete_schedule(schedule_id)
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)

    return JsonResponse({"ok": True})


@login_required(login_url="/")
@require_GET
def assessments_list(request):
    from .assessments import list_assessments

    denied = _admin_access(request)
    if denied:
        return denied

    items = list_assessments()
    return JsonResponse({"ok": True, "assessments": items})


@login_required(login_url="/")
@require_http_methods(["POST"])
def assessments_create(request):
    from .assessments import create_assessment

    denied = _admin_access(request)
    if denied:
        return denied

    data = _json_body(request)
    if data is None:
        return JsonResponse({"error": "Invalid JSON body."}, status=400)

    try:
        assessment = create_assessment(
            name=data.get("name"),
            assessment_fee=data.get("assessment_fee"),
            sort_order=data.get("sort_order"),
            is_active=data.get("is_active", True),
            competencies=data.get("competencies"),
        )
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)

    return JsonResponse({"ok": True, "assessment": assessment}, status=201)


@login_required(login_url="/")
@require_http_methods(["PATCH", "PUT"])
def assessments_update(request, assessment_id):
    from .assessments import update_assessment

    denied = _admin_access(request)
    if denied:
        return denied

    data = _json_body(request)
    if data is None:
        return JsonResponse({"error": "Invalid JSON body."}, status=400)

    try:
        assessment = update_assessment(
            assessment_id,
            name=data.get("name"),
            assessment_fee=data.get("assessment_fee"),
            sort_order=data.get("sort_order"),
            is_active=data.get("is_active"),
            competencies=data.get("competencies"),
        )
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)

    return JsonResponse({"ok": True, "assessment": assessment})


@login_required(login_url="/")
@require_http_methods(["GET", "POST"])
def assessments_competencies(request, assessment_id):
    from .assessments import list_assessment_competencies, save_assessment_competencies

    denied = _admin_access(request)
    if denied:
        return denied

    if request.method == "GET":
        try:
            comps = list_assessment_competencies(assessment_id)
            return JsonResponse({"ok": True, "competencies": comps})
        except ValueError as exc:
            return JsonResponse({"error": str(exc)}, status=404)

    # POST: Save competencies for assessment
    data = _json_body(request)
    if data is None or "competencies" not in data or not isinstance(data["competencies"], list):
        return JsonResponse({"error": "Invalid competencies payload."}, status=400)

    try:
        updated_comps = save_assessment_competencies(assessment_id, data["competencies"])
        return JsonResponse({"ok": True, "competencies": updated_comps})
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)


@login_required(login_url="/")
@require_http_methods(["DELETE", "POST"])
def assessments_delete(request, assessment_id):
    from .assessments import delete_assessment

    denied = _admin_access(request)
    if denied:
        return denied

    try:
        delete_assessment(assessment_id)
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)

    return JsonResponse({"ok": True})


@login_required(login_url="/")
@require_http_methods(["POST"])
def extract_competencies_from_pdf(request):
    denied = _admin_access(request)
    if denied:
        return denied

    uploaded_file = request.FILES.get("pdf_file") or request.FILES.get("file")
    if not uploaded_file:
        return JsonResponse({"error": "No PDF file was uploaded."}, status=400)

    filename = (uploaded_file.name or "").lower()
    if not filename.endswith(".pdf"):
        return JsonResponse({"error": "Uploaded file must be a valid PDF document (.pdf)."}, status=400)

    if uploaded_file.size > 30 * 1024 * 1024:
        return JsonResponse({"error": "PDF file is too large (maximum 30MB allowed)."}, status=400)

    try:
        from .pdf_extractor import extract_competencies_from_pdf_stream

        file_bytes = io.BytesIO(uploaded_file.read())
        extracted_data = extract_competencies_from_pdf_stream(file_bytes)
        return JsonResponse({"ok": True, **extracted_data})
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)
    except Exception as exc:
        return JsonResponse({"error": f"Failed to parse PDF document: {str(exc)}"}, status=500)


@login_required(login_url="/")
@require_GET
def touch_logs_api(request):
    denied = _admin_access(request)
    if denied:
        return denied

    from .touch_logger import get_touch_logs_page_context, serialize_touch_log

    ctx = get_touch_logs_page_context(request)
    items = [serialize_touch_log(l) for l in ctx["touch_logs"]]
    return JsonResponse({
        "items": items,
        "total_count": ctx["total_count"],
        "cashier_count": ctx["cashier_count"],
        "registrar_count": ctx["registrar_count"],
        "admin_count": ctx["admin_count"],
        "page": ctx["touch_logs"].number,
        "num_pages": ctx["touch_logs"].paginator.num_pages,
        "has_next": ctx["touch_logs"].has_next(),
        "has_previous": ctx["touch_logs"].has_previous(),
    })


@login_required(login_url="/")
def evaluation_criteria_api(request):
    denied = _admin_access(request)
    if denied:
        return denied
    from backend.trainer.evaluation import handle_evaluation_criteria_api
    return handle_evaluation_criteria_api(request)


