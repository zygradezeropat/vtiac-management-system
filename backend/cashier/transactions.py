"""Serialize cashier payments for dashboard / history / reports APIs."""

from datetime import date, datetime, timedelta
from django.db.models import Sum
from django.utils import timezone

from .models import CashierPayment


def _particulars_summary(particulars) -> str:
    if not particulars:
        return "—"
    first = particulars[0].get("description", "Payment") if isinstance(particulars[0], dict) else "Payment"
    if len(particulars) > 1:
        return f"{first} +{len(particulars) - 1} more"
    return first


def _cashier_name_for_payment(payment: CashierPayment) -> str:
    user = payment.recorded_by
    if not user:
        return ""
    return (user.get_full_name() or "").strip() or user.get_username() or ""


def serialize_payment(payment: CashierPayment) -> dict:
    dt = timezone.localtime(payment.created_at)
    particulars = payment.particulars if isinstance(payment.particulars, list) else []
    return {
        "id": f"db-{payment.pk}",
        "serverPaymentId": payment.pk,
        "controlNumber": payment.control_number,
        "orNumber": payment.or_number or "",
        "receiptType": payment.receipt_type,
        "studentName": payment.student_name,
        "studentId": payment.profile_id,
        "registrationId": str(payment.registration_id) if payment.registration_id else None,
        "particulars": particulars,
        "totalPayable": float(payment.total_payable),
        "paidAmount": float(payment.paid_amount),
        "remainingBalance": float(payment.remaining_balance),
        "status": payment.status,
        "dateTime": dt.strftime("%b %d, %Y, %I:%M %p"),
        "createdAt": payment.created_at.isoformat(),
        "cashierName": _cashier_name_for_payment(payment),
    }


def list_transactions(limit: int | None = None) -> list[dict]:
    qs = CashierPayment.objects.select_related(
        "profile", "registration", "recorded_by"
    ).order_by("-created_at")
    if limit:
        qs = qs[:limit]
    return [serialize_payment(p) for p in qs]


def _local_dt(dt):
    return timezone.localtime(dt) if timezone.is_aware(dt) else timezone.make_aware(dt)


def _sum_paid(qs) -> float:
    total = qs.aggregate(total=Sum("paid_amount"))["total"]
    return float(total or 0)


def _period_starts():
    now = timezone.localtime(timezone.now())
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    month_start = today_start.replace(day=1)
    week_start = today_start - timedelta(days=now.weekday())
    year_start = today_start.replace(month=1, day=1)
    return today_start, month_start, week_start, year_start


def _parse_date_param(value: str | None) -> date | None:
    if not value:
        return None
    try:
        return date.fromisoformat(value.strip()[:10])
    except ValueError:
        return None


def _range_bounds(start: date, end: date):
    """Inclusive calendar dates → aware datetimes for created_at filters."""
    tz = timezone.get_current_timezone()
    start_dt = timezone.make_aware(datetime.combine(start, datetime.min.time()), tz)
    end_dt = timezone.make_aware(datetime.combine(end, datetime.max.time()), tz)
    return start_dt, end_dt


def _payments_in_range(qs, start: date | None, end: date | None):
    if start and end:
        start_dt, end_dt = _range_bounds(start, end)
        return qs.filter(created_at__gte=start_dt, created_at__lte=end_dt)
    return qs


def _list_item(payment: CashierPayment) -> dict:
    return {
        "controlNumber": payment.control_number,
        "studentName": payment.student_name,
        "paidAmount": float(payment.paid_amount),
        "totalPayable": float(payment.total_payable),
        "remainingBalance": float(payment.remaining_balance),
        "status": payment.status,
        "dateTime": _local_dt(payment.created_at).strftime("%b %d, %Y, %I:%M %p"),
    }


def reports_summary(
    *,
    start_date: str | None = None,
    end_date: str | None = None,
) -> dict:
    """Gross income + payment status breakdown from CashierPayment (paid_amount = collections)."""
    today_start, month_start, week_start, year_start = _period_starts()
    base = CashierPayment.objects.all()

    monthly_qs = base.filter(created_at__gte=month_start)
    weekly_qs = base.filter(created_at__gte=week_start)
    annual_qs = base.filter(created_at__gte=year_start)

    range_start = _parse_date_param(start_date) or month_start.date()
    range_end = _parse_date_param(end_date) or today_start.date()
    if range_start > range_end:
        range_start, range_end = range_end, range_start

    custom_qs = _payments_in_range(base, range_start, range_end)

    full_qs = base.filter(status=CashierPayment.Status.FULL)
    partial_qs = base.filter(status=CashierPayment.Status.PARTIAL)

    return {
        "monthlyIncome": _sum_paid(monthly_qs),
        "weeklyIncome": _sum_paid(weekly_qs),
        "annualIncome": _sum_paid(annual_qs),
        "totalIncome": _sum_paid(base),
        "customRange": {
            "startDate": range_start.isoformat(),
            "endDate": range_end.isoformat(),
            "income": _sum_paid(custom_qs),
            "transactionCount": custom_qs.count(),
        },
        "fullPayments": {
            "count": full_qs.count(),
            "amount": _sum_paid(full_qs),
            "items": [_list_item(p) for p in full_qs.order_by("-created_at")[:50]],
        },
        "partialPayments": {
            "count": partial_qs.count(),
            "amount": _sum_paid(partial_qs),
            "items": [_list_item(p) for p in partial_qs.order_by("-created_at")[:50]],
        },
        "totalRevenue": _sum_paid(base),
        "transactionCount": base.count(),
    }


def dashboard_stats(start_date: str | None = None, end_date: str | None = None) -> dict:
    parsed_start = _parse_date_param(start_date)
    parsed_end = _parse_date_param(end_date)
    has_range = bool(parsed_start or parsed_end)

    base_qs = CashierPayment.objects.order_by("-created_at")
    if has_range:
        qs = _payments_in_range(base_qs, parsed_start, parsed_end)
    else:
        qs = base_qs

    payments = list(qs)
    now = timezone.localtime(timezone.now())
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    week_start = today_start - timedelta(days=now.weekday())

    total_collections = sum((p.paid_amount for p in payments), 0)
    if has_range:
        today_count = len(payments)
        weekly_total = total_collections
    else:
        today_count = sum(1 for p in payments if timezone.localtime(p.created_at) >= today_start)
        weekly_total = sum(
            p.paid_amount for p in payments if timezone.localtime(p.created_at) >= week_start
        )

    students_rows = []
    try:
        from .student_search import list_students_for_cashier

        students_rows = list_students_for_cashier()
        active_count = sum(
            1 for s in students_rows if (s.get("totalRemaining") or 0) > 0
        )
    except Exception:
        students_with_balance = set()
        for p in payments:
            if p.remaining_balance > 0:
                students_with_balance.add(p.student_name)
        active_count = len(students_with_balance)

    month_names = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
    target_year = parsed_start.year if parsed_start else now.year
    monthly_totals = {m: 0.0 for m in range(1, 13)}
    for p in payments:
        dt = timezone.localtime(p.created_at)
        if dt.year == target_year:
            monthly_totals[dt.month] += float(p.paid_amount or 0)
    monthly_collections = [
        {"month": month_names[m - 1], "value": round(monthly_totals[m], 2)}
        for m in range(1, 13)
    ]

    end_day = parsed_end if parsed_end else now.date()
    last_7_days = [end_day - timedelta(days=i) for i in range(6, -1, -1)]
    daily_totals = {d: 0.0 for d in last_7_days}
    for p in base_qs:
        d = timezone.localtime(p.created_at).date()
        if d in daily_totals:
            daily_totals[d] += float(p.paid_amount or 0)
    daily_collections = [
        {
            "label": d.strftime("%a"),
            "date": d.isoformat(),
            "value": round(daily_totals[d], 2),
            "isToday": d == end_day,
        }
        for d in last_7_days
    ]
    today_total = round(daily_totals[end_day], 2)

    paid_full = sum(1 for s in students_rows if (s.get("totalPaid") or 0) > 0 and (s.get("totalRemaining") or 0) <= 0)
    paid_partial = sum(1 for s in students_rows if (s.get("totalPaid") or 0) > 0 and (s.get("totalRemaining") or 0) > 0)
    unpaid_zero = sum(1 for s in students_rows if (s.get("totalPaid") or 0) <= 0 and (s.get("totalRemaining") or 0) > 0)
    pie_accounts = [
        {"label": "Fully Paid", "value": paid_full, "color": "#00a859"},
        {"label": "Partial Balance", "value": paid_partial, "color": "#f59e0b"},
        {"label": "Unpaid", "value": unpaid_zero, "color": "#ef4444"},
    ]

    full_qs = qs.filter(remaining_balance__lte=0)
    partial_qs = qs.filter(remaining_balance__gt=0)

    def _list_item(p: CashierPayment) -> dict:
        return {
            "controlNumber": p.control_number,
            "studentName": p.student_name,
            "paidAmount": float(p.paid_amount),
            "totalPayable": float(p.total_payable),
            "dateTime": timezone.localtime(p.created_at).strftime("%Y-%m-%d %H:%M"),
        }

    return {
        "totalCollections": float(total_collections),
        "todayTransactions": today_count,
        "activeStudents": active_count,
        "weeklyTotal": float(weekly_total),
        "recentTransactions": [serialize_payment(p) for p in payments[:5]],
        "transactionCount": len(payments),
        "monthlyCollections": monthly_collections,
        "dailyCollections": daily_collections,
        "todayTotal": today_total,
        "currentMonthIndex": now.month - 1 if now.year == target_year else 0,
        "pieAccounts": [s for s in pie_accounts if s["value"] > 0],
        "fullPayments": {
            "count": full_qs.count(),
            "amount": _sum_paid(full_qs),
            "items": [_list_item(p) for p in full_qs.order_by("-created_at")[:50]],
        },
        "partialPayments": {
            "count": partial_qs.count(),
            "amount": _sum_paid(partial_qs),
            "items": [_list_item(p) for p in partial_qs.order_by("-created_at")[:50]],
        },
        "totalRevenue": float(total_collections),
        "filterStart": parsed_start.isoformat() if parsed_start else "",
        "filterEnd": parsed_end.isoformat() if parsed_end else "",
        "isFiltered": has_range,
    }
