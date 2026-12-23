import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { renderNavbar } from '../../../navbar/render.mjs'

export default defineConfig(({ mode }) => {
  const projectLab = mode === 'project-lab'

  return {
    base: './',
    plugins: [
      vue(),
      projectLab && {
        name: 'project-lab-page',
        generateBundle() {
          this.emitFile({ type: 'asset', fileName: 'project-lab.css', source: readFileSync(new URL('project-lab.css', import.meta.url)) })
        },
        transformIndexHtml: {
          order: 'post',
          handler(html) {
            const page = html
              .replace('  </head>', '    <link rel="stylesheet" href="./project-lab.css">\n  </head>')
              .replace('<body>', '<body class="project-lab-page">\n    <header data-site-navbar></header>\n')
            return renderNavbar(page, 'experiments/design-studio/index.html')
          },
        },
      },
    ],
    build: {
      license: { fileName: 'licenses/dependencies.md' },
      ...(projectLab ? { outDir: '.pages-build', emptyOutDir: true } : {}),
    },
  }
})
