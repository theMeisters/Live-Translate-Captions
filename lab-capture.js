const [nonce,flags]=location.hash.slice(1).split('?'),status=document.querySelector('#capture-status'),choose=document.querySelector('#choose');
if(flags==='first=1') status.textContent='Chrome 尚未允許這個分頁直接擷取音訊。請選擇目前的 HACHI 分頁並分享音訊；也可先點一次工具列插件圖示，再使用網頁按鈕。';
let picker=null,done=false;
const heartbeat=setInterval(()=>chrome.runtime.sendMessage({target:'sw',type:'labCaptureHeartbeat',nonce}).catch(()=>{}),15000);
async function report(result){
 if(done)return;done=true;clearInterval(heartbeat);
 try{await chrome.runtime.sendMessage({target:'sw',type:'labCaptureResult',nonce,...result});}
 catch(error){status.textContent=error.message;return;}
 if(result.error)window.close();else status.textContent='正在啟動翻譯…';
}
function select(){
 if(picker!==null||done)return;choose.disabled=true;
 try{picker=chrome.desktopCapture.chooseDesktopMedia(['tab','audio'],(streamId,options)=>{
  picker=null;
  if(chrome.runtime.lastError){status.textContent=chrome.runtime.lastError.message;choose.disabled=false;return;}
  if(!streamId)return report({error:'已取消分頁音訊分享。'});
  if(!options?.canRequestAudioTrack)return report({error:'請選擇 LAB 分頁並勾選分享分頁音訊。'});
  report({streamId,audio:true});
 });}catch(error){status.textContent=error.message;choose.disabled=false;}
}
choose.onclick=select;
document.querySelector('#cancel').onclick=()=>{if(picker!==null)chrome.desktopCapture.cancelChooseDesktopMedia(picker);report({error:'已取消分頁音訊分享。'});};
select();
