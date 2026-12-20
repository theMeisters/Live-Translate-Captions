import "../lib/transcript-model.js";
import { SIMUL_LANGUAGES, SIMUL_POPULAR_LANGUAGES } from "../lib/languages.js";
import { loadSettings, saveSettings } from "../lib/settings.js";

const element = (id) => document.getElementById(id);
const controls = {
  apiKey: element("apiKey"),
  sourceLanguage: element("sourceLanguage"),
  targetLanguage: element("targetLanguage"),
  alternativeModel: element("alternativeModel"),
  showOriginal: element("showOriginal"),
  captionOpacity: element("captionOpacity"),
  compactCaptions: element("compactCaptions"),
  start: element("start"),
  stop: element("stop"),
  clearHistory: element("clearHistory"),
  historyList: element("historyList"),
};
let running = false;
let translationState = null;
let reviewing = null;
let historyRefreshTimer = null;
const {formatTime,statusLabel} = globalThis.LiveCaptionModel;

function setHostRightGutter(px) {
  const safe = Math.min(12, Math.max(0, Math.round(Number(px) || 0)));
  document.documentElement.style.setProperty("--host-rg", `${safe}px`);
}

function syncScrollGutter(el) {
  if (!el) return;
  const cs = getComputedStyle(el);
  const borderX = (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.borderRightWidth) || 0);
  const gutter = Math.max(0, Math.round(el.offsetWidth - el.clientWidth - borderX));
  el.style.setProperty("--scroll-gutter", `${gutter}px`);
}

function syncBodyScrollGutter() {
  const gutter = Math.max(0, Math.round(window.innerWidth - document.documentElement.clientWidth));
  document.documentElement.style.setProperty("--body-scroll-gutter", `${gutter}px`);
}

function bindScrollActivity(el) {
  if (!el) return;
  let timer;
  el.addEventListener("scroll", () => {
    el.classList.add("is-scrolling");
    clearTimeout(timer);
    timer = setTimeout(() => el.classList.remove("is-scrolling"), 800);
  }, { passive: true });
}

{
  const params = new URLSearchParams(location.search);
  if (params.get("drawer") === "1") {
    document.documentElement.dataset.drawer = "1";
    setHostRightGutter(params.get("rg"));
    window.addEventListener("message", (event) => {
      if (event.source !== window.parent) return;
      if (event.data?.type === "drawerMetrics") {
        setHostRightGutter(event.data.rightGutter);
        syncBodyScrollGutter();
      }
    });
  }
}

function fillLanguages() {
  const popular = new Set(SIMUL_POPULAR_LANGUAGES);
  const ordered = [
    ...SIMUL_POPULAR_LANGUAGES.filter((code) => SIMUL_LANGUAGES[code]),
    ...Object.keys(SIMUL_LANGUAGES).filter((code) => !popular.has(code)).sort(),
  ];
  const automatic = document.createElement("option");
  automatic.value = "auto";
  automatic.textContent = "自動偵測（低延遲）";
  controls.sourceLanguage.appendChild(automatic);
  for (const code of ordered) {
    const option = document.createElement("option");
    option.value = code;
    option.textContent = SIMUL_LANGUAGES[code];
    controls.targetLanguage.appendChild(option);
    const sourceOption = option.cloneNode(true);
    controls.sourceLanguage.appendChild(sourceOption);
  }
}

function showError(message = "") {
  element("error").textContent = message;
  element("error").hidden = !message;
}

let consent = false;
const disclosure = element("privacy");
function applyConsent(value, reveal = false) {
  consent = value === true;
  disclosure.hidden = consent || !reveal;
  document.body.classList.toggle("review-consent", !disclosure.hidden);
  element("privacy-choice").textContent = consent ? "撤回同意" : "查看說明";
  render();
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.audioConsentV1) applyConsent(changes.audioConsentV1.newValue);
});
element("agree").onclick = async () => {
  try {
    await chrome.storage.local.set({audioConsentV1:true});
    applyConsent(true);
    showError();
  } catch { showError("無法儲存同意設定，請重試。"); }
};
element("decline").onclick = () => applyConsent(false);
element("privacy-choice").onclick = async () => {
  try {
    if (consent) {
      await chrome.storage.local.remove("audioConsentV1");
      applyConsent(false);
      return;
    }
    applyConsent(false, true);
    disclosure.scrollIntoView({block:"nearest"});
  } catch { showError("無法更新同意設定，請重試。"); }
};

function render() {
  element("status").textContent = statusLabel(translationState,running);
  element("dot").classList.toggle("active", running);
  element("dot").classList.toggle("reconnecting", running && ['connecting','disconnected','error'].includes(translationState?.phase));
  element("dot").classList.toggle("failed", translationState?.phase==='failed');
  controls.start.disabled = running || !consent;
  element("privacy-choice").disabled = running;
  controls.stop.disabled = !running;
}

async function send(type, extra = {}) {
  const response = await chrome.runtime.sendMessage({ target: "sw", type, ...extra });
  if (!response?.ok) throw new Error(response?.error || "操作失敗");
  return response;
}

async function saveForm() {
  const patch = {
    apiKey: controls.apiKey.value.trim(),
    tabSource: controls.sourceLanguage.value,
    tabTarget: controls.targetLanguage.value,
    tabUseAlternativeModel: controls.alternativeModel.checked,
    showOriginal: controls.showOriginal.checked,
    captionOpacity: controls.captionOpacity.checked ? 0.35 : 1,
    compactCaptions: controls.compactCaptions.checked,
    tabEnabled: true,
    tabCaptions: true,
    micEnabled: false,
    soundMuted: true,
  };
  await saveSettings(patch);
  return patch;
}

function formatHistoryDate(timestamp) {
  if (!timestamp) return "";
  return new Date(timestamp).toLocaleString([], {
    month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

function createThumbnail(record) {
  if (!record.thumbnailUrl) {
    const placeholder = document.createElement("div");
    placeholder.className = "history-thumb placeholder";
    placeholder.textContent = "▶";
    return placeholder;
  }
  const image = document.createElement("img");
  image.className = "history-thumb";
  image.src = record.thumbnailUrl;
  image.alt = "";
  image.loading = "lazy";
  image.addEventListener("error", () => {
    const placeholder = document.createElement("div");
    placeholder.className = "history-thumb placeholder";
    placeholder.textContent = "▶";
    image.replaceWith(placeholder);
  }, { once: true });
  return image;
}

async function openReview(record) {
  const settingsPanel=document.querySelector('details.settings');
  reviewing={key:record.key,before:null,entries:[],settingsOpen:settingsPanel.open};
  settingsPanel.open=false;
  controls.historyList.classList.add('is-reviewing');
  controls.historyList.replaceChildren();
  const back=document.createElement('button');back.className='review-back';back.textContent='← 返回影片列表';
  back.addEventListener('click',()=>{settingsPanel.open=reviewing?.settingsOpen ?? false;reviewing=null;loadHistory().catch(error=>showError(error.message))});
  const heading=document.createElement('div');heading.className='review-heading';heading.textContent=record.title || '字幕回放';
  const note=document.createElement('p');note.className='review-note';note.textContent='點時間回到影片。時間為近似值，已預留約 2 秒；舊紀錄與直播可能沒有時間。同一影片回放會先停止翻譯。';
  const more=document.createElement('button');more.className='review-more';more.textContent='載入更早字幕';
  const lines=document.createElement('div');lines.className='review-lines';
  controls.historyList.append(back,heading,note,more,lines);
  const token=reviewing;
  async function page() {
    more.disabled=true;
    try {
      const response=await send('historyRecord',{key:record.key,before:token.before});
      if(reviewing!==token) return;
      token.before=response.before;
      token.entries=[...response.record.entries,...token.entries];
      const fragment=document.createDocumentFragment();
      for(const entry of globalThis.LiveCaptionModel.groupReviewEntries(token.entries)) {
        const row=document.createElement('div');row.className='review-line';
        const time=document.createElement('button');time.className='review-time';
        time.textContent=Number.isFinite(entry.mediaTime)?'約 '+formatTime(entry.mediaTime):'無時間';
        time.disabled=!entry.replayEntryId || !Number.isFinite(entry.mediaTime);
        time.title=time.disabled?'此紀錄沒有可回放的影片秒數':'跳回影片此處';
        const text=document.createElement('div');text.className='review-text';
        row.title=entry.explicit?'同一回合的原文與譯文':'相近時段的原文與譯文，非逐句對齊';
        for(const [labelText,value,className] of [['原文',entry.original,'review-original'],['譯文',entry.translated,'review-translation']]) {
          const section=document.createElement('section');section.className=className;
          const label=document.createElement('small');label.textContent=labelText;
          const body=document.createElement('div');body.textContent=value || '未記錄';body.dir='auto';
          if(!value) body.className='review-missing';
          section.append(label,body);text.appendChild(section);
        }
        row.append(time,text);fragment.appendChild(row);
        time.addEventListener('click',async()=>{
          time.disabled=true;showError();
          try {const result=await send('replay',{key:record.key,entryId:entry.replayEntryId});if(result.paused) showError('已跳到指定時間，請在播放器按播放。')}
          catch(error){showError(error.message)}finally{time.disabled=false}
        });
      }
      const oldHeight=controls.historyList.scrollHeight, oldTop=controls.historyList.scrollTop;
      lines.replaceChildren(fragment);
      controls.historyList.scrollTop=oldTop+(controls.historyList.scrollHeight-oldHeight);
      more.hidden=!response.before;
      syncScrollGutter(controls.historyList);
      syncBodyScrollGutter();
    } catch(error){showError(error.message)}finally{more.disabled=false}
  }
  more.addEventListener('click',page);
  await page();
}

function renderHistory(records = []) {
  controls.historyList.classList.remove("is-reviewing");
  controls.historyList.replaceChildren();
  if (!records.length) {
    const empty = document.createElement("div");
    empty.className = "history-empty";
    empty.textContent = "尚無字幕紀錄";
    controls.historyList.appendChild(empty);
    controls.clearHistory.disabled = true;
    syncScrollGutter(controls.historyList);
    syncBodyScrollGutter();
    return;
  }
  controls.clearHistory.disabled = false;
  const fragment = document.createDocumentFragment();
  for (const record of records) {
    const item = document.createElement("div");
    item.className = "history-item";
    const link = document.createElement(record.url ? "a" : "div");
    link.className = "history-link";
    if (record.url) {
      link.href = record.url;
      link.target = "_blank";
      link.rel = "noreferrer";
    }
    const info = document.createElement("div");
    info.className = "history-info";
    const title = document.createElement("div");
    title.className = "history-title";
    title.textContent = record.title || "未命名影片";
    const meta = document.createElement("div");
    meta.className = "history-meta";
    const count = Number(record.entryCount || record.entries?.length || 0);
    meta.textContent = `${formatHistoryDate(record.updatedAt)} · ${count} 句`;
    info.append(title, meta);
    link.append(createThumbnail(record), info);
    const replayButton=document.createElement('button');
    replayButton.className='history-replay';replayButton.type='button';replayButton.textContent='回放';
    replayButton.disabled=!count;
    replayButton.title=count?'查看字幕並點選時間回放':'尚無字幕紀錄';
    replayButton.addEventListener('click',()=>{showError();openReview(record).catch(error=>showError(error.message))});
    item.append(link,replayButton);
    fragment.appendChild(item);
  }
  controls.historyList.appendChild(fragment);
  syncScrollGutter(controls.historyList);
  syncBodyScrollGutter();
}

async function loadHistory() {
  if(reviewing) return;
  const { records = [] } = await send("listTranscriptHistory");
  if(!reviewing) renderHistory(records);
}

controls.start.addEventListener("click", async () => {
  showError();
  controls.start.disabled = true;
  try {
    await saveForm();
    await send("start");
    running = true;
    const state=await send("getState");translationState=state.translationState;
    await loadHistory();
  } catch (error) {
    showError(error.message);
    running = false;
  }
  render();
});

controls.stop.addEventListener("click", async () => {
  showError();
  controls.stop.disabled = true;
  try {
    await send("stop");
    running = false;
    await loadHistory();
  } catch (error) {
    showError(error.message);
  }
  render();
});

controls.showOriginal.addEventListener("change", async () => {
  const patch = { showOriginal: controls.showOriginal.checked };
  await saveSettings(patch);
  if (running) await send("live", { patch }).catch((error) => showError(error.message));
});

controls.compactCaptions.addEventListener('change',()=>{
  saveSettings({compactCaptions:controls.compactCaptions.checked}).catch(error=>showError(error.message));
});

controls.captionOpacity.addEventListener("change", () => {
  saveSettings({ captionOpacity: controls.captionOpacity.checked ? 0.35 : 1 })
    .catch((error) => showError(error.message));
});

controls.targetLanguage.addEventListener("change", async () => {
  await saveSettings({ tabTarget: controls.targetLanguage.value });
  if (running) showError("輸出語言會在停止並重新開始後生效。");
});

controls.sourceLanguage.addEventListener("change", async () => {
  await saveSettings({ tabSource: controls.sourceLanguage.value });
  if (running) showError("輸入語言會在停止並重新開始後生效。");
});

controls.alternativeModel.addEventListener("change", async () => {
  await saveSettings({ tabUseAlternativeModel: controls.alternativeModel.checked });
  if (running) showError("模型會在停止並重新開始後切換。");
});

controls.apiKey.addEventListener("change", () => saveSettings({ apiKey: controls.apiKey.value.trim() }));

controls.clearHistory.addEventListener("click", async () => {
  showError();
  if (!confirm("確定要清除所有影片字幕歷史紀錄嗎？此操作無法復原。")) return;
  try {
    await send("clearTranscriptHistory");
    reviewing=null;
    renderHistory([]);
  } catch (error) {
    showError(error.message);
  }
});

chrome.runtime.onMessage.addListener((message) => {
  if (message?.target !== "ui") return;
  if (message.type === "state") {
    running = message.running;
    render();
  } else if(message.type==='presentation') {
    translationState=message.translationState;render();
    showError(translationState?.detail || '');
  } else if(message.type==='transcript' || message.type==='turnComplete') {
    if(!historyRefreshTimer) historyRefreshTimer=setTimeout(()=>{historyRefreshTimer=null;loadHistory().catch(error=>showError(error.message))},2000);
  } else if (message.type === "history") {
    loadHistory().catch((error) => showError(error.message));
  } else if (message.type === "error") showError(message.detail);
  else if (message.type === "status" && message.status === "error") showError(message.detail);
});

const shortcut = element("shortcut");
async function refreshShortcut() {
  const commands = await chrome.commands.getAll().catch(() => []);
  const key = commands.find(command => command.name === "_execute_action")?.shortcut;
  shortcut.textContent = key ? key + " · 修改 ↗" : "未設定 · 自訂 ↗";
}
shortcut.addEventListener("click", async () => {
  try {
    await chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
  } catch {
    showError("請在 Chrome 網址列輸入 chrome://extensions/shortcuts 修改快捷鍵。");
  }
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) refreshShortcut();
});
window.addEventListener("focus", refreshShortcut);
refreshShortcut();

async function initialize() {
  fillLanguages();
  bindScrollActivity(controls.historyList);
  bindScrollActivity(document.body);
  syncBodyScrollGutter();
  syncScrollGutter(controls.historyList);
  if (typeof ResizeObserver === "function") {
    new ResizeObserver(() => {
      syncScrollGutter(controls.historyList);
      syncBodyScrollGutter();
    }).observe(controls.historyList);
  }
  window.addEventListener("resize", () => {
    syncScrollGutter(controls.historyList);
    syncBodyScrollGutter();
  }, { passive: true });
  applyConsent((await chrome.storage.local.get("audioConsentV1")).audioConsentV1, true);
  const [settings, state] = await Promise.all([loadSettings(), send("getState")]);
  controls.apiKey.value = settings.apiKey || "";
  controls.sourceLanguage.value = settings.tabSource || "auto";
  controls.alternativeModel.checked = Boolean(settings.tabUseAlternativeModel);
  controls.targetLanguage.value = settings.tabTarget || "zh-Hant";
  controls.showOriginal.checked = Boolean(settings.showOriginal);
  const alpha = settings.captionOpacity;
  controls.captionOpacity.checked = typeof alpha === "number" && Number.isFinite(alpha) && alpha < 1;
  controls.compactCaptions.checked=settings.compactCaptions!==false;
  translationState=state.translationState;
  showError(state.lastError || translationState?.detail || "");
  running = Boolean(state.running);
  render();
  await loadHistory();
}

setInterval(render,1000);

initialize().catch((error) => showError(error.message));
