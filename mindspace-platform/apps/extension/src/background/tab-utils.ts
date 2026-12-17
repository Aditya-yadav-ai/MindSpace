export interface BrowserTabSummary {
  id: number;
  title: string;
  url: string;
  favIconUrl?: string | undefined;
  active: boolean;
}

export function isHttpOrHttpsUrl(raw?: string): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function filterHttpTabs(
  tabs: Array<{
    id?: number | undefined;
    title?: string | undefined;
    url?: string | undefined;
    favIconUrl?: string | undefined;
    active?: boolean | undefined;
  }>,
): BrowserTabSummary[] {
  const result: BrowserTabSummary[] = [];
  for (const tab of tabs) {
    if (tab.id == null || !tab.url || !isHttpOrHttpsUrl(tab.url)) continue;
    result.push({
      id: tab.id,
      title: (tab.title || tab.url).trim(),
      url: tab.url,
      ...(tab.favIconUrl && isHttpOrHttpsUrl(tab.favIconUrl) ? { favIconUrl: tab.favIconUrl } : {}),
      active: Boolean(tab.active),
    });
  }
  return result;
}
