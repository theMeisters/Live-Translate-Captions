# Live Translate Captions

![Live Translate Captions](https://raw.githubusercontent.com/theMeisters/Live-Translate-Captions/main/docs/promo-1400.png)

[下載最新版 ZIP / ダウンロード](https://github.com/theMeisters/Live-Translate-Captions/releases/latest/download/hachi-archive-captions.zip) · [更新紀錄 / リリース](https://github.com/theMeisters/Live-Translate-Captions/releases) · [隱私權 / プライバシー](PRIVACY.md)

電腦版 Chrome 116+ 即時翻譯字幕，支援雙語顯示、歷史回放與 [HACHI Archive](https://hachi-archive.pages.dev/) 播放器整合。非官方工具，需自備 [Gemini API 金鑰](https://aistudio.google.com/apikey)。

## 安裝與使用

1. 下載上方 ZIP，解壓縮到固定資料夾。安裝後請保留資料夾。
2. 開啟 `chrome://extensions/`，打開「開發人員模式」，按「載入未封裝項目」，選取含有 manifest.json 的資料夾。
3. 重新整理影片頁，按 **Alt + Shift + L**（Mac 用 Option）或點工具列圖示。閱讀提醒後選「同意並繼續」，在設定填入金鑰並選擇語言。
4. 播放影片，按「開始翻譯」或 Archive 的「啟用翻譯」。關閉面板仍會繼續翻譯，請按「停止翻譯」結束。

重開 Chrome 或換分頁後，先在該分頁按快捷鍵或點圖示一次。可在 `chrome://extensions/shortcuts` 改鍵。停止後可在設定的「音訊傳送」撤回同意。

**更新**　GitHub 版不會自動更新。將新版解壓至原資料夾，在擴充功能管理頁按重新載入，並重新整理影片頁。請勿將金鑰貼到網站或公開問題回報。

**使用限制**　分頁音訊會傳送至 Google，可能產生費用或被人工審閱。限符合 [Gemini API 條款](https://ai.google.dev/gemini-api/terms) 的成年專業或商業用途，勿用於私人通訊或未成年人可能使用的服務。

## 日本語

PC 版 Chrome 116 以降向けの非公式字幕翻訳ツールです。操作パネルは繁体字中国語です。

1. ZIP を展開してフォルダを保管します。`chrome://extensions/` でデベロッパー モードを有効にし、「パッケージ化されていない拡張機能を読み込む」で manifest.json があるフォルダを選択します。
2. 動画ページを再読み込みし、Alt + Shift + L（Mac は Option）またはツールバーのアイコンで開きます。初回は説明を読んで「同意並繼續」を押し、ご自身の Gemini API キーと翻訳先を設定します。
3. 「開始翻譯」で開始し、「停止翻譯」で終了します。パネルを閉じても翻訳は続きます。再起動後や別のタブでは、先にショートカットかアイコンを使ってください。
4. 更新時は同じフォルダに上書きし、拡張機能と動画ページを再読み込みしてください。

タブの音声は Google に送信され、料金や人による確認が発生する場合があります。[Gemini API 規約](https://ai.google.dev/gemini-api/terms) に従い、成人の業務利用に限定してください。私的な通信や未成年者が利用する可能性のあるサービスには使用しないでください。

## Build & credits

Run `python build-release.py` with Python 3.10+ and Node.js 22+ to generate the ZIP and SHA256SUMS.txt in the sibling releases folder.

Based on [Interpretab](https://github.com/kazunori279/interpretab). See [LICENSE](LICENSE) and [NOTICE](NOTICE).
