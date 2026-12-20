/** Draggable, resizable transcript overlay for translated tab audio. */
(() => {
  const MARKER = "__liveTranslateResponsiveCaptions";
  const HOST_ID = "live-translate-responsive-captions";
  const LAYOUT_KEY = "captionBoxLayout";
  const REFRESH_DELAY_MS = 140;
  const DEFAULT_LAYOUT = { x: 0.25, y: 0.68, width: 640, height: 190 };
  const MIN_WIDTH = 300;
  const MIN_HEIGHT = 120;
  const MINIMIZED_SIZE = 30;

  try { window[MARKER]?.teardown?.(); } catch (_) {}
  document.getElementById(HOST_ID)?.remove();

  const host = document.createElement("div");
  host.id = HOST_ID;
  host.style.cssText = [
    "position:fixed", "z-index:2147483647", "display:block", "pointer-events:auto",
    "resize:none", "overflow:hidden", `min-width:${MIN_WIDTH}px`, `min-height:${MIN_HEIGHT}px`,
  ].join(";");
  const shadow = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = `
    :host{all:initial;color-scheme:dark}
    *{box-sizing:border-box}
    #box{width:100%;height:100%;display:flex;flex-direction:column;overflow:hidden;border:1px solid #f8f8fa40;border-radius:12px;background:rgba(15,18,24,var(--caption-background-alpha,1));box-shadow:0 4px 20px rgba(0,0,0,.35);color:#fff;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang TC","Hiragino Sans","Noto Sans TC",sans-serif;text-shadow:0 1px 2px #000}
    #handle{height:30px;flex:0 0 30px;display:flex;align-items:center;justify-content:space-between;padding:0 12px;background:transparent;border-bottom:1px solid rgba(255,255,255,.12);cursor:move;user-select:none;touch-action:none;font-size:12px;color:#d3d8e6;text-shadow:none}
    #handle-left{min-width:0;display:flex;align-items:center;gap:4px}
    #window-actions{display:flex;align-items:center;gap:4px;opacity:0;pointer-events:none;transition:opacity .18s ease}
    #box:hover #window-actions,#box:focus-within #window-actions,#box.dragging #window-actions,#box.minimized #window-actions{opacity:1;pointer-events:auto}
    @media (any-hover:none){#window-actions{opacity:1;pointer-events:auto}}
    #box{
      --control-fg:#d3d8e6;--control-text:#f8f8fa;--control-hover:#595b65;--control-border:#f8f8fa44;
      --control-rim:inset 0 1px 0 #ffffff29,inset 0 0 0 1px #e4ebf621,0 4px 16px #080c1447;
      --control-press:inset 0 1px 3px #080c1457,inset 0 0 0 1px #e4ebf624;
    }
    #box:is(.archive-light,.archive-dark){
      --control-fg:var(--muted,#556478);--control-text:var(--text,#30333e);
      --control-hover:var(--surface-hover,#e9edf3);--control-border:var(--border-hover,#30333e44);
      --control-rim:var(--glass-rim-hover,inset 0 1px 0 #ffffff55);
      --control-press:var(--glass-press,inset 0 1px 3px #30333e33);
    }
    .window-button{
      width:26px;height:26px;display:grid;place-items:center;flex:0 0 26px;padding:0;
      border:1px solid transparent;border-radius:9px;background:transparent;color:var(--control-fg);cursor:pointer;
      transition:background-color .16s,color .16s,border-color .16s,box-shadow .16s,transform .14s;
      transition-timing-function:cubic-bezier(.22,1,.36,1);
    }
    .window-button svg{width:18px;height:18px;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;fill:none;pointer-events:none}
    @media (hover:hover){
      .window-button:hover{background:var(--control-hover);border-color:var(--control-border);color:var(--control-text);box-shadow:var(--control-rim)}
    }
    .window-button:active{transform:scale(.94);box-shadow:var(--control-press)}
    .window-button:focus-visible,#current:focus-visible{outline:2px solid #e7cd8e;outline-offset:2px}
    #box.minimized{border:0;border-radius:50%;background:#191f28;box-shadow:0 2px 10px rgba(0,0,0,.45)}
    #box.minimized #handle{width:30px;height:30px;flex:0 0 30px;justify-content:center;padding:0;border:0;border-radius:50%;cursor:pointer}
    #box.minimized #handle-left,#box.minimized #window-actions{width:30px;height:30px;justify-content:center;gap:0}
    #box.minimized #stop,#box.minimized #current{display:none}
    #box.minimized #minimize{width:30px;height:30px;flex:0 0 30px;border-radius:50%}
    .grip{position:absolute;width:16px;height:16px;touch-action:none;z-index:2;border:2px solid transparent}
    .grip:hover{border-color:#e7cd8e}
    #nw{top:0;left:0;cursor:nwse-resize}#ne{top:0;right:0;cursor:nesw-resize}
    #sw{bottom:0;left:0;cursor:nesw-resize}#se{bottom:0;right:0;cursor:nwse-resize}
    #box.minimized .grip{display:none}
    #box.transparent:not(.dragging){border-color:transparent;box-shadow:none}
    #box.transparent:not(.dragging):not(.intro){background:transparent}
    #box.transparent:not(.dragging) #handle{border-color:transparent}
    #box.transparent:not(.dragging) .grip{border-color:transparent}
    #box.transparent:not(.dragging) #current{display:none}
    #box.transparent:not(.dragging) #list{scrollbar-width:none}
    #box.transparent:not(.dragging) #list::-webkit-scrollbar{display:none}
    #box.transparent:not(.archive-light,.archive-dark) .window-button:not(:hover) svg{filter:drop-shadow(0 1px 2px #000)}
    #current{display:none;align-items:center;gap:4px;min-height:22px;border:0;border-radius:999px;padding:2px 9px;background:#53677e;color:#ffffff;font:600 12px/1.3 -apple-system,BlinkMacSystemFont,"PingFang TC","Noto Sans TC",sans-serif;cursor:pointer}
    #current:hover{background:#627991}
    #box:not(.archive-light) #current{background:#c3c9d8;color:#262938}
    #box:not(.archive-light) #current:hover{background:#b8becd}
    #current.visible{display:flex}
    #list{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:9px 14px 16px;scrollbar-gutter:stable both-edges;scrollbar-color:#92a1b6 transparent}
    .pair{margin:0 0 11px;text-align:center;overflow-wrap:anywhere;opacity:.38;transition:opacity .18s ease}
    .pair:nth-last-child(2){opacity:.62}
    .pair:last-child{opacity:1}
    .original,.translated{white-space:pre-wrap}
    .original{margin-bottom:3px;color:#d3d8e6;font-size:16px;font-weight:500;line-height:1.35}
    .translated{color:#fff;font-size:22px;font-weight:600;line-height:1.38}
    .pair.draft .translated{color:#fff}
    #empty{height:100%;display:grid;place-items:center;text-align:center;color:#d3d8e6;font-size:13px;text-shadow:none}
    #box.archive-light{background:rgba(231,236,243,.9)!important;border-color:#ccd4df!important;box-shadow:none;color:#2f3e52;text-shadow:none}
    #box.archive-light .translated{color:#2f3e52!important;text-shadow:none}
    #box.archive-light .window-button:focus-visible,#box.archive-light #current:focus-visible{outline-color:#4d5f79}
    #box.archive-light .original,#box.archive-light #empty{color:#4b5c70}
    #box.archive-light #handle{border-color:#cdd5e0;color:#4b5c70}
    /* Match the active Archive track without blending two dark backgrounds. */
    #box.archive-dark{background:var(--soft,#33343e)!important;border-color:var(--border-subtle,#ffffff1a)!important;box-shadow:none;text-shadow:0 1px 2px rgba(0,0,0,.32)}
    #box.archive-dark .translated{color:var(--text,#f8f8fa)}
    #box.archive-dark .original{color:var(--muted,#d3d8e6)}
    @media (prefers-reduced-transparency:reduce){
      #box.archive-light{background:#e7ecf3!important}
    }
    @media (prefers-reduced-motion:reduce){
      #window-actions,.pair,.window-button{transition:none}
    }
  `;

  const box = document.createElement("section");
  box.id = "box";
  box.setAttribute("aria-label", "即時翻譯字幕");

  const handle = document.createElement("div");
  handle.id = "handle";

  const handleLeft = document.createElement("span");
  handleLeft.id = "handle-left";

  const windowActions = document.createElement("span");
  windowActions.id = "window-actions";

  function controlIcon(button, d) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("d", d);
    svg.append(path);
    button.append(svg);
    return path;
  }

  const stopButton = document.createElement("button");
  stopButton.id = "stop";
  stopButton.className = "window-button";
  stopButton.type = "button";
  stopButton.title = "停止翻譯";
  stopButton.setAttribute("aria-label", "停止翻譯");
  controlIcon(stopButton, "M6 6l12 12M18 6L6 18");

  const minimizeButton = document.createElement("button");
  minimizeButton.id = "minimize";
  minimizeButton.className = "window-button";
  minimizeButton.type = "button";
  minimizeButton.title = "最小化字幕";
  minimizeButton.setAttribute("aria-label", "最小化字幕");
  const minimizeIcon = controlIcon(minimizeButton, "M5 12h14");

  windowActions.append(stopButton, minimizeButton);
  handleLeft.append(windowActions);

  const currentButton = document.createElement("button");
  currentButton.id = "current";
  currentButton.type = "button";
  currentButton.title = "跳回目前字幕";
  currentButton.setAttribute("aria-label", "跳回目前字幕");
  currentButton.textContent = "↓ 目前";

  handle.append(handleLeft, currentButton);

  const list = document.createElement("div");
  list.id = "list";
  list.setAttribute("role", "log");
  list.setAttribute("aria-live", "polite");

  const grips = {};
  for (const corner of ["nw", "ne", "sw", "se"]) {
    const grip = document.createElement("div");
    grip.id = corner;
    grip.className = "grip";
    grip.title = "以中心縮放";
    grips[corner] = grip;
  }

  box.append(handle, list, grips.nw, grips.ne, grips.sw, grips.se);
  shadow.append(style, box);
  let layout = { ...DEFAULT_LAYOUT };
  let showOriginal = false;
  let compactCaptions = true;
  let refreshBusy = false, refreshAgain = false;
  const rendered = new Map();
  let emptyNode = null;
  let entries = [];
  let mediaRevision=0,expectedVideoId="";
  function clearForVideo(event) {
    mediaRevision++;expectedVideoId=event?.detail?.id||event?.mediaContext?.id||"";
    entries=[];list.replaceChildren();rendered.clear();keepAtCurrent=true;updateCurrentButton();
  }
  document.addEventListener("hachi-caption-video-change",clearForVideo);
  let refreshTimer = null;
  let saveTimer = null;
  let dragging = null;
  let backgroundAlpha = 1;
  let hovered = false;
  let introUntil = 0;
  let introTimer = null;
  let resizing = null;
  let keepAtCurrent = true;
  let minimized = false;
  let expandedWidth = DEFAULT_LAYOUT.width;
  let expandedHeight = DEFAULT_LAYOUT.height;
  let position = { x: 0, y: 0 };
  const archiveDock = (globalThis.__HACHI_ARCHIVE__?.hosts || []).includes(location.hostname)
    ? document.querySelector('#hachi-translation-slot') : null;
  (archiveDock || document.documentElement).appendChild(host);
  let archiveThemeObserver;
  if(archiveDock){
    const applyArchiveTheme=()=>{const light=document.documentElement.dataset.theme!=='dark';box.classList.toggle('archive-light',light);box.classList.toggle('archive-dark',!light);};
    applyArchiveTheme();archiveThemeObserver=new MutationObserver(applyArchiveTheme);archiveThemeObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
  }

  function fullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }

  function bounds() {
    // Pointer coordinates and fixed-position overlays are both measured against
    // the visual viewport, including browser F11 and the Fullscreen API.
    return { width: Math.max(1, innerWidth), height: Math.max(1, innerHeight) };
  }

  function clamp(value, minimum, maximum) {
    return Math.max(minimum, Math.min(maximum, value));
  }

  function applyLayout() {
    const viewport = bounds();
    const width = minimized
      ? MINIMIZED_SIZE
      : clamp(Number(layout.width) || DEFAULT_LAYOUT.width, MIN_WIDTH, viewport.width);
    const height = minimized
      ? MINIMIZED_SIZE
      : clamp(Number(layout.height) || DEFAULT_LAYOUT.height, MIN_HEIGHT, viewport.height);
    const left = clamp((Number(layout.x) || 0) * viewport.width, 0, Math.max(0, viewport.width - width));
    const top = clamp((Number(layout.y) || 0) * viewport.height, 0, Math.max(0, viewport.height - height));
    Object.assign(host.style, {
      position: "fixed",
      left: "0px",
      top: "0px",
      width: `${Math.round(width)}px`,
      height: `${Math.round(height)}px`,
    });
    setPosition(left, top);
  }

  function setPosition(x, y) {
    position = { x: Math.round(x), y: Math.round(y) };
    host.style.transform = `translate3d(${position.x}px, ${position.y}px, 0)`;
  }

  // F11 changes the viewport but does not enter the Fullscreen API. Preserve
  // the box's actual pixel position in that case; reapplying a stale normalized
  // layout during Chrome's resize sequence could collapse its top coordinate.
  function clampCurrentPosition() {
    const viewport = bounds();
    const minimumWidth = minimized ? MINIMIZED_SIZE : MIN_WIDTH;
    const width = clamp(host.offsetWidth || layout.width, minimumWidth, viewport.width);
    const minimumHeight = minimized ? MINIMIZED_SIZE : MIN_HEIGHT;
    const height = clamp(host.offsetHeight || layout.height, minimumHeight, viewport.height);
    const left = clamp(position.x, 0, Math.max(0, viewport.width - width));
    const top = clamp(position.y, 0, Math.max(0, viewport.height - height));
    Object.assign(host.style, {
      width: `${Math.round(width)}px`,
      height: `${Math.round(height)}px`,
    });
    setPosition(left, top);
    if (!minimized) scheduleLayoutSave();
  }

  function captureLayout() {
    const viewport = bounds();
    layout = {
      x: clamp(position.x / viewport.width, 0, 1),
      y: clamp(position.y / viewport.height, 0, 1),
      width: Math.round(host.offsetWidth),
      height: Math.round(host.offsetHeight),
    };
  }

  function scheduleLayoutSave() {
    if(archiveDock) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      captureLayout();
      chrome.storage?.local?.set({ [LAYOUT_KEY]: layout }).catch(() => {});
    }, 180);
  }

  function renderEntries() {
    const wasAtCurrent=keepAtCurrent, oldTop=list.scrollTop, oldHeight=list.scrollHeight;
    const all=globalThis.LiveCaptionModel.groupEntries(entries,showOriginal);
    const pairs=compactCaptions?all.slice(-3):all.slice(-160);
    const wanted=new Set(pairs.map(pair=>pair.id));
    let removed=false;
    for(const [id,node] of rendered) if(!wanted.has(id)){node.pair.remove();rendered.delete(id);removed=true}
    if(!pairs.length) {
      if(!emptyNode){emptyNode=document.createElement('div');emptyNode.id='empty';list.appendChild(emptyNode)}
      emptyNode.textContent='';
    } else {
      emptyNode?.remove();emptyNode=null;
      for(const pairData of pairs) {
        let node=rendered.get(pairData.id);
        if(!node) {
          const pair=document.createElement('div');
          const original=document.createElement('div');original.className='original';original.dir='auto';
          const translated=document.createElement('div');translated.className='translated';translated.dir='auto';
          pair.append(original,translated);node={pair,original,translated};rendered.set(pairData.id,node);
        }
        const className='pair'+(pairData.draft?' draft':'');
        if(node.pair.className!==className) node.pair.className=className;
        const originalText=pairData.original || '';
        if(node.original.textContent!==originalText) node.original.textContent=originalText;
        if(node.translated.textContent!==pairData.translated) node.translated.textContent=pairData.translated;
        node.original.hidden=!pairData.original;node.translated.hidden=!pairData.translated;
        // Reuse existing nodes; move only when actual order changed.
        const previous=pairs[pairs.indexOf(pairData)-1];
        const anchor=previous?rendered.get(previous.id)?.pair:null;
        if(anchor ? anchor.nextSibling!==node.pair : list.firstChild!==node.pair) {
          list.insertBefore(node.pair,anchor?anchor.nextSibling:list.firstChild);
        }
      }
    }
    if(wasAtCurrent) jumpToCurrent();
    else if(removed) list.scrollTop=Math.max(0,oldTop+list.scrollHeight-oldHeight);
    updateCurrentButton();
  }

  function jumpToCurrent() {
    keepAtCurrent = true;
    list.scrollTop = list.scrollHeight;
    updateCurrentButton();
  }

  function toggleMinimized() {
    minimized = !minimized;
    host.dataset.minimized=String(minimized);
    if (minimized) {
      expandedWidth = Math.max(MIN_WIDTH, host.offsetWidth);
      expandedHeight = Math.max(MIN_HEIGHT, host.offsetHeight);
      box.classList.add("minimized");
      host.style.minWidth = `${MINIMIZED_SIZE}px`;
      host.style.minHeight = `${MINIMIZED_SIZE}px`;
      host.style.width = `${MINIMIZED_SIZE}px`;
      host.style.height = `${MINIMIZED_SIZE}px`;
      host.style.resize = "none";
      list.hidden = true;
      minimizeIcon.setAttribute("d", "M5 12h14M12 5v14");
      minimizeButton.title = "展開字幕";
      minimizeButton.setAttribute("aria-label", "展開字幕");
      return;
    }
    box.classList.remove("minimized");
    list.hidden = false;
    host.style.minWidth = `${MIN_WIDTH}px`;
    host.style.minHeight = `${MIN_HEIGHT}px`;
    host.style.width = `${expandedWidth}px`;
    host.style.height = `${expandedHeight}px`;
    host.style.resize = "none";
    minimizeIcon.setAttribute("d", "M5 12h14");
    minimizeButton.title = "最小化字幕";
    minimizeButton.setAttribute("aria-label", "最小化字幕");
    clampCurrentPosition();
    jumpToCurrent();
  }

  async function stopTranslation() {
    stopButton.disabled = true;
    try {
      await chrome.runtime.sendMessage({ target: "sw", type: "stop" });
    } catch (_) {
      stopButton.disabled = false;
    }
  }

  function updateCurrentButton() {
    const distance = list.scrollHeight - list.scrollTop - list.clientHeight;
    keepAtCurrent = distance < 24;
    currentButton.classList.toggle("visible", !keepAtCurrent);
  }

  async function refreshHistory() {
    if(refreshBusy){refreshAgain=true;return}
    refreshBusy=true;
    const revision=mediaRevision;
    try {
      const response=await chrome.runtime.sendMessage({target:'sw',type:'getTranscript',limit:compactCaptions?20:160});
      if(!response?.ok) throw new Error(response?.error || '字幕更新失敗');
      if(revision!==mediaRevision || (expectedVideoId&&response.segment?.key!=="youtube:"+expectedVideoId))return;
      entries=response.record?.entries || [];
      renderEntries();
    } catch(error) {
      chrome.runtime.sendMessage({target:'ui',type:'error',detail:'字幕更新失敗：'+String(error.message || error)}).catch(()=>{});
    } finally {
      refreshBusy=false;
      if(refreshAgain){refreshAgain=false;scheduleRefresh()}
    }
  }

  function scheduleRefresh() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(refreshHistory, REFRESH_DELAY_MS);
  }

  function onMessage(message) {
    if (message?.target !== "captions") return;
    if(message.type==='presentation') return;
    if(message.type==='mediaReset'){clearForVideo(message);return;}
    if (message.type === "teardown" || (message.type === "state" && !message.running)) {
      teardown();
      return;
    }
    if (message.direction === "tab" && (message.type === "transcript" || message.type === "turnComplete" || message.type === "clear")) {
      scheduleRefresh();
    }
  }

  function onFullscreenChange() {
    (fullscreenElement() || archiveDock || document.documentElement).appendChild(host);
    // Reparenting is needed for the overlay to remain visible in fullscreen.
    // Keep its pixel position rather than restoring a saved normal-window one.
    requestAnimationFrame(clampCurrentPosition);
  }

  function videoRect() {
    const candidates = [...document.querySelectorAll("video")].map(video => {
      const rect = video.getBoundingClientRect();
      const area = Math.max(0,Math.min(innerWidth,rect.right)-Math.max(0,rect.left))*Math.max(0,Math.min(innerHeight,rect.bottom)-Math.max(0,rect.top));
      return {video,rect,area};
    }).filter(item => item.area > 0);
    candidates.sort((a,b) => Number(b.video.paused === false)-Number(a.video.paused === false) || b.area-a.area);
    return candidates[0]?.rect || {left:0,top:0,width:innerWidth,height:innerHeight};
  }
  function onPointerMove(event) {
    if (!dragging || event.pointerId !== dragging.pointerId) return;
    const viewport = bounds();
    const left = clamp(dragging.left + event.clientX - dragging.clientX, 0, Math.max(0, viewport.width - host.offsetWidth));
    const top = clamp(dragging.top + event.clientY - dragging.clientY, 0, Math.max(0, viewport.height - host.offsetHeight));
    const rect=videoRect(), centerLeft=rect.left+rect.width/2-host.offsetWidth/2;
    setPosition(Math.abs(left-centerLeft)<=12 ? clamp(centerLeft,0,Math.max(0,viewport.width-host.offsetWidth)) : left,top);
  }

  function endDrag(event) {
    if (!dragging || event.pointerId !== dragging.pointerId) return;
    dragging = null;
    renderBackground();
    if(handle.hasPointerCapture?.(event.pointerId)) handle.releasePointerCapture(event.pointerId);
    scheduleLayoutSave();
  }

  // Continue expanding after the original center reaches a viewport edge.
  // Only the viewport itself limits size; the center slides inward as needed.
  function resizedBounds(r, x, y, viewport) {
    const w=Math.round(clamp(r.w+2*r.sx*(x-r.x),Math.min(MIN_WIDTH,viewport.width),viewport.width));
    const h=Math.round(clamp(r.h+2*r.sy*(y-r.y),Math.min(MIN_HEIGHT,viewport.height),viewport.height));
    return {w,h,left:clamp(r.cx-w/2,0,viewport.width-w),top:clamp(r.cy-h/2,0,viewport.height-h)};
  }
  for (const corner of ["nw","ne","sw","se"]) {
    const grip=shadow.getElementById(corner);
    grip.addEventListener("pointerdown",event=>{
      if(archiveDock || minimized || (event.button!==undefined && event.button!==0)) return;
      clearTimeout(saveTimer);
      resizing={id:event.pointerId,x:event.clientX,y:event.clientY,w:host.offsetWidth,h:host.offsetHeight,
        cx:position.x+host.offsetWidth/2,cy:position.y+host.offsetHeight/2,
        sx:corner.includes("e")?1:-1,sy:corner.includes("s")?1:-1};
      grip.setPointerCapture(event.pointerId);event.preventDefault();event.stopPropagation();
    });
    grip.addEventListener("pointermove",event=>{
      if(!resizing || event.pointerId!==resizing.id) return;
      const r=resizing,v=bounds();
      const box=resizedBounds(r,event.clientX,event.clientY,v);
      host.style.width=box.w+"px";host.style.height=box.h+"px";setPosition(box.left,box.top);
    });
    const finish=event=>{
      if(!resizing || event.pointerId!==resizing.id) return;
      resizing=null;
      renderBackground();
      if(grip.hasPointerCapture?.(event.pointerId))grip.releasePointerCapture(event.pointerId);
      scheduleLayoutSave();
    };
    for(const type of ["pointerup","pointercancel","lostpointercapture"]) grip.addEventListener(type,finish);
  }
  handle.addEventListener("pointerdown", (event) => {
    if (archiveDock || event.target.closest("button") || (event.button !== undefined && event.button !== 0)) return;
    dragging = {
      pointerId: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
      left: position.x,
      top: position.y,
    };
    renderBackground();
    handle.setPointerCapture?.(event.pointerId);
    event.preventDefault();
  });
  handle.addEventListener("pointermove", onPointerMove);
  handle.addEventListener("pointerup", endDrag);
  handle.addEventListener("pointercancel", endDrag);
  handle.addEventListener("lostpointercapture", endDrag);
  function cancelDrag(){if(dragging) endDrag({pointerId:dragging.pointerId})}
  window.addEventListener("blur",cancelDrag);
  handle.title="拖曳移動字幕；接近影片水平中心時吸附";
  minimizeButton.addEventListener("click", toggleMinimized);
  stopButton.addEventListener("click", stopTranslation);
  currentButton.addEventListener("click", jumpToCurrent);
  list.addEventListener("scroll", updateCurrentButton, { passive: true });


  const resizeObserver = new ResizeObserver(() => {
    if (!minimized && !resizing && host.offsetWidth && host.offsetHeight) scheduleLayoutSave();
  });
  resizeObserver.observe(host);
  window.addEventListener("resize", clampCurrentPosition, { passive: true });
  document.addEventListener("fullscreenchange", onFullscreenChange);
  document.addEventListener("webkitfullscreenchange", onFullscreenChange);
  chrome.runtime.onMessage.addListener(onMessage);

  host.addEventListener('pointerenter',event=>{
    if(event.pointerType==='touch') return;
    hovered=true;
    renderBackground();
  });
  host.addEventListener('pointerleave',event=>{
    if(event.pointerType==='touch') return;
    hovered=false;
    if(backgroundAlpha<1) startFaintBackgroundPeriod(5000);
    renderBackground();
  });
  function onOverlayBlur(){
    if(!hovered) return;
    hovered=false;
    if(backgroundAlpha<1) startFaintBackgroundPeriod(5000);
    renderBackground();
  }
  window.addEventListener('blur',onOverlayBlur);

  function renderBackground() {
    const transparent = backgroundAlpha < 1;
    box.classList.toggle('transparent',transparent);
    box.classList.toggle('dragging',!!dragging);
    const intro=transparent && (hovered || Date.now()<introUntil);
    box.classList.toggle('intro',intro);
    // Keep a faint background initially for 20 seconds, while hovered, and 5 seconds after leaving.
    const alpha = transparent ? ((dragging || intro) ? Math.min(backgroundAlpha,0.18) : 0) : backgroundAlpha;
    box.style.setProperty("--caption-background-alpha", String(alpha));
  }
  function startFaintBackgroundPeriod(duration=5000) {
    introUntil=Math.max(introUntil,Date.now()+duration);
    clearTimeout(introTimer);
    introTimer=setTimeout(()=>{introUntil=0;introTimer=null;renderBackground()},Math.max(0,introUntil-Date.now()));
  }
  function applyOpacity(value) {
    const wasTransparent=backgroundAlpha<1;
    backgroundAlpha = typeof value === "number" && Number.isFinite(value) ? clamp(value, 0, 1) : 1;
    if(backgroundAlpha<1 && !wasTransparent) {
      startFaintBackgroundPeriod(20000);
    } else if(backgroundAlpha>=1) {
      introUntil=0;clearTimeout(introTimer);introTimer=null;
    }
    renderBackground();
  }

  function onStorageChanged(changes, area) {
    if (area !== "local") return;
    if ("captionOpacity" in changes) applyOpacity(changes.captionOpacity.newValue);
    if("compactCaptions" in changes){compactCaptions=changes.compactCaptions.newValue!==false;refreshHistory()}
    if ("showOriginal" in changes) {
      showOriginal = Boolean(changes.showOriginal.newValue);
      renderEntries();
    }
  }
  chrome.storage?.onChanged?.addListener(onStorageChanged);

  async function initialize() {
    try {
      const stored = await chrome.storage.local.get([LAYOUT_KEY, "showOriginal", "captionOpacity", "compactCaptions"]);
      layout = { ...DEFAULT_LAYOUT, ...(stored[LAYOUT_KEY] || {}) };
      showOriginal = Boolean(stored.showOriginal);
      applyOpacity(stored.captionOpacity);
      compactCaptions=stored.compactCaptions!==false;
    } catch (_) {}
    applyLayout();
    await refreshHistory();
  }

  function teardown() {
    archiveThemeObserver?.disconnect();
    clearTimeout(introTimer);
    window.removeEventListener('blur',onOverlayBlur);
    window.removeEventListener("blur",cancelDrag);
    clearTimeout(refreshTimer);
    clearTimeout(saveTimer);
    resizeObserver.disconnect();
    window.removeEventListener("resize", clampCurrentPosition);
    document.removeEventListener("fullscreenchange", onFullscreenChange);
    document.removeEventListener("webkitfullscreenchange", onFullscreenChange);
    document.removeEventListener("hachi-caption-video-change",clearForVideo);
    chrome.runtime.onMessage.removeListener(onMessage);
    chrome.storage?.onChanged?.removeListener(onStorageChanged);
    host.remove();
    delete window[MARKER];
  }

  initialize();
  window[MARKER] = { teardown };
})();
