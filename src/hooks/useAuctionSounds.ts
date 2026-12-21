import { useCallback, useRef } from "react";

const getAudioContext = (): (typeof AudioContext) | null => {
  if (typeof window === "undefined") return null;
  const w = window as Window & { webkitAudioContext?: typeof AudioContext };
  return window.AudioContext ?? w.webkitAudioContext ?? null;
};

function playTone(freq: number, duration: number, type: OscillatorType = "sine", volume = 0.15) {
  const AudioCtx = getAudioContext();
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.value = volume;
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration);
    setTimeout(() => {
      void ctx.close();
    }, (duration + 0.1) * 1000);
  } catch {
    // Audio playback unavailable in restricted contexts
  }
}

export function useAuctionSounds() {
  const lastBidTime = useRef(0);

  const playBid = useCallback(() => {
    const now = Date.now();
    if (now - lastBidTime.current < 300) return;
    lastBidTime.current = now;
    playTone(880, 0.12, "sine", 0.12);
    setTimeout(() => playTone(1100, 0.1, "sine", 0.1), 80);
  }, []);

  const playSold = useCallback(() => {
    playTone(523, 0.15, "triangle", 0.15);
    setTimeout(() => playTone(659, 0.15, "triangle", 0.15), 120);
    setTimeout(() => playTone(784, 0.25, "triangle", 0.18), 240);
  }, []);

  const playStart = useCallback(() => {
    playTone(440, 0.1, "sine", 0.1);
    setTimeout(() => playTone(660, 0.15, "sine", 0.12), 100);
  }, []);

  return { playBid, playSold, playStart };
}
