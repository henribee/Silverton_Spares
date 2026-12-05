import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode'
import { useEffect, useId, useState } from 'react'

const formats = [
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.QR_CODE,
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.UPC_A,
]

export function Scanner({
  onScan,
  onClose,
}: {
  onScan: (value: string) => void
  onClose: () => void
}) {
  const reactId = useId().replace(/:/g, '')
  const elementId = `scan-${reactId}`
  const [cameraError, setCameraError] = useState<string | null>(null)

  useEffect(() => {
    const scanner = new Html5Qrcode(elementId, { formatsToSupport: formats, verbose: false })
    let active = true

    scanner
      .start(
        { facingMode: 'environment' },
        { fps: 8, qrbox: { width: 280, height: 140 } },
        (text) => {
          if (!active) return
          active = false
          void scanner.stop().finally(() => onScan(text.trim()))
        },
        () => {},
      )
      .catch((error: unknown) => {
        if (!active) return
        const message = error instanceof Error ? error.message : 'Camera is unavailable'
        setCameraError(message)
      })

    return () => {
      active = false
      if (scanner.isScanning) {
        void scanner.stop().catch(() => {})
      }
    }
  }, [elementId, onScan])

  return (
    <div className="fixed inset-0 z-20 flex flex-col bg-ink text-paper">
      <div className="flex items-center justify-between px-4 py-3">
        <p className="text-lg font-semibold">Scan a code</p>
        <button type="button" className="rounded-full px-4 py-2 text-base" onClick={onClose}>
          Close
        </button>
      </div>
      <div id={elementId} className="min-h-0 flex-1 overflow-hidden" />
      {cameraError ? <p className="px-4 py-4 text-base">{cameraError}</p> : null}
    </div>
  )
}
