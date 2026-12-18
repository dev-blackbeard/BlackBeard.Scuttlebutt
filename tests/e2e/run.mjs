// The browser test of the main story (SPEC section 8). It starts the app on a free port with a
// throwaway database, drives it with Playwright, and exits non-zero on any failure. Nothing it
// makes outlives it. On localhost there is no password page.
import { spawn, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, rmSync } from 'node:fs'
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
