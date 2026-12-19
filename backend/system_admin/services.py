"""System admin portal page context (plain Django)."""

ADMIN_ROLE = "admin"

ADMIN_MODULE_ORDER = (
    "dashboard",
    "reports",
    "touch-logs",
    "system-settings",
    "user-management",
    "settings",
)

ADMIN_MODULES = {
    "dashboard": {
        "label": "Dashboard",
        "icon_bi": "bi-house-door-fill",
        "title": "Admin Dashboard",
        "subtitle": "",
        "template": "admin/dashboard.html",
        "route": "/dashboard/admin/",
        "sidebar": True,
    },
    "reports": {
        "label": "Reports Center",
        "icon_bi": "bi-bar-chart-line-fill",
        "title": "Institutional Reports Center",
        "subtitle": "Enrollment, payments, performance, and E.G.A.C.E in one place",
        "template": "admin/reports.html",
        "sidebar": True,
    },
    "touch-logs": {
        "label": "Touch Logs",
        "icon_bi": "bi-clock-history",
        "title": "Touch & Audit Logs",
        "subtitle": "Track 'Who is last touch' modifications across Cashier, Registrar, and Admin portals",
        "template": "admin/touch_logs.html",
        "route": "/admin/touch-logs/",
        "sidebar": True,
    },
    "system-settings": {
        "label": "System Settings",
        "icon_bi": "bi-sliders",
        "title": "System Settings",
        "subtitle": "Manage NC programs, fees, fiscal year, and enrollment",
        "template": "admin/system_settings.html",
        "sidebar": True,
    },
    "user-management": {
        "label": "User Management",
        "icon_bi": "bi-people-fill",
        "title": "User Management",
        "subtitle": "Create and manage staff and student portal accounts",
        "template": "admin/user_management.html",
        "sidebar": True,
    },
    "settings": {
        "label": "Settings",
        "icon_bi": "bi-gear-fill",
        "title": "Settings",
        "subtitle": "Manage your preferences and account settings",
        "template": "admin/settings.html",
        "sidebar": True,
    },
}

MODULE_ALIASES = {}

ALLOWED_MODULES = frozenset(ADMIN_MODULES.keys())


def get_fiscal_year_label():
    from .program_config import fiscal_year_label

    return fiscal_year_label()


def admin_route(slug):
    meta = ADMIN_MODULES[slug]
    return meta.get("route", f"/admin/{slug}/")


def admin_sidebar():
    menu = []
    for slug in ADMIN_MODULE_ORDER:
        meta = ADMIN_MODULES[slug]
        if meta.get("sidebar", True) is False:
            continue
        menu.append(
            {
                "label": meta["label"],
                "route": admin_route(slug),
                "icon_bi": meta.get("icon_bi", "bi-circle"),
            }
        )
    return menu


def normalize_module(module):
    module = (module or "dashboard").lower()
    module = MODULE_ALIASES.get(module, module)
    if module not in ALLOWED_MODULES:
        return "dashboard"
    return module


def module_page_context(module, request=None):
    module = normalize_module(module)
    meta = ADMIN_MODULES[module]
    ctx = {
        "module": module,
        "active_menu": meta["label"],
        "page_title": meta.get("title", meta["label"]),
        "page_subtitle": meta.get("subtitle", ""),
        "sidebar_menu": admin_sidebar(),
        "fiscal_year_label": get_fiscal_year_label(),
        "portal_role_label": "Administrator",
    }
    if module == "settings":
        from backend.core.staff_settings_views import staff_settings_page_context

        user = getattr(request, "user", None) if request else None
        ctx.update(staff_settings_page_context(user))
    if module == "dashboard":
        from .dashboard_stats import admin_dashboard_stats

        start = (request.GET.get("start_date") or "").strip() if request else ""
        end = (request.GET.get("end_date") or "").strip() if request else ""
        stats = admin_dashboard_stats(start_date=start or None, end_date=end or None)
        ctx["admin_dashboard_stats"] = stats
        ctx["dashboard_filter_start"] = stats.get("filterStart") or start
        ctx["dashboard_filter_end"] = stats.get("filterEnd") or end
    if module == "reports":
        from .institutional_reports import institutional_reports_payload

        ctx["institutional_reports"] = institutional_reports_payload()
    if module == "touch-logs":
        from .touch_logger import get_touch_logs_page_context

        ctx.update(get_touch_logs_page_context(request))
    if module == "user-management":
        from backend.trainer.services import PROGRAM_QUALIFICATIONS

        ctx["program_qualifications"] = PROGRAM_QUALIFICATIONS
    return ctx


def module_template(module):
    module = normalize_module(module)
    return ADMIN_MODULES[module].get("template", "admin/page.html")
