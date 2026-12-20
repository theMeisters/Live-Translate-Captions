/** Keep the quick path; retry once only for a transient Chrome capture state. */
export async function captureAuthorizedLabTab(tabId,requestPicker,{wait=()=>new Promise(resolve=>setTimeout(resolve,150))}={}) {
 const attempts=[];
 async function note(path){try{await chrome.storage?.session?.set({labCaptureDiagnostic:{at:Date.now(),version:chrome.runtime?.getManifest?.().version||'',path,attempts}});}catch{}}
 for(let attempt=0;attempt<2;attempt++){
  try{
   const streamId=await chrome.tabCapture.getMediaStreamId({targetTabId:tabId});
   if(!streamId)throw Error('Empty capture stream ID');
   await note(attempt?'quick-retry':'quick');return {streamId,windowId:null,captureSource:'tab'};
  }catch(error){
   const message=String(error?.message||error).slice(0,300);
   attempts.push({attempt:attempt+1,error:message});
   const transient=/not active|not ready|pending|temporar|internal error|could not be captured/i.test(message)&&!/not been invoked|activeTab|permission|not allowed|active stream|already captur/i.test(message);
   if(attempt||!transient)break;
   await wait();
  }
 }
 const requiresInvocation=attempts.some(item=>/not been invoked|activeTab|permission|not allowed/i.test(item.error));
 await note(requiresInvocation?'picker-needs-extension-invocation':'picker');
 const result=await requestPicker({requiresInvocation});return {...result,captureSource:'desktop'};
}
