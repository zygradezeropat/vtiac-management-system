from datetime import date
from django.contrib.auth.decorators import login_required
from django.http import JsonResponse
from django.shortcuts import render
from django.utils import timezone
from django.views.decorators.http import require_http_methods
from .models import InstitutionalCalendarEvent
from .services import landing_context
from .calendar_services import get_calendar_events_for_user


def landing(request):
    return render(request, "landing/index.html", landing_context())


def calendar_events_api(request):
    user = request.user if request.user.is_authenticated else None
    requested_role = (request.GET.get("role") or "").strip().lower()

    # Determine user's authentic role and scope
    effective_role = "student"
    can_see_all = False
    user_label = "Public / Guest"

    if user:
        session_role = (request.session.get("portal_role") or "").strip().lower()
        staff_profile = getattr(user, "staff_profile", None)
        staff_role = (staff_profile.role or "").strip().lower() if staff_profile else ""

        if user.is_superuser or staff_role == "admin" or session_role == "admin":
            effective_role = requested_role if requested_role in ("admin", "registrar", "trainer", "student", "candidate") else "admin"
            can_see_all = (effective_role in ("admin", "registrar"))
            user_label = "System Administrator (Full Access)" if effective_role == "admin" else f"Admin Preview ({effective_role.title()})"
        elif staff_role == "registrar" or session_role == "registrar":
            effective_role = "registrar"
            can_see_all = True
            user_label = "Registrar (Full Access)"
        elif staff_role == "cashier" or session_role == "cashier":
            effective_role = "cashier"
            can_see_all = True
            user_label = "Cashier Office"
        elif staff_role == "trainer" or session_role == "trainer":
            effective_role = "trainer"
            can_see_all = False
            user_label = f"Trainer: {user.get_full_name() or user.username}"
        else:
            from backend.student.services import is_assessment_only_user
            if is_assessment_only_user(user) or requested_role == "candidate":
                effective_role = "candidate"
                can_see_all = False
                user_label = f"Candidate: {user.get_full_name() or user.username}"
            else:
                effective_role = "student"
                can_see_all = False
                user_label = f"Student: {user.get_full_name() or user.username}"
    else:
        effective_role = requested_role or "student"
        can_see_all = False
        user_label = "Guest"

    events = get_calendar_events_for_user(user, role=effective_role)

    # Distinct programs for filter dropdown
    programs = sorted({
        e["course_name"] for e in events
        if e.get("course_name") and e.get("course_name") != "Institutional"
    })

    return JsonResponse({
        "ok": True,
        "role": effective_role,
        "can_see_all": can_see_all,
        "user_label": user_label,
        "programs": programs,
        "events": events,
    })


def _is_admin_calendar_editor(request) -> bool:
    user = getattr(request, "user", None)
    if not user or not user.is_authenticated:
        return False
    if user.is_superuser:
        return True
    from backend.accounts.services import require_portal_access
    return require_portal_access(request, "admin") is None


@login_required(login_url="/")
@require_http_methods(["POST"])
def calendar_event_save_api(request):
    if not _is_admin_calendar_editor(request):
        return JsonResponse({"error": "Only Admin users can create or edit calendar events."}, status=403)

    custom_id = (request.POST.get("custom_id") or "").strip()
    kind = (request.POST.get("kind") or "event").strip().lower()
    if kind not in (InstitutionalCalendarEvent.Kind.EVENT, InstitutionalCalendarEvent.Kind.ANNOUNCEMENT):
        kind = InstitutionalCalendarEvent.Kind.EVENT

    title = (request.POST.get("title") or "").strip()[:160]
    date_str = (request.POST.get("event_date") or "").strip()
    time_label = (request.POST.get("time_label") or "").strip()[:80]
    details = (request.POST.get("details") or "").strip()

    if not title:
        return JsonResponse({"error": "Title is required."}, status=400)
    try:
        parsed_date = date.fromisoformat(date_str)
    except ValueError:
        return JsonResponse({"error": "Please enter a valid date (YYYY-MM-DD)."}, status=400)

    if parsed_date < timezone.localdate():
        return JsonResponse(
            {"error": "Cannot create or schedule an event/announcement in the past. Please choose today or a future date."},
            status=400,
        )

    if custom_id:
        try:
            ev = InstitutionalCalendarEvent.objects.get(pk=int(custom_id))
        except (InstitutionalCalendarEvent.DoesNotExist, ValueError):
            return JsonResponse({"error": "Calendar item not found."}, status=404)
        ev.kind = kind
        ev.title = title
        ev.event_date = parsed_date
        ev.time_label = time_label
        ev.details = details
        ev.save(update_fields=["kind", "title", "event_date", "time_label", "details", "updated_at"])
    else:
        ev = InstitutionalCalendarEvent.objects.create(
            kind=kind,
            title=title,
            event_date=parsed_date,
            time_label=time_label,
            details=details,
            created_by=request.user,
        )

    return JsonResponse({"ok": True, "custom_id": ev.pk})


@login_required(login_url="/")
@require_http_methods(["POST"])
def calendar_event_delete_api(request):
    if not _is_admin_calendar_editor(request):
        return JsonResponse({"error": "Only Admin users can delete calendar events."}, status=403)

    custom_id = (request.POST.get("custom_id") or "").strip()
    if not custom_id:
        return JsonResponse({"error": "custom_id is required."}, status=400)
    try:
        ev = InstitutionalCalendarEvent.objects.get(pk=int(custom_id))
    except (InstitutionalCalendarEvent.DoesNotExist, ValueError):
        return JsonResponse({"error": "Calendar item not found."}, status=404)

    ev.delete()
    return JsonResponse({"ok": True})
