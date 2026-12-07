import React, { useEffect, useState } from 'react'
import { Check, LaptopMinimal, MonitorSpeaker, Smartphone, Tablet, X } from 'lucide-react'
import { BottomSheet } from './now-playing/BottomSheet.jsx'

const MOBILE_QUERY = '(max-width: 767px)'

function getIsMobile() {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia(MOBILE_QUERY).matches
}

const DeviceIcon = ({ kind }) => {
  if (kind === 'phone') return <Smartphone size={19} />
  if (kind === 'tablet') return <Tablet size={19} />
  return <LaptopMinimal size={19} />
}

export function DevicePicker({
  isOpen,
  onClose,
  deviceId,
  devices = [],
  activeDeviceId = '',
  transferringTo = null,
  hasPlayback = false,
  onTransfer
}) {
  const [isMobile, setIsMobile] = useState(getIsMobile)

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined
    const mql = window.matchMedia(MOBILE_QUERY)
    const update = () => setIsMobile(mql.matches)
    update()
    mql.addEventListener?.('change', update)
    return () => mql.removeEventListener?.('change', update)
  }, [])

  if (!isOpen) return null
  const uniqueDevices = [
    ...devices.filter((device) => device.deviceId === deviceId),
    ...devices.filter((device) => device.deviceId !== deviceId)
  ]

  const deviceListContent = (
    <div className="sheet-body device-picker-body">
      {uniqueDevices.length ? uniqueDevices.map((device) => {
        const isThisDevice = device.deviceId === deviceId
        const isActive = device.deviceId === activeDeviceId
        const isTransferring = transferringTo === device.deviceId
        return (
          <div className={`device-picker-row ${isActive ? 'is-active' : ''}`} key={device.deviceId}>
            <span className="device-picker-icon">{isThisDevice ? <MonitorSpeaker size={19} /> : <DeviceIcon kind={device.kind} />}</span>
            <span className="device-picker-meta">
              <strong>{isThisDevice ? 'This device' : device.name}</strong>
              <span>{isTransferring ? 'Starting playback…' : isActive ? 'Playing here' : isThisDevice ? device.name : device.kind}</span>
            </span>
            {isActive ? (
              <Check size={18} className="device-picker-check" aria-label="Active device" />
            ) : hasPlayback ? (
              <button
                type="button"
                className="device-picker-action"
                disabled={Boolean(transferringTo)}
                onClick={() => onTransfer?.(device.deviceId)}
              >
                {isTransferring ? 'Starting…' : 'Play here'}
              </button>
            ) : null}
          </div>
        )
      }) : (
        <p className="device-picker-empty">No other devices are online.</p>
      )}
    </div>
  )

  if (isMobile) {
    return (
      <BottomSheet
        isOpen={isOpen}
        title="Listening on"
        showHeader={false}
        allowFullScreen={false}
        initialSnap="half"
        onClose={onClose}
      >
        <div className="device-sheet-head">
          <span className="np-queue-heading">Listening on</span>
        </div>
        {deviceListContent}
      </BottomSheet>
    )
  }

  return (
    <div className="modal-overlay device-picker-overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose?.()}>
      <section className="sheet-modal device-picker" role="dialog" aria-modal="true" aria-labelledby="device-picker-title">
        <header className="sheet-head">
          <h2 id="device-picker-title">Listening on</h2>
          <button type="button" className="drawer-close-btn" onClick={onClose} aria-label="Close devices">
            <X size={18} />
          </button>
        </header>
        {deviceListContent}
      </section>
    </div>
  )
}
