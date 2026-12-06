/// <reference types="node" />
// Runs the worker against a real temporary git repository, with a stand-in Orca host.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as main from './worker.ts'

function makeRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'mdiff-'))
  const run = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' })
  run('init', '-q', '-b', 'main')
  run('config', 'user.email', 'test@example.com')
  run('config', 'user.name', 'Test')
  run('config', 'core.autocrlf', 'false')
  mkdirSync(join(dir, 'docs'))
  writeFileSync(join(dir, 'docs', 'Tags.md'), '# Tags\n\n|Tag:|Value|\n|:--|:--|\n|Description:|nan|\n')
  writeFileSync(join(dir, 'Gone.md'), 'Old page.\n')
  writeFileSync(join(dir, 'code.cs'), 'class A {}\n')
  run('add', '.')
  run('commit', '-q', '-m', 'base')
  run('checkout', '-q', '-b', 'docs/feature')
  writeFileSync(join(dir, 'docs', 'Tags.md'), '# Tags\n\n|Tag:|Value|\n|:--|:--|\n|Description:|An event tag.|\n')
  run('rm', '-q', 'Gone.md')
  run('commit', '-q', '-am', 'docs')
  writeFileSync(join(dir, 'New.md'), 'Brand **new** page.\n') // untracked
  writeFileSync(join(dir, 'code.cs'), 'class B {}\n') // not Markdown
  return dir
}

function hostFor(dir: string) {
  return mockHost({
    capabilities: ['workspace:read', 'storage:own'],
    results: {
      'workspace.readContext': { workspaceId: 'ws1', branch: 'docs/feature', displayName: 'feature', terminals: [] },
      'workspace.list': {
        workspaces: [{ id: 'ws1', kind: 'worktree', name: 'feature', path: dir, branch: 'refs/heads/docs/feature', hostId: 'local' }],
        truncated: false
      }
    }
  })
}

test('lists committed, deleted and untracked Markdown changes against main', async () => {
  const dir = makeRepo()
  try {
    const worker = await mountWorker(main, { host: hostFor(dir) })
    const result = await worker.request('mdiff.files')
    assert.equal(result.error, undefined)
    assert.equal(result.base?.ref, 'main')
    assert.equal(result.base?.ahead, 1)
    assert.deepEqual(
      result.files.map((f) => [f.path, f.status]),
      [['docs/Tags.md', 'modified'], ['Gone.md', 'deleted'], ['New.md', 'added']]
    )

    const tags = await worker.request('mdiff.file', { path: 'docs/Tags.md' })
    const changed = tags.segments.filter((s) => s.status === 'changed').map((s) => s.html).join('')
    assert.match(changed, /<del class="mdd-del">nan<\/del><ins class="mdd-ins">An event tag\.<\/ins>/)

    const added = await worker.request('mdiff.file', { path: 'New.md' })
    assert.match(added.segments[0].html, /mdd-added/)
    assert.deepEqual(worker.refusals, [])
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('says so when no workspace is focused', async () => {
  const host = mockHost({
    capabilities: ['workspace:read', 'storage:own'],
    results: { 'workspace.readContext': null, 'workspace.list': { workspaces: [], truncated: false } }
  })
  const worker = await mountWorker(main, { host })
  const result = await worker.request('mdiff.files')
  assert.equal(result.workspace, null)
  assert.match(result.error ?? '', /Open a workspace/)
  await worker.deactivate()
})
