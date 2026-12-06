import { useRef, type PointerEvent } from 'react';

type Resize = {
  block: HTMLElement;
  pointer: number;
  x: number;
  y: number;
  width: number;
  height: number;
  previousWidth: string;
  previousHeight: string;
  draggable: boolean;
};

export default function BuilderResizeHandle({ blockId, horizontal, onCommit }: {
  blockId: string;
  horizontal: boolean;
  onCommit(id: string): void;
}) {
  const active = useRef<Resize | null>(null);

  const begin = (event: PointerEvent<HTMLSpanElement>) => {
    const block = event.currentTarget.parentElement;
    if (!block || event.button !== 0 || active.current) return;
    if (event.pointerType !== 'mouse' && !event.isPrimary) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    active.current = {
      block, pointer: event.pointerId, x: event.clientX, y: event.clientY,
      width: block.offsetWidth, height: block.offsetHeight,
      previousWidth: block.style.width, previousHeight: block.style.height,
      draggable: block.draggable,
    };
    block.draggable = false;
  };

  const move = (event: PointerEvent<HTMLSpanElement>) => {
    const resize = active.current;
    if (!resize || resize.pointer !== event.pointerId) return;
    const dx = event.clientX - resize.x;
    const dy = event.clientY - resize.y;
    if (horizontal) resize.block.style.width = dx ? `${Math.max(1, resize.width + dx)}px` : resize.previousWidth;
    resize.block.style.height = dy ? `${Math.max(horizontal ? 50 : 100, resize.height + dy)}px` : resize.previousHeight;
  };

  const finish = (event: PointerEvent<HTMLSpanElement>, commit: boolean) => {
    const resize = active.current;
    if (!resize || resize.pointer !== event.pointerId) return;
    event.stopPropagation();
    if (commit) move(event);
    active.current = null;
    resize.block.draggable = resize.draggable;
    if (commit) {
      onCommit(blockId);
    } else {
      resize.block.style.width = resize.previousWidth;
      resize.block.style.height = resize.previousHeight;
    }
  };

  return (
    <span
      data-builder-resize-handle=""
      draggable={false}
      aria-hidden="true"
      className={`absolute bottom-0 right-0 z-30 h-5 w-5 touch-none border-b-2 border-r-2 border-slate-400/80 ${horizontal ? 'cursor-nwse-resize' : 'cursor-ns-resize'}`}
      onPointerDown={begin}
      onPointerMove={move}
      onPointerUp={event => finish(event, true)}
      onPointerCancel={event => finish(event, false)}
      onLostPointerCapture={event => finish(event, false)}
      onDragStart={event => event.preventDefault()}
      onClick={event => event.stopPropagation()}
    />
  );
}
