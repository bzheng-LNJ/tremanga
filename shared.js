// shared.js — 靜態頁（查詢、賣上分析）共用的設定與工具。
// 對應 Python 版的 config.py、db.py、synonyms.py。
// ⚠️ config.py 新增商品種類或改欄位時，這裡的 CATEGORIES 也要一起改。

const SQLJS_BASE = "https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.3/";

// ------------------------------------------------------------------ 商品種類（config.py）
const BOOK_FIELDS = [
  { key: "isbn", label: "ISBN", kind: "isbn" },
  { key: "title", label: "書名", kind: "text" },
  { key: "author", label: "作者", kind: "text" },
  { key: "price", label: "定價", kind: "price", search: false },
  { key: "publisher", label: "出版社", kind: "text" },
  { key: "category", label: "類別", kind: "text" },
];
const BOOK_SALES = {
  name: ["title"],
  detail: [["類別", "category"], ["出版社", "publisher"]],
  dims: [
    { key: "category", label: "類別（大類／小類）", mapped: true },
    { key: "publisher", label: "出版社" },
  ],
};
const BOOK_PH = "書名、作者、出版社或 ISBN；多個關鍵字用空格分開，例如：航海王 105";
const CATEGORIES = {
  books: { label: "中文書", db: "books.db", table: "books", fields: BOOK_FIELDS,
           placeholder: BOOK_PH, sales: BOOK_SALES },
  books_mingyao: { label: "中文書（明曜店）", db: "books_mingyao.db", table: "books", fields: BOOK_FIELDS,
                   placeholder: BOOK_PH, sales: BOOK_SALES },
  jumpshop: { label: "JUMP SHOP", db: "jumpshop.db", table: "items",
    fields: [
      { key: "jan", label: "JAN", kind: "jan" },
      { key: "name", label: "商品名稱", kind: "text" },
      { key: "price", label: "店頭賣價", kind: "price", search: false },
    ],
    placeholder: "商品名稱或 JAN；多個關鍵字用空格分開，例如：航海王 吊飾",
    sales: { name: ["name"], detail: [], dims: [] } },
  stationery: { label: "文具", db: "stationery.db", table: "items",
    fields: [
      { key: "jan", label: "JAN", kind: "jan" },
      { key: "name", label: "原始品名", kind: "text" },
      { key: "price", label: "售價", kind: "price", search: false },
      { key: "model", label: "品番", kind: "text", code: true },
      { key: "raw_maker", label: "原始廠商", kind: "text" },
      { key: "category", label: "共通分類", kind: "text" },
      { key: "shelf", label: "棚番", kind: "text" },
      { key: "maker", label: "廠商", kind: "text" },
      { key: "title", label: "品名", kind: "text" },
      { key: "series", label: "系列", kind: "text" },
      { key: "type", label: "類型", kind: "text" },
      { key: "edition", label: "特別版", kind: "text" },
      { key: "size", label: "粗細", kind: "text" },
      { key: "color", label: "顏色", kind: "text" },
      { key: "note", label: "備註", kind: "text" },
      { key: "curated_by", label: "整理者", kind: "text", search: false, show: false },
      { key: "curated_at", label: "整理時間", kind: "text", search: false, show: false },
    ],
    display: ["model", "jan", "title", "series", "size", "color", "edition"],
    displayFallback: { title: "name" },
    sortKey: "title",
    placeholder: "品番、品名、系列、廠商或 JAN，例如：BLN75 或 飛龍 energel",
    sales: {
      name: ["title", "name"],
      detail: [["出版社・メーカー", "raw_maker"], ["棚番", "shelf"]],
      dims: [
        { key: "shelf", label: "棚番" },
        { key: "raw_maker", label: "出版社・メーカー", fallback: "maker" },
        { key: "maker", label: "廠商（整理後）", fallback: "raw_maker" },
        { key: "series", label: "系列" },
        { key: "type", label: "類型" },
        { key: "category", label: "共通分類" },
      ],
    } },
  goods: { label: "周邊", db: "goods.db", table: "items",
    fields: [
      { key: "jan", label: "JAN", kind: "jan" },
      { key: "name", label: "商品名稱", kind: "text" },
      { key: "price", label: "售價", kind: "price", search: false },
    ],
    placeholder: "商品名稱或 JAN",
    sales: { name: ["name"], detail: [], dims: [] } },
};
const CAT_IDS = Object.keys(CATEGORIES);

// ------------------------------------------------------------------ 文字處理（db.py）
function normalize(text) {
  if (text === null || text === undefined) return "";
  if (typeof text === "number" && isNaN(text)) return "";
  const s = String(text);
  if (["nan", "none"].includes(s.toLowerCase())) return "";
  return s.normalize("NFKC").toLowerCase().trim();
}
function cleanText(text) {
  if (text === null || text === undefined) return "";
  const s = String(text).trim();
  return ["nan", "none"].includes(s.toLowerCase()) ? "" : s;
}
function digits(raw) {
  let s = normalize(raw).toUpperCase();
  if (s.endsWith(".0")) s = s.slice(0, -2);
  return s.replace(/[^0-9X]/g, "");
}
function isbn10to13(isbn10) {
  const core = "978" + isbn10.slice(0, 9);
  let total = 0;
  for (let i = 0; i < core.length; i++) total += +core[i] * (i % 2 === 0 ? 1 : 3);
  return core + String((10 - (total % 10)) % 10);
}
function cleanIsbn(raw) {
  const s = digits(raw);
  if (s.length === 13 && /^\d+$/.test(s)) return s;
  if (s.length === 10 && /^\d{9}/.test(s)) return isbn10to13(s);
  return null;
}
function cleanJan(raw) {
  let s = digits(raw);
  if (!/^\d+$/.test(s)) return null;
  if (s.length === 12) s = "0" + s;
  return s.length === 8 || s.length === 13 ? s : null;
}
function pyNumStr(v) {               // Python 的 str(int(v)) / str(float)
  if (Number.isInteger(v)) return String(v);
  let s = String(v);
  return s.includes("e") || s.includes(".") ? s : s + ".0";
}
function cleanPrice(raw) {
  const s = cleanText(raw);
  if (!s) return "";
  const t = normalize(s).replace(/(nt\$|nt|\$|¥|円|元|,|\s)/g, "");
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/.test(t)) return s;
  const v = parseFloat(t);
  if (v === 0) return "";
  return pyNumStr(v);
}
const CLEANERS = { isbn: cleanIsbn, jan: cleanJan, price: cleanPrice, text: cleanText };

function fieldOf(cat, key) { return cat.fields.find(f => f.key === key); }
function searchFields(cat) { return cat.fields.filter(f => f.search !== false).map(f => f.key); }
function displayKeys(cat) { return cat.display || cat.fields.filter(f => f.show !== false).map(f => f.key); }
function makeSearchKey(row, cat) {
  const parts = searchFields(cat).map(k => normalize(row[k]));
  for (const f of cat.fields) {
    if (f.code && row[f.key]) parts.push(normalize(row[f.key]).replace(/[^0-9a-z]/g, ""));
  }
  return parts.join(" ");
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

// ------------------------------------------------------------------ CSV
function parseCSV(text) {
  text = text.replace(/^\uFEFF/, "");
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
async function fetchText(path) {
  const res = await fetch(path, { cache: "no-cache" });
  if (!res.ok) throw new Error(`下載 ${path} 失敗（${res.status}）`);
  return res.text();
}

// ------------------------------------------------------------------ 同義詞表（synonyms.py）
async function loadSynonyms() {
  try {
    const rows = parseCSV(await fetchText("synonyms.csv")).slice(1);
    const lookup = {};
    for (const r of rows) {
      const group = [...new Set(r.map(normalize).filter(Boolean))];
      if (group.length < 2) continue;
      for (const name of group) {
        lookup[name] = lookup[name] || new Set();
        group.forEach(g => lookup[name].add(g));
      }
    }
    return Object.fromEntries(Object.entries(lookup).map(([k, v]) => [k, [...v].sort()]));
  } catch (e) { console.warn("同義詞表讀取失敗", e); return {}; }
}

// ------------------------------------------------------------------ 資料庫（sql.js）
let _SQL = null;
const DBS = {};          // cat_id -> { db, cols, total } 或 { missing: true, total: 0 }
const _loading = {};
async function getSQL() {
  if (!_SQL) _SQL = await initSqlJs({ locateFile: f => SQLJS_BASE + f });
  return _SQL;
}
async function loadDB(catId) {
  if (DBS[catId]) return DBS[catId];
  if (!_loading[catId]) _loading[catId] = (async () => {
    const cat = CATEGORIES[catId];
    const [S, res] = await Promise.all([getSQL(), fetch(cat.db, { cache: "no-cache" })]);
    if (res.status === 404) return (DBS[catId] = { missing: true, total: 0, cols: new Set() });
    if (!res.ok) throw new Error(`下載 ${cat.db} 失敗（${res.status}）`);
    const db = new S.Database(new Uint8Array(await res.arrayBuffer()));
    // 跟 Streamlit 版啟動時一樣重算搜尋欄位，手動改過的資料也查得到
    const cols = new Set(db.exec(`PRAGMA table_info(${cat.table})`)[0].values.map(r => r[1]));
    const keys = cat.fields.map(f => f.key).filter(k => cols.has(k));
    const pk = cat.fields[0].key;
    const all = db.exec(`SELECT ${keys.join(", ")} FROM ${cat.table}`);
    const rows = all.length ? all[0].values : [];
    if (!cols.has("search_key")) db.run(`ALTER TABLE ${cat.table} ADD COLUMN search_key TEXT NOT NULL DEFAULT ''`);
    db.run("BEGIN");
    const stmt = db.prepare(`UPDATE ${cat.table} SET search_key = ? WHERE ${pk} = ?`);
    for (const r of rows) {
      const obj = Object.fromEntries(keys.map((k, i) => [k, r[i]]));
      stmt.run([makeSearchKey(obj, cat), r[0]]);
    }
    stmt.free(); db.run("COMMIT");
    return (DBS[catId] = { db, cols, total: rows.length });
  })();
  try { return await _loading[catId]; }
  catch (e) { delete _loading[catId]; throw e; }
}
// 整張表（欄名用英文 key），賣上分析用
function fetchAll(entry, cat) {
  if (entry.missing) return [];
  const keys = cat.fields.map(f => f.key);
  const exprs = keys.map(k => (entry.cols.has(k) ? k : `'' AS ${k}`));
  const res = entry.db.exec(`SELECT ${exprs.join(", ")} FROM ${cat.table}`);
  if (!res.length) return [];
  return res[0].values.map(r => Object.fromEntries(keys.map((k, i) => [k, r[i] === null ? "" : String(r[i])])));
}

// ------------------------------------------------------------------ 共用頁首
function renderNav(active) {
  const items = [["index.html", "🔍 商品查詢", "search"], ["sales.html", "📊 賣上分析", "sales"]];
  return `<nav class="nav">` + items.map(([href, label, id]) =>
    `<a href="${href}" class="${id === active ? "on" : ""}">${label}</a>`).join("") + `</nav>`;
}
function safeGet(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
function safeSet(key, v) { try { localStorage.setItem(key, v); } catch (e) {} }
