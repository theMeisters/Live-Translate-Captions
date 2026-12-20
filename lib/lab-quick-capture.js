// Only Chrome's explicit extension invocation can grant tab capture.
export async function captureAuthorizedLabTab(tabId, {wait = ms => new Promise(resolve => setTimeout(resolve, ms))} = {}) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const id = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
      if (!id) throw Error('Empty capture stream ID');
      return id;
    } catch (error) {
      const message = String(error?.message || error);
      if (/not been invoked|activeTab|permission|not allowed|not invoked/i.test(message)) {
        const commands = await chrome.commands.getAll().catch(() => []);
        const key = commands.find(c => c.name === '_execute_action')?.shortcut;
        const action = key ? '按 ' + key + ' 或點工具列的插件圖示' : '點工具列的 Live Translate Captions 圖示';
        throw Error('請在這個分頁' + action + '，再啟用翻譯。');
      }
      if (attempt || /active stream|already captur/i.test(message) ||
          !/not active|not ready|pending|temporar|internal error|could not be captured/i.test(message)) {
        throw Error('無法擷取分頁音訊。請確認影片正在播放，且沒有其他程式正在擷取這個分頁。');
      }
      await wait(150);
    }
  }
}
