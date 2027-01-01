const MARKER="edutrack:manual-tab-signin";
// Non-secret account identifier only; never credentials, tokens or passwords.
// A fresh tab always requires manual login. A reload can restore only the
// exact account explicitly signed in to that tab, not another tab's account.
export function markWebsiteSignIn(browser, accountId) {
  try { if(typeof accountId==="string" && accountId.length>1)browser.sessionStorage.setItem(MARKER,accountId);else clearWebsiteSignIn(browser); }
  catch { /* Storage-disabled browsers require sign-in after refresh. */ }
}
export function clearWebsiteSignIn(browser) {
  try { browser.sessionStorage.removeItem(MARKER); }
  catch { /* No usable marker. */ }
}
export function websiteSessionAccount(browser) {
  try { const id=browser.sessionStorage.getItem(MARKER);return typeof id==="string"&&id.length>1?id:null; }
  catch {return null;}
}
export function canRestoreWebsiteSession(browser) {
  try {
    if(!websiteSessionAccount(browser))return false;
    const type=browser.performance?.getEntriesByType?.("navigation")?.[0]?.type;
    if(type==="navigate"||type==="prerender"){
      clearWebsiteSignIn(browser);return false;
    }
    return true;
  }catch{return false;}
}
