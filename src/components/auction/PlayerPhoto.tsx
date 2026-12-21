import { useEffect, useMemo, useState } from "react";
import { User } from "lucide-react";
import {
  getCachedImageState,
  getImageCandidates,
  setCachedImageState,
} from "@/lib/playerImages";

type PhotoSize = "xs" | "sm" | "md" | "lg" | "xl";

const SIZE_MAP: Record<PhotoSize, { box: string; icon: string; text: string; thumbWidth: number }> = {
  xs: { box: "w-8 h-8 rounded-lg", icon: "w-3.5 h-3.5", text: "text-[11px]", thumbWidth: 160 },
  sm: { box: "w-10 h-10 rounded-lg", icon: "w-4 h-4", text: "text-xs", thumbWidth: 200 },
  md: { box: "w-12 h-12 rounded-xl", icon: "w-5 h-5", text: "text-sm", thumbWidth: 240 },
  lg: { box: "w-16 h-16 sm:w-20 sm:h-20 rounded-xl", icon: "w-6 h-6", text: "text-lg", thumbWidth: 400 },
  xl: { box: "w-24 h-24 sm:w-28 sm:h-28 rounded-2xl", icon: "w-8 h-8", text: "text-2xl", thumbWidth: 800 },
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

  // Start at the first candidate not already known to have errored in this session
  const initialIndex = useMemo(() => {
    if (candidates.length === 0) return -1;
    const firstUsable = candidates.findIndex((c) => getCachedImageState(c) !== "error");
    return firstUsable === -1 ? candidates.length : firstUsable;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidatesKey]);

  const [candidateIdx, setCandidateIdx] = useState<number>(initialIndex);

  useEffect(() => {
    setCandidateIdx(initialIndex);
  }, [initialIndex]);

  const activeUrl = candidateIdx >= 0 && candidateIdx < candidates.length ? candidates[candidateIdx] : null;
  const cachedState = activeUrl ? getCachedImageState(activeUrl) : undefined;

  useEffect(() => {
    if (!onStatusChange) return;
    if (candidates.length === 0) {
      onStatusChange("missing");
    } else if (!activeUrl) {
      onStatusChange("error");
    } else if (cachedState === "loaded") {
      onStatusChange("loaded");
    } else {
      onStatusChange("loading");
    }
  }, [candidates.length, activeUrl, cachedState, onStatusChange]);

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
      <img
        key={activeUrl}
        src={activeUrl}
        alt={name || "Player photo"}
        loading={priority ? "eager" : "lazy"}
        decoding="async"
        referrerPolicy="no-referrer"
        className="w-full h-full object-cover object-top"
        onLoad={(e) => {
          const el = e.currentTarget;
          if (el.naturalWidth > 0) {
            setCachedImageState(activeUrl, "loaded");
            onStatusChange?.("loaded");
          } else {
            setCachedImageState(activeUrl, "error");
            setCandidateIdx((prev) => prev + 1);
          }
        }}
        onError={() => {
          setCachedImageState(activeUrl, "error");
          const next = candidateIdx + 1;
          setCandidateIdx(next);
          if (next >= candidates.length) {
            onStatusChange?.("error");
          }
        }}
      />
    </div>
  );
}
