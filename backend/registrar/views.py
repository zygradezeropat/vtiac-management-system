from django.contrib.auth.decorators import login_required
from django.shortcuts import redirect, render
from django.http import JsonResponse
from backend.accounts.services import require_portal_access

from .services import (
    REGISTRAR_ROLE,
    module_page_context,
    module_template,
    normalize_module,
)



@login_required(login_url="/")
def dashboard_redirect(request):
    denied = require_portal_access(request, REGISTRAR_ROLE)
    if denied:
        return denied

    
    return redirect("registrar_module", module="dashboard")


@login_required(login_url="/")
def module_page(request, module):
    denied = require_portal_access(request, REGISTRAR_ROLE)
    if denied:
        return denied


    module = normalize_module(module)
    return render(
        request,
        module_template(module),
        module_page_context(module, request),
    )

@login_required(login_url="/")
def trainer_evaluations(request):
    return module_page(request, "trainer-evaluations")


@login_required(login_url="/")
def evaluation_criteria_api(request):
    denied = require_portal_access(request, REGISTRAR_ROLE)
    if denied:
        return denied
    from backend.trainer.evaluation import handle_evaluation_criteria_api
    return handle_evaluation_criteria_api(request)


@login_required(login_url="/")
def update_document_request_status(request):
    denied = require_portal_access(request, REGISTRAR_ROLE)
    if denied:
        return denied
    if request.method != "POST":
        return JsonResponse({"ok": False, "error": "Invalid request method."}, status=405)

    request_id = request.POST.get("request_id")
    new_status = request.POST.get("status")
    remarks = (request.POST.get("remarks") or "").strip()
    release_date_raw = (request.POST.get("release_date") or "").strip()

    if not request_id or not new_status:
        return JsonResponse({"ok": False, "error": "Request ID and Status are required."}, status=400)

    from backend.student.models import StudentDocumentRequest
    from backend.core.notification_service import create_notification, notify_users, registrar_users
    from backend.core.models import PortalNotification
    from datetime import datetime

    try:
        doc_req = StudentDocumentRequest.objects.get(id=request_id)
        if new_status in StudentDocumentRequest.Status.values:
            doc_req.status = new_status
            doc_req.remarks = remarks

            if release_date_raw:
                try:
                    doc_req.release_date = datetime.strptime(release_date_raw, "%Y-%m-%d").date()
                except ValueError:
                    pass

            doc_req.save()

            # 1. Create notification for student end
            email_attempted = False
            email_sent = False
            recipient_email = ""
            email_error = ""
            if doc_req.user:
                note_str = f" Note: {doc_req.remarks}" if doc_req.remarks else ""
                if new_status in ("ready", "completed"):
                    date_str = doc_req.release_date.strftime("%B %d, %Y") if doc_req.release_date else "soon"
                    create_notification(
                        doc_req.user,
                        category=PortalNotification.Category.DOCUMENTS_RELEASED,
                        title="Document Ready for Pick-Up",
                        message=f"Your requested document '{doc_req.document_name}' is ready! Pick-up / Claim Date: {date_str}.{note_str}",
                        link_url="/dashboard/student/documents/",
                        related_profile_id=doc_req.profile_id,
                    )
                    from backend.student.enrollment_notifications import (
                        PORTAL_BASE_URL,
                        _resolve_recipient_email,
                        send_registrar_action_email,
                    )

                    student_name = doc_req.user.get_full_name() or doc_req.user.email or "Student"
                    recipient_email = _resolve_recipient_email(doc_req.profile, user=doc_req.user)
                    email_attempted = True
                    email_sent, email_error = send_registrar_action_email(
                        recipient_email,
                        subject=f"Document Ready for Pick-Up: {doc_req.document_name} — VTIAC",
                        student_name=student_name,
                        badge_label="Document Ready",
                        body_text=f"Your requested document '{doc_req.document_name}' is ready for pick-up. Claim Date: {date_str}.",
                        reason_text=doc_req.remarks or "",
                        is_rejected=False,
                        action_url=f"{PORTAL_BASE_URL}/dashboard/student/documents/",
                        action_label="View Document Requests",
                    )
                elif new_status == "processing":
                    create_notification(
                        doc_req.user,
                        category=PortalNotification.Category.DOCUMENT_APPROVED,
                        title="Document Request Approved & Processing",
                        message=f"Your request for '{doc_req.document_name}' has been approved and is now being processed by the Registrar.{note_str}",
                        link_url="/dashboard/student/documents/",
                        related_profile_id=doc_req.profile_id,
                    )
                elif new_status == "rejected":
                    msg = f"Your request for '{doc_req.document_name}' was not approved."
                    if doc_req.remarks:
                        msg += f" Reason: {doc_req.remarks}"
                    create_notification(
                        doc_req.user,
                        category=PortalNotification.Category.DOCUMENT_REJECTED,
                        title="Document Request Rejected",
                        message=msg,
                        link_url="/dashboard/student/documents/",
                        related_profile_id=doc_req.profile_id,
                    )
                    from backend.student.enrollment_notifications import (
                        PORTAL_BASE_URL,
                        _resolve_recipient_email,
                        send_registrar_action_email,
                    )

                    student_name = doc_req.user.get_full_name() or doc_req.user.email or "Student"
                    recipient_email = _resolve_recipient_email(doc_req.profile, user=doc_req.user)
                    email_attempted = True
                    email_sent, email_error = send_registrar_action_email(
                        recipient_email,
                        subject=f"Document Request Rejected: {doc_req.document_name} — VTIAC",
                        student_name=student_name,
                        badge_label="Document Request Rejected",
                        body_text=f"Your request for '{doc_req.document_name}' was not approved by the Registrar Office.",
                        reason_text=doc_req.remarks or "Please check your request details or contact the Registrar Office.",
                        is_rejected=True,
                        action_url=f"{PORTAL_BASE_URL}/dashboard/student/documents/",
                        action_label="Open Document Requests",
                    )
                elif new_status == "pending":
                    create_notification(
                        doc_req.user,
                        category=PortalNotification.Category.GENERAL,
                        title="Document Request Status: Pending",
                        message=f"Your request for '{doc_req.document_name}' is pending review by the Registrar.",
                        link_url="/dashboard/student/documents/",
                        related_profile_id=doc_req.profile_id,
                    )

            # 2. Create notification for Registrar end (acting user + registrar staff)
            student_name = (
                doc_req.user.get_full_name() if doc_req.user else ""
            ) or (doc_req.profile and f"{doc_req.profile.first_name} {doc_req.profile.last_name}") or "Student"
            status_display = doc_req.get_status_display()
            date_info = f" (Claim Date: {doc_req.release_date.strftime('%b %d, %Y')})" if doc_req.release_date else ""
            reg_recipients = set(registrar_users())
            if request.user and request.user.is_authenticated:
                reg_recipients.add(request.user)
            notify_users(
                reg_recipients,
                category=PortalNotification.Category.GENERAL,
                title=f"Document Request Updated ({status_display})",
                message=f"Request for '{doc_req.document_name}' ({student_name}) updated to {status_display}.{date_info}",
                link_url="/dashboard/registrar/document-requests/",
                related_profile_id=doc_req.profile_id,
            )

            return JsonResponse({
                "ok": True,
                "message": f"Document request status updated to {doc_req.get_status_display()}.",
                "id": doc_req.id,
                "status": doc_req.status,
                "status_display": doc_req.get_status_display(),
                "release_date": doc_req.release_date.strftime("%B %d, %Y") if doc_req.release_date else "",
                "email_attempted": email_attempted,
                "email_sent": email_sent,
                "recipient_email": recipient_email,
                "email_error": email_error,
            })
        else:
            return JsonResponse({"ok": False, "error": "Invalid status option."}, status=400)
    except StudentDocumentRequest.DoesNotExist:
        return JsonResponse({"ok": False, "error": "Document request not found."}, status=404)