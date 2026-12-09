<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RATES, clamp, clearProgress, formatTime, isEditableTarget, percentFromPointer, readProgress, writeProgress } from './media'

const props = withDefaults(defineProps<{
  src: string
  poster?: string
  title?: string
  description?: string
  views?: number
  showInfo?: boolean
  showTheater?: boolean
  accent?: string
  autoplay?: boolean
  progressKey?: string
  resume?: boolean
  saveInterval?: number
}>(), {
  showInfo: false,
  showTheater: true,
  accent: '#ff6b00',
  autoplay: false,
  resume: true,
  saveInterval: 2
})

const emit = defineEmits<{
  play: []
  pause: []
  ended: []
  timeupdate: [time: number]
  error: [message: string]
  resume: [time: number]
  theaterChange: [on: boolean]
}>()

const media = ref<HTMLVideoElement>()
const shell = ref<HTMLElement>()
const playing = ref(false)
const current = ref(0)
const duration = ref(0)
const buffered = ref(0)
const volume = ref(1)
const muted = ref(false)
const rate = ref(1)
const fullscreen = ref(false)
const theater = ref(false)
const controlsOn = ref(true)
const loading = ref(false)
const seeking = ref(false)
const seekPercent = ref(0)
const menu = ref(false)
const feedback = ref('')
const centerIcon = ref<'play' | 'pause' | ''>('')
const centerToken = ref(0)
const hovered = ref(false)
let hideTimer = 0
let feedbackTimer = 0
let centerTimer = 0
let loadingTimer = 0
let seekToken = 0
let seekStamp = 0
let lastSave = 0
let autoplayTried = false
let hasPlayed = false

const played = computed(() => seeking.value ? seekPercent.value : (duration.value ? (current.value / duration.value) * 100 : 0))

function flash(text: string) {
  feedback.value = text
  window.clearTimeout(feedbackTimer)
  feedbackTimer = window.setTimeout(() => { feedback.value = '' }, 700)
}

function validDuration() {
  const value = media.value?.duration
  return value && Number.isFinite(value) && value > 0 ? value : 0
}

function persist(force = false) {
  const key = props.progressKey
  const el = media.value
  if (!key || !el) return
  const time = el.currentTime || 0
  const total = validDuration()
  if (time <= 0) return
  if (total > 1 && time >= total - 1) {
    clearProgress(key)
    return
  }
  const now = Date.now()
  if (!force && now - lastSave < props.saveInterval * 1000) return
  writeProgress(key, time, total)
  lastSave = now
}

function restore() {
  const el = media.value
  if (!el || !props.resume || !props.progressKey) return
  const saved = readProgress(props.progressKey)
  if (saved == null) return
  const total = validDuration()
  const target = total > 1 ? Math.min(saved, total - 1) : saved
  if (target <= 0) return
  el.currentTime = target
  current.value = target
  emit('resume', target)
}

function showCenterIcon(kind: 'play' | 'pause') {
  if (seeking.value || Date.now() - seekStamp < 700) return
  window.clearTimeout(centerTimer)
  centerIcon.value = ''
  centerToken.value += 1
  requestAnimationFrame(() => {
    centerIcon.value = kind
    centerTimer = window.setTimeout(() => { centerIcon.value = '' }, 760)
  })
}

function seekToTime(next: number) {
  const el = media.value
  if (!el) return
  const total = validDuration()
  const token = ++seekToken
  seekStamp = Date.now()
  current.value = next
  seekPercent.value = total ? clamp((next / total) * 100, 0, 100) : 0
  seeking.value = true
  const finish = () => {
    if (token !== seekToken) return
    seeking.value = false
    if (media.value) current.value = media.value.currentTime
  }
  el.addEventListener('seeked', finish, { once: true })
  el.currentTime = next
  if (Math.abs(el.currentTime - next) < 0.05) finish()
}

function markWaiting() {
  window.clearTimeout(loadingTimer)
  loadingTimer = window.setTimeout(() => {
    if (!seeking.value) loading.value = true
  }, 350)
}

function clearWaiting() {
  window.clearTimeout(loadingTimer)
  loading.value = false
}

function toggle() {
  const el = media.value
  if (!el) return
  if (el.paused) el.play().catch(() => {})
  else el.pause()
}

function seekToPercent(percent: number) {
  const total = validDuration()
  if (!media.value || !total) return
  seekToTime((clamp(percent, 0, 100) / 100) * total)
}

function seekBy(seconds: number) {
  const el = media.value
  if (!el) return
  const total = validDuration() || Number.POSITIVE_INFINITY
  seekToTime(clamp(el.currentTime + seconds, 0, total))
  flash(`${seconds > 0 ? '+' : ''}${seconds}s`)
}

function setRate(next: number) {
  const value = clamp(Math.round(next * 100) / 100, 0.25, 3)
  rate.value = value
  if (media.value) media.value.playbackRate = value
  menu.value = false
  flash(`${value}x`)
}

function toggleMute() {
  const el = media.value
  if (!el) return
  el.muted = !el.muted
  muted.value = el.muted
}

function setVolume(value: number) {
  const el = media.value
  if (!el) return
  el.volume = value
  el.muted = value === 0
  volume.value = value
  muted.value = el.muted
}

async function toggleFullscreen() {
  const el = shell.value as (HTMLElement & { webkitRequestFullscreen?: () => void }) | undefined
  if (!el) return
  const doc = document as Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void }
  if (document.fullscreenElement || doc.webkitFullscreenElement) {
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => {})
    else doc.webkitExitFullscreen?.()
    return
  }
  if (el.requestFullscreen) await el.requestFullscreen().catch(() => {})
  else el.webkitRequestFullscreen?.()
}

function toggleTheater() {
  if (!props.showTheater) return
  theater.value = !theater.value
  emit('theaterChange', theater.value)
}

function activeHotkeys() {
  return hovered.value || fullscreen.value || Boolean(shell.value?.contains(document.activeElement))
}

function onKey(event: KeyboardEvent) {
  if (!activeHotkeys() || isEditableTarget(event.target)) return
  if (event.altKey || event.ctrlKey || event.metaKey) return
  const key = event.key.toLowerCase()
  if (event.code === 'Space' || key === 'k') { event.preventDefault(); toggle(); return }
  if (key === 'f') { event.preventDefault(); void toggleFullscreen(); return }
  if (key === 't' && props.showTheater) { event.preventDefault(); toggleTheater(); return }
  if (key === 'm') { event.preventDefault(); toggleMute(); return }
  if (event.key === 'ArrowLeft') { event.preventDefault(); seekBy(-5); return }
  if (event.key === 'ArrowRight') { event.preventDefault(); seekBy(5); return }
  if (key === 'j') { event.preventDefault(); seekBy(-10); return }
  if (key === 'l') { event.preventDefault(); seekBy(10); return }
  if (event.key === '>' || (event.shiftKey && event.key === '.')) { event.preventDefault(); setRate(rate.value + 0.25); return }
  if (event.key === '<' || (event.shiftKey && event.key === ',')) { event.preventDefault(); setRate(rate.value - 0.25); return }
  if (/^[0-9]$/.test(event.key)) { event.preventDefault(); seekToPercent(Number(event.key) * 10) }
}

function showControls() {
  controlsOn.value = true
  window.clearTimeout(hideTimer)
  if (playing.value && !menu.value) hideTimer = window.setTimeout(() => { controlsOn.value = false }, 2200)
}

function onProgressDown(event: PointerEvent) {
  const bar = event.currentTarget as HTMLElement
  seeking.value = true
  seekPercent.value = percentFromPointer(event, bar)
  const move = (ev: PointerEvent) => { seekPercent.value = percentFromPointer(ev, bar) }
  const up = () => {
    seekToPercent(seekPercent.value)
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}

function onLoaded() {
  duration.value = validDuration()
  if (media.value) media.value.playbackRate = rate.value
  restore()
  if (props.autoplay && !autoplayTried) {
    autoplayTried = true
    media.value?.play().catch(() => {})
  }
}

function onTime() {
  if (seeking.value || !media.value) return
  const total = duration.value || validDuration()
  current.value = total ? Math.min(media.value.currentTime, total) : media.value.currentTime
  if (media.value.buffered.length) {
    const end = media.value.buffered.end(media.value.buffered.length - 1)
    buffered.value = total ? Math.min(100, (end / total) * 100) : 0
  }
  emit('timeupdate', current.value)
  persist(false)
}

function onFullscreenChange() {
  const doc = document as Document & { webkitFullscreenElement?: Element }
  fullscreen.value = Boolean(document.fullscreenElement || doc.webkitFullscreenElement)
  showControls()
}

watch(() => props.src, () => {
  autoplayTried = false
  lastSave = 0
  current.value = 0
  duration.value = 0
  buffered.value = 0
  loading.value = true
})

onMounted(() => {
  document.addEventListener('keydown', onKey)
  document.addEventListener('fullscreenchange', onFullscreenChange)
  document.addEventListener('webkitfullscreenchange', onFullscreenChange)
})

onBeforeUnmount(() => {
  persist(true)
  document.removeEventListener('keydown', onKey)
  document.removeEventListener('fullscreenchange', onFullscreenChange)
  document.removeEventListener('webkitfullscreenchange', onFullscreenChange)
  window.clearTimeout(hideTimer)
  window.clearTimeout(feedbackTimer)
  window.clearTimeout(centerTimer)
  window.clearTimeout(loadingTimer)
})
</script>

<template>
  <div class="mp-video" :class="{ 'is-theater': theater, 'is-fullscreen': fullscreen }" :style="{ '--mp-accent': accent }">
    <div
      ref="shell"
      class="mp-stage"
      @mouseenter="hovered = true; showControls()"
      @mousemove="showControls()"
      @mouseleave="hovered = false; if (playing && !menu && !seeking) controlsOn = false"
    >
      <video
        ref="media"
        class="mp-media"
        :src="src"
        :poster="poster"
        playsinline
        preload="metadata"
        @click="toggle"
        @dblclick.stop="toggleFullscreen"
        @loadedmetadata="onLoaded"
        @durationchange="duration = validDuration()"
        @timeupdate="onTime"
        @play="playing = true; hasPlayed = true; emit('play'); showControls(); showCenterIcon('play')"
        @pause="playing = false; controlsOn = true; persist(true); emit('pause'); if (hasPlayed && !media?.ended) showCenterIcon('pause')"
        @ended="playing = false; clearProgress(progressKey || ''); emit('ended')"
        @volumechange="volume = media?.volume || 0; muted = Boolean(media?.muted)"
        @loadstart="markWaiting()"
        @waiting="markWaiting()"
        @canplay="clearWaiting()"
        @playing="clearWaiting()"
        @error="loading = false; emit('error', media?.error?.message || '视频无法播放')"
      />
      <p v-if="feedback" class="mp-feedback">{{ feedback }}</p>
      <button v-if="centerIcon" :key="centerToken" class="mp-center" type="button" :aria-label="centerIcon === 'play' ? '播放' : '暂停'" @click.stop="toggle">
        <span v-if="centerIcon === 'play'" class="mp-play-icon"></span>
        <template v-else>
          <span class="mp-pause-bar"></span>
          <span class="mp-pause-bar"></span>
        </template>
      </button>
      <p v-if="loading" class="mp-loading">加载中</p>
      <div class="mp-controls" :class="{ show: controlsOn || !playing }" @click.stop>
        <div class="mp-bar" @pointerdown.prevent="onProgressDown">
          <span class="mp-buffered" :style="{ width: buffered + '%' }" />
          <span class="mp-played" :style="{ width: played + '%' }" />
          <span class="mp-thumb" :style="{ left: played + '%' }" />
        </div>
        <div class="mp-row">
          <button class="mp-toggle" type="button" :aria-label="playing ? '暂停' : '播放'" @click="toggle">
            <template v-if="playing">
              <span class="mp-pause-bar"></span>
              <span class="mp-pause-bar"></span>
            </template>
            <span v-else class="mp-play-icon"></span>
          </button>
          <span>{{ formatTime(current) }} / {{ formatTime(duration) }}</span>
          <span class="mp-spacer" />
          <div class="mp-rate">
            <button type="button" @click="menu = !menu">{{ rate }}x</button>
            <div v-if="menu" class="mp-menu">
              <button v-for="item in RATES" :key="item" type="button" :class="{ on: item === rate }" @click="setRate(item)">{{ item }}x</button>
            </div>
          </div>
          <button class="mp-icon-btn" type="button" :aria-label="muted || volume === 0 ? '静音' : '音量'" @click="toggleMute">
            <svg v-if="muted || volume === 0" viewBox="0 0 24 24" aria-hidden="true"><path class="mp-solid" d="M4 9h4l5-4v14l-5-4H4z" /><path d="M16 9l5 6M21 9l-5 6" /></svg>
            <svg v-else-if="volume < 0.5" viewBox="0 0 24 24" aria-hidden="true"><path class="mp-solid" d="M4 9h4l5-4v14l-5-4H4z" /><path d="M16 10a3 3 0 0 1 0 4" /></svg>
            <svg v-else viewBox="0 0 24 24" aria-hidden="true"><path class="mp-solid" d="M4 9h4l5-4v14l-5-4H4z" /><path d="M16 9a5 5 0 0 1 0 6M18.5 7a8 8 0 0 1 0 10" /></svg>
          </button>
          <input class="mp-volume" type="range" min="0" max="1" step="0.05" :value="muted ? 0 : volume" :style="{ '--mp-level': `${(muted ? 0 : volume) * 100}%` }" aria-label="音量" @input="setVolume(Number(($event.target as HTMLInputElement).value))" />
          <button v-if="showTheater" class="mp-icon-btn" type="button" :aria-label="theater ? '退出剧场' : '剧场'" @click="toggleTheater">
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="6" width="20" height="12" rx="1.5" /><path d="M6 6v12M18 6v12" /></svg>
          </button>
          <button class="mp-icon-btn" type="button" :aria-label="fullscreen ? '退出全屏' : '全屏'" @click="toggleFullscreen">
            <svg v-if="fullscreen" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5" /></svg>
            <svg v-else viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
          </button>
        </div>
      </div>
    </div>
    <div v-if="showInfo" class="mp-info">
      <h3>{{ title }}</h3>
      <p>{{ description }}</p>
      <span v-if="views != null">{{ views }} 次观看</span>
      <span>{{ formatTime(duration) }}</span>
    </div>
  </div>
</template>

<style scoped>
.mp-video { width: 100%; color: #fff; }
.mp-video.is-theater .mp-stage { max-height: 82vh; aspect-ratio: 16 / 8; }
.mp-stage { position: relative; width: 100%; aspect-ratio: 16 / 9; overflow: hidden; border-radius: 12px; background: #111; }
.mp-stage:fullscreen, .mp-stage:-webkit-full-screen { aspect-ratio: auto; width: 100%; height: 100%; border-radius: 0; }
.mp-media { width: 100%; height: 100%; object-fit: contain; background: #000; }
.mp-feedback, .mp-center, .mp-loading { position: absolute; left: 50%; top: 42%; transform: translate(-50%, -50%); }
.mp-feedback { margin: 0; padding: 8px 14px; border-radius: 999px; background: rgba(0, 0, 0, 0.62); font-size: 14px; }
.mp-center { display: flex; gap: 7px; align-items: center; justify-content: center; width: 64px; height: 64px; border: 0; border-radius: 50%; background: rgba(0, 0, 0, 0.55); cursor: pointer; animation: mp-icon-fade 760ms ease forwards; }
@keyframes mp-icon-fade {
  0% { opacity: 0; transform: translate(-50%, -50%) scale(0.86); }
  18% { opacity: 1; transform: translate(-50%, -50%) scale(1); }
  62% { opacity: 1; transform: translate(-50%, -50%) scale(1); }
  100% { opacity: 0; transform: translate(-50%, -50%) scale(1.06); }
}
.mp-center .mp-pause-bar { width: 7px; height: 24px; }
.mp-center .mp-play-icon { border-top-width: 12px; border-bottom-width: 12px; border-left-width: 18px; margin-left: 4px; }
.mp-pause-bar { display: block; width: 4px; height: 14px; border-radius: 1px; background: #fff; }
.mp-toggle, .mp-icon-btn { display: inline-flex; gap: 3px; align-items: center; justify-content: center; min-width: 28px; height: 28px; padding: 0; }
.mp-icon-btn svg { width: 20px; height: 20px; }
.mp-icon-btn path { fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.mp-icon-btn .mp-solid { fill: currentColor; stroke: none; }
.mp-play-icon { width: 0; height: 0; border-top: 7px solid transparent; border-bottom: 7px solid transparent; border-left: 11px solid #fff; }
.mp-loading { margin: 0; color: #fff; }
.mp-controls { position: absolute; left: 0; right: 0; bottom: 0; padding: 28px 12px 10px; background: linear-gradient(transparent, rgba(0, 0, 0, 0.78)); opacity: 0; transition: opacity 0.2s ease; }
.mp-controls.show, .mp-stage:hover .mp-controls { opacity: 1; }
.mp-bar { position: relative; height: 6px; border-radius: 999px; background: rgba(255, 255, 255, 0.28); cursor: pointer; }
.mp-buffered, .mp-played { position: absolute; left: 0; top: 0; height: 100%; border-radius: inherit; }
.mp-buffered { background: rgba(255, 255, 255, 0.4); }
.mp-played { background: var(--mp-accent); }
.mp-thumb { position: absolute; top: 50%; width: 14px; height: 14px; border-radius: 50%; background: var(--mp-accent); transform: translate(-50%, -50%); pointer-events: none; }
.mp-row { display: flex; align-items: center; gap: 8px; margin-top: 8px; font-size: 13px; }
.mp-row button { border: 0; background: transparent; color: #fff; cursor: pointer; }
.mp-spacer { flex: 1; }
.mp-rate { position: relative; }
.mp-menu { position: absolute; right: 0; bottom: 28px; display: grid; min-width: 72px; padding: 6px; border-radius: 10px; background: rgba(20, 20, 20, 0.94); }
.mp-menu button.on { color: var(--mp-accent); }
.mp-volume { width: 72px; height: 4px; margin: 0; accent-color: var(--mp-accent); appearance: none; border: 0; border-radius: 999px; background: linear-gradient(to right, var(--mp-accent) var(--mp-level, 100%), rgba(255, 255, 255, 0.35) var(--mp-level, 100%)); cursor: pointer; }
.mp-volume::-webkit-slider-runnable-track { height: 4px; background: transparent; border: 0; }
.mp-volume::-webkit-slider-thumb { appearance: none; width: 12px; height: 12px; margin-top: -4px; border: 0; border-radius: 50%; background: var(--mp-accent); }
.mp-volume::-moz-range-track { height: 4px; background: transparent; border: 0; }
.mp-volume::-moz-range-progress { height: 4px; background: var(--mp-accent); border: 0; }
.mp-volume::-moz-range-thumb { width: 12px; height: 12px; border: 0; border-radius: 50%; background: var(--mp-accent); }
.mp-info { margin-top: 16px; color: #333; }
.mp-info h3 { margin: 0 0 6px; font-size: 18px; }
.mp-info p { margin: 0; color: #666; font-size: 14px; }
.mp-info span { display: inline-block; margin: 8px 16px 0 0; color: #888; font-size: 13px; }
</style>
