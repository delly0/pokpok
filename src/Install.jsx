import React, { useEffect, useState } from "react";

// Add to Home Screen. Android and desktop Chrome give a real install prompt; iPhone needs the Share menu.
export function useInstall() {
  const [evt, setEvt] = useState(null);
  const [installed, setInstalled] = useState(false);
  useEffect(() => {
    const onPrompt = (e) => {
      e.preventDefault();
      setEvt(e);
    };
    const onInstalled = () => setInstalled(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);
  let standalone = false;
  try {
    standalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
  } catch {
    /* unknown */
  }
  const ios = typeof navigator !== "undefined" && /iphone|ipad|ipod/i.test(navigator.userAgent);
  return {
    standalone: standalone || installed,
    ios,
    canPrompt: !!evt,
    prompt: async () => {
      if (!evt) return;
      evt.prompt();
      try {
        await evt.userChoice;
      } catch {
        /* dismissed */
      }
      setEvt(null);
    },
  };
}

export function InstallPanel({ install }) {
  if (install.standalone) return null;
  return (
    <div className="panel">
      <h3>Install pokpok</h3>
      <p className="muted small">Put pokpok on your home screen so it opens like an app. On iPhone this is also needed for push alerts. Long-press the icon for quick links to Calendar, Preorders and Collection.</p>
      {install.canPrompt ? (
        <button className="btn" onClick={install.prompt}>Install app</button>
      ) : install.ios ? (
        <p className="small">Tap the Share button in Safari, then <strong>Add to Home Screen</strong>.</p>
      ) : (
        <p className="small">In your browser menu choose <strong>Install app</strong> or <strong>Add to Home Screen</strong>.</p>
      )}
    </div>
  );
}
