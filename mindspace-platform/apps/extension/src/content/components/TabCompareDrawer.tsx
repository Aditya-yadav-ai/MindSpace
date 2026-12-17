import { Layers, LoaderCircle, Plus, X } from "lucide-react";
import { useState } from "react";

import type { AdditionalTabContext } from "@mindspace/shared";

import type { BrowserTabSummary } from "../../background/tab-utils.js";
import { extractTabTextViaExtension, listOpenTabsViaExtension } from "../../lib/api-client.js";

const MAX_ADDITIONAL_TABS = 3;

export function TabCompareDrawer({
  attachedTabs,
  onChangeAttachedTabs,
}: {
  attachedTabs: Array<AdditionalTabContext & { tabId?: number | undefined }>;
  onChangeAttachedTabs: (
    next: Array<AdditionalTabContext & { tabId?: number | undefined }>,
  ) => void;
}) {
  const [open, setOpen] = useState(false);
  const [loadingTabs, setLoadingTabs] = useState(false);
  const [extractingId, setExtractingId] = useState<number | null>(null);
  const [availableTabs, setAvailableTabs] = useState<BrowserTabSummary[]>([]);

  async function toggleOpen() {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen) {
      setLoadingTabs(true);
      const tabs = await listOpenTabsViaExtension();
      setAvailableTabs(tabs.filter((t) => !t.active));
      setLoadingTabs(false);
    }
  }

  async function toggleTabSelection(tab: BrowserTabSummary, checked: boolean) {
    if (!checked) {
      onChangeAttachedTabs(attachedTabs.filter((a) => a.url !== tab.url));
      return;
    }

    if (attachedTabs.length >= MAX_ADDITIONAL_TABS) return;

    setExtractingId(tab.id);
    const extracted = await extractTabTextViaExtension(tab.id);
    setExtractingId(null);

    const resolved: AdditionalTabContext & { tabId?: number | undefined } = extracted
      ? { ...extracted, tabId: tab.id }
      : {
          title: tab.title,
          url: tab.url,
          excerpt: tab.title,
          tabId: tab.id,
        };

    onChangeAttachedTabs([
      ...attachedTabs.filter((a) => a.url !== resolved.url),
      resolved,
    ]);
  }

  return (
    <div className="relative shrink-0">
      <button
        type="button"
        data-testid="compare-tabs-trigger"
        onClick={() => void toggleOpen()}
        title="Compare open browser tabs"
        className={
          attachedTabs.length > 0
            ? "inline-flex items-center gap-1 rounded-full border border-indigo-400/50 bg-indigo-500/20 px-2.5 py-1 text-[11px] font-medium text-indigo-200 hover:bg-indigo-500/30"
            : "inline-flex items-center gap-1 rounded-full border border-white/10 bg-[#111625] px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-white/25 hover:text-white"
        }
      >
        {attachedTabs.length > 0 ? <Layers className="size-3" /> : <Plus className="size-3" />}
        <span>{attachedTabs.length > 0 ? `${attachedTabs.length} Tabs` : "Tabs"}</span>
      </button>

      {open && (
        <div
          data-testid="compare-tabs-popover"
          className="absolute right-0 top-9 z-50 w-72 rounded-xl border border-white/15 bg-[#111625] p-3 shadow-2xl"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-semibold text-white">
              Compare Open Tabs (max {MAX_ADDITIONAL_TABS})
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close tabs picker"
              className="grid size-5 place-items-center rounded text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <X className="size-3" />
            </button>
          </div>

          {loadingTabs ? (
            <div className="flex items-center gap-2 py-3 text-[12px] text-slate-400">
              <LoaderCircle className="size-3.5 animate-spin text-indigo-400" />
              <span>Reading open tabs...</span>
            </div>
          ) : availableTabs.length === 0 ? (
            <div className="rounded-lg border border-dashed border-white/10 px-2.5 py-3 text-center text-[11.5px] text-slate-400">
              No other http/https tabs open in this window.
            </div>
          ) : (
            <div className="max-h-44 space-y-1.5 overflow-y-auto pr-0.5">
              {availableTabs.map((tab) => {
                const isSelected = attachedTabs.some((a) => a.url === tab.url);
                const disableNew = !isSelected && attachedTabs.length >= MAX_ADDITIONAL_TABS;
                return (
                  <label
                    key={tab.id}
                    className="flex cursor-pointer items-center gap-2 rounded-lg border border-white/5 bg-[#090d16]/70 px-2.5 py-1.5 text-[11.5px] text-slate-200 hover:border-white/15"
                  >
                    <input
                      type="checkbox"
                      data-testid="compare-tab-checkbox"
                      checked={isSelected}
                      disabled={disableNew || extractingId === tab.id}
                      onChange={(e) => void toggleTabSelection(tab, e.target.checked)}
                      className="size-3.5 accent-indigo-500"
                    />
                    <span className="min-w-0 flex-1 truncate" title={tab.title}>
                      {tab.title}
                    </span>
                    {extractingId === tab.id && (
                      <LoaderCircle className="size-3 shrink-0 animate-spin text-indigo-400" />
                    )}
                  </label>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
