/**
 * gmail_to_sheets.gs — 店裡 Gmail 的建檔附件自動轉存（給「不太共通商品查詢系統」用）
 * =====================================================================================
 * 這段程式跑在「店裡的 Gmail 帳號」自己的 Google Apps Script 裡，查詢系統不需要任何信箱權限。
 *
 * 做的事：每 30 分鐘檢查一次，下面 LABELS 裡的標籤底下、還沒轉存過的信件，
 *   1. 把附件（xlsx／xls／csv）轉成 Google 試算表，存進雲端硬碟的 FOLDER_NAME 資料夾
 *   2. 在「附件清單」試算表加一列，狀態「待建檔」
 *   3. 幫那封信加上 DONE_LABEL 標籤（之後不會重複轉存）
 * 查詢系統的資料維護頁選「信箱附件」，就會列出「待建檔」的附件；發佈後狀態會變成「已建檔」。
 *
 * 安裝（只要做一次，用店裡的 Gmail 帳號登入）：
 *   1. 打開 https://script.google.com → 新增專案，把這整段貼上、存檔
 *   2. 左側「服務」＋ → 選「Drive API」→ 新增（轉成試算表要用）
 *   3. 上方函式選單選 setup → 執行 → 依畫面授權
 *   4. 執行紀錄會印出「附件清單網址」，貼到查詢系統 Secrets：
 *        [mail_inbox]
 *        index_url = "那個網址"
 *   之後要改標籤，改下面的 LABELS 再存檔就好（標籤可以先在 Gmail 建好，也可以讓 setup 自動建立）。
 */

const CONFIG = {
  // Gmail 標籤名稱 → 查詢系統的商品種類（books＝中文書、books_mingyao＝中文書（明曜店）、
  // stationery＝文具、jumpshop＝JUMP SHOP、goods＝周邊）
  // 要新增其他種類，照格式多加一行，例如：'文具-不太共通系統建檔': 'stationery',
  LABELS: {
    '中文書-不太共通系統建檔': 'books',
  },
  DONE_LABEL: '不太共通系統-已轉存',
  FOLDER_NAME: '查詢系統_信件附件',
  INDEX_NAME: '查詢系統_信件附件清單',
  EXTENSIONS: ['xlsx', 'xls', 'csv'],
};

const HEADER = ['收信時間', '寄件者', '主旨', '種類', '檔名', '試算表ID', '狀態', '郵件ID'];

function setup() {
  const index = getIndex_();
  getFolder_();
  // 建檔用的標籤請在 Gmail 自己建立；這裡只檢查找不找得到，找不到也不會中斷
  Object.keys(CONFIG.LABELS).forEach(function (name) {
    const l = findLabel_(name, false);
    Logger.log((l ? '✅ 找到標籤：' + l.getName() : '⚠️ 找不到標籤「' + name + '」，請在 Gmail 建立（或確認名稱）') );
  });
  findLabel_(CONFIG.DONE_LABEL, true);
  const related = GmailApp.getUserLabels().map(function (l) { return l.getName(); })
    .filter(function (n) { return n.indexOf('不太共通') >= 0; });
  Logger.log('目前信箱裡含「不太共通」的標籤：' + (related.join('、') || '（沒有）'));
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'run') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('run').timeBased().everyMinutes(30).create();
  run();
  Logger.log('附件清單網址（貼到查詢系統 Secrets 的 [mail_inbox] index_url）：' + index.getUrl());
}

function run() {
  const index = getIndex_().getSheets()[0];
  const folder = getFolder_();
  const done = findLabel_(CONFIG.DONE_LABEL, true);
  const seen = {};
  index.getDataRange().getValues().slice(1).forEach(function (r) { seen[r[7] + '|' + r[4]] = true; });

  Object.keys(CONFIG.LABELS).forEach(function (labelName) {
    const label = findLabel_(labelName, false);
    if (!label) return;
    const kind = CONFIG.LABELS[labelName];
    label.getThreads(0, 100).forEach(function (thread) {
      const isDone = thread.getLabels().some(function (l) { return l.getName() === done.getName(); });
      if (isDone) return;
      thread.getMessages().forEach(function (msg) {
        msg.getAttachments().forEach(function (att) {
          const name = att.getName();
          const ext = (name.split('.').pop() || '').toLowerCase();
          if (CONFIG.EXTENSIONS.indexOf(ext) < 0) return;
          if (seen[msg.getId() + '|' + name]) return;
          const file = Drive.Files.create(
            { name: name, mimeType: MimeType.GOOGLE_SHEETS, parents: [folder.getId()] },
            att.copyBlob()
          );
          index.appendRow([
            Utilities.formatDate(msg.getDate(), 'Asia/Taipei', 'yyyy-MM-dd HH:mm'),
            msg.getFrom(), msg.getSubject(), kind, name, file.id, '待建檔', msg.getId(),
          ]);
          seen[msg.getId() + '|' + name] = true;
        });
      });
      thread.addLabel(done);
    });
  });
}

/** 找標籤（不分大小寫、全形半形空白）；create=true 時找不到就建立。已存在或名稱衝突時不會報錯。 */
function findLabel_(name, create) {
  // Gmail 把「/」「-」「_」和空白視為同一種分隔（例：「中文書/xxx」跟「中文書-xxx」會衝突），比對時一視同仁
  const norm = function (s) { return String(s).normalize('NFKC').replace(/[\s\/\-_]+/g, '').toLowerCase(); };
  const hit = GmailApp.getUserLabels().filter(function (l) { return norm(l.getName()) === norm(name); })[0];
  if (hit || !create) return hit || null;
  try {
    return GmailApp.createLabel(name);
  } catch (e) {
    const again = GmailApp.getUserLabels().filter(function (l) { return norm(l.getName()) === norm(name); })[0];
    if (again) return again;
    throw new Error('無法建立標籤「' + name + '」：' + e.message + '（請先在 Gmail 手動建立這個標籤）');
  }
}

function getFolder_() {
  const it = DriveApp.getFoldersByName(CONFIG.FOLDER_NAME);
  return it.hasNext() ? it.next() : DriveApp.createFolder(CONFIG.FOLDER_NAME);
}

function getIndex_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('INDEX_ID');
  if (id) return SpreadsheetApp.openById(id);
  const ss = SpreadsheetApp.create(CONFIG.INDEX_NAME);
  ss.getSheets()[0].appendRow(HEADER);
  ss.getSheets()[0].setFrozenRows(1);
  DriveApp.getFileById(ss.getId()).moveTo(getFolder_());
  props.setProperty('INDEX_ID', ss.getId());
  return ss;
}
