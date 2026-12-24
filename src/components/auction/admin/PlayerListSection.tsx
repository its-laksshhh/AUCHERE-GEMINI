import { useState, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Plus, Search, Pencil, Trash2, Play, UserX, RotateCcw } from "lucide-react";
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
  title: string;
  subtitle?: string;
  players: Player[];
  slots: Slot[];
  teams: Team[];
  showGenderFilter?: boolean;
  addButtonLabel?: string;
  extraHeaderAction?: React.ReactNode;
  hasActivePlayer: boolean;
  busy: boolean;
  onAddPlayer: () => void;
  onEditPlayer: (player: Player) => void;
  onEditSoldPlayer: (player: Player) => void;
  onDeletePlayer: (player: Player) => void;
  onMoveSlot: (playerId: string, slotId: string | null) => void;
  onStartBidding: (player: Player) => void;
  onMarkUnsold: (player: Player) => void;
  onReturnToPool: (player: Player) => void;
}

const PAGE_SIZE = 50;

function statusSummary(p: Player, teams: Team[]) {
  const markedUnsold = isMarkedUnsold(p);
  if (p.status === "sold") {
    const team = p.sold_to_team_id ? teams.find((t) => t.id === p.sold_to_team_id) : null;
    return {
      label: `Sold · ${formatCurrency(p.sold_price)}`,
      sub: team?.name ?? "Unknown team",
      tone: "text-secondary",
    };
  }
  if (p.status === "allocated") {
    const team = p.allocated_to_team_id ? teams.find((t) => t.id === p.allocated_to_team_id) : null;
    return {
      label: "Allocated",
      sub: team?.name ?? "Assigned",
      tone: "text-accent",
    };
  }
  if (p.status === "bidding") {
    return { label: "Live now", sub: null, tone: "text-primary" };
  }
  if (markedUnsold) {
    return { label: "Unsold", sub: null, tone: "text-destructive" };
  }
  return { label: "In pool", sub: null, tone: "text-muted-foreground" };
}

export default function PlayerListSection({
  title,
  subtitle,
  players,
  slots,
  teams,
  showGenderFilter = true,
  addButtonLabel = "Add Player",
  extraHeaderAction,
  hasActivePlayer,
  busy,
  onAddPlayer,
  onEditPlayer,
  onEditSoldPlayer,
  onDeletePlayer,
  onMoveSlot,
  onStartBidding,
  onMarkUnsold,
  onReturnToPool,
}: Props) {
  const [search, setSearch] = useState("");
  const [genderFilter, setGenderFilter] = useState<"all" | "boys" | "girls">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "pool" | "bidding" | "sold" | "unsold" | "allocated">("all");
  const [page, setPage] = useState(0);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return players.filter((p) => {
      if (showGenderFilter && genderFilter !== "all" && p.gender !== genderFilter) return false;
      if (statusFilter === "pool" && !(p.status === "unsold" && !p.marked_unsold_at)) return false;
      if (statusFilter === "unsold" && !isMarkedUnsold(p)) return false;
      if (statusFilter === "bidding" && p.status !== "bidding") return false;
      if (statusFilter === "sold" && p.status !== "sold") return false;
      if (statusFilter === "allocated" && p.status !== "allocated") return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.category ?? "").toLowerCase().includes(q) ||
        (p.player_role ?? "").toLowerCase().includes(q) ||
        (p.bowling_type ?? "").toLowerCase().includes(q)
      );
    });
  }, [players, search, genderFilter, statusFilter, showGenderFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageRows = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-base text-foreground tracking-wide">{title}</h2>
          {subtitle && <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{subtitle}</p>}
        </div>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
          {extraHeaderAction}
          <Button
            variant="neon"
            onClick={onAddPlayer}
            className="h-11 sm:h-9 w-full sm:w-auto text-sm sm:text-xs whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4 mr-1.5" /> {addButtonLabel}
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(0); }}
            placeholder="Search by name or role..."
            className="pl-9 bg-muted border-border text-sm h-11 sm:h-9"
          />
        </div>
        <div className="flex gap-2">
          {showGenderFilter && (
            <select
              value={genderFilter}
              onChange={(e) => { setGenderFilter(e.target.value as typeof genderFilter); setPage(0); }}
              className="flex-1 sm:flex-none h-11 sm:h-9 px-3 rounded-md bg-muted border border-border text-sm sm:text-xs text-foreground"
            >
              <option value="all">All groups</option>
              <option value="boys">Boys</option>
              <option value="girls">Girls</option>
            </select>
          )}
          <select
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value as typeof statusFilter); setPage(0); }}
            className="flex-1 sm:flex-none h-11 sm:h-9 px-3 rounded-md bg-muted border border-border text-sm sm:text-xs text-foreground"
          >
            <option value="all">All statuses</option>
            <option value="pool">In pool</option>
            <option value="bidding">Live now</option>
            <option value="sold">Sold</option>
            <option value="unsold">Unsold</option>
            <option value="allocated">Allocated</option>
          </select>
        </div>
        <span className="text-xs text-muted-foreground tabular-nums whitespace-nowrap">
          {filtered.length} player{filtered.length === 1 ? "" : "s"}
        </span>
      </div>

      {/* Mobile card list */}
      <div className="md:hidden space-y-2.5">
        {pageRows.length === 0 ? (
          <div className="scoreboard-border rounded-xl p-8 text-center text-sm text-muted-foreground">
            No players match your filters.
          </div>
        ) : (
          pageRows.map((p) => {
            const tags = getPlayerTags(p);
            const markedUnsold = isMarkedUnsold(p);
            const status = statusSummary(p, teams);

            return (
              <div key={p.id} className="scoreboard-border rounded-xl p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <PlayerPhoto src={p.image_url} name={p.name} size="sm" />
                    <div className="min-w-0 space-y-1">
                      <h3 className="font-semibold text-[15px] text-foreground leading-snug truncate">{p.name}</h3>
                      <p className="text-xs text-muted-foreground">
                        <span>{getGenderLabel(p.gender)}</span>
                        {p.category && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span>{p.category}</span>
                          </>
                        )}
                        <span aria-hidden="true"> · </span>
                        <span className="tabular-nums text-foreground/80">{formatCurrency(p.base_price)}</span>
                      </p>
                      {tags.length > 0 && (
                        <p className="text-[11px] text-muted-foreground/80">{tags.join(" · ")}</p>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className={`text-xs font-medium whitespace-nowrap ${status.tone}`}>{status.label}</p>
                    {status.sub && <p className="text-[11px] text-foreground/80 mt-0.5 truncate max-w-[120px]">{status.sub}</p>}
                  </div>
                </div>

                {/* Slot picker */}
                <select
                  value={p.slot_id ?? ""}
                  onChange={(e) => onMoveSlot(p.id, e.target.value || null)}
                  disabled={busy}
                  aria-label={`Slot for ${p.name}`}
                  className="w-full h-10 px-3 rounded-lg bg-muted border border-border text-sm text-foreground"
                >
                  <option value="">Slot: General</option>
                  {slots.map((s) => (
                    <option key={s.id} value={s.id}>Slot: {s.name}</option>
                  ))}
                </select>

                {/* Touch-friendly actions */}
                <div className="flex items-center gap-2 pt-0.5 flex-wrap">
                  {p.status === "unsold" && (
                    <Button
                      variant="neon"
                      className="flex-1 min-w-[100px] h-10 text-xs"
                      disabled={hasActivePlayer || busy}
                      onClick={() => onStartBidding(p)}
                    >
                      <Play className="w-3.5 h-3.5 mr-1.5" /> Start Bid
                    </Button>
                  )}
                  {p.status === "unsold" && !markedUnsold && (
                    <Button
                      variant="outline"
                      className="h-10 px-3 text-xs text-muted-foreground"
                      disabled={busy}
                      onClick={() => onMarkUnsold(p)}
                    >
                      <UserX className="w-3.5 h-3.5 mr-1" /> Unsold
                    </Button>
                  )}
                  {(markedUnsold || p.status === "sold") && (
                    <Button
                      variant="outline"
                      className="h-10 px-3 text-xs"
                      disabled={busy}
                      onClick={() => onReturnToPool(p)}
                    >
                      <RotateCcw className="w-3.5 h-3.5 mr-1" /> Pool
                    </Button>
                  )}
                  {p.status === "sold" ? (
                    <Button
                      variant="secondary"
                      className="flex-1 h-10 text-xs"
                      onClick={() => onEditSoldPlayer(p)}
                    >
                      <Pencil className="w-3.5 h-3.5 mr-1" /> Edit Sale
                    </Button>
                  ) : (
                    <Button
                      variant="outline"
                      className="h-10 w-10 p-0 shrink-0"
                      onClick={() => onEditPlayer(p)}
                      aria-label={`Edit ${p.name}`}
                    >
                      <Pencil className="w-4 h-4" />
                    </Button>
                  )}
                  {p.status !== "sold" && p.status !== "bidding" && (
                    <Button
                      variant="ghost"
                      className="h-10 w-10 p-0 text-destructive/80 hover:text-destructive shrink-0"
                      disabled={busy}
                      onClick={() => onDeletePlayer(p)}
                      aria-label={`Delete ${p.name}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Desktop table */}
      <div className="hidden md:block scoreboard-border rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border/60 text-muted-foreground bg-muted/20">
                <th className="text-left p-3 font-medium">Player</th>
                <th className="text-left p-3 font-medium">Role</th>
                <th className="text-left p-3 font-medium">Slot</th>
                <th className="text-right p-3 font-medium">Base</th>
                <th className="text-left p-3 font-medium">Status</th>
                <th className="text-right p-3 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-muted-foreground">
                    No players match your filters.
                  </td>
                </tr>
              ) : (
                pageRows.map((p) => {
                  const tags = getPlayerTags(p);
                  const markedUnsold = isMarkedUnsold(p);
                  const status = statusSummary(p, teams);

                  return (
                    <tr key={p.id} className="border-b border-border/30 last:border-0 hover:bg-muted/20">
                      <td className="p-3">
                        <div className="flex items-center gap-2.5">
                          <PlayerPhoto src={p.image_url} name={p.name} size="xs" />
                          <div className="min-w-0">
                            <p className="font-medium text-foreground text-[13px] truncate">{p.name}</p>
                            <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                              {getGenderLabel(p.gender)}
                              {tags.length > 0 ? ` · ${tags.join(" · ")}` : ""}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="p-3 text-muted-foreground whitespace-nowrap">
                        {p.category || "—"}
                      </td>
                      <td className="p-3">
                        <select
                          value={p.slot_id ?? ""}
                          onChange={(e) => onMoveSlot(p.id, e.target.value || null)}
                          disabled={busy}
                          className="h-8 px-2 rounded bg-muted border border-border text-xs text-foreground max-w-[150px]"
                          aria-label={`Slot for ${p.name}`}
                        >
                          <option value="">General</option>
                          {slots.map((s) => (
                            <option key={s.id} value={s.id}>{s.name}</option>
                          ))}
                        </select>
                        <span className="sr-only">{getSlotLabel(p, slots)}</span>
                      </td>
                      <td className="p-3 text-right tabular-nums text-foreground/90 font-medium whitespace-nowrap">
                        {formatCurrency(p.base_price)}
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        <span className={`font-medium ${status.tone}`}>{status.label}</span>
                        {status.sub && <p className="text-[11px] text-muted-foreground">{status.sub}</p>}
                      </td>
                      <td className="p-3">
                        <div className="flex items-center justify-end gap-1">
                          {p.status === "unsold" && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 p-0 text-primary"
                              disabled={hasActivePlayer || busy}
                              onClick={() => onStartBidding(p)}
                              title="Put up for auction"
                            >
                              <Play className="w-3.5 h-3.5" />
                            </Button>
                          )}
                          {p.status === "unsold" && !markedUnsold && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
                              disabled={busy}
                              onClick={() => onMarkUnsold(p)}
                              title="Mark as unsold"
                            >
                              <UserX className="w-3.5 h-3.5" />
                            </Button>
                          )}
                          {(markedUnsold || p.status === "sold") && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 p-0 text-muted-foreground"
                              disabled={busy}
                              onClick={() => onReturnToPool(p)}
                              title="Return to auction pool"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </Button>
                          )}
                          {p.status === "sold" ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 p-0 text-secondary"
                              onClick={() => onEditSoldPlayer(p)}
                              title="Edit sold team or bid price"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </Button>
                          ) : (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
                              onClick={() => onEditPlayer(p)}
                              title="Edit player details"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </Button>
                          )}
                          {p.status !== "sold" && p.status !== "bidding" && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 p-0 text-destructive/70 hover:text-destructive"
                              disabled={busy}
                              onClick={() => onDeletePlayer(p)}
                              title="Delete player"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-muted-foreground pt-1">
          <span className="tabular-nums">
            Page {safePage + 1} of {totalPages}
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-9 sm:h-7 px-3 text-xs"
              disabled={safePage === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-9 sm:h-7 px-3 text-xs"
              disabled={safePage >= totalPages - 1}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
