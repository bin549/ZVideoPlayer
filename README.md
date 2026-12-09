# @work/media-player

Vue 3 播放插件。画面和交互合了 stem 课时播放器、sea-video 播放器里已经在用的能力：进度拖动、缓冲、音量、0.25–3 倍速、全屏、剧场模式、进度记忆，以及空格 / K、方向键、J / L、F、M、数字键。

不依赖 Element Plus、Nuxt 或图标库。改这个目录后，引用它的项目重新安装或重启开发服务即可。

```json
{
  "dependencies": {
    "@work/media-player": "file:../../../../plugins/media-player"
  }
}
```

Vite 需要让这个包走源码编译，不要打进预构建：

```ts
optimizeDeps: { exclude: ['@work/media-player'] }
```

```vue
<script setup lang="ts">
import { AudioPlayer, VideoPlayer } from '@work/media-player'
</script>

<template>
  <VideoPlayer src="/lesson.mp4" progress-key="lesson-1" />
  <AudioPlayer v-model="index" :tracks="tracks" />
</template>
```

`AudioPlayer` 的 `tracks` 为 `{ id, src, title, subtitle, text, cover }`。没有 `src`、或音频加载失败时，用 `text` 做中文朗读。
# ZVideoPlayer
