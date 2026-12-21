export interface RecentHostRoom {
  id: string;
  name: string;
  code: string;
  lastOpenedAt: string;
}

const STORAGE_KEY = "auchere_recent_host_rooms_v1";
const MAX_ITEMS = 8;

function canUseStorage(): boolean {
  try {
    return typeof window !== "undefined" && Boolean(window.localStorage);
  } catch {
    return false;
  }
}

export function getRecentHostRooms(): RecentHostRoom[] {
  if (!canUseStorage()) return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is RecentHostRoom =>
          Boolean(item) &&
          typeof item.id === "string" &&
          typeof item.name === "string" &&
          typeof item.code === "string"
      )
      .slice(0, MAX_ITEMS);
  } catch {
    return [];
  }
}

export function saveRecentHostRoom(room: { id: string; name: string; code: string }): RecentHostRoom[] {
  const entry: RecentHostRoom = {
    id: room.id,
    name: room.name,
    code: room.code.toUpperCase(),
    lastOpenedAt: new Date().toISOString(),
  };
  const next = [entry, ...getRecentHostRooms().filter((r) => r.id !== room.id)].slice(0, MAX_ITEMS);
  if (canUseStorage()) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota or private-browsing errors
    }
  }
  return next;
}

export function removeRecentHostRoom(roomId: string): RecentHostRoom[] {
  const next = getRecentHostRooms().filter((r) => r.id !== roomId);
  if (canUseStorage()) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}
