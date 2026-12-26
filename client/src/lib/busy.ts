/** How many requests `BusyBar` shows that aren't made with TanStack Query */
let count = 0;
const listeners = new Set<() => void>();

function add(change: number) {
  count += change;
  listeners.forEach((l) => l());
}

export function subscribeToBusy(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const getBusyCount = () => count;

/** Show that something is going on until this is done, if it takes a moment */
export async function whileBusy<T>(work: Promise<T>): Promise<T> {
  add(1);
  try {
    return await work;
  } finally {
    add(-1);
  }
}
