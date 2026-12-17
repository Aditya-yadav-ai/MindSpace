export type DomRegionRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type ScaledCropRect = {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
};

/**
 * Multiplies DOM viewport coordinates by devicePixelRatio so offscreen <canvas>
 * crops from chrome.tabs.captureVisibleTab remain razor-sharp on Retina / 4K displays.
 */
export function computeScaledCropRect(
  rect: DomRegionRect,
  devicePixelRatio = 1,
): ScaledCropRect {
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return {
    sx: Math.max(0, Math.round(rect.x * dpr)),
    sy: Math.max(0, Math.round(rect.y * dpr)),
    sw: Math.max(1, Math.round(rect.width * dpr)),
    sh: Math.max(1, Math.round(rect.height * dpr)),
  };
}

/**
 * Crops a full-viewport captureVisibleTab PNG data URL to the selected DOM bounding box,
 * scaled by window.devicePixelRatio via an offscreen <canvas>.
 */
export async function cropDataUrlRegion(
  dataUrl: string,
  rect: DomRegionRect,
  devicePixelRatio = typeof window !== "undefined" ? window.devicePixelRatio : 1,
): Promise<string> {
  const crop = computeScaledCropRect(rect, devicePixelRatio);

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Failed to decode tab screenshot for cropping"));
    image.src = dataUrl;
  });

  const clampedWidth = Math.max(1, Math.min(crop.sw, img.width - crop.sx));
  const clampedHeight = Math.max(1, Math.min(crop.sh, img.height - crop.sy));

  const canvas = document.createElement("canvas");
  canvas.width = clampedWidth;
  canvas.height = clampedHeight;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return dataUrl;
  }

  ctx.drawImage(
    img,
    crop.sx,
    crop.sy,
    clampedWidth,
    clampedHeight,
    0,
    0,
    clampedWidth,
    clampedHeight,
  );

  return canvas.toDataURL("image/png");
}
