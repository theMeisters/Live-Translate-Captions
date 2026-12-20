import { ARCHIVE_ORIGINS, ARCHIVE_HOSTS, isArchiveOrigin, isArchiveHost } from './lib/archive-hosts.js';
import {mediaSegment, acceptsMediaPayload} from './lib/media-boundary.js';
/**
 * Switchboard. Owns no audio and no socket.
 *
 * An MV3 service worker is torn down after ~30s idle and restarted on the next
 * event, so nothing here may hold state in a module variable across events —
 * `chrome.storage.session` is the only memory it has. Everything with a
 * lifetime (streams, AudioContexts, WebSockets) lives in the offscreen
 * document instead, whose lifetime is independent of this one.
 *
 * What this file does own is the two things only a service worker can do:
 * minting a tab-capture stream id, and creating the offscreen document.
 */

import { captureAuthorizedLabTab } from './lib/lab-quick-capture.js';
import { closeLabTranslation } from './lib/lab-player-close.js';
import { callMicOn, loadSettings, requireApiKey } from "./lib/settings.js";
import { ensureGlossary } from "./lib/glossary.js";
import { preflight } from "./lib/preflight.js";
import { clearCached, ensureConfig, isBlocked } from "./lib/remote-config.js";
import { t } from "./lib/i18n.js";
import "./lib/transcript-model.js";

const OFFSCREEN_URL = "offscreen.html";

/**
 * The glyph each direction puts in front of the translating tab's title.
 *
 * A speech balloon for the tab being interpreted, a red dot for the microphone
 * being recorded — the two say different things, and a run with both says both.
 * `content/tab-marker.js` carries the same pair in the pattern it strips them
 * with; `tests/tab-marker.test.js` keeps the two in step.
 */
const TAB_MARKS = { tab: "💬", mic: "🔴" };
let historyWriteQueue = Promise.resolve();

/**
 * The panel belongs to the tab it was opened on, not to the window.
 *
 * Chrome's default is the other one: a side panel with a `default_path` is
 * offered on every tab and, once opened, stays open across tab switches — so
 * the controls for a translation of *this* tab follow the user onto their mail
 * and their calendar. Disabling the global default and enabling the panel per
 * tab in the click handler below turns it into what it is: a thing attached to
 * a page. The toolbar icon still summons it anywhere, which is what keeps Stop
 * reachable from a tab that was never translating.
 *
 * Run at module scope, so it is re-applied on every wake of this worker rather
 * than trusted to survive in whatever Chrome persists. It is idempotent, and a
 * per-tab enable set by an earlier click wins over it.
 */

/**
 * Open Options once, the first time this extension is installed.
 *
 * Opening a tab on install is mildly rude, and it is the standard move for a
 * reason: it is the one moment a new user is certainly looking, and Interpretab
 * can do nothing whatsoever until an API key has been typed into that page.
 * Before this there was no first run at all — installing opened nothing and
 * said nothing, and whatever a new user learned they learned from whichever
 * surface they happened to click.
 *
 * On `install` only. An update is not a first run, and a browser that has just
 * restored twenty tabs after an auto-update does not need a twenty-first.
 */
// The action click grants `activeTab` on the current tab. The page drawer is
// injected into that tab and keeps this id for its later Start request.
async function openPageDrawer(tab) {
  const tabId = tab.id;
  await chrome.storage.session.set({ invokedTabId: tabId });
  let origin = "";
  try {
    origin = tab.url ? new URL(tab.url).origin : "";
  } catch {}
  if (origin && ARCHIVE_ORIGINS.includes(origin)) {
    await chrome.scripting.executeScript({ target: { tabId }, files: ["content/archive-hosts.js", "content/lab-launcher.js"] });
  }
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["content/drawer.js"],
  });
  await remarkTab(tabId);
  await adoptCaptionTab(tabId);
}

chrome.action.onClicked.addListener((tab) => {
  if (tab?.id == null) return;
  openPageDrawer(tab).catch((error) => console.error("Could not open page drawer:", error));
});

// YouTube changes videos without reloading the document. Observe the tab URL
// so the new video is visible in history before its first subtitle arrives.
function blockedMediaPage(selectedUrl) {
  return !selectedUrl || !["http:", "https:"].includes(selectedUrl.protocol) ||
      /(^|[.])(meet[.]google[.]com|mail[.]google[.]com|teams[.]microsoft[.]com|teams[.]live[.]com|zoom[.]us|discord[.]com|web[.]whatsapp[.]com|messenger[.]com|web[.]telegram[.]org)$/i.test(selectedUrl.hostname);
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if(changeInfo.status==='complete') chrome.storage.session.get('mediaTrackingTabId').then(({mediaTrackingTabId})=>{
    if(tabId===mediaTrackingTabId) return chrome.scripting.executeScript({target:{tabId},files:['content/archive-hosts.js','content/media-clock.js']});
  }).catch(()=>{});
  if (!changeInfo.url) return;
  createHistoryForNavigatedRun(tabId, changeInfo.url).catch((error) => {
    console.warn("Could not create history for the navigated video:", error);
  });
});

async function createHistoryForNavigatedRun(tabId, url) {
  const { running, runTabId } = await chrome.storage.session.get(["running", "runTabId"]);
  if (!running || runTabId !== tabId) return;
  const { translationOrigin } = await chrome.storage.session.get("translationOrigin");
  const next = safeUrl(url);
  if (blockedMediaPage(next) || next.origin !== translationOrigin) return stop();

  historyWriteQueue = historyWriteQueue
    .catch(() => {})
    .then(() => ensureTranscriptHistorySegment(tabId));
  await historyWriteQueue;
  chrome.runtime.sendMessage({ target: "ui", type: "history" }).catch(() => {});
}

/**
 * Move a running session's subtitles onto the tab just clicked.
 *
 * Subtitles that had nowhere to go — started from a new tab, or from a page that
 * has since navigated — used to need a Stop and a Start to come back, which is a
 * reconnect and a gap in the translation to fix something that is only drawing.
 * The click that grants `activeTab` is the whole of what was missing, so it is
 * also the whole of the fix: from the user's side, click the icon on the page
 * they want subtitles on and they appear there.
 *
 * A click is not always a request to move them, though — the icon is also how
 * the side panel is reopened. So subtitles that are working stay where they are
 * unless the clicked tab can actually take them, and a refusal is swallowed
 * rather than replacing "they are on that page over there" with a failure.
 */
async function adoptCaptionTab(tabId) {
  const { running, captionTabId, captionStatus } = await chrome.storage.session.get([
    "running",
    "captionTabId",
    "captionStatus",
  ]);
  if (!running || !wantsCaptions(await loadSettings(), await runIntoCall())) return;
  const working = captionStatus === "ok";
  if (working && tabId === captionTabId) return;
  if (!(await injectCaptions(tabId, !working))) return;
  // Whatever was on the old page stops there rather than sitting in the corner
  // of it for the rest of the session, frozen on the last line it received.
  if (captionTabId != null && captionTabId !== tabId) {
    await chrome.tabs
      .sendMessage(captionTabId, { target: "captions", type: "teardown" })
      .catch(() => {});
  }
  await chrome.storage.session.set({ captionTabId: tabId });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.target !== "sw") return false;
  handle(msg, sender)
    .then((result) => sendResponse({ ok: true, ...result }))
    .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
  return true; // keep the channel open for the async reply
});

let labStartBusy=false;
const labStartEpoch=new Map();
const latestArchiveSelection=new Map();
function requireLabSender(sender) {
  if(sender.frameId!==0 || !sender.tab || !ARCHIVE_ORIGINS.includes(new URL(sender.tab.url).origin)) throw Error('網站來源不符');
}
async function handle(msg, sender) {
  switch (msg.type) {
    case 'labStart':
      requireLabSender(sender);
      if(labStartBusy)throw Error('正在啟動翻譯，請稍候。');
      labStartBusy=true;
      const epoch=(labStartEpoch.get(sender.tab.id)||0)+1;labStartEpoch.set(sender.tab.id,epoch);
      try{return await start(sender.tab.id,true,()=>labStartEpoch.get(sender.tab.id)===epoch);}finally{labStartBusy=false;}
    case 'labVideoSwitch':requireLabSender(sender);return switchArchiveMedia(sender.tab.id,msg.id,msg.title);
    case 'labPlayerClosed': {
      requireLabSender(sender);
      return closeLabTranslation(sender.tab.id,{
        invalidate:id=>{const epoch=(labStartEpoch.get(id)||0)+1;labStartEpoch.set(id,epoch);return epoch;},
        isCurrent:(id,epoch)=>labStartEpoch.get(id)===epoch,
        getOwner:async()=>(await chrome.storage.session.get('runTabId')).runTabId,
        stop,
      });
    }
    case 'labStop': {
      requireLabSender(sender);
      const {runTabId}=await chrome.storage.session.get('runTabId');
      if(runTabId!==sender.tab.id)throw Error('目前翻譯屬於另一個分頁。');
      await stop();return {};
    }
    case 'labSettings':requireLabSender(sender);await openPageDrawer(sender.tab);return {};
    case 'labState': {
      requireLabSender(sender);
      const {running,runTabId}=await chrome.storage.session.get(['running','runTabId']);
      return {running:!!running&&runTabId===sender.tab.id};
    }
    case "start":
      // The panel names its own tab rather than letting this worker guess.
      // `invokedTabId` is the last tab the icon was clicked on, which is not
      // the same thing: switching between two tabs that both have a panel
      // rebuilds the panel without a click, and Start would then capture the
      // other one.
      return start(msg.tabId ?? sender?.tab?.id ?? null);
    case "stop":
      return stop();
    case "getState":
      return getState();
    case "caption":
      if(!acceptsMediaPayload(msg.payload,(await chrome.storage.session.get("archiveMediaContext")).archiveMediaContext))return {};
      // Relayed from the offscreen document, which has no tab of its own.
      await sendToCaptions(msg.payload);
      return {};
    case "recordCaption":
      historyWriteQueue = historyWriteQueue.catch(() => {}).then(() => recordCaption(msg.payload));
      try { await historyWriteQueue; }
      catch(error) {
        chrome.runtime.sendMessage({target:'ui',type:'error',detail:'字幕紀錄儲存失敗：'+String(error.message || error)}).catch(()=>{});
        throw error;
      }
      return {};
    case "getTranscript":
      return getTranscript(msg.tabId ?? sender?.tab?.id ?? null, msg.limit);
    case "historyRecord":
      return historyRecord(msg.key, msg.before);
    case "replay":
      return replayCaption(msg.key, msg.entryId);
    case "mediaClock":
      return acceptMediaClock(msg.clock, sender);
    case "presentation":
      return recordPresentation(msg.payload);
    case "listTranscriptHistory":
      return listTranscriptHistory();
    case "clearTranscriptHistory":
      await clearTranscriptHistory();
      return {};
    case "voice":
      // Same relay, for the translated microphone (#9).
      await sendToCall(msg.pcm);
      return {};
    case "micShim":
      // The prototype's only instrumentation. See `content/mic-bridge.js` for
      // why a report that nothing acts on is still worth carrying.
      console.info("Translated microphone:", msg.state, msg.detail || "");
      return {};
    case "failed":
      // A session loop gave up (#13). The offscreen document has already told
      // the panel why; kept here as well because the panel it told may have
      // been on another tab and destroyed, and a run that ends by itself with
      // no reason on screen is the failure this was raised about.
      await chrome.storage.session.set({ lastError: msg.detail || "" });
      return stop();
    case "live":
      // Relayed to the offscreen document, which cannot read storage for
      // itself — see `applyLive` there.
      if (await hasOffscreen()) await toOffscreen({ type: "live", patch: msg.patch });
      return {};
    case "config": {
      // Asked by the panel when it opens, so the banner is right and the cache
      // is warm before Start; and by a session loop that has run out of model
      // names, with `force`, which is the one caller that cannot wait for a TTL.
      const config = await currentConfig({ force: !!msg.force });
      return { config, blocked: isBlocked(config, version()) };
    }
    default:
      throw new Error(t("errUnknownMessage", [msg.type]));
  }
}

function safeUrl(value) {
  if (!value) return null;
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function labVideoId(url) {
  if (!url || !isArchiveHost(url.hostname)) return '';
  const id = new URLSearchParams(url.hash.slice(1)).get('watch') || '';
  return /^[\w-]{11}$/.test(id) ? id : '';
}

function transcriptKey(urlString) {
  try {
    const url = new URL(urlString);
    const labId = labVideoId(url);
    if (labId) return 'youtube:' + labId;
    if (url.hostname.endsWith("youtube.com")) {
      const videoId = url.searchParams.get("v");
      if (videoId) return `youtube:${videoId}`;
      const match = url.pathname.match(/^\/(?:live|shorts)\/([^/?]+)/);
      if (match) return `youtube:${match[1]}`;
    }
    if (url.hostname === "youtu.be") return `youtube:${url.pathname.slice(1).split("/")[0]}`;
    url.hash = "";
    return `url:${url.origin}${url.pathname}${url.search}`;
  } catch {
    return `url:${urlString || "unknown"}`;
  }
}

async function appendTranscript(segment, side, text, metadata = {}) {
  const cleaned = String(text || "").trim();
  if (!cleaned) return;
  const { captionHistory = {} } = await chrome.storage.local.get("captionHistory");
  const previous = captionHistory[segment.key] || {
    url: segment.url,
    title: segment.title,
    thumbnailUrl: segment.thumbnailUrl,
    updatedAt: Date.now(),
    entries: [],
  };
  const nextEntry={...metadata,at:metadata.at || Date.now(),side,text:cleaned};
  const entries=[...(previous.entries || [])];
  const existing=metadata.id?entries.findIndex(entry=>entry.id===metadata.id):-1;
  if(existing>=0) entries[existing]=nextEntry;else entries.push(nextEntry);
  if(entries.length>2000) entries.splice(0,entries.length-2000);
  const nextHistory = {
    ...captionHistory,
    [segment.key]: {
      ...previous,
      url: segment.url,
      title: segment.title,
      thumbnailUrl: segment.thumbnailUrl,
      updatedAt: Date.now(),
      entries,
    },
  };
  const orderedKeys = Object.keys(nextHistory).sort(
    (a, b) => nextHistory[b].updatedAt - nextHistory[a].updatedAt
  );
  for (const oldKey of orderedKeys.slice(50)) delete nextHistory[oldKey];
  // Leave room for settings and API config under Chrome local storage quota.
  const budget=7*1024*1024;
  for(const oldKey of [...orderedKeys].reverse()) {
    if(JSON.stringify(nextHistory).length*2<=budget) break;
    if(oldKey!==segment.key) delete nextHistory[oldKey];
  }
  while(nextHistory[segment.key].entries.length>1 && JSON.stringify(nextHistory).length*2>budget) {
    nextHistory[segment.key].entries.splice(0,Math.min(100,nextHistory[segment.key].entries.length-1));
  }
  await chrome.storage.local.set({ captionHistory: nextHistory });
}

async function ensureTranscriptHistorySegment(tabId) {
  const segment = await currentSegment(tabId);
  const { captionHistory = {} } = await chrome.storage.local.get("captionHistory");
  if (captionHistory[segment.key]) return;

  await chrome.storage.local.set({
    captionHistory: {
      ...captionHistory,
      [segment.key]: {
        url: segment.url,
        title: segment.title,
        thumbnailUrl: segment.thumbnailUrl,
        updatedAt: Date.now(),
        entries: [],
      },
    },
  });
}

async function currentSegment(tabId) {
  const tab = tabId == null ? null : await chrome.tabs.get(tabId).catch(() => null);
  const pageUrl = tab?.url || '';
  const labId = labVideoId(safeUrl(pageUrl));
  const {mediaClock,mediaTrackingTabId} = await chrome.storage.session.get(['mediaClock','mediaTrackingTabId']);
  const fresh = labId && tabId === mediaTrackingTabId && mediaClock && Date.now()-mediaClock.at<4000 && transcriptKey(mediaClock.url)==='youtube:'+labId;
  const url = labId ? 'https://www.youtube.com/watch?v='+labId : pageUrl;
  const key = transcriptKey(url);
  const youtubeId = key.startsWith("youtube:") ? key.slice("youtube:".length) : "";
  return {
    key,
    url,
    title: fresh ? mediaClock.title || tab?.title : tab?.title || "Untitled video",
    thumbnailUrl: youtubeId ? `https://i.ytimg.com/vi/${youtubeId}/mqdefault.jpg` : "",
  };
}

async function recordCaption(payload) {
  if (!payload || payload.direction !== "tab") return;
  const { runTabId } = await chrome.storage.session.get("runTabId");
  if (runTabId == null) return;
  const context=(await chrome.storage.session.get("archiveMediaContext")).archiveMediaContext;
  if(!acceptsMediaPayload(payload,context))return;
  const segment = mediaSegment(payload.mediaContext ? {...payload.mediaContext,title:context?.title||payload.mediaContext.title} : null) || await currentSegment(runTabId);
  const draftId = payload.id ? `${segment.key}:${payload.id}` : `${segment.key}:${payload.side || "turn"}`;
  const { transcriptDrafts = {} } = await chrome.storage.session.get("transcriptDrafts");
  const drafts = { ...transcriptDrafts };

  if (payload.type === "transcript") {
    const existing = drafts[draftId];
    const { mediaClock } = await chrome.storage.session.get('mediaClock');
    const clockOK = mediaClock && transcriptKey(mediaClock.url)===segment.key && Date.now()-mediaClock.at<4000 && !mediaClock.live;
    const mediaTime = existing ? existing.mediaTime : (clockOK ? Math.max(0,mediaClock.currentTime + (mediaClock.paused?0:(Date.now()-mediaClock.at)/1000*mediaClock.rate) - 2) : null);
    drafts[draftId] = {
      id: existing?.id || payload.id || crypto.randomUUID(),
      groupId: payload.groupId ? `${mediaClock?.epoch || "unknown"}:${payload.groupId}` : null,
      mediaTime,
      mediaEpoch: existing?.mediaEpoch || mediaClock?.epoch || null,
      mediaGeneration: payload.mediaContext?.token || null,
      segment,
      side: payload.side,
      text: payload.text,
      at: drafts[draftId]?.at || Date.now(),
    };
    if (payload.finished) {
      await appendTranscript(segment, payload.side, payload.text, transcriptMetadata(drafts[draftId]));
      delete drafts[draftId];
    }
  } else if (payload.type === "turnComplete") {
    for (const [key, draft] of Object.entries(drafts)) {
      if (!key.startsWith(`${segment.key}:`)) continue;
      await appendTranscript(draft.segment, draft.side, draft.text, transcriptMetadata(draft));
      delete drafts[key];
    }
  }
  await chrome.storage.session.set({ transcriptDrafts: drafts });
}

async function getTranscript(tabId, requestedLimit = 160) {
  await historyWriteQueue.catch(() => {});
  const segment = await currentSegment(tabId);
  const context=(await chrome.storage.session.get("archiveMediaContext")).archiveMediaContext;
  const [{ captionHistory = {} }, { transcriptDrafts = {} }] = await Promise.all([
    chrome.storage.local.get("captionHistory"),
    chrome.storage.session.get("transcriptDrafts"),
  ]);
  const stored = captionHistory[segment.key] || null;
  const drafts = Object.values(transcriptDrafts)
    .filter((draft) => draft?.segment?.key === segment.key && String(draft.text || "").trim())
    .map((draft) => ({ ...transcriptMetadata(draft), side: draft.side, text: draft.text, draft: true }));
  if (!stored && !drafts.length) return { segment, record: null };
  return {
    segment,
    record: {
      ...(stored || segment),
      entries: [...(stored?.entries || []), ...drafts].filter(entry=>!context||(segment.key==="youtube:"+context.id&&entry.mediaGeneration===context.token)).sort((a, b) => a.at - b.at).slice(-Math.max(6,Math.min(160,Number(requestedLimit)||160))),
    },
  };
}

async function listTranscriptHistory() {
  await historyWriteQueue.catch(() => {});
  const [{ captionHistory = {} }, { transcriptDrafts = {} }] = await Promise.all([
    chrome.storage.local.get("captionHistory"),
    chrome.storage.session.get("transcriptDrafts"),
  ]);
  const combined = { ...captionHistory };
  for (const draft of Object.values(transcriptDrafts)) {
    if (!draft?.segment?.key) continue;
    const previous = combined[draft.segment.key] || { ...draft.segment, entries: [] };
    combined[draft.segment.key] = {
      ...previous,
      ...draft.segment,
      updatedAt: Math.max(previous.updatedAt || 0, draft.at || Date.now()),
    };
  }
  const records = Object.entries(combined)
    .map(([key, record]) => { const {entries,...meta}=record; return {key,...meta,entryCount:entries?.length || 0}; })
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  return { records };
}

async function clearTranscriptHistory() {
  await historyWriteQueue.catch(() => {});
  await Promise.all([
    chrome.storage.local.remove("captionHistory"),
    chrome.storage.session.remove("transcriptDrafts"),
  ]);
}

/**
 * Everything the side panel cannot remember for itself.
 *
 * Now that the panel is scoped to one tab, its document is destroyed on every
 * tab switch and rebuilt on the way back — several times in a session that used
 * to build it once. So the transcript and the subtitle note cannot only be
 * broadcast, they have to be fetchable: the transcript from the offscreen
 * document, which lives for the whole run, and the note from session storage,
 * where it is already kept for deduplication.
 */
async function getState() {
  const {
    running = false,
    capturedTabId = null,
    captionStatus = null,
    lastError = null,
    runTabId = null,
    runTabTitle = "",
  } = await chrome.storage.session.get([
    "running",
    "capturedTabId",
    "captionStatus",
    "lastError",
    "runTabId",
    "runTabTitle",
  ]);
  let lines = [];
  let usage = null;
  if (running && (await hasOffscreen())) {
    const reply = await toOffscreen({ type: "history" }).catch(() => null);
    lines = reply?.lines || [];
    // The usage tally is broadcast as it changes, so a panel rebuilt between
    // two of those broadcasts would otherwise show nothing until the next one.
    usage = reply?.usage || null;
  }
  const { translationState = null } = await chrome.storage.session.get("translationState");
  return {
    translationState,
    running,
    capturedTabId,
    captionStatus,
    lastError,
    // Which tab the run belongs to, so a panel can tell whether it is looking
    // at its own run or at somebody else's — see `render` in the panel.
    runTabId,
    runTabTitle,
    lines,
    usage,
  };
}

/**
 * The tab a run is about to be attached to.
 *
 * The panel's own tab first, because that is the tab the user is looking at
 * while pressing Start. `invokedTabId` behind it for the callers that have no
 * panel to ask, and the active tab behind that — which will simply fail the
 * activeTab check with a clear message if it was never clicked.
 */
async function targetTab(preferredId = null) {
  if (preferredId != null) return chrome.tabs.get(preferredId);
  const { invokedTabId } = await chrome.storage.session.get("invokedTabId");
  for (const id of [invokedTabId]) {
    if (id == null) continue;
    try {
      return await chrome.tabs.get(id);
    } catch {
      // Closed since; try the next one.
    }
  }
  const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!active) throw new Error(t("errNoTab"));
  return active;
}

/**
 * There is one engine, so there is one run, and it belongs to one tab.
 *
 * Starting from a second tab used to take the run over in silence: the
 * offscreen document stops and restarts itself, and the first tab was left with
 * subtitles that had stopped arriving, a mark in its title that meant nothing,
 * and a panel still saying Connected. Refusing is the honest version of the
 * same limit — and the panel on a tab that does not own the run offers Stop
 * rather than Start, so reaching this is a race rather than the ordinary way in.
 */
async function refuseSecondRun(panelTabId) {
  const { running, runTabId, runTabTitle } = await chrome.storage.session.get([
    "running",
    "runTabId",
    "runTabTitle",
  ]);
  // Starting again on the run's own tab is a restart, which is how every
  // setting that needs a reconnect is applied.
  if (!running || (runTabId != null && runTabId === panelTabId)) return;
  // Two whole sentences rather than one with "on another tab" dropped into it:
  // where the tab name goes is not the same in every language, and in a few it
  // is not a phrase that can be swapped out for a pronoun at all.
  throw new Error(
    runTabTitle
      ? t("errAlreadyRunningOn", [runTabTitle])
      : t("errAlreadyRunningElsewhere")
  );
}

/** This build, as the manifest states it. */
function version() {
  return chrome.runtime.getManifest().version;
}

/**
 * The config file's last word, or null.
 *
 * The one place the Options switch is honoured, so that turning it off is
 * exactly what it says: no request, no cached copy left on disk, and every
 * caller below falling through to what the build shipped — including the update
 * check, which a user who has opted out of the connection cannot be subject to.
 */
async function currentConfig({ force = false, settings } = {}) {
  const { configUpdates } = settings || (await loadSettings());
  if (configUpdates === false) {
    await clearCached();
    return null;
  }
  return ensureConfig({ version: version(), force });
}

async function start(panelTabId = null, fromArchive = false, isAllowed = () => true) {
  if ((await chrome.storage.local.get("audioConsentV1")).audioConsentV1 !== true) {
    throw Error("請先在此分頁用快捷鍵或工具列圖示開啟插件，在面板確認音訊傳送說明。");
  }
  // A page drawer is not the translating page. Resolve the
  // remembered toolbar tab first, so a restart of that same page remains valid.
  const selectedTab = await targetTab(panelTabId).catch(() => null);
  const selectedUrl = safeUrl(selectedTab?.url);
  if (blockedMediaPage(selectedUrl)) {
    throw Error("此頁面不支援翻譯。請改用公開影音分頁，勿翻譯私人通話或訊息。");
  }
  const startupId=crypto.randomUUID();
  if(!fromArchive&&selectedUrl&&ARCHIVE_ORIGINS.includes(selectedUrl.origin)){
    const epoch=(labStartEpoch.get(selectedTab.id)||0)+1;labStartEpoch.set(selectedTab.id,epoch);
    isAllowed=()=>labStartEpoch.get(selectedTab.id)===epoch;
    if(!labVideoId(selectedUrl))throw Error('請先在 Archive 播放一支影片，再啟動翻譯。');
  }
  if(selectedUrl && labVideoId(selectedUrl)) {
    const results=await chrome.scripting.executeScript({target:{tabId:selectedTab.id},func:()=>document.querySelector('#hachi-player-clock')?.dataset.active==='true'});
    if(!results[0]?.result) throw new Error('請先在 Archive 播放一支影片，再啟動翻譯。');
  }
  await refuseSecondRun(selectedTab?.id ?? panelTabId);
  const configured=await loadSettings();
  const settings={...configured,tabEnabled:true,micEnabled:false,micToCall:false};
  if (!settings.tabEnabled && !settings.micEnabled) {
    throw new Error(t("errNoDirection"));
  }

  // Before the key is read and long before the tab is captured. A build the
  // config file has withdrawn is one whose sessions are expected to fail, and
  // failing at Start with an instruction beats failing four seconds later with
  // a close code. Usually free: the panel warmed this cache when it opened.
  const config = await currentConfig({ settings });
  if (isBlocked(config, version())) throw new Error(t("updateRequiredShort"));

  // Checked before anything is captured, so a missing key costs the user a
  // message rather than a tab-capture prompt followed by silence.
  const apiKey = requireApiKey(settings);

  // And asked about, for the same reason and one more. This is the only request
  // in the run that can carry `x-goog-api-client`, because a WebSocket
  // handshake takes no headers; and it is the only one that gets told *why* a
  // key does not work, because a refused upgrade closes with a bare 1006. Here
  // rather than in the offscreen document so it lands ahead of the capture, and
  // so a stream id is not left going stale across the round trip. A verdict
  // short of fatal is not a verdict — see `lib/preflight.js`.
  const checked = await preflight(apiKey, { version: chrome.runtime.getManifest().version });
  if (checked.fatal) throw new Error(checked.detail);
  // A key that just checked out clean makes the 1006 message's "usually the API
  // key" wrong, and the sessions are where that message is written.
  const closeHint = checked.ok ? t("hintKeyAccepted") : "";

  // The tab the run belongs to. The captured one where there is one; otherwise
  // the tab whose panel pressed Start, which for a microphone-only run is where
  // the subtitles and the title mark go — the same tab, and the same `activeTab`
  // grant is what allows any of it.
  let tab = null;
  let streamId = null;
  let tabId = null;
  if (settings.tabEnabled) {
    tab = selectedTab || await targetTab(panelTabId);
    tabId = tab.id;
    if (!fromArchive) streamId = await captureAuthorizedLabTab(tabId);
  } else {
    tab = selectedTab;
  }

  const glossary = await ensureGlossary();

  // Worked out here and carried, rather than asked again where it is needed.
  // The offscreen document has to know before its first translated frame —
  // `ensureCallTab` below is two awaits too late for that — and it cannot look
  // at a tab or at storage to find out. The tab's URL is already in hand, and
  // it is the same grant that would answer the question later.
  const intoCall = callMicOn(settings, tab?.url);

  await ensureOffscreen();
  if(!isAllowed())throw Error('播放器已關閉，已取消啟動翻譯。');
  if (fromArchive) streamId = await captureAuthorizedLabTab(tabId);
  if (!isAllowed()) throw Error('播放器已關閉，已取消啟動翻譯。');
  await chrome.storage.session.set({ mediaTrackingTabId:tabId, mediaClock:null, translationState:{phase:'connecting',updatedAt:Date.now()} });
  if(tabId!=null) await chrome.scripting.executeScript({target:{tabId},files:['content/archive-hosts.js','content/media-clock.js']}).catch(()=>{});
  const initialId=labVideoId(safeUrl(tab?.url));
  const archiveMediaContext=initialId?{id:initialId,title:tab.title||"HACHI",token:crypto.randomUUID()}:null;
  await chrome.storage.session.set({runTabId:tab?.id ?? null,runStartId:startupId,archiveMediaContext});
  if(!isAllowed())throw Error('播放器已關閉，已取消啟動翻譯。');
  const current = safeUrl((await chrome.tabs.get(tab.id)).url);
  if (current?.origin !== selectedUrl.origin || !(await chrome.storage.local.get("audioConsentV1")).audioConsentV1)
    throw Error("分頁或同意設定已變更，請重新啟用翻譯。");
  await chrome.storage.session.set({translationOrigin:current.origin});
  const started = await toOffscreen({
    type: "start",
    mediaContext:archiveMediaContext,
    apiKey,
    streamId,
    settings,
    intoCall,
    glossary,
    closeHint,
    config,
  });
  if(!isAllowed()){
    const owner=await chrome.storage.session.get(['runTabId','runStartId']);
    if(owner.runTabId===tab?.id&&owner.runStartId===startupId)await stop().catch(()=>{});
    throw Error('播放器已關閉，已取消啟動翻譯。');
  }
  if (!started.ok) {await stop().catch(()=>{});throw new Error(started.error)}
  if (safeUrl((await chrome.tabs.get(tab.id).catch(()=>null))?.url)?.origin !== selectedUrl.origin ||
      (await chrome.storage.local.get("audioConsentV1")).audioConsentV1 !== true) {
    await stop();
    throw Error("分頁或同意設定已變更，已停止翻譯。");
  }

  // Create the video row at the beginning of a successful run. Waiting for the
  // first completed sentence made an active video invisible in the panel.
  historyWriteQueue = historyWriteQueue
    .catch(() => {})
    .then(() => ensureTranscriptHistorySegment(tab?.id ?? null));
  await historyWriteQueue;

  // captionStatus is cleared so this run re-announces it rather than being
  // deduplicated against whatever the last one ended on, and lastError because
  // it belongs to the run that ended, not to this one.
  //
  // The title is taken here and not read back later: `activeTab` is what makes
  // it readable at all, and that grant lapses the moment the tab navigates —
  // which is exactly when a panel on some other tab most wants to name the tab
  // it should look at. A title from the start of the run beats none.
  await chrome.storage.session.set({
    running: true,
    capturedTabId: tabId,
    runTabId: tab?.id ?? null,
    runTabTitle: tab?.title || "",
    // Written down for the two listeners that re-check the subtitles later, on
    // a tab switch and on a switch being flipped. Neither has the run's tab in
    // hand, and both have to reach the same answer this one did.
    intoCall,
    captionStatus: null,
    lastError: null,
  });
  if(tab?.id!=null)chrome.tabs.sendMessage(tab.id,{target:'labLauncher',running:true}).catch(()=>{});
  announceRun(tab?.id ?? null, tab?.title || "");
  await markTab(settings);
  await ensureCaptionTab(settings, intoCall);
  await ensureCallTab(settings, intoCall);
  return { capturedTabId: tabId };
}

/**
 * Tell every open panel whose run this is.
 *
 * The running flag itself is broadcast by the offscreen document, which has no
 * tab and so cannot say. Without this, a panel on another tab would hear that a
 * run had started and have no way to tell it was not its own — and would offer
 * that tab's controls, wired to global settings, over somebody else's
 * translation.
 */
function announceRun(runTabId, runTabTitle) {
  chrome.runtime.sendMessage({ target: "ui", type: "run", runTabId, runTabTitle }).catch(() => {});
}

/**
 * Say in the tab strip which tab this run belongs to.
 *
 * `runTabId` and not a tab worked out again here: the mark, the subtitles and
 * the panel's idea of whose run this is all have to name the same tab, and
 * three separate derivations of "the captured one, or else the clicked one"
 * were three chances to name three different tabs.
 */
async function markTab(settings) {
  const { runTabId } = await chrome.storage.session.get("runTabId");
  const tabId = runTabId ?? null;
  if (tabId == null) return;
  const prefix =
    (settings.tabEnabled ? TAB_MARKS.tab : "") + (settings.micEnabled ? TAB_MARKS.mic : "") + " ";
  await chrome.storage.session.set({ markedTabId: tabId, tabMarkPrefix: prefix });
  await applyTabMark(tabId, prefix);
}

async function applyTabMark(tabId, prefix) {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ["content/tab-marker.js"] });
    await chrome.tabs.sendMessage(tabId, { target: "tabMark", type: "mark", prefix });
  } catch (err) {
    // Refused by the same pages that refuse subtitles, and unlike the subtitles
    // it is not reported: this is a signpost rather than a feature, and the run
    // it points at is running whether or not the tab says so.
    console.warn("Could not mark the tab:", err.message);
  }
}

/**
 * Put the mark back on the click that grants the access to do it.
 *
 * A navigation takes the mark with the document it was written into, and the
 * `activeTab` grant that would let us write it again went with it. So the mark
 * is restored the way the subtitles are: by clicking the icon on that tab. Only
 * on that tab — the grant is per tab, and the mark belongs to the one being
 * translated rather than to whichever one was clicked last.
 */
async function remarkTab(tabId) {
  const { running, markedTabId, tabMarkPrefix } = await chrome.storage.session.get([
    "running",
    "markedTabId",
    "tabMarkPrefix",
  ]);
  if (!running || tabId !== markedTabId || !tabMarkPrefix) return;
  await applyTabMark(tabId, tabMarkPrefix);
}

/**
 * Are subtitles wanted by either of the directions that are actually running?
 *
 * The microphone's are off on a call whatever the switch says: they are
 * subtitles of what the user just said themselves, over the top of the person
 * they are talking to. The panel disables the switch there rather than leaving
 * it looking live, and this is the same rule on the other side of the wire.
 */
function wantsCaptions(settings, intoCall) {
  return (
    (settings.tabEnabled && settings.tabCaptions) ||
    (settings.micEnabled && settings.micCaptions && !intoCall)
  );
}

/** What `start` worked out about this run, for the listeners that come later. */
async function runIntoCall() {
  const { intoCall } = await chrome.storage.session.get("intoCall");
  return !!intoCall;
}

/**
 * Put the overlay on a page and remember which one, so the offscreen document's
 * transcripts have somewhere to go.
 *
 * The captured tab is the obvious target, but the microphone direction can run
 * on its own, with nothing captured. Its subtitles still have to land
 * somewhere, and the tab that started the run is both the sensible choice and
 * the only one `activeTab` lets us inject into — which is what `runTabId`
 * already holds, for the mark and for the panel as well.
 */
async function ensureCaptionTab(settings, intoCall) {
  if (!wantsCaptions(settings, intoCall)) return reportCaptions("off");
  const existing = (await chrome.storage.session.get("captionTabId")).captionTabId;
  if (existing != null) {
    // The overlay is already on that page, so there is nothing to inject — but
    // a switch turned off and on again left "off" written down as the state of
    // the subtitles, and `adoptCaptionTab` reads that to decide whether they
    // are working. Only "off" is taken back: an "unavailable" from a page that
    // refused injection is still true, and this would erase the note saying so.
    const { captionStatus } = await chrome.storage.session.get("captionStatus");
    if (captionStatus === "off") await reportCaptions("ok");
    return;
  }
  const { runTabId } = await chrome.storage.session.get("runTabId");
  const tabId = runTabId ?? null;
  if (tabId == null) {
    return reportCaptions("unavailable", t("captionsOpenSite"));
  }
  await chrome.storage.session.set({ captionTabId: tabId });
  await injectCaptions(tabId);
}

/**
 * Tell the side panel whether subtitles are actually being delivered.
 *
 * Every way this path fails is silent by construction: injection is refused in
 * a `catch` that only reaches the service worker's own console, and a delivery
 * to a tab with no listener rejects with the same "Receiving end does not
 * exist" whether the overlay was never injected or has since been torn out.
 * Meanwhile the audio keeps translating and the side panel keeps filling, so
 * the extension looks entirely healthy while doing none of what the checkbox
 * says. Three separate causes hid behind that, one after another. Nothing is
 * allowed to fail invisibly here again.
 *
 * Deduplicated through session storage rather than a module variable, because
 * this worker is torn down between transcripts and would otherwise re-announce
 * the same state forever.
 */
async function reportCaptions(status, detail = "") {
  const line = detail ? `${status}: ${detail}` : status;
  const { captionStatus } = await chrome.storage.session.get("captionStatus");
  if (captionStatus === line) return;
  await chrome.storage.session.set({ captionStatus: line });
  chrome.runtime.sendMessage({ target: "ui", type: "captions", status, detail }).catch(() => {});
}

// Both subtitle switches apply mid-session, and each direction needs something
// done for it in this worker.
//
// Off: the offscreen document stops forwarding, which stops the *next* line and
// nothing else. Whatever is on the page stays there — and a line caught
// mid-sentence stays for good, because the end that would start its fade is
// exactly what has just stopped being forwarded. Unticking the box left the
// subtitles on screen. So the overlay is told to drop that direction's lines.
//
// On: if neither was on at Start there is no overlay to forward to yet. A
// storage change wakes this worker, so the injection can happen here rather
// than costing a reconnect.
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== "local" || (!changes.tabCaptions && !changes.micCaptions)) return;
  const { running } = await chrome.storage.session.get("running");
  if (!running) return;
  for (const [key, direction] of [
    ["tabCaptions", "tab"],
    ["micCaptions", "mic"],
  ]) {
    if (changes[key] && !changes[key].newValue) await clearCaptions(direction);
  }
  await ensureCaptionTab(await loadSettings(), await runIntoCall());
});

/**
 * Wipe one direction's subtitles off the page — without putting an overlay
 * there to wipe.
 *
 * `sendToCaptions` re-injects when nobody is listening, which is right for a
 * transcript and wrong here: the page may never have had an overlay at all, and
 * installing one in order to clear it would have a switch that was just turned
 * off put something on screen.
 */
async function clearCaptions(direction) {
  const { captionTabId } = await chrome.storage.session.get("captionTabId");
  if (captionTabId == null) return;
  await chrome.tabs
    .sendMessage(captionTabId, { target: "captions", type: "clear", direction })
    .catch(() => {});
}

/**
 * Message the offscreen document, tolerating a document that exists but whose
 * module has not finished evaluating.
 *
 * `createDocument()` resolves once the document is created, which is a moment
 * earlier than its module script registering the message listener — and until
 * it does, `sendMessage` rejects with "Receiving end does not exist".
 */
async function toOffscreen(message, attempts = 20) {
  for (let i = 0; i < attempts; i++) {
    try {
      return await chrome.runtime.sendMessage({ target: "offscreen", ...message });
    } catch (err) {
      if (i === attempts - 1) throw err;
      await new Promise((r) => setTimeout(r, 50));
    }
  }
}

async function stop() {
  if (await hasOffscreen()) {
    await toOffscreen({ type: "stop" }).catch(() => {});
    await chrome.offscreen.closeDocument();
  }
  historyWriteQueue=historyWriteQueue.catch(()=>{}).then(async()=>{
    const {transcriptDrafts={}}=await chrome.storage.session.get('transcriptDrafts');
    for(const draft of Object.values(transcriptDrafts)) await appendTranscript(draft.segment,draft.side,draft.text,transcriptMetadata(draft));
    await chrome.storage.session.set({transcriptDrafts:{}});
  });
  await historyWriteQueue;
  await sendToCaptions({ type: "teardown" }).catch(() => {});
  const { mediaTrackingTabId } = await chrome.storage.session.get('mediaTrackingTabId');
  if(mediaTrackingTabId!=null) await chrome.tabs.sendMessage(mediaTrackingTabId,{target:'mediaClock',type:'teardown'}).catch(()=>{});
  await chrome.storage.session.set({mediaTrackingTabId:null,mediaClock:null,archiveMediaContext:null});
  // The shim lives in the page's world and nothing there reloads it, so a run
  // that ends without saying so leaves Meet holding a microphone that will
  // never carry another word — and Meet has no way to tell that from silence.
  const { callTabId } = await chrome.storage.session.get("callTabId");
  if (callTabId != null) {
    await chrome.tabs
      .sendMessage(callTabId, { target: "micBridge", type: "teardown" })
      .catch(() => {});
  }
  const { markedTabId } = await chrome.storage.session.get("markedTabId");
  if (markedTabId != null) {
    await chrome.tabs
      .sendMessage(markedTabId, { target: "tabMark", type: "teardown" })
      .catch(() => {});
  }
  await chrome.storage.session.set({
    running: false,
    capturedTabId: null,
    runTabId: null,
    runTabTitle: "",
    captionTabId: null,
    captionRetryAt: 0,
    captionStatus: null,
    callTabId: null,
    markedTabId: null,
    tabMarkPrefix: null,
  });
  announceRun(null, "");
  chrome.runtime.sendMessage({target:"ui",type:"state",running:false}).catch(()=>{});
  return {};
}

async function hasOffscreen() {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
  });
  return contexts.length > 0;
}

async function ensureOffscreen() {
  if (await hasOffscreen()) return;
  await chrome.offscreen.createDocument({
    url: OFFSCREEN_URL,
    // USER_MEDIA covers both the tab stream and the microphone; AUDIO_PLAYBACK
    // covers the translated voice and the passthrough that makes the captured
    // tab audible again. Both reasons keep the document alive indefinitely,
    // which is the whole point of putting the engine there.
    reasons: ["USER_MEDIA", "AUDIO_PLAYBACK"],
    justification:
      "Capture tab and microphone audio, stream it to the Gemini Live API, " +
      "and play the translated speech back.",
  });
}

async function injectCaptions(tabId, reportFailure = true) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content/archive-hosts.js", "lib/transcript-model.js", "content/captions.js"],
    });
    await reportCaptions("ok");
    return true;
  } catch (err) {
    // Chrome's own pages, the Web Store, and PDF viewers refuse injection, and
    // so does any tab the toolbar icon was not clicked on. Captions are a
    // nicety — the side panel still shows the transcript — but which of those
    // it was is the user's business, so it goes on screen and not just here.
    console.warn("Captions unavailable on this page:", err.message);
    if (reportFailure) await reportCaptions("unavailable", explainInjection(err.message));
    return false;
  }
}

/**
 * Chrome's refusals, in words the user can act on.
 *
 * "Cannot access contents of the page. Extension manifest must request
 * permission to access the respective host." is what a missing `activeTab`
 * grant looks like, and read literally it asks the user to edit a manifest they
 * do not have. The grant is per tab and is dropped the moment that tab
 * navigates, so the common way to see this is entirely ordinary: click the
 * icon, press Start, follow a link. What the user has to do about it — click
 * the icon again — appears nowhere in the message.
 *
 * The same string also comes back for pages no click can ever unlock, so both
 * possibilities are named rather than guessed between: `chrome.tabs.get` cannot
 * tell them apart either, since the URL it would need is withheld by the very
 * permission that is missing.
 *
 * Chrome's own pages are the exception, and worth separating because the most
 * ordinary start there is: open a new tab, click the icon, press Start. That
 * run works — the microphone is translating and the panel is filling — and the
 * subtitles have nowhere to go until the user is somewhere else entirely, which
 * "click the toolbar icon on that page" would never tell them. Chrome says so in
 * a different string, which is the only signal available: the URL is withheld
 * here too.
 *
 * Both instructions are a click and nothing more, because a click is now enough
 * — see `adoptCaptionTab`.
 */
function explainInjection(message) {
  if (/chrome:\/\/ URL|chrome-untrusted|extensions gallery/i.test(message)) {
    return t("captionsChromePage");
  }
  if (!/cannot access|request permission|cannot be scripted/i.test(message)) return message;
  return t("captionsClickIcon");
}

// A page that refuses injection refuses every attempt, and transcripts arrive
// several times a second — so a failed delivery may only put the overlay back
// this often.
const REINJECT_INTERVAL_MS = 3000;

async function sendToCaptions(payload) {
  const { captionTabId } = await chrome.storage.session.get("captionTabId");
  if (captionTabId == null) return;
  const message = { target: "captions", ...payload };
  try {
    await chrome.tabs.sendMessage(captionTabId, message);
  } catch {
    // Nothing is listening on that tab. Mid-session the cause is almost always
    // that the page was reloaded or navigated, which takes the content script
    // with it while this worker goes on addressing the same tab id — quietly,
    // for the rest of the session, because the side panel transcript keeps
    // filling and nothing else looks wrong. Put the overlay back and deliver.
    //
    // A same-origin reload keeps the `activeTab` grant, so this usually works;
    // a cross-origin navigation revokes it and the injection below fails, which
    // is the honest answer — the user granted access to a page that is gone.
    if (!(await reinjectDue())) return;
    if (!(await injectCaptions(captionTabId))) return;
    try {
      await chrome.tabs.sendMessage(captionTabId, message);
    } catch (err) {
      // Injected, and still nothing listening. The overlay's own script threw
      // before it registered its listener — the one failure mode that leaves
      // no trace anywhere else at all.
      await reportCaptions("undelivered", err.message);
    }
  }
}

/**
 * Offer the page a microphone carrying the translation (#9).
 *
 * Three gates, and they are `callMicOn`: the switch, which the side panel shows
 * on a Meet tab and nowhere else; the microphone direction, because the tab
 * direction's translation is the one you are listening to and putting it into a
 * call would play the room its own voice; and Meet, because "how much of the
 * plumbing does it tolerate" is a question about one application's device
 * picker, and the answer will not generalise to Zoom or Teams without being
 * asked again. `start` has already applied all three — the offscreen document
 * needed the answer before this runs — so what arrives here is that verdict.
 *
 * No host permission for any of it: the shim goes in under `activeTab`, the
 * same grant that puts the subtitles on a page, which is why the run tab is the
 * only tab this can ever reach. That grant is also what made the URL readable
 * in the first place — without it there would have been nothing to match.
 */
async function ensureCallTab(settings, intoCall) {
  if (!intoCall) return;
  const { runTabId } = await chrome.storage.session.get("runTabId");
  if (runTabId == null) return;
  try {
    // The page's world, where its own `navigator.mediaDevices` lives, and then
    // the isolated one, which is the only half that can still hear from here.
    // In that order: the bridge's first act is to forward whatever the shim
    // says, and the shim reports as soon as it is installed.
    await chrome.scripting.executeScript({
      target: { tabId: runTabId },
      files: ["content/mic-shim.js"],
      world: "MAIN",
    });
    await chrome.scripting.executeScript({
      target: { tabId: runTabId },
      files: ["content/mic-bridge.js"],
    });
    await chrome.storage.session.set({ callTabId: runTabId });
    await chrome.tabs.sendMessage(runTabId, {
      target: "micBridge",
      type: "config",
      ownVoice: settings.micToCallOwnVoice,
    });
  } catch (err) {
    // The switch is on, the panel is green, the transcript is filling, and the
    // one symptom is that "Interpretab (translated)" never appears in Meet's
    // list — a failure whose only evidence is somewhere the user is not
    // looking. It goes to the same note as an output device that went away,
    // because it is the same sentence: the translated voice is not arriving
    // where it was sent.
    chrome.runtime
      .sendMessage({ target: "ui", type: "output", detail: t("callShimFailed", [err.message]) })
      .catch(() => {});
  }
}

/**
 * A frame of translated speech, handed to the shim in the call.
 *
 * Unlike `sendToCaptions` this never re-injects. A page that has gone away has
 * taken Meet's own state with it, and putting a fresh shim into whatever
 * replaced it would advertise a device to a page that has not been in a call
 * since. The tab is forgotten instead, and the next run offers it again.
 */
async function sendToCall(pcm) {
  const { callTabId } = await chrome.storage.session.get("callTabId");
  if (callTabId == null) return;
  try {
    await chrome.tabs.sendMessage(callTabId, { target: "micBridge", type: "voice", pcm });
  } catch {
    await chrome.storage.session.set({ callTabId: null });
    console.warn("Translated microphone: the call tab is no longer listening");
  }
}

async function reinjectDue() {
  const { captionRetryAt = 0 } = await chrome.storage.session.get("captionRetryAt");
  const now = Date.now();
  if (now - captionRetryAt < REINJECT_INTERVAL_MS) return false;
  await chrome.storage.session.set({ captionRetryAt: now });
  return true;
}

/**
 * The run ends with the tab it belongs to.
 *
 * A captured tab that goes away takes its stream with it, and the offscreen
 * document would sit there holding a dead MediaStream. A microphone-only run
 * has no stream to lose, and it used to be left running with its owner cleared
 * — but everything that says it is running went with that tab: the panel, the
 * mark in the tab strip, the subtitles, and the meter counting the money. A
 * session nobody can see is still being billed by the second, so it stops.
 *
 * The subtitle tab is the exception, because it is not the run's tab: a click
 * can move the overlay to any page, so losing that page loses the overlay and
 * nothing else.
 */
chrome.tabs.onRemoved.addListener(async (tabId) => {
  labStartEpoch.delete(tabId);
  const { captionTabId, callTabId, runTabId } = await chrome.storage.session.get([
    "captionTabId",
    "callTabId",
    "runTabId",
  ]);
  if (tabId === captionTabId) await chrome.storage.session.set({ captionTabId: null });
  if (tabId === callTabId) await chrome.storage.session.set({ callTabId: null });
  if (tabId === runTabId) await stop();
});

function transcriptMetadata(draft) {
  return {id:draft.id,groupId:draft.groupId || null,at:draft.at,mediaTime:Number.isFinite(draft.mediaTime)?draft.mediaTime:null,mediaEpoch:draft.mediaEpoch || null,mediaGeneration:draft.mediaGeneration || null};
}

async function acceptMediaClock(clock,sender) {
  const {mediaTrackingTabId}=await chrome.storage.session.get('mediaTrackingTabId');
  if(sender?.tab?.id!==mediaTrackingTabId || sender.frameId!==0 || !Number.isFinite(clock?.currentTime)) return {};
  const selectedId=labVideoId(new URL(sender.tab.url||'https://invalid.local'));
  if(selectedId&&transcriptKey(clock.url)!=='youtube:'+selectedId)return {};
  if(selectedId)await switchArchiveMedia(sender.tab.id,selectedId,clock.title);
  await chrome.storage.session.set({mediaClock:clock});
  if(selectedId){const {archiveMediaContext}=await chrome.storage.session.get("archiveMediaContext");if(archiveMediaContext?.id===selectedId)await toOffscreen({type:"mediaReady",mediaContext:archiveMediaContext});}
  return {};
}

async function recordPresentation(payload) {
  if(!payload) return {};
  if(!acceptsMediaPayload(payload,(await chrome.storage.session.get('archiveMediaContext')).archiveMediaContext))return {};
  const {translationState:previous}=await chrome.storage.session.get('translationState');
  if(previous?.phase==='failed' && payload.type==='transcript') return {};
  const phase=payload.type==='transcript'?'translating':payload.type==='error'?'failed':payload.status;
  if(!phase) return {};
  if(previous?.phase===phase && Date.now()-previous.updatedAt<1500) return {};
  const translationState={phase,detail:payload.detail || '',updatedAt:Date.now()};
  await chrome.storage.session.set({translationState});
  chrome.runtime.sendMessage({target:'ui',type:'presentation',translationState}).catch(()=>{});
  await sendToCaptions({type:'presentation',translationState});
  return {};
}

async function historyRecord(key,before) {
  await historyWriteQueue.catch(()=>{});
  const {captionHistory={}}=await chrome.storage.local.get('captionHistory');
  const record=captionHistory[key];
  if(!record) throw new Error('找不到這支影片的字幕紀錄。');
  const all=record.entries || [];
  const end=Number.isInteger(before)?Math.max(0,Math.min(all.length,before)):all.length;
  const begin=Math.max(0,end-100);
  return {record:{...record,key,entries:all.slice(begin,end)},before:begin,total:all.length};
}

/** Run inside the selected page. Wait for a seekable media element and verify the seek. */
async function seekMedia(seconds) {
  const bridge = document.querySelector('#hachi-player-clock');
  const labHost = (globalThis.__HACHI_ARCHIVE__?.hosts || []).includes(location.hostname);
  if (labHost && bridge?.dataset.active === 'true') {
    document.dispatchEvent(new CustomEvent('hachi-player-seek', {detail:JSON.stringify({videoId:bridge.dataset.videoId,seconds})}));
    const end=Date.now()+5000;
    while(Date.now()<end) {
      if(Math.abs(Number(bridge.dataset.time)-seconds)<2) return {ok:true,paused:bridge.dataset.paused==='true'};
      await new Promise(resolve=>setTimeout(resolve,150));
    }
    return {ok:false,error:'內嵌播放器未接受跳轉，請稍後重試。'};
  }
  const deadline=Date.now()+10000;
  while(Date.now()<deadline) {
    const media=[...document.querySelectorAll('video,audio')].filter(v=>v.readyState>=1);
    media.sort((a,b)=>Number(!b.paused)-Number(!a.paused) || b.clientWidth*b.clientHeight-a.clientWidth*a.clientHeight);
    const player=media[0];
    if(player && player.seekable.length) {
      let target=seconds;
      if(Number.isFinite(player.duration)) target=Math.min(seconds,Math.max(0,player.duration-0.1));
      let available=false;
      for(let i=0;i<player.seekable.length;i++) if(target>=player.seekable.start(i) && target<=player.seekable.end(i)) available=true;
      if(!available) return {ok:false,error:'這段時間目前無法回放（可能已超出直播回看範圍）。'};
      try {
        player.currentTime=target;
        // A blocked autoplay does not prevent a successful seek.
        await new Promise(resolve=>{const timer=setTimeout(done,1800);function done(){clearTimeout(timer);player.removeEventListener('seeked',done);resolve()}player.addEventListener('seeked',done,{once:true})});
        if(Math.abs(player.currentTime-target)>2) return {ok:false,error:'播放器未接受跳轉，請稍後重試。'};
        let paused=player.paused;
        try{await player.play();paused=false}catch{}
        return {ok:true,paused};
      } catch(error){return {ok:false,error:String(error.message || error)}}
    }
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  return {ok:false,error:'找不到可回放的播放器。跨來源內嵌影片可能需要在原始影片頁開啟。'};
}

async function replayCaption(key,entryId) {
  const {captionHistory={}}=await chrome.storage.local.get('captionHistory');
  const record=captionHistory[key];
  const entry=record?.entries?.find(item=>item.id===entryId);
  if(!entry || !Number.isFinite(entry.mediaTime) || entry.mediaTime<0) throw new Error('這筆舊紀錄沒有影片時間，無法精確回放。');
  const url=new URL(record.url);
  if(!['https:','http:'].includes(url.protocol)) throw new Error('此影片網址無法開啟。');
  const {running,runTabId}=await chrome.storage.session.get(['running','runTabId']);
  if(running && runTabId!=null) {
    const activeRun=await chrome.tabs.get(runTabId).catch(()=>null);
    if(activeRun?.url && transcriptKey(activeRun.url)===key) await stop();
  }
  const tabs=await chrome.tabs.query({});
  let tab=tabs.find(item=>item.url && transcriptKey(item.url)===key);
  if(!tab) {
    if(key.startsWith('youtube:')) {
      const watch=new URL('https://www.youtube.com/watch');
      watch.searchParams.set('v',key.slice(8));watch.searchParams.set('t',Math.floor(entry.mediaTime)+'s');
      tab=await chrome.tabs.create({url:watch.href,active:true});
    } else tab=await chrome.tabs.create({url:url.href,active:true});
    // Tab creation precedes document loading. Poll only this user-selected tab.
    const deadline=Date.now()+15000;
    while(Date.now()<deadline) {
      const fresh=await chrome.tabs.get(tab.id);
      if(fresh.status==='complete') break;
      await new Promise(resolve=>setTimeout(resolve,250));
    }
  } else await chrome.tabs.update(tab.id,{active:true});
  if(tab.windowId!=null) await chrome.windows.update(tab.windowId,{focused:true});
  const result=await chrome.scripting.executeScript({target:{tabId:tab.id},func:seekMedia,args:[entry.mediaTime]});
  const outcome=result[0]?.result;
  if(!outcome?.ok) throw new Error(outcome?.error || '播放器跳轉失敗。');
  return {paused:outcome.paused};
}


// Serialize boundaries with history writes. A caption carries its original context,
// so an old response is never assigned to whichever URL happens to be current.
let mediaBoundaryQueue=Promise.resolve();
function switchArchiveMedia(tabId,id,title='') {
 if(!/^[\w-]{11}$/.test(id||''))return Promise.resolve({});
 latestArchiveSelection.set(tabId,id);
 const task=mediaBoundaryQueue.catch(()=>{}).then(async()=>{
  const owner=await chrome.storage.session.get(['running','runTabId','archiveMediaContext']);
  if(!owner.running||owner.runTabId!==tabId||latestArchiveSelection.get(tabId)!==id)return {};
  if(owner.archiveMediaContext?.id===id){if(title&&title!==owner.archiveMediaContext.title)await chrome.storage.session.set({archiveMediaContext:{...owner.archiveMediaContext,title}});return {};}
  const context={id,title:title||'HACHI',token:crypto.randomUUID()};
  await chrome.storage.session.set({archiveMediaContext:context,mediaClock:null});
  await sendToCaptions({type:'mediaReset',direction:'tab',mediaContext:context});
  historyWriteQueue=historyWriteQueue.catch(()=>{}).then(async()=>{
   const {transcriptDrafts={}}=await chrome.storage.session.get('transcriptDrafts');
   for(const draft of Object.values(transcriptDrafts))if(draft.segment)await appendTranscript(draft.segment,draft.side,draft.text,transcriptMetadata(draft));
   await chrome.storage.session.set({transcriptDrafts:{}});
  });
  await historyWriteQueue;
  const current=await chrome.storage.session.get(['running','runTabId','archiveMediaContext']);
  if(!current.running||current.runTabId!==tabId||current.archiveMediaContext?.token!==context.token||latestArchiveSelection.get(tabId)!==id)return {};
  const result=await toOffscreen({type:'mediaSwitch',mediaContext:context});
  if(!result?.ok){await stop();throw Error(result?.error||'切換影片翻譯失敗');}
  return {};
 });
 mediaBoundaryQueue=task;return task;
}
