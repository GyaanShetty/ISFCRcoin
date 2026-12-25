/**
 * Proof of Stake burns half the stake of anyone who signs two different blocks at one height.
 * An honest student could do that by accident: reload the page mid-turn, or have the app open in
 * two tabs. The server offers every tab the same block for a turn, which covers tabs acting at the
 * same instant. This covers the rest: the one block signed for a height is kept in the browser's
 * storage, which every tab shares, and is sent again as it was instead of signing another.
 */
const KEY = 'isfcr.pos.signed.v1'
type Store = Pick<Storage, 'getItem' | 'setItem'>

export function signOnce<T>(store: Store, who: { chainId: string; address: string; height: number }, sign: () => T): T {
  const id = `${who.chainId}:${who.address}:${who.height}`
  try {
    const last = JSON.parse(store.getItem(KEY) ?? 'null')
    if (last?.id === id) return last.block as T
  } catch { /* unreadable: treat as nothing signed */ }
  const block = sign()
  try { store.setItem(KEY, JSON.stringify({ id, block })) } catch { /* storage full or blocked */ }
  return block
}
