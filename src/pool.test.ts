import { assert, test } from 'orca/testing'
import { mapLimit } from './pool.ts'

test('mapLimit never runs more than the limit at once and keeps the order', async () => {
  let running = 0
  let peak = 0
  const results = await mapLimit([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 3, async (n) => {
    running++
    peak = Math.max(peak, running)
    await new Promise((resolve) => setTimeout(resolve, 5))
    running--
    return n * 2
  })
  assert.deepEqual(results, [2, 4, 6, 8, 10, 12, 14, 16, 18, 20])
  assert.equal(peak, 3)
  assert.deepEqual(await mapLimit([], 8, async (n) => n), [])
})
