export type SmartChipContextKind = "youtube" | "docs" | "mail" | "general";
export type RagPromptMode = "summarize" | "takeaways" | "quiz" | "general";

export interface SmartActionChip {
  id: string;
  label: string;
  action: "summarize" | "prompt" | "save_note";
  promptMode: RagPromptMode;
  prompt: string;
  kind: SmartChipContextKind;
}

export function detectContextKind(url: string, title: string): SmartChipContextKind {
  const lowerUrl = (url || "").toLowerCase();
  const lowerTitle = (title || "").toLowerCase();

  if (
    lowerUrl.includes("youtube.com/watch") ||
    lowerUrl.includes("youtube.com/shorts") ||
    lowerUrl.includes("youtu.be/")
  ) {
    return "youtube";
  }

  if (
    lowerUrl.includes("mail.google.com") ||
    lowerUrl.includes("outlook.live.com") ||
    lowerUrl.includes("outlook.office.com") ||
    lowerUrl.includes("calendar.google.com") ||
    /\b(invoice|receipt|order confirmation|itinerary|inbox|email|calendar|booking)\b/i.test(
      `${lowerTitle} ${lowerUrl}`,
    )
  ) {
    return "mail";
  }

  if (
    lowerUrl.includes("github.com") ||
    lowerUrl.includes("gitlab.com") ||
    lowerUrl.includes("stackoverflow.com") ||
    lowerUrl.includes("developer.mozilla.org") ||
    lowerUrl.includes("react.dev") ||
    lowerUrl.includes("nextjs.org") ||
    lowerUrl.includes("arxiv.org") ||
    lowerUrl.includes("/docs") ||
    lowerUrl.includes("docs.") ||
    /\b(documentation|api reference|readme|sdk guide|specification)\b/i.test(lowerTitle)
  ) {
    return "docs";
  }

  return "general";
}

export function getSmartActionChips(url: string, title: string): SmartActionChip[] {
  const kind = detectContextKind(url, title);

  if (kind === "youtube") {
    return [
      {
        id: "yt-summarize",
        label: "Summarize Video",
        action: "prompt",
        promptMode: "summarize",
        prompt: "Write a concise 1-paragraph overview followed by 3 core themes from this YouTube video.",
        kind,
      },
      {
        id: "yt-takeaways",
        label: "Key Takeaways",
        action: "prompt",
        promptMode: "takeaways",
        prompt: "Extract 5 actionable, bold-prefixed technical lessons and key takeaways from this video.",
        kind,
      },
      {
        id: "yt-quiz",
        label: "Quiz Me",
        action: "prompt",
        promptMode: "quiz",
        prompt: "Create 3 self-test questions based on this video with answers under **Show Answers**.",
        kind,
      },
    ];
  }

  if (kind === "docs") {
    return [
      {
        id: "docs-tldr",
        label: "TL;DR (3 Bullets)",
        action: "prompt",
        promptMode: "summarize",
        prompt: "Give a crisp 1-paragraph overview and 3 core themes for this technical page.",
        kind,
      },
      {
        id: "docs-explain",
        label: "Explain Concepts",
        action: "prompt",
        promptMode: "takeaways",
        prompt: "Extract 5 actionable bold-prefixed concepts and tradeoffs from this page.",
        kind,
      },
      {
        id: "docs-save",
        label: "Save to Memory",
        action: "save_note",
        promptMode: "general",
        prompt: "Save page summary to MindSpace memory.",
        kind,
      },
    ];
  }

  if (kind === "mail") {
    return [
      {
        id: "mail-actions",
        label: "Extract Action Items",
        action: "prompt",
        promptMode: "takeaways",
        prompt: "Extract 5 clear bold-prefixed action items, deadlines, and key details from this page.",
        kind,
      },
      {
        id: "mail-reply",
        label: "Draft Reply",
        action: "prompt",
        promptMode: "general",
        prompt: "Draft a concise, polite response based on the context of this page.",
        kind,
      },
      {
        id: "mail-save",
        label: "Save Note",
        action: "save_note",
        promptMode: "general",
        prompt: "Save note to MindSpace memory.",
        kind,
      },
    ];
  }

  return [
    {
      id: "gen-summarize",
      label: "Summarize Page",
      action: "prompt",
      promptMode: "summarize",
      prompt: "Write a concise 1-paragraph overview and 3 core themes of this page.",
      kind,
    },
    {
      id: "gen-insights",
      label: "Key Insights",
      action: "prompt",
      promptMode: "takeaways",
      prompt: "List 5 actionable bold-prefixed insights from this page.",
      kind,
    },
    {
      id: "gen-save",
      label: "Save Note",
      action: "save_note",
      promptMode: "general",
      prompt: "Save note to MindSpace memory.",
      kind,
    },
  ];
}
