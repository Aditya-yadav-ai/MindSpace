/**
 * Browser-safe PDF text extraction using pdfjs-dist with MV3 extension
 * standard_fonts & cmaps resolution.
 */

function getAssetBaseUrl(folder: "standard_fonts/" | "cmaps/"): string {
  if (typeof chrome !== "undefined" && typeof chrome.runtime?.getURL === "function") {
    try {
      const url = chrome.runtime.getURL(folder);
      if (url) return url.endsWith("/") ? url : `${url}/`;
    } catch {
      /* extension context not initialized */
    }
  }
  if (
    typeof window !== "undefined" &&
    window.location?.origin &&
    window.location.origin !== "null"
  ) {
    const base = window.location.origin.replace(/\/+$/, "");
    return `${base}/${folder}`;
  }
  return `/${folder}`;
}

export async function extractPdfTextInBrowser(file: File): Promise<string> {
  const pdfjs = await import("pdfjs-dist");
  const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    standardFontDataUrl: getAssetBaseUrl("standard_fonts/"),
    cMapUrl: getAssetBaseUrl("cmaps/"),
    cMapPacked: true,
    useWorkerFetch: false,
    useSystemFonts: true,
  });

  const pdf = await loadingTask.promise;
  const parts: string[] = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    parts.push(
      content.items
        .map((item) => ("str" in item ? item.str : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim(),
    );
  }
  return parts.filter(Boolean).join("\n\n");
}
