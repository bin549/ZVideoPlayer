<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RATES, clamp, clearProgress, formatTime, isEditableTarget, percentFromPointer, readProgress, writeProgress } from './media'

const props = withDefaults(defineProps<{
  src: string
  poster?: string
  autoplay?: boolean
  progressKey?: string
  resume?: boolean
  saveInterval?: number
}>(), {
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
const hovered = ref(false)
let hideTimer = 0
let feedbackTimer = 0
let lastSave = 0
let autoplayTried = false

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

function toggle() {
  const el = media.value
  if (!el) return
  if (el.paused) {
    el.play().catch(() => {})
    flash('播放')
  } else {
    el.pause()
    flash('暂停')
  }
}

function seekToPercent(percent: number) {
  const el = media.value
  const total = validDuration()
  if (!el || !total) return
  el.currentTime = (clamp(percent, 0, 100) / 100) * total
}

function seekBy(seconds: number) {
  const el = media.value
  if (!el) return
  const total = validDuration() || Number.POSITIVE_INFINITY
  const next = clamp(el.currentTime + seconds, 0, total)
  el.currentTime = next
  current.value = next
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
  if (key === 't') { event.preventDefault(); toggleTheater(); return }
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
    seeking.value = false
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
})
</script>

<template>
  <div class="mp-video" :class="{ 'is-theater': theater, 'is-fullscreen': fullscreen }">
    <div
      ref="shell"
      class="mp-stage"
      @mouseenter="hovered = true; showControls()"
      @mousemove="showControls()"
      @mouseleave="hovered = false; if (playing && !menu) controlsOn = false"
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
        @play="playing = true; emit('play'); showControls()"
        @pause="playing = false; controlsOn = true; persist(true); emit('pause')"
        @ended="playing = false; clearProgress(progressKey || ''); emit('ended')"
        @volumechange="volume = media?.volume || 0; muted = Boolean(media?.muted)"
        @loadstart="loading = true"
        @waiting="loading = true"
        @canplay="loading = false"
        @playing="loading = false"
        @error="loading = false; emit('error', media?.error?.message || '视频无法播放')"
      />
      <p v-if="feedback" class="mp-feedback">{{ feedback }}</p>
      <button v-if="!playing && !loading" class="mp-center" type="button" aria-label="播放" @click.stop="toggle">▶</button>
      <p v-if="loading" class="mp-loading">加载中</p>
      <div class="mp-controls" :class="{ show: controlsOn || !playing }" @click.stop>
        <div class="mp-bar" @pointerdown.prevent="onProgressDown">
          <span class="mp-buffered" :style="{ width: buffered + '%' }" />
          <span class="mp-played" :style="{ width: played + '%' }" />
        </div>
        <div class="mp-row">
          <button type="button" @click="toggle">{{ playing ? '暂停' : '播放' }}</button>
          <span>{{ formatTime(current) }} / {{ formatTime(duration) }}</span>
          <span class="mp-spacer" />
          <div class="mp-rate">
            <button type="button" @click="menu = !menu">{{ rate }}x</button>
            <div v-if="menu" class="mp-menu">
              <button v-for="item in RATES" :key="item" type="button" :class="{ on: item === rate }" @click="setRate(item)">{{ item }}x</button>
            </div>
          </div>
          <button type="button" @click="toggleMute">{{ muted || volume === 0 ? '静音' : '音量' }}</button>
          <input class="mp-volume" type="range" min="0" max="1" step="0.05" :value="muted ? 0 : volume" aria-label="音量" @input="setVolume(Number(($event.target as HTMLInputElement).value))" />
          <button type="button" @click="toggleTheater">剧场</button>
          <button type="button" @click="toggleFullscreen">{{ fullscreen ? '退出全屏' : '全屏' }}</button>
        </div>
      </div>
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
.mp-center { width: 64px; height: 64px; border: 0; border-radius: 50%; background: rgba(0, 0, 0, 0.55); color: #fff; font-size: 22px; cursor: pointer; }
.mp-loading { margin: 0; color: #fff; }
.mp-controls { position: absolute; left: 0; right: 0; bottom: 0; padding: 28px 12px 10px; background: linear-gradient(transparent, rgba(0, 0, 0, 0.78)); opacity: 0; transition: opacity 0.2s ease; }
.mp-controls.show, .mp-stage:hover .mp-controls { opacity: 1; }
.mp-bar { position: relative; height: 6px; border-radius: 999px; background: rgba(255, 255, 255, 0.28); cursor: pointer; }
.mp-buffered, .mp-played { position: absolute; left: 0; top: 0; height: 100%; border-radius: inherit; }
.mp-buffered { background: rgba(255, 255, 255, 0.4); }
.mp-played { background: #ff6b00; }
.mp-row { display: flex; align-items: center; gap: 8px; margin-top: 8px; font-size: 13px; }
.mp-row button, .mp-volume { border: 0; background: transparent; color: #fff; cursor: pointer; }
.mp-spacer { flex: 1; }
.mp-rate { position: relative; }
.mp-menu { position: absolute; right: 0; bottom: 28px; display: grid; min-width: 72px; padding: 6px; border-radius: 10px; background: rgba(20, 20, 20, 0.94); }
.mp-menu button.on { color: #ff6b00; }
.mp-volume { width: 72px; }
</style>
