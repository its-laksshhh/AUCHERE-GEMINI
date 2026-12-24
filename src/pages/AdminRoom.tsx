import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { useParams, Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase, supabaseProjectRef } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { toast } from "sonner";
import type { Tables } from "@/integrations/supabase/types";
import {
  LayoutDashboard,
  Users,
  Upload,
  UserCheck,
  Sparkles,
  Layers,
  Inbox,
  UserX,
  Shield,
  ClipboardList,
  Gavel,
  Copy,
  AlertTriangle,
  Search,
  ExternalLink,
  Link2,
  Plus,
  Menu,
  ChevronRight,
  Home,
  Shuffle,
} from "lucide-react";
import PlayerCard from "@/components/auction/PlayerCard";
import TeamPanel from "@/components/auction/TeamPanel";
import BidLog from "@/components/auction/BidLog";
import BulkCsvUpload from "@/components/auction/admin/BulkCsvUpload";
import SlotManager from "@/components/auction/admin/SlotManager";
import UnsoldManager from "@/components/auction/admin/UnsoldManager";
import ManualSellPanel from "@/components/auction/admin/ManualSellPanel";
import EditSoldPlayerDialog from "@/components/auction/admin/EditSoldPlayerDialog";
import PlayerFormDialog, { type PlayerFormValues } from "@/components/auction/admin/PlayerFormDialog";
import PlayerListSection from "@/components/auction/admin/PlayerListSection";
import RandomDistributionDialog from "@/components/auction/admin/RandomDistributionDialog";
import AuditLogPanel from "@/components/auction/admin/AuditLogPanel";
import { useAuctionSounds } from "@/hooks/useAuctionSounds";
import {
  computeTeamStats,
  formatCurrency,
  getDistributablePlayers,
  getRpcErrorMessage,
  getSlotLabel,
  isAuctionPoolPlayer,
  isMarkedUnsold,
  type Player,
  type Slot,
  type Team,
} from "@/lib/auctionCalc";
import type { PlayerGender } from "@/lib/csvPlayers";
import { saveRecentHostRoom } from "@/lib/recentHostRooms";

type Room = Tables<"rooms">;
type Bid = Tables<"bids">;
type AuditLog = Tables<"auction_audit_logs">;

type SectionId =
  | "overview"
  | "players"
  | "csv"
  | "boys"
  | "girls"
  | "slots"
  | "general"
  | "unsold"
  | "teams"
  | "team-players"
  | "auction";

const NAV_ITEMS: Array<{ id: SectionId; label: string; shortLabel: string; icon: typeof LayoutDashboard }> = [
  { id: "overview", label: "Overview", shortLabel: "Home", icon: LayoutDashboard },
  { id: "auction", label: "Live Auction", shortLabel: "Live", icon: Gavel },
  { id: "players", label: "All Players", shortLabel: "Players", icon: Users },
  { id: "csv", label: "Bulk CSV Upload", shortLabel: "CSV", icon: Upload },
  { id: "boys", label: "Boys Players", shortLabel: "Boys", icon: UserCheck },
  { id: "girls", label: "Girls Players", shortLabel: "Girls", icon: Sparkles },
  { id: "slots", label: "Slot Management", shortLabel: "Slots", icon: Layers },
  { id: "general", label: "General Slot", shortLabel: "General", icon: Inbox },
  { id: "unsold", label: "Unsold Players", shortLabel: "Unsold", icon: UserX },
  { id: "teams", label: "Teams & Budgets", shortLabel: "Teams", icon: Shield },
  { id: "team-players", label: "Team Squads", shortLabel: "Squads", icon: ClipboardList },
];

const MOBILE_PRIMARY_IDS: SectionId[] = ["overview", "auction", "players", "teams"];

async function fetchAllRoomPlayers(roomId: string): Promise<Player[]> {
  const PAGE = 1000;
  let from = 0;
  const all: Player[] = [];
  while (true) {
    const { data, error } = await supabase
      .from("players")
      .select("*")
      .eq("room_id", roomId)
      .order("name", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    all.push(...data);
    if (data.length < PAGE) break;
    from += PAGE;
  }
  return all;
}

async function ensureActiveHostSession() {
  const { data: sessionData } = await supabase.auth.getSession();
  if (sessionData.session) return sessionData.session.user;
  const { data: refreshed, error: refreshErr } = await supabase.auth.refreshSession();
  if (!refreshErr && refreshed.session) return refreshed.session.user;
  throw new Error("Your session expired. Please refresh the page and try again.");
}

export default function AdminRoom() {
  const { roomId } = useParams<{ roomId: string }>();
  const { user, loading: authLoading } = useAuth();

  const [activeSection, setActiveSection] = useState<SectionId>("overview");
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [room, setRoom] = useState<Room | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [bids, setBids] = useState<Bid[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [migrationNeeded, setMigrationNeeded] = useState(false);
  const [migrationErrorDetail, setMigrationErrorDetail] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [claimingHost, setClaimingHost] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);

  // Dialog state
  const [playerFormOpen, setPlayerFormOpen] = useState(false);
  const [editingPlayer, setEditingPlayer] = useState<Player | null>(null);
  const [formDefaultGender, setFormDefaultGender] = useState<PlayerGender>("boys");
  const [formDefaultSlotId, setFormDefaultSlotId] = useState<string | null>(null);
  const [editingSoldPlayer, setEditingSoldPlayer] = useState<Player | null>(null);

  // Budget editing
  const [editingBudgetTeamId, setEditingBudgetTeamId] = useState<string | null>(null);
  const [budgetInput, setBudgetInput] = useState("");
  const [masterPurseInput, setMasterPurseInput] = useState("");
  const [masterPurseError, setMasterPurseError] = useState<string | null>(null);
  const [masterPurseConfirmOpen, setMasterPurseConfirmOpen] = useState(false);
  const [masterPurseSaving, setMasterPurseSaving] = useState(false);
  const [generalDistOpen, setGeneralDistOpen] = useState(false);

  // Live Auction player picker filters
  const [auctionSlotFilter, setAuctionSlotFilter] = useState<string>("all");
  const [auctionGenderFilter, setAuctionGenderFilter] = useState<"all" | "boys" | "girls">("all");
  const [auctionSearch, setAuctionSearch] = useState("");

  const { playBid, playSold, playStart } = useAuctionSounds();
  const fetchingRef = useRef(false);

  const fetchData = useCallback(async () => {
    if (!roomId || !user || fetchingRef.current) return;
    fetchingRef.current = true;
    try {
      const [roomRes, allPlayers, teamsRes, bidsRes, slotsRes, auditRes] = await Promise.all([
        supabase.from("rooms").select("*").eq("id", roomId).maybeSingle(),
        fetchAllRoomPlayers(roomId),
        supabase.from("teams").select("*").eq("room_id", roomId).order("name"),
        supabase.from("bids").select("*").eq("room_id", roomId).order("created_at", { ascending: false }).limit(50),
        supabase.from("slots").select("*").eq("room_id", roomId).order("sort_order").order("name"),
        supabase.from("auction_audit_logs").select("*").eq("room_id", roomId).order("created_at", { ascending: false }).limit(40),
      ]);

      if (roomRes.data) setRoom(roomRes.data);
      setPlayers(allPlayers);
      if (teamsRes.data) setTeams(teamsRes.data);
      if (bidsRes.data) setBids(bidsRes.data);

      const slotsMissing = Boolean(
        slotsRes.error && (slotsRes.error.code === "PGRST205" || slotsRes.error.message.includes("public.slots"))
      );
      const auditMissing = Boolean(
        auditRes.error && (auditRes.error.code === "PGRST205" || auditRes.error.message.includes("auction_audit_logs"))
      );
      const missingSchema = slotsMissing || auditMissing;
      setMigrationNeeded(missingSchema);
      setMigrationErrorDetail(
        slotsMissing
          ? slotsRes.error?.message ?? null
          : auditMissing
            ? auditRes.error?.message ?? null
            : null
      );

      if (!slotsRes.error && slotsRes.data) setSlots(slotsRes.data);
      if (!auditRes.error && auditRes.data) setAuditLogs(auditRes.data);
    } catch (err) {
      toast.error(getRpcErrorMessage(err, "Failed to load auction room data"));
    } finally {
      fetchingRef.current = false;
      setLoading(false);
    }
  }, [roomId, user]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setLoading(false);
      return;
    }
    void fetchData();
  }, [authLoading, user, fetchData]);

  useEffect(() => {
    if (room && user && room.admin_id === user.id) {
      saveRecentHostRoom(room);
    }
  }, [room, user]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void fetchData();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [fetchData]);

  useEffect(() => {
    if (!roomId) return;
    const channel = supabase
      .channel(`admin-room-${roomId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "bids", filter: `room_id=eq.${roomId}` }, () => {
        playBid();
        void fetchData();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "teams", filter: `room_id=eq.${roomId}` }, () => void fetchData())
      .on("postgres_changes", { event: "*", schema: "public", table: "players", filter: `room_id=eq.${roomId}` }, () => void fetchData())
      .on("postgres_changes", { event: "*", schema: "public", table: "slots", filter: `room_id=eq.${roomId}` }, () => void fetchData())
      .on("postgres_changes", { event: "*", schema: "public", table: "rooms", filter: `id=eq.${roomId}` }, () => void fetchData())
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [roomId, fetchData, playBid]);

  const currentPlayer = useMemo(() => {
    if (!room?.current_player_id) return null;
    const found = players.find((p) => p.id === room.current_player_id);
    return found && found.status === "bidding" ? found : null;
  }, [room, players]);

  const boysPlayers = useMemo(() => players.filter((p) => p.gender === "boys"), [players]);
  const girlsPlayers = useMemo(() => players.filter((p) => p.gender === "girls"), [players]);
  const generalPlayers = useMemo(() => players.filter((p) => !p.slot_id), [players]);
  const generalEligibleCount = useMemo(
    () => getDistributablePlayers(players, "general").length,
    [players]
  );
  const unsoldPlayers = useMemo(() => players.filter((p) => isMarkedUnsold(p)), [players]);
  const soldPlayers = useMemo(() => players.filter((p) => p.status === "sold"), [players]);
  const allocatedPlayers = useMemo(() => players.filter((p) => p.status === "allocated"), [players]);
  const poolPlayers = useMemo(() => players.filter((p) => isAuctionPoolPlayer(p)), [players]);

  const totalSpentAllTeams = useMemo(
    () => soldPlayers.reduce((sum, p) => sum + (p.sold_price ?? 0), 0),
    [soldPlayers]
  );

  const auctionSelectablePlayers = useMemo(() => {
    const q = auctionSearch.trim().toLowerCase();
    return poolPlayers.filter((p) => {
      if (auctionSlotFilter === "general" && p.slot_id) return false;
      if (auctionSlotFilter !== "all" && auctionSlotFilter !== "general" && p.slot_id !== auctionSlotFilter) return false;
      if (auctionGenderFilter !== "all" && p.gender !== auctionGenderFilter) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || (p.category ?? "").toLowerCase().includes(q);
    });
  }, [poolPlayers, auctionSlotFilter, auctionGenderFilter, auctionSearch]);

  const navigateSection = (id: SectionId) => {
    setActiveSection(id);
    setMoreSheetOpen(false);
  };

  const openAddPlayer = (defaultGender: PlayerGender = "boys", defaultSlotId: string | null = null) => {
    setEditingPlayer(null);
    setFormDefaultGender(defaultGender);
    setFormDefaultSlotId(defaultSlotId);
    setMoreSheetOpen(false);
    setPlayerFormOpen(true);
  };

  const openEditPlayer = (player: Player) => {
    setEditingPlayer(player);
    setPlayerFormOpen(true);
  };

  const handleSavePlayer = async (values: PlayerFormValues, editingPlayerId?: string) => {
    if (!roomId) throw new Error("Room ID is missing. Please reload the page.");
    await ensureActiveHostSession();

    if (editingPlayerId) {
      const { error } = await supabase
        .from("players")
        .update(values)
        .eq("id", editingPlayerId)
        .eq("room_id", roomId);
      if (error) {
        const msg = getRpcErrorMessage(error, "Could not update player");
        toast.error(msg);
        throw new Error(msg);
      }
      toast.success("Player updated");
    } else {
      const { error } = await supabase
        .from("players")
        .insert({ ...values, room_id: roomId });
      if (error) {
        const msg = getRpcErrorMessage(error, "Could not add player");
        toast.error(msg);
        throw new Error(msg);
      }
      toast.success(`Added ${values.name}`);
    }
    await fetchData();
  };

  const handleDeletePlayer = async (player: Player) => {
    if (!roomId) return;
    if (player.status === "sold" || player.status === "bidding") {
      toast.error("Return sold or active players to the pool before deleting.");
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.from("players").delete().eq("id", player.id).eq("room_id", roomId);
      if (error) {
        toast.error(getRpcErrorMessage(error, "Could not delete player"));
        return;
      }
      toast.success(`Removed ${player.name}`);
      await fetchData();
    } finally {
      setBusy(false);
    }
  };

  const handleMoveSlot = async (playerId: string, slotId: string | null) => {
    if (!roomId) return;
    const target = slotId ? slots.find((s) => s.id === slotId) : null;
    setBusy(true);
    try {
      const { error } = await supabase
        .from("players")
        .update({ slot_id: target ? target.id : null, slot: target ? target.sort_order : 0 })
        .eq("id", playerId)
        .eq("room_id", roomId);
      if (error) {
        toast.error(getRpcErrorMessage(error, "Failed to move player"));
        return;
      }
      toast.success(target ? `Moved to ${target.name}` : "Moved to General Slot");
      await fetchData();
    } finally {
      setBusy(false);
    }
  };

  const handleStartBidding = async (player: Player) => {
    if (!roomId || busy || currentPlayer) return;
    setBusy(true);
    try {
      const prevMarkedUnsoldAt = player.marked_unsold_at;
      const { error: pErr } = await supabase
        .from("players")
        .update({ status: "bidding", marked_unsold_at: null })
        .eq("id", player.id)
        .eq("room_id", roomId);
      if (pErr) {
        toast.error(getRpcErrorMessage(pErr, "Could not start bidding"));
        return;
      }
      const { error: rErr } = await supabase
        .from("rooms")
        .update({ current_player_id: player.id, status: "live", timer_enabled: false, timer_end_at: null })
        .eq("id", roomId);
      if (rErr) {
        // Roll back player status so it never gets stuck in 'bidding' without an active room pointer
        await supabase
          .from("players")
          .update({ status: "unsold", marked_unsold_at: prevMarkedUnsoldAt })
          .eq("id", player.id)
          .eq("room_id", roomId);
        toast.error(getRpcErrorMessage(rErr, "Could not update room state"));
        return;
      }
      playStart();
      setActiveSection("auction");
      await fetchData();
    } finally {
      setBusy(false);
    }
  };

  const handleManualSell = async (playerId: string, teamId: string, amount: number) => {
    if (!roomId || busy) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc("manual_sell_player", {
        p_room_id: roomId,
        p_player_id: playerId,
        p_team_id: teamId,
        p_amount: amount,
      });
      if (error) {
        toast.error(getRpcErrorMessage(error, "Sale failed"));
        return;
      }
      const player = players.find((p) => p.id === playerId);
      const team = teams.find((t) => t.id === teamId);
      playSold();
      toast.success(`Sold ${player?.name ?? "player"} to ${team?.name ?? "team"} for ${formatCurrency(amount)}`);
      await fetchData();
    } finally {
      setBusy(false);
    }
  };

  const handleMarkUnsold = async (player: Player) => {
    if (!roomId || busy) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc("mark_player_unsold", {
        p_room_id: roomId,
        p_player_id: player.id,
      });
      if (error) {
        toast.error(getRpcErrorMessage(error, "Could not mark player unsold"));
        return;
      }
      toast.info(`${player.name} moved to Unsold Players`);
      await fetchData();
    } finally {
      setBusy(false);
    }
  };

  const handleReturnToPool = async (player: Player) => {
    if (!roomId || busy) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc("return_player_to_pool", {
        p_room_id: roomId,
        p_player_id: player.id,
      });
      if (error) {
        toast.error(getRpcErrorMessage(error, "Could not return player to pool"));
        return;
      }
      toast.success(`${player.name} returned to auction pool`);
      await fetchData();
    } finally {
      setBusy(false);
    }
  };

  const handleEditSoldConfirm = async (playerId: string, newTeamId: string, newAmount: number) => {
    if (!roomId) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc("edit_sold_player", {
        p_room_id: roomId,
        p_player_id: playerId,
        p_new_team_id: newTeamId,
        p_new_amount: newAmount,
      });
      if (error) {
        toast.error(getRpcErrorMessage(error, "Failed to update sold player"));
        return;
      }
      toast.success("Sold player updated and budgets recalculated");
      await fetchData();
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRandomAllocation = async (
    allocations: Array<{ player_id: string; team_id: string }>
  ) => {
    if (!roomId) return;
    setBusy(true);
    try {
      const { data: count, error } = await supabase.rpc("apply_random_allocation", {
        p_room_id: roomId,
        p_allocations: allocations,
      });
      if (error) {
        toast.error(getRpcErrorMessage(error, "Random distribution failed"));
        return;
      }
      toast.success(`Allocated ${count ?? allocations.length} unsold player(s).`);
      await fetchData();
    } finally {
      setBusy(false);
    }
  };

  const handleUndoAllocation = async (player: Player) => {
    if (!roomId) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc("update_random_allocation", {
        p_room_id: roomId,
        p_player_id: player.id,
        p_new_team_id: null,
      });
      if (error) {
        toast.error(getRpcErrorMessage(error, "Could not undo allocation"));
        return;
      }
      toast.info(`${player.name} returned to Unsold Players`);
      await fetchData();
    } finally {
      setBusy(false);
    }
  };

  const handleReassignAllocation = async (player: Player, newTeamId: string) => {
    if (!roomId) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc("update_random_allocation", {
        p_room_id: roomId,
        p_player_id: player.id,
        p_new_team_id: newTeamId,
      });
      if (error) {
        toast.error(getRpcErrorMessage(error, "Could not reassign allocation"));
        return;
      }
      toast.success("Allocation updated");
      await fetchData();
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateBudget = async (teamId: string) => {
    if (!roomId) return;
    const parsed = parseInt(budgetInput, 10);
    if (!/^\d+$/.test(budgetInput.trim()) || parsed < 0) {
      toast.error("Enter a valid non-negative budget.");
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.rpc("update_team_budget", {
        p_room_id: roomId,
        p_team_id: teamId,
        p_new_budget: parsed,
      });
      if (error) {
        toast.error(getRpcErrorMessage(error, "Could not update team budget"));
        return;
      }
      toast.success("Team budget updated");
      setEditingBudgetTeamId(null);
      await fetchData();
    } finally {
      setBusy(false);
    }
  };

  const handleRequestMasterPurse = (e: React.FormEvent) => {
    e.preventDefault();
    setMasterPurseError(null);
    const cleaned = masterPurseInput.trim();
    if (!/^\d+$/.test(cleaned)) {
      setMasterPurseError("Enter a whole number (0 or greater) in ₹L.");
      return;
    }
    const parsed = Number(cleaned);
    if (!Number.isSafeInteger(parsed) || parsed < 0) {
      setMasterPurseError("Purse amount cannot be negative.");
      return;
    }
    if (teams.length === 0) {
      setMasterPurseError("No teams exist in this room yet.");
      return;
    }
    const blockingTeams = teams
      .map((t) => ({ name: t.name, spent: computeTeamStats(t, players).totalSpent }))
      .filter((item) => item.spent > parsed);
    if (blockingTeams.length > 0) {
      const list = blockingTeams.map((b) => `${b.name} (spent ${formatCurrency(b.spent)})`).join(", ");
      setMasterPurseError(
        `Cannot set all teams purse to ${formatCurrency(parsed)} because these teams have already spent more: ${list}`
      );
      return;
    }
    setMasterPurseConfirmOpen(true);
  };

  const handleConfirmMasterPurse = async () => {
    if (!roomId) return;
    const parsed = Number(masterPurseInput.trim());
    if (!Number.isSafeInteger(parsed) || parsed < 0) return;
    setMasterPurseSaving(true);
    setMasterPurseError(null);
    try {
      const { data: updatedCount, error } = await supabase.rpc("update_all_team_budgets", {
        p_room_id: roomId,
        p_new_budget: parsed,
      });
      if (error) {
        const rawMsg = error.message ?? "";
        const msg =
          error.code === "PGRST202" || rawMsg.toLowerCase().includes("update_all_team_budgets")
            ? "Database update required: run supabase/migrations/20261224000000_general_slot_master_purse_zero_base.sql in your Supabase SQL Editor."
            : getRpcErrorMessage(error, "Could not update all teams' purses");
        setMasterPurseError(msg);
        setMasterPurseConfirmOpen(false);
        toast.error(msg);
        return;
      }
      setMasterPurseConfirmOpen(false);
      setMasterPurseInput("");
      toast.success(`Updated purse to ${formatCurrency(parsed)} for ${updatedCount ?? teams.length} team(s)`);
      await fetchData();
    } finally {
      setMasterPurseSaving(false);
    }
  };

  const copyCode = () => {
    if (!room?.code) return;
    void navigator.clipboard.writeText(room.code);
    toast.success("Room code copied");
  };

  const copyInviteLink = () => {
    if (!room?.code) return;
    const url = `${window.location.origin}/?join=${room.code}`;
    void navigator.clipboard.writeText(url);
    toast.success("Invite link copied");
  };

  const handleClaimHost = async () => {
    if (!room?.code || claimingHost) return;
    setClaimError(null);
    setClaimingHost(true);
    try {
      await ensureActiveHostSession();
      const { data: claimed, error } = await supabase.rpc("claim_room_host", {
        p_room_code: room.code,
      });
      if (error) {
        const msg = error.message ?? "";
        if (error.code === "PGRST202" || msg.toLowerCase().includes("claim_room_host")) {
          throw new Error(
            "One-time database update needed for cross-device host rejoin: run supabase/migrations/20261221000000_open_host_rejoin.sql in your Supabase SQL Editor."
          );
        }
        throw error;
      }
      if (claimed) {
        setRoom(claimed);
        saveRecentHostRoom(claimed);
      }
      toast.success(`Resumed host control for ${room.name}`);
      await fetchData();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Could not resume host control.";
      setClaimError(message);
      toast.error(message);
    } finally {
      setClaimingHost(false);
    }
  };

  if (authLoading || loading) {
    return (
      <div className="min-h-screen stadium-gradient flex items-center justify-center">
        <div className="font-display text-primary text-glow-green tracking-widest animate-pulse">
          Loading Host Dashboard...
        </div>
      </div>
    );
  }

  if (!room) {
    return (
      <div className="min-h-screen stadium-gradient flex items-center justify-center p-6">
        <div className="scoreboard-border rounded-2xl p-6 max-w-md w-full text-center space-y-3">
          <h1 className="font-display text-lg text-destructive tracking-wide">Room Not Found</h1>
          <p className="text-sm text-muted-foreground">This auction room does not exist or could not be loaded.</p>
          <Button asChild variant="neon" className="h-11 sm:h-9">
            <Link to="/">Back to Home</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (!user || room.admin_id !== user.id) {
    return (
      <div className="min-h-screen stadium-gradient flex items-center justify-center p-6">
        <div className="scoreboard-border rounded-2xl p-6 max-w-md w-full text-center space-y-4">
          <div className="space-y-1.5">
            <h1 className="font-display text-lg text-primary tracking-wide">Resume Host Control</h1>
            <p className="text-sm text-muted-foreground">
              This browser isn&apos;t linked as the active host for{" "}
              <span className="text-foreground font-medium">{room.name}</span>{" "}
              (<span className="font-mono text-foreground">{room.code}</span>).
            </p>
          </div>
          {claimError && (
            <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs text-destructive text-left leading-relaxed">
              {claimError}
            </div>
          )}
          <div className="flex flex-col gap-2">
            <Button
              variant="neon"
              className="h-11 w-full"
              disabled={claimingHost}
              onClick={() => void handleClaimHost()}
            >
              {claimingHost ? "Opening..." : "Open as Host"}
            </Button>
            <Button asChild variant="secondary" className="h-11 w-full">
              <Link to={`/room/${room.id}`}>Open Participant View</Link>
            </Button>
            <Button asChild variant="ghost" className="h-10 w-full text-xs text-muted-foreground">
              <Link to="/">Back to Home</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const sectionCount = (id: SectionId): number | null => {
    switch (id) {
      case "players": return players.length;
      case "boys": return boysPlayers.length;
      case "girls": return girlsPlayers.length;
      case "slots": return slots.length;
      case "general": return generalPlayers.length;
      case "unsold": return unsoldPlayers.length;
      case "teams": return teams.length;
      default: return null;
    }
  };

  const secondaryNavActive = !MOBILE_PRIMARY_IDS.includes(activeSection);

  return (
    <div className="min-h-screen stadium-gradient flex flex-col">
      {/* Compact sticky top header (56px) */}
      <header className="sticky top-0 z-30 h-14 border-b border-border/50 px-3 sm:px-5 flex items-center justify-between gap-2 bg-background/90 backdrop-blur-md">
        <div className="flex items-center gap-2 min-w-0">
          <Link
            to="/"
            className="flex items-center justify-center h-9 w-9 rounded-lg bg-muted/70 text-foreground/85 hover:bg-muted transition-colors shrink-0"
            title="Back to Home"
            aria-label="Back to Home"
          >
            <Home className="w-4 h-4" />
          </Link>
          <h1 className="font-display text-sm sm:text-base font-bold text-neon-green tracking-wide truncate">
            {room.name}
          </h1>
          <button
            onClick={copyCode}
            className="flex items-center gap-1 px-2.5 h-8 rounded-lg bg-muted text-xs font-mono font-semibold tracking-wider text-foreground/90 hover:bg-muted/80 transition-colors shrink-0 whitespace-nowrap"
            title="Copy room code"
          >
            <Copy className="w-3 h-3 text-muted-foreground" />
            {room.code}
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={copyInviteLink}
            className="flex items-center justify-center gap-1.5 h-9 min-w-[36px] px-2.5 rounded-lg bg-muted/70 text-xs text-foreground/85 hover:bg-muted transition-colors whitespace-nowrap"
            title="Copy invite link"
            aria-label="Copy invite link"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Invite</span>
          </button>
          <Link
            to={`/room/${room.id}`}
            className="flex items-center justify-center gap-1.5 h-9 min-w-[36px] px-2.5 rounded-lg bg-muted/70 text-xs text-foreground/85 hover:bg-muted transition-colors whitespace-nowrap"
            title="Open Participant View"
            aria-label="Open Participant View"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Live View</span>
          </Link>
        </div>
      </header>

      {/* Migration warning banner if database is missing additive tables */}
      {migrationNeeded && (
        <div className="mx-3 sm:mx-5 mt-3 p-3 rounded-xl border border-secondary/40 bg-secondary/10 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-secondary shrink-0 mt-0.5" />
            <div className="text-foreground/90 space-y-0.5 min-w-0">
              <p>
                <strong>Database update required:</strong> Run{" "}
                <span className="font-mono break-all">supabase/migrations/20261219010000_host_management_features.sql</span>{" "}
                in your Supabase SQL Editor.
              </p>
              {migrationErrorDetail && (
                <p className="text-[11px] text-muted-foreground font-mono break-words">
                  {migrationErrorDetail} (connected database: {supabaseProjectRef})
                </p>
              )}
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="h-9 sm:h-7 text-xs shrink-0 self-end sm:self-center"
            onClick={() => void fetchData()}
          >
            Recheck
          </Button>
        </div>
      )}

      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        {/* Desktop left sidebar */}
        <aside className="hidden lg:flex lg:w-60 shrink-0 flex-col border-r border-border/50 bg-card/30 p-3 gap-1">
          <Button
            variant="neon"
            className="w-full h-10 mb-2 text-xs font-medium justify-center"
            onClick={() => openAddPlayer("boys", null)}
          >
            <Plus className="w-4 h-4 mr-1.5" /> Add Player
          </Button>

          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            const count = sectionCount(item.id);
            return (
              <button
                key={item.id}
                onClick={() => navigateSection(item.id)}
                className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? "bg-primary/15 text-primary"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {count !== null && (
                  <span className="text-[11px] tabular-nums opacity-75">{count}</span>
                )}
              </button>
            );
          })}
        </aside>

        {/* Main workspace */}
        <main className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 sm:py-6 pb-24 lg:pb-8 space-y-5 max-w-6xl w-full mx-auto">
          {/* 1. Overview */}
          {activeSection === "overview" && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
                <div className="scoreboard-border rounded-2xl p-3.5 sm:p-4">
                  <p className="text-xs text-muted-foreground">Players</p>
                  <p className="text-2xl font-display font-bold text-foreground tabular-nums mt-1">{players.length}</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
                    {boysPlayers.length} Boys · {girlsPlayers.length} Girls
                  </p>
                </div>
                <div className="scoreboard-border rounded-2xl p-3.5 sm:p-4">
                  <p className="text-xs text-muted-foreground">Sold</p>
                  <p className="text-2xl font-display font-bold text-secondary tabular-nums mt-1">{soldPlayers.length}</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5 tabular-nums truncate">
                    {formatCurrency(totalSpentAllTeams)} spent
                  </p>
                </div>
                <div className="scoreboard-border rounded-2xl p-3.5 sm:p-4">
                  <p className="text-xs text-muted-foreground">Unsold</p>
                  <p className="text-2xl font-display font-bold text-foreground tabular-nums mt-1">{unsoldPlayers.length}</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
                    {poolPlayers.length} in pool · {allocatedPlayers.length} alloc
                  </p>
                </div>
                <div className="scoreboard-border rounded-2xl p-3.5 sm:p-4">
                  <p className="text-xs text-muted-foreground">Teams</p>
                  <p className="text-2xl font-display font-bold text-neon-green tabular-nums mt-1">{teams.length}</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
                    {slots.length} slot{slots.length === 1 ? "" : "s"} · {generalPlayers.length} general
                  </p>
                </div>
              </div>

              {currentPlayer ? (
                <ManualSellPanel
                  activePlayer={currentPlayer}
                  teams={teams}
                  allPlayers={players}
                  slots={slots}
                  busy={busy}
                  onSell={handleManualSell}
                  onMarkUnsold={handleMarkUnsold}
                />
              ) : (
                <div className="scoreboard-border rounded-2xl p-5 sm:p-6 space-y-4">
                  <div className="space-y-1 text-center">
                    <h2 className="font-display text-sm sm:text-base text-foreground tracking-wide">
                      No player on the block
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Add players or open Live Auction to start bidding manually.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <Button variant="neon" className="h-11 text-sm" onClick={() => navigateSection("auction")}>
                      <Gavel className="w-4 h-4 mr-1.5" /> Live Auction
                    </Button>
                    <Button variant="outline" className="h-11 text-sm" onClick={() => openAddPlayer("boys", null)}>
                      <Plus className="w-4 h-4 mr-1.5" /> Add Player
                    </Button>
                    <Button variant="outline" className="h-11 text-sm" onClick={() => navigateSection("csv")}>
                      <Upload className="w-4 h-4 mr-1.5" /> Bulk CSV
                    </Button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                <div className="scoreboard-border rounded-2xl p-4 sm:p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-foreground">Team Budgets</h3>
                    <button
                      type="button"
                      onClick={() => navigateSection("teams")}
                      className="text-xs text-primary hover:underline"
                    >
                      Manage
                    </button>
                  </div>
                  {teams.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No teams joined yet. Share code <strong className="font-mono text-foreground">{room.code}</strong> or tap Invite above.
                    </p>
                  ) : (
                    <div className="divide-y divide-border/40">
                      {teams.map((t) => {
                        const st = computeTeamStats(t, players);
                        return (
                          <div key={t.id} className="flex items-center justify-between py-2.5 gap-3 text-xs">
                            <div className="min-w-0">
                              <p className="font-medium text-foreground text-sm truncate">{t.logo_emoji} {t.name}</p>
                              <p className="text-[11px] text-muted-foreground tabular-nums">
                                {st.soldPlayers.length} sold{st.allocatedPlayers.length > 0 ? ` · ${st.allocatedPlayers.length} allocated` : ""}
                              </p>
                            </div>
                            <div className="text-right shrink-0">
                              <p className="font-display font-bold text-secondary tabular-nums">{formatCurrency(st.remainingBudget)}</p>
                              <p className="text-[11px] text-muted-foreground tabular-nums">Spent {formatCurrency(st.totalSpent)}</p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="scoreboard-border rounded-2xl p-4 sm:p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-foreground">Recent Sales</h3>
                  <BidLog bids={bids.slice(0, 12)} teams={teams} players={players} />
                </div>
              </div>
            </div>
          )}

          {/* 2. Live Auction */}
          {activeSection === "auction" && (
            <div className="space-y-4">
              {currentPlayer ? (
                <ManualSellPanel
                  activePlayer={currentPlayer}
                  teams={teams}
                  allPlayers={players}
                  slots={slots}
                  busy={busy}
                  onSell={handleManualSell}
                  onMarkUnsold={handleMarkUnsold}
                />
              ) : (
                <div className="scoreboard-border rounded-2xl p-5 text-center space-y-1">
                  <h2 className="font-display text-sm sm:text-base text-primary tracking-wide">
                    Pick a player to start bidding
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Manual host control — no timer or automatic selling.
                  </p>
                </div>
              )}

              <div className="scoreboard-border rounded-2xl p-4 sm:p-5 space-y-3">
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                    <Input
                      value={auctionSearch}
                      onChange={(e) => setAuctionSearch(e.target.value)}
                      placeholder="Search pool player..."
                      className="pl-9 bg-muted border-border text-sm h-11 sm:h-9"
                    />
                  </div>
                  <div className="flex gap-2">
                    <select
                      value={auctionGenderFilter}
                      onChange={(e) => setAuctionGenderFilter(e.target.value as typeof auctionGenderFilter)}
                      className="flex-1 sm:flex-none h-11 sm:h-9 px-3 rounded-md bg-muted border border-border text-sm sm:text-xs text-foreground"
                    >
                      <option value="all">All groups</option>
                      <option value="boys">Boys</option>
                      <option value="girls">Girls</option>
                    </select>
                    <select
                      value={auctionSlotFilter}
                      onChange={(e) => setAuctionSlotFilter(e.target.value)}
                      className="flex-1 sm:flex-none h-11 sm:h-9 px-3 rounded-md bg-muted border border-border text-sm sm:text-xs text-foreground"
                    >
                      <option value="all">All slots</option>
                      <option value="general">General ({generalPlayers.filter(isAuctionPoolPlayer).length})</option>
                      {slots.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({poolPlayers.filter((p) => p.slot_id === s.id).length})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {auctionSelectablePlayers.length === 0 ? (
                  <p className="text-xs text-muted-foreground text-center py-6">
                    No players remaining in the auction pool matching your filter.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 max-h-[460px] overflow-y-auto pr-0.5">
                    {auctionSelectablePlayers.slice(0, 90).map((player) => (
                      <PlayerCard
                        key={player.id}
                        player={player}
                        slotName={getSlotLabel(player, slots)}
                        isAdmin
                        disabled={Boolean(currentPlayer) || busy}
                        onStartBidding={() => void handleStartBidding(player)}
                        onMarkUnsold={() => void handleMarkUnsold(player)}
                      />
                    ))}
                  </div>
                )}
                {auctionSelectablePlayers.length > 90 && (
                  <p className="text-xs text-muted-foreground">
                    Showing first 90 of {auctionSelectablePlayers.length} players. Filter by slot or search to narrow down.
                  </p>
                )}
              </div>

              <div className="scoreboard-border rounded-2xl p-4 sm:p-5 space-y-3">
                <h3 className="text-sm font-semibold text-foreground">Activity Log</h3>
                <AuditLogPanel logs={auditLogs} players={players} teams={teams} />
              </div>
            </div>
          )}

          {/* 3. All Players */}
          {activeSection === "players" && (
            <PlayerListSection
              title="All Players"
              subtitle="Add, edit, filter, move slots, or remove players across both groups."
              players={players}
              slots={slots}
              teams={teams}
              hasActivePlayer={Boolean(currentPlayer)}
              busy={busy}
              onAddPlayer={() => openAddPlayer("boys", null)}
              onEditPlayer={openEditPlayer}
              onEditSoldPlayer={(p) => setEditingSoldPlayer(p)}
              onDeletePlayer={(p) => void handleDeletePlayer(p)}
              onMoveSlot={(id, slotId) => void handleMoveSlot(id, slotId)}
              onStartBidding={(p) => void handleStartBidding(p)}
              onMarkUnsold={(p) => void handleMarkUnsold(p)}
              onReturnToPool={(p) => void handleReturnToPool(p)}
            />
          )}

          {/* 4. Bulk CSV Upload */}
          {activeSection === "csv" && (
            <BulkCsvUpload
              roomId={roomId!}
              existingPlayers={players}
              onImported={() => void fetchData()}
            />
          )}

          {/* 5. Boys Players */}
          {activeSection === "boys" && (
            <PlayerListSection
              title="Boys Players"
              subtitle="All players in the Boys group."
              players={boysPlayers}
              slots={slots}
              teams={teams}
              showGenderFilter={false}
              addButtonLabel="Add Boys Player"
              hasActivePlayer={Boolean(currentPlayer)}
              busy={busy}
              onAddPlayer={() => openAddPlayer("boys", null)}
              onEditPlayer={openEditPlayer}
              onEditSoldPlayer={(p) => setEditingSoldPlayer(p)}
              onDeletePlayer={(p) => void handleDeletePlayer(p)}
              onMoveSlot={(id, slotId) => void handleMoveSlot(id, slotId)}
              onStartBidding={(p) => void handleStartBidding(p)}
              onMarkUnsold={(p) => void handleMarkUnsold(p)}
              onReturnToPool={(p) => void handleReturnToPool(p)}
            />
          )}

          {/* 6. Girls Players */}
          {activeSection === "girls" && (
            <PlayerListSection
              title="Girls Players"
              subtitle="All players in the Girls group."
              players={girlsPlayers}
              slots={slots}
              teams={teams}
              showGenderFilter={false}
              addButtonLabel="Add Girls Player"
              hasActivePlayer={Boolean(currentPlayer)}
              busy={busy}
              onAddPlayer={() => openAddPlayer("girls", null)}
              onEditPlayer={openEditPlayer}
              onEditSoldPlayer={(p) => setEditingSoldPlayer(p)}
              onDeletePlayer={(p) => void handleDeletePlayer(p)}
              onMoveSlot={(id, slotId) => void handleMoveSlot(id, slotId)}
              onStartBidding={(p) => void handleStartBidding(p)}
              onMarkUnsold={(p) => void handleMarkUnsold(p)}
              onReturnToPool={(p) => void handleReturnToPool(p)}
            />
          )}

          {/* 7. Slot Management */}
          {activeSection === "slots" && (
            <SlotManager
              roomId={roomId!}
              players={players}
              slots={slots}
              onChanged={() => void fetchData()}
            />
          )}

          {/* 8. General Slot */}
          {activeSection === "general" && (
            <PlayerListSection
              title="General Slot"
              subtitle={`Players not assigned to a specific slot appear here. ${generalEligibleCount} unassigned player(s) ready for random distribution.`}
              players={generalPlayers}
              slots={slots}
              teams={teams}
              addButtonLabel="Add Player"
              extraHeaderAction={
                <Button
                  variant="secondary"
                  className="h-11 sm:h-9 w-full sm:w-auto text-sm sm:text-xs whitespace-nowrap shrink-0"
                  disabled={generalEligibleCount === 0 || teams.length === 0 || busy}
                  onClick={() => setGeneralDistOpen(true)}
                >
                  <Shuffle className="w-4 h-4 mr-1.5" /> Distribute Randomly
                </Button>
              }
              hasActivePlayer={Boolean(currentPlayer)}
              busy={busy}
              onAddPlayer={() => openAddPlayer("boys", null)}
              onEditPlayer={openEditPlayer}
              onEditSoldPlayer={(p) => setEditingSoldPlayer(p)}
              onDeletePlayer={(p) => void handleDeletePlayer(p)}
              onMoveSlot={(id, slotId) => void handleMoveSlot(id, slotId)}
              onStartBidding={(p) => void handleStartBidding(p)}
              onMarkUnsold={(p) => void handleMarkUnsold(p)}
              onReturnToPool={(p) => void handleReturnToPool(p)}
            />
          )}

          {/* 9. Unsold Players */}
          {activeSection === "unsold" && (
            <UnsoldManager
              players={players}
              slots={slots}
              teams={teams}
              busy={busy}
              onReturnToPool={handleReturnToPool}
              onConfirmRandomAllocation={handleConfirmRandomAllocation}
              onUndoAllocation={handleUndoAllocation}
              onReassignAllocation={handleReassignAllocation}
            />
          )}

          {/* 10. Teams & Budgets */}
          {activeSection === "teams" && (
            <div className="space-y-4">
              <div>
                <h2 className="font-display text-base text-foreground tracking-wide">
                  Teams <span className="text-muted-foreground tabular-nums">({teams.length})</span>
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Spending and remaining purse are calculated directly from sold players.
                </p>
              </div>

              {/* Master Purse Setting */}
              <form
                onSubmit={handleRequestMasterPurse}
                className="scoreboard-border rounded-2xl p-4 sm:p-5 space-y-3"
              >
                <div>
                  <h3 className="font-display text-sm text-foreground tracking-wide">
                    Master Purse Setting
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Update the purse amount for all existing teams at once. Team names, players, and spent amounts stay unchanged.
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-end gap-2.5">
                  <div className="flex-1 space-y-1">
                    <Label htmlFor="master-purse-input" className="text-xs text-foreground/85">
                      New Purse Amount (₹L)
                    </Label>
                    <Input
                      id="master-purse-input"
                      type="number"
                      inputMode="numeric"
                      min="0"
                      step="1"
                      value={masterPurseInput}
                      onChange={(e) => {
                        setMasterPurseInput(e.target.value);
                        if (masterPurseError) setMasterPurseError(null);
                      }}
                      placeholder="e.g. 10000"
                      className="h-11 sm:h-9 bg-muted border-border text-sm tabular-nums"
                    />
                  </div>
                  <Button
                    type="submit"
                    variant="neon"
                    className="h-11 sm:h-9 whitespace-nowrap shrink-0"
                    disabled={teams.length === 0 || busy || masterPurseSaving}
                  >
                    Apply to All Teams
                  </Button>
                </div>
                {masterPurseError && (
                  <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs text-destructive flex items-start gap-2 leading-relaxed">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{masterPurseError}</span>
                  </div>
                )}
              </form>
              {teams.length === 0 ? (
                <div className="scoreboard-border rounded-2xl p-8 text-center text-sm text-muted-foreground">
                  No teams joined yet. Share code <strong className="font-mono text-foreground">{room.code}</strong> or tap Invite.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {teams.map((team) => {
                    const stats = computeTeamStats(team, players);
                    return (
                      <div key={team.id} className="scoreboard-border rounded-2xl p-4 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="text-2xl shrink-0">{team.logo_emoji}</span>
                            <div className="min-w-0">
                              <h3 className="font-semibold text-foreground truncate">{team.name}</h3>
                              <p className="text-xs text-muted-foreground tabular-nums">
                                {stats.soldPlayers.length} sold{stats.allocatedPlayers.length > 0 ? ` · ${stats.allocatedPlayers.length} alloc` : ""}
                              </p>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-lg font-display font-bold text-secondary tabular-nums">
                              {formatCurrency(stats.remainingBudget)}
                            </p>
                            <p className="text-[11px] text-muted-foreground">Remaining</p>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <div className="rounded-lg bg-muted/40 p-2.5">
                            <span className="text-muted-foreground block text-[11px]">Total budget</span>
                            <span className="font-medium tabular-nums text-foreground">{formatCurrency(team.budget)}</span>
                          </div>
                          <div className="rounded-lg bg-muted/40 p-2.5">
                            <span className="text-muted-foreground block text-[11px]">Total spent</span>
                            <span className="font-medium text-neon-green tabular-nums">{formatCurrency(stats.totalSpent)}</span>
                          </div>
                        </div>
                        {editingBudgetTeamId === team.id ? (
                          <div className="flex items-center gap-2">
                            <Input
                              type="number"
                              inputMode="numeric"
                              min="0"
                              value={budgetInput}
                              onChange={(e) => setBudgetInput(e.target.value)}
                              className="h-10 sm:h-8 flex-1 bg-muted border-border text-sm tabular-nums"
                            />
                            <Button size="sm" variant="neon" className="h-10 sm:h-8 text-xs" disabled={busy} onClick={() => void handleUpdateBudget(team.id)}>
                              Save
                            </Button>
                            <Button size="sm" variant="ghost" className="h-10 sm:h-8 text-xs" onClick={() => setEditingBudgetTeamId(null)}>
                              Cancel
                            </Button>
                          </div>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-10 sm:h-8 w-full sm:w-auto text-xs"
                            onClick={() => {
                              setEditingBudgetTeamId(team.id);
                              setBudgetInput(String(team.budget));
                            }}
                          >
                            Edit Budget
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 11. Team Squads */}
          {activeSection === "team-players" && (
            <div className="space-y-4">
              <div>
                <h2 className="font-display text-base text-foreground tracking-wide">Team Squads</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Tap Edit on any sold player to transfer teams or adjust the final bid price.
                </p>
              </div>
              {teams.length === 0 ? (
                <div className="scoreboard-border rounded-2xl p-8 text-center text-sm text-muted-foreground">
                  No teams registered yet.
                </div>
              ) : (
                <div className="space-y-3.5">
                  {teams.map((team) => (
                    <TeamPanel
                      key={team.id}
                      team={team}
                      players={players}
                      isAdmin
                      allTeams={teams}
                      onEditSoldPlayer={(p) => setEditingSoldPlayer(p)}
                      onUndoAllocation={(p) => void handleUndoAllocation(p)}
                      onReassignAllocation={(p, newTeamId) => void handleReassignAllocation(p, newTeamId)}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Mobile fixed bottom tab bar (64px) */}
      <nav
        aria-label="Host navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-card/95 backdrop-blur-md border-t border-border/60 grid grid-cols-5 items-center"
      >
        {MOBILE_PRIMARY_IDS.map((id) => {
          const item = NAV_ITEMS.find((n) => n.id === id)!;
          const Icon = item.icon;
          const active = activeSection === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => navigateSection(id)}
              className={`flex flex-col items-center justify-center gap-1 h-full min-h-[44px] transition-colors ${
                active ? "text-primary" : "text-muted-foreground"
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[11px] font-medium leading-none">{item.shortLabel}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMoreSheetOpen(true)}
          className={`flex flex-col items-center justify-center gap-1 h-full min-h-[44px] transition-colors ${
            secondaryNavActive ? "text-primary" : "text-muted-foreground"
          }`}
        >
          <Menu className="w-5 h-5" />
          <span className="text-[11px] font-medium leading-none">More</span>
        </button>
      </nav>

      {/* Mobile bottom sheet with all host tools */}
      <Sheet open={moreSheetOpen} onOpenChange={setMoreSheetOpen}>
        <SheetContent
          side="bottom"
          className="bg-card border-border rounded-t-3xl max-h-[82dvh] overflow-y-auto px-4 pb-8 pt-4"
        >
          <div className="w-10 h-1 rounded-full bg-muted-foreground/30 mx-auto mb-3" />
          <SheetHeader className="text-left pb-3">
            <SheetTitle className="font-display text-sm text-foreground tracking-wide">
              Host Menu
            </SheetTitle>
            <SheetDescription className="text-xs text-muted-foreground">
              Manage players, categories, slots, and CSV imports.
            </SheetDescription>
          </SheetHeader>

          <Button
            variant="neon"
            className="w-full h-12 text-sm font-medium mb-3"
            onClick={() => openAddPlayer("boys", null)}
          >
            <Plus className="w-4 h-4 mr-1.5" /> Add Player
          </Button>

          <div className="divide-y divide-border/40 border border-border/50 rounded-2xl overflow-hidden bg-muted/20">
            {NAV_ITEMS.filter((item) => !MOBILE_PRIMARY_IDS.includes(item.id)).map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              const count = sectionCount(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateSection(item.id)}
                  className={`w-full flex items-center justify-between gap-3 px-4 min-h-[52px] text-sm transition-colors ${
                    active ? "bg-primary/10 text-primary font-medium" : "text-foreground hover:bg-muted/40"
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                    {count !== null && <span>{count}</span>}
                    <ChevronRight className="w-4 h-4 opacity-60" />
                  </span>
                </button>
              );
            })}
          </div>
        </SheetContent>
      </Sheet>

      {/* Add / Edit Player Modal */}
      <PlayerFormDialog
        open={playerFormOpen}
        onOpenChange={setPlayerFormOpen}
        roomId={roomId!}
        player={editingPlayer}
        defaultGender={formDefaultGender}
        defaultSlotId={formDefaultSlotId}
        slots={slots}
        onSubmit={handleSavePlayer}
      />

      {/* Edit Sold Player Modal */}
      <EditSoldPlayerDialog
        open={Boolean(editingSoldPlayer)}
        onOpenChange={(open) => {
          if (!open) setEditingSoldPlayer(null);
        }}
        player={editingSoldPlayer}
        teams={teams}
        allPlayers={players}
        onConfirm={handleEditSoldConfirm}
      />

      {/* General Slot Random Distribution Dialog (reuses shared modal) */}
      <RandomDistributionDialog
        open={generalDistOpen}
        onOpenChange={setGeneralDistOpen}
        defaultSource="general"
        players={players}
        slots={slots}
        teams={teams}
        onConfirm={handleConfirmRandomAllocation}
      />

      {/* Master Purse Confirmation Dialog */}
      <Dialog open={masterPurseConfirmOpen} onOpenChange={(open) => { if (!masterPurseSaving) setMasterPurseConfirmOpen(open); }}>
        <DialogContent className="bg-card border-border w-[calc(100%-1.5rem)] max-w-md rounded-2xl p-5 sm:p-6">
          <DialogHeader className="text-left">
            <DialogTitle className="font-display text-base text-primary tracking-wide">
              Confirm Master Purse Update
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              This will update the purse limit for all {teams.length} existing team{teams.length === 1 ? "" : "s"} to{" "}
              <strong className="text-foreground tabular-nums">
                {formatCurrency(Number(masterPurseInput || 0))}
              </strong>
              . Existing players, sales, and auction history will not be changed.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col-reverse sm:flex-row gap-2">
            <Button
              variant="ghost"
              className="h-11 sm:h-9 w-full sm:w-auto"
              disabled={masterPurseSaving}
              onClick={() => setMasterPurseConfirmOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="neon"
              className="h-11 sm:h-9 w-full sm:w-auto"
              disabled={masterPurseSaving}
              onClick={() => void handleConfirmMasterPurse()}
            >
              {masterPurseSaving ? "Updating..." : "Confirm & Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
