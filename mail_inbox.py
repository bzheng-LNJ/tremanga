"""
mail_inbox.py — 「信箱附件」資料來源：讀取 Apps Script 從店裡信箱轉存的附件。

流程（做法 B，不把信箱權限放進查詢系統）：
  1. 店裡的 Gmail 帳號裡跑 gmail_to_sheets.gs（Google Apps Script）：
     有指定標籤的信件附件（xlsx／xls／csv）→ 轉成 Google 試算表存進雲端資料夾，
     並在「附件清單」試算表加一列（時間、寄件者、主旨、種類、檔名、試算表 ID、狀態）。
  2. 查詢系統用 Secrets 裡現有的 Google 權杖（只需要試算表權限）讀附件清單，
     列出「待建檔」的附件；選一個 → 跟上傳檔案一樣預覽、發佈。
  3. 發佈成功後，把清單上那一列的狀態改成「已建檔」，下次就不會再列出來。

Secrets：
    [mail_inbox]
    index_url = "附件清單試算表的網址"
"""
import io
import csv

import master_sheet as ms

HEADER = ["收信時間", "寄件者", "主旨", "種類", "檔名", "試算表ID", "狀態", "郵件ID"]
PENDING = "待建檔"


def configured(secrets) -> str | None:
    try:
        url = dict(secrets["mail_inbox"]).get("index_url")
        return url or None
    except Exception:
        return None


def _client(secrets):
    import gspread
    from google.oauth2.credentials import Credentials
    creds = Credentials.from_authorized_user_info(ms._token_info(secrets))
    return gspread.authorize(creds)


def list_pending(secrets, cat_id: str | None = None) -> list[dict]:
    """附件清單裡狀態是「待建檔」的列（可以只看某個商品種類）。每列多帶 row（試算表的列號）。"""
    gc = _client(secrets)
    ws = gc.open_by_url(configured(secrets)).sheet1
    values = ws.get_all_values()
    if not values:
        return []
    head = values[0]
    idx = {h: head.index(h) for h in HEADER if h in head}
    out = []
    for n, row in enumerate(values[1:], start=2):
        rec = {h: (row[i] if i < len(row) else "") for h, i in idx.items()}
        if rec.get("狀態", "").strip() != PENDING:
            continue
        if cat_id and rec.get("種類", "").strip() not in ("", cat_id):
            continue
        rec["row"] = n
        out.append(rec)
    return out


def _cell(v) -> str:
    if v is None:
        return ""
    if isinstance(v, float) and v.is_integer():
        return str(int(v))            # 9786264552929.0 → 9786264552929
    return str(v)


def fetch_csv(secrets, sheet_id: str) -> bytes:
    """把轉存的試算表第一個分頁讀成 CSV（UTF-8），交給原本的匯入流程。
    用未格式化的值讀，條碼才不會變成 9.79E+12。"""
    gc = _client(secrets)
    ws = gc.open_by_key(sheet_id).sheet1
    rows = ws.get_values(value_render_option="UNFORMATTED_VALUE")
    buf = io.StringIO()
    w = csv.writer(buf)
    for r in rows:
        w.writerow([_cell(v) for v in r])
    return buf.getvalue().encode("utf-8-sig")


def _set_status(secrets, row: int, text: str) -> None:
    gc = _client(secrets)
    ws = gc.open_by_url(configured(secrets)).sheet1
    head = ws.row_values(1)
    col = head.index("狀態") + 1
    ws.update_cell(row, col, text)


def mark_done(secrets, row: int, note: str) -> None:
    _set_status(secrets, row, f"已建檔 {note}")


def mark_skipped(secrets, row: int, note: str) -> None:
    """誤丟進清單、不需要建檔的附件：狀態改成「略過」，之後不再列出（想恢復就在清單上改回「待建檔」）。"""
    _set_status(secrets, row, f"略過 {note}")


def label(rec: dict) -> str:
    return f"{rec.get('收信時間', '')[:16]}｜{rec.get('寄件者', '')[:20]}｜{rec.get('主旨', '')[:30]}｜{rec.get('檔名', '')}"
