import type { InstallMethod } from '../types'
import { rmSync } from 'node:fs'
import { TOOL_BIN_PATHS } from '../constants'
import { run } from './run'

/** Uninstall a tool by its install method. Throws on failure. */
export function uninstallTool(tool: string, method: InstallMethod): void {
  switch (method) {
    case 'brew':
      run('brew', ['uninstall', tool])
      return
    case 'cargo':
      run('cargo', ['uninstall', tool])
      return
    case 'npm-global':
      run('npm', ['rm', '-g', tool])
      return
    case 'bun-global':
      run('bun', ['rm', '-g', tool])
      return
    case 'binary': {
      const binPath = TOOL_BIN_PATHS[tool]
      if (!binPath)
        throw new Error(`No binary path configured for tool: ${tool}`)
      rmSync(binPath, { force: false })
      return
    }
    case 'node-bundled':
      run('corepack', ['disable'], { allowFail: true })
      return
    case 'nvm':
      throw new Error(`nvm uninstall not supported via uninstallTool; use nvm migration cleanup instead`)
  }
}
