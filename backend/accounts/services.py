
from django.contrib import messages
from django.contrib.auth import authenticate, get_user_model, login, logout
from django.shortcuts import redirect

from backend.core.models import StaffProfile
from backend.core.services import STAFF_LOGIN_ROLES, landing_context
from backend.student.models import (
    CandidateProfile,
    StudentEnrollmentProfile,
    StudentProfile,
    StudentRegistration,
)

User = get_user_model()

STUDENT_ROLE = "student"
LOGIN_CREDENTIALS_ERROR = "Incorrect password/email, please try again."
STAFF_ROLES = frozenset(
    {
        StaffProfile.Role.REGISTRAR,
        StaffProfile.Role.CASHIER,
        StaffProfile.Role.TRAINER,
        StaffProfile.Role.ADMIN,
    }
)
PORTAL_ROLES = STAFF_ROLES | {STUDENT_ROLE}

ROLE_TITLES = {
    "registrar": "Registrar",
    "cashier": "Cashier",
    "trainer": "Trainer",
    "admin": "Admin",
    "student": "Student",
}

LOGIN_PORTAL_COPY = {
    "student": {
        "help_title": "Student Login",
        "help_text": (
            "Use the email and password you set during registration. "
            "New here? Register first, then return to sign in."
        ),
        "help_link_register": True,
    },
    "registrar": {
        "help_title": "Registrar Login",
        "help_text": "Sign in with your registrar staff account. Sample credentials are shown below for testing.",
        "help_link_register": False,
    },
    "cashier": {
        "help_title": "Cashier Login",
        "help_text": "Sign in with your cashier staff account. Sample credentials are shown below for testing.",
        "help_link_register": False,
    },
    "trainer": {
        "help_title": "Trainer Login",
        "help_text": "Sign in with your trainer staff account. Sample credentials are shown below for testing.",
        "help_link_register": False,
    },
    "admin": {
        "help_title": "Admin Login",
        "help_text": "Sign in with your system admin staff account. Sample credentials are shown below for testing.",
        "help_link_register": False,
    },
}


DASHBOARD_URL_NAMES = {
    STUDENT_ROLE: "student_dashboard",
    StaffProfile.Role.REGISTRAR: "dashboard_registrar_redirect",
    StaffProfile.Role.CASHIER: "cashier_dashboard",
    StaffProfile.Role.TRAINER: "trainer_dashboard",
    StaffProfile.Role.ADMIN: "admin_dashboard",
}


def dashboard_url_name(role):
    return DASHBOARD_URL_NAMES.get((role or "").lower())


def redirect_to_dashboard(role, user=None):
    if (role or "").lower() in (STUDENT_ROLE, "candidate") and user and getattr(user, "is_authenticated", False):
        if hasattr(user, "candidate_profile"):
            return redirect("candidate_dashboard")
        reg = getattr(user, "registration_application", None)
        if reg and reg.program_type == "assessment_only":
            return redirect("candidate_dashboard")
        profile = getattr(user, "enrollment_profile", None)
        if profile and profile.program_type == "assessment_only":
            return redirect("candidate_dashboard")
    url_name = dashboard_url_name(role)
    if url_name:
        return redirect(url_name)
    return redirect("landing")


def require_portal_access(request, role):
    role = (role or "").lower()
    if not request.user.is_authenticated:
        messages.error(request, "Please sign in to continue.")
        return redirect("login", role=role)

    if role in (STUDENT_ROLE, "candidate"):
        has_access = (
            StudentProfile.objects.filter(user=request.user).exists()
            or CandidateProfile.objects.filter(user=request.user).exists()
            or StudentRegistration.objects.filter(user=request.user).exists()
            or StudentEnrollmentProfile.objects.filter(user=request.user).exists()
        )
        if not has_access:
            messages.error(request, "This account is not set up for student or candidate portal access.")
            return redirect("login", role=STUDENT_ROLE)

        if not StudentProfile.objects.filter(user=request.user).exists() and not CandidateProfile.objects.filter(user=request.user).exists():
            reg = getattr(request.user, "registration_application", None)
            if reg and getattr(reg, "program_type", "") == "assessment_only":
                CandidateProfile.objects.get_or_create(user=request.user)
            else:
                StudentProfile.objects.get_or_create(user=request.user)

        from backend.student.services import student_graduation_retention_info
        ret_info = student_graduation_retention_info(request.user)
        is_cand = (
            CandidateProfile.objects.filter(user=request.user).exists()
            or getattr(getattr(request.user, "registration_application", None), "program_type", "") == "assessment_only"
        )
        if ret_info.get("retention_expired"):
            request.user.is_active = False
            request.user.save(update_fields=["is_active"])
            logout(request)
            request.session.flush()
            deact_msg = (
                "Your account has been deactivated. Candidate accounts remain active for 1 year (365 days) following assessment completion."
                if is_cand else
                "Your account has been deactivated. Graduate accounts remain active for 1 year (365 days) following graduation."
            )
            messages.error(request, deact_msg)
            return redirect("login", role=STUDENT_ROLE)

        request.session["portal_role"] = "candidate" if is_cand else STUDENT_ROLE
        return None

    if role not in STAFF_ROLES:
        return redirect("landing")

    try:
        profile = request.user.staff_profile
    except StaffProfile.DoesNotExist:
        messages.error(request, "This account is not set up for staff portal access.")
        return redirect("login", role=role)

    allowed_roles = profile.get_allowed_roles()
    if role not in allowed_roles:
        messages.error(
            request,
            f"You do not have access to the {role.title()} portal.",
        )
        return redirect_to_dashboard(profile.role, user=request.user)

    request.session["portal_role"] = role
    return None


def login_page_context(role):
    role = (role or "").lower()
    role_title = ROLE_TITLES.get(role, "Student")
    copy = LOGIN_PORTAL_COPY.get(role, LOGIN_PORTAL_COPY["student"])
    return {
        "role": role,
        "role_title": role_title,
        "portal_label": f"{role_title} Portal",
        "card_title": f"{role_title} Login",
        "submit_label": f"Login as {role_title}",
        "help_title": copy["help_title"],
        "help_text": copy["help_text"],
        "help_link_register": copy.get("help_link_register", False),
        "account_request_prompt": copy.get("account_request_prompt", ""),
        "account_request_link_label": copy.get("account_request_link_label", ""),
        "show_account_request_link": bool(copy.get("account_request_link_label")),
        "is_staff_role": role in STAFF_ROLES,
        "can_login": role in PORTAL_ROLES,
        **landing_context(
            active_staff_role=role if role in STAFF_ROLES else None,
        ),
    }


def _authenticate_portal_user(request, email, password):
    """Authenticate by email (case-insensitive fallback) without bypassing password check."""
    user = authenticate(request, username=email, password=password)
    if user is not None:
        return user
    try:
        candidate = User.objects.get(email__iexact=email)
    except User.DoesNotExist:
        return None
    if not candidate.check_password(password):
        return None
    return candidate


def _inactive_account_message(user) -> str:
    from backend.student.services import student_graduation_retention_info

    ret_info = student_graduation_retention_info(user)
    if ret_info.get("retention_expired") or (
        ret_info.get("is_graduated") and ret_info.get("days_passed", 0) >= 365
    ):
        is_cand = (
            CandidateProfile.objects.filter(user=user).exists()
            or getattr(getattr(user, "registration_application", None), "program_type", "")
            == "assessment_only"
        )
        return (
            "Your account has been deactivated. Candidate accounts remain active for 1 year (365 days) following assessment completion."
            if is_cand
            else "Your account has been deactivated. Graduate accounts remain active for 1 year (365 days) following graduation."
        )
    return LOGIN_CREDENTIALS_ERROR


def _ensure_student_or_candidate_profile(user):
    if not StudentProfile.objects.filter(user=user).exists() and not CandidateProfile.objects.filter(user=user).exists():
        reg = getattr(user, "registration_application", None)
        if reg and getattr(reg, "program_type", "") == "assessment_only":
            CandidateProfile.objects.get_or_create(user=user)
        else:
            StudentProfile.objects.get_or_create(user=user)


def _has_student_or_candidate_access(user) -> bool:
    return (
        StudentProfile.objects.filter(user=user).exists()
        or CandidateProfile.objects.filter(user=user).exists()
        or StudentRegistration.objects.filter(user=user).exists()
        or StudentEnrollmentProfile.objects.filter(user=user).exists()
    )


def resolve_user_portal_role(user):
    """Determine a user's primary portal role automatically from their DB profile."""
    try:
        staff = user.staff_profile
        if staff and staff.role in STAFF_ROLES:
            return staff.role
    except StaffProfile.DoesNotExist:
        pass
    if getattr(user, "is_superuser", False):
        return StaffProfile.Role.ADMIN
    if _has_student_or_candidate_access(user):
        return STUDENT_ROLE
    return None


def handle_unified_login_post(request):
    """Unified login: authenticate user, detect role from DB, and redirect to their dashboard."""
    email = request.POST.get("email", "").strip().lower()
    password = request.POST.get("password", "")

    if not email or not password:
        messages.error(request, LOGIN_CREDENTIALS_ERROR)
        return redirect("landing")

    user = _authenticate_portal_user(request, email, password)
    if user is None:
        messages.error(request, LOGIN_CREDENTIALS_ERROR)
        return redirect("landing")

    if not user.is_active:
        messages.error(request, _inactive_account_message(user))
        return redirect("landing")

    role = resolve_user_portal_role(user)
    if not role:
        messages.error(request, LOGIN_CREDENTIALS_ERROR)
        return redirect("landing")

    if role == STUDENT_ROLE:
        _ensure_student_or_candidate_profile(user)
        from backend.student.services import student_graduation_retention_info

        ret_info = student_graduation_retention_info(user)
        if ret_info.get("retention_expired"):
            user.is_active = False
            user.save(update_fields=["is_active"])
            messages.error(request, _inactive_account_message(user))
            return redirect("landing")

    login(request, user)
    request.session["portal_role"] = role
    return redirect_to_dashboard(role, user=user)


def handle_portal_login_post(request, role):
    role = (role or "").lower()
    if role not in PORTAL_ROLES:
        messages.error(request, "Invalid portal role.")
        return redirect("landing")

    email = request.POST.get("email", "").strip().lower()
    password = request.POST.get("password", "")

    if not email or not password:
        messages.error(request, LOGIN_CREDENTIALS_ERROR)
        return redirect("login", role=role)

    user = _authenticate_portal_user(request, email, password)
    if user is None:
        messages.error(request, LOGIN_CREDENTIALS_ERROR)
        return redirect("login", role=role)

    if not user.is_active:
        messages.error(request, _inactive_account_message(user))
        return redirect("login", role=role)

    if role in (STUDENT_ROLE, "candidate"):
        if not _has_student_or_candidate_access(user):
            messages.error(request, LOGIN_CREDENTIALS_ERROR)
            return redirect("login", role=role)

        _ensure_student_or_candidate_profile(user)

        from backend.student.services import student_graduation_retention_info
        ret_info = student_graduation_retention_info(user)
        if ret_info.get("retention_expired"):
            user.is_active = False
            user.save(update_fields=["is_active"])
            messages.error(request, _inactive_account_message(user))
            return redirect("login", role=role)
    else:
        try:
            profile = user.staff_profile
        except StaffProfile.DoesNotExist:
            messages.error(request, LOGIN_CREDENTIALS_ERROR)
            return redirect("login", role=role)
        if role not in profile.get_allowed_roles():
            messages.error(request, LOGIN_CREDENTIALS_ERROR)
            return redirect("login", role=role)

    login(request, user)
    request.session["portal_role"] = role
    return redirect_to_dashboard(role, user=user)


def handle_portal_logout(request):
    logout(request)
    request.session.flush()
    messages.success(request, "You have been signed out.")
    return redirect("landing")
