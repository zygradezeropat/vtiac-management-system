(function () {
  function initReportFilterMode(opts) {
    const modeSel = document.getElementById(opts.modeId);
    const yearWrap = document.getElementById(opts.yearWrapId);
    const monthWrap = document.getElementById(opts.monthWrapId);
    const rangeWrap = document.getElementById(opts.rangeWrapId);
    const yearSel = document.getElementById(opts.yearId);
    const monthSel = document.getElementById(opts.monthId);
    const startInput = document.getElementById(opts.startId);
    const endInput = document.getElementById(opts.endId);
    const resetBtn = document.getElementById(opts.resetId);
    if (!modeSel) return;

    function syncVisibility(clearHidden) {
      const mode = modeSel.value;
      const showYear = mode === "year" || mode === "month";
      const showMonth = mode === "month";
      const showRange = mode === "range";

      yearWrap?.classList.toggle("d-none", !showYear);
      monthWrap?.classList.toggle("d-none", !showMonth);
      rangeWrap?.classList.toggle("d-none", !showRange);

      if (clearHidden) {
        if (!showYear && yearSel) yearSel.value = "";
        if (!showMonth && monthSel) monthSel.value = "";
        if (!showRange) {
          if (startInput) startInput.value = "";
          if (endInput) endInput.value = "";
        }
      }
    }

    modeSel.addEventListener("change", () => syncVisibility(true));
    resetBtn?.addEventListener("click", () => {
      modeSel.value = "";
      syncVisibility(true);
    });

    (opts.monthPresetIds || []).forEach((id) => {
      document.getElementById(id)?.addEventListener("click", () => {
        modeSel.value = "month";
        syncVisibility(false);
      });
    });

    (opts.yearPresetIds || []).forEach((id) => {
      document.getElementById(id)?.addEventListener("click", () => {
        modeSel.value = "year";
        syncVisibility(false);
      });
    });

    if (startInput?.value || endInput?.value) {
      modeSel.value = "range";
    } else if (monthSel?.value) {
      modeSel.value = "month";
    } else if (yearSel?.value) {
      modeSel.value = "year";
    }
    syncVisibility(false);
  }

  window.initReportFilterMode = initReportFilterMode;
})();
