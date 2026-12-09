export const RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3]

export interface MediaTrack {
  id: string | number
  src?: string
  title: string
  subtitle?: string
  text?: string
  cover?: string
}

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

export function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00'
  const total = Math.floor(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const remain = total % 60
  const mm = String(minutes).padStart(2, '0')
  const ss = String(remain).padStart(2, '0')
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`
}

export function isEditableTarget(target: EventTarget | null) {
  const el = target as HTMLElement | null
  if (!el) return false
  const tag = el.tagName?.toLowerCase()
  if (el.isContentEditable || tag === 'input' || tag === 'textarea' || tag === 'select') return true
  return false
}

export function percentFromPointer(event: PointerEvent | MouseEvent | TouchEvent, el: HTMLElement) {
  const point = 'touches' in event ? event.touches[0] || event.changedTouches[0] : event
  const rect = el.getBoundingClientRect()
  if (!point || rect.width <= 0) return 0
  return clamp(((point.clientX - rect.left) / rect.width) * 100, 0, 100)
}

const storageKey = (key: string) => `media-player:${key}`

export function readProgress(key: string) {
  if (!key || typeof localStorage === 'undefined') return null
  const raw = localStorage.getItem(storageKey(key))
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as { currentTime?: number; duration?: number }
    const time = Number(parsed.currentTime)
    const duration = Number(parsed.duration || 0)
    if (!Number.isFinite(time) || time <= 0) return null
    if (duration > 1 && time >= duration - 1) {
      localStorage.removeItem(storageKey(key))
      return null
    }
    return time
  } catch {
    const fallback = Number(raw)
    return Number.isFinite(fallback) && fallback > 0 ? fallback : null
  }
}

export function writeProgress(key: string, currentTime: number, duration: number) {
  if (!key || typeof localStorage === 'undefined') return
  localStorage.setItem(storageKey(key), JSON.stringify({
    currentTime,
    duration,
    updatedAt: Date.now()
  }))
}

export function clearProgress(key: string) {
  if (!key || typeof localStorage === 'undefined') return
  localStorage.removeItem(storageKey(key))
}
