export function computeCompressedDimensions(
  srcWidth: number,
  srcHeight: number,
  maxWidth = 1280,
): { width: number; height: number } {
  if (srcWidth <= 0 || srcHeight <= 0) {
    return { width: maxWidth, height: Math.round(maxWidth * 0.5625) };
  }
  if (srcWidth <= maxWidth) {
    return { width: srcWidth, height: srcHeight };
  }
  const scale = maxWidth / srcWidth;
  return {
    width: maxWidth,
    height: Math.max(1, Math.round(srcHeight * scale)),
  };
}

/**
 * Downscales and compresses tab screenshots to <= 1280px width JPEG (~0.72 quality)
 * so base64 payloads stay compact and memory-bounded. Falls back gracefully in Node tests.
 */
export async function compressScreenshotDataUrl(
  dataUrl: string,
  opts?: { maxWidth?: number; quality?: number },
): Promise<string> {
  if (
    !dataUrl ||
    typeof document === "undefined" ||
    typeof Image === "undefined"
  ) {
    return dataUrl;
  }

  const maxWidth = opts?.maxWidth ?? 1280;
  const quality = opts?.quality ?? 0.72;

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const { width, height } = computeCompressedDimensions(
          img.naturalWidth || img.width,
          img.naturalHeight || img.height,
          maxWidth,
        );
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const jpeg = canvas.toDataURL("image/jpeg", quality);
        canvas.width = 0;
        canvas.height = 0;
        resolve(jpeg && jpeg.startsWith("data:image/") ? jpeg : dataUrl);
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}
