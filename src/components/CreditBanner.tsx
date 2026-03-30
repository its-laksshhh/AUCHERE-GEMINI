import { useEffect, useState } from "react";

export default function CreditBanner() {
  const [visible, setVisible] = useState(true);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setExiting(true), 4000);
    const remove = setTimeout(() => setVisible(false), 4700);
    return () => { clearTimeout(timer); clearTimeout(remove); };
  }, []);

  if (!visible) return null;

  return (
    <div
      className={`fixed top-0 left-0 right-0 z-50 flex items-center justify-center pointer-events-none transition-all duration-700 ease-in-out ${
        exiting ? "opacity-0 -translate-y-full" : "opacity-100 translate-y-0"
      }`}
    >
      <div className="mx-4 mt-3 px-6 py-3 rounded-xl bg-card/90 backdrop-blur-md border border-border/50 glow-green text-center">
        <p className="font-display text-xs tracking-wider text-primary">
          Built & Presented by <span className="font-bold text-foreground">Laksh Lodha</span>
        </p>
        <p className="text-[10px] text-muted-foreground mt-1">
          In association with <span className="text-foreground/80 font-medium">Laksh Bora</span> & <span className="text-foreground/80 font-medium">Hiral Mutha</span>
        </p>
      </div>
    </div>
  );
}
