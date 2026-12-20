# Live Translate Captions · HACHI Archive

[下載 Chrome 測試版 ZIP / Chrome テスト版をダウンロード](https://github.com/theMeisters/hachi-archive-captions/releases/latest/download/hachi-archive-captions.zip) · [更新紀錄 / リリース](https://github.com/theMeisters/hachi-archive-captions/releases) · [隱私 / プライバシー](PRIVACY.md)

[HACHI Archive](https://hachi-archive.pages.dev/) 非官方即時翻譯字幕。適用於電腦版 Chrome 116 以上。這是手動安裝的測試版，未經 Chrome 線上應用程式商店審核，不會自動更新。

## 第一次安裝

1. 下載上方 ZIP，解壓縮到固定資料夾。載入後請保留這個資料夾。
2. 在 Chrome 網址列輸入 `chrome://extensions/`，開啟右上角「開發人員模式」。
3. 選「載入未封裝項目」，選取直接包含 `manifest.json` 的資料夾。重新整理已開啟的 Archive 分頁。
4. 點 Chrome 工具列的擴充功能圖示，開啟 Live Translate Captions。只在插件設定中填入自己的 [Gemini API Key](https://aistudio.google.com/apikey)，選擇輸出語言。不要把金鑰貼到網站、留言或 GitHub。
5. 在 Archive 播放一首歌，點「啟用翻譯」。若 Chrome 詢問分享來源，選正在播放的分頁並分享分頁音訊。結束時點「停止翻譯」。

Google 會接收翻譯音訊，可能產生 API 費用。請先確認自己的配額與[價格](https://ai.google.dev/gemini-api/docs/pricing)。插件要求所有網站的存取權限，安裝前請閱讀隱私說明。如不接受這些權限，無須安裝也能使用 Archive。

**更新**　下載新版並覆蓋原資料夾，在擴充功能管理頁按重新載入，再重新整理網站。若看不到字幕，先檢查分頁音訊、API 配額及網站存取權。回報問題前請遮住金鑰及私人內容。

## 日本語

HACHI Archive 用の非公式リアルタイム翻訳字幕です。PC 版 Chrome 116 以降に対応しています。Chrome ウェブストア未審査のテスト版です。自動更新はありません。

1. 上の ZIP を展開し、フォルダを削除せずに保管します。
2. Chrome で `chrome://extensions/` を開き、右上の「デベロッパー モード」をオンにします。
3. 「パッケージ化されていない拡張機能を読み込む」で `manifest.json` が入ったフォルダを選び、Archive を再読み込みします。
4. ツールバーの Live Translate Captions を開き、ご自身の [Gemini API キー](https://aistudio.google.com/apikey) を拡張機能の設定に入力します。「輸出語言」で翻訳先の言語を選びます。キーをサイトや GitHub に貼り付けないでください。
5. Archive で動画を再生して「啟用翻譯」を押します。共有を求められたら再生中のタブとタブ音声を選び、終了時に「停止翻譯」を押します。

全サイトへのアクセス権限が必要です。翻訳中の音声は Google に送信されます。[API 料金](https://ai.google.dev/gemini-api/docs/pricing)と利用枠を事前にご確認ください。更新時は元のフォルダに上書きし、拡張機能とサイトを再読み込みしてください。

## Credits

Based on [Interpretab](https://github.com/kazunori279/interpretab), modified for Chrome and HACHI Archive. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
