/** Replace stale DOM listeners without trying to reuse a destroyed extension context. */
(() => {
 if(!(globalThis.__HACHI_ARCHIVE__?.origins || []).includes(location.origin)||window.top!==window)return;
 document.dispatchEvent(new Event('hachi-launcher-replace'));
 const button=document.querySelector('#hachi-translate-start'),settings=document.querySelector('#hachi-translate-settings'),status=document.querySelector('#translation-launch-status');
 if(!button||!settings)return;
 let running=false,busy=false,alive=true,operationVersion=0;
 const pane=document.querySelector('#watch-pane');
 button.dataset.extensionReady=settings.dataset.extensionReady='1.9.18';
 if(/Extension context invalidated|插件已重新載入/i.test(status?.textContent||''))notice('');
 function notice(text){if(status){status.textContent=text||'';status.hidden=!text;}}
 function render(){button.disabled=busy;button.textContent=busy?'處理中…':running?'停止翻譯':'啟用翻譯';}
 function teardown(){
  alive=false;document.removeEventListener('click',click,true);document.removeEventListener('hachi-launcher-replace',teardown);
  closeObserver?.disconnect();
  try{chrome.runtime.onMessage.removeListener(message);}catch{}
 }
 function failed(error){
  const text=String(error?.message||error);
  if(/Extension context invalidated|extension.*invalidated/i.test(text)){
   teardown();delete button.dataset.extensionReady;delete settings.dataset.extensionReady;busy=false;render();
   notice('插件已重新載入，請重新整理 Archive，再用快捷鍵或工具列開啟插件。');
  }else notice(text);
 }
 async function click(event){
  if(!event.isTrusted||event.button!==0||!alive)return;
  const anchor=event.target.closest('a.video-cover, a.song-tile, a#recent-stream-preview');
  if(anchor&&(running||busy)&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey){
   try{const url=new URL(anchor.href),id=url.hostname==='youtu.be'?url.pathname.slice(1):/(^|\.)youtube\.com$/.test(url.hostname)?url.searchParams.get('v')||url.pathname.match(/^\/(?:live|embed)\/([^/]+)/)?.[1]:'';
    const oldId=new URLSearchParams(location.hash.slice(1)).get('watch');
    if(/^[\w-]{11}$/.test(id||'')&&id!==oldId){document.dispatchEvent(new CustomEvent('hachi-caption-video-change',{detail:{id}}));chrome.runtime.sendMessage({target:'sw',type:'labVideoSwitch',id,title:anchor.closest('.card')?.querySelector('h3')?.textContent||''}).then(result=>{if(!result?.ok)throw Error(result?.error||'切換影片翻譯失敗');}).catch(failed);}
   }catch{}
  }
  if(event.target.closest('#watch-close')){stopForClosedPlayer();return;}
  const target=event.target.closest('#hachi-translate-start, #hachi-translate-settings');if(!target||busy)return;
  event.preventDefault();event.stopImmediatePropagation();busy=true;render();notice('');
  const operation=++operationVersion;
  try{
   const type=target===settings?'labSettings':running?'labStop':'labStart';
   const result=await chrome.runtime.sendMessage({target:'sw',type});if(!alive||operation!==operationVersion)return;
   if(!result?.ok)throw Error(result?.error||'插件未回應，請重新載入插件與網頁。');
   if(type==='labStart')running=true;else if(type==='labStop')running=false;notice('');
  }catch(error){if(alive&&operation===operationVersion)failed(error);}finally{if(alive&&operation===operationVersion){busy=false;render();}}
 }
 async function stopForClosedPlayer(){
  const operation=++operationVersion;running=false;busy=false;render();notice('');
  try{const result=await chrome.runtime.sendMessage({target:'sw',type:'labPlayerClosed'});if(alive&&operation===operationVersion&&!result?.ok)throw Error(result?.error||'停止翻譯失敗');}
  catch(error){if(alive&&operation===operationVersion)failed(error);}
 }
 function message(value){
  if(!alive)return;
  if(value?.target==='labLauncher'){if(value.running&&pane?.hidden){stopForClosedPlayer();return;}running=!!value.running;if(running)notice('');render();}
  if(value?.target==='captions'&&(value.type==='teardown'||value.running===false)){running=false;render();}
 }
 document.addEventListener('click',click,true);document.addEventListener('hachi-launcher-replace',teardown);
 const closeObserver=typeof MutationObserver==='function'&&pane?new MutationObserver(()=>{if(alive&&pane.hidden)stopForClosedPlayer();}):null;
 closeObserver?.observe(pane,{attributes:true,attributeFilter:['hidden']});
 chrome.runtime.onMessage.addListener(message);
 (async()=>{try{const result=await chrome.runtime.sendMessage({target:'sw',type:'labState'});if(alive&&result?.ok){running=!!result.running;if(running||/Extension context invalidated|插件已重新載入/i.test(status?.textContent||''))notice('');render();}}catch(error){if(alive)failed(error);}})();
})();
