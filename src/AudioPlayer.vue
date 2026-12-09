<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RATES, clamp, clearProgress, formatTime, isEditableTarget, percentFromPointer, readProgress, writeProgress, type MediaTrack } from './media'

const props = withDefaults(defineProps<{
  tracks?: MediaTrack[]
  modelValue?: number
  src?: string
  title?: string
  subtitle?: string
  text?: string
  cover?: string
  progressKey?: string
  accent?: string
  autoAdvance?: boolean
  saveInterval?: number
}>(), {
  tracks: () => [],
  modelValue: 0,
  accent: '#ff6b00',
  autoAdvance: true,
  saveInterval: 2
})

const emit = defineEmits<{
  'update:modelValue': [index: number]
  change: [index: number]
  play: []
  pause: []
  ended: []
  timeupdate: [time: number]
  error: [message: string]
}>()

const audio = ref<HTMLAudioElement>()
const shell = ref<HTMLElement>()
const playing = ref(false)
const current = ref(0)
const duration = ref(0)
const buffered = ref(0)
const volume = ref(1)
const muted = ref(false)
const rate = ref(1)
const menu = ref(false)
const seeking = ref(false)
const seekPercent = ref(0)
const hovered = ref(false)
const speech = ref(false)
const continuePlay = ref(false)
let lastSave = 0
let speechTimer = 0
let finishing = false

const list = computed<MediaTrack[]>(() => props.tracks.length
  ? props.tracks
  : [{ id: 'single', src: props.src, title: props.title || '未命名', subtitle: props.subtitle, text: props.text, cover: props.cover }])
const index = computed(() => clamp(props.modelValue, 0, Math.max(0, list.value.length - 1)))
const track = computed(() => list.value[index.value])
const storageId = computed(() => props.progressKey ? `${props.progressKey}:${track.value?.id ?? index.value}` : '')
const played = computed(() => seeking.value ? seekPercent.value : (duration.value ? (current.value / duration.value) * 100 : 0))

function validDuration() {
  const value = audio.value?.duration
  return value && Number.isFinite(value) && value > 0 ? value : 0
}

function persist(force = false) {
  const key = storageId.value
  if (!key || current.value <= 0) return
  if (duration.value > 1 && current.value >= duration.value - 1) {
    clearProgress(key)
    return
  }
  const now = Date.now()
  if (!force && now - lastSave < props.saveInterval * 1000) return
  writeProgress(key, current.value, duration.value)
  lastSave = now
}

function stopSpeech() {
  window.clearInterval(speechTimer)
  window.speechSynthesis?.cancel()
}

function estimate(text: string) {
  return Math.max(4, text.trim().length * 0.24 / Math.max(rate.value, 0.5))
}

function startSpeech(from = 0) {
  const text = track.value?.text?.trim() || ''
  if (!text || typeof window === 'undefined' || !window.speechSynthesis) return false
  stopSpeech()
  speech.value = true
  const total = estimate(text)
  duration.value = total
  const start = clamp(from, 0, Math.max(0, total - 0.2))
  const slice = text.slice(Math.floor(text.length * (start / total)))
  const started = performance.now()
  const utterance = new SpeechSynthesisUtterance(slice)
  utterance.lang = 'zh-CN'
  utterance.rate = clamp(rate.value, 0.5, 2)
  utterance.onend = () => {
    if (!speech.value) return
    finish()
  }
  window.speechSynthesis.speak(utterance)
  playing.value = true
  emit('play')
  speechTimer = window.setInterval(() => {
    current.value = Math.min(total, start + ((performance.now() - started) / 1000) * rate.value)
    emit('timeupdate', current.value)
    persist(false)
  }, 200)
  return true
}

function finish() {
  if (finishing) return
  finishing = true
  playing.value = false
  stopSpeech()
  clearProgress(storageId.value)
  emit('ended')
  if (props.autoAdvance && index.value < list.value.length - 1) select(index.value + 1, true)
  else finishing = false
}

function restore() {
  const saved = storageId.value ? readProgress(storageId.value) : null
  if (saved == null) return 0
  const total = speech.value ? duration.value : validDuration()
  return total > 1 ? Math.min(saved, total - 1) : saved
}

async function play() {
  if (speech.value) {
    startSpeech(current.value)
    return
  }
  const el = audio.value
  if (!el || !track.value?.src) {
    if (!startSpeech(0)) emit('error', '这一讲没有可播放的音频')
    return
  }
  el.playbackRate = rate.value
  await el.play().catch(() => {})
}

function pause() {
  if (speech.value) {
    stopSpeech()
    playing.value = false
    persist(true)
    emit('pause')
    return
  }
  audio.value?.pause()
}

function toggle() {
  if (playing.value) pause()
  else void play()
}

function select(next: number, autoplay = playing.value) {
  finishing = false
  const value = clamp(next, 0, list.value.length - 1)
  persist(true)
  continuePlay.value = autoplay
  stopSpeech()
  speech.value = false
  current.value = 0
  duration.value = 0
  buffered.value = 0
  lastSave = 0
  emit('update:modelValue', value)
  emit('change', value)
}

let audioSeekToken = 0

function seekToPercent(percent: number) {
  const ratio = clamp(percent, 0, 100) / 100
  if (speech.value) {
    current.value = ratio * duration.value
    if (playing.value) startSpeech(current.value)
    return
  }
  const el = audio.value
  const total = validDuration()
  if (!el || !total) return
  const next = ratio * total
  const token = ++audioSeekToken
  current.value = next
  seekPercent.value = ratio * 100
  seeking.value = true
  const finish = () => {
    if (token !== audioSeekToken) return
    seeking.value = false
    if (audio.value) current.value = audio.value.currentTime
  }
  el.addEventListener('seeked', finish, { once: true })
  el.currentTime = next
  if (Math.abs(el.currentTime - next) < 0.05) finish()
}

function seekBy(seconds: number) {
  const total = speech.value ? duration.value : validDuration()
  const next = clamp(current.value + seconds, 0, total || Number.POSITIVE_INFINITY)
  if (speech.value) {
    current.value = next
    if (playing.value) startSpeech(next)
    return
  }
  if (audio.value) audio.value.currentTime = next
}

function setRate(next: number) {
  rate.value = clamp(Math.round(next * 100) / 100, 0.25, 3)
  if (audio.value) audio.value.playbackRate = rate.value
  menu.value = false
  if (speech.value && playing.value) startSpeech(current.value)
}

function setVolume(value: number) {
  volume.value = value
  muted.value = value === 0
  if (audio.value) {
    audio.value.volume = value
    audio.value.muted = value === 0
  }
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
  speech.value = false
  duration.value = validDuration()
  if (audio.value) {
    audio.value.volume = volume.value
    audio.value.playbackRate = rate.value
    const saved = restore()
    if (saved > 0) audio.value.currentTime = saved
  }
  if (continuePlay.value) {
    continuePlay.value = false
    void play()
  }
}

function onTime() {
  if (seeking.value || speech.value || !audio.value) return
  const total = duration.value || validDuration()
  current.value = total ? Math.min(audio.value.currentTime, total) : audio.value.currentTime
  if (audio.value.buffered.length && total) {
    buffered.value = Math.min(100, (audio.value.buffered.end(audio.value.buffered.length - 1) / total) * 100)
  }
  emit('timeupdate', current.value)
  persist(false)
}

function onAudioError() {
  if (track.value?.text && startSpeech(0)) return
  emit('error', '音频无法播放')
}

function onKey(event: KeyboardEvent) {
  const inside = hovered.value || Boolean(shell.value?.contains(document.activeElement))
  if (!inside || isEditableTarget(event.target)) return
  if (event.altKey || event.ctrlKey || event.metaKey) return
  const key = event.key.toLowerCase()
  if (event.code === 'Space' || key === 'k') { event.preventDefault(); toggle(); return }
  if (key === 'm') { event.preventDefault(); setVolume(muted.value ? 1 : 0); return }
  if (event.key === 'ArrowLeft' || key === 'j') { event.preventDefault(); seekBy(key === 'j' ? -10 : -5); return }
  if (event.key === 'ArrowRight' || key === 'l') { event.preventDefault(); seekBy(key === 'l' ? 10 : 5); return }
  if (key === 'n') { event.preventDefault(); select(index.value + 1, true); return }
  if (key === 'p') { event.preventDefault(); select(index.value - 1, true); return }
  if (event.key === '>' || (event.shiftKey && event.key === '.')) { event.preventDefault(); setRate(rate.value + 0.25) }
  if (event.key === '<' || (event.shiftKey && event.key === ',')) { event.preventDefault(); setRate(rate.value - 0.25) }
}

watch(() => [track.value?.id, track.value?.src], () => {
  stopSpeech()
  speech.value = false
  current.value = 0
  duration.value = 0
  if (!track.value?.src && track.value?.text && continuePlay.value) {
    continuePlay.value = false
    startSpeech(0)
  }
})

onMounted(() => document.addEventListener('keydown', onKey))
onBeforeUnmount(() => {
  persist(true)
  stopSpeech()
  document.removeEventListener('keydown', onKey)
})
</script>

<template>
  <section ref="shell" class="mp-audio" :style="{ '--mp-accent': accent }" @mouseenter="hovered = true" @mouseleave="hovered = false">
    <audio
      v-if="track?.src && !speech"
      ref="audio"
      :src="track.src"
      preload="metadata"
      @loadedmetadata="onLoaded"
      @timeupdate="onTime"
      @play="playing = true; emit('play')"
      @pause="playing = false; persist(true); emit('pause')"
      @ended="finish"
      @error="onAudioError"
    />
    <div class="mp-head">
      <div class="mp-cover" :style="track?.cover ? { backgroundImage: `url(${track.cover})` } : undefined">{{ index + 1 }}</div>
      <div class="mp-meta">
        <p>{{ track?.subtitle || `第 ${index + 1} 首` }}</p>
        <h2>{{ track?.title }}</h2>
      </div>
    </div>
    <div class="mp-transport">
      <button type="button" :disabled="index === 0" @click="select(index - 1, true)">上一讲</button>
      <button class="mp-play" type="button" @click="toggle">{{ playing ? '暂停' : '播放' }}</button>
      <button type="button" :disabled="index >= list.length - 1" @click="select(index + 1, true)">下一讲</button>
    </div>
    <div class="mp-bar" @pointerdown.prevent="onProgressDown">
      <span class="mp-buffered" :style="{ width: buffered + '%' }" />
      <span class="mp-played" :style="{ width: played + '%' }" />
      <span class="mp-thumb" :style="{ left: played + '%' }" />
    </div>
    <div class="mp-row">
      <span>{{ formatTime(current) }} / {{ formatTime(duration) }}</span>
      <span v-if="speech" class="mp-tag">朗读</span>
      <span class="mp-spacer" />
      <div class="mp-rate">
        <button type="button" @click="menu = !menu">{{ rate }}x</button>
        <div v-if="menu" class="mp-menu">
          <button v-for="item in RATES" :key="item" type="button" :class="{ on: item === rate }" @click="setRate(item)">{{ item }}x</button>
        </div>
      </div>
      <button type="button" @click="setVolume(muted ? 1 : 0)">{{ muted || volume === 0 ? '静音' : '音量' }}</button>
      <input class="mp-volume" type="range" min="0" max="1" step="0.05" :value="muted ? 0 : volume" :style="{ '--mp-level': `${(muted ? 0 : volume) * 100}%` }" aria-label="音量" @input="setVolume(Number(($event.target as HTMLInputElement).value))" />
    </div>
    <ol v-if="list.length > 1" class="mp-list">
      <li v-for="(item, itemIndex) in list" :key="item.id">
        <button type="button" :class="{ on: itemIndex === index }" @click="select(itemIndex, true)">
          <span>{{ itemIndex + 1 }}</span>
          <span>{{ item.title }}</span>
          <em v-if="itemIndex === index && playing">正在播放</em>
        </button>
      </li>
    </ol>
    <p v-if="track?.text" class="mp-text">{{ track.text }}</p>
  </section>
</template>

<style scoped>
.mp-audio { padding: 22px; border-radius: 16px; background: #fff; color: #222; box-shadow: 0 8px 28px rgba(0, 0, 0, 0.04); }
.mp-head, .mp-transport, .mp-row { display: flex; align-items: center; gap: 12px; }
.mp-cover { display: grid; width: 72px; height: 72px; flex: none; place-items: center; border-radius: 12px; background: var(--mp-accent) center / cover; color: #fff; font-size: 24px; font-weight: 700; }
.mp-meta { min-width: 0; }
.mp-meta p { margin: 0; color: #888; font-size: 13px; }
.mp-meta h2 { margin: 4px 0 0; font-size: 22px; }
.mp-transport { justify-content: center; margin: 18px 0 12px; }
.mp-transport button, .mp-row button { border: 0; background: transparent; color: #333; cursor: pointer; }
.mp-transport button:disabled { color: #ccc; cursor: default; }
.mp-play { min-width: 72px; height: 40px; border-radius: 999px; background: var(--mp-accent) !important; color: #fff !important; font-weight: 700; }
.mp-bar { position: relative; height: 6px; border-radius: 999px; background: #f0f0f0; cursor: pointer; }
.mp-buffered, .mp-played { position: absolute; left: 0; top: 0; height: 100%; border-radius: inherit; }
.mp-buffered { background: #f3d2b8; }
.mp-played { background: var(--mp-accent); }
.mp-thumb { position: absolute; top: 50%; width: 14px; height: 14px; border-radius: 50%; background: var(--mp-accent); transform: translate(-50%, -50%); pointer-events: none; }
.mp-row { margin-top: 8px; color: #666; font-size: 13px; }
.mp-spacer { flex: 1; }
.mp-tag { color: var(--mp-accent); }
.mp-rate { position: relative; }
.mp-menu { position: absolute; right: 0; bottom: 28px; z-index: 2; display: grid; min-width: 72px; padding: 6px; border-radius: 10px; background: #fff; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.08); }
.mp-menu button { border: 0; background: transparent; cursor: pointer; }
.mp-menu button.on { color: var(--mp-accent); }
.mp-volume { width: 84px; height: 4px; margin: 0; accent-color: var(--mp-accent); appearance: none; border: 0; border-radius: 999px; background: linear-gradient(to right, var(--mp-accent) var(--mp-level, 100%), #eee var(--mp-level, 100%)); cursor: pointer; }
.mp-volume::-webkit-slider-runnable-track { height: 4px; background: transparent; border: 0; }
.mp-volume::-webkit-slider-thumb { appearance: none; width: 12px; height: 12px; margin-top: -4px; border: 0; border-radius: 50%; background: var(--mp-accent); }
.mp-volume::-moz-range-track { height: 4px; background: transparent; border: 0; }
.mp-volume::-moz-range-progress { height: 4px; background: var(--mp-accent); border: 0; }
.mp-volume::-moz-range-thumb { width: 12px; height: 12px; border: 0; border-radius: 50%; background: var(--mp-accent); }
.mp-list { display: grid; gap: 6px; margin: 18px 0 0; padding: 0; list-style: none; }
.mp-list button { display: flex; gap: 10px; align-items: center; width: 100%; padding: 10px 12px; border: 0; border-radius: 10px; background: #f7f7f7; color: #333; text-align: left; cursor: pointer; }
.mp-list button.on { background: #fff4ec; color: var(--mp-accent); }
.mp-list em { margin-left: auto; font-style: normal; font-size: 12px; }
.mp-text { margin: 16px 0 0; color: #444; line-height: 1.8; white-space: pre-wrap; }
</style>
