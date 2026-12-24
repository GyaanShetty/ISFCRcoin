import { ApiError, api } from './api'
import { getLive, subscribeLive } from './live'
import { getWallet, wallet } from './wallet'

/**
 * With accounts on, a browser is only "in" while its login is still valid. Checked when the page
 * opens and whenever a new chain starts, which is also when the faucet coins are due again.
 */
let checked = ''
subscribeLive(() => {
  const info = getLive().info
  const { token, key } = getWallet()
  if (!info || info.login !== 'accounts' || !token || !key || checked === info.chainId + token) return
  checked = info.chainId + token
  api.session().then((s) => {
    wallet.setName(s.name)
    return api.faucet(token, key.address).catch(() => {}) // already claimed on this chain
  }).catch((e) => {
    // The key stays in this browser: signing in again picks up the same wallet.
    if (e instanceof ApiError && e.status === 401) wallet.setToken(null)
    else checked = ''
  })
})
