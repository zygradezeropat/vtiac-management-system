from django.db import models

DATASET_LEGACY = "legacy_json"
DATASET_PSGC = "psgc_2026"

DATASET_CHOICES = [
    (DATASET_LEGACY, "Legacy JSON"),
    (DATASET_PSGC, "PSGC Cloud API (2026)"),
]


class Region(models.Model):
    psgc_code = models.CharField(max_length=16, db_index=True)
    code = models.CharField(max_length=16, db_index=True)
    name = models.CharField(max_length=255)
    dataset_version = models.CharField(
        max_length=32, choices=DATASET_CHOICES, default=DATASET_LEGACY, db_index=True
    )
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        ordering = ["code", "name"]
        unique_together = (("psgc_code", "dataset_version"),)

    def __str__(self) -> str:
        return f"{self.name} ({self.dataset_version})"


class Province(models.Model):
    region = models.ForeignKey(
        Region, on_delete=models.CASCADE, related_name="provinces", null=True, blank=True
    )
    psgc_code = models.CharField(max_length=16, db_index=True)
    code = models.CharField(max_length=16, db_index=True)
    region_code = models.CharField(max_length=16, db_index=True)
    name = models.CharField(max_length=255)
    dataset_version = models.CharField(
        max_length=32, choices=DATASET_CHOICES, default=DATASET_LEGACY, db_index=True
    )
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        ordering = ["name"]
        unique_together = (("psgc_code", "dataset_version"),)

    def __str__(self) -> str:
        return f"{self.name} ({self.dataset_version})"


class CityMunicipality(models.Model):
    region = models.ForeignKey(
        Region, on_delete=models.CASCADE, related_name="cities", null=True, blank=True
    )
    province = models.ForeignKey(
        Province, on_delete=models.CASCADE, related_name="cities", null=True, blank=True
    )
    psgc_code = models.CharField(max_length=16, db_index=True)
    code = models.CharField(max_length=16, db_index=True)
    province_code = models.CharField(max_length=16, blank=True, db_index=True)
    region_code = models.CharField(max_length=16, blank=True, db_index=True)
    name = models.CharField(max_length=255)
    city_class = models.CharField(max_length=32, blank=True)
    zip_code = models.CharField(max_length=16, blank=True)
    dataset_version = models.CharField(
        max_length=32, choices=DATASET_CHOICES, default=DATASET_LEGACY, db_index=True
    )
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        ordering = ["name"]
        unique_together = (("psgc_code", "dataset_version"),)
        verbose_name_plural = "Cities and Municipalities"

    def __str__(self) -> str:
        return f"{self.name} ({self.dataset_version})"


class Barangay(models.Model):
    city_municipality = models.ForeignKey(
        CityMunicipality,
        on_delete=models.CASCADE,
        related_name="barangays",
        null=True,
        blank=True,
    )
    psgc_code = models.CharField(max_length=16, db_index=True)
    code = models.CharField(max_length=16, db_index=True)
    city_code = models.CharField(max_length=16, db_index=True)
    province_code = models.CharField(max_length=16, blank=True, db_index=True)
    region_code = models.CharField(max_length=16, blank=True, db_index=True)
    name = models.CharField(max_length=255)
    dataset_version = models.CharField(
        max_length=32, choices=DATASET_CHOICES, default=DATASET_LEGACY, db_index=True
    )
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        ordering = ["name"]
        unique_together = (("psgc_code", "dataset_version"),)

    def __str__(self) -> str:
        return f"{self.name} ({self.dataset_version})"
