import { Camera, Crop, ExternalLink, RefreshCw, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";

export function PopupApp() {
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);

  async function loadQueueCount() {
    if (!chrome.runtime?.sendMessage) return;
    chrome.runtime.sendMessage({ type: "MINDSPACE_GET_QUEUE_COUNT" }, (res?: { pending?: number }) => {
      if (typeof res?.pending === "number") setPendingCount(res.pending);
    });
  }

  useEffect(() => {
    void loadQueueCount();
  }, []);

  function triggerCapture(mode: "page" | "snip") {
    chrome.runtime?.sendMessage({ type: "MINDSPACE_POPUP_TRIGGER", mode }, () => {
      window.close();
    });
  }

  function handleSyncNow() {
    setSyncing(true);
    chrome.runtime?.sendMessage(
      { type: "MINDSPACE_SYNC_NOW" },
      (res?: { remaining?: number }) => {
        if (typeof res?.remaining === "number") setPendingCount(res.remaining);
        setSyncing(false);
      },
    );
  }

  return (
    <div className="space-y-3 p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="grid size-7 place-items-center rounded-lg bg-indigo-500/20 text-indigo-400">
            <Sparkles className="size-4" />
          </div>
          <div>
            <p className="text-[13px] font-semibold text-white">MindSpace AI</p>
            <p className="text-[10.5px] text-slate-400">Zero-Tab Capture Companion</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => triggerCapture("page")}
          className="flex flex-col items-start gap-1 rounded-xl border border-white/10 bg-[#111625] p-3 text-left hover:border-indigo-500/50"
        >
          <Camera className="size-4 text-indigo-400" />
          <span className="text-[12px] font-medium text-white">Capture Page</span>
          <span className="text-[10px] text-slate-400">Alt + B</span>
        </button>

        <button
          type="button"
          onClick={() => triggerCapture("snip")}
          className="flex flex-col items-start gap-1 rounded-xl border border-white/10 bg-[#111625] p-3 text-left hover:border-indigo-500/50"
        >
          <Crop className="size-4 text-emerald-400" />
          <span className="text-[12px] font-medium text-white">Region Snip</span>
          <span className="text-[10px] text-slate-400">Alt + Shift + B</span>
        </button>
      </div>

      <div className="flex items-center justify-between rounded-xl border border-white/10 bg-[#111625] px-3 py-2 text-[11.5px]">
        <span className="text-slate-300">Offline Queue: {pendingCount} pending</span>
        <button
          type="button"
          disabled={syncing}
          onClick={handleSyncNow}
          className="inline-flex items-center gap-1 text-indigo-400 hover:text-indigo-300"
        >
          <RefreshCw className={syncing ? "size-3 animate-spin" : "size-3"} />
          <span>Sync</span>
        </button>
      </div>

      <a
        href="http://localhost:3000"
        target="_blank"
        rel="noreferrer"
        className="flex items-center justify-center gap-1.5 rounded-xl bg-indigo-500 py-2 text-[12px] font-semibold text-white hover:bg-indigo-400"
      >
        <span>Open MindSpace Workspace</span>
        <ExternalLink className="size-3.5" />
      </a>
    </div>
  );
}
