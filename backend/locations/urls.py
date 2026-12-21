from django.urls import path

from .views import (
    api_barangays,
    api_cities,
    api_provinces,
    api_regions,
    locations_test_view,
)

urlpatterns = [
    path("api/locations/regions/", api_regions, name="api_locations_regions"),
    path("api/locations/provinces/", api_provinces, name="api_locations_provinces"),
    path("api/locations/cities/", api_cities, name="api_locations_cities"),
    path("api/locations/barangays/", api_barangays, name="api_locations_barangays"),
    path("locations-test/", locations_test_view, name="locations_test"),
]
