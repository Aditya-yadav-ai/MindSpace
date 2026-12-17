import { useRef, useState } from "react";

import type { DomRegionRect } from "../lib/region-crop.js";

/**
 * Full-viewport translucent drag selector rendered inside Shadow DOM.
 * Captures DOM bounding rect coordinates for DPR-aware <canvas> cropping.
 */
export function RegionSnipSelector({
  onSelectRect,
  onCancel,
}: {
  onSelectRect: (rect: DomRegionRect) => void;
  onCancel: () => void;
}) {
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const [rect, setRect] = useState<DomRegionRect | null>(null);

  return (
    <div
      role="dialog"
      aria-label="Drag to snip screen region"
      onPointerDown={(e) => {
        startRef.current = { x: e.clientX, y: e.clientY };
        setRect({ x: e.clientX, y: e.clientY, width: 0, height: 0 });
      }}
      onPointerMove={(e) => {
        if (!startRef.current) return;
        const x = Math.min(startRef.current.x, e.clientX);
        const y = Math.min(startRef.current.y, e.clientY);
        const width = Math.abs(e.clientX - startRef.current.x);
        const height = Math.abs(e.clientY - startRef.current.y);
        setRect({ x, y, width, height });
      }}
      onPointerUp={() => {
        const finalRect = rect;
        startRef.current = null;
        if (finalRect && finalRect.width >= 16 && finalRect.height >= 16) {
          onSelectRect(finalRect);
        } else {
          onCancel();
        }
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 2147483647,
        cursor: "crosshair",
        background: "rgba(9, 13, 22, 0.35)",
        userSelect: "none",
      }}
    >
      <div
        style={{
          position: "fixed",
          top: 16,
          left: "50%",
          transform: "translateX(-50%)",
          background: "#111625",
          color: "#f8fafc",
          border: "1px solid rgba(255,255,255,0.14)",
          borderRadius: 9999,
          padding: "6px 14px",
          fontSize: 12,
          fontWeight: 500,
          pointerEvents: "none",
        }}
      >
        Drag across a chart, block, or table to snip · Press Esc to cancel
      </div>

      {rect && rect.width > 2 && rect.height > 2 && (
        <div
          style={{
            position: "fixed",
            left: rect.x,
            top: rect.y,
            width: rect.width,
            height: rect.height,
            border: "2px solid #6366f1",
            background: "rgba(99, 102, 241, 0.14)",
            borderRadius: 8,
            boxShadow: "0 0 0 9999px rgba(9, 13, 22, 0.25)",
            pointerEvents: "none",
          }}
        />
      )}
    </div>
  );
}
