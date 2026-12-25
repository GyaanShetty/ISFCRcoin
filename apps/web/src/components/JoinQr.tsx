import { useEffect, useState } from 'react'
import QRCode from 'qrcode'

/** The address students open, as a QR code for phones and as text for laptops. */
export function JoinQr({ url, big = false }: { url: string; big?: boolean }) {
  const [svg, setSvg] = useState('')
  useEffect(() => { QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }).then(setSvg).catch(() => setSvg('')) }, [url])
  return (
    <div className={`join-qr ${big ? 'large' : ''}`}>
      <div className="qr-box" role="img" aria-label={`QR code for ${url}`} dangerouslySetInnerHTML={{ __html: svg }} />
      <div><span className="hint">Students open</span><b>{url.replace(/^https?:\/\//, '')}</b><span className="hint">on the same Wi-Fi, then sign in.</span></div>
    </div>
  )
}
