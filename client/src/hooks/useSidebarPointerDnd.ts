import { useRef, useState } from 'react';

export interface DropTarget {
  id: string;
  position: 'before' | 'after';
}

export interface DragGhost {
  label: string;
  x: number;
  y: number;
}

export interface PointerDropResult {
  kind: 'item' | 'folder';
  idOrPath: string;
  targetFolder: string | null; // '__ROOT__' or folder path
  dropTarget: DropTarget | null;
}

export function useSidebarPointerDnd(onComplete: (result: PointerDropResult) => void) {
  const [draggingItemId, setDraggingItemId] = useState<string | null>(null);
  const [draggingFolder, setDraggingFolder] = useState<string | null>(null);
  const [dragOverFolder, setDragOverFolder] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const [dragGhost, setDragGhost] = useState<DragGhost | null>(null);

  const justDraggedRef = useRef(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const startDrag = (
    e: React.PointerEvent,
    opts: { kind: 'item' | 'folder'; idOrPath: string; label: string }
  ) => {
    if (e.button !== 0) return;
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('button, input, textarea, select')) return;

    const startX = e.clientX;
    const startY = e.clientY;
    let activated = false;
    let currentFolder: string | null = null;
    let currentDropTarget: DropTarget | null = null;
    let prevSelect = document.body.style.userSelect;
    let prevWebkitSelect = document.body.style.getPropertyValue('-webkit-user-select');
    let prevCursor = '';
    document.body.style.userSelect = 'none';
    document.body.style.setProperty('-webkit-user-select', 'none');

    const resetState = () => {
      setDraggingItemId(null);
      setDraggingFolder(null);
      setDragOverFolder(null);
      setDropTarget(null);
      setDragGhost(null);
    };

    const onMove = (ev: PointerEvent) => {
      if (!activated) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
        activated = true;
        prevCursor = document.body.style.cursor;
        document.body.style.cursor = 'grabbing';
        window.getSelection()?.removeAllRanges();
        if (opts.kind === 'folder') {
          setDraggingFolder(opts.idOrPath);
        } else {
          setDraggingItemId(opts.idOrPath);
        }
      }

      setDragGhost({ label: opts.label, x: ev.clientX, y: ev.clientY });

      const el = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null;
      if (opts.kind === 'folder') {
        const folderEl = el?.closest<HTMLElement>('[data-drop-folder]');
        const targetPath = folderEl?.dataset.dropFolder ?? '';
        if (
          targetPath &&
          targetPath !== opts.idOrPath &&
          !targetPath.startsWith(`${opts.idOrPath}/`)
        ) {
          currentFolder = targetPath;
          currentDropTarget = null;
        } else if (el?.closest('[data-drop-root]')) {
          currentFolder = '__ROOT__';
          currentDropTarget = null;
        } else {
          currentFolder = null;
          currentDropTarget = null;
        }
      } else {
        const headerEl = el?.closest<HTMLElement>('[data-drop-folder-header]');
        const itemEl = el?.closest<HTMLElement>('[data-drop-item]');
        if (headerEl?.dataset.dropFolderHeader) {
          currentFolder = headerEl.dataset.dropFolderHeader;
          currentDropTarget = null;
        } else if (
          itemEl?.dataset.dropItem &&
          itemEl.dataset.dropItem !== opts.idOrPath
        ) {
          const rect = itemEl.getBoundingClientRect();
          const pos = ev.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
          currentDropTarget = { id: itemEl.dataset.dropItem, position: pos };
          currentFolder = null;
        } else if (el?.closest<HTMLElement>('[data-drop-folder]')?.dataset.dropFolder) {
          currentFolder =
            el.closest<HTMLElement>('[data-drop-folder]')?.dataset.dropFolder ?? null;
          currentDropTarget = null;
        } else if (el?.closest('[data-drop-root]')) {
          currentFolder = '__ROOT__';
          currentDropTarget = null;
        } else {
          currentFolder = null;
          currentDropTarget = null;
        }
      }

      setDragOverFolder(currentFolder);
      setDropTarget(currentDropTarget);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);

      document.body.style.userSelect = prevSelect;
      if (prevWebkitSelect) {
        document.body.style.setProperty('-webkit-user-select', prevWebkitSelect);
      } else {
        document.body.style.removeProperty('-webkit-user-select');
      }

      if (activated) {
        document.body.style.cursor = prevCursor;
        justDraggedRef.current = true;
        requestAnimationFrame(() => {
          justDraggedRef.current = false;
        });

        onCompleteRef.current({
          kind: opts.kind,
          idOrPath: opts.idOrPath,
          targetFolder: currentFolder,
          dropTarget: currentDropTarget,
        });
      }

      resetState();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  return {
    draggingItemId,
    draggingFolder,
    dragOverFolder,
    dropTarget,
    dragGhost,
    justDraggedRef,
    startDrag,
  };
}
