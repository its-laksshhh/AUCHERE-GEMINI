import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase, supabaseProjectRef } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { Plus, ArrowRight, RotateCcw, ChevronRight } from "lucide-react";
import {
  getRecentHostRooms,
  saveRecentHostRoom,
  type RecentHostRoom,
} from "@/lib/recentHostRooms";

const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function generateCode() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => ROOM_CODE_ALPHABET[b % ROOM_CODE_ALPHABET.length]).join("");
}

function normalizeRoomCode(value: string) {
  return value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 6);
}

function isMissingClaimHostRpc(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const msg = (err.message ?? "").toLowerCase();
  return err.code === "PGRST202" || (msg.includes("claim_room_host") && msg.includes("could not find"));
}

export default function Dashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [hostMode, setHostMode] = useState<"create" | "existing">("create");
  const [roomName, setRoomName] = useState("");
  const [adminName, setAdminName] = useState("");
  const [rejoinCode, setRejoinCode] = useState("");
  const [rejoinError, setRejoinError] = useState<string | null>(null);
  const [rejoinFallbackRoomId, setRejoinFallbackRoomId] = useState<string | null>(null);
  const [rejoining, setRejoining] = useState(false);
  const [recentRooms, setRecentRooms] = useState<RecentHostRoom[]>(() => getRecentHostRooms());

  const [joinCode, setJoinCode] = useState(() => normalizeRoomCode(searchParams.get("join") ?? ""));
  const [teamName, setTeamName] = useState("");
  const [teamEmoji, setTeamEmoji] = useState("🏏");
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  useEffect(() => {
    const paramCode = normalizeRoomCode(searchParams.get("join") ?? "");
    if (paramCode) setJoinCode(paramCode);
  }, [searchParams]);

  // Keep recently hosted rooms synced with rooms owned by this browser's session
  useEffect(() => {
    if (!user) return;
    let active = true;
    supabase
      .from("rooms")
      .select("id, name, code, created_at")
      .eq("admin_id", user.id)
      .order("created_at", { ascending: false })
      .limit(8)
      .then(({ data }) => {
        if (!active || !data) return;
        const stored = getRecentHostRooms();
        const byId = new Map<string, RecentHostRoom>();
        for (const r of stored) byId.set(r.id, r);
        for (const r of data) {
          if (!byId.has(r.id)) {
            byId.set(r.id, {
              id: r.id,
              name: r.name,
              code: r.code.toUpperCase(),
              lastOpenedAt: r.created_at,
            });
          } else {
            const existing = byId.get(r.id)!;
            byId.set(r.id, { ...existing, name: r.name, code: r.code.toUpperCase() });
          }
        }
        setRecentRooms(
          Array.from(byId.values())
            .sort((a, b) => b.lastOpenedAt.localeCompare(a.lastOpenedAt))
            .slice(0, 8)
        );
      });
    return () => {
      active = false;
    };
  }, [user]);

  const ensureFreshSession = async (forceRenew: boolean) => {
    if (!forceRenew) {
      const { data: sessionData } = await supabase.auth.getSession();
      if (sessionData.session) return sessionData.session.user;
    } else {
      const { data: refreshed, error: refreshErr } = await supabase.auth.refreshSession();
      if (!refreshErr && refreshed.session) return refreshed.session.user;
      await supabase.auth.signOut({ scope: "local" });
    }

    const { data: anonData, error: anonErr } = await supabase.auth.signInAnonymously();
    if (anonErr || !anonData.user) {
      throw new Error(anonErr?.message || "Unable to connect right now. Please refresh and try again.");
    }
    return anonData.user;
  };

  const openExistingAsHost = async (rawCode: string) => {
    setRejoinError(null);
    setRejoinFallbackRoomId(null);
    setRejoining(true);
    try {
      const normalizedCode = normalizeRoomCode(rawCode);
      if (normalizedCode.length < 6) {
        throw new Error("Enter the full 6-character room code.");
      }

      let activeUser = await ensureFreshSession(false);

      let { data: room, error: roomErr } = await supabase
        .from("rooms")
        .select("*")
        .ilike("code", normalizedCode)
        .maybeSingle();

      if (!room) {
        try {
          activeUser = await ensureFreshSession(true);
          const retry = await supabase
            .from("rooms")
            .select("*")
            .ilike("code", normalizedCode)
            .maybeSingle();
          room = retry.data;
          roomErr = retry.error;
        } catch {
          // Keep original lookup result
        }
      }

      if (roomErr) {
        throw new Error(`Could not look up room: ${roomErr.message}`);
      }
      if (!room) {
        throw new Error(
          `Room "${normalizedCode}" not found on database "${supabaseProjectRef}". Check the 6-character code and try again.`
        );
      }

      // Already host on this browser — jump straight back in (zero extra SQL required)
      if (room.admin_id === activeUser.id) {
        setRecentRooms(saveRecentHostRoom(room));
        navigate(`/room/${room.id}/admin`);
        return;
      }

      // Different device or cleared storage — reclaim host control by room code
      const { data: claimed, error: claimErr } = await supabase.rpc("claim_room_host", {
        p_room_code: normalizedCode,
      });

      if (claimErr) {
        setRejoinFallbackRoomId(room.id);
        if (isMissingClaimHostRpc(claimErr)) {
          throw new Error(
            "One-time database update needed for cross-device host rejoin: run supabase/migrations/20261221000000_open_host_rejoin.sql in your Supabase SQL Editor."
          );
        }
        throw new Error(claimErr.message || "Could not open this room as host.");
      }

      const target = claimed ?? room;
      setRecentRooms(saveRecentHostRoom(target));
      toast.success(`Opened "${target.name}" as host`);
      navigate(`/room/${target.id}/admin`);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to open existing room.";
      setRejoinError(message);
      toast.error(message);
    } finally {
      setRejoining(false);
    }
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const activeUser = await ensureFreshSession(false);
      const code = generateCode();
      const { data, error } = await supabase
        .from("rooms")
        .insert({
          name: roomName.trim(),
          code,
          admin_id: activeUser.id,
          auction_mode: "host",
          timer_enabled: false,
        })
        .select()
        .single();
      if (error) throw error;
      setRecentRooms(saveRecentHostRoom(data));
      toast.success(`Room created! Code: ${code}`);
      navigate(`/room/${data.id}/admin`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to create room.");
    } finally {
      setCreating(false);
    }
  };

  const handleRejoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await openExistingAsHost(rejoinCode);
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinError(null);
    setJoining(true);
    try {
      const normalizedCode = normalizeRoomCode(joinCode);
      if (normalizedCode.length < 6) {
        throw new Error("Enter the full 6-character room code.");
      }

      let activeUser = await ensureFreshSession(false);

      let { data: room, error: roomErr } = await supabase
        .from("rooms")
        .select()
        .ilike("code", normalizedCode)
        .maybeSingle();

      // If RLS silently returned 0 rows (stale/invalid JWT) or auth failed, renew session and retry once
      if (!room) {
        try {
          activeUser = await ensureFreshSession(true);
          const retry = await supabase
            .from("rooms")
            .select()
            .ilike("code", normalizedCode)
            .maybeSingle();
          room = retry.data;
          roomErr = retry.error;
        } catch {
          // Keep original lookup result/error if session renewal fails
        }
      }

      if (roomErr) {
        throw new Error(`Could not look up room: ${roomErr.message}`);
      }
      if (!room) {
        throw new Error(
          `Room "${normalizedCode}" not found on database "${supabaseProjectRef}". Double-check the code (0 vs O, 1 vs I) and make sure both devices are opening the same app URL.`
        );
      }

      // Check if already joined
      const { data: existing } = await supabase
        .from("teams")
        .select()
        .eq("room_id", room.id)
        .eq("user_id", activeUser.id)
        .maybeSingle();

      if (!existing) {
        const { error: teamErr } = await supabase
          .from("teams")
          .insert({
            room_id: room.id,
            user_id: activeUser.id,
            name: teamName || "My Team",
            logo_emoji: teamEmoji,
          });
        if (teamErr && teamErr.code !== "23505") throw teamErr;
      }

      navigate(`/room/${room.id}`);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to join room.";
      setJoinError(message);
      toast.error(message);
    } finally {
      setJoining(false);
    }
  };

  const emojis = ["🏏", "🦁", "🐯", "👑", "⚡", "🔥", "💎", "🦅"];

  return (
    <div className="min-h-screen stadium-gradient">
      <header className="border-b border-border/50 px-6 py-5 text-center">
        <h1 className="font-display text-2xl font-bold text-neon-green tracking-wider text-glow-green">
          CRICKET AUCTION
        </h1>
        <p className="text-muted-foreground text-sm mt-1">Create or join a live auction room</p>
      </header>

      <main className="max-w-2xl mx-auto px-4 py-6 sm:py-8 space-y-6">
        <div className="grid md:grid-cols-2 gap-5 sm:gap-6 items-start">
          {/* Create / Rejoin Room (Host) */}
          <div className="scoreboard-border rounded-2xl p-5 sm:p-6 space-y-4 animate-fade-in-up">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                {hostMode === "create" ? (
                  <Plus className="w-4 h-4 text-primary" />
                ) : (
                  <RotateCcw className="w-4 h-4 text-primary" />
                )}
              </div>
              <h3 className="font-display text-sm font-semibold tracking-widest text-primary">
                {hostMode === "create" ? "CREATE ROOM" : "EXISTING ROOM"}
              </h3>
            </div>

            {/* Segmented mode switch */}
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-muted/60 border border-border/50">
              <button
                type="button"
                onClick={() => {
                  setHostMode("create");
                  setRejoinError(null);
                }}
                className={`h-9 rounded-lg text-xs font-medium transition-colors ${
                  hostMode === "create"
                    ? "bg-primary/20 text-primary shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                New Room
              </button>
              <button
                type="button"
                onClick={() => {
                  setHostMode("existing");
                  setRejoinError(null);
                }}
                className={`h-9 rounded-lg text-xs font-medium transition-colors ${
                  hostMode === "existing"
                    ? "bg-primary/20 text-primary shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Existing Room
              </button>
            </div>

            {hostMode === "create" ? (
              <form onSubmit={handleCreateRoom} className="space-y-4">
                <div className="space-y-1.5">
                  <Label className="text-foreground/80 text-sm">Your Name (optional)</Label>
                  <Input
                    value={adminName}
                    onChange={(e) => setAdminName(e.target.value)}
                    placeholder="Auctioneer name"
                    className="bg-muted border-border h-11"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-foreground/80 text-sm">Room Name</Label>
                  <Input
                    value={roomName}
                    onChange={(e) => setRoomName(e.target.value)}
                    placeholder="Family Cricket Auction"
                    required
                    className="bg-muted border-border h-11"
                  />
                </div>
                <Button type="submit" variant="neon" className="w-full h-11" disabled={creating}>
                  {creating ? "Creating..." : "CREATE AUCTION"}
                </Button>

                {recentRooms.length > 0 && (
                  <div className="pt-2 border-t border-border/40 space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-xs text-muted-foreground">Recently hosted</p>
                      <button
                        type="button"
                        onClick={() => setHostMode("existing")}
                        className="text-xs text-primary hover:underline"
                      >
                        Enter code
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      {recentRooms.slice(0, 2).map((room) => (
                        <button
                          key={room.id}
                          type="button"
                          disabled={rejoining}
                          onClick={() => void openExistingAsHost(room.code)}
                          className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-muted/40 hover:bg-muted/70 border border-border/40 transition-colors text-left"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-foreground truncate">{room.name}</p>
                            <p className="text-[11px] font-mono text-muted-foreground">{room.code}</p>
                          </div>
                          <ChevronRight className="w-4 h-4 text-primary shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </form>
            ) : (
              <form onSubmit={handleRejoinSubmit} className="space-y-4">
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Exited or refreshed by mistake? Enter the room code to jump straight back into the host panel.
                </p>

                <div className="space-y-1.5">
                  <Label className="text-foreground/80 text-sm">Room Code</Label>
                  <Input
                    value={rejoinCode}
                    onChange={(e) => {
                      setRejoinCode(normalizeRoomCode(e.target.value));
                      setRejoinError(null);
                    }}
                    placeholder="ABC234"
                    required
                    className="bg-muted border-border h-11 uppercase font-mono font-semibold tracking-widest text-center text-lg"
                  />
                </div>

                {rejoinError && (
                  <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs text-destructive leading-relaxed space-y-2">
                    <p>{rejoinError}</p>
                    {rejoinFallbackRoomId && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-9 w-full text-xs border-destructive/30 text-foreground"
                        onClick={() => navigate(`/room/${rejoinFallbackRoomId}`)}
                      >
                        Open Live View Meanwhile
                      </Button>
                    )}
                  </div>
                )}

                <Button type="submit" variant="neon" className="w-full h-11" disabled={rejoining}>
                  {rejoining ? "Opening..." : "OPEN AS HOST"}
                </Button>

                {recentRooms.length > 0 && (
                  <div className="pt-2 border-t border-border/40 space-y-2">
                    <p className="text-xs text-muted-foreground">Recent rooms on this device</p>
                    <div className="space-y-1.5 max-h-48 overflow-y-auto">
                      {recentRooms.map((room) => (
                        <button
                          key={room.id}
                          type="button"
                          disabled={rejoining}
                          onClick={() => void openExistingAsHost(room.code)}
                          className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-muted/40 hover:bg-muted/70 border border-border/40 transition-colors text-left"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-foreground truncate">{room.name}</p>
                            <p className="text-[11px] font-mono text-muted-foreground">{room.code}</p>
                          </div>
                          <span className="text-xs text-primary shrink-0 flex items-center gap-0.5">
                            Open <ChevronRight className="w-3.5 h-3.5" />
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </form>
            )}
          </div>

          {/* Join Room (Participant / Team) */}
          <form
            onSubmit={handleJoinRoom}
            className="scoreboard-border rounded-2xl p-5 sm:p-6 space-y-4 animate-fade-in-up"
            style={{ animationDelay: "100ms" }}
          >
            <div className="flex items-center gap-2 mb-1">
              <div className="w-8 h-8 rounded-lg bg-secondary/10 flex items-center justify-center shrink-0">
                <ArrowRight className="w-4 h-4 text-secondary" />
              </div>
              <h3 className="font-display text-sm font-semibold tracking-widest text-secondary">
                JOIN ROOM
              </h3>
            </div>
            <div className="space-y-1.5">
              <Label className="text-foreground/80 text-sm">Room Code</Label>
              <Input
                value={joinCode}
                onChange={(e) => setJoinCode(normalizeRoomCode(e.target.value))}
                placeholder="ABC234"
                required
                className="bg-muted border-border h-11 uppercase font-mono font-semibold tracking-widest text-center text-lg"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-foreground/80 text-sm">Team Name</Label>
              <Input
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                placeholder="Chennai Warriors"
                required
                className="bg-muted border-border h-11"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-foreground/80 text-sm">Team Logo</Label>
              <div className="flex gap-2 flex-wrap">
                {emojis.map((e) => (
                  <button
                    key={e}
                    type="button"
                    onClick={() => setTeamEmoji(e)}
                    className={`w-10 h-10 rounded-lg text-xl flex items-center justify-center transition-all ${
                      teamEmoji === e
                        ? "bg-primary/20 border border-primary/40 scale-110"
                        : "bg-muted hover:bg-muted/80"
                    }`}
                  >
                    {e}
                  </button>
                ))}
              </div>
            </div>
            {joinError && (
              <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs text-destructive leading-relaxed">
                {joinError}
              </div>
            )}
            <Button type="submit" variant="secondary" className="w-full h-11" disabled={joining}>
              {joining ? "Joining..." : "JOIN AUCTION"}
            </Button>
          </form>
        </div>
      </main>
    </div>
  );
}

