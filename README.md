# @work/media-player

Vue 3 视频、音频播放组件。改这个目录后，引用它的项目重启开发服务即可。

![播放画面](docs/preview.jpg)

## 接入

```json
{
  "dependencies": {
    "@work/media-player": "file:../../../../plugins/media-player"
  }
}
```

路径按项目到 `/Users/Shared/1_work/plugins/media-player` 的相对位置改。Vite 要排除预构建，并允许读取插件目录（`allow` 会替换默认范围，所以应用根目录也要写上）：

```ts
optimizeDeps: { exclude: ['@work/media-player'] },
server: {
  fs: {
    allow: [appRoot, '/Users/Shared/1_work/plugins/media-player']
  }
}
```

```vue
<script setup lang="ts">
import { AudioPlayer, VideoPlayer } from '@work/media-player'
</script>

<template>
  <VideoPlayer
    src="/lesson.mp4"
    progress-key="lesson-1"
    accent="#ff6b00"
    :show-theater="false"
  />
  <AudioPlayer v-model="index" :tracks="tracks" progress-key="course-1" accent="#ff6b00" />
</template>
```

## 参数

`VideoPlayer`：`src`、`poster`、`progress-key`（本地记住进度）、`accent`（进度条和音量，默认 `#ff6b00`）、`show-theater`（默认 `true`，为 `false` 时隐藏剧场按钮，T 键也不生效）、`show-info`、`autoplay`。

`AudioPlayer`：`v-model` 是当前曲目下标。`tracks` 为 `{ id, src, title, subtitle, text, cover }`。没有 `src` 或音频加载失败时，用 `text` 做中文朗读。`accent` 同样默认 `#ff6b00`。

## 快捷键

鼠标悬停、焦点在播放器上，或处于全屏时生效。

| 按键 | 作用 |
| --- | --- |
| 空格 / K | 播放、暂停 |
| ← / → | 后退 / 前进 5 秒 |
| J / L | 后退 / 前进 10 秒 |
| 0–9 | 跳到对应百分比 |
| F | 全屏 |
| T | 剧场模式（`show-theater` 为 `false` 时无效） |
| M | 静音 |
| > / < | 加快 / 减慢倍速 |
