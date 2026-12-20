# Live Translate Captions

[下載 Chrome 測試版 ZIP / Chrome テスト版をダウンロード](https://github.com/theMeisters/Live-Translate-Captions/releases/latest/download/hachi-archive-captions.zip) · [更新紀錄 / リリース](https://github.com/theMeisters/Live-Translate-Captions/releases) · [隱私 / プライバシー](PRIVACY.md)

[HACHI Archive](https://hachi-archive.pages.dev/) 非官方即時翻譯字幕。適用於電腦版 Chrome 116 以上。這是手動安裝的測試版，未經 Chrome 線上應用程式商店審核，不會自動更新。

## v1.9.17 使用前須知

此版供符合 [Gemini API 條款](https://ai.google.dev/gemini-api/terms) 的成年人進行專業或商業用途評估。請勿用於私人通訊或面向未成年人的服務。請先看[資料處理說明](PRIVACY.md)。首次開啟面板請確認音訊傳送，按「同意傳送音訊」後再手動開始。不同意可選「暫不同意」。停止後可在設定撤回。YouTube 使用深灰字幕底，Archive 深色主題沿用站內灰藍底。

## 第一次安裝

1. 下載上方 ZIP，解壓縮到固定資料夾。載入後請保留這個資料夾。
2. 在 Chrome 網址列輸入 `chrome://extensions/`，開啟右上角「開發人員模式」。
3. 選「載入未封裝項目」，選取直接包含 `manifest.json` 的資料夾。重新整理已開啟的 Archive 分頁。
4. 點 Chrome 工具列的擴充功能圖示，開啟 Live Translate Captions。只在插件設定中填入自己的 [Gemini API Key](https://aistudio.google.com/apikey)，選擇輸出語言。不要把金鑰貼到網站、留言或 GitHub。
5. 在 Archive 播放一首歌，點「啟用翻譯」。結束時點「停止翻譯」。

**重開 Chrome 或換到新分頁時**，請先在要翻譯的分頁按一次快捷鍵（預設 Alt + Shift + L，Mac 為 Option + Shift + L），或點工具列的 Live Translate Captions 圖示。這會開關面板，不會自動翻譯。接著按「開始翻譯」或 Archive 的「啟用翻譯」。尚未授權時只顯示提示，不會跳出分享視窗。

若快捷鍵無效或想換按鍵，請在插件設定中點「開關面板快捷鍵」右側的按鈕，或開啟 `chrome://extensions/shortcuts`，在 Live Translate Captions 下設定「啟用擴充功能」。

Google 會接收翻譯音訊，可能產生 API 費用。請先確認自己的配額與[價格](https://ai.google.dev/gemini-api/docs/pricing)。一般網頁使用點擊或快捷鍵取得的暫時分頁權限，安裝前請閱讀隱私說明。如不接受這些權限，無須安裝也能使用 Archive。

**更新**　下載新版並覆蓋原資料夾，在擴充功能管理頁按重新載入，再重新整理網站。若看不到字幕，先檢查分頁音訊、API 配額及網站存取權。回報問題前請遮住金鑰及私人內容。

## 日本語

[Gemini API 規約](https://ai.google.dev/gemini-api/terms)に従い、18 歳以上の業務利用者向けに評価する版です。個人的な通話や未成年者向けのサービスには使用しないでください。初回はパネル内の説明を読み、音声送信に同意してから翻訳を開始します。停止後、設定から同意を撤回できます。

HACHI Archive 用の非公式リアルタイム翻訳字幕です。PC 版 Chrome 116 以降に対応しています。Chrome ウェブストア未審査のテスト版です。自動更新はありません。

1. 上の ZIP を展開し、フォルダを削除せずに保管します。
2. Chrome で `chrome://extensions/` を開き、右上の「デベロッパー モード」をオンにします。
3. 「パッケージ化されていない拡張機能を読み込む」で `manifest.json` が入ったフォルダを選び、Archive を再読み込みします。
4. ツールバーの Live Translate Captions を開き、ご自身の [Gemini API キー](https://aistudio.google.com/apikey) を拡張機能の設定に入力します。「輸出語言」で翻訳先の言語を選びます。キーをサイトや GitHub に貼り付けないでください。
5. Archive で動画を再生して「啟用翻譯」を押します。終了時に「停止翻譯」を押します。

**Chrome の再起動後や新しいタブを開いたとき**は、翻訳するタブでショートカット（初期設定は Alt + Shift + L、Mac は Option + Shift + L）を押すか、ツールバーの Live Translate Captions アイコンを一度クリックしてください。パネルが開閉します。翻訳は自動では始まりません。「開始翻譯」または Archive の「啟用翻譯」を押してください。許可がない場合はメッセージのみ表示し、共有ウィンドウは開きません。

キーが使えない場合や変更したい場合は、設定の「開關面板快捷鍵」の右側にあるボタン、または `chrome://extensions/shortcuts` から Live Translate Captions のショートカットを設定してください。

通常のページには操作時に一時的にアクセスします。翻訳中の音声は Google に送信されます。[API 料金](https://ai.google.dev/gemini-api/docs/pricing)と利用枠を事前にご確認ください。更新時は元のフォルダに上書きし、拡張機能とサイトを再読み込みしてください。

## Credits

Based on [Interpretab](https://github.com/kazunori279/interpretab), modified for Chrome and HACHI Archive. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
