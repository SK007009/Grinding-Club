import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { RenderedPage } from "../../lib/pdfRender";

interface DiagramCropperProps {
  page: RenderedPage | null;
  targetLabel: string;
  onAttach: (dataUrl: string) => void;
}

interface Selection {
  x: number;
  y: number;
  w: number;
  h: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * Drag a rectangle over the rendered page, then attach it to the selected
 * question as a compressed JPEG snippet.
 */
export function DiagramCropper({ page, targetLabel, onAttach }: DiagramCropperProps) {
  const imageRef = useRef<HTMLImageElement>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setSelection(null);
    setDragStart(null);
  }, [page?.pageNumber]);

  if (!page) {
    return (
      <p className="rounded-sm border border-dashed border-twilight-edge px-3 py-6 text-center text-[12px] text-twilight-faint">
        Render a PDF first to crop diagrams.
      </p>
    );
  }

  const pointFromEvent = (event: ReactPointerEvent<HTMLDivElement>) => {
    const image = imageRef.current;
    if (!image) return null;
    const bounds = image.getBoundingClientRect();
    return {
      x: clamp(((event.clientX - bounds.left) / bounds.width) * page.width, 0, page.width),
      y: clamp(((event.clientY - bounds.top) / bounds.height) * page.height, 0, page.height),
    };
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const point = pointFromEvent(event);
    if (!point) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragStart(point);
    setSelection(null);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragStart) return;
    const point = pointFromEvent(event);
    if (!point) return;
    setSelection({
      x: Math.min(dragStart.x, point.x),
      y: Math.min(dragStart.y, point.y),
      w: Math.abs(point.x - dragStart.x),
      h: Math.abs(point.y - dragStart.y),
    });
  };

  const handlePointerUp = () => {
    setDragStart(null);
    setSelection((current) =>
      current && current.w > 6 && current.h > 6 ? current : null,
    );
  };

  const attach = async () => {
    if (!selection) return;
    setBusy(true);
    try {
      const image = new Image();
      image.src = page.dataUrl;
      await image.decode();

      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(selection.w));
      canvas.height = Math.max(1, Math.round(selection.h));
      const context = canvas.getContext("2d");
      if (!context) return;

      context.drawImage(
        image,
        selection.x,
        selection.y,
        selection.w,
        selection.h,
        0,
        0,
        canvas.width,
        canvas.height,
      );

      onAttach(canvas.toDataURL("image/jpeg", 0.9));
      setSelection(null);
    } finally {
      setBusy(false);
    }
  };

  // Guard against a zero-sized page so overlay percentages stay finite.
  const pageWidth = Math.max(1, page.width);
  const pageHeight = Math.max(1, page.height);

  return (
    <div>
      <div className="relative select-none overflow-hidden rounded-sm border border-twilight-edge bg-white">
        <img
          ref={imageRef}
          src={page.dataUrl}
          alt={`Rendered PDF page ${page.pageNumber}`}
          draggable={false}
          className="block w-full"
        />
        <div
          role="presentation"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="absolute inset-0 cursor-crosshair touch-none"
        >
          {selection && (
            <div
              className="pointer-events-none absolute border-2 border-twilight-gold bg-twilight-gold/15"
              style={{
                left: `${(selection.x / pageWidth) * 100}%`,
                top: `${(selection.y / pageHeight) * 100}%`,
                width: `${(selection.w / pageWidth) * 100}%`,
                height: `${(selection.h / pageHeight) * 100}%`,
              }}
            />
          )}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={attach}
          disabled={!selection || busy}
          className="cbt-btn-primary px-3 py-1.5 text-[12px]"
        >
          Attach to {targetLabel}
        </button>
        <button
          type="button"
          onClick={() => setSelection(null)}
          disabled={!selection}
          className="cbt-btn-secondary px-3 py-1.5 text-[12px]"
        >
          Clear
        </button>
        <p className="text-[10.5px] text-twilight-muted">Drag on the page to select a figure.</p>
      </div>
    </div>
  );
}
