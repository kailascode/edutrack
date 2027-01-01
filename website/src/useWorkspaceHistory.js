import { useCallback, useEffect, useRef } from "react";

const MARKER = "edutrackWorkspaceNavigation";
let nextWorkspaceScope = 0;

function stateObject(state) {
  return state && typeof state === "object" && !Array.isArray(state) ? state : {};
}

// Every mount gets a new private, non-account-identifying scope. Ignore old
// entries from other workspaces, previous sign-ins, and unrelated history.
export function createWorkspaceHistory(browser, role, sections, onNavigate) {
  const history = browser.history;
  const allowed = new Set(["Home", ...sections]);
  const scope = ++nextWorkspaceScope + ":" + Date.now();
  let current = "Home";
  let disposed = false;

  function ownMarker() {
    const marker = history.state?.[MARKER];
    return marker?.scope === scope && marker.role === role ? marker : null;
  }

  function save(method, page) {
    const state = { ...stateObject(history.state), [MARKER]: { scope, role, page } };
    try {
      history[method](state, "", browser.location.href);
      return true;
    } catch {
      // The on-screen navigation remains usable if a browser disables its
      // History API (e.g. an embedded or heavily restricted browser).
      return false;
    }
  }

  function show(page) {
    if (current === page) return;
    current = page;
    onNavigate(page);
  }

  function onPop(event) {
    const marker = event.state?.[MARKER];
    if (marker?.scope === scope && marker.role === role && allowed.has(marker.page)) {
      show(marker.page);
    } else {
      // Do not reinsert a Home entry or intercept navigation away from the
      // site. If this is a same-document older entry, display Home instead.
      show("Home");
    }
  }

  // Mark the existing Home entry without adding an artificial back step.
  save("replaceState", "Home");
  browser.addEventListener("popstate", onPop);

  function navigate(page) {
    if (disposed || !allowed.has(page) || page === current) return;
    const marker = ownMarker();
    if (page === "Home" && marker && marker.page !== "Home") {
      // The section was pushed from Home. Returning to that existing Home
      // entry means the browser's Forward button remains meaningful.
      history.back();
      return;
    }
    if (page !== "Home") {
      // If a same-document pop landed on an unrelated entry, establish a
      // fresh Home entry before pushing a section, without changing its data.
      if (!marker) save("replaceState", "Home");
      save(current === "Home" || !marker ? "pushState" : "replaceState", page);
    }
    show(page);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    browser.removeEventListener("popstate", onPop);
    if (ownMarker()) {
      const { [MARKER]: ignored, ...state } = stateObject(history.state);
      void ignored;
      try { history.replaceState(state, "", browser.location.href); }
      catch { /* The old marker is scoped and cannot restore another login. */ }
    }
  }
  return { navigate, dispose };
}

export default function useWorkspaceHistory(role, sections, onNavigate) {
  const callbackRef = useRef(onNavigate);
  const controllerRef = useRef(null);
  const sectionKey = sections.join("\u0000");
  useEffect(() => { callbackRef.current = onNavigate; }, [onNavigate]);
  useEffect(() => {
    const controller = createWorkspaceHistory(window, role, sectionKey.split("\u0000").filter(Boolean), page => callbackRef.current(page));
    controllerRef.current = controller;
    return () => { controller.dispose(); controllerRef.current = null; };
  }, [role, sectionKey]);
  return useCallback(page => {
    if (controllerRef.current) controllerRef.current.navigate(page);
    else callbackRef.current(page);
  }, []);
}
