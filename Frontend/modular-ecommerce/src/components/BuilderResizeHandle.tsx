import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';

type Resize = {
  block: HTMLElement;
  pointer: number | null;
  x: number;
  y: number;
  width: number;
  height: number;
  previousWidth: string;
  previousHeight: string;
  draggable: boolean;
};

type Coordinates = { clientX: number; clientY: number };

export default function BuilderResizeHandle({ blockId, horizontal, nested, selected, lockAspectRatio, onCommit }: {
  blockId: string;
  horizontal: boolean;
  nested: boolean;
  selected: boolean;
  lockAspectRatio?: boolean;
  onCommit(id: string): void;
}) {
  const active = useRef<Resize | null>(null);
  const mouseListeners = useRef<AbortController | null>(null);

  useEffect(() => () => mouseListeners.current?.abort(), []);

  const begin = (block: HTMLElement, event: Coordinates, pointer: number | null) => {
    const resize: Resize = {
      block, pointer, x: event.clientX, y: event.clientY,
      width: block.offsetWidth, height: block.offsetHeight,
      previousWidth: block.style.width, previousHeight: block.style.height,
      draggable: block.draggable,
    };
    active.current = resize;
    block.draggable = false;
    return resize;
  };

  const move = (resize: Resize, event: Coordinates) => {
    const dx = event.clientX - resize.x;
    const dy = event.clientY - resize.y;
    if (lockAspectRatio && resize.width && resize.height && (dx || dy)) {
      const ratio = resize.width / resize.height;
      const scale = Math.abs(dx / resize.width) >= Math.abs(dy / resize.height)
        ? dx / resize.width : dy / resize.height;
      const height = Math.max(nested ? 50 : 100, resize.height * (1 + scale));
      resize.block.style.width = `${Math.round(height * ratio)}px`;
      resize.block.style.height = `${Math.round(height)}px`;
      return;
    }
    if (horizontal) resize.block.style.width = dx ? `${Math.max(1, resize.width + dx)}px` : resize.previousWidth;
    resize.block.style.height = dy ? `${Math.max(nested ? 50 : 100, resize.height + dy)}px` : resize.previousHeight;
  };

  const finish = (resize: Resize, event?: Coordinates) => {
    active.current = null;
    mouseListeners.current?.abort();
    mouseListeners.current = null;
    resize.block.draggable = resize.draggable;
    if (event) {
      move(resize, event);
      onCommit(blockId);
    } else {
      resize.block.style.width = resize.previousWidth;
      resize.block.style.height = resize.previousHeight;
    }
  };

  const beginPointer = (event: PointerEvent<HTMLSpanElement>) => {
    const block = event.currentTarget.parentElement;
    if (!block || event.pointerType === 'mouse' || event.button !== 0 || !event.isPrimary || active.current) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    begin(block, event, event.pointerId);
  };

  const beginMouse = (event: MouseEvent<HTMLSpanElement>) => {
    const block = event.currentTarget.parentElement;
    if (!block || event.button !== 0 || active.current) return;
    event.preventDefault();
    event.stopPropagation();
    const resize = begin(block, event, null);

    // WebKit can deliver mouse events without pointer events immediately after native dragging.
    const listeners = new AbortController();
    mouseListeners.current = listeners;
    const options = { signal: listeners.signal };
    // During a native drag handoff WebKit can report zero buttons before delivering mouseup.
    window.addEventListener('mousemove', next => move(resize, next), options);
    window.addEventListener('mouseup', next => {
      if (next.button === 0) finish(resize, next);
    }, options);
    window.addEventListener('blur', () => finish(resize), options);
  };

  const finishPointer = (event: PointerEvent<HTMLSpanElement>, commit: boolean) => {
    const resize = active.current;
    if (!resize || resize.pointer !== event.pointerId) return;
    event.stopPropagation();
    finish(resize, commit ? event : undefined);
  };

  const layer = selected ? 'z-40' : nested ? 'z-30' : 'z-10';

  return (
    <span
      data-builder-resize-handle=""
      draggable={false}
      aria-hidden="true"
      className={`absolute bottom-0 right-0 h-5 w-5 touch-none border-b-2 border-r-2 border-slate-400/80 ${layer} ${horizontal ? 'cursor-nwse-resize' : 'cursor-ns-resize'}`}
      onMouseDown={beginMouse}
      onPointerDown={beginPointer}
      onPointerMove={event => {
        const resize = active.current;
        if (resize?.pointer === event.pointerId) move(resize, event);
      }}
      onPointerUp={event => finishPointer(event, true)}
      onPointerCancel={event => finishPointer(event, false)}
      onLostPointerCapture={event => finishPointer(event, false)}
      onDragStart={event => event.preventDefault()}
      onClick={event => event.stopPropagation()}
    />
  );
}
