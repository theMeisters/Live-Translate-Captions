/** A slide-in controller that overlays the current page without resizing it. */
(() => {
  const MARKER = "__liveTranslatePageDrawer";
  const HOST_ID = "live-translate-page-drawer";
  const version = chrome.runtime.getManifest().version;

  const existing = window[MARKER];
  if (existing?.version === version && existing.isCurrent?.()) {
    if (typeof existing.toggle === "function") existing.toggle();
    else existing.close?.();
    return;
  }
  try { existing?.teardown?.(); } catch (_) {}

  function measureHostRightGutter() {
    const isHachiArchive =
      (globalThis.__HACHI_ARCHIVE__?.origins || []).includes(location.origin) ||
      Boolean(document.querySelector("#hachi-translate-settings"));
    if (!isHachiArchive) return 0;
    return Math.min(12, Math.max(0, Math.round(window.innerWidth - document.documentElement.clientWidth)));
  }

  document.getElementById(HOST_ID)?.remove();
  const host = document.createElement("div");
  host.id = HOST_ID;
  host.setAttribute("aria-label", "即時翻譯字幕控制面板");
  host.style.cssText = [
    "all:initial !important",
    "position:fixed !important",
    "z-index:2147483646 !important",
    "inset:0 0 0 auto !important",
    "width:min(420px,calc(100vw - 20px)) !important",
    "height:100vh !important",
    "height:100dvh !important",
    "display:block !important",
    "pointer-events:none !important",
  ].join(";");
  const shadow = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = `
    :host{all:initial;display:block}
    #drawer{--drawer-bg:#33343e;--drawer-line:#f8f8fa40;--drawer-fg:#d3d8e6;--drawer-hover:#595b65;color-scheme:dark}
    #drawer[data-theme="light"]{--drawer-bg:#f4f4f4;--drawer-line:#cdd2db;--drawer-fg:#454545;--drawer-hover:#e6eaf0;color-scheme:light}
    #drawer{position:relative;width:100%;height:100%;overflow:hidden;border-left:1px solid var(--drawer-line);border-radius:18px 0 0 18px;background:var(--drawer-bg);pointer-events:auto;transform:translateX(100%);transition:transform .38s cubic-bezier(.22,1,.36,1);filter:drop-shadow(-10px 0 24px rgba(0,0,0,.42))}
    :host(.open) #drawer{transform:translateX(0)}
    #close{position:absolute;z-index:1;top:14px;right:calc(16px - var(--host-rg,0px));width:30px;height:30px;display:grid;place-items:center;padding:0;border:1px solid transparent;border-radius:10px;background:transparent;color:var(--drawer-fg);font:22px/1 Arial,sans-serif;cursor:pointer;opacity:.72}
    #close:hover{background:var(--drawer-hover);border-color:var(--drawer-line);box-shadow:inset 0 1px 0 #ffffff29;opacity:1}
    iframe{display:block;width:100%;height:100%;border:0;background:var(--drawer-bg)}
  `;
  const initialRg = measureHostRightGutter();
  const drawer = document.createElement("section");
  drawer.id = "drawer";
  drawer.style.setProperty("--host-rg", `${initialRg}px`);
  const closeButton = document.createElement("button");
  closeButton.id = "close";
  closeButton.type = "button";
  closeButton.setAttribute("aria-label", "關閉控制面板");
  closeButton.title = "關閉";
  closeButton.textContent = "×";
  const frame = document.createElement("iframe");
  frame.title = "即時翻譯字幕控制面板";
  frame.src = `${chrome.runtime.getURL("popup/popup.html")}?drawer=1&rg=${initialRg}`;
  const frameOrigin = new URL(frame.src).origin;
  // Chrome propagates the embedding frame's color scheme to its media queries.
  const systemDark = matchMedia("(prefers-color-scheme: dark)");
  const onArchive = (globalThis.__HACHI_ARCHIVE__?.origins || []).includes(location.origin) ||
    Boolean(document.querySelector("#hachi-translate-settings"));
  function syncTheme() {
    const theme = onArchive && document.documentElement.dataset.theme;
    drawer.dataset.theme = theme === "light" || theme === "dark" ? theme : systemDark.matches ? "dark" : "light";
  }
  const themeObserver = new MutationObserver(syncTheme);
  if (onArchive) themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  systemDark.addEventListener("change", syncTheme);
  syncTheme();
  drawer.append(closeButton, frame);
  shadow.append(style, drawer);

  function syncDrawerMetrics() {
    const rg = measureHostRightGutter();
    drawer.style.setProperty("--host-rg", `${rg}px`);
    try {
      frame.contentWindow?.postMessage({ type: "drawerMetrics", rightGutter: rg }, frameOrigin);
    } catch (_) {}
  }

  closeButton.addEventListener("click", close);
  frame.addEventListener("load", syncDrawerMetrics);
  window.addEventListener("resize", syncDrawerMetrics, { passive: true });
  document.documentElement.appendChild(host);
  document.addEventListener("pointerdown", onPagePointerDown, true);
  requestAnimationFrame(open);

  function open() {
    syncDrawerMetrics();
    host.classList.add("open");
    host.style.setProperty("pointer-events", "auto", "important");
  }

  function close() {
    host.classList.remove("open");
    host.style.setProperty("pointer-events", "none", "important");
  }

  function toggle() {
    if (host.classList.contains("open")) close();
    else open();
  }

  function onPagePointerDown(event) {
    if (!host.classList.contains("open") || event.composedPath().includes(host)) {
      return;
    }

    close();
  }

  function teardown() {
    themeObserver.disconnect();
    systemDark.removeEventListener("change", syncTheme);
    window.removeEventListener("resize", syncDrawerMetrics);
    document.removeEventListener("pointerdown", onPagePointerDown, true);
    host.remove();
    delete window[MARKER];
  }

  function isCurrent() { try { return !!chrome.runtime.id && chrome.runtime.getManifest().version === version; } catch (_) { return false; } }
  window[MARKER] = { open, close, toggle, teardown, version, isCurrent };
})();
