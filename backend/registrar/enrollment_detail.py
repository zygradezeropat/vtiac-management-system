"""Learner profile detail for registrar enrollment view modal."""

import json
from pathlib import Path

from django.conf import settings
from django.contrib.auth.decorators import login_required
from django.http import JsonResponse
from django.utils import timezone
from django.views.decorators.http import require_http_methods

from backend.core.models import StaffProfile
from backend.accounts.services import require_portal_access
from backend.student.assessment_enrollment import (
    ASSESSMENT_CLIENT_TYPES,
    ASSESSMENT_DEFAULT_SCHOOL_ADDRESS,
    ASSESSMENT_DEFAULT_SCHOOL_NAME,
    ASSESSMENT_TYPE_OPTIONS,
    TESDA_ASSESSMENT_EDUCATION_CHOICES,
    TESDA_ASSESSMENT_EMPLOYMENT_CHOICES,
    assessment_form_initial_extra,
    merge_assessment_application_data,
)
from backend.student.document_review import (
    all_reviewable_documents_approved,
    get_document_review_status,
)
from backend.student.document_submission import get_document_submission_indicators
from backend.student.enrollment_requirements import (
    ID_TYPE_CHOICES,
    REQUIREMENT_SPECS,
    get_requirement_specs,
)
from backend.student.models import (
    StudentEnrollmentDocument,
    StudentEnrollmentProfile,
    StudentRegistration,
)
from backend.student.services import (
    CLIENT_CLASSIFICATIONS,
    DISABILITY_CAUSES,
    DISABILITY_TYPES,
    EMPLOYMENT_STATUS_CHOICES,
    EMPLOYMENT_TYPE_CHOICES,
    EDUCATIONAL_ATTAINMENT_CHOICES,
    SCHOLARSHIP_TYPE_CHOICES,
    _enrollment_form_initial_from_profile,
    _enrollment_form_initial_from_registration,
)

from .pending_enrollment import _profile_for_registration, _registration_for_profile
from .services import REGISTRAR_ROLE

_CHOICE_MAPS = {
    "civil_status": dict(StudentRegistration.CivilStatus.choices),
    "employment_status": dict(EMPLOYMENT_STATUS_CHOICES),
    "employment_type": dict(EMPLOYMENT_TYPE_CHOICES),
    "educational_attainment": dict(EDUCATIONAL_ATTAINMENT_CHOICES),
    "scholarship_type": dict(SCHOLARSHIP_TYPE_CHOICES),
    "sex": dict(StudentRegistration.Gender.choices),
    "program_type": dict(StudentRegistration.ProgramType.choices),
}

_ADDRESS_CACHE = None


def _load_address_data():
    global _ADDRESS_CACHE
    if _ADDRESS_CACHE is not None:
        return _ADDRESS_CACHE
    base = Path(settings.BASE_DIR) / "static" / "data" / "address"
    _ADDRESS_CACHE = {
        "regions": json.loads((base / "region.json").read_text(encoding="utf-8")),
        "provinces": json.loads((base / "province.json").read_text(encoding="utf-8")),
        "cities": json.loads((base / "city.json").read_text(encoding="utf-8")),
        "barangays": json.loads((base / "barangay.json").read_text(encoding="utf-8")),
    }
    return _ADDRESS_CACHE


def _resolve_address_labels(region_code, province_code, city_code, barangay_code):
    from django.db.models import Q
    from backend.locations.models import Barangay, CityMunicipality, Province, Region

    def _lookup(model, code_val):
        val = (code_val or "").strip()
        if not val:
            return None
        return (
            model.objects.filter(Q(code=val) | Q(psgc_code=val))
            .order_by("-is_active")
            .values_list("name", flat=True)
            .first()
        )

    reg_name = _lookup(Region, region_code)
    prov_name = _lookup(Province, province_code)
    city_name = _lookup(CityMunicipality, city_code)
    brgy_name = _lookup(Barangay, barangay_code)

    if reg_name and prov_name and city_name and brgy_name:
        return {
            "region": reg_name,
            "province": prov_name,
            "city": city_name,
            "barangay": brgy_name,
        }

    data = _load_address_data()
    region = next((r for r in data["regions"] if r.get("region_code") == region_code), None)
    province = next((p for p in data["provinces"] if p.get("province_code") == province_code), None)
    city = next((c for c in data["cities"] if c.get("city_code") == city_code), None)
    barangay = next((b for b in data["barangays"] if b.get("brgy_code") == barangay_code), None)
    return {
        "region": reg_name or (region.get("region_name", region_code or "—") if region else (region_code or "—")),
        "province": prov_name or (province.get("province_name", province_code or "—") if province else (province_code or "—")),
        "city": city_name or (city.get("city_name", city_code or "—") if city else (city_code or "—")),
        "barangay": brgy_name or (barangay.get("brgy_name", barangay_code or "—") if barangay else (barangay_code or "—")),
    }


def _label(field: str, value: str) -> str:
    if not value:
        return "—"
    return _CHOICE_MAPS.get(field, {}).get(value, value.replace("_", " ").title())


def _id_type_label(id_type: str) -> str:
    if not id_type:
        return ""
    return dict(ID_TYPE_CHOICES).get(id_type, id_type.replace("_", " ").title())


def _doc_review_fields(profile: StudentEnrollmentProfile, document_key: str) -> dict:
    status = get_document_review_status(profile, document_key)
    rejection = ""
    if document_key == "profile_photo":
        rejection = (profile.photo_rejection_reason or "").strip()
    else:
        doc = profile.documents.filter(document_type=document_key).first()
        if doc:
            rejection = (doc.rejection_reason or "").strip()
    return {"reviewStatus": status, "rejectionReason": rejection, "reviewable": True}


def _build_review_documents(
    profile: StudentEnrollmentProfile | None,
    *,
    is_enrolled: bool = False,
) -> list:
    """Enrollment requirement files registrar reviews.

    Only the 5 student profile requirement documents are listed (1x1 photo is
    part of the learner profile, not a document review item). Missing required
    documents are included and flagged as missing without action buttons.
    """
    items = []
    doc_by_type = {}
    if profile:
        doc_by_type = {d.document_type: d for d in profile.documents.all()}

    specs = get_requirement_specs(profile)
    for spec in specs:
        key = spec["key"]
        doc = doc_by_type.get(key)
        has_file = bool(doc and doc.file)
        subtitle = ""
        if key == StudentEnrollmentDocument.DocumentType.VALID_ID and doc and doc.id_type:
            subtitle = _id_type_label(doc.id_type)

        if profile and has_file:
            review_info = _doc_review_fields(profile, key)
            review_status = review_info["reviewStatus"]
            if is_enrolled and review_status == "pending":
                review_status = "approved"
            items.append(
                {
                    "key": key,
                    "title": spec["title"],
                    "filename": doc.original_filename or doc.file.name.split("/")[-1],
                    "fileUrl": doc.file.url,
                    "subtitle": subtitle,
                    "uploadedAt": timezone.localtime(doc.uploaded_at).strftime("%b %d, %Y"),
                    "required": spec["required"],
                    "uploaded": True,
                    "isMissing": False,
                    "reviewStatus": review_status,
                    "rejectionReason": review_info["rejectionReason"],
                    "reviewable": not is_enrolled,
                }
            )
        elif spec["required"]:
            items.append(
                {
                    "key": key,
                    "title": spec["title"],
                    "filename": "",
                    "fileUrl": "",
                    "subtitle": subtitle,
                    "uploadedAt": "",
                    "required": True,
                    "uploaded": False,
                    "isMissing": True,
                    "reviewStatus": "missing",
                    "rejectionReason": "",
                    "reviewable": False,
                }
            )

    return items


def _build_payment_documents(profile: StudentEnrollmentProfile | None) -> list:
    if not profile:
        return []
    items = []
    for proof in profile.payment_proofs.order_by("-uploaded_at"):
        if not proof.file:
            continue
        ref = (proof.reference_note or "").strip()
        items.append(
            {
                "key": f"payment_{proof.pk}",
                "title": "Proof of Payment",
                "filename": proof.original_filename or proof.file.name.split("/")[-1],
                "fileUrl": proof.file.url,
                "subtitle": f"Ref: {ref}" if ref else "",
                "uploadedAt": timezone.localtime(proof.uploaded_at).strftime("%b %d, %Y"),
                "reviewable": False,
            }
        )
    return items


def _format_date(iso_value: str) -> str:
    if not iso_value:
        return "—"
    try:
        from datetime import date

        if len(iso_value) >= 10:
            d = date.fromisoformat(iso_value[:10])
            return d.strftime("%m/%d/%Y")
    except ValueError:
        pass
    return iso_value


def build_learner_profile_detail(profile: StudentEnrollmentProfile | None, reg: StudentRegistration | None):
    if profile and profile.profile_step_completed:
        initial = _enrollment_form_initial_from_profile(profile)
        source = "profile"
        entry_date = profile.entry_date.strftime("%m/%d/%y") if profile.entry_date else "—"
        tsmis = profile.tsmis or initial.get("reference_id") or "—"
        photo_url = profile.photo.url if profile.photo else ""
        noted_by = profile.noted_by or ""
        date_received = _format_date(initial.get("date_received") or "")
    elif reg:
        initial = _enrollment_form_initial_from_registration(reg)
        source = "registration"
        entry_date = reg.created_at.strftime("%m/%d/%y") if reg.created_at else "—"
        tsmis = reg.reference_id or "—"
        photo_url = ""
        noted_by = ""
        date_received = ""
    else:
        return {"error": "No enrollment record found."}

    if not photo_url and profile:
        passport_doc = profile.documents.filter(document_type="passport_photo").first()
        if passport_doc and passport_doc.file:
            photo_url = passport_doc.file.url

    program_type = initial.get("program_type") or StudentRegistration.ProgramType.TRAINING_WITH_ASSESSMENT
    is_training = program_type == StudentRegistration.ProgramType.TRAINING_WITH_ASSESSMENT

    addr = _resolve_address_labels(
        initial.get("region_code", ""),
        initial.get("province_code", ""),
        initial.get("city_code", ""),
        initial.get("barangay_code", ""),
    )

    last = initial.get("last_name") or ""
    ext = initial.get("name_extension")
    last_display = f"{last}{', ' + ext if ext else ''}"
    full_name = " ".join(
        p
        for p in [initial.get("first_name"), initial.get("middle_name"), last_display]
        if p
    ).strip()

    aa_raw = initial.get("assessment_application")
    if not aa_raw:
        if profile and profile.assessment_application_data:
            aa_raw = merge_assessment_application_data(profile.assessment_application_data)
        else:
            aa_raw = assessment_form_initial_extra(profile, reg).get("assessment_application", {})
    else:
        aa_raw = merge_assessment_application_data(aa_raw)

    birth_raw = initial.get("birth_date", "")
    birth_mm, birth_dd, birth_yy = "", "", ""
    if birth_raw:
        try:
            parts = str(birth_raw)[:10].split("-")
            if len(parts) == 3:
                birth_yy = parts[0]
                birth_mm = parts[1]
                birth_dd = parts[2]
        except Exception:
            pass

    age_val = str(aa_raw.get("age") or "").strip()
    if not age_val and birth_raw:
        try:
            from datetime import date
            bdate = date.fromisoformat(str(birth_raw)[:10])
            today = timezone.localdate()
            age_val = str(today.year - bdate.year - ((today.month, today.day) < (bdate.month, bdate.day)))
        except Exception:
            pass

    mid_name = (initial.get("middle_name") or "").strip()
    middle_initial = f"{mid_name[0].upper()}." if mid_name else ""

    edu_val = initial.get("educational_attainment", "")
    edu_dict = dict(TESDA_ASSESSMENT_EDUCATION_CHOICES)
    edu_dict.update(dict(EDUCATIONAL_ATTAINMENT_CHOICES))
    edu_label = edu_dict.get(edu_val, edu_val)

    emp_val = initial.get("employment_status", "")
    emp_dict = dict(TESDA_ASSESSMENT_EMPLOYMENT_CHOICES)
    emp_dict.update(dict(EMPLOYMENT_STATUS_CHOICES))
    emp_label = emp_dict.get(emp_val, emp_val)

    cs_val = initial.get("civil_status", "")
    cs_dict = dict(StudentRegistration.CivilStatus.choices)
    cs_label = cs_dict.get(cs_val, cs_val)

    assessment_payload = {
        "header": {
            "formCode": "TESDA-OP-CO-05-F26",
            "revision": "Rev. 00 — 03/01/17",
            "referenceNumber": reg.reference_id if reg else initial.get("reference_id", ""),
            "uli": initial.get("uli") or "",
            "signature": initial.get("signature") or full_name,
            "dateOfApplication": _format_date(initial.get("date_accomplished", "")) if initial.get("date_accomplished") else entry_date,
            "photoUrl": photo_url,
        },
        "school": {
            "name": aa_raw.get("school_name") or ASSESSMENT_DEFAULT_SCHOOL_NAME,
            "address": aa_raw.get("school_address") or ASSESSMENT_DEFAULT_SCHOOL_ADDRESS,
            "assessmentTitle": aa_raw.get("assessment_title") or initial.get("program_name", "—"),
            "assessmentTypes": list(aa_raw.get("assessment_types") or []),
            "assessmentTypeOptions": [
                {"value": val, "label": lbl} for val, lbl in ASSESSMENT_TYPE_OPTIONS
            ],
        },
        "section1_clientType": {
            "options": [
                {"value": val, "label": lbl} for val, lbl in ASSESSMENT_CLIENT_TYPES
            ],
            "selected": list(aa_raw.get("client_types") or []),
        },
        "section2_profile": {
            "name": {
                "surname": initial.get("last_name") or "",
                "firstName": initial.get("first_name") or "",
                "middleName": initial.get("middle_name") or "",
                "middleInitial": middle_initial,
                "nameExtension": initial.get("name_extension") or "",
            },
            "address": {
                "street": initial.get("street_house") or "—",
                "barangay": addr["barangay"],
                "district": initial.get("district") or "—",
                "city": addr["city"],
                "province": addr["province"],
                "region": addr["region"],
                "zipCode": aa_raw.get("zip_code") or "—",
            },
            "parents": {
                "motherName": aa_raw.get("mother_name") or "—",
                "fatherName": aa_raw.get("father_name") or "—",
            },
            "sex": initial.get("sex") or "",
            "civilStatus": cs_val,
            "civilStatusLabel": cs_label,
            "contact": {
                "tel": aa_raw.get("tel_number") or "—",
                "mobile": initial.get("contact_number") or "—",
                "email": initial.get("email") or "—",
                "fax": aa_raw.get("fax") or "—",
                "others": aa_raw.get("contact_other") or "—",
            },
            "education": {
                "value": edu_val,
                "label": edu_label,
                "options": [
                    {"value": val, "label": lbl} for val, lbl in TESDA_ASSESSMENT_EDUCATION_CHOICES
                ],
            },
            "employment": {
                "value": emp_val,
                "label": emp_label,
                "options": [
                    {"value": val, "label": lbl} for val, lbl in TESDA_ASSESSMENT_EMPLOYMENT_CHOICES
                ],
            },
            "birth": {
                "date": _format_date(initial.get("birth_date", "")),
                "mm": birth_mm,
                "dd": birth_dd,
                "yy": birth_yy,
                "birthplace": initial.get("birthplace") or "—",
                "age": age_val or "—",
            },
        },
        "section3_workExperience": aa_raw.get("work_experience") or [],
        "section4_trainingSeminars": aa_raw.get("training_seminars") or [],
        "section5_licensureExams": aa_raw.get("licensure_exams") or [],
        "section6_competencyAssessments": aa_raw.get("competency_assessments") or [],
    }

    # Resolve official receipt info from CashierPayment if available
    or_number = ""
    date_issued = ""
    try:
        from backend.cashier.models import CashierPayment
        latest_payment = None
        if profile:
            latest_payment = profile.cashier_payments.order_by("-created_at").first()
        elif reg:
            latest_payment = CashierPayment.objects.filter(registration=reg).order_by("-created_at").first()
        if latest_payment:
            or_number = (latest_payment.or_number or latest_payment.control_number or "").strip()
            if latest_payment.created_at:
                date_issued = timezone.localtime(latest_payment.created_at).strftime("%m/%d/%Y")
    except Exception:
        pass

    # Resolve batch assessment schedule info
    assessment_date_str = ""
    assessment_time_str = ""
    try:
        from backend.registrar.models import BatchScheduleTemplate
        cand_id = profile.pk if profile else (reg.pk if reg else None)
        batches = BatchScheduleTemplate.objects.filter(
            batch_kind=BatchScheduleTemplate.BatchKind.NATIONAL_ASSESSMENT
        ).order_by("-updated_at")
        for b in batches:
            snap = b.students_snapshot or []
            found = any(
                str(s.get("id")) == str(cand_id) or str(s.get("registrationId")) == str(reg.pk if reg else "")
                for s in snap if isinstance(s, dict)
            )
            if found:
                if b.assessment_at:
                    loc_dt = timezone.localtime(b.assessment_at)
                    assessment_date_str = loc_dt.strftime("%m/%d/%Y")
                    assessment_time_str = loc_dt.strftime("%I:%M %p")
                elif b.available_from:
                    assessment_date_str = b.available_from.strftime("%m/%d/%Y")
                    if b.time_from and b.time_to:
                        assessment_time_str = f"{b.time_from} - {b.time_to}"
                break
    except Exception:
        pass

    assessment_payload["admissionSlip"] = {
        "orNumber": or_number,
        "dateIssued": date_issued,
        "assessmentDate": assessment_date_str,
        "assessmentTime": assessment_time_str,
    }

    return {
        "id": profile.pk if profile else None,
        "source": source,
        "formType": "training" if is_training else "assessment_only",
        "referenceId": reg.reference_id if reg else initial.get("reference_id", ""),
        "name": full_name or "—",
        "email": initial.get("email", "—"),
        "program": initial.get("program_name", "—"),
        "programTypeLabel": initial.get("program_type_label", ""),
        "officialReceiptNumber": or_number,
        "receiptDateIssued": date_issued,
        "assessmentDate": assessment_date_str,
        "assessmentTime": assessment_time_str,
        "neededLabel": None,
        "section1": {
            "tsmis": tsmis,
            "uli": initial.get("uli") or "—",
            "entryDate": entry_date,
        },
        "section2": {
            "lastName": initial.get("last_name", "—"),
            "firstName": initial.get("first_name", "—"),
            "middleName": initial.get("middle_name") or "—",
            "nameExtension": initial.get("name_extension") or "—",
            "street": initial.get("street_house") or "—",
            "district": initial.get("district") or "—",
            "barangay": addr["barangay"],
            "city": addr["city"],
            "province": addr["province"],
            "region": addr["region"],
            "email": initial.get("email", "—"),
            "contact": initial.get("contact_number", "—"),
            "nationality": initial.get("nationality") or "Filipino",
        },
        "section3": {
            "sex": _label("sex", initial.get("sex", "")),
            "civilStatus": _label("civil_status", initial.get("civil_status", "")),
            "employmentStatus": _label("employment_status", initial.get("employment_status", "")),
            "employmentType": _label("employment_type", initial.get("employment_type", "")),
            "birthDate": _format_date(initial.get("birth_date", "")),
            "birthplace": initial.get("birthplace") or "—",
            "education": _label("educational_attainment", initial.get("educational_attainment", "")),
            "guardianName": initial.get("parent_guardian_name") or "—",
            "guardianAddress": initial.get("parent_guardian_address") or "—",
        },
        "section4": {
            "options": list(CLIENT_CLASSIFICATIONS),
            "selected": list(initial.get("selected_classifications") or []),
        },
        "section5": {
            "options": list(DISABILITY_TYPES),
            "selected": list(initial.get("selected_disability_types") or []),
            "otherSpecify": initial.get("disability_other_specify") or "",
        },
        "section6": {
            "options": list(DISABILITY_CAUSES),
            "selected": list(initial.get("selected_disability_causes") or []),
        },
        "section7": {
            "course": initial.get("program_name", "—"),
        },
        "section8": {
            "scholarship": _label("scholarship_type", initial.get("scholarship_type", "")),
        },
        "section9": {
            "privacyConsent": bool(initial.get("privacy_consent")),
        },
        "section10": {
            "signature": initial.get("signature") or "—",
            "dateAccomplished": _format_date(initial.get("date_accomplished", "")),
            "notedBy": noted_by or "—",
            "dateReceived": date_received,
            "photoUrl": photo_url,
        },
        "uploadedDocuments": _build_review_documents(
            profile,
            is_enrolled=bool(reg and reg.status == StudentRegistration.Status.APPROVED),
        ),
        "paymentDocuments": _build_payment_documents(profile),
        "allDocumentsApproved": (
            True
            if (reg and reg.status == StudentRegistration.Status.APPROVED)
            else (all_reviewable_documents_approved(profile) if profile else False)
        ),
        "documentsReviewReleased": bool(
            (profile and profile.documents_review_released)
            or (reg and reg.status == StudentRegistration.Status.APPROVED)
        ),
        "docIndicators": get_document_submission_indicators(profile, reg),
        "assessmentApplication": assessment_payload,
        "registrarStaffTouched": bool(
            profile
            and (
                (profile.documents_review_released and (not profile.documents_review_released_by or getattr(getattr(profile.documents_review_released_by, "staff_profile", None), "role", "") == StaffProfile.Role.REGISTRAR))
                or (profile.hard_copies_received_by and getattr(getattr(profile.hard_copies_received_by, "staff_profile", None), "role", "") == StaffProfile.Role.REGISTRAR)
                or (profile.last_touched_by and getattr(getattr(profile.last_touched_by, "staff_profile", None), "role", "") == StaffProfile.Role.REGISTRAR)
            )
            or (reg and reg.approved_by and getattr(getattr(reg.approved_by, "staff_profile", None), "role", "") == StaffProfile.Role.REGISTRAR)
        ),
    }


@login_required(login_url="/")
@require_http_methods(["GET"])
def enrollment_detail(request):
    denied = require_portal_access(request, REGISTRAR_ROLE)
    if denied:
        return denied

    profile_id = request.GET.get("profile_id")
    registration_id = request.GET.get("registration_id")

    profile = None
    reg = None

    if profile_id:
        try:
            profile = (
                StudentEnrollmentProfile.objects.select_related("user", "registration")
                .prefetch_related("documents", "payment_proofs")
                .get(pk=int(profile_id))
            )
        except (StudentEnrollmentProfile.DoesNotExist, ValueError):
            return JsonResponse({"error": "Profile not found."}, status=404)
        reg = _registration_for_profile(profile)

    elif registration_id:
        try:
            reg = StudentRegistration.objects.select_related("user").get(pk=registration_id)
        except (StudentRegistration.DoesNotExist, ValueError):
            return JsonResponse({"error": "Registration not found."}, status=404)
        profile = _profile_for_registration(reg)
        if profile:
            profile = (
                StudentEnrollmentProfile.objects.select_related("user", "registration")
                .prefetch_related("documents", "payment_proofs")
                .filter(pk=profile.pk)
                .first()
            )
    else:
        return JsonResponse({"error": "profile_id or registration_id is required."}, status=400)

    payload = build_learner_profile_detail(profile, reg)
    if payload.get("error"):
        return JsonResponse(payload, status=404)
    payload["currentUserPrimaryRole"] = getattr(getattr(request.user, "staff_profile", None), "role", "")
    return JsonResponse(payload)
