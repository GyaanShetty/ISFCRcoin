/** Address of a second node to compare with (hard-fork demo), set on the instructor page. */
export const PEER_KEY = 'isfcr.peer.v1'
export const readPeer = () => { try { return (localStorage.getItem(PEER_KEY) ?? '').replace(/\/$/, '') } catch { return '' } }
export const writePeer = (u: string) => { try { u ? localStorage.setItem(PEER_KEY, u) : localStorage.removeItem(PEER_KEY) } catch { /* ignore */ } }
