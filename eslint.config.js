import antfu from '@zz-yp/nlab_eslint_config'

export default antfu({
  formatters: true,
  ignores: [
    'dist/**',
    'dist-pub/**',
    'node_modules/**',
    '.opencode/**',
    '.trellis/**',
    '.codex/**',
    '.codegraph/**',
    '*.md'
  ],
  zzConfig: true
}, {
  files: [
    'src/lib/{detect,failure,install,nvm,shell}.ts'
  ],
  name: 'nlab/legacy-cli-baseline',
  rules: {
    'complexity': 'off',
    'nlab/nested_complexity': 'off',
    'no-restricted-syntax': 'off'
  }
})
