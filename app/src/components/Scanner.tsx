import { Html5Qrcode, Html5QrcodeSupportedFormats, type CameraDevice } from 'html5-qrcode'
import { useEffect, useId, useState } from 'react'

const formats = [
  Html5QrcodeSupportedFormats.QR_CODE,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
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
    const scanner = new Html5Qrcode(elementId, {
      formatsToSupport: formats,
      useBarCodeDetectorIfSupported: true,
      verbose: false,
    })
    let active = true
    let pending: Promise<unknown> = Promise.resolve()

    const starting = window.setTimeout(() => {
      pending = openCamera()
    }, 0)

    async function openCamera() {
      try {
        const camera = await chooseCamera()
        if (!active) return
        await scanner.start(
          camera,
          { fps: 10, qrbox: scanBox },
          (text) => {
            if (!active) return
            active = false
            void scanner.stop().finally(() => onScan(text.trim()))
          },
          () => {},
        )
      } catch (error) {
        if (!active) return
        setCameraError(cameraMessage(error))
      }
    }

    return () => {
      active = false
      window.clearTimeout(starting)
      void pending.finally(() => {
        if (scanner.isScanning) void scanner.stop().catch(() => {})
      })
    }
  }, [elementId, onScan])

  return (
    <div className="fixed inset-0 z-20 flex h-dvh flex-col bg-ink text-paper">
      <div className="flex items-center justify-between px-4 py-3">
        <p className="text-lg font-semibold">Scan a code</p>
        <button type="button" className="min-h-11 rounded-full px-4 py-2 text-base" onClick={onClose}>
          Close
        </button>
      </div>
      <div id={elementId} className="scanner-view min-h-0 flex-1 overflow-hidden" />
      {cameraError ? (
        <p className="px-4 py-4 text-base">{cameraError}</p>
      ) : (
        <p className="px-4 py-4 text-base">Hold the QR code or barcode inside the square. You can also type the code.</p>
      )}
    </div>
  )
}

async function chooseCamera(): Promise<string | MediaTrackConstraints> {
  let cameras: CameraDevice[] = []
  try {
    cameras = await Html5Qrcode.getCameras()
  } catch {
    return { facingMode: 'environment' }
  }
  if (cameras.length === 0) return { facingMode: 'environment' }
  const rear = cameras.find((camera) => /back|rear|environment/i.test(camera.label))
  if (rear) return rear.id
  if (cameras.length === 1) return cameras[0].id
  return cameras[cameras.length - 1].id
}

function scanBox(viewfinderWidth: number, viewfinderHeight: number) {
  const size = Math.floor(Math.min(viewfinderWidth, viewfinderHeight) * 0.72)
  return { width: size, height: size }
}

function cameraMessage(error: unknown) {
  const message = error instanceof Error ? error.message : ''
  const name = error instanceof Error ? error.name : ''
  if (/secure|https|insecure/i.test(message)) {
    return 'The camera needs the secure site address. Type the code on this page instead.'
  }
  if (name === 'NotAllowedError' || /permission|denied/i.test(message)) {
    return 'Chrome blocked the camera. Allow the camera for this site, or type the code.'
  }
  if (name === 'NotFoundError' || /not found|no camera/i.test(message)) {
    return 'No camera was found. Type the code.'
  }
  return 'The camera did not start. Type the code, or try Scan again.'
}
