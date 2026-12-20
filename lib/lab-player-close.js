/** Cancel pending capture, and stop only a run owned by the closing LAB tab. */
export async function closeLabTranslation(tabId, {invalidate, cancelPicker, getOwner, isCurrent, stop}) {
 const epoch=invalidate(tabId);
 cancelPicker(tabId);
 if(await getOwner()!==tabId || (isCurrent&&!isCurrent(tabId,epoch)))return {stopped:false};
 await stop();return {stopped:true};
}
