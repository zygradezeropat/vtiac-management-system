"""
Trainer Evaluation service layer.
Handles evaluation criteria, student submissions, and trainer feedback aggregation.
"""

from decimal import Decimal
from django.contrib.auth import get_user_model
from django.db import models, transaction
from django.utils import timezone

from backend.trainer.models import (
    TrainerEvaluation,
    TrainerEvaluationQuestion,
    TrainerEvaluationResponse,
)

User = get_user_model()

# The 3 core evaluation criteria as defined by school standards
EVALUATION_CRITERIA = [
    {
        "id": 1,
        "key": "instructional_delivery",
        "category": "Instructional Delivery",
        "title": "Instructional Delivery",
        "description": (
            "Mastery of trade skills, application of CBT methodology "
            "(acting as a facilitator rather than just a lecturer), use of appropriate "
            "training methods, and ability to address diverse learner needs."
        ),
    },
    {
        "id": 2,
        "key": "classroom_facility_management",
        "category": "Classroom and Facility Management",
        "title": "Classroom and Facility Management",
        "description": (
            "Monitoring of work activities, maintenance and safety of training "
            "facilities, tools, and equipment, and handling of support staff."
        ),
    },
    {
        "id": 3,
        "key": "communication_professionalism",
        "category": "Communication and Professionalism",
        "title": "Communication and Professionalism",
        "description": (
            "Clarity of explanations, fairness in giving feedback, patience, and rapport with trainees."
        ),
    },
]


def ensure_evaluation_questions():
    """
    Seed the 3 default evaluation criteria only when the database table is empty.
    Preserves any criteria added, edited, reordered, or deactivated by Admin/Registrar.
    """
    if not TrainerEvaluationQuestion.objects.exists():
        for crit in EVALUATION_CRITERIA:
            TrainerEvaluationQuestion.objects.create(
                order=crit["id"],
                category=crit["category"],
                question=crit["description"],
                is_active=True,
            )

    active_qs = TrainerEvaluationQuestion.objects.filter(is_active=True).order_by("order", "id")
    return {q.order: q for q in active_qs}


def _active_evaluation_program_names():
    from backend.system_admin.models import NcProgram

    return list(
        NcProgram.objects.filter(is_active=True)
        .order_by("sort_order", "name")
        .values_list("name", flat=True)
    )


def get_active_evaluation_criteria(program_name=""):
    """Return active evaluation criteria ordered for student evaluation forms (filtered by program if provided)."""
    ensure_evaluation_questions()
    qs = TrainerEvaluationQuestion.objects.filter(is_active=True)
    prog = (program_name or "").strip()
    if prog:
        qs = qs.filter(models.Q(program_name="") | models.Q(program_name__iexact=prog))
    active_qs = qs.order_by("order", "id")
    criteria = []
    for idx, q in enumerate(active_qs, 1):
        legacy_key = EVALUATION_CRITERIA[idx - 1]["key"] if idx <= len(EVALUATION_CRITERIA) else f"q_{q.pk}"
        criteria.append({
            "id": idx,
            "question_id": q.pk,
            "order": q.order,
            "key": legacy_key,
            "category": q.category or f"Criterion {idx}",
            "title": q.category or f"Criterion {idx}",
            "description": q.question,
            "program_name": q.program_name or "",
            "is_active": q.is_active,
        })
    return criteria


def list_evaluation_criteria_payload():
    """Return all evaluation criteria (active and inactive) for Admin/Registrar management."""
    ensure_evaluation_questions()
    rows = TrainerEvaluationQuestion.objects.order_by("order", "id")
    return [
        {
            "id": q.pk,
            "order": q.order,
            "category": q.category,
            "question": q.question,
            "program_name": q.program_name or "",
            "is_active": bool(q.is_active),
            "responses_count": q.trainerevaluationresponse_set.count(),
        }
        for q in rows
    ]


def save_evaluation_criteria_bulk(items, *, reset_defaults=False):
    """
    Save dynamic evaluation criteria from Admin or Registrar.
    Preserves historical responses by deactivating removed criteria that already have responses.
    """
    with transaction.atomic():
        if reset_defaults:
            for crit in EVALUATION_CRITERIA:
                q_obj = TrainerEvaluationQuestion.objects.filter(order=crit["id"]).order_by("id").first()
                if q_obj:
                    q_obj.category = crit["category"]
                    q_obj.question = crit["description"]
                    q_obj.program_name = ""
                    q_obj.is_active = True
                    q_obj.save(update_fields=["category", "question", "program_name", "is_active"])
                else:
                    TrainerEvaluationQuestion.objects.create(
                        order=crit["id"],
                        category=crit["category"],
                        question=crit["description"],
                        program_name="",
                        is_active=True,
                    )
            extra_qs = TrainerEvaluationQuestion.objects.filter(order__gt=len(EVALUATION_CRITERIA))
            for eq in extra_qs:
                if eq.trainerevaluationresponse_set.exists():
                    eq.is_active = False
                    eq.save(update_fields=["is_active"])
                else:
                    eq.delete()
            return list_evaluation_criteria_payload()

        if not isinstance(items, list) or not items:
            raise ValueError("At least one evaluation criterion is required.")

        cleaned = []
        active_count = 0
        for idx, raw in enumerate(items, 1):
            if not isinstance(raw, dict):
                continue
            category = str(raw.get("category") or "").strip()
            question = str(raw.get("question") or "").strip()
            if not category:
                raise ValueError(f"Row {idx}: Facility / Category name is required.")
            if not question:
                raise ValueError(f"Row {idx}: Evaluation description / question is required.")
            try:
                order_val = max(1, int(raw.get("order") or idx))
            except (TypeError, ValueError):
                order_val = idx
            is_active = bool(raw.get("is_active", True))
            if is_active:
                active_count += 1
            raw_id = raw.get("id")
            try:
                qid = int(raw_id) if raw_id not in (None, "", 0, "0") else None
            except (TypeError, ValueError):
                qid = None
            cleaned.append({
                "id": qid,
                "category": category[:120],
                "question": question[:500],
                "program_name": str(raw.get("program_name") or "").strip()[:200],
                "order": order_val,
                "is_active": is_active,
            })

        if active_count == 0:
            raise ValueError("At least one evaluation criterion must remain active.")

        kept_ids = set()
        for row in cleaned:
            if row["id"]:
                q_obj = TrainerEvaluationQuestion.objects.filter(pk=row["id"]).first()
                if q_obj:
                    q_obj.category = row["category"]
                    q_obj.question = row["question"]
                    q_obj.program_name = row["program_name"]
                    q_obj.order = row["order"]
                    q_obj.is_active = row["is_active"]
                    q_obj.save(update_fields=["category", "question", "program_name", "order", "is_active"])
                    kept_ids.add(q_obj.pk)
                    continue
            new_q = TrainerEvaluationQuestion.objects.create(
                category=row["category"],
                question=row["question"],
                program_name=row["program_name"],
                order=row["order"],
                is_active=row["is_active"],
            )
            kept_ids.add(new_q.pk)

        for old_q in TrainerEvaluationQuestion.objects.exclude(pk__in=kept_ids):
            if old_q.trainerevaluationresponse_set.exists():
                if old_q.is_active:
                    old_q.is_active = False
                    old_q.save(update_fields=["is_active"])
            else:
                old_q.delete()

    return list_evaluation_criteria_payload()


def resolve_student_evaluation_target(student_user):
    """
    Resolve the assigned trainer and class information for the student.
    Returns a dict with trainer User, trainer display name, program, batch, and schedule.
    Note: Students do not have a default trainer upon enrollment; a trainer is only
    associated once the student has been batched by the Registrar.
    """
    from backend.core.models import StaffProfile
    from backend.student.services import get_enrollment_profile

    trainer_user = None
    trainer_name = ""
    course_name = ""
    batch_label = ""
    schedule_display = "—"

    profile = get_enrollment_profile(student_user) if student_user else None
    if profile:
        if profile.selected_program:
            course_name = profile.selected_program
        pref = profile.preferred_schedule
        if pref:
            if pref.course_name:
                course_name = pref.course_name
            if pref.batch_label:
                batch_label = pref.batch_label
            if pref.trainer:
                trainer_name = pref.trainer

            # Schedule dates display
            if pref.start_date and pref.end_date:
                start_str = pref.start_date.strftime("%B %d")
                end_str = pref.end_date.strftime("%B %d, %Y")
                schedule_display = f"{start_str} - {end_str}"
            elif pref.label:
                schedule_display = pref.label
        elif getattr(student_user, "registration_application", None):
            reg = student_user.registration_application
            if reg.selected_program:
                course_name = reg.selected_program

    # Resolve trainer User object
    trainer_candidates = User.objects.filter(staff_profile__role=StaffProfile.Role.TRAINER)

    # 1. Match by trainer_name if available on preferred_schedule
    if trainer_name:
        for t_user in trainer_candidates:
            full_name = t_user.get_full_name() or ""
            if (
                full_name.strip().lower() == trainer_name.strip().lower()
                or trainer_name.strip().lower() in full_name.strip().lower()
            ):
                trainer_user = t_user
                break

    # 2. Check if the student is assigned in any active/completed batch template roster
    if not trainer_user and profile:
        try:
            from backend.registrar.models import RegistrarScheduleTemplate
            from backend.registrar.batch_schedule_sync import profile_in_template_snapshot

            templates = RegistrarScheduleTemplate.objects.filter(
                status__in=[
                    RegistrarScheduleTemplate.Status.ACTIVE,
                    RegistrarScheduleTemplate.Status.COMPLETED,
                ],
            ).order_by("-finalized_at", "-updated_at")

            for tmpl in templates:
                if profile_in_template_snapshot(profile, tmpl):
                    if not batch_label and tmpl.batch_label:
                        batch_label = tmpl.batch_label
                    if not course_name and tmpl.course_name:
                        course_name = tmpl.course_name
                    if tmpl.trainer_name:
                        trainer_name = tmpl.trainer_name
                        for t_user in trainer_candidates:
                            full_name = t_user.get_full_name() or ""
                            if (
                                full_name.strip().lower() == trainer_name.strip().lower()
                                or trainer_name.strip().lower() in full_name.strip().lower()
                            ):
                                trainer_user = t_user
                                break
                    if trainer_user:
                        break
        except Exception:
            pass

    return {
        "trainer_user": trainer_user,
        "trainer_name": trainer_name if trainer_user else "",
        "has_assigned_trainer": bool(trainer_user),
        "trainer_id": str(trainer_user.pk) if trainer_user else "",
        "program": course_name,
        "batch": batch_label,
        "training_schedule": schedule_display,
    }


def save_student_trainer_evaluation(student_user, post_data):
    """
    Save a student's evaluation of their trainer for the 3 core criteria:
    1. Instructional Delivery (1-5)
    2. Classroom and Facility Management (1-5)
    3. Communication and Professionalism (1-5)
    """
    if not student_user or not getattr(student_user, "is_authenticated", False):
        raise ValueError("Authenticated student user is required.")

    from backend.system_admin.program_config import (
        trainer_evaluation_is_open,
        trainer_evaluation_status,
    )

    if not trainer_evaluation_is_open():
        status = trainer_evaluation_status()
        raise ValueError(
            status.get("message")
            or "Trainer evaluation is currently disabled. Submissions are only accepted during the scheduled evaluation period."
        )

    target_info = resolve_student_evaluation_target(student_user)
    trainer_user = target_info["trainer_user"]

    # Check if a specific trainer_id was passed in POST
    post_trainer_id = (post_data.get("trainer_id") or "").strip()
    if post_trainer_id:
        custom_trainer = User.objects.filter(pk=post_trainer_id).first()
        if custom_trainer:
            trainer_user = custom_trainer

    if not trainer_user:
        raise ValueError("No designated trainer found to evaluate.")

    # Enforce one-time evaluation: check if student has already evaluated this trainer
    existing_eval = TrainerEvaluation.objects.filter(
        student=student_user,
        trainer=trainer_user,
    ).first()
    if existing_eval:
        raise ValueError(
            f"You have already submitted an evaluation for {target_info['trainer_name']}. Only one evaluation is allowed."
        )

    ensure_evaluation_questions()
    course_name = (
        post_data.get("course_name")
        or target_info["program"]
        or "Vocational Training Program"
    ).strip()
    active_qs = TrainerEvaluationQuestion.objects.filter(is_active=True)
    if course_name:
        active_qs = active_qs.filter(
            models.Q(program_name="") | models.Q(program_name__iexact=course_name)
        )
    active_questions = list(active_qs.order_by("order", "id"))
    if not active_questions:
        raise ValueError("No active evaluation criteria are configured for this program.")

    # Parse and validate dynamic criteria ratings (1-5)
    ratings = []
    for idx, q_obj in enumerate(active_questions, 1):
        legacy_key = EVALUATION_CRITERIA[idx - 1]["key"] if idx <= len(EVALUATION_CRITERIA) else None
        val = (
            post_data.get(f"q_{q_obj.pk}")
            or post_data.get(f"q{idx}")
            or (post_data.get(legacy_key) if legacy_key else None)
        )
        if val is None:
            val = 5
        try:
            rating_int = int(val)
            rating_int = max(1, min(5, rating_int))
        except (ValueError, TypeError):
            rating_int = 5
        ratings.append((q_obj, rating_int))

    overall_avg = round(sum(r for _, r in ratings) / len(ratings), 2)
    comments = post_data.get("comments", "").strip()

    course_name = (
        post_data.get("course_name")
        or target_info["program"]
        or "Vocational Training Program"
    ).strip()
    batch_label = (
        post_data.get("batch_label")
        or target_info["batch"]
        or ""
    ).strip()

    with transaction.atomic():
        evaluation = TrainerEvaluation.objects.create(
            student=student_user,
            trainer=trainer_user,
            course_name=course_name,
            batch_label=batch_label,
            overall_rating=overall_avg,
            comments=comments,
        )

        for q_obj, rating_val in ratings:
            TrainerEvaluationResponse.objects.create(
                evaluation=evaluation,
                question=q_obj,
                rating=rating_val,
            )

    return evaluation


def get_student_evaluation_history(student_user):
    """
    Retrieve evaluation history submitted by this student.
    Returns formatted list for the student history tab.
    """
    if not student_user or not getattr(student_user, "is_authenticated", False):
        return []

    ensure_evaluation_questions()

    evals = (
        TrainerEvaluation.objects.filter(student=student_user)
        .select_related("trainer")
        .prefetch_related("responses__question")
        .order_by("-submitted_at")
    )

    history_list = []
    for ev in evals:
        # Build dynamic category breakdown from actual recorded responses
        ordered_responses = sorted(
            ev.responses.all(),
            key=lambda r: (getattr(r.question, "order", 0), getattr(r.question, "id", 0)),
        )
        if ordered_responses:
            breakdown = [
                {
                    "category": r.question.category or r.question.question,
                    "rating": r.rating,
                }
                for r in ordered_responses
            ]
        else:
            breakdown = [
                {
                    "category": crit["category"],
                    "rating": int(ev.overall_rating),
                }
                for crit in get_active_evaluation_criteria()
            ]

        trainer_name = (
            ev.trainer.get_full_name()
            or getattr(ev.trainer, "first_name", "")
            or ev.trainer.email
            or "Assigned Trainer"
        )
        course_name = ev.course_name or "Automotive Servicing NC I"
        if ev.batch_label:
            course_name = f"{course_name} - {ev.batch_label}"

        history_list.append({
            "id": str(ev.pk),
            "trainer_name": trainer_name,
            "course_name": course_name,
            "period": ev.submitted_at.strftime("%B %d, %Y"),
            "eval_type": "Student (SET)",
            "rating_avg": f"{ev.overall_rating:.1f}",
            "submitted_date": ev.submitted_at.strftime("%B %d, %Y"),
            "comments": ev.comments or "No additional comments provided.",
            "breakdown": breakdown,
        })

    return history_list


def get_trainer_evaluation_summary(trainer_user):
    """
    Calculate summary ratings and feedback list for the Trainer POV.
    Directly computes from TrainerEvaluation and TrainerEvaluationResponse in the database.
    """
    ensure_evaluation_questions()

    evals_qs = TrainerEvaluation.objects.all()
    if trainer_user and getattr(trainer_user, "is_authenticated", False):
        # Filter for this trainer's evaluations
        evals_qs = evals_qs.filter(trainer=trainer_user)

    evals = list(
        evals_qs.select_related("student")
        .prefetch_related("responses__question")
        .order_by("-submitted_at")
    )
    total_count = len(evals)

    if total_count > 0:
        overall_avg = sum(float(e.overall_rating) for e in evals) / total_count
        overall_rating_str = f"{overall_avg:.1f}"

        # Calculate average dynamically across active & responded criteria
        eval_ids = [e.pk for e in evals]
        active_qs = list(
            TrainerEvaluationQuestion.objects.filter(is_active=True).order_by("order", "id")
        )
        seen_q_ids = {q.pk for q in active_qs}
        extra_q_ids = (
            TrainerEvaluationResponse.objects.filter(evaluation_id__in=eval_ids)
            .exclude(question_id__in=seen_q_ids)
            .values_list("question_id", flat=True)
            .distinct()
        )
        all_questions = active_qs + list(
            TrainerEvaluationQuestion.objects.filter(pk__in=extra_q_ids).order_by("order", "id")
        )
        summary_scores = []
        for q_obj in all_questions:
            avg_res = TrainerEvaluationResponse.objects.filter(
                evaluation_id__in=eval_ids,
                question=q_obj,
            ).aggregate(avg_score=models.Avg("rating"))["avg_score"]
            if avg_res is None and not q_obj.is_active:
                continue
            score_val = round(avg_res, 1) if avg_res is not None else round(overall_avg, 1)
            summary_scores.append({
                "category": q_obj.category or q_obj.question,
                "score": f"{score_val:.1f}",
            })

        feedback_list = []
        for idx, ev in enumerate(evals, 1):
            alias_id = str(ev.student.pk)[:4].upper() if hasattr(ev.student, "pk") else f"{idx:03d}"
            course_display = ev.course_name or "Vocational Training Program"
            if ev.batch_label:
                course_display = f"{course_display} - {ev.batch_label}"

            feedback_list.append({
                "id": str(ev.pk),
                "student_alias": f"Anonymous Student #{alias_id}",
                "badge_label": "Verified Student Enrollee",
                "rating": f"{ev.overall_rating:.1f}",
                "submitted_date": ev.submitted_at.strftime("%B %d, %Y"),
                "program": course_display,
                "comment": ev.comments or "No written feedback comments provided.",
            })

    else:
        # Default placeholder when no evaluations submitted yet for this trainer
        overall_rating_str = "0.0"
        summary_scores = [
            {"category": crit["category"], "score": "0.0"}
            for crit in get_active_evaluation_criteria()
        ]
        feedback_list = []

    # Calculate star display representation (e.g. 5 stars)
    star_rating = float(overall_rating_str) if total_count > 0 else 0.0
    full_stars = int(star_rating)
    has_half = (star_rating - full_stars) >= 0.5
    empty_stars = 5 - full_stars - (1 if has_half else 0)
    star_string = ("★" * full_stars) + ("★" if has_half else "") + ("☆" * max(0, empty_stars))

    return {
        "overall_rating": overall_rating_str,
        "star_string": star_string,
        "total_evaluations": total_count,
        "history_total": total_count,
        "summary_scores": summary_scores,
        "feedback_list": feedback_list,
    }


def handle_evaluation_criteria_api(request):
    """Shared GET/POST handler for Admin & Registrar dynamic evaluation criteria editor."""
    import json
    from django.http import JsonResponse

    if request.method == "GET":
        return JsonResponse({
            "ok": True,
            "criteria": list_evaluation_criteria_payload(),
            "programs": _active_evaluation_program_names(),
        })

    if request.method != "POST":
        return JsonResponse({"ok": False, "error": "Method not allowed."}, status=405)

    try:
        payload = json.loads(request.body.decode("utf-8") or "{}")
    except (ValueError, UnicodeDecodeError):
        return JsonResponse({"ok": False, "error": "Invalid JSON payload."}, status=400)

    action = (payload.get("action") or "save").strip().lower()
    try:
        if action == "reset":
            criteria = save_evaluation_criteria_bulk([], reset_defaults=True)
        else:
            criteria = save_evaluation_criteria_bulk(payload.get("items") or [])
    except ValueError as exc:
        return JsonResponse({"ok": False, "error": str(exc)}, status=400)

    return JsonResponse({
        "ok": True,
        "criteria": criteria,
        "programs": _active_evaluation_program_names(),
    })
