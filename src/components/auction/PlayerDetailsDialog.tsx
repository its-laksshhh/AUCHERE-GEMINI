import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import PlayerPhoto from "@/components/auction/PlayerPhoto";
import {
  formatCurrency,
  getGenderLabel,
  getPlayerTags,
  getSlotLabel,
  isMarkedUnsold,
  type Player,
  type Slot,
  type Team,
} from "@/lib/auctionCalc";

interface Props {
  player: Player | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  slots: Slot[];
  teams: Team[];
}

export default function PlayerDetailsDialog({
  player,
  open,
  onOpenChange,
  slots,
  teams,
}: Props) {
  if (!player) return null;

  const soldTeam = player.sold_to_team_id
    ? teams.find((t) => t.id === player.sold_to_team_id)
    : undefined;
  const allocatedTeam = player.allocated_to_team_id
    ? teams.find((t) => t.id === player.allocated_to_team_id)
    : undefined;
  const tags = getPlayerTags(player);
  const slotName = getSlotLabel(player, slots);
  const markedUnsold = isMarkedUnsold(player);

  const statusInfo =
    player.status === "sold"
      ? { label: "Sold", className: "bg-secondary/15 text-secondary" }
      : player.status === "allocated"
        ? { label: "Allocated", className: "bg-accent/15 text-accent" }
        : player.status === "bidding"
          ? { label: "Live Now", className: "bg-primary/15 text-primary" }
          : markedUnsold
            ? { label: "Unsold", className: "bg-destructive/15 text-destructive" }
            : player.status === "skipped"
              ? { label: "Skipped", className: "bg-destructive/15 text-destructive" }
              : { label: "In Pool", className: "bg-muted text-muted-foreground" };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-card border-border w-[calc(100%-1.5rem)] max-w-md rounded-2xl">
        <DialogHeader className="text-left space-y-1">
          <DialogTitle className="font-display text-lg text-foreground tracking-wide pr-6">
            {player.name}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground flex items-center gap-2 flex-wrap">
            <span
              className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                player.gender === "girls"
                  ? "bg-pink-500/15 text-pink-300"
                  : "bg-accent/15 text-accent"
              }`}
            >
              {getGenderLabel(player.gender)}
            </span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
              {slotName}
            </span>
            <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${statusInfo.className}`}>
              {statusInfo.label}
            </span>
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center py-2">
          <PlayerPhoto
            key={player.id}
            src={player.image_url}
            name={player.name}
            size="2xl"
            priority
          />
        </div>

        <div className="rounded-xl bg-muted/40 border border-border/50 divide-y divide-border/40 text-sm">
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <span className="text-xs text-muted-foreground">Role / Category</span>
            <span className="font-medium text-foreground text-right">
              {player.category || player.player_role || "—"}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <span className="text-xs text-muted-foreground">Base Price</span>
            <span className="font-display font-semibold text-foreground tabular-nums">
              {formatCurrency(player.base_price)}
            </span>
          </div>
          {tags.length > 0 && (
            <div className="flex items-start justify-between gap-3 px-3.5 py-2.5">
              <span className="text-xs text-muted-foreground shrink-0">Skills</span>
              <span className="text-xs text-foreground/90 text-right">{tags.join(" · ")}</span>
            </div>
          )}
          {player.status === "sold" && (
            <>
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <span className="text-xs text-muted-foreground">Sold To</span>
                <span className="font-medium text-neon-green text-right">
                  {soldTeam ? `${soldTeam.logo_emoji} ${soldTeam.name}` : "Unknown"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <span className="text-xs text-muted-foreground">Final Price</span>
                <span className="font-display font-bold text-secondary tabular-nums">
                  {formatCurrency(player.sold_price)}
                </span>
              </div>
            </>
          )}
          {player.status === "allocated" && allocatedTeam && (
            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
              <span className="text-xs text-muted-foreground">Assigned Team</span>
              <span className="font-medium text-accent text-right">
                {allocatedTeam.logo_emoji} {allocatedTeam.name}
              </span>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
