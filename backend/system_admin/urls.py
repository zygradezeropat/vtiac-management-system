from django.urls import path

from . import api, views

urlpatterns = [
    path("dashboard/admin/", views.dashboard, name="admin_dashboard"),
    path("admin/api/users/", api.users_list, name="admin_users_list"),
    path("admin/api/users/create/", api.users_create, name="admin_users_create"),
    path("admin/api/users/<int:user_id>/", api.users_update, name="admin_users_update"),
    path(
        "admin/api/users/<int:user_id>/reset-password/",
        api.users_reset_password,
        name="admin_users_reset_password",
    ),
    path("admin/api/system-settings/", api.system_settings_get, name="admin_system_settings_get"),
    path(
        "admin/api/system-settings/update/",
        api.system_settings_update,
        name="admin_system_settings_update",
    ),
    path("admin/api/programs/create/", api.programs_create, name="admin_programs_create"),
    path(
        "admin/api/programs/<int:program_id>/",
        api.programs_update,
        name="admin_programs_update",
    ),
    path(
        "admin/api/programs/<int:program_id>/delete/",
        api.programs_delete,
        name="admin_programs_delete",
    ),
    path(
        "admin/api/programs/<int:program_id>/competencies/",
        api.program_competencies_manage,
        name="admin_program_competencies_manage",
    ),
    path(
        "admin/api/competencies/library/",
        api.competencies_library,
        name="admin_competencies_library",
    ),
    path(
        "admin/api/competencies/extract-pdf/",
        api.extract_competencies_from_pdf,
        name="admin_extract_competencies_pdf",
    ),
    path("admin/api/schedules/", api.schedules_list, name="admin_schedules_list"),
    path("api/schedules/", api.public_schedules_list, name="public_schedules_list"),
    path("admin/api/schedules/create/", api.schedules_create, name="admin_schedules_create"),
    path(
        "admin/api/schedules/<int:schedule_id>/",
        api.schedules_update,
        name="admin_schedules_update",
    ),
    path(
        "admin/api/schedules/<int:schedule_id>/delete/",
        api.schedules_delete,
        name="admin_schedules_delete",
    ),
    path("admin/api/assessments/", api.assessments_list, name="admin_assessments_list"),
    path("admin/api/assessments/create/", api.assessments_create, name="admin_assessments_create"),
    path(
        "admin/api/assessments/<int:assessment_id>/",
        api.assessments_update,
        name="admin_assessments_update",
    ),
    path(
        "admin/api/assessments/<int:assessment_id>/delete/",
        api.assessments_delete,
        name="admin_assessments_delete",
    ),
    path(
        "admin/api/assessments/<int:assessment_id>/competencies/",
        api.assessments_competencies,
        name="admin_assessments_competencies",
    ),
    path("admin/api/touch-logs/", api.touch_logs_api, name="admin_touch_logs_api"),
    path("admin/api/evaluation-criteria/", api.evaluation_criteria_api, name="admin_evaluation_criteria_api"),
    path("admin/<str:module>/", views.module_page, name="admin_module"),
]
