import { describe, it, expect } from "vitest";
import {
  CSV_HEADERS,
  generateCsvTemplate,
  isExcelBinaryFile,
  validatePlayersCsv,
} from "@/lib/csvPlayers";
import {
  buildRandomAllocation,
  computeTeamStats,
  type Player,
  type Team,
} from "@/lib/auctionCalc";

function makePlayer(overrides: Partial<Player> = {}): Player {
  return {
    id: overrides.id ?? "p1",
    room_id: "r1",
    name: overrides.name ?? "Player",
    gender: overrides.gender ?? "boys",
    base_price: overrides.base_price ?? 200,
    slot: overrides.slot ?? 0,
    slot_id: overrides.slot_id ?? null,
    status: overrides.status ?? "unsold",
    sold_to_team_id: overrides.sold_to_team_id ?? null,
    sold_price: overrides.sold_price ?? null,
    allocated_to_team_id: overrides.allocated_to_team_id ?? null,
    allocated_at: overrides.allocated_at ?? null,
    marked_unsold_at: overrides.marked_unsold_at ?? null,
    category: overrides.category ?? null,
    batting_hand: overrides.batting_hand ?? null,
    bowling_type: overrides.bowling_type ?? null,
    bowling_arm: overrides.bowling_arm ?? null,
    is_wicketkeeper: overrides.is_wicketkeeper ?? null,
    player_role: overrides.player_role ?? null,
    image_url: overrides.image_url ?? null,
    created_at: "",
    updated_at: "",
  };
}

function makeTeam(id: string, name: string, budget = 50000): Team {
  return {
    id,
    room_id: "r1",
    user_id: "u-" + id,
    name,
    logo_emoji: "🏏",
    budget,
    remaining_budget: budget,
    created_at: "",
    updated_at: "",
  };
}

describe("CSV import & validation", () => {
  it("generates separate Boys and Girls templates with exact headers and legend skipped on import", () => {
    const boys = generateCsvTemplate("boys");
    const girls = generateCsvTemplate("girls");
    expect(boys.split("\n")[0]).toBe(CSV_HEADERS.join(","));
    expect(girls.split("\n")[0]).toBe(CSV_HEADERS.join(","));
    expect(boys).toContain("# LEGEND");
    expect(girls).toContain("# LEGEND");
    expect(boys).not.toBe(girls);

    const parsedBoys = validatePlayersCsv(boys, "boys", new Set());
    expect(parsedBoys.total).toBe(3);
    expect(parsedBoys.valid).toBe(3);
    expect(parsedBoys.invalid).toBe(0);

    const parsedGirls = validatePlayersCsv(girls, "girls", new Set());
    expect(parsedGirls.total).toBe(3);
    expect(parsedGirls.valid).toBe(3);
    expect(parsedGirls.invalid).toBe(0);
  });

  it("detects Excel binary workbooks (.xlsx/.xls) even when renamed to .csv", () => {
    expect(isExcelBinaryFile(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toBe(true);
    expect(isExcelBinaryFile(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]))).toBe(true);
    expect(isExcelBinaryFile(new TextEncoder().encode("name,base_price\nA,200"))).toBe(false);
  });

  it("keeps blank optional cells as null instead of assigning defaults", () => {
    const csv = [
      CSV_HEADERS.join(","),
      "Rahul,Batsman,200,Right,Batsman,Fast,Right,No,",
      "Aman,,300,Left,,,,,",
      "Karan,,200,,,Spin,,,",
    ].join("\n");

    const res = validatePlayersCsv(csv, "boys", new Set());
    expect(res.total).toBe(3);
    expect(res.valid).toBe(3);
    expect(res.invalid).toBe(0);

    const [rahul, aman, karan] = res.rows.map((r) => r.data!);
    expect(rahul.gender).toBe("boys");
    expect(rahul.batting_hand).toBe("Right");
    expect(rahul.bowling_type).toBe("Fast");
    expect(rahul.is_wicketkeeper).toBe(false);

    expect(aman.category).toBeNull();
    expect(aman.batting_hand).toBe("Left");
    expect(aman.bowling_type).toBeNull();
    expect(aman.bowling_arm).toBeNull();
    expect(aman.is_wicketkeeper).toBeNull();
    expect(aman.player_role).toBeNull();

    expect(karan.batting_hand).toBeNull();
    expect(karan.bowling_type).toBe("Spin");
    expect(karan.is_wicketkeeper).toBeNull();
  });

  it("flags missing required fields and duplicates without silently defaulting", () => {
    const csv = [
      CSV_HEADERS.join(","),
      ",Batsman,200,,,,,,",
      "Priya,Batsman,,,,,,,",
      "Ananya,Batsman,250,,,,,,",
      "Ananya,Batsman,300,,,,,,",
      "Existing Girl,Bowler,200,,,,,,",
    ].join("\n");

    const res = validatePlayersCsv(csv, "girls", new Set(["existing girl"]));
    expect(res.total).toBe(5);
    expect(res.invalid).toBe(2);
    expect(res.duplicates).toBe(2);
    expect(res.valid).toBe(1);
    expect(res.rows[2].data?.gender).toBe("girls");
  });
});

describe("Auction calculations & even random allocation", () => {
  it("calculates spent and remaining budget accurately across transfers and edits", () => {
    const teamA = makeTeam("tA", "Team A", 50000);
    const teamB = makeTeam("tB", "Team B", 50000);

    const initialPlayers = [
      makePlayer({ id: "p1", status: "sold", sold_to_team_id: "tA", sold_price: 5000 }),
      makePlayer({ id: "p2", status: "sold", sold_to_team_id: "tA", sold_price: 8000 }),
      makePlayer({ id: "p3", status: "sold", sold_to_team_id: "tA", sold_price: 7000 }),
      makePlayer({ id: "p4", status: "allocated", allocated_to_team_id: "tA", sold_price: null }),
    ];

    const stA = computeTeamStats(teamA, initialPlayers);
    expect(stA.totalSpent).toBe(20000);
    expect(stA.remainingBudget).toBe(30000);
    expect(stA.soldPlayers).toHaveLength(3);
    expect(stA.allocatedPlayers).toHaveLength(1);
    expect(stA.totalPlayers).toBe(4);

    // Transfer p2 to Team B and update bid from 8000 -> 10000
    const updatedPlayers = initialPlayers.map((p) =>
      p.id === "p2" ? { ...p, sold_to_team_id: "tB", sold_price: 10000 } : p
    );
    const stA2 = computeTeamStats(teamA, updatedPlayers);
    const stB2 = computeTeamStats(teamB, updatedPlayers);
    expect(stA2.totalSpent).toBe(12000);
    expect(stA2.remainingBudget).toBe(38000);
    expect(stB2.totalSpent).toBe(10000);
    expect(stB2.remainingBudget).toBe(40000);
  });

  it("distributes unsold players evenly (max diff of 1)", () => {
    const players = Array.from({ length: 22 }, (_, i) => makePlayer({ id: `p${i}`, name: `P${i}` }));
    const teams = [makeTeam("1", "T1"), makeTeam("2", "T2"), makeTeam("3", "T3"), makeTeam("4", "T4")];
    const proposals = buildRandomAllocation(players, teams);
    expect(proposals).toHaveLength(22);

    const counts = new Map<string, number>();
    for (const p of proposals) counts.set(p.team.id, (counts.get(p.team.id) ?? 0) + 1);
    const vals = Array.from(counts.values());
    expect(Math.max(...vals) - Math.min(...vals)).toBeLessThanOrEqual(1);
  });
});
