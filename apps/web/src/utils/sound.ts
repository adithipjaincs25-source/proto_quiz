import { ref } from 'vue';

// Optional Web Audio feedback — OFF by default, respects reduced motion.
export const soundEnabled = ref(false);

export function playTone(kind: 'unlock' | 'alert' | 'success'): void {
  if (!soundEnabled.value || typeof window === 'undefined') return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = kind === 'success' ? 660 : kind === 'unlock' ? 520 : 340;
    gain.gain.value = 0.03;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.11);
    osc.onended = () => {
      void ctx.close();
    };
  } catch {
    // Ignore audio context blocks
  }
}
