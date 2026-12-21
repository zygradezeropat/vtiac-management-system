(function () {
  if (window.VtiacToast) return;

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function ensureContainer() {
    let container = document.getElementById("vtiac-toast-container");
    if (!container) {
      container = document.createElement("div");
      container.id = "vtiac-toast-container";
      container.style.cssText =
        "position:fixed;top:1.25rem;right:1.25rem;z-index:1095;display:flex;flex-direction:column;gap:0.5rem;max-width:380px;";
      document.body.appendChild(container);
    }
    return container;
  }

  function show(type, title, message) {
    const container = ensureContainer();
    const palette = {
      success: { iconBg: "#0A7C3D", icon: "bi-check-lg" },
      warning: { iconBg: "#d97706", icon: "bi-exclamation-lg" },
      error: { iconBg: "#dc2626", icon: "bi-x-lg" },
      danger: { iconBg: "#dc2626", icon: "bi-x-lg" },
      info: { iconBg: "#2563eb", icon: "bi-info-lg" },
    };
    const style = palette[type] || palette.info;

    const toast = document.createElement("div");
    toast.setAttribute("role", "status");
    toast.style.cssText =
      "background:#ffffff;border:1px solid #e2e8f0;color:#0f172a;border-radius:0.875rem;padding:0.85rem 1rem;box-shadow:0 12px 30px rgba(15,23,42,0.14);display:flex;align-items:center;gap:0.75rem;font-size:0.85rem;line-height:1.35;min-width:280px;";
    toast.innerHTML = `
      <span style="width:24px;height:24px;border-radius:50%;background:${style.iconBg};color:#ffffff;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;font-size:0.85rem;" aria-hidden="true">
        <i class="bi ${style.icon}"></i>
      </span>
      <div style="flex:1;min-width:0;">
        <div style="font-weight:700;color:#0f172a;margin-bottom:0.1rem;">${escapeHtml(title)}</div>
        <div style="color:#475569;word-break:break-word;">${escapeHtml(message)}</div>
      </div>
      <button type="button" aria-label="Close" style="background:none;border:0;color:#64748b;cursor:pointer;font-size:1.15rem;line-height:1;padding:0 0.15rem;">&times;</button>
    `;
    toast.querySelector("button")?.addEventListener("click", () => toast.remove());
    container.appendChild(toast);

    const ttl = type === "info" ? 3000 : 6000;
    window.setTimeout(() => {
      toast.remove();
    }, ttl);
    return toast;
  }

  function notifyEmail(data, fallbackTitle = "Status Updated") {
    const emailSent = Boolean(data && (data.email_sent === true || data.emailSent === true));
    const recipient = (data && (data.recipient_email || data.recipient)) || "";
    const emailAttempted = Boolean(
      data && (data.email_attempted === true || data.email_sent !== undefined || data.emailSent !== undefined)
    );

    if (emailAttempted) {
      if (emailSent) {
        show(
          "success",
          "Email Sent Successfully",
          recipient
            ? `Email sent to ${recipient}.`
            : (data.message || "Email notification sent successfully.")
        );
      } else {
        show(
          "warning",
          "Server Busy — Email Not Sent",
          (data && (data.email_error || data.error)) || "Server busy — email could not be sent."
        );
      }
    } else {
      show("success", fallbackTitle, (data && data.message) || "Saved successfully.");
    }
  }

  window.VtiacToast = { show, notifyEmail };

  // Auto-display email status toast for any fetch() endpoint returning email_attempted: true
  // (skipping endpoints whose callers already invoke VtiacToast.notifyEmail directly).
  const MANUAL_HANDLED_PATHS = [
    "/registrar/api/egace/",
    "/registrar/api/batching/send-assessment-result/",
    "/cashier/api/students/send-payment-notice/",
  ];

  if (typeof window.fetch === "function") {
    const origFetch = window.fetch.bind(window);
    window.fetch = async function (...args) {
      const reqUrl = typeof args[0] === "string" ? args[0] : (args[0] && args[0].url) || "";
      const isManuallyHandled = MANUAL_HANDLED_PATHS.some((p) => reqUrl.includes(p));
      const response = await origFetch(...args);
      if (!isManuallyHandled) {
        try {
          const ct = response.headers.get("content-type") || "";
          if (ct.includes("application/json")) {
            response
              .clone()
              .json()
              .then((data) => {
                if (data && data.email_attempted === true) {
                  notifyEmail(data);
                }
              })
              .catch(() => {});
          }
        } catch (_) {}
      }
      return response;
    };
  }
})();
