const MARKER="edutrack:manual-tab-signin";

// Session storage never holds credentials, user details, tokens, or passwords.
// A new tab has no explicit-sign-in marker. Navigation timing also blocks a
// fresh opener-created tab that copied its opener's sessionStorage.
export function markWebsiteSignIn(browser) {
  try { browser.sessionStorage.setItem(MARKER,"1"); }
  catch { /* Storage-disabled browsers require sign-in after refresh. */ }
}
export function clearWebsiteSignIn(browser) {
  try { browser.sessionStorage.removeItem(MARKER); }
  catch { /* No usable marker. */ }
}
export function canRestoreWebsiteSession(browser) {
  try {
    if(browser.sessionStorage.getItem(MARKER)!=="1")return false;
    const type=browser.performance?.getEntriesByType?.("navigation")?.[0]?.type;
    if(type==="navigate"||type==="prerender"){
      clearWebsiteSignIn(browser);return false;
    }
    return true;
  }catch{return false;}
}
