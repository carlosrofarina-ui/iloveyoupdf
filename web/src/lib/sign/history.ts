/**
 * Immutable undo/redo stack. Discrete actions use `commit`; continuous gestures (drag, resize)
 * call `checkpoint` once when they start and `replace` on every move, so the whole gesture is one step.
 */
export interface History<T> {
  past: T[];
  present: T;
  future: T[];
  /** A gesture started: the next `replace` records the current value as one undo step. */
  mark: boolean;
  limit: number;
}

export const history = <T>(present: T, limit = 100): History<T> => ({ past: [], present, future: [], mark: false, limit });

const push = <T>(past: T[], v: T, limit: number) => [...past, v].slice(-limit);

export function commit<T>(h: History<T>, next: T): History<T> {
  if (Object.is(next, h.present)) return h;
  return { ...h, past: push(h.past, h.present, h.limit), present: next, future: [], mark: false };
}

export const checkpoint = <T>(h: History<T>): History<T> => (h.mark ? h : { ...h, mark: true });

export function replace<T>(h: History<T>, next: T): History<T> {
  if (Object.is(next, h.present)) return h;
  if (h.mark) return commit(h, next);
  return { ...h, present: next };
}

export const canUndo = <T>(h: History<T>) => h.past.length > 0;
export const canRedo = <T>(h: History<T>) => h.future.length > 0;

export function undo<T>(h: History<T>): History<T> {
  if (!canUndo(h)) return h;
  return { ...h, past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future], mark: false };
}

export function redo<T>(h: History<T>): History<T> {
  if (!canRedo(h)) return h;
  return { ...h, past: push(h.past, h.present, h.limit), present: h.future[0], future: h.future.slice(1), mark: false };
}
