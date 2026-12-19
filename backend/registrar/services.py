"""Registrar portal page context (plain Django)."""

import json

REGISTRAR_ROLE = "registrar"

# Order preserved for sidebar display
REGISTRAR_MODULE_ORDER = (
    "dashboard",
    "student",
    "enrollment",
    "document-requests",
    "batching-scheduling",
    "finalized-batches",
    "scholarship",
    "egace-table",
    "trainer-evaluations",
    "reports",
    "settings",
)

REGISTRAR_MODULES = {
    "dashboard": {
        "label": "Dashboard",
        "icon_bi": "bi-grid-1x2-fill",
        "title": "Registrar Dashboard",
        "subtitle": "Manage student enrollment and registrar operations",
        "template": "registrar/dashboard.html",
    },
    "student": {
        "label": "Students",
        "icon_bi": "bi-people-fill",
        "title": "Student List",
        "subtitle": "View and manage all registered students",
        "template": "registrar/student.html",
    },
    "enrollment": {
        "label": "Enrollment",
        "icon_bi": "bi-person-check-fill",
        "badge_class": "registrar-badge-danger",
        "title": "Pending Enrollment Approval",
        "subtitle": "Review and approve students who have made payments",
        "template": "registrar/enrollment.html",
    },
    "document-requests": {
        "label": "Document Requests",
        "icon_bi": "bi-file-earmark-text-fill",
        "badge_class": "registrar-badge-danger",
        "title": "Document Requests",
        "subtitle": "View, process, and approve official document requests submitted by students",
        "template": "registrar/document_requests.html",
    },

    "batching-scheduling": {
        "label": "Batching & Scheduling",
        "icon_bi": "bi-calendar-week",
        "title": "Batching & Scheduling Management",
        "subtitle": "Institutional training schedules and national competency (EGACE) assessment batches",
        "template": "registrar/batching_scheduling.html",
    },
    "finalized-batches": {
        "label": "Finalized Batches",
        "icon_bi": "bi-trophy",
        "title": "Finalized Batches",
        "subtitle": "View, edit, and finalize schedule batches saved from Batching & Scheduling",
        "template": "registrar/finalized_batches.html",
    },
    "scholarship": {
        "label": "Scholarship",
        "icon_bi": "bi-mortarboard",
        "title": "Scholarship Management",
        "subtitle": "Upload sponsor lists, parse Excel or PDF files, and integrate scholar records",
        "template": "registrar/scholarship.html",
    },
    "egace-table": {
        "label": "E.G.A.C.E Table",
        "icon_bi": "bi-table",
        "title": "E.G.A.C.E Table",
        "subtitle": "Enrolled · Graduate · Assessment · Certificate · Employment tracking",
        "template": "registrar/egace_table.html",
    },
    "assessment-grading": {
        "label": "Assessment Exam",
        "icon_bi": "bi-clipboard-check-fill",
        "title": "National Assessment Examination Grading",
        "subtitle": "Grade national competency assessment exams for scheduled batches and candidates",
        "template": "registrar/assessment_grading.html",
    },
    "trainer-evaluations": {
        "label": "Trainer Evaluations",
        "icon_bi": "bi-person-check-fill",
        "title": "Trainer Evaluations",
        "subtitle": "View trainer evaluations",
        "template": "registrar/trainer_evaluation_reports.html",
    },
    "reports": {
        "label": "Reports",
        "icon_bi": "bi-bar-chart-line-fill",
        "title": "Registrar Reports",
        "subtitle": "View annual enrollment statistics and course distribution",
        "template": "registrar/reports.html",
    },
    "settings": {
        "label": "Settings",
        "icon_bi": "bi-gear-fill",
        "title": "Settings",
        "subtitle": "Manage your profile and account security",
        "template": "registrar/settings.html",
    },
}

MODULE_ALIASES = {
    "students": "student",
    "assessment-grading": "finalized-batches",
}

ALLOWED_MODULES = frozenset(REGISTRAR_MODULES.keys())


def batching_trainers_payload():
    """Approved trainer accounts with declared program qualifications."""
    from backend.trainer.models import TrainerAccountRequest

    trainers = []
    rows = TrainerAccountRequest.objects.filter(
        status=TrainerAccountRequest.Status.APPROVED
    ).order_by("last_name", "first_name")
    for row in rows:
        name = " ".join(
            part for part in [row.first_name, row.middle_name, row.last_name] if part
        ).strip()
        quals = row.qualifications if isinstance(row.qualifications, list) else []
        normalized = [q.strip() for q in quals if isinstance(q, str) and q.strip()]
        if row.other_qualification:
            normalized.append(f"Other: {row.other_qualification.strip()}")
        trainers.append(
            {
                "id": str(row.id),
                "name": name or row.email,
                "email": row.email,
                "qualifications": normalized,
            }
        )
    return trainers


def registrar_route(slug):
    return f"/registrar/{slug}/"


def pending_document_requests_count():
    try:
        from backend.student.models import StudentDocumentRequest

        return StudentDocumentRequest.objects.filter(
            status=StudentDocumentRequest.Status.PENDING
        ).count()
    except Exception:
        return 0


def registrar_sidebar():
    from .pending_enrollment import pending_enrollment_count

    pending_count = pending_enrollment_count()
    doc_pending_count = pending_document_requests_count()
    menu = []
    for slug in REGISTRAR_MODULE_ORDER:
        meta = REGISTRAR_MODULES[slug]
        item = {
            "label": meta["label"],
            "route": registrar_route(slug),
            "icon_bi": meta.get("icon_bi", "bi-circle"),
        }
        badge = meta.get("badge")
        if slug == "enrollment" and pending_count:
            badge = str(pending_count)
        elif slug == "document-requests" and doc_pending_count:
            badge = str(doc_pending_count)
        if badge:
            item["badge"] = badge
            item["badge_class"] = meta.get("badge_class", "bg-secondary")
        menu.append(item)
    return menu


def normalize_module(module):
    module = (module or "dashboard").lower()
    module = MODULE_ALIASES.get(module, module)
    if module not in ALLOWED_MODULES:
        return "dashboard"
    return module


def module_meta(module):
    return REGISTRAR_MODULES[normalize_module(module)]


def settings_profile_defaults(user):
    """Profile fields for the settings form (User + StaffAccountProfile)."""
    from backend.core.staff_settings import staff_settings_profile

    return staff_settings_profile(user)


def module_page_context(module, request=None):
    module = normalize_module(module)
    meta = REGISTRAR_MODULES[module]
    ctx = {
        "module": module,
        "active_menu": meta["label"],
        "page_title": meta.get("title", meta["label"]),
        "page_subtitle": meta.get("subtitle", ""),
        "sidebar_menu": registrar_sidebar(),
        "logout_class": "text-red-600 hover:bg-red-50",
    }
    if module == "document-requests":
        from backend.student.models import StudentDocumentRequest

        requests_qs = StudentDocumentRequest.objects.select_related("user", "profile").order_by("-requested_at")
        req_list = []
        for r in requests_qs:
            student_name = r.user.get_full_name() or r.user.email
            if r.profile:
                parts = [p for p in [r.profile.last_name, r.profile.first_name] if p]
                if parts:
                    student_name = ", ".join(parts)
            program_name = r.profile.selected_program if r.profile else "N/A"

            req_list.append({
                "id": r.id,
                "student_name": student_name,
                "student_email": r.user.email,
                "program_name": program_name,
                "document_name": r.document_name,
                "purpose": r.purpose or "Personal Record",
                "status": r.status,
                "status_display": r.get_status_display(),
                "remarks": r.remarks or "",
                "release_date": r.release_date.strftime("%B %d, %Y") if r.release_date else "",
                "release_date_iso": r.release_date.strftime("%Y-%m-%d") if r.release_date else "",
                "requested_at": r.requested_at.strftime("%B %d, %Y %I:%M %p"),
                "raw_requested_at": r.requested_at.isoformat() if r.requested_at else "",
            })
        ctx["document_requests"] = req_list
        ctx["total_requests"] = len(req_list)
        ctx["pending_requests"] = sum(1 for x in req_list if x["status"] == "pending")
        ctx["processing_requests"] = sum(1 for x in req_list if x["status"] == "processing")
        ctx["ready_requests"] = sum(1 for x in req_list if x["status"] in ("ready", "completed"))
        ctx["document_requests_json"] = json.dumps(req_list)

    if module == "reports":
        from backend.trainer.egace_progress import build_registrar_egace_rows
        from backend.registrar.models import RegistrarScheduleTemplate
        from backend.student.models import StudentRegistration
        from backend.cashier.models import CashierPayment
        from django.db.models import Count, Sum

        egace_rows = build_registrar_egace_rows()
        templates_qs = RegistrarScheduleTemplate.objects.all().order_by("course_name", "id")
        batch_reports = []
        for t in templates_qs:
            t_students = t.students_snapshot if isinstance(t.students_snapshot, list) else []
            t_refs = {s.get("referenceId") for s in t_students if s.get("referenceId")}
            t_names = {s.get("fullName", "").strip().lower() for s in t_students if s.get("fullName")}
            matched_egace = [
                r for r in egace_rows
                if r.get("referenceId") in t_refs or r.get("studentName", "").strip().lower() in t_names
            ]

            # Modality: Scholars if any student has a scholarship / is scholar
            has_scholar = any(
                s.get("scholarship") or s.get("scholarshipType") or s.get("scholarship_type")
                for s in t_students
            )
            modality = "SCHOLARS" if has_scholar else "NON-SCHOLARS"

            clean_batch = t.batch_label or f"Batch {t.id}"
            if "·" in clean_batch:
                clean_batch = clean_batch.split("·")[-1].strip()

            start_iso = t.available_from.strftime("%Y-%m-%d") if t.available_from else (t.created_at.strftime("%Y-%m-%d") if t.created_at else "")
            end_iso = t.available_until.strftime("%Y-%m-%d") if t.available_until else ""
            b_year = t.available_from.year if t.available_from else (t.created_at.year if t.created_at else 2026)
            b_month = t.available_from.month if t.available_from else (t.created_at.month if t.created_at else 11)

            batch_reports.append({
                "id": t.id,
                "course_name": t.course_name,
                "batch_label": clean_batch,
                "modality": modality,
                "trainer_name": t.trainer_name or "Assigned Trainer",
                "examiner_name": t.examiner_name or "TESDA Assessor",
                "start_date": t.available_from.strftime("%m/%d/%Y") if t.available_from else "—",
                "end_date": t.available_until.strftime("%m/%d/%Y") if t.available_until else "—",
                "start_date_iso": start_iso,
                "end_date_iso": end_iso,
                "year": b_year,
                "month": b_month,
                "academic_year": t.academic_year,
                "assessment_date": t.assessment_at.strftime("%m/%d/%Y") if t.assessment_at else "TBA",
                "status": t.get_status_display(),
                "students_count": len(t_students),
                "graduates": sum(1 for r in matched_egace if r.get("graduate")),
                "assessed": sum(1 for r in matched_egace if r.get("assessment")),
                "certified": sum(1 for r in matched_egace if r.get("certificate")),
                "employed": sum(1 for r in matched_egace if r.get("employment")),
            })

        by_status = list(StudentRegistration.objects.values("status").annotate(count=Count("id")))
        by_program = list(StudentRegistration.objects.values("selected_program").annotate(count=Count("id")).order_by("-count"))
        enrollment_stats = {
            "total": StudentRegistration.objects.count(),
            "by_status": by_status,
            "by_program": by_program,
        }

        payments_agg = CashierPayment.objects.aggregate(total=Sum("paid_amount"), count=Count("id"))
        payment_stats = {
            "total_collected": float(payments_agg["total"] or 0),
            "count": payments_agg["count"] or 0,
        }

        ctx["reports_egace_data_json"] = egace_rows
        ctx["reports_batches_data_json"] = batch_reports
        ctx["reports_enrollment_data_json"] = enrollment_stats
        ctx["reports_payments_data_json"] = payment_stats

    if module == "egace-table":
        from django.urls import reverse

        from backend.trainer.egace_records import egace_rows_for_registrar

        ctx["trainer_egace_seed_json"] = json.dumps(egace_rows_for_registrar())
        ctx["egace_config_json"] = json.dumps(
            {
                "employment_url": reverse("registrar_egace_set_employment"),
                "certificate_url": reverse("registrar_egace_set_certificate"),
                "graduate_url": reverse("registrar_egace_set_graduate"),
                "assessment_result_url": reverse("registrar_egace_set_assessment_result"),
            }
        )
    if module == "assessment-grading":
        from django.urls import reverse
        from .assessment_exam_api import build_assessment_grading_context

        grading_data = build_assessment_grading_context()
        ctx["assessment_grading_data_json"] = json.dumps(grading_data)
        ctx["grading_config_json"] = json.dumps(
            {
                "save_url": reverse("registrar_assessment_grading_save"),
                "data_url": reverse("registrar_assessment_grading_data"),
            }
        )
        ctx["programs"] = grading_data["programs"]
        ctx["today_formatted"] = grading_data["today_formatted"]
    if module == "scholarship":
        from .scholarship_registry import (
            scholarship_enrolled_scholars,
            scholarship_masterlist_records,
            scholarship_student_registry,
        )

        ctx["scholarship_registry_json"] = json.dumps(scholarship_student_registry())
        ctx["scholarship_scholars_json"] = json.dumps(scholarship_enrolled_scholars())
        ctx["scholarship_masterlist_json"] = json.dumps(scholarship_masterlist_records())
    if module == "trainer-evaluations":
        from django.contrib.auth import get_user_model
        from django.db.models import Avg
        from backend.core.models import StaffProfile
        from backend.registrar.models import RegistrarScheduleTemplate
        from backend.trainer.evaluation import get_trainer_evaluation_summary
        from backend.trainer.models import TrainerEvaluation, TrainerAccountRequest

        User = get_user_model()
        trainers = list(
            User.objects.filter(staff_profile__role=StaffProfile.Role.TRAINER).order_by("first_name", "last_name")
        )
        total_trainers = len(trainers)
        evals = TrainerEvaluation.objects.all()
        total_evaluations = evals.count()
        evaluated_trainers = User.objects.filter(
            staff_profile__role=StaffProfile.Role.TRAINER,
            received_evaluations__isnull=False,
        ).distinct().count()

        avg_res = evals.aggregate(avg=Avg("overall_rating"))["avg"]
        avg_rating_display = f"{avg_res:.1f}" if avg_res is not None else "—"

        all_templates = list(RegistrarScheduleTemplate.objects.all())

        trainer_rows = []
        programs_set = set()
        batches_set = set()

        for t in trainers:
            t_evals = evals.filter(trainer=t)
            full_name = t.get_full_name() or t.email
            summary = get_trainer_evaluation_summary(t)

            assigned_program = ""
            assigned_batch = ""

            if t_evals.exists():
                first_ev = t_evals.first()
                assigned_program = first_ev.course_name
                assigned_batch = first_ev.batch_label

            if not assigned_program:
                t_name_clean = full_name.strip().lower()
                for tmpl in all_templates:
                    tmpl_trainer = (tmpl.trainer_name or "").strip().lower()
                    if tmpl_trainer and (tmpl_trainer == t_name_clean or t_name_clean in tmpl_trainer or tmpl_trainer in t_name_clean):
                        assigned_program = tmpl.course_name
                        assigned_batch = tmpl.batch_label
                        break

            if not assigned_program:
                req = TrainerAccountRequest.objects.filter(email__iexact=t.email).first()
                if req and req.qualifications:
                    assigned_program = req.qualifications[0]
                    assigned_batch = "AY 2026–2027 · Batch 1"

            if not assigned_program:
                assigned_program = "Automotive Servicing NC I"
            if not assigned_batch:
                assigned_batch = "AY 2026–2027 · Batch 1"

            programs_set.add(assigned_program)
            batches_set.add(assigned_batch)

            t_count = t_evals.count()
            if t_count > 0:
                t_avg = t_evals.aggregate(avg=Avg("overall_rating"))["avg"] or 0
                rating_str = f"★ {t_avg:.1f}"
                rating_badge_class = "bg-success text-white" if t_avg >= 4.0 else "bg-warning text-dark"
                has_eval = True
            else:
                rating_str = "No evaluations"
                rating_badge_class = "bg-secondary text-white"
                has_eval = False

            trainer_rows.append({
                "id": str(t.id),
                "name": full_name,
                "email": t.email,
                "program": assigned_program,
                "batch": assigned_batch,
                "student_count": t_count,
                "rating": rating_str,
                "rating_badge_class": rating_badge_class,
                "has_eval": has_eval,
                "overall_rating": summary.get("overall_rating", "0.0"),
                "summary_scores": summary.get("summary_scores", []),
                "feedback_list": summary.get("feedback_list", []),
            })

        for tmpl in all_templates:
            if tmpl.course_name:
                programs_set.add(tmpl.course_name)
            if tmpl.batch_label:
                batches_set.add(tmpl.batch_label)

        ctx.update({
            "eval_total_trainers": total_trainers,
            "eval_evaluated_trainers": evaluated_trainers,
            "eval_avg_rating": avg_rating_display,
            "eval_total_count": total_evaluations,
            "eval_trainer_rows": trainer_rows,
            "eval_trainer_rows_json": json.dumps(trainer_rows, default=str),
            "eval_filter_programs": sorted(list(programs_set)),
            "eval_filter_batches": sorted(list(batches_set)),
        })
    if module == "settings":
        user = getattr(request, "user", None) if request else None
        profile = settings_profile_defaults(user)
        ctx["settings_profile"] = profile
        ctx["settings_address_json"] = json.dumps(profile.get("address", {}))
    if module in ("enrollment", "batching-scheduling"):
        from backend.student.enrollment_workflow import ENROLLMENT_PIPELINE

        ctx["enrollment_pipeline_json"] = json.dumps(list(ENROLLMENT_PIPELINE))
    if module == "batching-scheduling":
        from .batching_api import batching_courses_payload, batching_templates_payload
        from .pending_enrollment import pending_enrollments_payload
        from backend.system_admin.models import SystemSettings

        sys_settings = SystemSettings.load()
        ctx["batching_trainers"] = batching_trainers_payload()
        ctx["batching_courses"] = batching_courses_payload()
        ctx["batching_templates"] = batching_templates_payload()
        ctx["pending_enrollments"] = pending_enrollments_payload(request)
        ctx["batching_slots_config"] = {
            "minStudents": int(sys_settings.min_batch_students or 3),
            "maxStudents": int(sys_settings.max_batch_students or 25),
        }
    if module == "enrollment":
        from .pending_enrollment import pending_enrollment_count, pending_enrollments_payload

        # Pass a Python list — json_script in the template encodes it once.
        ctx["pending_enrollments"] = pending_enrollments_payload(request)
        ctx["pending_enrollment_count"] = pending_enrollment_count()
    if module == "student":
        from .student_list import registrar_students_module_data

        ctx["registrar_students_data"] = registrar_students_module_data()
    if module == "dashboard":
        from .dashboard_stats import registrar_dashboard_stats

        year = ""
        start = ""
        end = ""
        if request is not None:
            year = (request.GET.get("year") or "").strip()
            start = (request.GET.get("start_date") or "").strip()
            end = (request.GET.get("end_date") or "").strip()
        stats = registrar_dashboard_stats(
            year=year or None,
            start_date=start or None,
            end_date=end or None,
        )
        ctx["registrar_dashboard_stats"] = stats
        ctx["dashboard_filter_start"] = stats.get("filterStart") or start
        ctx["dashboard_filter_end"] = stats.get("filterEnd") or end
        ctx["total_enrolled"] = stats.get("totalEnrolled", 0)
        ctx["pending_applications"] = stats.get("pendingApplications", 0)
        ctx["active_batches"] = stats.get("activeBatches", 0)
        ctx["pending_documents"] = stats.get("pendingDocuments", 0)
        ctx["graduates_count"] = stats.get("graduatesCount", 0)
    return ctx


def module_template(module):
    module = normalize_module(module)
    return REGISTRAR_MODULES[module].get("template", "registrar/page.html")
