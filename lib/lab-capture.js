// A document, rather than the service worker, owns Chrome's picker.
const requests=new Map();
let listening=false;
export function closeLabCaptureWindow(id){if(id!=null)return chrome.windows.remove(id).catch(()=>{});}
function fail(nonce,error){
 const request=requests.get(nonce);if(!request)return;
 requests.delete(nonce);clearTimeout(request.timer);closeLabCaptureWindow(request.windowId);request.reject(Error(error));
}
export function cancelLabAudioCapture(tabId){for(const [nonce,request]of requests)if(request.tabId===tabId)fail(nonce,'播放器已關閉，已取消啟動翻譯。');}
export function requestLabAudioCapture(tabId=null,reason={}){
 if(!listening){listening=true;chrome.windows.onRemoved.addListener(id=>{for(const [nonce,request]of requests)if(request.windowId===id)fail(nonce,'已取消分頁音訊分享。');});}
 return new Promise((resolve,reject)=>{
  const nonce=crypto.randomUUID(),request={resolve,reject,windowId:null,tabId};
  request.timer=setTimeout(()=>fail(nonce,'分頁分享已逾時，請重新啟用翻譯。'),120000);requests.set(nonce,request);
  chrome.windows.create({url:chrome.runtime.getURL('lab-capture.html')+'#'+nonce+(reason.requiresInvocation?'?first=1':''),type:'popup',width:760,height:680,focused:true})
   .then(window=>{if(requests.has(nonce))request.windowId=window.id;else closeLabCaptureWindow(window.id);})
   .catch(error=>fail(nonce,error.message));
 });
}
export function handleLabCaptureMessage(message,sender){
 if(sender.id!==chrome.runtime.id||sender.url?.split('#')[0]!==chrome.runtime.getURL('lab-capture.html'))throw Error('分享視窗來源不符');
 const request=requests.get(message.nonce);if(!request)throw Error('分頁分享請求已結束。');
 if(request.windowId!=null&&sender.tab?.windowId!=null&&sender.tab.windowId!==request.windowId)throw Error('分享視窗不符');
 if(message.type==='labCaptureHeartbeat')return {waiting:true};
 if(message.error||!message.audio||typeof message.streamId!=='string'||!message.streamId){fail(message.nonce,message.error||'請勾選分享分頁音訊。');return {accepted:false};}
 requests.delete(message.nonce);clearTimeout(request.timer);
 request.resolve({streamId:message.streamId,windowId:request.windowId});return {accepted:true};
}
