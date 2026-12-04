(() => {
  const $ = (selector) => document.querySelector(selector);
  const form = $("#registration-form");
  const submitButton = $("#submit-registration");
  const fieldRules = {
    name: (value) => value.trim() && value.trim().length <= 80 ? "" : "請填寫姓名（最多 80 個字）。",
    email: (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) ? "" : "請輸入有效的 Email。",
    phone: (value) => /^09\d{8}$/.test(value.trim()) ? "" : "請輸入 09 開頭的 10 碼手機號碼。",
    item: (value) => value ? "" : "請選擇一項課程作品。"
  };
  let eventInfo = null;
  let lastLookup = null;
  let busy = false;

  function setError(field, message) {
    const input = $("#" + field);
    const error = $("#" + field + "-error");
    if (error) error.textContent = message || "";
    if (input) input.setAttribute("aria-invalid", message ? "true" : "false");
  }

  function validateField(field) {
    const input = $("#" + field);
    const message = fieldRules[field] ? fieldRules[field](input.value) : "";
    setError(field, message);
    return !message;
  }

  function formatMoney(value) {
    return "NT$ " + Number(value || 0).toLocaleString("zh-TW");
  }

  function getItemPrice(name) {
    const item = eventInfo && eventInfo.items && eventInfo.items.find((entry) => entry.name === name);
    return item ? Number(item.price) : 0;
  }

  function updateEstimate() {
    const name = $("#item").value;
    if (!name) {
      $("#estimate").textContent = "NT$ —";
      return;
    }
    const total = getItemPrice(name) + ($("#apron").checked ? Number(eventInfo?.apronPrice || 0) : 0);
    $("#estimate").textContent = formatMoney(total);
  }

  function setFormAvailability(info) {
    const deadline = new Date(info.deadline);
    const beforeDeadline = !Number.isNaN(deadline.getTime()) && Date.now() <= deadline.getTime();
    const open = Boolean(info.open) && beforeDeadline;
    const closedMessage = !beforeDeadline
      ? "報名已截止；仍可使用下方「查詢與取消」查詢或取消既有報名。"
      : "目前報名已關閉；仍可使用下方「查詢與取消」查詢或取消既有報名。";
    $("#open-status").textContent = open ? "開放報名中" : "目前未開放";
    $("#open-status").classList.toggle("text-closed", !open);
    $("#capacity-count").textContent = info.capacity;
    $("#confirmed-count").textContent = info.confirmedCount;
    $("#deadline-text").textContent = deadline.toLocaleString("zh-TW", {
      timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hour12: false
    });
    const closedNotice = $("#closed-notice");
    closedNotice.hidden = open;
    closedNotice.textContent = open ? "" : closedMessage;
    submitButton.disabled = !open || busy;
    submitButton.innerHTML = open ? '送出報名 <span aria-hidden="true">→</span>' : '目前暫停報名';
    form.setAttribute("aria-disabled", open ? "false" : "true");
  }

  function renderPrices(info) {
    const select = $("#item");
    const oldValue = select.value;
    select.innerHTML = '<option value="">請選擇一項</option>';
    info.items.forEach((item) => {
      const option = document.createElement("option");
      option.value = item.name;
      option.textContent = item.name + "・NT$" + Number(item.price).toLocaleString("zh-TW");
      select.append(option);
    });
    if (info.items.some((item) => item.name === oldValue)) select.value = oldValue;
    $(".addon-price").textContent = "+ " + formatMoney(info.apronPrice);
    const menu = $("#menu-list");
    menu.replaceChildren();
    const classes = ["tart", "cake", "cookie"];
    const descriptions = ["酥香層層，奶香剛好", "輕柔蓬鬆的午後雲朵", "烤出自己的喜歡口味"];
    info.items.forEach((item, index) => {
      const li = document.createElement("li");
      li.innerHTML = '<span class="menu-dot ' + classes[index % classes.length] + '"></span><span></span><strong></strong>';
      li.children[1].textContent = item.name;
      const detail = document.createElement("small");
      detail.textContent = descriptions[index] || "親手完成的午後甜點";
      li.children[1].append(detail);
      li.children[2].textContent = formatMoney(item.price);
      menu.append(li);
    });
    updateEstimate();
  }

  async function loadInfo() {
    try {
      eventInfo = await BakingApi.request({ action: "info" });
      document.querySelectorAll(".api-version").forEach((element) => { element.textContent = "v" + eventInfo.apiVersion; });
      renderPrices(eventInfo);
      setFormAvailability(eventInfo);
      return eventInfo;
    } catch (error) {
      $("#open-status").textContent = "暫時無法讀取";
      $("#closed-notice").hidden = false;
      $("#closed-notice").textContent = error.message;
      submitButton.disabled = true;
      submitButton.textContent = "暫時無法報名";
      $("#deadline-text").textContent = "稍後再試";
      return null;
    }
  }

  function clearFormErrors() {
    ["name", "email", "phone", "item"].forEach((field) => setError(field, ""));
    $("#consent-error").textContent = "";
    $("#consent").setAttribute("aria-invalid", "false");
    $("#register-error").textContent = "";
  }

  ["name", "email", "phone", "item"].forEach((field) => {
    const input = $("#" + field);
    input.addEventListener("input", () => validateField(field));
    input.addEventListener("blur", () => validateField(field));
    if (field === "item") input.addEventListener("change", updateEstimate);
  });
  $("#apron").addEventListener("change", updateEstimate);
  $("#consent").addEventListener("change", () => {
    $("#consent-error").textContent = $("#consent").checked ? "" : "請先勾選個資告知同意。";
    $("#consent").setAttribute("aria-invalid", $("#consent").checked ? "false" : "true");
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearFormErrors();
    const fieldsValid = ["name", "email", "phone", "item"].map(validateField).every(Boolean);
    if (!$("#consent").checked) {
      $("#consent-error").textContent = "請先勾選個資告知同意。";
      $("#consent").setAttribute("aria-invalid", "true");
    }
    if (!fieldsValid || !$("#consent").checked) {
      const firstInvalid = form.querySelector('[aria-invalid="true"]');
      if (firstInvalid) firstInvalid.focus();
      return;
    }
    if (!eventInfo || !eventInfo.open || Date.now() > new Date(eventInfo.deadline).getTime()) {
      $("#register-error").textContent = "目前已停止報名，請重新整理活動資訊。";
      return;
    }

    busy = true;
    submitButton.disabled = true;
    submitButton.textContent = "處理中…";
    try {
      const result = await BakingApi.request({
        action: "register",
        name: $("#name").value.trim(),
        email: $("#email").value.trim(),
        phone: $("#phone").value.trim(),
        consent: true,
        item: $("#item").value,
        apron: $("#apron").checked
      });
      showRegistrationSuccess(result);
      await loadInfo();
    } catch (error) {
      $("#register-error").textContent = error.message;
      setFormAvailability(eventInfo);
    } finally {
      busy = false;
      if (eventInfo) setFormAvailability(eventInfo);
    }
  });

  function showRegistrationSuccess(result) {
    const success = document.createElement("section");
    success.className = "success-card";
    success.setAttribute("role", "status");
    const confirmed = result.status === "正取";
    success.innerHTML = '<div class="success-seal" aria-hidden="true">' + (confirmed ? "✓" : "…") + '</div><div class="success-copy"><p class="eyebrow">' + (confirmed ? "YOU ARE IN" : "ON THE WAITLIST") + '</p><h3>' + (confirmed ? "報名成功，期待見到你！" : "已加入候補名單") + '</h3><p class="success-status"></p><div class="query-code-line"><span>你的查詢碼</span><strong class="query-code"></strong><button type="button" class="copy-button">複製</button></div><p class="copy-feedback" aria-live="polite"></p><div class="success-details"></div><p class="onsite-note"><span aria-hidden="true">✳</span> 費用於活動現場繳交，不需線上付款。</p></div>';
    success.querySelector(".success-status").textContent = confirmed ? "你已取得正取名額。" : "候補第 " + result.waitlistPosition + " 位，若有名額將依序遞補。";
    success.querySelector(".query-code").textContent = result.queryCode;
    const details = success.querySelector(".success-details");
    details.textContent = "後端確認金額：" + formatMoney(result.amount) + "（品項 " + formatMoney(result.itemPrice) + (result.apronPrice ? " ＋ 圍裙 " + formatMoney(result.apronPrice) : "") + "）";
    const copyButton = success.querySelector(".copy-button");
    copyButton.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(result.queryCode);
        success.querySelector(".copy-feedback").textContent = "已複製查詢碼";
      } catch (error) {
        success.querySelector(".copy-feedback").textContent = "請手動記下查詢碼：" + result.queryCode;
      }
    });
    form.replaceWith(success);
    success.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  const lookupForm = $("#lookup-form");
  lookupForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    $("#lookup-error").textContent = "";
    $("#lookup-code-error").textContent = "";
    $("#lookup-email-error").textContent = "";
    const code = $("#lookup-code").value.trim().toUpperCase();
    const email = $("#lookup-email").value.trim();
    let valid = true;
    if (!/^[A-Z0-9]{8}$/.test(code)) { $("#lookup-code-error").textContent = "請輸入 8 碼英數查詢碼。"; valid = false; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { $("#lookup-email-error").textContent = "請輸入有效的 Email。"; valid = false; }
    if (!valid) return;
    const button = $("#lookup-submit");
    button.disabled = true;
    button.textContent = "查詢中…";
    $("#lookup-result").hidden = true;
    $("#cancel-confirm").hidden = true;
    try {
      lastLookup = { queryCode: code, email };
      const result = await BakingApi.request({ action: "lookup", ...lastLookup });
      renderLookupResult(result);
    } catch (error) {
      $("#lookup-error").textContent = error.message;
    } finally {
      button.disabled = false;
      button.innerHTML = '查詢報名 <span aria-hidden="true">→</span>';
    }
  });

  function renderLookupResult(result) {
    const box = $("#lookup-result");
    box.replaceChildren();
    const heading = document.createElement("div");
    heading.className = "lookup-result-heading";
    const title = document.createElement("strong");
    title.textContent = "報名狀態";
    const status = document.createElement("span");
    status.className = "status-badge " + (result.status === "正取" ? "badge-confirmed" : result.status === "候補" ? "badge-waitlist" : "badge-cancelled");
    status.textContent = result.status;
    heading.append(title, status);
    box.append(heading);
    const lines = ["姓名　" + result.name, "Email　" + result.email, "品項　" + result.item, "圍裙　" + (result.apron ? "有加購" : "未加購"), "應收金額　" + formatMoney(result.amount)];
    if (result.status === "候補") lines.push("候補順位　第 " + result.waitlistPosition + " 位");
    lines.forEach((text) => { const p = document.createElement("p"); p.textContent = text; box.append(p); });
    if (result.status !== "已取消") {
      const cancelButton = document.createElement("button");
      cancelButton.type = "button";
      cancelButton.className = "button button-danger button-wide cancel-start";
      cancelButton.textContent = "取消這筆報名";
      cancelButton.addEventListener("click", () => { $("#cancel-confirm").hidden = false; });
      box.append(cancelButton);
    }
    box.hidden = false;
    $("#cancel-error").textContent = "";
  }

  $("#keep-registration").addEventListener("click", () => { $("#cancel-confirm").hidden = true; });
  $("#confirm-cancel").addEventListener("click", async () => {
    if (!lastLookup) return;
    const button = $("#confirm-cancel");
    button.disabled = true;
    button.textContent = "取消中…";
    try {
      await BakingApi.request({ action: "cancel", ...lastLookup });
      $("#cancel-confirm").hidden = true;
      $("#cancel-error").classList.remove("form-error");
      $("#cancel-error").classList.add("inline-success");
      $("#cancel-error").textContent = "已取消報名。若你是正取，候補第一位已遞補。";
      const refreshed = await BakingApi.request({ action: "lookup", ...lastLookup });
      renderLookupResult(refreshed);
      await loadInfo();
    } catch (error) {
      $("#cancel-error").classList.add("form-error");
      $("#cancel-error").textContent = error.message;
    } finally {
      button.disabled = false;
      button.textContent = "確認取消";
    }
  });

  loadInfo();
})();
