import { onUnmounted } from 'vue';

export function useDebouncedCallback<T extends unknown[]>(
  fn: (...args: T) => void | Promise<void>,
  delayMs = 800,
) {
  let timer: number | null = null;

  const trigger = (...args: T) => {
    if (timer !== null) {
      window.clearTimeout(timer);
    }
    timer = window.setTimeout(() => {
      timer = null;
      void fn(...args);
    }, delayMs);
  };

  const cancel = () => {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
  };

  onUnmounted(cancel);

  return { trigger, cancel };
}
