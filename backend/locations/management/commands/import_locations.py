import json
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from backend.locations.models import (
    DATASET_LEGACY,
    DATASET_PSGC,
    Barangay,
    CityMunicipality,
    Province,
    Region,
)

PSGC_API_CANDIDATES = (
    "https://psgc.cloud/api/v1",
    "https://psgc.cloud/api",
)


def _fix_mojibake(text: str) -> str:
    """Repair UTF-8 bytes double-decoded as Latin-1 (e.g. 'Santo NiÃ±o' -> 'Santo Niño')."""
    s = (text or "").strip()
    if not s:
        return s
    try:
        fixed = s.encode("latin-1").decode("utf-8")
        return fixed.strip() if fixed else s
    except (UnicodeEncodeError, UnicodeDecodeError):
        return s


def _http_get_json(url: str, timeout: int = 25, retries: int = 4):
    for attempt in range(retries):
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": "VTIAC-Locations-Importer/1.0",
                "Accept": "application/json",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            if exc.code == 429 and attempt < retries - 1:
                time.sleep(1.5 * (attempt + 1))
                continue
            raise


def _resolve_psgc_base_url(stdout) -> str:
    """Probe /api/v1 first, then /api, verifying expected fields (name, code)."""
    last_err = None
    for base in PSGC_API_CANDIDATES:
        probe_url = f"{base}/regions"
        try:
            data = _http_get_json(probe_url, timeout=15)
            if isinstance(data, list) and data and "code" in data[0] and "name" in data[0]:
                stdout.write(
                    f"[PSGC] Verified live endpoint: {probe_url} "
                    f"(count={len(data)}, sample_keys={list(data[0].keys())})"
                )
                return base
        except Exception as exc:
            last_err = exc
            stdout.write(f"[PSGC] Probe {probe_url} unavailable ({exc}); trying fallback...")
    raise CommandError(f"Could not reach PSGC Cloud API: {last_err}")


def _normalize_source(raw: str | None) -> str:
    val = (raw or "").strip().lower()
    if val in {"legacy", "legacy_json", "json"}:
        return DATASET_LEGACY
    if val in {"psgc", "psgc_2026", "api"}:
        return DATASET_PSGC
    raise CommandError(f"Unsupported source/dataset '{raw}'. Use legacy_json or psgc.")


def _counts_snapshot() -> dict[str, dict[str, dict[str, int]]]:
    snap = {}
    for dv in (DATASET_LEGACY, DATASET_PSGC):
        snap[dv] = {
            "regions": {
                "total": Region.objects.filter(dataset_version=dv).count(),
                "active": Region.objects.filter(dataset_version=dv, is_active=True).count(),
            },
            "provinces": {
                "total": Province.objects.filter(dataset_version=dv).count(),
                "active": Province.objects.filter(dataset_version=dv, is_active=True).count(),
            },
            "cities": {
                "total": CityMunicipality.objects.filter(dataset_version=dv).count(),
                "active": CityMunicipality.objects.filter(dataset_version=dv, is_active=True).count(),
            },
            "barangays": {
                "total": Barangay.objects.filter(dataset_version=dv).count(),
                "active": Barangay.objects.filter(dataset_version=dv, is_active=True).count(),
            },
        }
    return snap


class Command(BaseCommand):
    help = "Non-destructive location importer & switcher for legacy JSON and PSGC Cloud API."

    def add_arguments(self, parser):
        parser.add_argument(
            "--source",
            type=str,
            default="",
            help="Dataset source to import: legacy_json or psgc",
        )
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Verify source schema and count records without writing to the database.",
        )
        parser.add_argument(
            "--province-filter",
            type=str,
            default="",
            help="Optional province name substring filter (e.g. 'Davao del Norte') for slice testing.",
        )
        parser.add_argument(
            "--rollback-to",
            type=str,
            default="",
            help="Flip is_active=True for legacy_json or psgc_2026 (without deleting any rows).",
        )

    def _print_counts(self, label: str, snap: dict):
        self.stdout.write(f"\n--- {label} Row Counts ---")
        for dv, counts in snap.items():
            self.stdout.write(
                f"  {dv:12s} | "
                f"Regions: {counts['regions']['total']} (active {counts['regions']['active']}) | "
                f"Provinces: {counts['provinces']['total']} (active {counts['provinces']['active']}) | "
                f"Cities: {counts['cities']['total']} (active {counts['cities']['active']}) | "
                f"Barangays: {counts['barangays']['total']} (active {counts['barangays']['active']})"
            )

    def handle(self, *args, **options):
        before = _counts_snapshot()
        self._print_counts("BEFORE", before)

        rollback_to = (options.get("rollback_to") or "").strip()
        if rollback_to:
            target_dv = _normalize_source(rollback_to)
            if options["dry_run"]:
                self.stdout.write(self.style.WARNING(f"[DRY-RUN] Would set is_active=True on '{target_dv}' and False on others."))
                return
            with transaction.atomic():
                for model in (Region, Province, CityMunicipality, Barangay):
                    model.objects.filter(dataset_version=target_dv).update(is_active=True)
                    model.objects.exclude(dataset_version=target_dv).update(is_active=False)
            after = _counts_snapshot()
            self._print_counts("AFTER ROLLBACK", after)
            self.stdout.write(self.style.SUCCESS(f"Active dataset flipped to '{target_dv}'."))
            return

        source_raw = (options.get("source") or "").strip()
        if not source_raw:
            raise CommandError("Specify --source=legacy_json|psgc or --rollback-to=legacy_json|psgc_2026.")

        target_dv = _normalize_source(source_raw)
        dry_run = bool(options.get("dry_run"))
        province_filter = (options.get("province_filter") or "").strip().lower()
        active_default = getattr(settings, "ACTIVE_LOCATION_SOURCE", DATASET_LEGACY)

        if target_dv == DATASET_LEGACY:
            self._import_legacy_json(dry_run=dry_run, province_filter=province_filter, make_active=(active_default == DATASET_LEGACY))
        else:
            self._import_psgc_api(dry_run=dry_run, province_filter=province_filter, make_active=(active_default == DATASET_PSGC))

        after = _counts_snapshot()
        self._print_counts("AFTER", after)

    def _import_legacy_json(self, *, dry_run: bool, province_filter: str, make_active: bool):
        base_dir = Path(settings.BASE_DIR) / "static" / "data" / "address"
        if not base_dir.exists():
            raise CommandError(f"Legacy JSON directory not found: {base_dir}")

        regions_raw = json.loads((base_dir / "region.json").read_text(encoding="utf-8"))
        provinces_raw = json.loads((base_dir / "province.json").read_text(encoding="utf-8"))
        cities_raw = json.loads((base_dir / "city.json").read_text(encoding="utf-8"))
        barangays_raw = json.loads((base_dir / "barangay.json").read_text(encoding="utf-8"))

        if province_filter:
            provinces_raw = [p for p in provinces_raw if province_filter in p.get("province_name", "").lower()]
            allowed_prov_codes = {p["province_code"] for p in provinces_raw}
            cities_raw = [c for c in cities_raw if c.get("province_code") in allowed_prov_codes]
            allowed_city_codes = {c["city_code"] for c in cities_raw}
            barangays_raw = [b for b in barangays_raw if b.get("city_code") in allowed_city_codes]

        self.stdout.write(
            f"[LEGACY_JSON] Parsed {len(regions_raw)} regions, {len(provinces_raw)} provinces, "
            f"{len(cities_raw)} cities, {len(barangays_raw)} barangays."
        )
        if dry_run:
            self.stdout.write(self.style.WARNING("[DRY-RUN] No database writes performed."))
            return

        with transaction.atomic():
            Region.objects.bulk_create(
                [
                    Region(
                        psgc_code=r["psgc_code"],
                        code=r["region_code"],
                        name=r["region_name"],
                        dataset_version=DATASET_LEGACY,
                        is_active=make_active,
                    )
                    for r in regions_raw
                ],
                ignore_conflicts=True,
                batch_size=500,
            )
            region_by_code = {
                r.code: r for r in Region.objects.filter(dataset_version=DATASET_LEGACY)
            }

            Province.objects.bulk_create(
                [
                    Province(
                        region=region_by_code.get(p["region_code"]),
                        psgc_code=p["psgc_code"],
                        code=p["province_code"],
                        region_code=p["region_code"],
                        name=p["province_name"],
                        dataset_version=DATASET_LEGACY,
                        is_active=make_active,
                    )
                    for p in provinces_raw
                ],
                ignore_conflicts=True,
                batch_size=500,
            )
            prov_by_code = {
                p.code: p for p in Province.objects.filter(dataset_version=DATASET_LEGACY)
            }

            CityMunicipality.objects.bulk_create(
                [
                    CityMunicipality(
                        region=region_by_code.get(c.get("region_desc", "")),
                        province=prov_by_code.get(c.get("province_code", "")),
                        psgc_code=c["psgc_code"],
                        code=c["city_code"],
                        province_code=c.get("province_code", ""),
                        region_code=c.get("region_desc", ""),
                        name=c["city_name"],
                        dataset_version=DATASET_LEGACY,
                        is_active=make_active,
                    )
                    for c in cities_raw
                ],
                ignore_conflicts=True,
                batch_size=1000,
            )
            city_by_code = {
                c.code: c for c in CityMunicipality.objects.filter(dataset_version=DATASET_LEGACY)
            }

            Barangay.objects.bulk_create(
                [
                    Barangay(
                        city_municipality=city_by_code.get(b["city_code"]),
                        psgc_code=b["brgy_code"],
                        code=b["brgy_code"],
                        city_code=b["city_code"],
                        province_code=b.get("province_code", ""),
                        region_code=b.get("region_code", ""),
                        name=b["brgy_name"],
                        dataset_version=DATASET_LEGACY,
                        is_active=make_active,
                    )
                    for b in barangays_raw
                ],
                ignore_conflicts=True,
                batch_size=2000,
            )

        self.stdout.write(self.style.SUCCESS("[LEGACY_JSON] Import complete (non-destructive)."))

    def _import_psgc_api(self, *, dry_run: bool, province_filter: str, make_active: bool):
        base_url = _resolve_psgc_base_url(self.stdout)
        regions_raw = _http_get_json(f"{base_url}/regions")
        provinces_raw = _http_get_json(f"{base_url}/provinces")

        if provinces_raw:
            self.stdout.write(
                f"[PSGC] Sample province: {provinces_raw[0]}"
            )

        all_cities = _http_get_json(f"{base_url}/cities-municipalities")
        if province_filter:
            provinces_raw = [
                p for p in provinces_raw if province_filter in p.get("name", "").lower()
            ]
            self.stdout.write(
                f"[PSGC] Filtered provinces matching '{province_filter}': {len(provinces_raw)}"
            )
            allowed_prov_codes = {p["code"] for p in provinces_raw}
            cities_payload = [
                c for c in all_cities if f"{c['code'][:5]}00000" in allowed_prov_codes
            ]
        else:
            cities_payload = all_cities

        for c in cities_payload:
            c["_province_code"] = f"{c['code'][:5]}00000"
            c["_region_code"] = f"{c['code'][:2]}00000000"

        barangays_payload = []

        def _fetch_province_barangays(prov):
            p_code = prov["code"]
            r_code = f"{p_code[:2]}00000000"
            b_list = _http_get_json(f"{base_url}/provinces/{p_code}/barangays")
            for b in b_list:
                b["_city_code"] = f"{b['code'][:7]}000"
                b["_province_code"] = p_code
                b["_region_code"] = r_code
            return b_list

        with ThreadPoolExecutor(max_workers=3) as pool:
            for b_list in pool.map(_fetch_province_barangays, provinces_raw):
                barangays_payload.extend(b_list)

        if not province_filter:
            # Also include NCR cities/barangays (region 13 has no provinces)
            ncr_cities = [c for c in cities_payload if c["code"].startswith("13")]
            def _fetch_city_barangays(c):
                b_list = _http_get_json(f"{base_url}/cities-municipalities/{c['code']}/barangays")
                for b in b_list:
                    b["_city_code"] = c["code"]
                    b["_province_code"] = c["_province_code"]
                    b["_region_code"] = c["_region_code"]
                return b_list
            with ThreadPoolExecutor(max_workers=3) as pool:
                for b_list in pool.map(_fetch_city_barangays, ncr_cities):
                    barangays_payload.extend(b_list)

        self.stdout.write(
            f"[PSGC] Ready to import {len(regions_raw)} regions, {len(provinces_raw)} provinces, "
            f"{len(cities_payload)} cities/municipalities, {len(barangays_payload)} barangays."
        )
        if dry_run:
            if cities_payload:
                self.stdout.write(f"[PSGC] Sample city: {cities_payload[0]}")
            if barangays_payload:
                self.stdout.write(f"[PSGC] Sample barangay: {barangays_payload[0]}")
            self.stdout.write(self.style.WARNING("[DRY-RUN] No database writes performed."))
            return

        with transaction.atomic():
            Region.objects.bulk_create(
                [
                    Region(
                        psgc_code=r["code"],
                        code=r["code"],
                        name=_fix_mojibake(r["name"]),
                        dataset_version=DATASET_PSGC,
                        is_active=make_active,
                    )
                    for r in regions_raw
                ],
                ignore_conflicts=True,
                batch_size=500,
            )
            region_by_code = {
                r.psgc_code: r for r in Region.objects.filter(dataset_version=DATASET_PSGC)
            }

            Province.objects.bulk_create(
                [
                    Province(
                        region=region_by_code.get(f"{p['code'][:2]}00000000"),
                        psgc_code=p["code"],
                        code=p["code"],
                        region_code=f"{p['code'][:2]}00000000",
                        name=_fix_mojibake(p["name"]),
                        dataset_version=DATASET_PSGC,
                        is_active=make_active,
                    )
                    for p in provinces_raw
                ],
                ignore_conflicts=True,
                batch_size=500,
            )
            prov_by_code = {
                p.psgc_code: p for p in Province.objects.filter(dataset_version=DATASET_PSGC)
            }

            CityMunicipality.objects.bulk_create(
                [
                    CityMunicipality(
                        region=region_by_code.get(c["_region_code"]),
                        province=prov_by_code.get(c["_province_code"]),
                        psgc_code=c["code"],
                        code=c["code"],
                        province_code=c["_province_code"],
                        region_code=c["_region_code"],
                        name=_fix_mojibake(c["name"]),
                        city_class=c.get("type", ""),
                        zip_code=c.get("zip_code", "") or "",
                        dataset_version=DATASET_PSGC,
                        is_active=make_active,
                    )
                    for c in cities_payload
                ],
                ignore_conflicts=True,
                batch_size=1000,
            )
            city_by_code = {
                c.psgc_code: c for c in CityMunicipality.objects.filter(dataset_version=DATASET_PSGC)
            }

            Barangay.objects.bulk_create(
                [
                    Barangay(
                        city_municipality=city_by_code.get(b["_city_code"]),
                        psgc_code=b["code"],
                        code=b["code"],
                        city_code=b["_city_code"],
                        province_code=b["_province_code"],
                        region_code=b["_region_code"],
                        name=_fix_mojibake(b["name"]),
                        dataset_version=DATASET_PSGC,
                        is_active=make_active,
                    )
                    for b in barangays_payload
                ],
                ignore_conflicts=True,
                batch_size=2000,
            )

        self.stdout.write(self.style.SUCCESS("[PSGC] Import complete (non-destructive)."))
