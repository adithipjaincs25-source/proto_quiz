import { defineStore } from 'pinia';
import { ref } from 'vue';

export interface ToastItem {
  id: number;
  kind: 'info' | 'success' | 'error';
  message: string;
  requestId?: string;
}

let nextId = 1;

export const useToastStore = defineStore('toast', () => {
  const items = ref<ToastItem[]>([]);

  function push(input: {
    kind: ToastItem['kind'];
    message: string;
    requestId?: string;
    durationMs?: number;
  }): void {
    const id = nextId++;
    items.value.push({
      id,
      kind: input.kind,
      message: input.message,
      ...(input.requestId ? { requestId: input.requestId } : {}),
    });

    if (typeof window !== 'undefined') {
      window.setTimeout(() => dismiss(id), input.durationMs ?? 5000);
    }
  }

  function dismiss(id: number): void {
    items.value = items.value.filter((t) => t.id !== id);
  }

  return { items, push, dismiss };
});
