const API_VERSION = 1;

const REGISTRATIONS_SHEET = 'registrations';
const SETTINGS_SHEET = 'settings';
const REGISTRATION_HEADERS = [
  '時間', '查詢碼', '狀態', '姓名', 'Email', '電話', '品項', '加購圍裙', '應收金額'
];
const SETTINGS_HEADERS = ['key', 'value'];
const DEFAULT_SETTINGS = {
  capacity: 5,
  deadline: '2027-02-28T23:59:00+08:00',
  open: true,
  price_蛋塔: 250,
  price_戚風蛋糕: 350,
  price_手工餅乾: 200,
  apronPrice: 100
};
const ITEM_NAMES = ['蛋塔', '戚風蛋糕', '手工餅乾'];
const STATUS_CONFIRMED = '正取';
const STATUS_WAITLIST = '候補';
const STATUS_CANCELLED = '已取消';
const QUERY_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** 建立工作表、欄位標題與缺少的預設設定。可安全重複執行。 */
function setup() {
  try {
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    if (!spreadsheet) throw new Error('請從綁定試算表的 Apps Script 執行 setup()。');

    const registrations = getOrCreateSheet_(spreadsheet, REGISTRATIONS_SHEET);
    ensureHeaders_(registrations, REGISTRATION_HEADERS);
    const settings = getOrCreateSheet_(spreadsheet, SETTINGS_SHEET);
    ensureHeaders_(settings, SETTINGS_HEADERS);
    seedSettings_(settings);
    PropertiesService.getScriptProperties().setProperty('SPREADSHEET_ID', spreadsheet.getId());
    return { ok: true, message: 'setup 完成', spreadsheetId: spreadsheet.getId() };
  } catch (error) {
    console.error(error && error.stack ? error.stack : error);
    throw error;
  }
}

/** 瀏覽器 GET 直接取得活動資訊。 */
function doGet() {
  try {
    return jsonOutput_(getInfo_());
  } catch (error) {
    return serverError_(error);
  }
}

/** GitHub Pages 以不設定 Content-Type 的 POST 送入 JSON 字串。 */
function doPost(e) {
  try {
    const body = JSON.parse(e && e.postData && e.postData.contents ? e.postData.contents : '');
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return jsonOutput_(failure_('INVALID', 'request'));
    }
    const action = body.action;
    let result;
    switch (action) {
      case 'info': result = getInfo_(); break;
      case 'register': result = register_(body); break;
      case 'lookup': result = lookup_(body); break;
      case 'cancel': result = cancel_(body); break;
      case 'adminList': result = adminList_(body); break;
      case 'adminSet': result = adminSet_(body); break;
      default: result = failure_('INVALID', 'action');
    }
    return jsonOutput_(result);
  } catch (error) {
    return serverError_(error);
  }
}

function register_(body) {
  const input = validateRegistration_(body);
  if (!input.ok) return input;

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const context = getContext_();
    if (!context.config.open || Date.now() > context.config.deadline.getTime()) return failure_('CLOSED');

    const records = readRecords_(context.registrations);
    if (records.some(r => r.status !== STATUS_CANCELLED && r.email.toLowerCase() === input.email.toLowerCase())) {
      return failure_('DUPLICATE');
    }

    const confirmedCount = records.filter(r => r.status === STATUS_CONFIRMED).length;
    const status = confirmedCount < context.config.capacity ? STATUS_CONFIRMED : STATUS_WAITLIST;
    const itemPrice = Number(context.settings['price_' + input.item]);
    const apronPrice = Number(context.settings.apronPrice);
    if (!Number.isFinite(itemPrice) || !Number.isFinite(apronPrice)) throw new Error('價格設定無效');
    const amount = itemPrice + (input.apron ? apronPrice : 0);
    const code = createUniqueCode_(records);
    context.registrations.appendRow([
      new Date(), code, status, safeSheetText_(input.name), safeSheetText_(input.email),
      "'" + input.phone, input.item, input.apron ? '是' : '否', amount
    ]);

    const updatedRecords = records.concat([{ status: status }]);
    const response = {
      ok: true,
      queryCode: code,
      status: status,
      amount: amount,
      itemPrice: itemPrice,
      apronPrice: input.apron ? apronPrice : 0
    };
    if (status === STATUS_WAITLIST) response.waitlistPosition = getWaitlistPosition_(updatedRecords, updatedRecords.length - 1);
    return response;
  } finally {
    lock.releaseLock();
  }
}

function lookup_(body) {
  const credentials = validateCredentials_(body);
  if (!credentials.ok) return credentials;
  const context = getContext_();
  const records = readRecords_(context.registrations);
  const index = records.findIndex(r => r.code.toUpperCase() === credentials.code && r.email.toLowerCase() === credentials.email);
  if (index < 0) return failure_('NOT_FOUND');
  const record = records[index];
  const result = {
    ok: true,
    queryCode: record.code,
    status: record.status,
    name: maskName_(record.name),
    email: maskEmail_(record.email),
    item: record.item,
    apron: record.apron,
    amount: record.amount,
    time: record.time
  };
  if (record.status === STATUS_WAITLIST) result.waitlistPosition = getWaitlistPosition_(records, index);
  return result;
}

function cancel_(body) {
  const credentials = validateCredentials_(body);
  if (!credentials.ok) return credentials;
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const context = getContext_();
    const records = readRecords_(context.registrations);
    const index = records.findIndex(r => r.code.toUpperCase() === credentials.code && r.email.toLowerCase() === credentials.email);
    if (index < 0 || records[index].status === STATUS_CANCELLED) return failure_('NOT_FOUND');

    const wasConfirmed = records[index].status === STATUS_CONFIRMED;
    const rowNumber = records[index].rowNumber;
    context.registrations.getRange(rowNumber, 3).setValue(STATUS_CANCELLED);
    let promoted = false;
    if (wasConfirmed) {
      const nextIndex = records.findIndex(r => r.status === STATUS_WAITLIST);
      if (nextIndex >= 0) {
        context.registrations.getRange(records[nextIndex].rowNumber, 3).setValue(STATUS_CONFIRMED);
        promoted = true;
      }
    }
    return { ok: true, status: STATUS_CANCELLED, promoted: promoted };
  } finally {
    lock.releaseLock();
  }
}

function adminList_(body) {
  const auth = checkAdminPassword_(body.password);
  if (!auth.ok) return auth;
  const context = getContext_();
  const records = readRecords_(context.registrations);
  const active = records.filter(r => r.status !== STATUS_CANCELLED);
  const confirmed = records.filter(r => r.status === STATUS_CONFIRMED);
  return {
    ok: true,
    registrations: records.map(r => ({
      time: r.time, queryCode: r.code, status: r.status, name: r.name, email: r.email,
      phone: r.phone, item: r.item, apron: r.apron, amount: r.amount
    })),
    capacity: context.config.capacity,
    confirmedCount: confirmed.length,
    waitlistCount: active.filter(r => r.status === STATUS_WAITLIST).length,
    totalDue: confirmed.reduce((sum, r) => sum + r.amount, 0)
  };
}

function adminSet_(body) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const auth = checkAdminPassword_(body.password);
    if (!auth.ok) return auth;
    if (typeof body.open !== 'boolean') return failure_('INVALID', 'open');
    const context = getContext_();
    setSetting_(context.settingsSheet, 'open', body.open);
    return { ok: true, open: body.open };
  } finally {
    lock.releaseLock();
  }
}

function getInfo_() {
  const context = getContext_();
  const records = readRecords_(context.registrations);
  const confirmedCount = records.filter(r => r.status === STATUS_CONFIRMED).length;
  const waitlistCount = records.filter(r => r.status === STATUS_WAITLIST).length;
  return {
    ok: true,
    apiVersion: API_VERSION,
    title: '第 4 題〈烘焙手作工作坊〉',
    schedule: '週六下午',
    payment: '現場繳費',
    capacity: context.config.capacity,
    confirmedCount: confirmedCount,
    waitlistCount: waitlistCount,
    deadline: context.config.deadline.toISOString(),
    open: context.config.open && Date.now() <= context.config.deadline.getTime(),
    items: ITEM_NAMES.map(name => ({ name: name, price: Number(context.settings['price_' + name]) })),
    apronPrice: Number(context.settings.apronPrice)
  };
}

function validateRegistration_(body) {
  const name = normalizedString_(body.name);
  const email = normalizedString_(body.email);
  const phone = normalizedString_(body.phone);
  if (!name || name.length > 80) return failure_('INVALID', 'name');
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return failure_('INVALID', 'email');
  if (!phone || phone.length > 30 || !/^\+?[0-9()\-\s]{6,30}$/.test(phone)) return failure_('INVALID', 'phone');
  if (body.consent !== true) return failure_('INVALID', 'consent');
  if (typeof body.item !== 'string' || ITEM_NAMES.indexOf(body.item) < 0) return failure_('INVALID', 'item');
  const apron = body.apron === undefined ? false : body.apron;
  if (typeof apron !== 'boolean') return failure_('INVALID', 'apron');
  return { ok: true, name: name, email: email, phone: phone, item: body.item, apron: apron };
}

function validateCredentials_(body) {
  const code = normalizedString_(body.queryCode).toUpperCase();
  const email = normalizedString_(body.email).toLowerCase();
  if (!/^[A-Z0-9]{8}$/.test(code)) return failure_('INVALID', 'queryCode');
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return failure_('INVALID', 'email');
  return { ok: true, code: code, email: email };
}

function checkAdminPassword_(password) {
  const configured = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD');
  if (!configured) return failure_('ADMIN_PASSWORD_NOT_SET');
  if (typeof password !== 'string' || password !== configured) return failure_('UNAUTHORIZED');
  return { ok: true };
}

function getContext_() {
  const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  const spreadsheet = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) throw new Error('尚未設定試算表，請先執行 setup()');
  const registrations = spreadsheet.getSheetByName(REGISTRATIONS_SHEET);
  const settingsSheet = spreadsheet.getSheetByName(SETTINGS_SHEET);
  if (!registrations || !settingsSheet) throw new Error('缺少工作表，請先執行 setup()');
  const settings = readSettings_(settingsSheet);
  const capacity = Number(settings.capacity);
  const deadline = new Date(settings.deadline);
  if (!Number.isInteger(capacity) || capacity < 0 || isNaN(deadline.getTime())) throw new Error('名額或截止時間設定無效');
  return {
    spreadsheet: spreadsheet,
    registrations: registrations,
    settingsSheet: settingsSheet,
    settings: settings,
    config: { capacity: capacity, deadline: deadline, open: parseBoolean_(settings.open) }
  };
}

function readRecords_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  return sheet.getRange(2, 1, lastRow - 1, REGISTRATION_HEADERS.length).getValues().map((row, offset) => ({
    rowNumber: offset + 2,
    time: row[0] instanceof Date ? row[0].toISOString() : String(row[0] || ''),
    code: String(row[1] || ''),
    status: String(row[2] || ''),
    name: unprotectSheetText_(row[3]),
    email: unprotectSheetText_(row[4]),
    phone: unprotectSheetText_(row[5]),
    item: String(row[6] || ''),
    apron: String(row[7] || '') === '是',
    amount: Number(row[8]) || 0
  }));
}

function createUniqueCode_(records) {
  const existing = new Set(records.map(r => r.code));
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = '';
    for (let i = 0; i < 8; i++) code += QUERY_CODE_CHARS.charAt(Math.floor(Math.random() * QUERY_CODE_CHARS.length));
    if (!existing.has(code)) return code;
  }
  throw new Error('無法產生唯一查詢碼');
}

function getWaitlistPosition_(records, recordIndex) {
  let position = 0;
  for (let i = 0; i <= recordIndex; i++) if (records[i].status === STATUS_WAITLIST) position++;
  return position;
}

function maskName_(name) {
  const chars = Array.from(name);
  if (chars.length <= 1) return 'Ｏ';
  if (chars.length === 2) return chars[0] + 'Ｏ';
  return chars[0] + 'Ｏ'.repeat(chars.length - 2) + chars[chars.length - 1];
}

function maskEmail_(email) {
  const parts = email.split('@');
  if (parts.length !== 2) return '***';
  const local = parts[0];
  return (local.length ? local.charAt(0) : '*') + '***@' + parts[1];
}

function normalizedString_(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function safeSheetText_(value) {
  return /^[=+\-@']/.test(value) ? "'" + value : value;
}

function unprotectSheetText_(value) {
  const text = String(value == null ? '' : value);
  return text.charAt(0) === "'" ? text.slice(1) : text;
}

function parseBoolean_(value) {
  if (value === true || String(value).toLowerCase() === 'true') return true;
  if (value === false || String(value).toLowerCase() === 'false') return false;
  throw new Error('open 設定必須是 true 或 false');
}

function readSettings_(sheet) {
  const values = sheet.getLastRow() >= 2 ? sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getValues() : [];
  const result = {};
  values.forEach(row => { if (row[0] !== '') result[String(row[0])] = row[1]; });
  return result;
}

function setSetting_(sheet, key, value) {
  const lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    const keys = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < keys.length; i++) {
      if (String(keys[i][0]) === key) {
        sheet.getRange(i + 2, 2).setValue(value);
        return;
      }
    }
  }
  sheet.appendRow([key, value]);
}

function seedSettings_(sheet) {
  const existing = readSettings_(sheet);
  Object.keys(DEFAULT_SETTINGS).forEach(key => {
    if (!Object.prototype.hasOwnProperty.call(existing, key)) setSetting_(sheet, key, DEFAULT_SETTINGS[key]);
  });
}

function getOrCreateSheet_(spreadsheet, name) {
  return spreadsheet.getSheetByName(name) || spreadsheet.insertSheet(name);
}

function ensureHeaders_(sheet, headers) {
  const current = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
  if (current.every(value => value === '')) sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
}

function failure_(error, field) {
  const result = { ok: false, error: error };
  if (field) result.field = field;
  return result;
}

function jsonOutput_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}

function serverError_(error) {
  console.error(error && error.stack ? error.stack : error);
  return jsonOutput_(failure_('SERVER'));
}
