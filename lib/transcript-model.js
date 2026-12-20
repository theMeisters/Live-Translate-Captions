/** Shared, DOM-free transcript presentation. Also injected before captions.js. */
(() => {
  function groupEntries(entries, showOriginal) {
    const groups = [], paired = new Map();
    for (let i=0;i<entries.length;i++) {
      const entry=entries[i];
      if (!entry?.text || (entry.side==='input' && !showOriginal)) continue;
      // Only an explicit server turn may combine languages. Continuous streams
      // have independent boundaries: never infer a sentence match from punctuation.
      const key=entry.groupId || entry.id || `legacy:${entry.at}:${entry.side}:${i}`;
      let group=entry.groupId ? paired.get(key) : null;
      if (!group) {
        group={id:key, original:'',translated:'',draft:false,mediaTime:null};
        groups.push(group);
        if(entry.groupId) paired.set(key,group);
      }
      const field=entry.side==='input'?'original':'translated';
      group[field]+=(group[field]?'\n':'')+entry.text;
      group.draft ||= !!entry.draft;
      if(Number.isFinite(entry.mediaTime)) group.mediaTime=group.mediaTime===null?entry.mediaTime:Math.min(group.mediaTime,entry.mediaTime);
    }
    return groups;
  }
  // Review cards combine explicit turns, or short chronological blocks for
  // continuous streams. Block grouping is presentation, not sentence alignment.
  function groupReviewEntries(entries) {
    const groups=[], turns=new Map();
    for(const entry of entries) {
      if(!entry?.text) continue;
      let group=entry.groupId ? turns.get(entry.groupId) : null;
      const last=groups.at(-1);
      const near=last && !last.explicit && last.epoch===(entry.mediaEpoch || null) &&
        Number.isFinite(last.at) && Number.isFinite(entry.at) && entry.at-last.at>=0 && entry.at-last.at<=12000;
      if(!entry.groupId && near && ((entry.side==='input' && !last.translated) || (entry.side!=='input' && last.original))) group=last;
      if(!group) {
        group={id:entry.groupId || entry.id || 'review-'+groups.length,original:'',translated:'',mediaTime:null,replayEntryId:null,
          at:entry.at,epoch:entry.mediaEpoch || null,explicit:!!entry.groupId};
        groups.push(group);if(entry.groupId)turns.set(entry.groupId,group);
      }
      const field=entry.side==='input'?'original':'translated';
      group[field]+=(group[field]?'\n':'')+entry.text;
      if(entry.id && Number.isFinite(entry.mediaTime) && (group.mediaTime===null || entry.mediaTime<group.mediaTime)) {
        group.mediaTime=entry.mediaTime;group.replayEntryId=entry.id;
      }
    }
    return groups;
  }
  function formatTime(seconds) {
    if(!Number.isFinite(seconds) || seconds<0) return '無時間';
    const total=Math.floor(seconds), h=Math.floor(total/3600),m=Math.floor(total%3600/60),s=total%60;
    return (h?h+':'+String(m).padStart(2,'0'):String(m))+':'+String(s).padStart(2,'0');
  }
  function statusLabel(state,running,now=Date.now()) {
    if(!running) return state?.phase==='failed'?'翻譯已停止：發生錯誤':'準備就緒';
    const phase=state?.phase;
    if(phase==='connecting') return '連線中…';
    if(phase==='disconnected'||phase==='error') return '連線異常，正在重新連線…';
    if(phase==='failed') return '翻譯發生錯誤';
    if(phase==='translating' && now-(state.updatedAt||0)<5000) return '翻譯中';
    return '已連線，等待語音';
  }
  globalThis.LiveCaptionModel={groupEntries,groupReviewEntries,formatTime,statusLabel};
})();
