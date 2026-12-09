import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'

function injectCss(): Plugin {
  return {
    name: 'inject-css',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const entry = Object.values(bundle).find((item) => item.type === 'chunk' && item.isEntry)
      const cssFiles = Object.keys(bundle).filter((name) => name.endsWith('.css'))
      if (!entry || entry.type !== 'chunk' || cssFiles.length === 0) return
      const css = cssFiles.map((name) => {
        const file = bundle[name]
        delete bundle[name]
        if (!file || file.type !== 'asset') return ''
        return typeof file.source === 'string' ? file.source : new TextDecoder().decode(file.source)
      }).join('\n')
      entry.code = `if (typeof document !== 'undefined') { const style = document.createElement('style'); style.textContent = ${JSON.stringify(css)}; document.head.appendChild(style); }\n${entry.code}`
    }
  }
}

export default defineConfig({
  plugins: [vue(), injectCss()],
  build: {
    lib: {
      entry: 'src/index.ts',
      formats: ['es'],
      fileName: 'index'
    },
    rollupOptions: {
      external: ['vue']
    },
    cssCodeSplit: false,
    emptyOutDir: true
  }
})
