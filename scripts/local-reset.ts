#!/usr/bin/env bun

import process from 'node:process'

import { resetLocalTestEnvironment, snapshotLocalTestEnvironment } from '../src/lib/local-reset'

const snapshotOnly = process.argv.includes('--snapshot-only')
const confirmed = process.argv.includes('--yes')

if (!snapshotOnly && !confirmed) {
  console.error('拒绝清理：需要 --yes；仅生成快照请用 --snapshot-only。')
  process.exitCode = 2
}
else {
  const snapshot = snapshotLocalTestEnvironment()
  console.log(`全局包快照已生成：${snapshot.directory}`)
  if (snapshotOnly) {
    console.log('本次未删除任何内容。')
  }
  else {
    const result = resetLocalTestEnvironment(snapshot)
    console.log(`本机测试环境已清空：删除 ${String(result.deleted.length)} 项，归档 ${String(result.archived.length)} 项，修改 shell 配置 ${String(result.changedShellFiles.length)} 个。`)
    console.log(`恢复清单：${result.snapshotDirectory}/restore-globals.sh`)
    console.log('当前终端仍保留旧 PATH；请重开终端后再测。')
  }
}
