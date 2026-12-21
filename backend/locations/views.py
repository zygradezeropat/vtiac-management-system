import json
from pathlib import Path

from django.conf import settings
from django.http import JsonResponse
from django.shortcuts import render
from django.views.decorators.http import require_GET

from .models import (
    DATASET_LEGACY,
    DATASET_PSGC,
    Barangay,
    CityMunicipality,
    Province,
    Region,
)

_FALLBACK_CACHE = None


def _load_legacy_fallback():
    global _FALLBACK_CACHE
    if _FALLBACK_CACHE is not None:
        return _FALLBACK_CACHE
    base = Path(settings.BASE_DIR) / "static" / "data" / "address"
    _FALLBACK_CACHE = {
        "regions": json.loads((base / "region.json").read_text(encoding="utf-8")),
        "provinces": json.loads((base / "province.json").read_text(encoding="utf-8")),
        "cities": json.loads((base / "city.json").read_text(encoding="utf-8")),
        "barangays": json.loads((base / "barangay.json").read_text(encoding="utf-8")),
    }
    return _FALLBACK_CACHE


def _resolve_source(request) -> str:
    raw = (request.GET.get("source") or "").strip().lower()
    if raw in {"legacy", "legacy_json", "json"}:
        return DATASET_LEGACY
    if raw in {"psgc", "psgc_2026", "api"}:
        return DATASET_PSGC
    default_source = getattr(settings, "ACTIVE_LOCATION_SOURCE", DATASET_LEGACY)
    return DATASET_PSGC if default_source in {"psgc", "psgc_2026"} else DATASET_LEGACY


@require_GET
def api_regions(request):
    source = _resolve_source(request)
    rows = list(
        Region.objects.filter(dataset_version=source)
        .order_by("code", "name")
        .values("code", "psgc_code", "name", "dataset_version", "is_active")
    )
    if not rows:
        fb = _load_legacy_fallback()["regions"]
        rows = [
            {
                "code": r["region_code"],
                "psgc_code": r["psgc_code"],
                "name": r["region_name"],
                "dataset_version": DATASET_LEGACY,
                "is_active": True,
            }
            for r in fb
        ]
    return JsonResponse({"source": source, "count": len(rows), "results": rows})


@require_GET
def api_provinces(request):
    source = _resolve_source(request)
    region_code = (request.GET.get("region_code") or "").strip()
    qs = Province.objects.filter(dataset_version=source)
    if not qs.exists():
        fb = _load_legacy_fallback()["provinces"]
        if region_code:
            fb = [p for p in fb if p.get("region_code") == region_code]
        rows = [
            {
                "code": p["province_code"],
                "psgc_code": p["psgc_code"],
                "region_code": p["region_code"],
                "name": p["province_name"],
                "dataset_version": DATASET_LEGACY,
                "is_active": True,
            }
            for p in fb
        ]
        return JsonResponse({"source": DATASET_LEGACY, "count": len(rows), "results": rows})

    if region_code:
        qs = qs.filter(region_code=region_code)
    rows = list(
        qs.order_by("name").values(
            "code", "psgc_code", "region_code", "name", "dataset_version", "is_active"
        )
    )
    return JsonResponse({"source": source, "count": len(rows), "results": rows})


@require_GET
def api_cities(request):
    source = _resolve_source(request)
    province_code = (request.GET.get("province_code") or "").strip()
    region_code = (request.GET.get("region_code") or "").strip()
    qs = CityMunicipality.objects.filter(dataset_version=source)
    if not qs.exists():
        fb = _load_legacy_fallback()["cities"]
        if province_code:
            fb = [c for c in fb if c.get("province_code") == province_code]
        elif region_code:
            fb = [c for c in fb if c.get("region_desc") == region_code]
        rows = [
            {
                "code": c["city_code"],
                "psgc_code": c["psgc_code"],
                "province_code": c.get("province_code", ""),
                "region_code": c.get("region_desc", ""),
                "name": c["city_name"],
                "city_class": "",
                "zip_code": "",
                "dataset_version": DATASET_LEGACY,
                "is_active": True,
            }
            for c in fb
        ]
        return JsonResponse({"source": DATASET_LEGACY, "count": len(rows), "results": rows})

    if province_code:
        qs = qs.filter(province_code=province_code)
    elif region_code:
        qs = qs.filter(region_code=region_code)
    rows = list(
        qs.order_by("name").values(
            "code",
            "psgc_code",
            "province_code",
            "region_code",
            "name",
            "city_class",
            "zip_code",
            "dataset_version",
            "is_active",
        )
    )
    return JsonResponse({"source": source, "count": len(rows), "results": rows})


@require_GET
def api_barangays(request):
    source = _resolve_source(request)
    city_code = (request.GET.get("city_code") or "").strip()
    qs = Barangay.objects.filter(dataset_version=source)
    if not qs.exists():
        fb = _load_legacy_fallback()["barangays"]
        if city_code:
            fb = [b for b in fb if b.get("city_code") == city_code]
        else:
            fb = fb[:200]
        rows = [
            {
                "code": b["brgy_code"],
                "psgc_code": b["brgy_code"],
                "city_code": b["city_code"],
                "province_code": b.get("province_code", ""),
                "region_code": b.get("region_code", ""),
                "name": b["brgy_name"],
                "dataset_version": DATASET_LEGACY,
                "is_active": True,
            }
            for b in fb
        ]
        return JsonResponse({"source": DATASET_LEGACY, "count": len(rows), "results": rows})

    if city_code:
        qs = qs.filter(city_code=city_code)
    else:
        qs = qs[:200]
    rows = list(
        qs.order_by("name").values(
            "code",
            "psgc_code",
            "city_code",
            "province_code",
            "region_code",
            "name",
            "dataset_version",
            "is_active",
        )
    )
    return JsonResponse({"source": source, "count": len(rows), "results": rows})


@require_GET
def locations_test_view(request):
    active_source = getattr(settings, "ACTIVE_LOCATION_SOURCE", DATASET_LEGACY)
    stats = {
        dv: {
            "regions": Region.objects.filter(dataset_version=dv).count(),
            "provinces": Province.objects.filter(dataset_version=dv).count(),
            "cities": CityMunicipality.objects.filter(dataset_version=dv).count(),
            "barangays": Barangay.objects.filter(dataset_version=dv).count(),
        }
        for dv in (DATASET_LEGACY, DATASET_PSGC)
    }
    return render(
        request,
        "locations/test.html",
        {
            "active_source": active_source,
            "stats": stats,
        },
    )
