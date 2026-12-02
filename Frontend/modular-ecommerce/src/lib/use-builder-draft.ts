import { useCallback, useEffect, useRef, useState } from 'react';
import { discardBuilderDraft, writeBuilderDraft, type DraftContent, type DraftInfo } from './builder-drafts';

export function useBuilderDraft(scope: string | null, snapshot: DraftContent | null) {
  const [stored, setStored] = useState<{ snapshot: DraftContent; info: DraftInfo } | null>(null);
  const [status, setStatus] = useState<'idle' | 'writing' | 'saved' | 'error'>('idle');
  const latest = useRef(snapshot);
  latest.current = snapshot;
  const completed = useRef<{ snapshot: DraftContent; info: DraftInfo } | null>(null);
  const failed = useRef<DraftContent | null>(null);
  const source = useRef<DraftInfo | undefined>(undefined);
  const writer = useRef<string | null>(null);
  const generation = useRef(0);
  const queue = useRef(Promise.resolve());
  const mounted = useRef(true);

  const flush = useCallback((updateUi = true) => {
    const current = latest.current;
    if (!scope || !current || completed.current?.snapshot === current) return queue.current;
    const run = generation.current;
    queue.current = queue.current.then(async () => {
      if (run !== generation.current || latest.current !== current || completed.current?.snapshot === current) return;
      if (updateUi && mounted.current) setStatus('writing');
      try {
        writer.current ??= crypto.randomUUID();
        const info = await writeBuilderDraft(scope, writer.current, current, source.current);
        failed.current = null;
        source.current = undefined;
        completed.current = { snapshot: current, info };
        if (mounted.current && run === generation.current) {
          setStored(completed.current);
          setStatus('saved');
        }
      } catch {
        failed.current = current;
        if (updateUi && mounted.current) setStatus('error');
      }
    });
    return queue.current;
  }, [scope]);

  const clearPublished = useCallback(() => {
    generation.current++;
    latest.current = null;
    queue.current = queue.current.then(async () => {
      const confirmed = [completed.current?.info, source.current];
      completed.current = null;
      source.current = undefined;
      try {
        if (scope) for (const info of confirmed) {
          if (info) await discardBuilderDraft(scope, info);
        }
        if (mounted.current) {
          setStored(null);
          setStatus('idle');
        }
      } catch {
        if (mounted.current) setStatus('error');
      }
    });
    return queue.current;
  }, [scope]);

  useEffect(() => {
    mounted.current = true;
    const leave = () => { void flush(false); };
    const visibility = () => { if (document.visibilityState === 'hidden') leave(); };
    window.addEventListener('pagehide', leave);
    window.addEventListener('popstate', leave);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      mounted.current = false;
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('popstate', leave);
      document.removeEventListener('visibilitychange', visibility);
      leave();
    };
  }, [flush]);

  useEffect(() => {
    if (!scope || !snapshot) return;
    const timer = setTimeout(() => { void flush(); }, 500);
    return () => clearTimeout(timer);
  }, [scope, snapshot, flush]);

  const hasDraft = snapshot !== null;
  useEffect(() => {
    if (!scope || !hasDraft) return;
    // Keep a checkpoint even during uninterrupted typing.
    const timer = setInterval(() => {
      if (latest.current !== failed.current) void flush();
    }, 2000);
    return () => clearInterval(timer);
  }, [scope, hasDraft, flush]);

  const hasPending = snapshot !== null && stored?.snapshot !== snapshot;
  const isCurrentStored = () => latest.current === null || completed.current?.snapshot === latest.current;
  return { stored, status, hasPending, flush, clearPublished, source, isCurrentStored };
}
