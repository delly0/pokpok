// Your watchlist and collection. They live in Convex but are read and written through the server (/api),
// so there is nothing personal in the browser-facing database functions. Updates are applied on screen
// straight away and rolled back if the server says no.
import { useSyncExternalStore } from "react";

export type Watch = { kind: "set" | "item" | "card"; key: string; name: string; targetAud?: number };
export type Owned = {
  kind: "card" | "item";
  key: string;
  setKey: string;
  qty: number;
  paidAud?: number;
  name?: string;
  image?: string;
  aud?: number;
  number?: string;
};
type Me = { loaded: boolean; error: string | null; watches: Map<string, Watch>; owned: Map<string, Owned> };

let me: Me = { loaded: false, error: null, watches: new Map(), owned: new Map() };
const listeners = new Set<() => void>();
const update = (next: Partial<Me>) => {
  me = { ...me, ...next };
  listeners.forEach((l) => l());
};
const id = (kind: string, key: string) => `${kind}:${key}`;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function call<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(
    `/api${path}`,
    body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data as T;
}

export async function loadMe() {
  try {
    const data = await call<{ watches: Watch[]; collection: Owned[] }>("/me");
    update({
      loaded: true,
      error: null,
      watches: new Map(data.watches.map((w) => [id(w.kind, w.key), w])),
      owned: new Map(data.collection.map((o) => [id(o.kind, o.key), o])),
    });
  } catch (e) {
    update({ loaded: true, error: message(e) });
  }
}

export async function setWatch(w: Watch, on: boolean) {
  const before = me.watches;
  const next = new Map(before);
  if (on) next.set(id(w.kind, w.key), w);
  else next.delete(id(w.kind, w.key));
  update({ watches: next });
  try {
    await call("/watch", { ...w, on });
  } catch (e) {
    update({ watches: before, error: message(e) });
  }
}

export async function setOwned(o: Owned) {
  const before = me.owned;
  const next = new Map(before);
  if (o.qty > 0) next.set(id(o.kind, o.key), { ...before.get(id(o.kind, o.key)), ...o });
  else next.delete(id(o.kind, o.key));
  update({ owned: next });
  try {
    await call("/collection", {
      kind: o.kind,
      key: o.key,
      setKey: o.setKey,
      qty: o.qty,
      ...(o.paidAud !== undefined ? { paidAud: o.paidAud } : {}),
    });
  } catch (e) {
    update({ owned: before, error: message(e) });
  }
}

export const clearError = () => update({ error: null });

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useMe(): Me {
  return useSyncExternalStore(subscribe, () => me);
}

export const watchOf = (m: Me, kind: Watch["kind"], key: string) => m.watches.get(id(kind, key));
export const ownedOf = (m: Me, kind: Owned["kind"], key: string | number) => m.owned.get(id(kind, String(key)));
