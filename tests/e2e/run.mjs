// The browser test of the main story (SPEC section 8). It starts the app on a free port with a
// throwaway database, drives it with Playwright, and exits non-zero on any failure. Nothing it
// makes outlives it. On localhost there is no password page.
import { spawn, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const freePort = () =>
  new Promise((resolve, reject) => {
    const s = createServer()
    s.once('error', reject)
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address()
      s.close(() => resolve(port))
    })
  })

const dir = mkdtempSync(join(tmpdir(), 'scuttlebutt-e2e-'))
let server = null
let browser = null
let currentPage = null

async function cleanup() {
  try {
    await browser?.close()
  } catch {}
  if (server?.pid) {
    try {
      process.kill(-server.pid, 'SIGTERM')
    } catch {}
  }
  await new Promise((r) => setTimeout(r, 500))
  rmSync(dir, { recursive: true, force: true })
}

// Keep in step with CONFIG.drawing.comfortablePxPerSquare (the browser test reads it from the source).
const COMFORTABLE_PX = Number(/comfortablePxPerSquare: (\d+)/.exec(readFileSync(new URL('../../src/shared/config.ts', import.meta.url), 'utf8'))[1])
const steps = []
async function step(name, fn) {
  process.stdout.write(`- ${name} ... `)
  try {
    await fn()
    steps.push([name, true])
    console.log('ok')
  } catch (e) {
    steps.push([name, false])
    await currentPage?.screenshot({ path: join(dir, 'failed.png') }).catch(() => {})
    console.log('FAILED')
    throw e
  }
}
const check = (cond, message) => {
  if (!cond) throw new Error(message)
}

async function main() {
  const migrate = spawnSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'APP_DB', '--local', '--persist-to', dir], { encoding: 'utf8' })
  if (migrate.status !== 0) throw new Error('Could not apply the migrations:\n' + migrate.stdout + migrate.stderr)

  const port = await freePort()
  server = spawn('npx', ['vite', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    env: { ...process.env, SCUTTLEBUTT_PERSIST: dir },
    stdio: 'ignore',
    detached: true,
  })
  const base = `http://localhost:${port}`
  const started = Date.now()
  for (;;) {
    try {
      const r = await fetch(`${base}/api/projects`)
      if (r.ok) break
    } catch {}
    check(Date.now() - started < 90_000, 'The app did not start in time')
    await new Promise((r) => setTimeout(r, 500))
  }

  browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
  currentPage = page
  page.setDefaultTimeout(15_000)
  const problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  const id = (cid) => page.locator(`[data-control-id="${cid}"]`)

  // ---- helpers -------------------------------------------------------------------------------
  const reading = async (partId) => (await id(`test.reading.${partId}`).textContent().catch(() => null)) ?? ''
  const litres = async (partId) => {
    const m = (await reading(partId)).match(/([\d.]+) L\b/)
    return m ? Number(m[1]) : NaN
  }
  const flowOf = async (partId) => {
    const m = (await reading(partId)).match(/([\d.]+) L\/min/)
    return m ? Number(m[1]) : 0
  }
  const finding = (code) => id(`test.finding.${code}`)
  const hasFinding = async (code, text) => {
    const all = await finding(code).allTextContents()
    return text ? all.some((t) => t.includes(text)) : all.length > 0
  }
  const seconds = async () => Number(await id('test.clock').getAttribute('data-seconds'))
  const goTo = async (tab) => {
    await id(`project.tab.${tab}`).click()
    await (tab === 'test' ? id('test.clock') : id('setup.undo')).waitFor()
  }
  const settle = (ms = 700) => page.waitForTimeout(ms)
  const click = async (partId) => {
    await id(`diagram.part.${partId}`).click()
    await settle(150)
  }
  const warningsOnDrawing = () => page.locator('.dg-hl-warning').count()
  const setRange = (value) =>
    id('test.scrubber').evaluate((el, v) => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      set.call(el, String(v))
      el.dispatchEvent(new Event('input', { bubbles: true }))
    }, value)
  const waitUntil = async (what, fn, ms = 30_000) => {
    const t0 = Date.now()
    while (Date.now() - t0 < ms) {
      if (await fn()) return
      await page.waitForTimeout(200)
    }
    throw new Error(`Timed out waiting for ${what}`)
  }

  // ---- 1 -------------------------------------------------------------------------------------
  await step('1. Open the sample from the projects list', async () => {
    await page.goto(base)
    await page.locator('[data-control-id^="projects.open."]', { hasText: 'House with tank and pump' }).click()
    await id('project.tab.test').waitFor()
  })

  // ---- 2 -------------------------------------------------------------------------------------
  await step('2. Test: mains on, the main tank filling, the kitchen tap gives flow', async () => {
    await goTo('test')
    await waitUntil('the tank to be filling', () => hasFinding('tank-filling', 'Main tank is filling'))
    check(!(await reading('mains')).includes('outage'), 'The mains should be on')
    const before = await litres('tank')
    await settle(2500)
    check((await litres('tank')) > before, 'The main tank should be filling')
    await click('tap-kitchen')
    await settle(500)
    check((await flowOf('tap-kitchen')) > 1, `The kitchen tap should run (reads: ${await reading('tap-kitchen')})`)
    check(!(await hasFinding('outlet-no-water')), 'No tap should be said to lack water')
    await page.screenshot({ path: join(dir, 'step2.png') })
  })

  // ---- 3 -------------------------------------------------------------------------------------
  await step('3. Mains off: no water at the tap, and it is said. Pump on: it runs, nothing goes back', async () => {
    await click('mains')
    await waitUntil('the tap to lose its water', () => hasFinding('outlet-no-water', 'Kitchen cold tap has no water'))
    check((await reading('mains')).includes('outage'), 'The mains should say outage')
    await click('pump')
    await waitUntil('the tap to run again', async () => (await flowOf('tap-kitchen')) > 1)
    check(!(await hasFinding('mains-backflow')), 'Nothing should go back into the mains')
    check(!(await hasFinding('pump-recirculating')), 'The pump should not send water round into the tank')
    check((await warningsOnDrawing()) === 0, 'The drawing should show no warnings')
    await page.screenshot({ path: join(dir, 'step3.png') })
  })

  // ---- 4 -------------------------------------------------------------------------------------
  const deleteInSetup = async (partId) => {
    await goTo('setup')
    await id(`diagram.part.${partId}`).click()
    await id('setup.delete').click()
    await settle(300)
  }
  const mainsOffPumpOn = async () => {
    await goTo('test')
    await click('mains')
    await click('pump')
    await settle(800)
  }
  await step('4a. Delete the bypass check valve: water going round into the tank is called out', async () => {
    await deleteInSetup('c-bypass')
    await mainsOffPumpOn()
    await waitUntil('the recirculation warning', () => hasFinding('pump-recirculating', 'round into Main tank'))
    check((await warningsOnDrawing()) > 0, 'The warning should be drawn')
    check(!(await hasFinding('mains-backflow')), 'With the mains check valve in, nothing goes back into the mains')
    await finding('pump-recirculating').first().hover()
    await settle(200)
    check((await page.locator('.dg-hl-focus').count()) > 0, 'Hovering a finding should highlight its parts')
    await page.screenshot({ path: join(dir, 'step4a.png') })
  })
  await step('4b. Delete the mains check valve as well: water going back into the mains is called out', async () => {
    await deleteInSetup('c-mains')
    await mainsOffPumpOn()
    await waitUntil('the backflow warning', () => hasFinding('mains-backflow', 'going back into the mains'))
    await page.screenshot({ path: join(dir, 'step4b.png') })
  })

  // ---- 5 -------------------------------------------------------------------------------------
  await step('5. Undo both. Garden tap with the mains off: the tank falls (600x). Transfer valve: the lower tank fills', async () => {
    await goTo('setup')
    await id('setup.undo').click()
    await id('setup.undo').click()
    await settle(300)
    await goTo('test')
    // Undo brings back the very same drawing, so its earlier run is still there: start it again.
    await id('test.reset').click()
    await settle(200)
    await click('mains')
    check((await reading('mains')).includes('outage'), 'The mains should be off')
    // Coming back to the tab leaves the run paused.
    check(((await id('test.play').textContent()) ?? '').trim() === 'Play', 'The run should be paused on coming back')
    await id('test.play').click()
    await click('garden')
    const start = await litres('tank')
    check(start > 0, 'The tank should have water')
    await id('test.speed.600').click()
    await waitUntil('the main tank to fall', async () => (await litres('tank')) < start - 20)
    check(await hasFinding('tank-draining', 'Main tank is emptying'), 'The tank should be said to be emptying')
    await click('v-transfer')
    const low = await litres('tank-low')
    await waitUntil('the lower tank to fill', async () => (await litres('tank-low')) > low + 20)
    await page.screenshot({ path: join(dir, 'step5.png') })
  })

  // ---- 6 -------------------------------------------------------------------------------------
  await step('6. Scrub back, continue from there: time moves on from that moment', async () => {
    await id('test.speed.1').click()
    await id('test.play').click() // pause
    const end = await seconds()
    check(end > 100, 'There should be some history')
    const marksBefore = await page.locator('[data-control-id^="test.mark."]').count()
    check(marksBefore >= 3, `The timeline should mark what was changed (found ${marksBefore})`)
    check((await page.locator('[data-control-id^="test.mark."]').first().getAttribute('data-label')) === 'Mains off', 'The first mark should be "Mains off"')
    await setRange(end / 3)
    await settle(300)
    const back = await seconds()
    check(back < end * 0.5, `Scrubbing should show an earlier moment (${back} of ${end})`)
    check(await id('test.continue').isVisible(), '"Continue from here" should appear')
    check(await id('test.now').isVisible(), '"Back to now" should appear')
    const before = await seconds()
    const mainsText = await reading('mains')
    await click('mains')
    check((await reading('mains')) === mainsText && (await seconds()) === before, 'Switches are locked in the past')
    await id('test.now').click()
    check((await seconds()) >= end - 1, '"Back to now" should return to the present')
    await setRange(end / 3)
    await id('test.continue').click()
    const from = await seconds()
    await settle(1500)
    const after = await seconds()
    check(after > from && after < end, `Time should move on from the earlier moment (from ${from}, then ${after}, was ${end})`)
    check(!(await id('test.continue').isVisible()), 'The past buttons should go')
    await id('test.reset').click()
    await settle(200)
    check((await seconds()) < 5, 'Reset should go back to the start')
    check((await page.locator('[data-control-id^="test.mark."]').count()) === 0, 'Reset should clear the timeline')
  })

  // ---- 7 -------------------------------------------------------------------------------------
  await step('7. A blank project: drag in a mains and a tap, join them, open the tap, see flow', async () => {
    await page.goto(base)
    await id('projects.create').click()
    await id('projects.create.name').fill('E2E blank')
    await id('projects.create.from-blank').check()
    await id('projects.create.submit').click()
    await id('setup.undo').waitFor()
    const canvas = await id('diagram').boundingBox()
    const drag = async (type, fx, fy) => {
      await id(`setup.part.${type}`).scrollIntoViewIfNeeded()
      const from = await id(`setup.part.${type}`).boundingBox()
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
      await page.mouse.down()
      await page.mouse.move(canvas.x + canvas.width * fx, canvas.y + canvas.height * fy, { steps: 8 })
      await page.mouse.up()
      await settle(200)
    }
    await drag('mains', 0.3, 0.5)
    await drag('tap', 0.6, 0.5)
    const portOf = async (suffix) => {
      const ids = await page.locator('[data-control-id^="diagram.port."]').evaluateAll((els) => els.map((e) => e.getAttribute('data-control-id')))
      const found = ids.find((s) => s.endsWith(suffix))
      check(found, `No connection point ${suffix}`)
      return id(found)
    }
    await (await portOf('.out')).click()
    await (await portOf('.in')).click()
    await settle(300)
    await goTo('test')
    check((await page.locator('[data-control-id^="diagram.part."]').count()) === 2, 'The test drawing should hold the two parts')
    const partIds = await page.locator('[data-control-id^="diagram.part."]').evaluateAll((els) => els.map((e) => e.getAttribute('data-control-id').replace('diagram.part.', '')))
    let flowing = false
    for (const pid of partIds) {
      const text = await reading(pid)
      if (text.includes('kPa')) {
        await click(pid)
        await settle(500)
        if ((await flowOf(pid)) > 1) flowing = true
      }
    }
    check(flowing, 'The tap should run')
    await page.screenshot({ path: join(dir, 'step7.png') })
  })

  // ---- 8: the second sample, the house with an automatic pump -------------------------------------
  const marks = () => page.locator('[data-control-id^="test.mark."]').evaluateAll((els) => els.map((e) => ({ label: e.getAttribute('data-label'), itself: e.getAttribute('data-by-itself') === 'true', at: Number(e.getAttribute('data-seconds')) })))
  const lastMarkLabel = async () => (await marks()).at(-1)?.label ?? ''
  const reads = async (partId, text) => (await reading(partId)).includes(text)
  const openAutoSample = async () => {
    await page.goto(base)
    await page.locator('[data-control-id^="projects.open."]', { hasText: 'House with automatic pump' }).click()
    await id('project.tab.test').waitFor()
    await goTo('test')
  }

  await step('8a. Second sample, mains on: with a tap open the pump stands by and the mains feeds the house', async () => {
    await openAutoSample()
    await waitUntil('the pump to stand by', () => reads('pump', 'standing by'))
    await click('tap-kitchen')
    await settle(500)
    check((await flowOf('tap-kitchen')) > 1, `The kitchen tap should run (reads: ${await reading('tap-kitchen')})`)
    check(await reads('pump', 'standing by'), `The pump should stand by (reads: ${await reading('pump')})`)
    check(await hasFinding('autopump-standing-by', 'is standing by'), 'The strip should say the pump is standing by')
    check((await id('diagram.part.pump').count()) === 1, 'The pump with controller should be drawn')
    await page.screenshot({ path: join(dir, 'step8a.png') })
  })

  await step('8b. Taps closed, mains off: the pump still stands by. A tap opens: it starts at once. The tap closes: it stops about 10 s later', async () => {
    await click('tap-kitchen') // closed
    await click('mains')
    await settle(600)
    check((await reading('mains')).includes('outage'), 'The mains should be off')
    check(await reads('pump', 'standing by'), `The pump should still stand by with the mains off (reads: ${await reading('pump')})`)
    check(await hasFinding('autopump-standing-by', 'hold'), 'The strip should say the pipes hold their pressure')
    check(!(await hasFinding('outlet-no-water')), 'Closed taps are not short of water')
    await click('tap-kitchen') // open
    await settle(300)
    check(await reads('pump', 'running'), `The pump should have started (reads: ${await reading('pump')})`)
    check((await flowOf('tap-kitchen')) > 1, 'The tap should run on the tank')
    const started = (await marks()).find((m) => m.label === 'Pump started by itself')
    check(started?.itself === true, 'The timeline should mark the start, as done by itself')
    await page.screenshot({ path: join(dir, 'step8b-running.png') })
    await id('test.speed.10').click()
    await click('tap-kitchen') // closed
    await waitUntil('the pump to stop', () => reads('pump', 'standing by'))
    const list = await marks()
    check(list.at(-1)?.label === 'Pump stopped: no flow' && list.at(-1)?.itself === true, `The stop should be marked as done by itself (last mark: ${await lastMarkLabel()})`)
    const closed = list.filter((m) => m.label === 'Kitchen cold tap closed').at(-1)
    const took = list.at(-1).at - closed.at
    check(Math.abs(took - 10) < 0.05, `The pump should stop 10 s after the tap closed (took ${took.toFixed(2)} s)`)
    check(await hasFinding('autopump-standing-by', 'hold'), 'The house should hold the pump\'s pressure')
    await id('test.speed.1').click()
    await page.screenshot({ path: join(dir, 'step8b-stopped.png') })
  })

  const deleteIn = async (partId) => {
    await goTo('setup')
    await id(`diagram.part.${partId}`).click()
    await id('setup.delete').click()
    await settle(300)
  }
  const freshMainsOff = async () => {
    await goTo('test')
    await id('test.reset').click()
    await settle(200)
    await click('mains')
    await settle(600)
  }
  await step('8c. Both check valves deleted, mains off: the pump starts at once and water goes back into the street', async () => {
    await deleteIn('c-bypass')
    await deleteIn('c-mains')
    await freshMainsOff()
    check(await reads('pump', 'running'), `The pump should have started (reads: ${await reading('pump')})`)
    await waitUntil('the backflow warning', () => hasFinding('mains-backflow', 'going back into the mains'))
    await page.screenshot({ path: join(dir, 'step8c.png') })
  })

  await step('8d. Only the bypass check valve deleted: the pump starts and sends water round into its own tank', async () => {
    await goTo('setup')
    await id('setup.undo').click() // the mains check valve comes back
    await settle(300)
    await freshMainsOff()
    check(await reads('pump', 'running'), `The pump should have started (reads: ${await reading('pump')})`)
    await waitUntil('the recirculation warning', () => hasFinding('pump-recirculating', 'round into Main tank'))
    check(!(await hasFinding('mains-backflow')), 'With the mains check valve in, nothing goes back into the mains')
    await page.screenshot({ path: join(dir, 'step8d.png') })
  })

  await step('8e. The pump with controller can be switched off; with no water it fails, stays failed, and Reset tries again', async () => {
    await goTo('setup')
    await id('setup.undo').click() // the bypass check valve comes back
    await settle(300)
    await id('diagram.part.pump').click()
    check((await page.locator('[data-control-id^="setup.prop."]').count()) >= 4, 'The pump with controller should have four settings')
    await page.screenshot({ path: join(dir, 'step8e-setup.png') })
    await goTo('test')
    await id('test.reset').click()
    await settle(200)
    await click('pump') // off
    check(await reads('pump', 'off'), `The pump should say it is off (reads: ${await reading('pump')})`)
    check(await hasFinding('autopump-off', 'switched off'), 'The strip should say it is switched off')
    await click('pump') // auto again
    await click('mains') // mains off
    await click('tap-kitchen') // open: the pump starts
    check(await reads('pump', 'running'), `The pump should run (reads: ${await reading('pump')})`)
    await click('tank')
    await id('test.tank.tank.menu').waitFor()
    await id('test.tank.tank.empty').click()
    await id('test.speed.10').click()
    await waitUntil('the pump to fail', () => reads('pump', 'Stopped: no water'))
    check(await reads('pump', 'Click to reset'), 'The readout should say to click to reset')
    check(await hasFinding('autopump-failed', 'It stays stopped until it is reset'), 'The strip should say it has failed')
    check(((await marks()).at(-1)?.label ?? '') === 'Pump stopped: no water', 'The failure should be marked')
    await page.screenshot({ path: join(dir, 'step8e-failed.png') })
    // Water comes back: it stays failed.
    await click('tank')
    await id('test.tank.tank.half').click()
    await settle(1500)
    check(await reads('pump', 'Stopped: no water'), `It should stay failed with water back (reads: ${await reading('pump')})`)
    // Reset: it tries again and runs.
    await click('pump')
    await settle(300)
    check(await reads('pump', 'running'), `Reset should start it (reads: ${await reading('pump')})`)
    check((await marks()).some((m) => m.label === 'Pump reset' && !m.itself), 'The reset should be marked as the person\'s')
    check(!(await hasFinding('autopump-failed')), 'The failure should be gone')
    await id('test.speed.1').click()
  })

  // ---- 9: a house outline and a toilet ----------------------------------------------------------
  await step('9. A house outline and a toilet: drop both, join the toilet to a supply, flush it, see it fill and stop', async () => {
    await page.goto(base)
    await id('projects.create').click()
    await id('projects.create.name').fill('E2E house')
    await id('projects.create.from-blank').check()
    await id('projects.create.submit').click()
    await id('setup.undo').waitFor()
    const canvas = await id('diagram').boundingBox()
    const drag = async (type, fx, fy) => {
      await id(`setup.part.${type}`).scrollIntoViewIfNeeded()
      const from = await id(`setup.part.${type}`).boundingBox()
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
      await page.mouse.down()
      await page.mouse.move(canvas.x + canvas.width * fx, canvas.y + canvas.height * fy, { steps: 8 })
      await page.mouse.up()
      await settle(200)
    }
    // The house first (it is behind everything), then a mains outside it and a toilet inside it.
    await drag('house', 0.2, 0.85)
    check((await page.locator('.dg-part-house').count()) === 1, 'The house outline should be on the drawing')
    check(((await id('setup.settings.part').textContent()) ?? '').includes('House outline'), 'The new house should be selected')
    await id('setup.part.name').fill('Cottage')
    await id('setup.part.name').press('Enter')
    await settle(200)
    check((await id(`diagram.name.${await page.locator('.dg-part-house [data-control-id^="diagram.part."]').getAttribute('data-id')}`).textContent()) === 'Cottage', 'The house name should be written on the house')
    await drag('mains', 0.08, 0.7)
    await drag('toilet', 0.5, 0.65)
    const toiletId = await page.locator('.dg-part-toilet [data-control-id^="diagram.part."]').getAttribute('data-id')
    const mainsId = await page.locator('.dg-part-mains [data-control-id^="diagram.part."]').getAttribute('data-id')
    // A click inside the outline on the toilet goes to the toilet, not the house.
    await id(`diagram.part.${toiletId}`).click()
    await settle(200)
    check(((await id('setup.settings.part').textContent()) ?? '').includes('Toilet'), 'A click on the toilet inside the house should select the toilet')
    await id(`diagram.port.${mainsId}.out`).click()
    await id(`diagram.port.${toiletId}.in`).click()
    await settle(300)
    await page.screenshot({ path: join(dir, 'step9-setup.png') })

    await goTo('test')
    check(!(await page.locator('.dg-part-house .dg-pick').count()), 'The house should not be clickable in the Test tab')
    check(!(await reading(toiletId)).includes('filling'), `The cistern should start full (reads: ${await reading(toiletId)})`)
    await click(toiletId)
    check(await reads(toiletId, 'filling'), `Flushing should start the refill (reads: ${await reading(toiletId)})`)
    check(/to go/.test(await reading(toiletId)), 'The readout should say how many litres are to go')
    const flushMarks = async () => (await marks()).filter((m) => m.label.includes('flushed')).length
    check((await flushMarks()) === 1, 'The flush should be marked once')
    await click(toiletId) // while it refills: nothing
    check((await flushMarks()) === 1, 'A click while it refills should do nothing')
    await page.screenshot({ path: join(dir, 'step9-filling.png') })
    await id('test.speed.10').click()
    await waitUntil('the cistern to fill and shut', async () => !(await reads(toiletId, 'filling')))
    check((await flushMarks()) === 1, 'Nothing more should be marked when it is full')
    await id('test.speed.1').click()
    await page.screenshot({ path: join(dir, 'step9-full.png') })
  })

  // ---- 10: a bladder tank ----------------------------------------------------------------------
  await step('10. A bladder tank: drop one, join it to a mains, see it charge', async () => {
    await page.goto(base)
    await id('projects.create').click()
    await id('projects.create.name').fill('E2E bladder')
    await id('projects.create.from-blank').check()
    await id('projects.create.submit').click()
    await id('setup.undo').waitFor()
    const canvas = await id('diagram').boundingBox()
    const drag = async (type, fx, fy) => {
      await id(`setup.part.${type}`).scrollIntoViewIfNeeded()
      const from = await id(`setup.part.${type}`).boundingBox()
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
      await page.mouse.down()
      await page.mouse.move(canvas.x + canvas.width * fx, canvas.y + canvas.height * fy, { steps: 8 })
      await page.mouse.up()
      await settle(200)
    }
    await drag('mains', 0.2, 0.6)
    await drag('bladderTank', 0.6, 0.6)
    const tankId = await page.locator('.dg-part-bladderTank [data-control-id^="diagram.part."]').getAttribute('data-id')
    const mainsId = await page.locator('.dg-part-mains [data-control-id^="diagram.part."]').getAttribute('data-id')
    check(((await id('setup.settings.part').textContent()) ?? '').includes('Bladder tank'), 'The new bladder tank should be selected')
    for (const label of ['Size', 'Air pre-charge', 'Rated pressure']) {
      check(((await id('setup.settings.part').textContent()) ?? '').includes(label), `The bladder tank settings should have "${label}"`)
    }
    await id(`diagram.port.${mainsId}.out`).click()
    await id(`diagram.port.${tankId}.port`).click()
    await settle(300)
    await page.screenshot({ path: join(dir, 'step10-setup.png') })

    await goTo('test')
    check(await reads(tankId, 'L held'), `The bladder tank should read how much water it holds (reads: ${await reading(tankId)})`)
    check(await reads(tankId, 'kPa'), `The bladder tank should read its pressure (reads: ${await reading(tankId)})`)
    const before = await page.locator('.dg-part-bladderTank .dg-clickable').count()
    check(before === 0, 'The bladder tank should not be clickable in the Test tab')
    await page.screenshot({ path: join(dir, 'step10-test.png') })
  })

  // ---- 11: a pressure reducing valve ------------------------------------------------------------
  await step('11. A pressure reducing valve: drop one, join a mains and a tap through it, see it hold the pressure', async () => {
    await page.goto(base)
    await id('projects.create').click()
    await id('projects.create.name').fill('E2E reducing valve')
    await id('projects.create.from-blank').check()
    await id('projects.create.submit').click()
    await id('setup.undo').waitFor()
    const canvas = await id('diagram').boundingBox()
    const drag = async (type, fx, fy) => {
      await id(`setup.part.${type}`).scrollIntoViewIfNeeded()
      const from = await id(`setup.part.${type}`).boundingBox()
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
      await page.mouse.down()
      await page.mouse.move(canvas.x + canvas.width * fx, canvas.y + canvas.height * fy, { steps: 8 })
      await page.mouse.up()
      await settle(200)
    }
    await drag('mains', 0.2, 0.5)
    await drag('reducingValve', 0.5, 0.5)
    await drag('tap', 0.8, 0.5)
    const valveId = await page.locator('.dg-part-reducingValve [data-control-id^="diagram.part."]').getAttribute('data-id')
    const mainsId = await page.locator('.dg-part-mains [data-control-id^="diagram.part."]').getAttribute('data-id')
    const tapId = await page.locator('.dg-part-tap [data-control-id^="diagram.part."]').getAttribute('data-id')
    await id(`diagram.part.${valveId}`).click()
    await settle(200)
    check(((await id('setup.settings.part').textContent()) ?? '').includes('Holds the pressure after it at'), 'The valve should have its setting')
    await id(`diagram.port.${mainsId}.out`).click()
    await id(`diagram.port.${valveId}.in`).click()
    await id(`diagram.port.${valveId}.out`).click()
    await id(`diagram.port.${tapId}.in`).click()
    await settle(300)
    await page.screenshot({ path: join(dir, 'step11-setup.png') })

    await goTo('test')
    await click(tapId)
    check(await reads(valveId, 'reducing'), `The valve should read that it is reducing (reads: ${await reading(valveId)})`)
    check(await reads(valveId, 'after 300 kPa'), `The pressure after the valve should be its setting (reads: ${await reading(valveId)})`)
    check((await page.locator('.dg-part-reducingValve .dg-clickable').count()) === 0, 'The valve should not be clickable in the Test tab')
    await page.screenshot({ path: join(dir, 'step11-test.png') })
  })


  // ---- layout steps: the drawing does not move, and a phone can drive the test ------------------
  const boxOf = async (pg, cid) => pg.locator(`[data-control-id="${cid}"]`).boundingBox()
  const sameBox = (a, b) => a && b && ['x', 'y', 'width', 'height'].every((k) => Math.abs(a[k] - b[k]) < 0.5)

  await step('12. Wide screen: the drawing keeps its box while findings change; panels collapse, remember and answer to the keyboard', async () => {
    await page.goto(base)
    await page.locator('[data-control-id^="projects.open."]', { hasText: 'House with tank and pump' }).click()
    await goTo('test')
    await settle(500)
    const before = await boxOf(page, 'diagram')
    const textBefore = await id('test.findings').textContent()
    const mains = await page.locator('.dg-part-mains [data-control-id^="diagram.part."]').getAttribute('data-id')
    await click(mains)
    await click(mains)
    await click(mains)
    await settle(600)
    const textAfter = await id('test.findings').textContent()
    check(textBefore !== textAfter, 'The findings should have changed when the mains was switched')
    check(sameBox(before, await boxOf(page, 'diagram')), 'The drawing moved or changed size when the findings changed')
    // The transport bar has one height all the time.
    const bar = (await boxOf(page, 'test.transport')).height
    await setRange(1)
    await settle(300)
    check(Math.abs((await boxOf(page, 'test.transport')).height - bar) < 0.5, 'The transport bar changed height')
    await id('test.now').click()
    // Collapse the findings panel with the keyboard; it keeps a badge; the choice is remembered.
    await id('test.findings.toggle').focus()
    await page.keyboard.press('Enter')
    await id('test.findings.rail').waitFor()
    check((await id('test.findings.badge.warnings').count()) === 1, 'The collapsed rail should show the warning count')
    check((await id('test.findings.toggle').getAttribute('aria-label')) === 'Show findings', 'The toggle should have a name')
    await page.reload()
    await id('test.findings.rail').waitFor()
    await id('test.findings.toggle').click()
    await id('test.findings').waitFor()
    // Escape inside the open panel shuts it.
    await id('test.findings.toggle').focus()
    await page.keyboard.press('Escape')
    await id('test.findings.rail').waitFor()
    await id('test.findings.toggle').click()
    // The help note opens on a click and closes on Escape.
    await id('test.help').click()
    check(((await id('test.help.note').textContent()) ?? '').includes('Not modelled'), 'The help note should say what is not modelled')
    await page.keyboard.press('Escape')
    check((await id('test.help.note').count()) === 0, 'Escape should close the help note')
    // Setup: tiles, the same kind of panel, help behind a control.
    await goTo('setup')
    check((await page.locator('[data-control-id^="setup.part."]').count()) > 10, 'The parts should be tiles in the panel')
    check((await id('setup.settings.toggle').getAttribute('aria-label')) === 'Hide settings', 'The settings panel should have a collapse control with a name')
    check((await id('setup.status').count()) === 0, 'No help sentence should sit permanently on the Setup tab')
    await id('setup.help').click()
    await page.keyboard.press('Escape')
    await goTo('test')
  })

  // A phone: touch is real touch (CDP), the browser is told it is a phone.
  const touch = async (cdp, type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], i) => ({ x, y, id: i })) })
  const drag1 = async (cdp, [x0, y0], [x1, y1], steps = 8) => {
    await touch(cdp, 'touchStart', [[x0, y0]])
    for (let i = 1; i <= steps; i++) await touch(cdp, 'touchMove', [[x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps]])
    await touch(cdp, 'touchEnd', [])
  }
  const mobile = async (width, height) => {
    const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 })
    await ctx.addInitScript(() => sessionStorage.setItem('scuttlebutt.splash.seen', '1'))
    const pg = await ctx.newPage()
    pg.setDefaultTimeout(15_000)
    pg.on('pageerror', (e) => problems.push(e.message))
    return { ctx, pg, cdp: await ctx.newCDPSession(pg) }
  }

  await step('13. Phone, upright: open the sample on Test, tap mains off and a tap open, findings in the sheet, pinch, pan, scrubber, tank level', async () => {
    const { ctx, pg, cdp } = await mobile(390, 844)
    try {
      currentPage = pg
      const pid = (cid) => pg.locator(`[data-control-id="${cid}"]`)
      await pg.goto(base)
      await pid('projects.table').waitFor()
      check(await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'The project list should not scroll sideways')
      for (const cid of ['projects.create']) {
        const b = await boxOf(pg, cid)
        check(b.height >= 44 && b.width >= 44, `${cid} should be a finger-sized target (${b.width}x${b.height})`)
      }
      await pg.locator('[data-control-id^="projects.open."]', { hasText: 'House with tank and pump' }).tap()
      await pid('test.clock').waitFor()
      check(pg.url().endsWith('/test'), 'A project opened on a phone should open on Test')
      await pg.waitForTimeout(600)
      check(await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.documentElement.scrollHeight <= window.innerHeight), 'The Test screen should not scroll the page')
      // Targets that meet the minimum.
      for (const cid of ['test.play', 'test.reset', 'test.speed.select', 'diagram.zoomIn', 'diagram.zoomOut', 'diagram.fit', 'test.sheet.toggle', 'test.help']) {
        const b = await boxOf(pg, cid)
        check(b.height >= 44 && b.width >= 44, `${cid} should be at least 44 px each way (${b.width}x${b.height})`)
      }
      // Text: nothing under 11 px.
      const small = await pg.evaluate(() => [...document.querySelectorAll('body *')].filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && el.getClientRects().length && parseFloat(getComputedStyle(el).fontSize) < 11).map((el) => el.tagName + ':' + el.textContent.slice(0, 20)))
      check(small.length === 0, 'Text under 11 px: ' + small.join(', '))

      const drawing = await boxOf(pg, 'diagram')
      const tapAt = async (partId, dx = 0, dy = 0) => {
        const b = await boxOf(pg, `diagram.part.${partId}`)
        await pg.touchscreen.tap(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy)
        await pg.waitForTimeout(250)
      }
      const mains = await pg.locator('.dg-part-mains [data-control-id^="diagram.part."]').getAttribute('data-id')
      const garden = await pg.locator('.dg-part-gardenTap [data-control-id^="diagram.part."]').getAttribute('data-id')
      const read = async (partId) => ((await pid(`test.reading.${partId}`).textContent().catch(() => '')) ?? '')
      // A tap a little off the middle of a small part still reaches it.
      // A big drawing opens at a readable size, from its left end, with the ground in view: not
      // as the whole drawing in the window, where nothing can be read or hit.
      const scaleOf = () => pg.evaluate(() => /scale\(([\d.]+)/.exec(document.querySelector('.dg-svg > g').getAttribute('transform'))[1] * 1)
      const opened = await scaleOf()
      check(Math.abs(opened - COMFORTABLE_PX) < 0.5, `A phone should open the sample at ${COMFORTABLE_PX} px a square (opened at ${opened})`)
      const mb = await boxOf(pg, `diagram.part.${mains}`)
      const gl = await pg.locator('.dg-ground-line').boundingBox()
      check(mb.x >= drawing.x && mb.x + mb.width <= drawing.x + drawing.width, 'The left end of the drawing should be in view when it opens')
      check(gl.y > drawing.y && gl.y < drawing.y + drawing.height, 'The ground line should be in view when it opens')
      await tapAt(mains, 5, 4)
      await pg.waitForTimeout(500)
      check((await read(mains)).includes('outage'), `The mains should be off after a tap (reads: ${await read(mains)})`)
      // The Fit button still shows the whole drawing.
      await pid('diagram.fit').tap()
      await pg.waitForTimeout(500)
      check((await scaleOf()) < opened * 0.6, 'Fit should show the whole drawing, smaller than the opening view')
      await tapAt(garden)
      await pg.waitForTimeout(1500)
      check(/[\d.]+ L\/min/.test(await read(garden)) && !/^.*: 0 L\/min/.test(await read(garden)), `The garden tap should run (reads: ${await read(garden)})`)
      const line = (await pid('test.sheet.line').textContent()) ?? ''
      check(line.length > 5 && !line.startsWith('Nothing'), `The collapsed sheet should carry the most serious finding (says: ${line})`)
      check(sameBox(drawing, await boxOf(pg, 'diagram')), 'The drawing changed size while findings changed')
      // The sheet opens over the drawing, lists findings, and a tap on one tucks it away.
      await pid('test.sheet.toggle').tap()
      await pid('test.sheet.toggle').waitFor()
      const rows = pg.locator('[data-control-id^="test.finding."]')
      await rows.first().waitFor()
      check((await rows.count()) > 0, 'The open sheet should list findings')
      const sheet = await boxOf(pg, 'test.sheet')
      const dh = await pg.evaluate(() => window.innerHeight)
      check(sheet.height > dh * 0.35 && sheet.height < dh * 0.6, `The open sheet should take about half the screen (${sheet.height} of ${dh})`)
      check(sameBox(drawing, await boxOf(pg, 'diagram')), 'Opening the sheet resized the drawing')
      check((await rows.first().boundingBox()).height >= 44, 'A finding row should be a finger-sized target')
      await rows.first().tap()
      await pg.waitForTimeout(300)
      check((await pid('test.sheet').getAttribute('data-open')) === 'false', 'Tapping a finding should close the sheet enough to see the drawing')
      // A drag up on the handle opens it too.
      const h = await boxOf(pg, 'test.sheet.toggle')
      await drag1(cdp, [h.x + h.width / 2, h.y + h.height / 2], [h.x + h.width / 2, h.y - 120])
      await pg.waitForTimeout(200)
      check((await pid('test.sheet').getAttribute('data-open')) === 'true', 'A drag up on the handle should open the sheet')
      await pg.waitForTimeout(700)
      await pid('test.sheet.toggle').tap()
      await pg.waitForTimeout(200)
      check((await pid('test.sheet').getAttribute('data-open')) === 'false', 'The handle should close the sheet again')
      // Zoom: the buttons, then a pinch about a point; neither may switch anything.
      const k0 = await scaleOf()
      await pid('diagram.zoomIn').tap()
      await pg.waitForTimeout(150)
      const k1 = await scaleOf()
      check(k1 > k0 * 1.1, 'Zoom in should zoom in')
      const cx = drawing.x + drawing.width / 2
      const cy = drawing.y + drawing.height / 2 - 60
      await touch(cdp, 'touchStart', [[cx - 30, cy], [cx + 30, cy]])
      for (let i = 1; i <= 8; i++) await touch(cdp, 'touchMove', [[cx - 30 - i * 8, cy], [cx + 30 + i * 8, cy]])
      await touch(cdp, 'touchEnd', [])
      await pg.waitForTimeout(150)
      const k2 = await scaleOf()
      check(k2 > k1 * 1.5, `A pinch outwards should zoom in (${k1} to ${k2})`)
      check((await read(mains)).includes('outage'), 'A pinch must not switch anything')
      // One finger pans the drawing and does not switch what it passes over.
      const t0 = await pg.evaluate(() => document.querySelector('.dg-svg > g').getAttribute('transform'))
      await drag1(cdp, [cx, cy], [cx - 90, cy + 40])
      const t1 = await pg.evaluate(() => document.querySelector('.dg-svg > g').getAttribute('transform'))
      check(t0 !== t1, 'One finger should pan the drawing')
      check((await read(mains)).includes('outage'), 'A pan must not count as a tap')
      // (Chromium swallows a tap that follows a scripted drag at once, so let it settle.)
      await pg.waitForTimeout(700)
      await pid('diagram.fit').tap()
      await pg.waitForTimeout(500)
      // A tank's level, by touch.
      const tank = await pg.locator('.dg-part-tank [data-control-id^="diagram.part."]').first().getAttribute('data-id')
      await tapAt(tank)
      await pid(`test.tank.${tank}.menu`).waitFor()
      const full = await boxOf(pg, `test.tank.${tank}.full`)
      check(full.height >= 44, 'The tank menu buttons should be finger-sized')
      await pid(`test.tank.${tank}.full`).tap()
      await pg.waitForTimeout(500)
      check(/100 ?%/.test(await read(tank)), `The tank should be set to full (reads: ${await read(tank)})`)
      // The scrubber: drag its thumb back.
      await pg.waitForTimeout(800)
      const sb = await boxOf(pg, 'test.scrubber')
      check(sb.height >= 44, 'The scrubber should be a finger-sized target')
      await drag1(cdp, [sb.x + sb.width - 14, sb.y + sb.height / 2], [sb.x + sb.width * 0.3, sb.y + sb.height / 2], 10)
      await pid('test.looking').waitFor()
      await pid('test.continue').tap()
      await pg.waitForTimeout(300)
      check((await pid('test.looking').count()) === 0, 'Continue from here should return to the present')
      check(sameBox(drawing, await boxOf(pg, 'diagram')), 'The drawing changed size during the test')
      await pg.screenshot({ path: join(dir, 'phone-test.png') })
      // Setup on a phone: view only, with its one sentence.
      await pid('header.menu').tap()
      await pid('header.menu.setup').tap()
      await pid('setup.readonly').waitFor()
      check((await pg.locator('[data-control-id^="setup.part."]').count()) === 0, 'No editing controls should show on a phone')
      await pid('header.menu').tap()
      check((await pid('header.logout').count()) === 1, 'Log out should be in the phone menu')
    } finally {
      await ctx.close()
      currentPage = page
    }
  })

  await step('14. Phone on its side: a side sheet from the right, and the drawing keeps its box', async () => {
    const { ctx, pg } = await mobile(844, 390)
    try {
      currentPage = pg
      const pid = (cid) => pg.locator(`[data-control-id="${cid}"]`)
      await pg.goto(base)
      await pg.locator('[data-control-id^="projects.open."]', { hasText: 'House with tank and pump' }).tap()
      await pid('test.clock').waitFor()
      check((await pg.locator('.test-sheet.is-side').count()) === 1, 'On its side the findings should be a side sheet')
      await pg.waitForTimeout(500)
      const drawing = await boxOf(pg, 'diagram')
      await pid('test.sheet.toggle').tap()
      await pg.locator('[data-control-id^="test.finding."]').first().waitFor()
      const s = await boxOf(pg, 'test.sheet')
      check(s.x + s.width >= 843 && s.width > 200, 'The side sheet should come in from the right')
      check(sameBox(drawing, await boxOf(pg, 'diagram')), 'The side sheet resized the drawing')
      await pg.screenshot({ path: join(dir, 'phone-landscape.png') })
      check(await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'No sideways scrolling in landscape')
    } finally {
      await ctx.close()
      currentPage = page
    }
  })

  await step('15. A whole house (43 parts): at 390x844, 844x390 and 1280x720 no two texts overlap, at any zoom, and it opens readable on a phone', async () => {
    // The drawing is made up for the test: tests/fixtures/dense-house.json.
    const doc = JSON.parse(readFileSync(new URL('../fixtures/dense-house.json', import.meta.url), 'utf8'))
    const made = await (await fetch(`${base}/api/projects`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Dense test house' }) })).json()
    const saved = await fetch(`${base}/api/projects/${made.project.id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ version: made.project.version, doc }) })
    check(saved.ok, 'The dense drawing should save: ' + (await saved.text()))
    const url = `${base}/project/${made.project.id}/test`
    // Every visible text on the drawing, as a box on the screen; the text of the drawing only.
    const texts = (pg) =>
      pg.evaluate(() => {
        const area = document.querySelector('[data-control-id="diagram"]').getBoundingClientRect()
        return [...document.querySelectorAll('.dg-svg text')]
          .map((el) => ({ cls: el.getAttribute('class'), text: el.textContent, r: el.getBoundingClientRect() }))
          .filter((t) => t.r.width > 0 && t.r.right > area.left && t.r.left < area.right && t.r.bottom > area.top && t.r.top < area.bottom)
          .map((t) => ({ cls: t.cls, text: t.text, x0: t.r.left, y0: t.r.top, x1: t.r.right, y1: t.r.bottom }))
      })
    const noOverlap = async (pg, what) => {
      const all = await texts(pg)
      for (let i = 0; i < all.length; i++)
        for (let j = i + 1; j < all.length; j++) {
          const a = all[i]
          const b = all[j]
          if (a.x0 < b.x1 - 0.5 && b.x0 < a.x1 - 0.5 && a.y0 < b.y1 - 0.5 && b.y0 < a.y1 - 0.5) throw new Error(`${what}: "${a.text}" and "${b.text}" overlap`)
        }
      return all.length
    }
    const scaleOf = (pg) => pg.evaluate(() => /scale\(([\d.]+)/.exec(document.querySelector('.dg-svg > g').getAttribute('transform'))[1] * 1)
    const sweep = async (pg, tap, label) => {
      const pid = (cid) => pg.locator(`[data-control-id="${cid}"]`)
      await pid('test.clock').waitFor()
      await pg.waitForTimeout(700)
      let seen = await noOverlap(pg, `${label}, as opened`)
      check(seen > 0, `${label}: some text should show`)
      await tap(pid('diagram.fit'))
      await pg.waitForTimeout(500)
      const whole = await noOverlap(pg, `${label}, whole drawing`)
      let shown = whole
      for (let i = 0; i < 12; i++) {
        await tap(pid('diagram.zoomIn'))
        await pg.waitForTimeout(250)
        const n = await noOverlap(pg, `${label}, zoom step ${i + 1}`)
        check(n > 0, `${label}: text should show at zoom step ${i + 1}`)
        shown = Math.max(shown, n)
      }
      // Zoomed in far enough, everything comes back: every name, in one place.
      const names = await pg.locator('.dg-svg text.dg-name').count()
      check(names >= 1, `${label}: names should show when zoomed in`)
      await tap(pid('diagram.fit'))
      await pg.waitForTimeout(500)
      return { whole, shown }
    }

    // A phone, upright.
    {
      const { ctx, pg } = await mobile(390, 844)
      try {
        currentPage = pg
        await pg.goto(url)
        await pg.locator('[data-control-id="test.clock"]').waitFor()
        await pg.waitForTimeout(700)
        const opened = await scaleOf(pg)
        check(Math.abs(opened - COMFORTABLE_PX) < 0.5, `The dense drawing should open at ${COMFORTABLE_PX} px a square on a phone (opened at ${opened})`)
        const ground = await pg.locator('.dg-ground-line').boundingBox()
        const area = await boxOf(pg, 'diagram')
        check(ground.y > area.y && ground.y < area.y + area.height, 'The ground should be in view on opening')
        // At the opening scale every name shows, because that is how the scale was chosen.
        const shownNames = await pg.locator('.dg-svg text.dg-name:not(.dg-house-name)').count()
        check(shownNames >= 4, `Names should show at the opening scale (${shownNames})`)
        await pg.screenshot({ path: join(dir, 'dense-phone-open.png') })
        await sweep(pg, (l) => l.tap(), '390x844')
        await pg.screenshot({ path: join(dir, 'dense-phone-whole.png') })
      } finally {
        await ctx.close()
        currentPage = page
      }
    }
    // A phone on its side.
    {
      const { ctx, pg } = await mobile(844, 390)
      try {
        currentPage = pg
        await pg.goto(url)
        await sweep(pg, (l) => l.tap(), '844x390')
        await pg.screenshot({ path: join(dir, 'dense-landscape.png') })
      } finally {
        await ctx.close()
        currentPage = page
      }
    }
    // A laptop, with the findings panel open.
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } })
      const pg = await ctx.newPage()
      pg.setDefaultTimeout(15_000)
      pg.on('pageerror', (e) => problems.push(e.message))
      try {
        currentPage = pg
        await pg.goto(url)
        const r = await sweep(pg, (l) => l.click(), '1280x720')
        check(r.shown >= r.whole, 'Zooming in should not show less text than the whole drawing')
        // A tapped part is always named, even where the plan has no room for its name.
        await pg.locator('[data-control-id="diagram.fit"]').click()
        await pg.waitForTimeout(500)
        const target = doc.parts.find((p) => p.id === 'a3')
        await pg.locator(`[data-control-id="diagram.part.${target.id}"]`).click()
        await pg.waitForTimeout(400)
        const backed = await pg.locator('.dg-svg text.dg-name', { hasText: target.name }).count()
        check(backed === 1, 'A clicked part should have its name written')
        await pg.screenshot({ path: join(dir, 'dense-laptop.png') })
        await noOverlap(pg, '1280x720 with a part picked')
      } finally {
        await ctx.close()
        currentPage = page
      }
    }
    await fetch(`${base}/api/projects/${made.project.id}`, { method: 'DELETE' })
  })

  check(problems.length === 0, 'The page raised errors: ' + problems.join(' | '))
  if (process.env.E2E_SHOTS) console.log(`(screenshots kept: ${dir})`)
}

let failed = false
try {
  await main()
} catch (e) {
  failed = true
  console.error('\nThe browser test failed:', e.message)
}
if (!process.env.E2E_SHOTS) await cleanup()
else try { await browser?.close() } catch {}
if (process.env.E2E_SHOTS && server?.pid) try { process.kill(-server.pid, 'SIGTERM') } catch {}
console.log(failed ? '\nFAILED' : `\nAll ${steps.length} steps passed.`)
process.exit(failed ? 1 : 0)
