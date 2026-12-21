import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { User } from "lucide-react";
import {
  getCachedImageState,
  getImageCandidates,
  setCachedImageState,
} from "@/lib/playerImages";

type PhotoSize = "xs" | "sm" | "md" | "lg" | "xl" | "2xl";

const SIZE_MAP: Record<PhotoSize, { box: string; icon: string; text: string; thumbWidth: number }> = {
  xs: { box: "w-8 h-8 rounded-lg", icon: "w-3.5 h-3.5", text: "text-[11px]", thumbWidth: 160 },
  sm: { box: "w-10 h-10 rounded-lg", icon: "w-4 h-4", text: "text-xs", thumbWidth: 200 },
  md: { box: "w-12 h-12 rounded-xl", icon: "w-5 h-5", text: "text-sm", thumbWidth: 240 },
  lg: { box: "w-16 h-16 sm:w-20 sm:h-20 rounded-xl", icon: "w-6 h-6", text: "text-lg", thumbWidth: 400 },
  xl: { box: "w-24 h-24 sm:w-28 sm:h-28 rounded-2xl", icon: "w-8 h-8", text: "text-2xl", thumbWidth: 800 },
  "2xl": { box: "w-36 h-36 sm:w-44 sm:h-44 rounded-2xl", icon: "w-10 h-10", text: "text-4xl", thumbWidth: 800 },
};

interface Props {
  src: string | null | undefined;
  name: string;
  size?: PhotoSize;
  className?: string;
  /** Disable lazy loading for above-the-fold live auction hero photo. */
  priority?: boolean;
  onStatusChange?: (status: "missing" | "loading" | "loaded" | "error") => void;
}

function findFirstUsableCandidate(candidates: string[]): number {
  if (candidates.length === 0) return -1;
  const firstUsable = candidates.findIndex((c) => getCachedImageState(c) !== "error");
  return firstUsable === -1 ? candidates.length : firstUsable;
}

export default function PlayerPhoto({
  src,
  name,
  size = "sm",
  className = "",
  priority = false,
  onStatusChange,
}: Props) {
  const cfg = SIZE_MAP[size];
  const candidates = useMemo(() => getImageCandidates(src, cfg.thumbWidth), [src, cfg.thumbWidth]);
  const candidatesKey = candidates.join("|");

  // Track candidate index together with the candidatesKey it belongs to so switching
  // between players never renders a stale index from the previous player for one frame.
  const [state, setState] = useState<{ key: string; idx: number }>(() => ({
    key: candidatesKey,
    idx: findFirstUsableCandidate(candidates),
  }));

  const candidateIdx =
    state.key === candidatesKey ? state.idx : findFirstUsableCandidate(candidates);

  useEffect(() => {
    setState((prev) =>
      prev.key === candidatesKey ? prev : { key: candidatesKey, idx: findFirstUsableCandidate(candidates) }
    );
  }, [candidatesKey, candidates]);

  const activeUrl =
    candidateIdx >= 0 && candidateIdx < candidates.length ? candidates[candidateIdx] : null;
  const cachedState = activeUrl ? getCachedImageState(activeUrl) : undefined;

  const [loadedUrl, setLoadedUrl] = useState<string | null>(() =>
    activeUrl && cachedState === "loaded" ? activeUrl : null
  );
  const imgRef = useRef<HTMLImageElement | null>(null);

  const isLoaded = Boolean(activeUrl && (loadedUrl === activeUrl || cachedState === "loaded"));

  // Handle already-cached images synchronously after mount/switch so there is zero flash.
  const attachImgRef = useCallback(
    (el: HTMLImageElement | null) => {
      imgRef.current = el;
      if (el && activeUrl && el.complete && el.naturalWidth > 0) {
        setCachedImageState(activeUrl, "loaded");
        setLoadedUrl(activeUrl);
      }
    },
    [activeUrl]
  );

  useEffect(() => {
    if (!onStatusChange) return;
    if (candidates.length === 0) {
      onStatusChange("missing");
    } else if (!activeUrl) {
      onStatusChange("error");
    } else if (isLoaded) {
      onStatusChange("loaded");
    } else {
      onStatusChange("loading");
    }
  }, [candidates.length, activeUrl, isLoaded, onStatusChange]);

  const advanceCandidate = useCallback(
    (failedUrl: string) => {
      setCachedImageState(failedUrl, "error");
      setState((prev) => {
        const currentIdx =
          prev.key === candidatesKey ? prev.idx : findFirstUsableCandidate(candidates);
        if (candidates[currentIdx] !== failedUrl) return prev;
        const next = currentIdx + 1;
        if (next >= candidates.length) {
          onStatusChange?.("error");
        }
        return { key: candidatesKey, idx: next };
      });
    },
    [candidates, candidatesKey, onStatusChange]
  );

  const initial = name.trim().charAt(0).toUpperCase();

  if (!activeUrl) {
    return (
      <div
        className={`${cfg.box} shrink-0 bg-muted/70 border border-border/60 flex items-center justify-center text-muted-foreground select-none overflow-hidden ${className}`}
        aria-label={name ? `${name} placeholder photo` : "Default player photo"}
      >
        {initial ? (
          <span className={`font-display font-semibold ${cfg.text}`}>{initial}</span>
        ) : (
          <User className={cfg.icon} />
        )}
      </div>
    );
  }

  return (
    <div
      className={`${cfg.box} shrink-0 bg-muted/70 border border-border/60 overflow-hidden relative ${className}`}
    >
      {!isLoaded && (
        <div
          className="absolute inset-0 flex items-center justify-center text-muted-foreground/60 select-none animate-pulse"
          aria-hidden="true"
        >
          {initial ? (
            <span className={`font-display font-semibold ${cfg.text}`}>{initial}</span>
          ) : (
            <User className={cfg.icon} />
          )}
        </div>
      )}
      <img
        ref={attachImgRef}
        key={activeUrl}
        src={activeUrl}
        alt={name || "Player photo"}
        loading={priority ? "eager" : "lazy"}
        decoding="async"
        referrerPolicy="no-referrer"
        className={`w-full h-full object-cover object-top transition-opacity duration-200 ${
          isLoaded ? "opacity-100" : "opacity-0"
        }`}
        onLoad={(e) => {
          const el = e.currentTarget;
          if (el.naturalWidth > 0) {
            setCachedImageState(activeUrl, "loaded");
            setLoadedUrl(activeUrl);
            onStatusChange?.("loaded");
          } else {
            advanceCandidate(activeUrl);
          }
        }}
        onError={() => {
          advanceCandidate(activeUrl);
        }}
      />
    </div>
  );
}
