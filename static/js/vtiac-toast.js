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
        "position:fixed;bottom:1.25rem;right:1.25rem;z-index:1095;display:flex;flex-direction:column;gap:0.5rem;max-width:380px;";
      document.body.appendChild(container);
    }
    return container;
  }

  function show(type, title, message) {
    const container = ensureContainer();
    const palette = {
      success: { bg: "#ecfdf5", border: "#10b981", text: "#065f46", icon: "bi-check-circle-fill" },
      warning: { bg: "#fffbeb", border: "#f59e0b", text: "#92400e", icon: "bi-exclamation-triangle-fill" },
      error: { bg: "#fef2f2", border: "#ef4444", text: "#991b1b", icon: "bi-x-octagon-fill" },
      danger: { bg: "#fef2f2", border: "#ef4444", text: "#991b1b", icon: "bi-x-octagon-fill" },
      info: { bg: "#eff6ff", border: "#3b82f6", text: "#1e40af", icon: "bi-hourglass-split" },
    };
    const style = palette[type] || palette.info;

    const toast = document.createElement("div");
    toast.setAttribute("role", "status");
    toast.style.cssText = `background:${style.bg};border:1px solid ${style.border};color:${style.text};border-radius:0.75rem;padding:0.75rem 1rem;box-shadow:0 10px 25px rgba(0,0,0,0.12);display:flex;align-items:flex-start;gap:0.65rem;font-size:0.85rem;line-height:1.35;`;
    toast.innerHTML = `
      <i class="bi ${style.icon} mt-1" aria-hidden="true"></i>
      <div style="flex:1;min-width:0;">
        <div style="font-weight:700;">${escapeHtml(title)}</div>
        <div style="word-break:break-word;">${escapeHtml(message)}</div>
      </div>
      <button type="button" aria-label="Close" style="background:none;border:0;color:inherit;opacity:0.7;cursor:pointer;font-size:1rem;line-height:1;">&times;</button>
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
