import { useEffect, useState, type RefObject } from 'react';

interface ResizeHandleProps {
  containerRef: RefObject<HTMLDivElement | null>;
  minPct?: number;
  maxPct?: number;
  breakpoint?: 'md' | 'lg';
  onResize: (pct: number) => void;
}

export function ResizeHandle({
  containerRef,
  minPct = 22,
  maxPct = 60,
  breakpoint = 'lg',
  onResize,
}: ResizeHandleProps) {
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (!dragging) return;

    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const handlePointerMove = (e: PointerEvent) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const rawPct = ((e.clientX - rect.left) / rect.width) * 100;
      const clamped = Math.max(minPct, Math.min(maxPct, rawPct));
      onResize(clamped);
    };

    const handlePointerUp = () => {
      setDragging(false);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);

    return () => {
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [dragging, containerRef, minPct, maxPct, onResize]);

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize response rules and detail panels"
      tabIndex={0}
      onPointerDown={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      className={`group relative hidden shrink-0 cursor-col-resize select-none ${
        breakpoint === 'md' ? 'md:block' : 'lg:block'
      }`}
    >
      {/* Visible 1px hairline */}
      <div
        className={`h-full w-px transition-colors ${
          dragging ? 'bg-[#247BA0]' : 'bg-[#E0E1DF] group-hover:bg-[#247BA0]'
        }`}
      />
      {/* Wide hit target for easy dragging */}
      <div className="absolute inset-y-0 -left-1.5 w-3" />
    </div>
  );
}
