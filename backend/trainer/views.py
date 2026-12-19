from django.contrib import messages
from django.contrib.auth.decorators import login_required
from django.http import JsonResponse
from django.shortcuts import redirect, render
from django.views.decorators.http import require_GET, require_POST

from backend.accounts.services import require_portal_access
from .services import (
    PROGRAM_QUALIFICATIONS,
    TRAINER_ROLE,
    create_trainer_account_request,
    module_page_context,
    module_template,
    normalize_module,
    parse_trainer_request_post,
    validate_trainer_request_data,
)
from .grading_api import (
    list_trainer_grade_records,
    parse_grade_post_body,
    save_trainer_student_grade,
)


def trainer_request(request):
    reference_id = request.session.pop("trainer_request_reference_id", None)

    if request.method == "POST":
        data = parse_trainer_request_post(request.POST)
        errors = validate_trainer_request_data(data)

        if errors:
            for msg in errors:
                messages.error(request, msg)
            return redirect("trainer_request")

        try:
            registration = create_trainer_account_request(data)
        except Exception as exc:
            messages.error(request, f"Could not submit request: {exc}")
            return redirect("trainer_request")

        request.session["trainer_request_reference_id"] = registration.reference_id
        messages.success(
            request,
            "Your trainer account request was submitted. The registrar will review it.",
        )
        return redirect("trainer_request")

    return render(
        request,
        "auth/trainer_request.html",
        {
            "program_qualifications": PROGRAM_QUALIFICATIONS,
            "reference_id": reference_id,
            "show_confirmation": bool(reference_id),
        },
    )


@login_required(login_url="/")
def dashboard(request):
    return module_page(request, "dashboard")


@login_required(login_url="/")
def module_page(request, module):
    denied = require_portal_access(request, TRAINER_ROLE)
    if denied:
        return denied

    module = normalize_module(module)
    return render(
        request,
        module_template(module),
        module_page_context(module, request),
    )


@login_required(login_url="/")
@require_POST
def settings_profile_api(request):
    from backend.core.staff_settings_views import settings_profile_api as core_api

    denied = require_portal_access(request, TRAINER_ROLE)
    if denied:
        return JsonResponse({"ok": False, "message": "Access denied."}, status=403)
    return core_api(request)


@login_required(login_url="/")
@require_POST
def settings_password_api(request):
    from backend.core.staff_settings_views import settings_password_api as core_api

    denied = require_portal_access(request, TRAINER_ROLE)
    if denied:
        return JsonResponse({"ok": False, "message": "Access denied."}, status=403)
    return core_api(request)


@login_required(login_url="/")
@require_POST
def grading_save_api(request):
    denied = require_portal_access(request, TRAINER_ROLE)
    if denied:
        return JsonResponse({"ok": False, "message": "Access denied."}, status=403)

    try:
        data = parse_grade_post_body(request)
        record = save_trainer_student_grade(request.user, data)
    except ValueError as exc:
        return JsonResponse({"ok": False, "message": str(exc)}, status=400)
    except Exception as exc:
        return JsonResponse(
            {"ok": False, "message": f"Could not save grades: {exc}"},
            status=500,
        )

    return JsonResponse(
        {
            "ok": True,
            "message": f"Grades for {record.student_name} saved successfully.",
            "student_key": record.student_key,
            "updated_at": record.updated_at.isoformat(),
        }
    )


@login_required(login_url="/")
@require_GET
def grading_records_api(request):
    denied = require_portal_access(request, TRAINER_ROLE)
    if denied:
        return JsonResponse({"ok": False, "message": "Access denied."}, status=403)

    records = list_trainer_grade_records(request.user)
    return JsonResponse({"ok": True, "records": records})

@login_required
def evaluations(request):
    return redirect("trainer_module", module="evaluations")


@login_required(login_url="/")
@require_POST
def sheet_excel_export_api(request):
    denied = require_portal_access(request, TRAINER_ROLE)
    if denied:
        return JsonResponse({"ok": False, "message": "Access denied."}, status=403)

    import io
    import json
    import re
    from django.http import HttpResponse
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
    from openpyxl.utils import get_column_letter

    try:
        payload = json.loads(request.body.decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        return JsonResponse({"ok": False, "message": "Invalid JSON payload."}, status=400)

    title = str(payload.get("title") or "Trainer Sheet").strip()[:120]
    raw_name = str(payload.get("filename") or "trainer-sheet").strip()
    safe_name = re.sub(r"[^a-zA-Z0-9_-]+", "-", raw_name).strip("-") or "trainer-sheet"
    header_rows = payload.get("header_rows") or []
    body_rows = payload.get("body_rows") or []

    wb = Workbook()
    ws = wb.active
    ws.title = re.sub(r"[\\/*?:\[\]]+", " ", title).strip()[:31] or "Sheet"

    thin_side = Side(border_style="thin", color="CBD5E1")
    border = Border(left=thin_side, right=thin_side, top=thin_side, bottom=thin_side)
    title_font = Font(name="Calibri", size=13, bold=True, color="14532D")
    header_fill = PatternFill(start_color="E2E8F0", end_color="E2E8F0", fill_type="solid")
    header_font = Font(name="Calibri", size=10, bold=True, color="0F172A")
    body_font = Font(name="Calibri", size=10, color="0F172A")
    center_align = Alignment(horizontal="center", vertical="center", wrap_text=True)
    left_align = Alignment(horizontal="left", vertical="center", wrap_text=True)

    # Track occupied cells for merged header rowspan/colspan
    occupied = set()
    max_col = 1
    header_start_row = 3

    for r_idx, row in enumerate(header_rows):
        excel_row = header_start_row + r_idx
        col_idx = 1
        for cell_data in row:
            while (excel_row, col_idx) in occupied:
                col_idx += 1
            text = str(cell_data.get("text") or "").strip()
            rowspan = max(1, int(cell_data.get("rowspan") or 1))
            colspan = max(1, int(cell_data.get("colspan") or 1))

            c = ws.cell(row=excel_row, column=col_idx, value=text)
            c.font = header_font
            c.fill = header_fill
            c.alignment = center_align
            c.border = border

            for rr in range(excel_row, excel_row + rowspan):
                for cc in range(col_idx, col_idx + colspan):
                    occupied.add((rr, cc))
                    sc = ws.cell(row=rr, column=cc)
                    sc.fill = header_fill
                    sc.border = border
                    if cc > max_col:
                        max_col = cc

            if rowspan > 1 or colspan > 1:
                ws.merge_cells(
                    start_row=excel_row,
                    start_column=col_idx,
                    end_row=excel_row + rowspan - 1,
                    end_column=col_idx + colspan - 1,
                )
            col_idx += colspan

    body_start_row = header_start_row + max(len(header_rows), 1)
    for b_idx, row in enumerate(body_rows):
        excel_row = body_start_row + b_idx
        for c_idx, val in enumerate(row, start=1):
            if c_idx > max_col:
                max_col = c_idx
            text = "" if val is None else str(val).strip()
            cell = ws.cell(row=excel_row, column=c_idx, value=text)
            cell.font = body_font
            cell.border = border
            cell.alignment = left_align if c_idx in (2, 3, 4) else center_align

    # Title banner row
    ws.cell(row=1, column=1, value=title).font = title_font
    if max_col > 1:
        ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=max_col)

    # Auto-fit column widths
    for col_idx in range(1, max_col + 1):
        col_letter = get_column_letter(col_idx)
        max_len = 0
        for row in ws.iter_rows(min_row=header_start_row, max_row=ws.max_row, min_col=col_idx, max_col=col_idx):
            v = row[0].value
            if v is not None:
                max_len = max(max_len, len(str(v)))
        ws.column_dimensions[col_letter].width = max(6, min(max_len + 4, 28))

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    resp = HttpResponse(
        buf.getvalue(),
        content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )
    resp["Content-Disposition"] = f'attachment; filename="{safe_name}.xlsx"'
    return resp