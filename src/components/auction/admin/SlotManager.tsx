import { useState, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import { Plus, Search, Trash2, ArrowRight, Pencil, Check, X } from "lucide-react";
import {
  formatCurrency,
  getGenderLabel,
  getRpcErrorMessage,
  getSlotLabel,
  type Player,
  type Slot,
} from "@/lib/auctionCalc";

interface Props {
  roomId: string;
  players: Player[];
  slots: Slot[];
  onChanged: () => void;
}

const PAGE_SIZE = 100;

export default function SlotManager({ roomId, players, slots, onChanged }: Props) {
  const [newSlotName, setNewSlotName] = useState("");
  const [creatingSlot, setCreatingSlot] = useState(false);
  const [editingSlotId, setEditingSlotId] = useState<string | null>(null);
  const [editingSlotName, setEditingSlotName] = useState("");

  const [search, setSearch] = useState("");
  const [genderFilter, setGenderFilter] = useState<"all" | "boys" | "girls">("all");
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [destinationSlot, setDestinationSlot] = useState<string>("");
  const [assigning, setAssigning] = useState(false);
  const [page, setPage] = useState(0);

  const generalCount = useMemo(() => players.filter((p) => !p.slot_id).length, [players]);

  const filteredPlayers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return players.filter((p) => {
      if (genderFilter !== "all" && p.gender !== genderFilter) return false;
      if (sourceFilter === "general" && p.slot_id) return false;
      if (sourceFilter !== "all" && sourceFilter !== "general" && p.slot_id !== sourceFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.category ?? "").toLowerCase().includes(q) ||
        (p.player_role ?? "").toLowerCase().includes(q)
      );
    });
  }, [players, search, genderFilter, sourceFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredPlayers.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageRows = filteredPlayers.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const handleCreateSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newSlotName.trim();
    if (!trimmed) return;
    setCreatingSlot(true);
    try {
      const maxOrder = slots.length > 0 ? Math.max(...slots.map((s) => s.sort_order)) : 0;
      const { error } = await supabase.from("slots").insert({
        room_id: roomId,
        name: trimmed,
        sort_order: maxOrder + 1,
      });
      if (error) {
        toast.error(getRpcErrorMessage(error, "Could not create slot"));
        return;
      }
      toast.success(`Slot "${trimmed}" created.`);
      setNewSlotName("");
      onChanged();
    } finally {
      setCreatingSlot(false);
    }
  };

  const handleRenameSlot = async (slotId: string) => {
    const trimmed = editingSlotName.trim();
    if (!trimmed) return;
    const { error } = await supabase.from("slots").update({ name: trimmed }).eq("id", slotId);
    if (error) {
      toast.error(getRpcErrorMessage(error, "Could not rename slot"));
      return;
    }
    toast.success("Slot renamed");
    setEditingSlotId(null);
    onChanged();
  };

  const handleDeleteSlot = async (slot: Slot) => {
    const count = players.filter((p) => p.slot_id === slot.id).length;
    if (count > 0) {
      const { error: moveErr } = await supabase
        .from("players")
        .update({ slot_id: null, slot: 0 })
        .eq("room_id", roomId)
        .eq("slot_id", slot.id);
      if (moveErr) {
        toast.error(getRpcErrorMessage(moveErr, "Failed to move players back to General"));
        return;
      }
    }
    const { error } = await supabase.from("slots").delete().eq("id", slot.id);
    if (error) {
      toast.error(getRpcErrorMessage(error, "Could not delete slot"));
      return;
    }
    if (sourceFilter === slot.id) setSourceFilter("all");
    if (destinationSlot === slot.id) setDestinationSlot("");
    toast.success(
      count > 0
        ? `Deleted "${slot.name}" and moved ${count} player(s) to General.`
        : `Deleted "${slot.name}".`
    );
    onChanged();
  };

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllFiltered = () => {
    const allSelected =
      filteredPlayers.length > 0 && filteredPlayers.every((p) => selectedIds.has(p.id));
    if (allSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const p of filteredPlayers) next.delete(p.id);
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const p of filteredPlayers) next.add(p.id);
        return next;
      });
    }
  };

  const handleAssignSelected = async () => {
    if (selectedIds.size === 0) {
      toast.error("Select at least one player first.");
      return;
    }
    setAssigning(true);
    try {
      const targetSlot = destinationSlot ? slots.find((s) => s.id === destinationSlot) : null;
      const ids = Array.from(selectedIds);
      const CHUNK = 200;
      for (let i = 0; i < ids.length; i += CHUNK) {
        const batch = ids.slice(i, i + CHUNK);
        const { error } = await supabase
          .from("players")
          .update({
            slot_id: targetSlot ? targetSlot.id : null,
            slot: targetSlot ? targetSlot.sort_order : 0,
          })
          .eq("room_id", roomId)
          .in("id", batch);
        if (error) {
          toast.error(getRpcErrorMessage(error, "Failed to update slot assignment"));
          return;
        }
      }
      toast.success(
        targetSlot
          ? `Moved ${ids.length} player(s) to "${targetSlot.name}".`
          : `Moved ${ids.length} player(s) to General.`
      );
      setSelectedIds(new Set());
      onChanged();
    } finally {
      setAssigning(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Create & manage unlimited-capacity slots */}
      <div className="scoreboard-border rounded-2xl p-4 sm:p-5 space-y-4">
        <div>
          <h2 className="font-display text-base text-foreground tracking-wide">Slot Management</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Slots hold unlimited players. Unassigned players stay in General.
          </p>
        </div>

        <form onSubmit={(e) => void handleCreateSlot(e)} className="flex flex-col sm:flex-row gap-2">
          <Input
            value={newSlotName}
            onChange={(e) => setNewSlotName(e.target.value)}
            placeholder="e.g. Marquee, Slot 1, Girls Pool"
            className="bg-muted border-border text-sm h-11 sm:h-9 flex-1"
            required
          />
          <Button type="submit" variant="neon" className="h-11 sm:h-9 whitespace-nowrap" disabled={creatingSlot}>
            <Plus className="w-4 h-4 mr-1.5" /> Create Slot
          </Button>
        </form>

        {/* Slot list */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => { setSourceFilter("general"); setPage(0); }}
            className={`min-h-[40px] sm:min-h-0 px-3 py-1.5 rounded-lg text-xs border transition-colors ${
              sourceFilter === "general"
                ? "border-primary/50 bg-primary/15 text-primary font-medium"
                : "border-border/60 bg-muted/50 text-foreground/85 hover:bg-muted"
            }`}
          >
            General <span className="text-muted-foreground tabular-nums">({generalCount})</span>
          </button>

          {slots.map((slot) => {
            const count = players.filter((p) => p.slot_id === slot.id).length;
            const isEditing = editingSlotId === slot.id;
            return (
              <div
                key={slot.id}
                className={`min-h-[40px] sm:min-h-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border ${
                  sourceFilter === slot.id
                    ? "border-primary/50 bg-primary/15 text-primary"
                    : "border-border/60 bg-muted/50 text-foreground/85"
                }`}
              >
                {isEditing ? (
                  <>
                    <Input
                      value={editingSlotName}
                      onChange={(e) => setEditingSlotName(e.target.value)}
                      className="h-7 w-28 text-xs bg-background border-border px-2"
                    />
                    <button type="button" onClick={() => void handleRenameSlot(slot.id)} className="text-neon-green p-1" aria-label="Save slot name">
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => setEditingSlotId(null)} className="text-muted-foreground p-1" aria-label="Cancel rename">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => { setSourceFilter(slot.id); setPage(0); }}
                      className="font-medium whitespace-nowrap"
                    >
                      {slot.name}
                    </button>
                    <span className="text-muted-foreground tabular-nums">({count})</span>
                    <button
                      type="button"
                      onClick={() => { setEditingSlotId(slot.id); setEditingSlotName(slot.name); }}
                      className="text-muted-foreground hover:text-foreground p-1"
                      title="Rename slot"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSlot(slot)}
                      className="text-destructive/75 hover:text-destructive p-1"
                      title="Delete slot (moves players to General)"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Bulk assign players */}
      <div className="scoreboard-border rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(0); }}
              placeholder="Search players..."
              className="pl-9 bg-muted border-border text-sm h-11 sm:h-9"
            />
          </div>
          <div className="flex gap-2">
            <select
              value={genderFilter}
              onChange={(e) => { setGenderFilter(e.target.value as typeof genderFilter); setPage(0); }}
              className="flex-1 sm:flex-none h-11 sm:h-9 px-3 rounded-md bg-muted border border-border text-sm sm:text-xs text-foreground"
            >
              <option value="all">All groups</option>
              <option value="boys">Boys</option>
              <option value="girls">Girls</option>
            </select>
            <select
              value={sourceFilter}
              onChange={(e) => { setSourceFilter(e.target.value); setPage(0); }}
              className="flex-1 sm:flex-none h-11 sm:h-9 px-3 rounded-md bg-muted border border-border text-sm sm:text-xs text-foreground"
            >
              <option value="all">All slots ({players.length})</option>
              <option value="general">General ({generalCount})</option>
              {slots.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({players.filter((p) => p.slot_id === s.id).length})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Move action bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl bg-muted/50 border border-border/50">
          <div className="flex items-center gap-3 flex-wrap">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 sm:h-8 text-xs"
              onClick={toggleAllFiltered}
              disabled={filteredPlayers.length === 0}
            >
              {filteredPlayers.length > 0 && filteredPlayers.every((p) => selectedIds.has(p.id))
                ? "Unselect all"
                : `Select all (${filteredPlayers.length})`}
            </Button>
            <span className="text-xs font-medium text-primary tabular-nums">
              {selectedIds.size} selected
            </span>
            {selectedIds.size > 0 && (
              <button
                type="button"
                className="text-xs text-muted-foreground hover:text-foreground underline"
                onClick={() => setSelectedIds(new Set())}
              >
                Clear
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <ArrowRight className="w-3.5 h-3.5 text-muted-foreground hidden sm:block" />
            <select
              value={destinationSlot}
              onChange={(e) => setDestinationSlot(e.target.value)}
              className="h-10 sm:h-8 px-3 rounded-md bg-background border border-border text-sm sm:text-xs text-foreground"
            >
              <option value="">General (Unassigned)</option>
              {slots.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
            <Button
              variant="neon"
              className="h-10 sm:h-8 text-xs whitespace-nowrap"
              disabled={selectedIds.size === 0 || assigning}
              onClick={() => void handleAssignSelected()}
            >
              {assigning ? "Moving..." : "Move Selected"}
            </Button>
          </div>
        </div>

        {/* Mobile selectable cards */}
        <div className="md:hidden space-y-2 max-h-[420px] overflow-y-auto">
          {pageRows.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">No players found.</p>
          ) : (
            pageRows.map((p) => {
              const checked = selectedIds.has(p.id);
              return (
                <div
                  key={p.id}
                  onClick={() => toggleOne(p.id)}
                  className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                    checked ? "border-primary/40 bg-primary/10" : "border-border/50 bg-muted/20"
                  }`}
                >
                  <div onClick={(e) => e.stopPropagation()} className="flex items-center justify-center min-w-[28px] min-h-[28px]">
                    <Checkbox
                      checked={checked}
                      onCheckedChange={() => toggleOne(p.id)}
                      aria-label={`Select ${p.name}`}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground truncate">{p.name}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      {getGenderLabel(p.gender)} · {formatCurrency(p.base_price)} · {getSlotLabel(p, slots)}
                    </p>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop table */}
        <div className="hidden md:block overflow-x-auto border border-border/50 rounded-lg max-h-[420px] overflow-y-auto">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-card border-b border-border/60">
              <tr className="text-muted-foreground">
                <th className="w-10 p-2.5 text-center">
                  <Checkbox
                    checked={filteredPlayers.length > 0 && filteredPlayers.every((p) => selectedIds.has(p.id))}
                    onCheckedChange={toggleAllFiltered}
                    aria-label="Select all filtered players"
                  />
                </th>
                <th className="text-left p-2.5 font-medium">Player</th>
                <th className="text-left p-2.5 font-medium">Group</th>
                <th className="text-left p-2.5 font-medium">Role / Style</th>
                <th className="text-right p-2.5 font-medium">Base</th>
                <th className="text-left p-2.5 font-medium">Current Slot</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-muted-foreground">
                    No players found. Add players or import a CSV first.
                  </td>
                </tr>
              ) : (
                pageRows.map((p) => {
                  const checked = selectedIds.has(p.id);
                  return (
                    <tr
                      key={p.id}
                      onClick={() => toggleOne(p.id)}
                      className={`border-b border-border/30 last:border-0 cursor-pointer transition-colors ${
                        checked ? "bg-primary/10" : "hover:bg-muted/30"
                      }`}
                    >
                      <td className="p-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          checked={checked}
                          onCheckedChange={() => toggleOne(p.id)}
                          aria-label={`Select ${p.name}`}
                        />
                      </td>
                      <td className="p-2.5 font-medium text-foreground">{p.name}</td>
                      <td className="p-2.5 text-muted-foreground">{getGenderLabel(p.gender)}</td>
                      <td className="p-2.5 text-muted-foreground">
                        {[p.category, p.batting_hand, p.bowling_type].filter(Boolean).join(" · ") || "—"}
                      </td>
                      <td className="p-2.5 text-right tabular-nums">{formatCurrency(p.base_price)}</td>
                      <td className={`p-2.5 font-medium ${p.slot_id ? "text-primary" : "text-muted-foreground"}`}>
                        {getSlotLabel(p, slots)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="tabular-nums">Page {safePage + 1} of {totalPages}</span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" className="h-9 sm:h-7 px-3 text-xs" disabled={safePage === 0} onClick={() => setPage((x) => Math.max(0, x - 1))}>
                Previous
              </Button>
              <Button variant="outline" size="sm" className="h-9 sm:h-7 px-3 text-xs" disabled={safePage >= totalPages - 1} onClick={() => setPage((x) => Math.min(totalPages - 1, x + 1))}>
                Next
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
