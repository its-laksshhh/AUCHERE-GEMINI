interface Props {
  timeLeft: number;
  total: number;
  active: boolean;
}

export default function AuctionTimer({ timeLeft, total, active }: Props) {
  const percent = (timeLeft / total) * 100;
  const isUrgent = timeLeft <= 5;

  return (
    <div className="flex flex-col items-center">
      <div className="relative w-16 h-16">
        <svg className="w-full h-full -rotate-90" viewBox="0 0 36 36">
          <circle
            cx="18" cy="18" r="15"
            fill="none"
            stroke="hsl(var(--muted))"
            strokeWidth="2"
          />
          <circle
            cx="18" cy="18" r="15"
            fill="none"
            stroke={isUrgent ? "hsl(var(--destructive))" : "hsl(var(--neon-green))"}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeDasharray={`${percent * 0.9425} 94.25`}
            className="transition-all duration-1000 ease-linear"
          />
        </svg>
        <span className={`absolute inset-0 flex items-center justify-center font-display text-lg font-bold tabular-nums ${
          isUrgent ? "text-destructive animate-timer-pulse" : "text-foreground"
        }`}>
          {timeLeft}
        </span>
      </div>
      <span className="text-[10px] font-display tracking-widest text-muted-foreground mt-1">
        {active ? "LIVE" : "PAUSED"}
      </span>
    </div>
  );
}
