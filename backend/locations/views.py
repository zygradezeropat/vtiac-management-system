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
    return JsonResponse({"source": source, "count": len(rows), "results": rows})


@require_GET
def api_provinces(request):
    source = _resolve_source(request)
    region_code = (request.GET.get("region_code") or "").strip()
    qs = Province.objects.filter(dataset_version=source)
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
