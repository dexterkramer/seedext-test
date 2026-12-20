import { create } from 'zustand';
import { demoUserId } from '@seedext/contracts';
import { toast } from 'sonner';

const key = 'seedext.demoUserId';
function selected() {
  try {
    return demoUserId.safeParse(sessionStorage.getItem(key)).data;
  } catch {
    return undefined;
  }
}

export const useViewer = create<{ id?: string; switchTo: (id: string) => void }>((set) => ({
  id: selected(),
  switchTo(id) {
    // The demo directory is public. Never persist meeting data, roles or the query cache.
    try {
      sessionStorage.setItem(key, id);
    } catch {
      /* Browser storage disabled. */
    }
    toast.dismiss();
    set({ id });
  },
}));
