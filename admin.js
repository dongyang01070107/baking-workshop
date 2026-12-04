(() => {
  const $ = (selector) => document.querySelector(selector);
  const STORAGE_KEY = "bakingWorkshopAdminPassword";
  let password = sessionStorage.getItem(STORAGE_KEY) || "";
  let registrations = [];
  let isOpen = false;

  function money(value) {
    return "NT$ " + Number(value || 0).toLocaleString("zh-TW");
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
  }

  async function loadPublicInfo() {
    try {
      const info = await BakingApi.request({ action: "info" });
      document.querySelectorAll(".api-version").forEach((element) => { element.textContent = "v" + info.apiVersion; });
      isOpen = Boolean(info.open);
      updateOpenSwitch();
    } catch (error) {
      $("#open-description").textContent = "無法讀取活動狀態：" + error.message;
    }
  }

  async function loadList() {
    const button = $("#refresh-list");
    if (button) { button.disabled = true; button.textContent = "更新中…"; }
    $("#table-error").textContent = "";
    try {
      const data = await BakingApi.request({ action: "adminList", password });
      registrations = Array.isArray(data.registrations) ? data.registrations : [];
      renderStats(data);
      renderTable();
      $("#login-panel").hidden = true;
      $("#admin-dashboard").hidden = false;
      await loadPublicInfo();
    } catch (error) {
      if (error.message === "管理密碼不正確。" || error.message === "管理密碼尚未設定，請聯絡系統管理者。") {
        sessionStorage.removeItem(STORAGE_KEY);
        password = "";
        $("#login-panel").hidden = false;
        $("#admin-dashboard").hidden = true;
        $("#login-error").textContent = error.message;
      } else {
        $("#table-error").textContent = error.message;
      }
    } finally {
      if (button) { button.disabled = false; button.textContent = "重新整理"; }
    }
  }

  function renderStats(data) {
    const counts = {
      confirmed: registrations.filter((row) => row.status === "正取").length,
      waitlist: registrations.filter((row) => row.status === "候補").length,
      cancelled: registrations.filter((row) => row.status === "已取消").length
    };
    $("#stat-total").textContent = registrations.length;
    $("#stat-confirmed").textContent = data.confirmedCount == null ? counts.confirmed : data.confirmedCount;
    $("#stat-waitlist").textContent = data.waitlistCount == null ? counts.waitlist : data.waitlistCount;
    $("#stat-cancelled").textContent = counts.cancelled;
    $("#stat-due").textContent = money(data.totalDue);
    $("#admin-capacity").textContent = data.capacity;
    isOpen = isOpen || false;
    updateOpenSwitch();
  }

  function updateOpenSwitch() {
    const input = $("#open-switch");
    if (!input) return;
    input.checked = isOpen;
    $("#switch-label").textContent = isOpen ? "報名開放中" : "報名已關閉";
    $("#open-description").textContent = isOpen ? "目前可接受新報名。" : "目前不接受新報名；已報名者仍可查詢與取消。";
  }

  function renderTable() {
    const query = $("#search-input").value.trim().toLocaleLowerCase();
    const filtered = registrations.filter((row) => [row.time, row.queryCode, row.status, row.name, row.email, row.phone, row.item, row.apron ? "有 是" : "否", row.amount]
      .join(" ").toLocaleLowerCase().includes(query));
    $("#result-count").textContent = query ? "顯示 " + filtered.length + " / " + registrations.length + " 筆資料" : registrations.length + " 筆資料";
    const tbody = $("#registration-rows");
    if (!filtered.length) {
      tbody.innerHTML = '<tr><td colspan="9" class="empty-state">' + (registrations.length ? "沒有符合搜尋條件的資料" : "目前還沒有報名紀錄") + "</td></tr>";
      return;
    }
    tbody.innerHTML = filtered.map((row) => {
      const statusClass = row.status === "正取" ? "badge-confirmed" : row.status === "候補" ? "badge-waitlist" : "badge-cancelled";
      const when = row.time ? new Date(row.time).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false }) : "—";
      return "<tr>" +
        "<td>" + escapeHtml(when) + "</td>" +
        "<td><code>" + escapeHtml(row.queryCode) + "</code></td>" +
        '<td><span class="status-badge ' + statusClass + '">' + escapeHtml(row.status) + "</span></td>" +
        "<td>" + escapeHtml(row.name) + "</td>" +
        "<td>" + escapeHtml(row.email) + "</td>" +
        "<td>" + escapeHtml(row.phone) + "</td>" +
        "<td>" + escapeHtml(row.item) + "</td>" +
        "<td>" + (row.apron ? "有" : "否") + "</td>" +
        "<td class=\"amount-cell\">" + escapeHtml(money(row.amount)) + "</td>" +
        "</tr>";
    }).join("");
  }

  function csvCell(value) {
    return '"' + String(value == null ? "" : value).replace(/"/g, '""') + '"';
  }

  function exportCsv() {
    const headers = ["時間", "查詢碼", "狀態", "姓名", "Email", "電話", "品項", "加購圍裙", "應收金額"];
    const lines = [headers, ...registrations.map((row) => [row.time, row.queryCode, row.status, row.name, row.email, row.phone, row.item, row.apron ? "是" : "否", row.amount])];
    const csv = "\uFEFF" + lines.map((line) => line.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "烘焙手作工作坊_報名名單.csv";
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  $("#login-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    $("#login-error").textContent = "";
    password = $("#admin-password").value;
    if (!password) return;
    sessionStorage.setItem(STORAGE_KEY, password);
    const button = $("#login-submit");
    button.disabled = true;
    button.textContent = "驗證中…";
    await loadList();
    $("#admin-password").value = "";
    button.disabled = false;
    button.textContent = "登入";
  });

  $("#refresh-list").addEventListener("click", loadList);
  $("#search-input").addEventListener("input", renderTable);
  $("#export-csv").addEventListener("click", exportCsv);
  $("#logout").addEventListener("click", () => {
    sessionStorage.removeItem(STORAGE_KEY);
    password = "";
    registrations = [];
    $("#admin-dashboard").hidden = true;
    $("#login-panel").hidden = false;
    $("#admin-password").focus();
  });
  $("#open-switch").addEventListener("change", async (event) => {
    const nextValue = event.target.checked;
    event.target.disabled = true;
    try {
      const result = await BakingApi.request({ action: "adminSet", password, open: nextValue });
      isOpen = result.open;
      updateOpenSwitch();
      await loadList();
    } catch (error) {
      event.target.checked = isOpen;
      $("#table-error").textContent = error.message;
    } finally {
      event.target.disabled = false;
    }
  });

  loadPublicInfo();
  if (password) loadList();
})();
