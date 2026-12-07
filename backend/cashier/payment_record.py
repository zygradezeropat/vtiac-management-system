"""Record cashier payments and sync to the student portal."""

from decimal import Decimal, InvalidOperation

from django.core.exceptions import PermissionDenied
from django.db import transaction
from django.utils import timezone

from backend.core.models import StaffProfile
from backend.student.models import StudentEnrollmentProfile, StudentRegistration
from backend.system_admin.touch_logger import log_staff_touch

from .balance import fee_balance_for_profile
from .models import CashierPayment
from .notifications import notify_payment_recorded

MIN_PAYMENT_AMOUNT = Decimal("500.00")


def _cashier_display_name(user) -> str:
    if not user or not getattr(user, "is_authenticated", False):
        return "Cashier"
    return (user.get_full_name() or "").strip() or user.get_username() or "Cashier"


def _validate_minimum_payment(
    paid_amount: Decimal,
    total_payable: Decimal,
    *,
    is_new_student: bool = False,
) -> None:
    if total_payable <= 0:
        return
    if paid_amount <= 0:
        raise ValueError("Paid amount must be greater than zero.")
    if total_payable < MIN_PAYMENT_AMOUNT:
        if paid_amount < total_payable:
            raise ValueError(
                f"Payment must cover the full balance of ₱{total_payable:,.2f}."
            )
        return
    if paid_amount < MIN_PAYMENT_AMOUNT:
        if is_new_student:
            raise ValueError(
                f"New students must pay at least ₱{MIN_PAYMENT_AMOUNT:,.2f} per transaction."
            )
        raise ValueError(
            f"Minimum payment per transaction is ₱{MIN_PAYMENT_AMOUNT:,.2f}."
        )


def _parse_decimal(value, field_name: str) -> Decimal:
    try:
        return Decimal(str(value)).quantize(Decimal("0.01"))
    except (InvalidOperation, TypeError) as exc:
        raise ValueError(f"Invalid {field_name}.") from exc


def _resolve_profile(
    *,
    profile_id,
    registration_id,
) -> tuple[StudentEnrollmentProfile, StudentRegistration | None]:
    profile = None
    reg = None

    if profile_id:
        try:
            profile = StudentEnrollmentProfile.objects.select_related(
                "registration", "user"
            ).get(pk=int(profile_id))
        except (StudentEnrollmentProfile.DoesNotExist, ValueError, TypeError):
            raise ValueError("Student profile not found.") from None
        reg = profile.registration
        if not reg and profile.user_id:
            reg = getattr(profile.user, "registration_application", None)
        return profile, reg

    if registration_id:
        try:
            reg = StudentRegistration.objects.get(pk=registration_id)
        except (StudentRegistration.DoesNotExist, ValueError, TypeError):
            raise ValueError("Registration not found.") from None
        from backend.registrar.pending_enrollment import _profile_for_registration

        profile = _profile_for_registration(reg)
        if not profile:
            raise ValueError(
                "This student has no enrollment profile yet. Complete enrollment before recording payment."
            )
        return profile, reg

    raise ValueError("profile_id or registration_id is required.")


@transaction.atomic
def record_cashier_payment(*, user, payload: dict) -> dict:
    profile, reg = _resolve_profile(
        profile_id=payload.get("studentId") or payload.get("profile_id"),
        registration_id=payload.get("registrationId") or payload.get("registration_id"),
    )

    # Cross-role editing guard:
    # If the user is a Registrar acting as Cashier, they can ONLY process transactions
    # that dedicated Cashier staff has NOT touched.
    user_primary_role = getattr(getattr(user, "staff_profile", None), "role", "")
    if user_primary_role == StaffProfile.Role.REGISTRAR:
        if profile and profile.cashier_payments.filter(
            recorded_by__staff_profile__role=StaffProfile.Role.CASHIER
        ).exists():
            raise PermissionDenied(
                "Permission denied: This transaction was processed by Cashier staff and cannot be modified while acting as cashier."
            )

    if (reg and reg.status != StudentRegistration.Status.APPROVED) and (
        not profile.documents_review_released
    ):
        raise ValueError("This student has not yet been released to payment by the registrar.")

    control_number = (payload.get("controlNumber") or "").strip()
    if not control_number:
        raise ValueError("Control number is required.")
    if CashierPayment.objects.filter(control_number=control_number).exists():
        raise ValueError(f"Control number {control_number} is already used.")

    particulars = payload.get("particulars") or []
    if not isinstance(particulars, list) or not particulars:
        raise ValueError("At least one particular is required.")

    cleaned_particulars = []
    for item in particulars:
        desc = (item.get("description") or "").strip()
        amount = _parse_decimal(item.get("amount", 0), "amount")
        if desc or amount != 0:
            cleaned_particulars.append({"description": desc, "amount": float(amount)})

    is_scholar = bool(payload.get("isScholar"))
    scholar_code_name = (payload.get("scholarCodeName") or "").strip()
    voucher_amount = Decimal("0")
    if is_scholar and payload.get("voucherAmount"):
        voucher_amount = max(Decimal("0"), _parse_decimal(payload.get("voucherAmount", 0), "voucher amount"))

    if is_scholar and voucher_amount > Decimal("0"):
        cleaned_particulars.append({
            "description": f"Less: Scholar Grant Voucher ({scholar_code_name or 'Grant'})",
            "amount": -float(voucher_amount),
            "isVoucher": True,
        })

    if not cleaned_particulars:
        raise ValueError("At least one particular is required.")

    if is_scholar and voucher_amount > Decimal("0"):
        subtotal = Decimal(str(sum(p["amount"] for p in cleaned_particulars if not p.get("isVoucher"))))
        total_payable = max(Decimal("0"), subtotal - voucher_amount)
    else:
        total_payable = _parse_decimal(
            payload.get("totalPayable") or sum(p["amount"] for p in cleaned_particulars),
            "total payable",
        )
    program = profile.selected_program or (reg.selected_program if reg else "")
    balance_before = fee_balance_for_profile(profile, program)

    amount_paid = _parse_decimal(payload.get("paidAmount", 0), "amount paid")
    is_new_student = Decimal(str(balance_before["totalPaid"])) <= 0
    _validate_minimum_payment(
        amount_paid, total_payable, is_new_student=is_new_student
    )

    credited_amount = min(amount_paid, total_payable)
    change_due = max(Decimal("0"), amount_paid - total_payable)
    paid_amount = credited_amount

    remaining_balance = max(Decimal("0"), total_payable - amount_paid)

    status = (payload.get("status") or "").strip()
    valid_statuses = {choice[0] for choice in CashierPayment.Status.choices}
    if status not in valid_statuses:
        if total_payable <= Decimal("0") or (amount_paid >= total_payable and total_payable > 0):
            status = CashierPayment.Status.FULL
        elif amount_paid > 0:
            status = CashierPayment.Status.PARTIAL
        else:
            status = CashierPayment.Status.UNPAID

    receipt_type = payload.get("receiptType") or CashierPayment.ReceiptType.INVOICE
    if receipt_type not in CashierPayment.ReceiptType.values:
        receipt_type = CashierPayment.ReceiptType.INVOICE

    student_name = (payload.get("studentName") or "").strip()
    if not student_name:
        student_name = f"{profile.first_name} {profile.last_name}".strip()

    now = timezone.now()
    payment = CashierPayment.objects.create(
        profile=profile,
        registration=reg,
        control_number=control_number,
        or_number=(payload.get("orNumber") or "").strip()[:64],
        receipt_type=receipt_type,
        student_name=student_name,
        particulars=cleaned_particulars,
        total_payable=total_payable,
        paid_amount=paid_amount,
        remaining_balance=remaining_balance,
        status=status,
        recorded_by=user if user.is_authenticated else None,
        last_touched_by=user if user.is_authenticated else None,
        last_touched_at=now,
        last_touched_role=user_primary_role or "cashier",
    )

    if profile:
        profile.last_touched_by = user if user.is_authenticated else None
        profile.last_touched_at = now
        profile.last_touched_role = user_primary_role or "cashier"
        profile.save(update_fields=["last_touched_by", "last_touched_at", "last_touched_role", "updated_at"])

    log_staff_touch(
        user=user,
        portal_role="cashier",
        module="cashier",
        action=f"Received Payment ({receipt_type})",
        target_type="CashierPayment",
        target_id=payment.control_number,
        target_name=student_name,
        details=f"Paid: ₱{paid_amount:,.2f} | Balance: ₱{remaining_balance:,.2f} | Status: {status} | OR: {payment.or_number or 'N/A'}",
    )

    notify_payment_recorded(profile, payment)

    if reg and reg.status != StudentRegistration.Status.APPROVED and (
        payment.status in (CashierPayment.Status.FULL, CashierPayment.Status.PARTIAL)
        or paid_amount > Decimal("0")
        or total_payable <= Decimal("0")
    ):
        reg.status = StudentRegistration.Status.APPROVED
        update_fields = ["status"]
        if user and getattr(user, "is_authenticated", False):
            reg.approved_by = user
            update_fields.append("approved_by")
        reg.save(update_fields=update_fields)

        log_staff_touch(
            user=user,
            portal_role=user_primary_role or "cashier",
            module="cashier",
            action="Auto-Approved Official Enrollment (Payment)",
            target_type="StudentRegistration",
            target_id=reg.reference_id,
            target_name=f"{reg.first_name} {reg.last_name}",
            details=f"Program: {reg.selected_program} | Status: Approved automatically upon payment ({payment.control_number})",
        )

        from backend.student.enrollment_notifications import (
            send_approval_notifications_in_background,
        )

        send_approval_notifications_in_background(profile, reg, force=False)

    return {
        "id": payment.pk,
        "controlNumber": payment.control_number,
        "status": payment.status,
        "paidAmount": float(payment.paid_amount),
        "amountPaid": float(amount_paid),
        "totalPayable": float(payment.total_payable),
        "remainingBalance": float(payment.remaining_balance),
        "changeDue": float(change_due),
        "cashierName": _cashier_display_name(user),
        **fee_balance_for_profile(profile, program),
    }
