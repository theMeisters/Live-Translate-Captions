/** Immutable context for one archive playback selection. */
export function mediaSegment(context) {
 if(!context || !/^[\w-]{11}$/.test(context.id||''))return null;
 return {key:'youtube:'+context.id,url:'https://www.youtube.com/watch?v='+context.id,title:context.title||'HACHI',thumbnailUrl:'https://i.ytimg.com/vi/'+context.id+'/mqdefault.jpg'};
}
export function acceptsMediaPayload(payload,context) {
 if(payload?.direction!=='tab'||!context)return true;
 return payload.mediaContext?.token===context.token && payload.mediaContext?.id===context.id;
}
