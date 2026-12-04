# 第 4 題〈烘焙手作工作坊〉活動報名系統

- 作者：視傳四勤 121253015 陳冬昀
- GitHub Pages：https://dongyang01070107.github.io/baking-workshop/
- 原始碼：https://github.com/dongyang01070107/baking-workshop
- 試算表：[檢視報名資料](https://docs.google.com/spreadsheets/d/16I41U-TeiTJ-LeoG8M_yFqKKh9ftlvn7q3vx15PNkys/edit?usp=sharing)
- 前端版本：v2
- API 版本：v1（由 Apps Script `info` 回應提供）

## 活動內容

週六下午的烘焙手作課程，採現場繳費，不進行線上付款。可選品項為蛋塔（250 元）、戚風蛋糕（350 元）或手工餅乾（200 元），並可加購 100 元圍裙。

## 系統架構

```mermaid
flowchart LR
  V[報名者／管理者瀏覽器]
  GH[GitHub Pages<br/>index.html、app.js、admin.html、admin.js]
  GAS[Google Apps Script<br/>doGet、doPost、Code.gs]
  GS[(Google 試算表<br/>registrations、settings)]

  V -->|讀取頁面| GH
  GH -->|POST JSON，無自訂 Content-Type| GAS
  GAS -->|讀取名額、開放狀態、價格與名單| GS
  GAS -->|寫入報名、取消、遞補、開關| GS
  GAS -->|JSON 回應| GH
```

### 一筆報名如何處理

1. 報名者在 GitHub Pages 填寫姓名、Email、電話、同意欄位、品項與圍裙選項。
2. 前端以 `fetch(API_URL, { method: "POST", body: JSON.stringify(data) })` 傳送 `register`。不設定 `headers`，以避免觸發 CORS 預檢。
3. Apps Script 以伺服器時間檢查是否開放及是否截止，驗證資料、檢查同一 Email 是否已有有效報名，並在 Script Lock 保護下判斷正取或候補。
4. 後端依試算表設定重新計算品項價格加圍裙價格，忽略前端試算金額，將報名寫入 `registrations`，並回傳查詢碼、狀態及後端計算金額。
5. 若正取報名取消，後端保留原資料列並將最早的候補改為正取。後台 `adminList` 的應收總金額只加總正取資料。

## API 說明

Apps Script 網頁應用程式網址設定在 `config.js`。瀏覽器以 POST 傳 JSON，回應皆包含 `ok`；`ok: false` 時會包含錯誤代碼。

### 活動資訊

`GET /exec` 直接回傳活動資訊；也可用 POST `{ "action": "info" }`。

成功回應包含 `apiVersion`、`title`、`schedule`、`payment`、`capacity`、`confirmedCount`、`waitlistCount`、`deadline`、`open`、`items` 與 `apronPrice`。`open` 同時反映 settings 的 `open` 值與截止時間。

### 動作

| action | 要送的資料 | 成功回應 |
| --- | --- | --- |
| `info` | `{ "action": "info" }` | 活動設定、正取／候補人數、截止時間及目前開放狀態。 |
| `register` | `name`、`email`、`phone`、`consent: true`、`item`（`蛋塔`／`戚風蛋糕`／`手工餅乾`）、`apron`（布林值，可省略，預設 `false`）。 | `queryCode`、`status`、後端重算的 `amount`、`itemPrice`、`apronPrice`；候補時另有 `waitlistPosition`。前端送來的金額不會採用。 |
| `lookup` | `queryCode`（8 碼）及 `email`。 | 報名狀態、遮蔽姓名與 Email、品項、圍裙選擇、金額及報名時間；候補時另有順位。 |
| `cancel` | `queryCode` 及 `email`，兩者都須符合。 | `status: "已取消"`、`promoted`（是否遞補候補）。取消不刪除資料列。 |
| `adminList` | `password`（須與 Script Properties 的 `ADMIN_PASSWORD` 相同）。 | 全部報名資料、名額、正取／候補人數、`totalDue`（只算正取）。 |
| `adminSet` | `password`、`open`（布林值）。 | 更新後的 `open` 狀態。 |

### 錯誤代碼

| 代碼 | 意義 |
| --- | --- |
| `CLOSED` | 報名已關閉或已截止。 |
| `DUPLICATE` | 同一 Email 已有一筆有效報名；取消後可重新報名。 |
| `INVALID` | 欄位格式或值不正確，另附 `field`。欄位包含 `request`、`action`、`name`、`email`、`phone`、`consent`、`item`、`apron`、`queryCode`、`open`。 |
| `NOT_FOUND` | 查無符合查詢碼與 Email 的報名，或報名已取消。 |
| `UNAUTHORIZED` | 管理密碼錯誤。 |
| `ADMIN_PASSWORD_NOT_SET` | 尚未設定 Script Properties 的 `ADMIN_PASSWORD`。 |
| `SERVER` | 後端發生未預期錯誤；Apps Script 執行記錄會記錄錯誤。 |

## 試算表欄位

### `registrations`

一筆報名一列，欄位依序為：

`時間`、`查詢碼`、`狀態`、`姓名`、`Email`、`電話`、`品項`、`加購圍裙`、`應收金額`

狀態為「正取」、「候補」或「已取消」。電話儲存時加上單引號作為文字，保留開頭的 0。

### `settings`

兩欄：`key`、`value`。預設設定包括：

| key | 預設值 | 用途 |
| --- | --- | --- |
| `capacity` | `5` | 正取名額。 |
| `deadline` | `2027-02-28T23:59:00+08:00` | 報名截止時間。 |
| `open` | `true` | 報名開放開關。 |
| `price_蛋塔` | `250` | 蛋塔價格。 |
| `price_戚風蛋糕` | `350` | 戚風蛋糕價格。 |
| `price_手工餅乾` | `200` | 手工餅乾價格。 |
| `apronPrice` | `100` | 圍裙加購價格。 |

## 本題特殊計價規則

前端試算僅供顯示。`register` 後端會從允許的品項與試算表價格設定取得價格，再依 `apron` 選項加上圍裙價格，重新計算並把結果寫入「應收金額」欄。後端不讀取或信任前端送來的計算金額。後台 `totalDue` 只加總狀態為「正取」的應收金額；候補及已取消不計入。

## 測試紀錄

以下項目待實際測試，結果將依使用者回報更新：

| 測試項目 | 結果 |
| --- | --- |
| 額滿後的新報名加入候補並顯示順位 | 待回報 |
| 正取取消後候補第一位遞補 | 待回報 |
| 同一 Email 重複報名被拒絕 | 待回報 |
| 關閉報名後新報名被拒絕 | 待回報 |
| 後台密碼登入 | 待回報 |
| 戚風蛋糕加圍裙，成功畫面顯示 450 元 | 待回報 |
| 試算表「應收金額」寫入 450，且由後端計算 | 待回報 |
| 後台應收總金額等於所有正取金額加總 | 待回報 |
