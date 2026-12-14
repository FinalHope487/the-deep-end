# 測試環境排錯

Windows 上 Playwright 報 `Executable doesn't exist` 且路徑包含 `#!sandbox` 時，先核對使用者的 `ms-playwright` 快取是否已有同版 Chromium。沙箱可能指向另一個空快取。若已安裝，依平台授權在能讀取原快取的環境跑原入口。

重試前確認上次的 8090 已釋放。若仍在監聽，核對測試輸出的 WebServer PID、占用埠的 PID 和 `node tools/serve.mjs 8090` 命令列。只清理本次失敗遺留的程序，避免中斷其他工作。
