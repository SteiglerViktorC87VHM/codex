import type { PageBlock } from './builder-blocks';

const maxEntries = 20;
const maxBytes = 2 * 1024 * 1024;
type Entry = { pageId: string; json: string; bytes: number; sequence: number };

export class BuilderHistory {
  private past: Entry[] = [];
  private future: Entry[] = [];
  private sequence = 0;
  private group?: { key: string; pageId: string; until: number };

  reset() {
    this.past = [];
    this.future = [];
    this.group = undefined;
  }

  canRecord(blocks: PageBlock[]) {
    return new Blob([JSON.stringify(blocks)]).size <= maxBytes;
  }

  canUndo(pageId: string | undefined) {
    return this.past.some(entry => entry.pageId === pageId);
  }

  canRedo(pageId: string | undefined) {
    return this.future.some(entry => entry.pageId === pageId);
  }

  record(pageId: string, before: PageBlock[], key?: string, now = Date.now()) {
    if (key && this.group?.key === key && this.group.pageId === pageId && this.group.until >= now) {
      this.group.until = now + 650;
      return;
    }
    this.future = this.future.filter(entry => entry.pageId !== pageId);
    this.group = key ? { key, pageId, until: now + 650 } : undefined;
    if (!this.push(this.past, pageId, before)) {
      // Undoing across an unrecorded edit would silently lose that edit.
      this.past = this.past.filter(entry => entry.pageId !== pageId);
    }
  }

  undo(pageId: string, current: PageBlock[]) {
    return this.move(this.past, this.future, pageId, current);
  }

  redo(pageId: string, current: PageBlock[]) {
    return this.move(this.future, this.past, pageId, current);
  }

  private move(from: Entry[], to: Entry[], pageId: string, current: PageBlock[]): PageBlock[] | undefined {
    this.group = undefined;
    const index = from.findLastIndex(entry => entry.pageId === pageId);
    if (index < 0) return;
    const [entry] = from.splice(index, 1);
    if (!this.push(to, pageId, current)) {
      // An oversized current state must stay intact.
      from.splice(index, 0, entry);
      return;
    }
    return JSON.parse(entry.json) as PageBlock[];
  }

  private push(stack: Entry[], pageId: string, blocks: PageBlock[]) {
    const json = JSON.stringify(blocks);
    const bytes = new Blob([json]).size;
    if (bytes > maxBytes) return false;
    stack.push({ pageId, json, bytes, sequence: ++this.sequence });
    let count = this.past.length + this.future.length;
    let total = [...this.past, ...this.future].reduce((sum, entry) => sum + entry.bytes, 0);
    while (count > maxEntries || total > maxBytes) {
      const oldest = !this.future.length || this.past[0]?.sequence < this.future[0].sequence
        ? this.past : this.future;
      total -= oldest.shift()!.bytes;
      count--;
    }
    return true;
  }
}
