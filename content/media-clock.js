/** Track the active top-frame media clock; no audio or page text is recorded. */
(() => {
  const KEY='__liveCaptionMediaClock';
  const newEpoch=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
  window[KEY]?.teardown();
  let current=null, epoch=newEpoch(), lastHref=location.href;
  let lastTime=null,lastAt=0,dead=false,labWasActive=false,lastSelection=new URLSearchParams(location.hash.slice(1)).get('watch');
  const isLab=(globalThis.__HACHI_ARCHIVE__?.hosts || []).includes(location.hostname);
  function sample() {
    if(dead) return;
    const bridge=isLab && document.querySelector('#hachi-player-clock');
    if(bridge) {
      if(labWasActive && document.querySelector('#watch-pane')?.hidden) {
        labWasActive=false;
        chrome.runtime.sendMessage({target:'sw',type:'labPlayerClosed'}).catch(()=>{});
      }
      const selection=new URLSearchParams(location.hash.slice(1)).get("watch");
      if(selection&&selection!==lastSelection){lastSelection=selection;document.dispatchEvent(new CustomEvent("hachi-caption-video-change",{detail:{id:selection}}));chrome.runtime.sendMessage({target:"sw",type:"labVideoSwitch",id:selection,title:document.querySelector("#watch-title")?.textContent||""}).catch(()=>{});}
      const d=bridge.dataset;
      if(selection&&d.videoId!==selection)return;
      if(d.active!=='true' || Date.now()-Number(d.at)>4000 || !/^[\w-]{11}$/.test(d.videoId||'')) return;
      const time=Number(d.time),duration=Number(d.duration),rate=Number(d.rate);
      if(!Number.isFinite(time)||time<0||!Number.isFinite(rate))return;
      labWasActive=true;
      chrome.runtime.sendMessage({target:'sw',type:'mediaClock',clock:{url:'https://www.youtube.com/watch?v='+d.videoId,title:d.title,
        currentTime:time,duration:duration||null,paused:d.paused==='true',rate,at:Number(d.at),epoch:'lab-'+d.epoch,live:!duration}}).catch(()=>{});
      return;
    }
    const videos=[...document.querySelectorAll('video,audio')].filter(v=>Number.isFinite(v.currentTime));
    videos.sort((a,b)=>Number(!b.paused)-Number(!a.paused) || (b.clientWidth*b.clientHeight)-(a.clientWidth*a.clientHeight));
    const media=videos[0];
    if(!media) return;
    const now=Date.now();
    const expected=lastTime===null?media.currentTime:lastTime+(current?.paused?0:(now-lastAt)/1000*(current?.playbackRate||1));
    if(media!==current || location.href!==lastHref || Math.abs(media.currentTime-expected)>2) epoch=newEpoch();
    current=media;lastHref=location.href;lastTime=media.currentTime;lastAt=now;
    const duration=Number.isFinite(media.duration)?media.duration:null;
    chrome.runtime.sendMessage({target:'sw',type:'mediaClock',clock:{url:location.href,currentTime:media.currentTime,
      duration,paused:media.paused,rate:media.playbackRate,at:now,epoch,live:duration===null}}).catch(()=>{});
  }
  function selectionAnnounced(event){if(/^[\w-]{11}$/.test(event?.detail?.id||''))lastSelection=event.detail.id;}
  document.addEventListener("hachi-caption-video-change",selectionAnnounced);
  function onSeek(){epoch=newEpoch();lastTime=null;sample()}
  const events=['play','pause','ratechange','loadedmetadata'];
  for(const event of events) document.addEventListener(event,sample,true);
  document.addEventListener('seeked',onSeek,true);
  const timer=setInterval(sample,750);
  function listener(msg){if(msg?.target==='mediaClock' && msg.type==='teardown') teardown()}
  chrome.runtime.onMessage.addListener(listener);
  function teardown(){dead=true;document.removeEventListener('hachi-caption-video-change',selectionAnnounced);clearInterval(timer);for(const e of events)document.removeEventListener(e,sample,true);document.removeEventListener('seeked',onSeek,true);chrome.runtime.onMessage.removeListener(listener);delete window[KEY]}
  window[KEY]={teardown};sample();
})();
