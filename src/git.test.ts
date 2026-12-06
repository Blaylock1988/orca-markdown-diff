/// <reference types="node" />
import { assert, test } from 'orca/testing'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseNameStatus, resolveBase } from './git.ts'

test('a fork branch made from upstream compares with upstream, not a stale origin', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mdiff-base-'))
  const run = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'pipe', encoding: 'utf8' }).trim()
  try {
    run('init', '-q', '-b', 'master')
    run('config', 'user.email', 'test@example.com')
    run('config', 'user.name', 'Test')
    const commit = (name: string) => {
      writeFileSync(join(dir, `${name}.md`), name)
      run('add', '.')
      run('commit', '-q', '-m', name)
      return run('rev-parse', 'HEAD')
    }
    const old = commit('one')
    const newer = commit('two')
    run('update-ref', 'refs/remotes/origin/master', old) // the fork's own copy, behind
    run('update-ref', 'refs/remotes/upstream/master', newer)
    run('checkout', '-q', '-b', 'docs/cards')
    commit('three')
    run('branch', '-q', '-D', 'master')

    const base = await resolveBase(dir, 'docs/cards')
    assert.equal(base.ref, 'upstream/master')
    assert.equal(base.mergeBase, newer)
    assert.equal(base.ahead, 1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('parses renames and odd file names from git -z output', () => {
  const files = parseNameStatus('R087\0old name.md\0new name.md\0M\0dir/ä.md\0D\0gone.md\0')
  assert.deepEqual(files, [
    { path: 'new name.md', oldPath: 'old name.md', status: 'renamed' },
    { path: 'dir/ä.md', oldPath: null, status: 'modified' },
    { path: 'gone.md', oldPath: null, status: 'deleted' }
  ])
})
