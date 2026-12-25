(function () {
  "use strict";

  var isId = (document.documentElement.lang || "").toLowerCase().indexOf("id") === 0;
  var text = {
    missingBase: isId
      ? "Konfigurasi billing belum diisi di halaman ini."
      : "Billing URL is not configured on this page yet.",
    emailInvalid: isId ? "Masukkan alamat email yang valid." : "Enter a valid email address.",
    network: isId ? "Tidak bisa menghubungi server. Coba lagi." : "Could not reach the server. Try again.",
    submitting: isId ? "Mengalihkan ke halaman pembayaran…" : "Redirecting to checkout…",
    lookupSubmitting: isId ? "Mencari lisensi…" : "Looking up your license…",
    missingOrder: isId ? "Masukkan order ID." : "Enter the order ID.",
    polarConfig: isId ? "Pembayaran internasional belum dikonfigurasi." : "International checkout is not configured yet.",
    indonesiaConfig: isId ? "Pembayaran Indonesia belum dikonfigurasi." : "Indonesian checkout is not configured yet.",
    gateway: isId ? "Gateway menolak permintaan. Coba lagi." : "The gateway rejected the request. Try again.",
    rateLimited: isId ? "Terlalu banyak percobaan. Tunggu sebentar." : "Too many attempts. Wait a moment and try again.",
    notFound: isId
      ? "Lisensi belum ditemukan. Pastikan order ID dan email benar, dan pembayaran sudah terkonfirmasi."
      : "License not found yet. Check the order ID and email, and make sure payment is confirmed.",
    inactive: isId
      ? "Lisensi ini sudah dicabut atau di-refund."
      : "This license has been revoked or refunded.",
    returned: isId
      ? "Kalau kamu baru menyelesaikan pembayaran, masukkan email yang sama untuk mengambil license key."
      : "If you just finished paying, enter the same email to retrieve your license key.",
    copied: isId ? "Tersalin." : "Copied."
  };

  function errorMessage(code) {
    var map = {
      email_invalid: text.emailInvalid,
      polar_not_configured: text.polarConfig,
      doku_not_configured: text.indonesiaConfig,
      pricing_not_configured: text.indonesiaConfig,
      gateway_not_configured: text.indonesiaConfig,
      gateway_error: text.gateway,
      rate_limited: text.rateLimited,
      license_not_found: text.notFound,
      license_inactive: text.inactive
    };
    return map[code] || text.gateway;
  }

  var baseMeta = document.querySelector('meta[name="kembar-billing-base"]');
  var billingBase = (baseMeta && baseMeta.content ? baseMeta.content : "").trim().replace(/\/+$/, "");
  function configuredBase() {
    if (!billingBase || billingBase.indexOf("YOUR-SUBDOMAIN") !== -1 || !/^https?:\/\//i.test(billingBase)) {
      return "";
    }
    return billingBase;
  }

  function setStatus(el, message, isError) {
    if (!el) return;
    el.textContent = message || "";
    el.classList.toggle("error", Boolean(isError));
  }

  function safeEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  }

  function safeRedirect(url) {
    try {
      var parsed = new URL(url, window.location.href);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return parsed.toString();
      }
    } catch (e) {}
    return "";
  }

  function postJson(path, payload) {
    var base = configuredBase();
    if (!base) return Promise.reject(new Error("billing_base_missing"));
    var options = {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    };
    if (typeof AbortSignal !== "undefined" && AbortSignal.timeout) {
      options.signal = AbortSignal.timeout(20000);
    }
    return fetch(base + path, options).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) {
          var err = new Error(data && data.error ? data.error : "gateway_error");
          err.code = data && data.error ? data.error : "gateway_error";
          throw err;
        }
        return data;
      });
    });
  }

  // Suggest a rail from language/timezone, but never auto-redirect: the buyer
  // makes the final explicit choice.
  function suggestRail() {
    var lang = (navigator.language || "").toLowerCase();
    var tz = "";
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    } catch (e) {}
    var idTz = /^Asia\/(Jakarta|Pontianak|Makassar|Jayapura)$/.test(tz);
    var idLang = lang.indexOf("id") === 0;
    return idTz || idLang ? "doku" : "polar";
  }

  var checkoutForm = document.getElementById("checkout-form");
  if (checkoutForm) {
    var suggestion = suggestRail();
    var suggestedInput = checkoutForm.querySelector('input[name="rail"][value="' + suggestion + '"]');
    if (suggestedInput && !checkoutForm.querySelector('input[name="rail"]:checked')) {
      suggestedInput.checked = true;
    }
    var checkoutStatus = document.getElementById("checkout-status");
    var submitButton = checkoutForm.querySelector('button[type="submit"]');
    checkoutForm.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var email = String(checkoutForm.querySelector('[name="email"]').value || "").trim().toLowerCase();
      var nameInput = checkoutForm.querySelector('[name="name"]');
      var name = String(nameInput ? nameInput.value : "").trim();
      var railInput = checkoutForm.querySelector('input[name="rail"]:checked');
      if (!safeEmail(email)) {
        setStatus(checkoutStatus, text.emailInvalid, true);
        checkoutForm.querySelector('[name="email"]').focus();
        return;
      }
      if (!configuredBase()) {
        setStatus(checkoutStatus, text.missingBase, true);
        return;
      }
      var rail = railInput ? railInput.value : "doku";
      var path = rail === "polar" ? "/api/checkout/polar" : "/api/checkout/doku";
      var payload = { email: email, locale: isId ? "id" : "en" };
      if (name) payload.name = name;
      if (submitButton) submitButton.disabled = true;
      setStatus(checkoutStatus, text.submitting, false);
      postJson(path, payload)
        .then(function (data) {
          var target = safeRedirect(data && data.redirect_url);
          if (!target) throw new Error("gateway_error");
          window.location.assign(target);
        })
        .catch(function (err) {
          if (submitButton) submitButton.disabled = false;
          if (err && err.message === "billing_base_missing") {
            setStatus(checkoutStatus, text.missingBase, true);
          } else if (err && (err.code || (err.name === "TimeoutError" || err.name === "AbortError"))) {
            setStatus(checkoutStatus, err.code ? errorMessage(err.code) : text.network, true);
          } else {
            setStatus(checkoutStatus, text.network, true);
          }
        });
    });
  }

  var lookupForm = document.getElementById("lookup-form");
  if (lookupForm) {
    var lookupStatus = document.getElementById("lookup-status");
    var resultBox = document.getElementById("key-result");
    var keyEl = document.getElementById("license-key");
    var metaEl = document.getElementById("license-meta");
    var copyButton = document.getElementById("copy-key");
    var lookupButton = lookupForm.querySelector('button[type="submit"]');
    var params = new URLSearchParams(window.location.search);
    var returnedOrder = params.get("order_id");
    var returnHint = document.getElementById("return-hint");
    if (returnedOrder) {
      lookupForm.elements.order_id.value = returnedOrder;
      if (returnHint) {
        returnHint.hidden = false;
        returnHint.textContent = text.returned;
      }
    }
    lookupForm.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var orderId = String(lookupForm.elements.order_id.value || "").trim();
      var email = String(lookupForm.elements.email.value || "").trim().toLowerCase();
      if (!orderId) {
        setStatus(lookupStatus, text.missingOrder, true);
        lookupForm.elements.order_id.focus();
        return;
      }
      if (!safeEmail(email)) {
        setStatus(lookupStatus, text.emailInvalid, true);
        lookupForm.elements.email.focus();
        return;
      }
      if (!configuredBase()) {
        setStatus(lookupStatus, text.missingBase, true);
        return;
      }
      if (lookupButton) lookupButton.disabled = true;
      if (resultBox) resultBox.classList.remove("open");
      setStatus(lookupStatus, text.lookupSubmitting, false);
      postJson("/api/license/lookup", { order_id: orderId, email: email })
        .then(function (data) {
          if (lookupButton) lookupButton.disabled = false;
          setStatus(lookupStatus, "", false);
          if (keyEl) keyEl.textContent = data.license_key || "";
          if (metaEl) {
            var parts = [];
            if (data.plan) parts.push(data.plan);
            if (data.status) parts.push(data.status);
            if (data.expires_at) parts.push(new Date(data.expires_at).toLocaleDateString());
            metaEl.textContent = parts.join(" · ");
          }
          if (resultBox) resultBox.classList.add("open");
          if (copyButton) copyButton.hidden = false;
        })
        .catch(function (err) {
          if (lookupButton) lookupButton.disabled = false;
          if (err && err.message === "billing_base_missing") {
            setStatus(lookupStatus, text.missingBase, true);
          } else if (err && err.code) {
            setStatus(lookupStatus, errorMessage(err.code), true);
          } else {
            setStatus(lookupStatus, text.network, true);
          }
        });
    });
    if (copyButton) {
      copyButton.addEventListener("click", function () {
        var key = keyEl ? keyEl.textContent : "";
        if (!key || !navigator.clipboard) return;
        navigator.clipboard.writeText(key).then(function () {
          copyButton.textContent = text.copied;
        }).catch(function () {});
      });
    }
  }
})();
