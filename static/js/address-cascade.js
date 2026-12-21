/**
 * Philippine address Region → Province → City → Barangay cascades.
 * Shared by student registration and registrar settings.
 */

const _barangayCache = new Map();

export async function fetchAddressData() {
  const [rRes, pRes, cRes] = await Promise.all([
    fetch("/api/locations/regions/").then((r) => r.json()),
    fetch("/api/locations/provinces/").then((r) => r.json()),
    fetch("/api/locations/cities/").then((r) => r.json()),
  ]);
  const regions = (rRes.results || []).map((r) => ({
    region_code: r.code,
    region_name: r.name,
  }));
  const provinces = (pRes.results || []).map((p) => ({
    province_code: p.code,
    province_name: p.name,
    region_code: p.region_code,
  }));
  const cities = (cRes.results || []).map((c) => ({
    city_code: c.code,
    city_name: c.name,
    province_code: c.province_code,
    region_code: c.region_code,
  }));
  return { regions, provinces, cities, barangays: [] };
}

async function fetchBarangaysForCity(cityCode) {
  if (!cityCode) return [];
  if (_barangayCache.has(cityCode)) return _barangayCache.get(cityCode);
  const res = await fetch(`/api/locations/barangays/?city_code=${encodeURIComponent(cityCode)}`).then((r) => r.json());
  const list = (res.results || []).map((b) => ({
    brgy_code: b.code,
    brgy_name: b.name,
    city_code: b.city_code,
  }));
  _barangayCache.set(cityCode, list);
  return list;
}

export function fillSelect(select, options, placeholder) {
  if (!select) return;
  select.innerHTML = `<option value="">${placeholder}</option>`;
  options.forEach((opt) => {
    const o = document.createElement("option");
    o.value = opt.value;
    o.textContent = opt.label;
    select.appendChild(o);
  });
}

function resolveEl(ref) {
  return typeof ref === "string" ? document.getElementById(ref) : ref;
}

/**
 * @param {object} options
 * @param {string} options.staticBase
 * @param {{ region: string|HTMLElement, province: string|HTMLElement, city: string|HTMLElement, barangay: string|HTMLElement }} options.selectors
 * @param {{ region?: string, province?: string, cityMunicipality?: string, barangay?: string }} [options.initial]
 * @param {(state: object) => void} [options.onChange]
 */
export async function initAddressCascade(options) {
  const data = await fetchAddressData(options.staticBase);
  const regionSel = resolveEl(options.selectors.region);
  const provinceSel = resolveEl(options.selectors.province);
  const citySel = resolveEl(options.selectors.city);
  const barangaySel = resolveEl(options.selectors.barangay);

  let state = {
    region: options.initial?.region || "",
    province: options.initial?.province || "",
    cityMunicipality: options.initial?.cityMunicipality || "",
    barangay: options.initial?.barangay || "",
  };

  function populate() {
    fillSelect(
      regionSel,
      data.regions.map((r) => ({ value: r.region_code, label: r.region_name })),
      "Select region"
    );

    const filteredProvinces = data.provinces.filter((p) => p.region_code === state.region);
    fillSelect(
      provinceSel,
      filteredProvinces.map((p) => ({ value: p.province_code, label: p.province_name })),
      "Select province"
    );
    if (provinceSel) provinceSel.disabled = !state.region;

    const filteredCities = data.cities.filter((c) => c.province_code === state.province);
    fillSelect(
      citySel,
      filteredCities.map((c) => ({ value: c.city_code, label: c.city_name })),
      "Select city/municipality"
    );
    if (citySel) citySel.disabled = !state.province;

    const filteredBarangays = data.barangays.filter((b) => b.city_code === state.cityMunicipality);
    fillSelect(
      barangaySel,
      filteredBarangays.map((b) => ({ value: b.brgy_code, label: b.brgy_name })),
      "Select barangay"
    );
    if (barangaySel) barangaySel.disabled = !state.cityMunicipality;

    if (state.region && regionSel) regionSel.value = state.region;
    if (state.province && provinceSel) provinceSel.value = state.province;
    if (state.cityMunicipality && citySel) citySel.value = state.cityMunicipality;
    if (state.barangay && barangaySel) barangaySel.value = state.barangay;

    if (state.cityMunicipality && !_barangayCache.has(state.cityMunicipality)) {
      const targetCity = state.cityMunicipality;
      fetchBarangaysForCity(targetCity).then((list) => {
        list.forEach((b) => {
          if (!data.barangays.some((x) => x.brgy_code === b.brgy_code)) {
            data.barangays.push(b);
          }
        });
        if (state.cityMunicipality === targetCity) {
          fillSelect(
            barangaySel,
            list.map((b) => ({ value: b.brgy_code, label: b.brgy_name })),
            "Select barangay"
          );
          if (state.barangay && barangaySel) barangaySel.value = state.barangay;
        }
      });
    }
  }

  function setField(field, value) {
    if (field === "region") {
      state.region = value;
      state.province = "";
      state.cityMunicipality = "";
      state.barangay = "";
    } else if (field === "province") {
      state.province = value;
      state.cityMunicipality = "";
      state.barangay = "";
    } else if (field === "cityMunicipality") {
      state.cityMunicipality = value;
      state.barangay = "";
    } else if (field === "barangay") {
      state.barangay = value;
    }
    populate();
    options.onChange?.({ ...state });
  }

  regionSel?.addEventListener("change", () => setField("region", regionSel.value));
  provinceSel?.addEventListener("change", () => setField("province", provinceSel.value));
  citySel?.addEventListener("change", () => setField("cityMunicipality", citySel.value));
  barangaySel?.addEventListener("change", () => setField("barangay", barangaySel.value));

  populate();

  return {
    data,
    getState: () => ({ ...state }),
    setState: (partial) => {
      state = { ...state, ...partial };
      populate();
    },
    formatLabel(extraStreet = "") {
      const brgy = data.barangays.find((b) => b.brgy_code === state.barangay);
      const city = data.cities.find((c) => c.city_code === state.cityMunicipality);
      const prov = data.provinces.find((p) => p.province_code === state.province);
      const parts = [extraStreet, brgy?.brgy_name, city?.city_name, prov?.province_name].filter(Boolean);
      return parts.join(", ");
    },
    isComplete() {
      return Boolean(state.region && state.province && state.cityMunicipality && state.barangay);
    },
  };
}
