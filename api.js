(() => {
  const FIELD_NAMES = {
    request: "請重新整理頁面後再試一次。",
    action: "目前不支援這個操作。",
    name: "請填寫姓名（最多 80 個字）。",
    email: "請輸入有效的 Email。",
    phone: "請輸入 09 開頭的 10 碼手機號碼。",
    consent: "請先勾選個資告知同意。",
    item: "請選擇一項課程作品。",
    apron: "圍裙選項格式不正確，請重新選擇。",
    queryCode: "請輸入 8 碼查詢碼。",
    open: "開放狀態格式不正確。"
  };
  const ERROR_MESSAGES = {
    CLOSED: "目前已停止報名，仍可查詢或取消既有報名。",
    DUPLICATE: "這個 Email 已有一筆有效報名。若要重新報名，請先取消原報名。",
    INVALID: "資料格式不正確，請檢查欄位內容。",
    NOT_FOUND: "查無資料，請確認查詢碼與 Email 是否正確。",
    UNAUTHORIZED: "管理密碼不正確。",
    ADMIN_PASSWORD_NOT_SET: "管理密碼尚未設定，請聯絡系統管理者。",
    SERVER: "系統暫時無法處理，請稍後再試。"
  };

  async function request(data) {
    let response;
    try {
      response = await fetch(API_URL, {
        method: "POST",
        body: JSON.stringify(data)
      });
    } catch (error) {
      throw new Error("連線失敗，請檢查網路或稍後再試。" );
    }

    let result;
    try {
      result = await response.json();
    } catch (error) {
      throw new Error("伺服器回應格式錯誤，請稍後再試。" );
    }
    if (!response.ok || !result || result.ok !== true) {
      const code = result && result.error ? result.error : "SERVER";
      const detail = code === "INVALID" && result.field ? FIELD_NAMES[result.field] : "";
      throw new Error(detail || ERROR_MESSAGES[code] || "發生未知錯誤，請稍後再試。" );
    }
    return result;
  }

  window.BakingApi = { request };
})();
