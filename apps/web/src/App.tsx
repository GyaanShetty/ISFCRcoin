import { useEffect, useState } from 'react'
import { modeName } from './format'
import { useLive } from './live'
import { useWallet } from './wallet'
import { Home } from './views/Home'
import { Learn } from './views/Learn'
import { Onboarding } from './views/Onboarding'
import { Projector } from './views/Projector'
import { Admin } from './views/Admin'
import { Ranks } from './views/Ranks'
import { Wallet } from './views/Wallet'
import './miner' // start following the chain so the miner is ready on any tab
import './session' // signs out browsers whose login stopped working
import './watcher'
import { Toasts } from './components/Toasts'
import { Celebrate } from './components/Celebrate'
import { ModeSheet } from './components/ModeSheet'
import { notify } from './notify'
import { Brand } from './components/Logo'
import { Tutorial } from './components/Tutorial'
import { AccountButton, AccountMenu } from './components/AccountMenu'
import { prefs } from './prefs'

const TABS = [
  { id: 'mine', label: 'Mine' },
  { id: 'wallet', label: 'Wallet' },
  { id: 'learn', label: 'Learn' },
  { id: 'ranks', label: 'Ranks' },
] as const

/** Laptops: fill the screen (handy on a projector too). Hidden on phones. */
function FullscreenButton() {
  const [full, setFull] = useState(!!document.fullscreenElement)
  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', on)
    return () => document.removeEventListener('fullscreenchange', on)
  }, [])
  if (!document.documentElement.requestFullscreen) return null
  return (
    <button className="small fs-btn" onClick={() => (full ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})}>
      {full ? 'Exit full screen' : 'Full screen'}
    </button>
  )
}

const route = () => {
  const [tab, ...rest] = location.hash.replace(/^#\/?/, '').split('?')[0].split('/')
  return { tab: tab || 'mine', sub: rest.join('/') }
}

export function App() {
  const [{ tab, sub }, setRoute] = useState(route())
  const live = useLive()
  const { key, name, token } = useWallet()
  useEffect(() => {
    const on = () => { setRoute(route()); notify.closeAccount(); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])

  // Show the walkthrough once, right after joining.
  useEffect(() => { if (key && name && !prefs.get().tutorialDone) notify.openTutorial() }, [key, name])
  // Only call it offline after 3s: brief reconnects shouldn't flash a banner.
  const [offline, setOffline] = useState(false)
  useEffect(() => {
    if (live.connected) { setOffline(false); return }
    const t = setTimeout(() => setOffline(true), 3000)
    return () => clearTimeout(t)
  }, [live.connected])

  if (tab === 'projector') return <Projector />
  if (tab === 'admin') return <Admin />
  if (!key || !name || (live.info?.login === 'accounts' && !token)) return <div className="app onboarding"><Onboarding /></div>
  const info = live.info

  return (
    <div className="app">
      <div className="side-brand"><Brand /></div>
      <header className="top">
        <div className="hello">
          <AccountButton />
          <div style={{ minWidth: 0 }}>
            <div className="name">Hi, {name}</div>
            <div className="sub">ISFCRcoin · block #{info?.height ?? '…'}</div>
          </div>
        </div>
        <FullscreenButton />
        <button className="status" onClick={() => info && notify.openSheet(info.nextMode)} title="How these rules work">
          <span className={`dot ${live.connected ? 'on' : ''}`} />{info ? modeName(info.nextMode) : 'offline'}<span className="status-q">?</span>
        </button>
      </header>
      {offline && <div className="banner warn" style={{ marginBottom: 12 }}>Can't reach the class node. Check you're on the same Wi-Fi; it will reconnect on its own.</div>}
      {info?.scheduledSwitch && (
        <div className="banner switch" style={{ marginBottom: 12 }}>
          Switching to <b>{modeName(info.scheduledSwitch.mode)}</b> at block {info.scheduledSwitch.activateAt}
        </div>
      )}
      <Toasts />
      <Celebrate />
      <ModeSheet />
      <Tutorial />
      <AccountMenu />
      <main key={`${tab}/${sub}`} className="page">
        {/* #/present?code=… (the projector's QR code) lands on Home, where the presence screen reads the code. */}
        {tab === 'wallet' ? <Wallet /> : tab === 'learn' ? <Learn sub={sub} /> : tab === 'ranks' ? <Ranks /> : <Home />}
      </main>
      <nav className="nav">
        {TABS.map((t) => <a key={t.id} href={`#/${t.id}`} className={t.id === tab || (t.id === 'mine' && tab === 'present') ? 'on' : ''}>{t.label}</a>)}
      </nav>
    </div>
  )
}
