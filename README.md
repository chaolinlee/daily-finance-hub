# FinPulse 每日財經情報站

一個零外部相依（Zero-Dependency Node.js）的即時每日財經資料抓取與智慧匯總 Web App，支援 **GitHub Pages 自動排程部署** 與 **本機動態伺服器** 雙模式運作。

- **線上網站（GitHub Pages）**：https://chaolinlee.github.io/daily-finance-hub/
- **最新每日 Markdown 晨報**：[reports/LATEST.md](./reports/LATEST.md)

## 自動排程更新時間（台灣時間 UTC+8）

透過 GitHub Actions ([daily-update.yml](./.github/workflows/daily-update.yml)) 每日自動執行三次資料抓取、匯總報告存檔與線上網站部署：

| 時段 | 台灣時間 (UTC+8) | UTC Cron | 用途 |
| --- | --- | --- | --- |
| 早上 | `08:30` | `30 0 * * *` | 美股收盤匯總 & 台股開盤前晨報 |
| 中午 | `13:30` | `30 5 * * *` | 台股收盤動向 & 盤中財經焦點午報 |
| 晚上 | `22:00` | `0 14 * * *` | 歐美盤勢、總經數據與晚間財經匯總 |

> 亦可隨時前往 GitHub 儲存庫的 **Actions → Daily Finance Update & Deploy Pages → Run workflow** 手動立即觸發更新。

## 主要功能

1. **即時市場行情抓取**：抓取台股、美股、匯率、美債殖利率、VIX、黃金、原油與加密貨幣報價與 1 年期歷史走勢（互動圖表支援 5D / 1M / 3M / 6M / 1Y）。
2. **多來源財經新聞聚合**：內建 RSS/Atom 解析器，自動去重、主題分類、中英文多空情緒標記、標的關聯與關鍵字搜尋。
3. **每日財經匯總工作室**：自動計算綜合市場情緒指數（0–100）、歸納核心重點、強弱勢排行與分類新聞焦點，並自動輸出 Markdown 日報存檔至 `reports/` 與 `data/briefings/`。
4. **個人化與自訂設定**：支援深色/淺色主題、紅漲綠跌/綠漲紅跌切換；編輯 `src/config.js` 即可調整永久追蹤標的與 RSS 來源。

## 本機執行

```bash
# 啟動本機即時動態伺服器 (http://127.0.0.1:3456)
npm start

# 執行靜態網站與每日報告建置
npm run build:static

# 執行單元測試
npm test
```
