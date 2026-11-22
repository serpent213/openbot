import { useEffect, useRef, useState } from "react";
import { onPageResume } from "../lib/resume";

const CHECK_EVERY = 10 * 60_000;

/** True when a waiting worker belongs to the build this page already runs. A reload fetches the new page
 * from the network while the new worker still waits, so there is nothing left to update. */
function runsBuildOf(worker: ServiceWorker): Promise<boolean> {
  const entry = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src;
  if (!entry) return Promise.resolve(false);
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(false), 2000);  // older workers don't answer
    channel.port1.onmessage = (event) => { clearTimeout(timer); resolve(event.data === true); };
    worker.postMessage({ type: "HAS_ENTRY", path: new URL(entry).pathname }, [channel.port2]);
  });
}

/** Optional browser enhancement, never registered in Vite dev or Electron. */
export default function PwaUpdates() {
  const [update, setUpdate] = useState<{ waiting?: ServiceWorker; changed?: boolean } | null>(null);
  const reloadApproved = useRef(false);
  const silent = useRef(false);
  useEffect(() => {
    if (!import.meta.env.PROD || window.openbotDesktop?.isElectron || !window.isSecureContext || !("serviceWorker" in navigator)) return;
    let disposed = false;
    let stopResume = () => {};
    let stopFound = () => {};
    const observed = new Map<ServiceWorker, () => void>();
    let hadController = !!navigator.serviceWorker.controller;
    const changed = () => {
      if (reloadApproved.current) { window.location.reload(); return; }
      if (silent.current) { silent.current = false; hadController = true; return; }
      if (hadController) setUpdate({ changed: true });
      hadController = true;
    };
    navigator.serviceWorker.addEventListener("controllerchange", changed);
    void navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).then((registration) => {
      if (disposed) return;
      const checked = new Set<ServiceWorker>();
      const waiting = () => {
        const worker = registration.waiting;
        if (!worker || checked.has(worker)) return;
        checked.add(worker);
        void runsBuildOf(worker).then((current) => {
          if (disposed || registration.waiting !== worker) return;
          if (!current) { setUpdate({ waiting: worker }); return; }
          silent.current = true;
          worker.postMessage({ type: "ACTIVATE_UPDATE" });
        });
      };
      const found = () => {
        const worker = registration.installing;
        if (!worker || observed.has(worker)) return;
        const state = () => { if (worker.state === "installed") waiting(); };
        worker.addEventListener("statechange", state);
        observed.set(worker, state);
      };
      waiting(); found();
      registration.addEventListener("updatefound", found);
      stopFound = () => registration.removeEventListener("updatefound", found);
      let lastCheck = Date.now();
      const check = () => {
        if (Date.now() - lastCheck < 60_000) return;
        lastCheck = Date.now();
        void registration.update().catch(() => {});
      };
      // Returning to the tab checks at once; a tab that stays in front checks every few minutes.
      const stopListening = onPageResume(check);
      const interval = setInterval(() => {
        if (document.visibilityState === "visible" && navigator.onLine !== false) check();
      }, CHECK_EVERY);
      stopResume = () => { stopListening(); clearInterval(interval); };
    }).catch(() => { /* App stays usable if SW/storage/policy is unavailable. */ });
    return () => {
      disposed = true;
      stopResume(); stopFound();
      for (const [worker, listener] of observed) worker.removeEventListener("statechange", listener);
      navigator.serviceWorker.removeEventListener("controllerchange", changed);
    };
  }, []);
  if (!update) return null;
  return <div role="status" className="fixed bottom-4 right-4 z-50 max-w-sm rounded-ui border border-line bg-surface p-3 text-sm shadow-lg">
    OpenBot update available. Reload when ready.
    <button type="button" className="ml-2 underline" onClick={() => {
      if (!window.confirm("Reload OpenBot? Unsaved forms and attached images will be lost. Text drafts are retained only if local draft storage is enabled and available. Server runs continue.")) return;
      if (update.waiting?.state === "installed") {
        reloadApproved.current = true;
        update.waiting.postMessage({ type: "ACTIVATE_UPDATE" });
      } else window.location.reload();
    }}>Reload to update</button>
  </div>;
}
