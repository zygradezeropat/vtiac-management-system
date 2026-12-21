"""Student registration helpers (plain Django — no DRF)."""

import math
import re

from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone

from backend.student.enrollment_requirements import (
    REQUIREMENT_SPECS,
    dashboard_requirements_from_profile,
    enrollment_progress_percent,
)
from backend.student.enrollment_workflow import (
    application_status_label,
    build_enrollment_steps_timeline,
)
from backend.student.schedule_assignment import dashboard_schedule_context
from backend.student.assessment_enrollment import (
    ASSESSMENT_CLIENT_TYPES,
    ASSESSMENT_DEFAULT_SCHOOL_ADDRESS,
    ASSESSMENT_DEFAULT_SCHOOL_NAME,
    ASSESSMENT_TYPE_OPTIONS,
    TESDA_ASSESSMENT_EDUCATION_CHOICES,
    TESDA_ASSESSMENT_EMPLOYMENT_CHOICES,
    assessment_form_initial_extra,
    build_assessment_application_payload,
    merge_assessment_application_data,
    validate_assessment_enrollment_data,
)
from backend.student.models import (
    CandidateProfile,
    StudentEnrollmentProfile,
    StudentProfile,
    StudentRegistration,
)



from django.core.mail import send_mail
from django.conf import settings
from django.template.loader import render_to_string
from django.utils.html import strip_tags
User = get_user_model()

PH_MOBILE_RE = re.compile(r"^09\d{9}$")
PHONE_MSG = "Enter 11 digits including 09 (example: 09171234567)."

STUDENT_ROLE = "student"

STUDENT_SIDEBAR = (
    {"label": "Dashboard", "icon_bi": "bi-house", "route_name": "student_dashboard"},
    {"label": "Enrollment", "icon_bi": "bi-journal-bookmark", "route_name": "student_enrollment"},
    {"label": "My Profile", "icon_bi": "bi-person-vcard", "route_name": "student_my_profile"},
    {"label": "Trainer Evaluation", "icon_bi": "bi-person-check", "route_name": "student_trainer_evaluation"},
    {"label": "Payments", "icon_bi": "bi-credit-card", "route_name": "student_payments"},
    {"label": "Documents", "icon_bi": "bi-file-earmark-text", "route_name": "student_documents"},
    {"label": "Settings", "icon_bi": "bi-gear", "route_name": "student_settings"},
)

NAME_EXTENSIONS = ("", "Jr.", "Sr.", "II", "III", "IV", "V")

EMPLOYMENT_STATUS_CHOICES = (
    ("wage_employed", "Wage-Employed"),
    ("underemployed", "Underemployed"),
    ("self_employed", "Self-Employed"),
    ("unemployed", "Unemployed"),
)

EMPLOYMENT_TYPE_CHOICES = (
    ("", "Select employment type"),
    ("none", "None"),
    ("casual", "Casual"),
    ("probationary", "Probationary"),
    ("contractual", "Contractual"),
    ("regular", "Regular"),
    ("job_order", "Job Order"),
    ("permanent", "Permanent"),
    ("temporary", "Temporary"),
)

EDUCATIONAL_ATTAINMENT_CHOICES = (
    ("no_grade", "No Grade Completed"),
    ("elementary_undergrad", "Elementary Undergraduate"),
    ("elementary_graduate", "Elementary Graduate"),
    ("high_school_undergrad", "High School Undergraduate"),
    ("high_school_graduate", "High School Graduate"),
    ("junior_high", "Junior High (K-12)"),
    ("senior_high", "Senior High (K-12)"),
    ("post_secondary_undergrad", "Post-Secondary Non-Tertiary / TVET Undergraduate"),
    ("post_secondary_graduate", "Post-Secondary Non-Tertiary / TVET Graduate"),
    ("college_undergraduate", "College Undergraduate"),
    ("college_graduate", "College Graduate"),
    ("masteral", "Masteral"),
    ("doctorate", "Doctorate"),
)

SCHOLARSHIP_TYPE_CHOICES = (
    ("", "Select scholarship type"),
    ("tesda", "TESDA Scholarship"),
    ("twsp", "TESDA TWSP"),
    ("step", "TESDA STEP"),
    ("pesa", "PESFA"),
    ("uaqtea", "UAQTEA"),
    ("lgu", "LGU Scholarship"),
    ("industry", "Industry Partner Grant"),
    ("others", "Others"),
)

DISABILITY_TYPES = (
    "Mental / Intellectual",
    "Hearing Disability",
    "Psychosocial Disability",
    "Visual Disability",
    "Speech Impairment",
    "Disability Due to Chronic Illness",
    "Orthopedic Disability",
    "Multiple Disabilities",
    "Learning Disability",
)

DISABILITY_CAUSES = (
    "Congenital / Inborn",
    "Illness",
    "Injury",
)

from backend.system_admin.program_config import enrollment_is_open, enrollment_program_options
from backend.system_admin.assessments import enrollment_assessment_options

CLIENT_CLASSIFICATIONS = (
    "4Ps Beneficiary",
    "Industry Workers",
    "TESDA Alumni",
    "Drug Dependents Surrenderees / Surrenderers",
    "Overseas Filipino Workers (OFW) Dependent",
    "Wounded in Action AFP & PNP Personnel",
    "Indigenous People & Cultural Communities",
    "Student",
    "Displaced Workers",
    "Out of School Youth",
    "Victim of Natural Disasters and Calamities",
    "Farmers and Fishermen",
    "Returning / Repatriated OFWs",
    "Balik Probinsya",
    "MILF Beneficiary",
    "Uniformed Personnel",
    "Family Members of AFP and PNP Wounded in Action",
    "Rebel Returnees / Decommissioned Combatants",
    "Agrarian Reform Beneficiary",
    "Inmates and Detainees",
    "TVET Trainers",
    "Family Members of AFP and PNP Killed in Action",
    "RCEF-RESP",
    "Others",
)


def get_enrollment_profile(user):
    """Return enrollment profile or None (safe when table is missing or no row)."""
    if not getattr(user, "is_authenticated", False) or not user.is_authenticated:
        return None
    try:
        return StudentEnrollmentProfile.objects.filter(user_id=user.pk).first()
    except Exception:
        return None


def is_assessment_only_user(user):
    """Return True if user is an Assessment-Only candidate."""
    if not user or not getattr(user, "is_authenticated", False) or not user.is_authenticated:
        return False
    if hasattr(user, "candidate_profile"):
        return True
    reg = getattr(user, "registration_application", None)
    if reg and reg.program_type == "assessment_only":
        return True
    profile = get_enrollment_profile(user)
    if profile and profile.program_type == "assessment_only":
        return True
    return False


RESTRICTED_PRE_ENROLLMENT_ROUTES = frozenset({
    "student_trainer_evaluation",
    "student_payments",
    "student_documents",
})


def student_is_user_graduated(user) -> bool:
    """True if student user has officially graduated from their qualification."""
    if not user or not getattr(user, "is_authenticated", False):
        return False
    reg = getattr(user, "registration_application", None)
    if not reg:
        return False
    if getattr(reg, "is_graduated", False):
        return True

    # Check trainer competency grades
    try:
        from backend.trainer.egace_progress import (
            _latest_grades_index,
            _grade_for_registration,
            student_is_graduate,
        )
        profile = get_enrollment_profile(user)
        prog = (profile.selected_program if profile else "") or reg.selected_program
        by_key, by_name_program = _latest_grades_index()
        grade = _grade_for_registration(reg, prog, by_key, by_name_program)
        payload = grade.payload if grade and isinstance(grade.payload, dict) else None
        if student_is_graduate(payload, prog):
            reg.is_graduated = True
            reg.graduated_at = getattr(grade, "updated_at", None) or timezone.now()
            reg.save(update_fields=["is_graduated", "graduated_at"])
            return True
    except Exception:
        pass

    # Check AssessmentExamGrade (Assessor / Registrar exam grading)
    try:
        from django.db.models import Q
        from backend.registrar.models import AssessmentExamGrade

        keys = [str(reg.pk)]
        if reg.reference_id:
            keys.append(reg.reference_id)
        exam_grade = AssessmentExamGrade.objects.filter(
            Q(registration=reg) | Q(student_key__in=keys),
            is_competent=True,
        ).first()
        if exam_grade:
            reg.is_graduated = True
            reg.graduated_at = getattr(exam_grade, "assessed_at", None) or timezone.now()
            reg.save(update_fields=["is_graduated", "graduated_at"])
            return True
    except Exception:
        pass

    # Check national assessment batch templates (for both assessment-only and training-with-assessment)
    try:
        from backend.registrar.models import RegistrarScheduleTemplate

        first = (reg.first_name or "").strip().lower()
        last = (reg.last_name or "").strip().lower()
        reg_id_str = str(reg.pk).lower()
        reg_ref = (reg.reference_id or "").strip().lower()
        templates = RegistrarScheduleTemplate.objects.filter(batch_kind="national_assessment")
        for tpl in templates:
            for s in (tpl.students_snapshot or []):
                if not isinstance(s, dict):
                    continue
                sid = str(s.get("registrationId") or s.get("registration_id") or s.get("id") or "").strip().lower()
                sref = str(s.get("referenceId") or s.get("reference_id") or "").strip().lower()
                s_first = (s.get("firstName") or s.get("first_name") or "").strip().lower()
                s_last = (s.get("lastName") or s.get("last_name") or "").strip().lower()
                matched = (
                    (sid and sid == reg_id_str)
                    or (reg_ref and sref == reg_ref)
                    or (first and last and s_first == first and s_last == last)
                )
                if matched and (
                    (s.get("competencyStatus") or "").strip().lower() == "competent"
                    or bool(s.get("assessment"))
                    or bool(s.get("graduate"))
                ):
                    reg.is_graduated = True
                    reg.graduated_at = getattr(tpl, "updated_at", None) or timezone.now()
                    reg.save(update_fields=["is_graduated", "graduated_at"])
                    return True
    except Exception:
        pass

    if getattr(reg, "egace_certificate", False):
        reg.is_graduated = True
        reg.graduated_at = reg.graduated_at or timezone.now()
        reg.save(update_fields=["is_graduated", "graduated_at"])
        return True

    return False


def student_graduation_retention_info(user) -> dict:
    """
    Returns graduation retention status for student/candidate user:
    - is_graduated: bool
    - graduated_at: datetime or None
    - graduated_at_display: str (e.g. "Nov 22, 2026")
    - days_passed: int
    - days_remaining: int (max(0, 365 - days_passed), or None if not graduated)
    - retention_expired: bool (days_passed >= 365)
    Graduate accounts remain active for 1 year (365 days) from graduation before deactivation.
    """
    default_ret = {
        "is_graduated": False,
        "graduated_at": None,
        "graduated_at_display": "",
        "days_passed": 0,
        "days_remaining": None,
        "retention_expired": False,
    }
    if not user or not getattr(user, "is_authenticated", False):
        return default_ret

    is_grad = student_is_user_graduated(user)
    if not is_grad:
        return default_ret

    reg = getattr(user, "registration_application", None)
    g_dt = getattr(reg, "graduated_at", None) if reg else None
    if not g_dt and reg:
        g_dt = getattr(reg, "created_at", None)
    if not g_dt:
        g_dt = getattr(user, "date_joined", None)
    if not g_dt:
        g_dt = timezone.now()

    g_local = timezone.localtime(g_dt)
    graduated_at_display = g_local.strftime("%b %d, %Y")
    days_passed = max(0, (timezone.localdate() - g_local.date()).days)
    days_remaining = max(0, 365 - days_passed)
    retention_expired = days_passed >= 365

    return {
        "is_graduated": True,
        "graduated_at": g_local,
        "graduated_at_display": graduated_at_display,
        "days_passed": days_passed,
        "days_remaining": days_remaining,
        "retention_expired": retention_expired,
    }


def _student_sidebar_menu(user=None):
    from django.urls import reverse

    from backend.system_admin.program_config import (
        trainer_evaluation_is_open,
        trainer_evaluation_status,
    )
    from .my_profile import can_access_my_profile

    enrolled = (
        user is not None
        and getattr(user, "is_authenticated", False)
        and registration_is_enrolled(user)
    )
    show_my_profile = can_access_my_profile(user)
    is_assessment = is_assessment_only_user(user)
    eval_open = trainer_evaluation_is_open()
    eval_status = trainer_evaluation_status()
    is_graduated = student_is_user_graduated(user)

    menu = []
    for item in STUDENT_SIDEBAR:
        route_name = item["route_name"]
        item_copy = dict(item)
        if is_assessment:
            if route_name == "student_trainer_evaluation":
                continue
            if route_name == "student_dashboard":
                route_name = "candidate_dashboard"
            if route_name == "student_enrollment":
                item_copy["label"] = "Assessment"
        if enrolled and route_name == "student_enrollment":
            continue
        if not show_my_profile and route_name == "student_my_profile":
            continue
        if not enrolled and route_name == "student_my_profile":
            continue
        if route_name == "student_documents" and not enrolled and not is_graduated:
            continue

        is_disabled = False
        disabled_reason = ""

        if not enrolled and route_name in RESTRICTED_PRE_ENROLLMENT_ROUTES:
            is_disabled = True
            disabled_reason = "Restricted until your enrollment is officially confirmed."
        elif enrolled and route_name == "student_trainer_evaluation":
            from backend.trainer.evaluation import resolve_student_evaluation_target

            target_info = resolve_student_evaluation_target(user)
            has_trainer = bool(target_info.get("trainer_user"))

            if not eval_open:
                is_disabled = True
                disabled_reason = eval_status.get("message") or "Trainer Evaluation is currently disabled."
            elif not has_trainer:
                is_disabled = True
                disabled_reason = "No trainer assigned yet. Available once batched by the Registrar."
            else:
                is_disabled = False
                disabled_reason = ""

        route = reverse(route_name) if (route_name and not is_disabled) else "#"
        menu.append({
            **item_copy,
            "route": route,
            "is_disabled": is_disabled,
            "disabled_reason": disabled_reason,
        })
    return menu


def _registration_snapshot(user):
    """Build dashboard fields from the student's registration record when available."""
    reg = getattr(user, "registration_application", None)
    if reg is None:
        return {
            "application_status": "In Progress",
            "progress_percent": 25,
            "program_name": "Automotive Servicing NC I",
            "program_type_label": "Training with Assessment",
        }

    status_labels = {
        StudentRegistration.Status.PENDING: "In Progress",
        StudentRegistration.Status.APPROVED: "Enrolled",
        StudentRegistration.Status.REJECTED: "Rejected",
    }
    progress_map = {
        StudentRegistration.Status.PENDING: 25,
        StudentRegistration.Status.APPROVED: 75,
        StudentRegistration.Status.REJECTED: 10,
    }
    program_type_labels = dict(StudentRegistration.ProgramType.choices)

    profile = get_enrollment_profile(user)
    progress = enrollment_progress_percent(profile) if profile else progress_map.get(reg.status, 25)

    return {
        "application_status": status_labels.get(reg.status, "In Progress"),
        "progress_percent": progress,
        "program_name": reg.selected_program,
        "program_type_label": program_type_labels.get(reg.program_type, reg.program_type),
    }


def _student_portal_base(request, active_menu, page_title, page_subtitle, **extra):
    from backend.system_admin.program_config import (
        trainer_evaluation_is_open,
        trainer_evaluation_status,
    )

    user = request.user if request and request.user.is_authenticated else None
    snapshot = _registration_snapshot(user) if user else {}
    progress_percent = snapshot.get("progress_percent", 25)
    is_assessment = is_assessment_only_user(user) or extra.get("is_assessment_only", False)

    if is_assessment:
        if active_menu == "Enrollment":
            active_menu = "Assessment"
        if page_title == "Registration Process":
            page_title = "Assessment Application Process"
        if page_subtitle == "Complete your registration step by step":
            page_subtitle = "Complete your competency assessment application step by step"

    eval_open = trainer_evaluation_is_open()
    eval_status = trainer_evaluation_status()
    eval_pending = False
    pending_trainer_name = ""
    pending_program_name = ""

    if user and eval_open and registration_is_enrolled(user):
        try:
            from backend.trainer.evaluation import resolve_student_evaluation_target
            from backend.trainer.models import TrainerEvaluation

            target_info = resolve_student_evaluation_target(user)
            trainer_target = target_info.get("trainer_user")
            if trainer_target:
                already_evaluated = TrainerEvaluation.objects.filter(
                    student=user,
                    trainer=trainer_target,
                ).exists()
                if not already_evaluated:
                    eval_pending = True
                    pending_trainer_name = target_info.get("trainer_name") or "Assigned Trainer"
                    pending_program_name = target_info.get("program") or ""
        except Exception:
            pass

    ret_info = student_graduation_retention_info(user)
    is_graduated = ret_info["is_graduated"]

    return {
        "page_title": page_title,
        "page_subtitle": page_subtitle,
        "active_menu": active_menu,
        "sidebar_menu": _student_sidebar_menu(user),
        "notification_count": 0,
        "progress_percent": progress_percent,
        "is_graduated": is_graduated,
        "retention_days_remaining": ret_info["days_remaining"],
        "retention_days_passed": ret_info["days_passed"],
        "retention_expired": ret_info["retention_expired"],
        "graduated_at_display": ret_info["graduated_at_display"],
        "graduation_date": ret_info["graduated_at_display"],
        "eval_is_open": eval_open,
        "eval_status": eval_status,
        "eval_pending": eval_pending,
        "pending_trainer_name": pending_trainer_name,
        "pending_program_name": pending_program_name,
        **snapshot,
        **extra,
    }


def _enrollment_form_initial_from_registration(reg):
    program_type_labels = dict(StudentRegistration.ProgramType.choices)
    return {
        "last_name": reg.last_name,
        "first_name": reg.first_name,
        "middle_name": reg.middle_name,
        "email": reg.email,
        "contact_number": reg.phone_number,
        "region_code": reg.region_code,
        "province_code": reg.province_code,
        "city_code": reg.city_code,
        "barangay_code": reg.barangay_code,
        "street_house": reg.street_house,
        "district": "",
        "birth_date": reg.birth_date.isoformat() if reg.birth_date else "",
        "sex": reg.gender,
        "civil_status": reg.civil_status,
        "educational_attainment": reg.educational_attainment,
        "parent_guardian_name": reg.emergency_name,
        "parent_guardian_address": "",
        "program_name": reg.selected_program,
        "program_type": reg.program_type,
        "program_type_label": program_type_labels.get(reg.program_type, reg.program_type),
        "reference_id": reg.reference_id,
        "uli": "",
        "name_extension": "",
        "nationality": "Filipino",
        "employment_status": "",
        "employment_type": "",
        "birthplace": "",
        "scholarship_type": "",
        "privacy_consent": False,
        "signature": "",
        "date_accomplished": "",
        "noted_by": "",
        "date_received": "",
        "selected_classifications": [],
        "selected_disability_types": [],
        "selected_disability_causes": [],
        "disability_other_specify": "",
        "has_existing_photo": False,
        "existing_photo_name": "",
        "existing_photo_url": "",
    }


def _enrollment_form_initial_from_profile(profile):
    program_type_labels = dict(StudentRegistration.ProgramType.choices)
    return {
        "last_name": profile.last_name,
        "first_name": profile.first_name,
        "middle_name": profile.middle_name,
        "email": profile.email,
        "contact_number": profile.contact_number,
        "region_code": profile.region_code,
        "province_code": profile.province_code,
        "city_code": profile.city_code,
        "barangay_code": profile.barangay_code,
        "street_house": profile.street_house,
        "district": profile.district,
        "birth_date": profile.birth_date.isoformat() if profile.birth_date else "",
        "sex": profile.sex,
        "civil_status": profile.civil_status,
        "educational_attainment": profile.educational_attainment,
        "parent_guardian_name": profile.parent_guardian_name,
        "parent_guardian_address": profile.parent_guardian_address,
        "program_name": profile.selected_program,
        "program_type": profile.program_type,
        "program_type_label": program_type_labels.get(profile.program_type, profile.program_type),
        "reference_id": profile.tsmis,
        "uli": profile.uli,
        "name_extension": profile.name_extension,
        "nationality": profile.nationality,
        "employment_status": profile.employment_status,
        "employment_type": profile.employment_type,
        "birthplace": profile.birthplace,
        "scholarship_type": profile.scholarship_type,
        "privacy_consent": profile.privacy_consent,
        "signature": profile.signature,
        "date_accomplished": (
            profile.date_accomplished.isoformat() if profile.date_accomplished else ""
        ),
        "noted_by": profile.noted_by,
        "date_received": profile.date_received.isoformat() if profile.date_received else "",
        "selected_classifications": list(profile.client_classifications or []),
        "selected_disability_types": list(profile.disability_types or []),
        "selected_disability_causes": list(profile.disability_causes or []),
        "disability_other_specify": profile.disability_other_specify,
        "has_existing_photo": bool(profile.photo),
        "existing_photo_name": profile.photo.name.split("/")[-1] if profile.photo else "",
        "existing_photo_url": profile.photo.url if profile.photo else "",
        **assessment_form_initial_extra(profile, profile.registration),
    }


def _enrollment_form_initial(user):
    """Pre-fill from saved enrollment profile, else registration application."""
    profile = get_enrollment_profile(user)
    if profile is not None:
        return _enrollment_form_initial_from_profile(profile)

    reg = getattr(user, "registration_application", None)
    if reg is None:
        initial = {
            "selected_classifications": [],
            "selected_disability_types": [],
            "selected_disability_causes": [],
            "disability_other_specify": "",
            "has_existing_photo": False,
        }
        if is_assessment_only_program(enrollment_program_type_for_user(user)):
            initial.update(assessment_form_initial_extra(None, None))
        return initial

    initial = _enrollment_form_initial_from_registration(reg)
    initial.update(assessment_form_initial_extra(None, reg))
    return initial


def is_assessment_only_program(program_type: str | None) -> bool:
    return program_type == StudentRegistration.ProgramType.ASSESSMENT_ONLY


def enrollment_program_type_for_user(user) -> str:
    profile = get_enrollment_profile(user)
    if profile and profile.program_type:
        return profile.program_type
    reg = getattr(user, "registration_application", None)
    if reg:
        return reg.program_type
    return StudentRegistration.ProgramType.TRAINING_WITH_ASSESSMENT


def registration_is_enrolled(user) -> bool:
    """True when the registrar has approved the student's registration."""
    reg = getattr(user, "registration_application", None)
    return bool(reg and reg.status == StudentRegistration.Status.APPROVED)


def can_edit_enrollment_application(user) -> bool:
    """Students may revise their application until the registrar approves it."""
    if registration_is_enrolled(user):
        return False
    return True


def should_redirect_to_enrollment_pending(user) -> bool:
    """Show the waiting page only while approval is still in progress."""
    if registration_is_enrolled(user):
        return False
    reg = getattr(user, "registration_application", None)
    if reg and reg.status == StudentRegistration.Status.REJECTED:
        return False
    profile = get_enrollment_profile(user)
    return bool(
        profile
        and profile.profile_step_completed
        and profile.requirements_submitted
    )


def enrollment_pending_review(user) -> bool:
    return should_redirect_to_enrollment_pending(user)


def show_upload_requirements_button(user, profile=None) -> bool:
    """Dashboard CTA — only while Step 2 uploads are still in progress."""
    if not user or not getattr(user, "is_authenticated", False):
        return False
    if registration_is_enrolled(user):
        return False
    if profile is None:
        profile = get_enrollment_profile(user)
    if not profile or not profile.profile_step_completed:
        return False
    if profile.requirements_submitted:
        return False
    return True


def parse_enrollment_post(post, files=None, *, program_type=None):
    if is_assessment_only_program(program_type):
        return parse_assessment_enrollment_post(post, files)
    return parse_training_enrollment_post(post, files)


def normalize_contact_number(raw):
    digits = re.sub(r"\D", "", raw or "")
    if digits.startswith("63") and len(digits) >= 12:
        digits = "0" + digits[2:12]
    elif digits.startswith("9") and len(digits) == 10:
        digits = "0" + digits
    return digits[:11]


def parse_assessment_enrollment_post(post, files=None):
    files = files or {}
    assessment_application = build_assessment_application_payload(post)
    return {
        "tsmis": post.get("tsmis", "").strip(),
        "last_name": post.get("last_name", "").strip(),
        "first_name": post.get("first_name", "").strip(),
        "middle_name": post.get("middle_name", "").strip(),
        "name_extension": post.get("name_extension", "").strip(),
        "email": post.get("email", "").strip().lower(),
        "contact_number": normalize_contact_number(post.get("contact_number", "")),
        "region_code": post.get("region_code", "").strip(),
        "province_code": post.get("province_code", "").strip(),
        "city_code": post.get("city_code", "").strip(),
        "barangay_code": post.get("barangay_code", "").strip(),
        "street_house": post.get("street_house", "").strip(),
        "district": post.get("district", "").strip(),
        "nationality": post.get("nationality", "").strip() or "Filipino",
        "sex": post.get("sex", "").strip(),
        "civil_status": post.get("civil_status", "").strip(),
        "employment_status": post.get("employment_status", "").strip(),
        "employment_type": "",
        "birth_date": post.get("birth_date", "").strip(),
        "birthplace": post.get("birthplace", "").strip(),
        "educational_attainment": post.get("educational_attainment", "").strip(),
        "parent_guardian_name": post.get("mother_name", "").strip(),
        "parent_guardian_address": post.get("father_name", "").strip(),
        "client_classifications": [],
        "disability_types": [],
        "disability_other_specify": "",
        "disability_causes": [],
        "scholarship_type": "",
        "privacy_consent": post.get("privacy_consent") == "1",
        "signature": post.get("signature", "").strip(),
        "photo": files.get("photo"),
        "assessment_application": assessment_application,
    }


def parse_training_enrollment_post(post, files=None):
    files = files or {}
    classifications = [v.strip() for v in post.getlist("client_classification") if v.strip()]
    valid_labels = set(CLIENT_CLASSIFICATIONS)
    classifications = [c for c in classifications if c in valid_labels]

    disability_types = [v.strip() for v in post.getlist("disability_type") if v.strip()]
    disability_types = [d for d in disability_types if d in DISABILITY_TYPES]

    disability_causes = [v.strip() for v in post.getlist("disability_cause") if v.strip()]
    disability_causes = [c for c in disability_causes if c in DISABILITY_CAUSES]

    return {
        "tsmis": post.get("tsmis", "").strip(),
        "uli": post.get("uli", "").strip(),
        "last_name": post.get("last_name", "").strip(),
        "first_name": post.get("first_name", "").strip(),
        "middle_name": post.get("middle_name", "").strip(),
        "name_extension": post.get("name_extension", "").strip(),
        "email": post.get("email", "").strip().lower(),
        "contact_number": normalize_contact_number(post.get("contact_number", "")),
        "region_code": post.get("region_code", "").strip(),
        "province_code": post.get("province_code", "").strip(),
        "city_code": post.get("city_code", "").strip(),
        "barangay_code": post.get("barangay_code", "").strip(),
        "street_house": post.get("street_house", "").strip(),
        "district": post.get("district", "").strip(),
        "nationality": post.get("nationality", "").strip() or "Filipino",
        "sex": post.get("sex", "").strip(),
        "civil_status": post.get("civil_status", "").strip(),
        "employment_status": post.get("employment_status", "").strip(),
        "employment_type": post.get("employment_type", "").strip(),
        "birth_date": post.get("birth_date", "").strip(),
        "birthplace": post.get("birthplace", "").strip(),
        "educational_attainment": post.get("educational_attainment", "").strip(),
        "parent_guardian_name": post.get("parent_guardian_name", "").strip(),
        "parent_guardian_address": post.get("parent_guardian_address", "").strip(),
        "client_classifications": classifications,
        "disability_types": disability_types,
        "disability_other_specify": post.get("disability_other_specify", "").strip(),
        "disability_causes": disability_causes,
        "scholarship_type": post.get("scholarship_type", "").strip(),
        "selected_program": post.get("selected_program", "").strip(),
        "privacy_consent": post.get("privacy_consent") == "1",
        "signature": post.get("signature", "").strip(),
        "photo": files.get("photo"),
    }


def validate_enrollment_data(data, *, require_photo=True, program_type=None):
    if is_assessment_only_program(program_type):
        return validate_assessment_enrollment_data(data, require_photo=False)
    return validate_training_enrollment_data(data, require_photo=require_photo)


def validate_training_enrollment_data(data, *, require_photo=True):
    errors = []
    required = [
        ("last_name", "Last name is required."),
        ("first_name", "First name is required."),
        ("email", "Email / Facebook account is required."),
        ("contact_number", "Contact number is required."),
        ("region_code", "Region is required."),
        ("province_code", "Province is required."),
        ("city_code", "City / Municipality is required."),
        ("barangay_code", "Barangay is required."),
        ("street_house", "Number and street is required."),
        ("nationality", "Nationality is required."),
        ("sex", "Sex is required."),
        ("civil_status", "Civil status is required."),
        ("employment_status", "Employment status is required."),
        ("birth_date", "Birthdate is required."),
        ("birthplace", "Birthplace is required."),
        ("educational_attainment", "Educational attainment is required."),
        ("parent_guardian_name", "Parent/Guardian name is required."),
        ("parent_guardian_address", "Parent/Guardian address is required."),
        ("signature", "Signature is required."),
    ]
    for field, message in required:
        if not data.get(field):
            errors.append(message)

    if not data.get("client_classifications"):
        errors.append("Select at least one client classification.")

    if "Multiple Disabilities" in data.get("disability_types", []) and not data.get(
        "disability_other_specify"
    ):
        errors.append("Please specify multiple disabilities.")

    if data.get("contact_number") and not PH_MOBILE_RE.match(data["contact_number"]):
        errors.append(f"Contact number: {PHONE_MSG}")

    if not data.get("privacy_consent"):
        errors.append("Privacy consent is required.")

    photo = data.get("photo")
    if require_photo and not photo:
        errors.append("Passport-size photo is required.")
    elif photo:
        if photo.size > 50 * 1024 * 1024:
            errors.append("Photo must be 50MB or smaller.")
        content_type = getattr(photo, "content_type", "") or ""
        if content_type and content_type not in ("image/jpeg", "image/png"):
            errors.append("Photo must be JPEG or PNG format.")

    valid_sex = {c[0] for c in StudentRegistration.Gender.choices}
    if data.get("sex") and data["sex"] not in valid_sex:
        errors.append("Invalid sex value.")

    valid_civil = {c[0] for c in StudentRegistration.CivilStatus.choices}
    if data.get("civil_status") and data["civil_status"] not in valid_civil:
        errors.append("Invalid civil status.")

    valid_employment = {c[0] for c in EMPLOYMENT_STATUS_CHOICES} | {
        "employed",
        "student",
        "retired",
    }
    if data.get("employment_status") and data["employment_status"] not in valid_employment:
        errors.append("Invalid employment status.")

    if data.get("employment_status") in ("wage_employed", "underemployed"):
        valid_employment_type = {c[0] for c in EMPLOYMENT_TYPE_CHOICES if c[0]}
        if not data.get("employment_type"):
            errors.append("Employment type is required for wage-employed or underemployed.")
        elif data["employment_type"] not in valid_employment_type:
            errors.append("Invalid employment type.")

    valid_education = {c[0] for c in EDUCATIONAL_ATTAINMENT_CHOICES} | {
        "elementary",
        "high_school",
        "vocational",
        "post_graduate",
    }
    if data.get("educational_attainment") and data["educational_attainment"] not in valid_education:
        errors.append("Invalid educational attainment.")

    valid_scholarship = {c[0] for c in SCHOLARSHIP_TYPE_CHOICES}
    if data.get("scholarship_type") and data["scholarship_type"] not in valid_scholarship:
        errors.append("Invalid scholarship type.")

    program = data.get("selected_program", "").strip()
    if not program:
        errors.append("Course / Qualification is required.")
    elif program not in enrollment_program_options():
        errors.append("Invalid course / qualification selection.")

    return errors


def _registration_for_user(user):
    try:
        return user.registration_application
    except StudentRegistration.DoesNotExist:
        return None


def save_enrollment_profile(user, data, *, is_draft=False):
    """Create or update the student's TESDA enrollment profile."""
    from datetime import datetime

    from django.utils import timezone

    reg = _registration_for_user(user)
    program_type = reg.program_type if reg else StudentRegistration.ProgramType.TRAINING_WITH_ASSESSMENT
    profile_existing = get_enrollment_profile(user)
    options = enrollment_program_options()
    selected_program = (
        data.get("selected_program", "").strip()
        or (profile_existing.selected_program if profile_existing else "")
        or (reg.selected_program if reg else "")
        or (options[0] if options else "")
    )
    if options and selected_program not in options:
        selected_program = reg.selected_program if reg else options[0]
    tsmis = data.get("tsmis") or (reg.reference_id if reg else "")

    birth_date = None

    if data.get("birth_date"):
        try:
            birth_date = datetime.strptime(
                data["birth_date"],
                "%Y-%m-%d"
            ).date()
        except ValueError as exc:
            raise ValueError("Invalid birthdate format.") from exc
    elif not is_draft:
        raise ValueError("Birthdate is required.")

    profile = get_enrollment_profile(user)
    created = profile is None
    if created:
        profile = StudentEnrollmentProfile(user=user, entry_date=timezone.localdate())
    elif not profile.entry_date:
        profile.entry_date = timezone.localdate()

    if reg:
        profile.registration = reg

    profile.tsmis = tsmis
    # ULI is assigned/managed by the registrar; do not overwrite from student form POSTs.
    profile.last_name = data["last_name"]
    profile.first_name = data["first_name"]
    profile.middle_name = data.get("middle_name", "")
    profile.name_extension = data.get("name_extension", "")
    profile.email = data["email"]
    profile.contact_number = data["contact_number"]
    profile.region_code = data["region_code"]
    profile.province_code = data["province_code"]
    profile.city_code = data["city_code"]
    profile.barangay_code = data["barangay_code"]
    profile.street_house = data.get("street_house", "")
    profile.district = data.get("district", "")
    profile.nationality = data.get("nationality", "Filipino")
    profile.sex = data["sex"]
    profile.civil_status = data.get("civil_status", "")
    profile.employment_status = data.get("employment_status", "")
    profile.employment_type = data.get("employment_type", "")
    profile.birth_date = birth_date
    profile.birthplace = data.get("birthplace", "")
    profile.educational_attainment = data.get("educational_attainment", "")
    profile.parent_guardian_name = data.get("parent_guardian_name", "")
    profile.parent_guardian_address = data.get("parent_guardian_address", "")
    profile.client_classifications = data.get("client_classifications", [])
    profile.disability_types = data.get("disability_types", [])
    profile.disability_other_specify = data.get("disability_other_specify", "")
    profile.disability_causes = data.get("disability_causes", [])
    profile.selected_program = selected_program
    profile.program_type = program_type
    profile.scholarship_type = data.get("scholarship_type", "")
    if reg:
        reg_update_fields = []
        for field_name, val in (
            ("region_code", profile.region_code),
            ("province_code", profile.province_code),
            ("city_code", profile.city_code),
            ("barangay_code", profile.barangay_code),
            ("street_house", profile.street_house),
        ):
            if getattr(reg, field_name) != val:
                setattr(reg, field_name, val)
                reg_update_fields.append(field_name)
        if not is_assessment_only_program(program_type) and reg.selected_program != selected_program:
            reg.selected_program = selected_program
            reg_update_fields.append("selected_program")
        if reg_update_fields:
            reg.save(update_fields=reg_update_fields)
    if is_assessment_only_program(program_type):
        profile.assessment_application_data = merge_assessment_application_data(
            data.get("assessment_application")
        )
        aa = profile.assessment_application_data
        if aa.get("assessment_title"):
            profile.selected_program = aa["assessment_title"]
    profile.privacy_consent = data["privacy_consent"]
    profile.signature = data["signature"]
    if not profile.date_accomplished:
        profile.date_accomplished = timezone.localdate()
    profile.profile_step_completed = not is_draft

    photo = data.get("photo")
    if photo:
        if profile.photo:
            profile.photo.delete(save=False)
        profile.photo = photo

    profile.save()

    # reset_document_reviews queries profile.documents — requires pk (existing profile only)
    if photo and not created:
        if reg and reg.status == StudentRegistration.Status.APPROVED:
            profile.photo_registrar_status = StudentEnrollmentProfile.PhotoRegistrarStatus.PENDING
            profile.photo_rejection_reason = ""
            profile.save(update_fields=["photo_registrar_status", "photo_rejection_reason", "updated_at"])
        else:
            from .document_review import reset_document_reviews

            reset_document_reviews(profile)

    return profile, created


def student_enrollment_context(request):
    from django.utils import timezone

    initial = _enrollment_form_initial(request.user) if request.user.is_authenticated else {}
    profile = get_enrollment_profile(request.user)
    program_type = enrollment_program_type_for_user(request.user)
    is_assessment_only = is_assessment_only_program(program_type)
    today = timezone.localdate()
    entry_date = profile.entry_date if profile else today
    address_initial = {
        "region": initial.get("region_code", ""),
        "province": initial.get("province_code", ""),
        "cityMunicipality": initial.get("city_code", ""),
        "barangay": initial.get("barangay_code", ""),
    }

    return _student_portal_base(
        request,
        active_menu="Assessment" if is_assessment_only else "Enrollment",
        page_title=(
            "Assessment Application Process"
            if is_assessment_only
            else "Registration Process"
        ),
        page_subtitle=(
            "Complete your competency assessment application step by step"
            if is_assessment_only
            else "Complete your registration step by step"
        ),
        enrollment_step_label=(
            "Step 1: TESDA Application Form"
            if is_assessment_only
            else "Step 1: Learner's Profile Form (TESDA)"
        ),
        is_assessment_only=is_assessment_only,
        program_type=program_type,
        assessment_client_types=ASSESSMENT_CLIENT_TYPES,
        assessment_type_options=ASSESSMENT_TYPE_OPTIONS,
        tesda_employment_choices=TESDA_ASSESSMENT_EMPLOYMENT_CHOICES,
        tesda_education_choices=TESDA_ASSESSMENT_EDUCATION_CHOICES,
        assessment_default_school_name=ASSESSMENT_DEFAULT_SCHOOL_NAME,
        assessment_default_school_address=ASSESSMENT_DEFAULT_SCHOOL_ADDRESS,
        entry_date_display=entry_date.strftime("%m/%d/%y"),
        tsmis_display=initial.get("reference_id") or "AUTO-GENERATED",
        has_existing_photo=initial.get("has_existing_photo", False),
        name_extensions=NAME_EXTENSIONS,
        employment_status_choices=EMPLOYMENT_STATUS_CHOICES,
        employment_type_choices=EMPLOYMENT_TYPE_CHOICES,
        educational_attainment_choices=EDUCATIONAL_ATTAINMENT_CHOICES,
        civil_status_choices=StudentRegistration.CivilStatus.choices,
        date_accomplished_display=(
            profile.date_accomplished.strftime("%m/%d/%y")
            if profile and profile.date_accomplished
            else today.strftime("%m/%d/%y")
        ),
        noted_by_display=profile.noted_by if profile else "",
        date_received_display=(
            profile.date_received.strftime("%m/%d/%y")
            if profile and profile.date_received
            else ""
        ),
        scholarship_type_choices=SCHOLARSHIP_TYPE_CHOICES,
        client_classifications=CLIENT_CLASSIFICATIONS,
        disability_types=DISABILITY_TYPES,
        disability_causes=DISABILITY_CAUSES,
        form_initial=initial,
        address_initial=address_initial,
        program_name=initial.get("program_name", "Automotive Servicing NC I"),
        program_type_label=initial.get("program_type_label", "Training with Assessment"),
        enrollment_program_options=enrollment_program_options(),
        can_continue_to_requirements=bool(profile and profile.profile_step_completed),
        can_edit_enrollment=can_edit_enrollment_application(request.user),
        enrollment_under_review=enrollment_pending_review(request.user),
    )


def _build_program_switcher_context(request, profile, current_program_name: str, current_program_type: str) -> dict:
    """Build qualification switcher options when student/candidate has 2+ programs."""
    completed = []
    if profile and isinstance(getattr(profile, "assessment_application_data", None), dict):
        raw_completed = profile.assessment_application_data.get("completed_qualifications")
        if isinstance(raw_completed, list):
            completed = [h for h in raw_completed if isinstance(h, dict) and h.get("program")]

    options = []
    if current_program_name:
        options.append(
            {
                "key": "current",
                "program": current_program_name,
                "program_type": current_program_type,
                "label": f"{current_program_name} (Current)",
                "is_completed": False,
                "is_current": True,
                "graduated_at": "",
            }
        )

    for h in completed:
        prog = str(h.get("program") or "").strip()
        if not prog or prog == current_program_name:
            continue
        options.append(
            {
                "key": prog,
                "program": prog,
                "program_type": h.get("program_type", ""),
                "label": f"{prog} (Completed)",
                "is_completed": True,
                "is_current": False,
                "graduated_at": h.get("graduated_at", ""),
            }
        )

    selected_param = (request.GET.get("program") or "").strip() if request else ""
    viewing_archived = next(
        (opt for opt in options if opt["is_completed"] and opt["key"] == selected_param),
        None,
    )
    return {
        "show_program_switcher": len(options) >= 2,
        "program_switcher_options": options,
        "selected_program_key": viewing_archived["key"] if viewing_archived else "current",
        "viewing_archived_program": viewing_archived,
    }


def student_dashboard_context(request=None):
    if request is None:
        snapshot = {}
    else:
        snapshot = _registration_snapshot(request.user) if request.user.is_authenticated else {}

    profile = get_enrollment_profile(request.user) if request and request.user.is_authenticated else None
    registration = (
        getattr(request.user, "registration_application", None)
        if request and request.user.is_authenticated
        else None
    )
    requirements = dashboard_requirements_from_profile(profile)
    active_keys = [spec["key"] for spec in REQUIREMENT_SPECS]
    doc_count = (
        profile.documents.filter(document_type__in=active_keys).count()
        if profile
        else 0
    )
    doc_total = len(REQUIREMENT_SPECS)
    enrollment_steps = build_enrollment_steps_timeline(profile, registration)
    announcements = [
        {
            "title": "Assessment Schedule Available",
            "body": "NC II Assessment for Automotive Servicing has been posted. Check your email for room assignment.",
            "date": "April 3, 2026",
        },
        {
            "title": "Document Submission Deadline",
            "body": "Please submit all remaining requirements on or before April 10, 2026.",
            "date": "April 2, 2026",
        },
        {
            "title": "New Training Schedule",
            "body": "Morning batch classes for Automotive Servicing NC I will begin next week.",
            "date": "March 31, 2026",
        },
    ]

    if request is None:
        user = None
        base = {
            "page_title": "Student Dashboard",
            "page_subtitle": "View your enrollment status and manage your profile.",
            "active_menu": "Dashboard",
            "sidebar_menu": _student_sidebar_menu(user),
            "notification_count": 0,
            "progress_percent": snapshot.get("progress_percent", 25),
            **snapshot,
        }
    else:
        base = _student_portal_base(
            request,
            active_menu="Dashboard",
            page_title="Student Dashboard",
            page_subtitle="View your enrollment status and manage your profile.",
        )

    from backend.student.payments import payment_statement

    if profile:
        progress_percent = enrollment_progress_percent(profile)
    else:
        progress_percent = base.get("progress_percent", 25)
    ring_circ = round(2 * math.pi * 54, 2)
    ring_offset = round(ring_circ * (1 - progress_percent / 100), 2)
    statement = payment_statement(profile)
    from backend.student.payment_records import dashboard_payment_display

    payment_card = dashboard_payment_display(profile, registration)
    payment_status = payment_card["payment_status"]
    payment_badge = payment_card["payment_badge"]
    payment_badge_class = payment_card["payment_badge_class"]
    app_status = application_status_label(profile, registration)
    if registration and registration.status == StudentRegistration.Status.APPROVED:
        app_status = "Enrolled"

    is_graduated = False
    graduation_date = None
    if registration:
        prog = (profile.selected_program if profile else "") or registration.selected_program
        from backend.trainer.egace_progress import (
            _latest_grades_index,
            _grade_for_registration,
            student_is_graduate,
        )
        by_key, by_name_program = _latest_grades_index()
        grade = _grade_for_registration(registration, prog, by_key, by_name_program)
        payload = grade.payload if grade and isinstance(grade.payload, dict) else None
        if registration.is_graduated or student_is_graduate(payload, prog):
            is_graduated = True
            if not registration.is_graduated:
                registration.is_graduated = True
                registration.graduated_at = getattr(grade, "updated_at", None) or timezone.now()
                registration.save(update_fields=["is_graduated", "graduated_at"])
            g_dt = registration.graduated_at or getattr(grade, "updated_at", None)
            if g_dt:
                graduation_date = timezone.localtime(g_dt).strftime("%B %d, %Y")

    if is_graduated:
        app_status = "Officially Graduated"

    schedule_ctx = dashboard_schedule_context(profile, registration)
    user = request.user if request and request.user.is_authenticated else None
    show_upload_btn = show_upload_requirements_button(user, profile)
    from .my_profile import can_access_my_profile

    show_my_profile_link = can_access_my_profile(user)

    from backend.student.document_submission import get_document_submission_indicators

    doc_indicators = get_document_submission_indicators(profile, registration)

    from backend.system_admin.program_config import enrollment_program_options
    from backend.system_admin.assessments import enrollment_assessment_options

    student_batch_label = schedule_ctx.get("student_batch_label", "")

    def _peso_float(display_str):
        try:
            return float(str(display_str or "0").replace("₱", "").replace(",", "").strip() or 0)
        except ValueError:
            return 0.0

    paid_val = _peso_float(statement.get("paid_display"))
    rem_val = float(statement.get("total_remaining") or 0)
    docs_pct = round((doc_count / doc_total) * 100) if doc_total else 0
    pay_pct = 100 if statement.get("is_fully_paid") else (50 if paid_val > 0 else 0)
    progress_bars = [
        {"month": "Profile", "value": 100 if (profile and profile.profile_step_completed) else 0},
        {"month": "Docs", "value": docs_pct},
        {"month": "Payment", "value": pay_pct},
        {"month": "Hard Copy", "value": 100 if doc_indicators["hardCopy"]["isSubmitted"] else 0},
    ]
    if paid_val > 0 or rem_val > 0:
        pie_breakdown = [
            {"label": "Paid", "value": round(paid_val, 2), "color": "#00a859"},
            {"label": "Balance", "value": round(rem_val, 2), "color": "#f59e0b"},
        ]
        pie_unit = "peso"
    else:
        pie_breakdown = [
            {"label": "Uploaded", "value": int(doc_count), "color": "#00a859"},
            {"label": "Pending", "value": max(0, int(doc_total) - int(doc_count)), "color": "#f59e0b"},
        ]
        pie_unit = "doc"

    student_chart_stats = {
        "progressBars": progress_bars,
        "pieBreakdown": [s for s in pie_breakdown if s["value"] > 0],
        "pieUnit": pie_unit,
    }

    from backend.system_admin.program_config import trainer_evaluation_is_open

    current_step_num = 1
    for idx, st in enumerate(enrollment_steps, start=1):
        if st.get("status") == "current":
            current_step_num = idx
            break
        if st.get("status") == "done":
            current_step_num = idx

    documents_uploaded = sum(1 for r in requirements if r.get("done"))
    documents_total = len(requirements)
    documents_percent = round((documents_uploaded / documents_total) * 100) if documents_total else 0
    digital_records_uploaded = all(r.get("done") for r in requirements if not r.get("optional"))
    digital_records_label = "Uploaded" if digital_records_uploaded else "Incomplete"

    return {
        **base,
        "documents_uploaded": documents_uploaded,
        "documents_total": documents_total,
        "documents_percent": documents_percent,
        "digital_records_uploaded": digital_records_uploaded,
        "digital_records_label": digital_records_label,
        **schedule_ctx,
        "student_reference_id": (registration.reference_id if registration else (profile.tsmis if profile else "—")) or "—",
        "trainer_eval_open": bool(trainer_evaluation_is_open()),
        "documents_percent": docs_pct,
        "current_step_num": current_step_num,
        "total_steps_count": len(enrollment_steps) or 5,
        "student_chart_stats": student_chart_stats,
        "student_batch_label": student_batch_label,
        "batch_label": student_batch_label,
        "is_enrolled": registration_is_enrolled(user) if user else False,
        "is_graduated": is_graduated,
        "graduation_date": graduation_date,
        "progress_ring_circumference": ring_circ,
        "progress_ring_offset": ring_offset,
        "application_status": app_status,
        "show_upload_requirements_button": show_upload_btn,
        "show_my_profile_link": show_my_profile_link,
        "payment_status": payment_status,
        "payment_total": statement["total_display"],
        "payment_paid": statement["paid_display"],
        "payment_balance": statement["balance_display"],
        "payment_fee_lines": statement["fee_lines"],
        "payment_badge": payment_badge,
        "payment_badge_class": payment_badge_class,
        "payments_read_only": True,
        "documents_uploaded": doc_count,
        "documents_total": doc_total,
        "documents_badge": "Complete" if profile and profile.requirements_submitted else "In Progress",
        "doc_indicators": doc_indicators,
        "hard_copies_submitted": doc_indicators["hardCopy"]["isSubmitted"],
        "hard_copies_submitted_at": doc_indicators["hardCopy"]["submittedAt"],
        "digital_records_uploaded": doc_indicators["digital"]["isUploaded"],
        "digital_records_label": doc_indicators["digital"]["label"],
        "requirements": requirements,
        "enrollment_steps": enrollment_steps,
        "announcements": announcements,
        "progress_percent": progress_percent,
        "available_programs": list(enrollment_program_options()),
        "available_assessments": list(enrollment_assessment_options()),
        "available_schedules": [choice[1] for choice in StudentRegistration.PreferredSchedule.choices],
    }
    switcher = _build_program_switcher_context(
        request,
        profile,
        (registration.selected_program if registration else None)
        or (profile.selected_program if profile else None)
        or base.get("program_name", ""),
        (registration.program_type if registration else "") or (profile.program_type if profile else ""),
    )
    ctx_out = {**base, **switcher}
    # Merge standard context fields
    archived = switcher["viewing_archived_program"]
    ctx_out.update({
        "student_chart_stats": student_chart_stats,
        "student_batch_label": batch_label,
        "student_schedule_card": schedule_card,
        "has_assigned_schedule": bool(schedule_card),
        "current_step_num": 5 if archived else current_step_num,
        "total_steps_count": total_steps_count,
        "progress_ring_circumference": ring_circ,
        "progress_ring_offset": 0 if archived else ring_offset,
        "application_status": "Officially Graduated" if archived else app_status,
        "show_upload_requirements_button": False if archived else show_upload_btn,
        "show_my_profile_link": show_my_profile_link,
        "payment_status": payment_status,
        "payment_total": statement["total_display"],
        "payment_paid": statement["paid_display"],
        "payment_balance": statement["balance_display"],
        "payment_fee_lines": statement["fee_lines"],
        "payment_badge": payment_badge,
        "payment_badge_class": payment_badge_class,
        "payments_read_only": True,
        "documents_uploaded": doc_count,
        "documents_total": doc_total,
        "documents_badge": "Complete" if profile and profile.requirements_submitted else "In Progress",
        "doc_indicators": doc_indicators,
        "hard_copies_submitted": doc_indicators["hardCopy"]["isSubmitted"],
        "hard_copies_submitted_at": doc_indicators["hardCopy"]["submittedAt"],
        "digital_records_uploaded": doc_indicators["digital"]["isUploaded"],
        "digital_records_label": doc_indicators["digital"]["label"],
        "requirements": requirements,
        "enrollment_steps": enrollment_steps,
        "announcements": announcements,
        "progress_percent": 100 if archived else progress_percent,
        "available_programs": list(enrollment_program_options()),
        "available_assessments": list(enrollment_assessment_options()),
        "available_schedules": [choice[1] for choice in StudentRegistration.PreferredSchedule.choices],
    })
    if archived:
        ctx_out["program_name"] = archived["program"]
        ctx_out["is_graduated"] = True
        ctx_out["is_enrolled"] = True
        ctx_out["program_type_label"] = (
            "Assessment Only"
            if archived.get("program_type") == StudentRegistration.ProgramType.ASSESSMENT_ONLY
            else "Training with Assessment"
        )
    return ctx_out


def candidate_dashboard_context(request):
    user = request.user if request and request.user.is_authenticated else None
    reg = getattr(user, "registration_application", None) if user else None
    profile = get_enrollment_profile(user) if user else None

    # Fetch assessment batch schedule & examiner info if assigned in registrar batching
    batch = None
    if reg and reg.selected_program:
        try:
            from backend.registrar.models import RegistrarScheduleTemplate
            batch = RegistrarScheduleTemplate.objects.filter(
                course_name__icontains=reg.selected_program,
                batch_kind="national_assessment"
            ).order_by("-created_at").first()
        except Exception:
            batch = None

    examiner_name = (
        batch.examiner_name if (batch and batch.examiner_name) else "To be assigned by Registrar"
    )
    assessment_venue = "VTIAC Assessment Center - Room 302"
    has_batch_assignment = bool(
        batch
        and (
            getattr(batch, "assessment_at", None)
            or (getattr(batch, "examiner_name", "") or "").strip()
            or getattr(batch, "available_from", None)
        )
    )
    if batch and getattr(batch, "assessment_at", None):
        assessment_date_str = batch.assessment_at.strftime("%B %d, %Y at %I:%M %p")
    elif batch and getattr(batch, "available_from", None):
        time_part = f" ({batch.time_from} – {batch.time_to})" if (batch.time_from and batch.time_to) else ""
        assessment_date_str = f"{batch.available_from.strftime('%B %d, %Y')}{time_part}"
    elif has_batch_assignment:
        assessment_date_str = f"{batch.batch_label} · Examiner assigned — exact assessment time to be announced"
    else:
        assessment_date_str = "Schedule will be posted by Registrar upon document clearance"

    uploaded_doc_types = (
        set(profile.documents.filter(file__isnull=False).exclude(file="").values_list("document_type", flat=True))
        if profile
        else set()
    )

    requirements = [
        {
            "label": "1pc. PSA/NSO Birth Certificate Photocopy",
            "done": bool("birth_certificate" in uploaded_doc_types),
        },
        {
            "label": "Valid Government ID",
            "done": bool("valid_id" in uploaded_doc_types),
        },
        {
            "label": "Certificate of Completion (CoC - COVID-19 Measures)",
            "done": bool("covid_completion_certificate" in uploaded_doc_types),
        },
        {
            "label": "Passport-size ID Picture (2 pcs with collar & white background)",
            "done": bool(profile and (profile.photo or "passport_photo" in uploaded_doc_types)),
            "optional": True,
        },
        {
            "label": "1pc. Certificate of Employment",
            "done": bool("employment_certificate" in uploaded_doc_types),
            "optional": True,
        },
        {
            "label": "Official Assessment Admission Slip",
            "done": bool(reg and reg.status == "approved"),
        },
        {
            "label": "Assessment Attire / Safety PPE",
            "done": False,
            "optional": True,
        },
    ]

    candidate_steps = [
        {"title": "Application Submitted", "desc": "Registration details received", "status": "done"},
        {
            "title": "Document Verification",
            "desc": "Registrar review & EGACE clearance",
            "status": "done" if (reg and reg.status == "approved") else "current",
        },
        {
            "title": "Assessment Batch Assignment",
            "desc": "Schedule & Examiner allocation",
            "status": "done" if (reg and reg.status == "approved" and has_batch_assignment) else ("current" if (reg and reg.status == "approved") else "pending"),
        },
        {
            "title": "Competency Assessment",
            "desc": "Written & Practical Examination",
            "status": "pending",
        },
        {
            "title": "NC Certificate Issuance",
            "desc": "Result: Competent",
            "status": "pending",
        },
    ]

    announcements = [
        {
            "title": "National Assessment Guidelines",
            "body": "Candidates must present a valid ID and arrive 30 minutes before their scheduled assessment time.",
            "date": "April 5, 2026",
        },
        {
            "title": "Assessment Admission Slips",
            "body": "Your admission slip will be released upon document clearance by the Registrar.",
            "date": "April 2, 2026",
        },
    ]

    base = _student_portal_base(
        request,
        active_menu="Dashboard",
        page_title="Assessment Candidate Portal",
        page_subtitle="View your National Assessment schedule, venue, and examiner assignment.",
    )

    if base.get("is_graduated"):
        for step in candidate_steps:
            step["status"] = "done"
        progress_percent = 100
        current_step_num = 5
        candidate_status_label = "Competent"
        application_status = "Competent"
    elif reg and reg.status == "approved":
        if has_batch_assignment:
            progress_percent = 80
            current_step_num = 4
            candidate_steps[3]["status"] = "current"
        else:
            progress_percent = 60
            current_step_num = 3
        candidate_status_label = "Assessment Scheduled"
        application_status = "Scheduled"
    elif reg and reg.status == "rejected":
        progress_percent = 40
        current_step_num = 2
        candidate_status_label = "Application Needs Attention"
        application_status = "Rejected"
    elif profile and profile.requirements_submitted:
        progress_percent = 40
        current_step_num = 2
        candidate_status_label = "Pending Verification"
        application_status = "Under Review"
    else:
        progress_percent = 20
        current_step_num = 2
        candidate_status_label = "Application Incomplete"
        application_status = "In Progress"

    ring_circ = round(2 * math.pi * 54, 2)
    ring_offset = round(ring_circ * (1 - progress_percent / 100), 2)

    candidate_batch = (batch.batch_label if (batch and batch.batch_label) else "") or "Batch 1"

    documents_uploaded = sum(1 for r in requirements if r.get("done"))
    documents_total = len(requirements)
    documents_percent = round((documents_uploaded / documents_total) * 100) if documents_total else 0
    digital_records_uploaded = all(r.get("done") for r in requirements if not r.get("optional"))
    digital_records_label = "Uploaded" if digital_records_uploaded else "Incomplete"

    switcher = _build_program_switcher_context(
        request,
        profile,
        (reg.selected_program if reg else "") or (profile.selected_program if profile else "") or "",
        (reg.program_type if reg else "") or (profile.program_type if profile else "") or "assessment_only",
    )
    archived = switcher["viewing_archived_program"]

    out = {
        **base,
        **switcher,
        "documents_uploaded": documents_uploaded,
        "documents_total": documents_total,
        "documents_percent": documents_percent,
        "digital_records_uploaded": digital_records_uploaded,
        "digital_records_label": digital_records_label,
        "is_enrolled": True if archived else bool(reg and reg.status == "approved"),
        "candidate_name": f"{reg.first_name} {reg.last_name}" if reg else (user.get_full_name() if user else "Candidate"),
        "reference_id": reg.reference_id if reg else "N/A",
        "program_name": archived["program"] if archived else (reg.selected_program if reg else "Competency Assessment"),
        "batch_label": candidate_batch,
        "student_batch_label": candidate_batch,
        "application_status": "Competent" if archived else application_status,
        "candidate_status_label": "Assessed Competent" if archived else candidate_status_label,
        "examiner_name": examiner_name,
        "assessment_venue": assessment_venue,
        "assessment_date": assessment_date_str,
        "requirements": requirements,
        "candidate_steps": candidate_steps,
        "is_graduated": True if archived else base.get("is_graduated", False),
        "graduation_date": base.get("graduated_at_display", ""),
        "retention_days_remaining": base.get("retention_days_remaining"),
        "retention_days_passed": base.get("retention_days_passed", 0),
        "retention_expired": base.get("retention_expired", False),
        "progress_ring_circumference": ring_circ,
        "progress_ring_offset": 0 if archived else ring_offset,
        "progress_percent": 100 if archived else progress_percent,
        "current_step_num": 5 if archived else current_step_num,
        "total_steps_count": 5,
        "is_assessment_only": True,
        "available_programs": list(enrollment_program_options()),
        "available_assessments": list(enrollment_assessment_options()),
        "available_schedules": [choice[1] for choice in StudentRegistration.PreferredSchedule.choices],
    }
    return out

def save_student_trainer_evaluation(student_user, post_data):
    """Save submitted student trainer evaluation into database."""
    from backend.trainer.evaluation import save_student_trainer_evaluation as save_eval

    return save_eval(student_user, post_data)


def student_trainer_evaluation_context(request):
    """
    Context for the Student Trainer Evaluation page (DNSC-FPS inspired layout).
    """
    from backend.system_admin.program_config import (
        trainer_evaluation_is_open,
        trainer_evaluation_status,
    )
    from backend.trainer.evaluation import (
        get_active_evaluation_criteria,
        get_student_evaluation_history,
        resolve_student_evaluation_target,
    )

    base = _student_portal_base(
        request,
        active_menu="Trainer Evaluation",
        page_title="Faculty Performance Evaluation System",
        page_subtitle="Evaluate your trainers and view your complete evaluation history.",
    )

    active_tab = request.GET.get("tab", "evaluation") if request else "evaluation"
    user = getattr(request, "user", None) if request and request.user.is_authenticated else None

    eval_open = trainer_evaluation_is_open()
    eval_status = trainer_evaluation_status()

    target_info = resolve_student_evaluation_target(user)
    history_list = get_student_evaluation_history(user)

    existing_eval = None
    already_evaluated = False
    if user and getattr(user, "is_authenticated", False) and target_info.get("trainer_user"):
        from backend.trainer.models import TrainerEvaluation

        existing_eval = (
            TrainerEvaluation.objects.filter(
                student=user,
                trainer=target_info["trainer_user"],
            )
            .order_by("-submitted_at")
            .first()
        )
        already_evaluated = existing_eval is not None

    has_assigned_trainer = bool(target_info.get("trainer_user"))
    has_active_evaluation = eval_open and has_assigned_trainer and not already_evaluated

    from django.core.paginator import Paginator

    page_num = request.GET.get("page", 1) if request else 1
    paginator = Paginator(history_list, 5)
    page_obj = paginator.get_page(page_num)

    return {
        "active_tab": active_tab,
        "eval_is_open": eval_open,
        "eval_status": eval_status,
        "has_assigned_trainer": has_assigned_trainer,
        "has_active_evaluation": has_active_evaluation,
        "already_evaluated": already_evaluated,
        "existing_eval": existing_eval,
        "criteria_list": get_active_evaluation_criteria(program_name=target_info["program"]),
        "trainer_name": target_info["trainer_name"],
        "trainer_id": target_info["trainer_id"],
        "program": target_info["program"],
        "batch": target_info["batch"],
        "training_schedule": target_info["training_schedule"],
        "evaluation_history": page_obj.object_list,
        "history_total": len(history_list),
        "page_obj": page_obj,
        "current_page": page_obj.number,
        "total_pages": paginator.num_pages,
        "has_previous": page_obj.has_previous(),
        "has_next": page_obj.has_next(),
        "previous_page_number": page_obj.previous_page_number() if page_obj.has_previous() else 1,
        "next_page_number": page_obj.next_page_number() if page_obj.has_next() else 1,
        "page_range": list(paginator.page_range),
        "page_start_index": page_obj.start_index(),
        "page_end_index": page_obj.end_index(),
        **base,
    }


def parse_registration_post(post):
    """Read registration wizard fields from request.POST."""
    return {
        "first_name": post.get("first_name", "").strip(),
        "middle_name": post.get("middle_name", "").strip(),
        "last_name": post.get("last_name", "").strip(),
        "email": post.get("email", "").strip().lower(),
        "phone_number": post.get("phone_number", "").strip(),
        "region_code": post.get("region_code", "").strip(),
        "province_code": post.get("province_code", "").strip(),
        "city_code": post.get("city_code", "").strip(),
        "barangay_code": post.get("barangay_code", "").strip(),
        "zip_code": post.get("zip_code", "").strip(),
        "street_house": post.get("street_house", "").strip(),
        "birth_date": post.get("birth_date", "").strip(),
        "gender": post.get("gender", "").strip(),
        "civil_status": post.get("civil_status", "").strip(),
        "educational_attainment": post.get("educational_attainment", "").strip(),
        "emergency_name": post.get("emergency_name", "").strip(),
        "emergency_phone": post.get("emergency_phone", "").strip(),
        "program_type": post.get("program_type", "").strip(),
        "selected_program": post.get("selected_program", "").strip(),
        "preferred_schedule": post.get("preferred_schedule", "").strip(),
        "password": post.get("password", ""),
        "password_confirm": post.get("password_confirm", ""),
    }


def email_is_already_registered(email):
    """True if the email is already used by a user account or student registration."""
    normalized = (email or "").strip().lower()
    if not normalized:
        return False
    if User.objects.filter(email__iexact=normalized).exists():
        return True
    if StudentRegistration.objects.filter(email__iexact=normalized).exists():
        return True
    return False


EMAIL_ALREADY_REGISTERED_MSG = (
    "This email is already registered. Please sign in or use a different email."
)


def validate_registration_data(data):
    """Return a list of user-facing error messages (empty if valid)."""
    errors = []
    if not enrollment_is_open():
        errors.append("New student registration is currently closed. Please try again later.")
        return errors

    required = [
        ("first_name", "First name is required."),
        ("last_name", "Last name is required."),
        ("email", "Email address is required."),
        ("phone_number", "Phone number is required."),
        ("region_code", "Region is required."),
        ("province_code", "Province is required."),
        ("city_code", "City/Municipality is required."),
        ("barangay_code", "Barangay is required."),
        ("birth_date", "Birth date is required."),
        ("gender", "Gender is required."),
        ("civil_status", "Civil status is required."),
        ("emergency_name", "Emergency contact name is required."),
        ("emergency_phone", "Emergency contact phone is required."),
        ("program_type", "Program type is required."),
        ("selected_program", "Program selection is required."),
        ("password", "Password is required."),
        ("password_confirm", "Password confirmation is required."),
    ]
    for field, message in required:
        if not data.get(field):
            errors.append(message)

    if data.get("email") and email_is_already_registered(data["email"]):
        errors.append(EMAIL_ALREADY_REGISTERED_MSG)

    if data.get("password"):
        pwd = data["password"]
        if len(pwd) < 8:
            errors.append("Password must be at least 8 characters.")
        if not (re.search(r"[a-zA-Z]", pwd) and re.search(r"\d", pwd)):
            errors.append("Password must be alphanumeric (contain both letters and numbers).")

    if data.get("password") != data.get("password_confirm"):
        errors.append("Passwords do not match.")

    for phone_field in ("phone_number", "emergency_phone"):
        phone = data.get(phone_field, "")
        if phone and not PH_MOBILE_RE.match(phone):
            errors.append(f"{phone_field.replace('_', ' ').title()}: {PHONE_MSG}")

    valid_program_types = {c[0] for c in StudentRegistration.ProgramType.choices}
    if data.get("program_type") and data["program_type"] not in valid_program_types:
        errors.append("Invalid program type.")

    if (
        data.get("program_type") == StudentRegistration.ProgramType.TRAINING_WITH_ASSESSMENT
        and not data.get("preferred_schedule")
    ):
        errors.append("Preferred schedule is required.")

    from backend.system_admin.schedules import enrollment_schedule_codes

    valid_schedules = set(enrollment_schedule_codes()) | {c[0] for c in StudentRegistration.PreferredSchedule.choices}
    if data.get("preferred_schedule") and data["preferred_schedule"] not in valid_schedules:
        errors.append("Invalid preferred schedule.")

    program = (data.get("selected_program") or "").strip()
    if program and program not in enrollment_program_options():
        errors.append("Invalid program selection.")

    return errors


def create_student_registration(data):
    """Create User, StudentProfile or CandidateProfile, and StudentRegistration. Returns registration instance."""
    password = data.pop("password")
    data.pop("password_confirm", None)
    email = data["email"]

    with transaction.atomic():
        user = User.objects.create_user(
            username=email,
            email=email,
            password=password,
            first_name=data["first_name"],
            last_name=data["last_name"],
        )
        program_type = data.get("program_type")
        if program_type == StudentRegistration.ProgramType.ASSESSMENT_ONLY:
            CandidateProfile.objects.create(user=user)
        else:
            StudentProfile.objects.create(user=user)
        return StudentRegistration.objects.create(user=user, **data)

def send_registration_confirmation_email(registration):
    """
    Sends an account creation confirmation email to the newly registered student.
    """
    subject = f"Registration Received — Reference No. {registration.reference_id}"

    context = {
        "student_name": f"{registration.first_name} {registration.last_name}",
        "reference_id": registration.reference_id,
        "program": registration.selected_program,
        "email": registration.email,
    }

    # 1. Clean plain-text fallback (no raw localhost links)
    message = (
        f"Hello {context['student_name']},\n\n"
        f"Thank you for registering at VTIAC (Valiant Technical Institute & Accreditation Center).\n\n"
        f"Your Official Reference ID is: {context['reference_id']}\n"
        f"Enrolled Program: {context['program']}\n"
        f"Registered Login Email: {context['email']}\n\n"
        f"Next Steps:\n"
        f"1. Save your Reference ID for inquiries with the Registrar Office.\n"
        f"2. Your submitted documents will be reviewed by Admissions.\n"
        f"3. You can access the Student Portal using your registered email and the password you set during registration.\n\n"
        f"— Office of the Registrar\n"
        f"Valiant Technical Institute & Accreditation Center"
    )

    # 2. Rich branded HTML version
    html_message = render_to_string("emails/registration_success.html", context)

    try:
        send_mail(
            subject=subject,
            message=message,
            html_message=html_message,
            from_email=settings.DEFAULT_FROM_EMAIL,
            recipient_list=[registration.email],
            fail_silently=False,
        )
        return True, ""
    except Exception:
        return False, "Server busy — email could not be sent."