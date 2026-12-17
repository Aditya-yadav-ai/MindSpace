export interface MarkdownExportSource {
  title: string;
  url?: string | undefined;
  domain?: string | undefined;
  excerpt?: string | undefined;
}

export function buildMarkdownStudyNote(params: {
  title: string;
  exportedAt?: string | undefined;
  answer: string;
  citations: MarkdownExportSource[];
}): string {
  const exportedAt = params.exportedAt ?? new Date().toISOString();
  const safeTitle = (params.title || "MindSpace Study Note").replace(/"/g, '\\"').trim();
  const lines = [
    "---",
    `title: "${safeTitle}"`,
    `exported_at: "${exportedAt}"`,
    `source_count: ${params.citations.length}`,
    "---",
    "",
    `# ${params.title || "MindSpace Study Note"}`,
    "",
    params.answer.trim() || "_No synthesized content yet._",
  ];

  if (params.citations.length > 0) {
    lines.push("", "## Sources", "");
    params.citations.forEach((cit, idx) => {
      const domainSuffix = cit.domain ? ` (${cit.domain})` : "";
      const linkPart = cit.url ? ` — [${cit.url}](${cit.url})` : "";
      lines.push(`${idx + 1}. **${cit.title}**${domainSuffix}${linkPart}`);
      if (cit.excerpt?.trim()) {
        lines.push(`   > ${cit.excerpt.replace(/\s+/g, " ").trim().slice(0, 240)}`);
      }
    });
  }

  return `${lines.join("\n")}\n`;
}

export function downloadMarkdownFile(filename: string, content: string): void {
  const safeName = filename
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const finalName = safeName.endsWith(".md") ? safeName : `${safeName || "mindspace-note"}.md`;

  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = finalName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
