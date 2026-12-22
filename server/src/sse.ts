import type { RequestLog } from './types.js';

type Listener = (log: RequestLog) => void;

const listenersByProject = new Map<string, Set<Listener>>();

export function subscribeProjectLogs(projectId: string, listener: Listener): () => void {
  let set = listenersByProject.get(projectId);
  if (!set) {
    set = new Set();
    listenersByProject.set(projectId, set);
  }
  set.add(listener);

  return () => {
    const current = listenersByProject.get(projectId);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) {
      listenersByProject.delete(projectId);
    }
  };
}

export function broadcastProjectLog(log: RequestLog): void {
  const set = listenersByProject.get(log.projectId);
  if (!set) return;
  for (const listener of set) {
    try {
      listener(log);
    } catch {
      // Ignore closed stream errors
    }
  }
}
