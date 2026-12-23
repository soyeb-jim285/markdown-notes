import { expect, test as base, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

// Every test also checks that nothing leaves the origin and that the console stays clean.
const test = base.extend<{ allowed: RegExp[] }>({
  allowed: [[], { option: true }],
  page: async ({ page, baseURL, allowed }, use) => {
    const problems: string[] = []
    const watch = (p: Page) => {
      p.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(`${m.type()}: ${m.text()}`))
      p.on('pageerror', (e) => problems.push(`page error: ${e.message}`))
      p.on('dialog', (d) => (problems.push(`dialog: ${d.message()}`), d.dismiss()))
    }
    watch(page)
    page.context().on('page', watch)
    page.context().on('request', (r) => {
      if (!r.url().startsWith(baseURL!) && !/^(data|blob):/.test(r.url())) problems.push(`request to ${r.url()}`)
    })
    await use(page)
    expect(problems.filter((p) => !allowed.some((a) => a.test(p)))).toEqual([])
  },
})

let count = 0
/** Makes a note through the API and opens it. Titles are unique, because tests share one database. */
async function note(page: Page, content = '', title = `Test ${process.pid}-${test.info().workerIndex}-${++count}`) {
  const response = await page.request.post('/api/notes', { data: { title, content } })
  const created = await response.json()
  await page.goto(`/n/${created.id}`)
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue(title)
  await expect(page.locator('.cm-content')).toBeVisible()
  return { id: created.id as string, title }
}
const editor = (page: Page) => page.locator('.cm-content')
const preview = (page: Page) => page.getByRole('article', { name: 'Preview' })
const saved = (page: Page) => expect(page.getByTestId('save-state')).toHaveText('Saved')
const stored = async (page: Page, id: string) => (await (await page.request.get(`/api/notes/${id}`)).json()) as { title: string; content: string; version: number }
async function type(page: Page, text: string) {
  await editor(page).click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.insertText(text)
}
const width = (page: Page, name: string) => page.getByRole('region', { name, exact: true }).evaluate((e) => e.getBoundingClientRect().width)

test('typing shows in the preview, is saved and is there after a reload', async ({ page }) => {
  const { id } = await note(page)
  await editor(page).click()
  await page.keyboard.type('# Hello\nThis is **bold**.\n- one\ntwo')
  await expect(preview(page).locator('h1')).toContainText('Hello')
  await expect(preview(page).locator('strong')).toHaveText('bold')
  await expect(preview(page).locator('li')).toHaveCount(2) // Enter continued the list
  await saved(page)
  expect((await stored(page, id)).content).toBe('# Hello\nThis is **bold**.\n- one\n- two')
  await page.reload()
  await expect(preview(page).locator('h1')).toContainText('Hello')
})

test('the divider moves by mouse and keyboard and is remembered', async ({ page }) => {
  await note(page, 'text')
  const divider = page.getByRole('separator', { name: /Divider/ })
  const before = await width(page, 'Editor')
  const box = (await divider.boundingBox())!
  await page.mouse.move(box.x, box.y + 200)
  await page.mouse.down()
  await page.mouse.move(box.x + 150, box.y + 200, { steps: 5 })
  await page.mouse.up()
  const after = await width(page, 'Editor')
  expect(after - before).toBeGreaterThan(130)
  await page.reload()
  await expect(editor(page)).toBeVisible()
  expect(Math.abs((await width(page, 'Editor')) - after)).toBeLessThan(4)
  await divider.focus()
  await page.keyboard.press('ArrowLeft')
  await expect.poll(() => width(page, 'Editor')).toBeLessThan(after - 5)
})

test('each panel can be collapsed and comes back', async ({ page }) => {
  await note(page, 'text')
  const before = await width(page, 'Editor')
  await page.getByRole('button', { name: 'Hide the editor' }).click()
  await expect.poll(() => width(page, 'Editor')).toBeLessThan(2)
  await expect.poll(() => width(page, 'Preview panel')).toBeGreaterThan(1100)
  await page.reload()
  await expect(preview(page)).toContainText('text')
  await expect.poll(() => width(page, 'Editor')).toBeLessThan(2)
  await page.getByRole('radio', { name: 'Editor and preview' }).click()
  await expect.poll(async () => Math.abs((await width(page, 'Editor')) - before)).toBeLessThan(4)
  await page.getByRole('button', { name: 'Hide the preview' }).click()
  await expect.poll(() => width(page, 'Preview panel')).toBeLessThan(2)
  await page.keyboard.press('ControlOrMeta+.')
  await page.keyboard.press('ControlOrMeta+.')
  await expect.poll(async () => Math.abs((await width(page, 'Editor')) - before)).toBeLessThan(4)
})

test('a link to a missing note creates it, and the new note shows the backlink', async ({ page }) => {
  const other = `Linked ${Date.now()}`
  const { title } = await note(page, `See [[${other}]] for more.`)
  const link = preview(page).locator('a.wikilink')
  await expect(link).toHaveClass(/dead/)
  await link.click()
  await page.getByRole('button', { name: 'Create note' }).click()
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue(other)
  const backlinks = page.getByRole('region', { name: 'Backlinks' })
  await expect(backlinks).toContainText(title)
  await expect(backlinks).toContainText(`See ${other} for more.`)
  await backlinks.getByRole('button').click()
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue(title)
  await expect(link).not.toHaveClass(/dead/)
  await page.goBack()
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue(other)
})

test('[[ completes titles and / inserts blocks', async ({ page }) => {
  const target = await note(page, '', `Completion ${Date.now()}`)
  await note(page)
  await editor(page).click()
  await page.keyboard.type(`[[${target.title.slice(0, 14)}`)
  await page.getByRole('option', { name: target.title }).click()
  await expect(editor(page)).toHaveText(`[[${target.title}]]`)
  await page.keyboard.press('Enter')
  await page.keyboard.type('/bar')
  await expect(page.getByRole('option', { name: /Bar chart/ })).toBeVisible()
  await page.waitForTimeout(100) // CodeMirror ignores Enter in the first moment of a new list
  await page.keyboard.press('Enter')
  await expect(preview(page).locator('[data-kind=chart] .bar')).toHaveCount(6)
  await page.keyboard.press('ControlOrMeta+End')
  await page.getByRole('button', { name: 'Insert' }).click()
  await page.getByRole('menuitem', { name: /Flowchart/ }).click()
  await expect(preview(page).locator('[data-kind=diagram] svg .node')).toHaveCount(3)
})

test('ticking a task in the preview changes the source', async ({ page }) => {
  const { id } = await note(page, '---\nstatus: x\n---\nintro\n\n- [ ] one\n- [ ] two\n')
  const boxes = preview(page).getByRole('checkbox')
  await boxes.nth(1).click()
  await expect(boxes.nth(1)).toBeChecked()
  await expect(boxes.nth(0)).not.toBeChecked()
  await expect(editor(page)).toContainText('- [x] two')
  await expect(async () => expect((await stored(page, id)).content).toContain('- [ ] one\n- [x] two')).toPass()
  await boxes.nth(1).click()
  await expect(editor(page)).toContainText('- [ ] two')
})

test('a diagram zooms, moves, fills the screen and closes with Escape', async ({ page }) => {
  await note(page, '```mermaid\nflowchart LR\n  A[Start] --> B[End]\n```')
  const figure = preview(page).locator('[data-kind=diagram]')
  const svg = figure.locator('[data-stage] > svg')
  await expect(svg.locator('.node')).toHaveCount(2)
  const box = () => svg.getAttribute('viewBox')
  const home = await box()
  await figure.getByRole('button', { name: 'Zoom in' }).click()
  await expect(figure).toHaveAttribute('data-zoom', '125')
  await figure.getByRole('button', { name: 'Reset' }).click()
  expect(await box()).toBe(home)

  // A plain wheel is for the page. With Ctrl it zooms at the pointer.
  const stage = (await figure.locator('[data-stage]').boundingBox())!
  await page.mouse.move(stage.x + 100, stage.y + 60)
  await page.mouse.wheel(0, -100)
  await expect(figure).toHaveAttribute('data-zoom', '100')
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -100)
  await page.keyboard.up('Control')
  await expect.poll(async () => Number(await figure.getAttribute('data-zoom'))).toBeGreaterThan(130)
  const zoomed = await box()
  await page.mouse.down()
  await page.mouse.move(stage.x + 140, stage.y + 80, { steps: 4 })
  await page.mouse.up()
  expect(await box()).not.toBe(zoomed)

  await figure.getByRole('button', { name: 'Fill window' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('.node')).toHaveCount(2)
  const uncovered = () => dialog.evaluate((e) => Math.abs(e.getBoundingClientRect().width - innerWidth) + Math.abs(e.getBoundingClientRect().height - innerHeight))
  await expect.poll(uncovered).toBeLessThan(1)
  expect(await page.evaluate(() => document.fullscreenElement)).toBeNull() // only the window, never the whole screen
  await page.keyboard.press('+') // the picture has the focus
  await expect(dialog.locator('figure')).toHaveAttribute('data-zoom', '125')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})

test('zooming a plot computes the curve again for the visible range', async ({ page }) => {
  await note(page, '```plot\nx: -10..10\ny = sin(50x)\ny = 1/x\n```')
  const figure = preview(page).locator('[data-kind=plot]')
  const svg = figure.locator('[data-stage] svg')
  const curve = svg.locator('path.curve').first()
  const range = async () => (await svg.getAttribute('data-x-range'))!.split(' ').map(Number)
  await expect(curve).toBeVisible()
  const before = await curve.getAttribute('d')
  for (let i = 0; i < 12; i++) await figure.getByRole('button', { name: 'Zoom in' }).click()
  const [low, high] = await range()
  expect(high - low).toBeLessThan(2)
  const after = (await curve.getAttribute('d'))!
  expect(after).not.toBe(before)
  // Still one sample for each pixel: a scaled picture would keep only a few in view.
  expect(after.split('L').length).toBeGreaterThan(300)
  await figure.getByRole('button', { name: 'Reset' }).click()
  expect(await range()).toEqual([-10, 10])
  // 1/x is two pieces, not joined at the pole.
  expect((await svg.locator('path.curve').nth(1).getAttribute('d'))!.match(/M/g)).toHaveLength(2)
  const stage = (await figure.locator('[data-stage]').boundingBox())!
  await page.mouse.move(stage.x + stage.width * 0.7, stage.y + stage.height * 0.6)
  await expect(figure.locator('.figure-readout')).toContainText('x = ')
})

test('the right-click menu changes the selected text', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const { id } = await note(page, 'one quote two\n\nlast')
  const menu = page.getByRole('menu').first()
  const text = async () => (await editor(page).locator('.cm-line').allInnerTexts())[0]
  const open = async () => {
    const box = (await editor(page).locator('.cm-line').first().boundingBox())!
    await page.mouse.click(box.x + 60, box.y + box.height / 2, { button: 'right' })
  }
  const pick = async (name: string) => {
    await open()
    await menu.getByRole('menuitem', { name, exact: false }).first().click()
    await expect(page.getByRole('menu')).toHaveCount(0)
  }
  // " quote " with its spaces
  await editor(page).click()
  await page.keyboard.press('ControlOrMeta+Home')
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight')
  for (let i = 0; i < 7; i++) await page.keyboard.press('Shift+ArrowRight')
  await pick('Bold')
  expect(await text()).toBe('one **quote** two')
  await pick('Bold')
  expect(await text()).toBe('one quote two')
  await pick('Highlight')
  await pick('Clear formatting')
  expect(await text()).toBe('one quote two')
  await open()
  await menu.getByRole('menuitem', { name: 'Change case' }).click()
  await page.getByRole('menuitem', { name: 'UPPER CASE' }).click()
  await expect.poll(text).toBe('one QUOTE two')
  await pick('Cut')
  expect(await text()).toBe('one  two')
  await expect(editor(page)).toBeFocused()
  await pick('Paste')
  await expect.poll(async () => (await text()).includes('QUOTE')).toBe(true)
  await pick('Undo')
  expect(await text()).toBe('one  two')
  await open() // nothing is selected now
  await expect(menu.getByRole('menuitem', { name: 'Copy' })).toBeDisabled()
  await expect(menu.getByRole('menuitem', { name: 'Bold' })).toHaveCount(0)
  await menu.getByRole('menuitem', { name: 'Turn into' }).click()
  await page.getByRole('menuitem', { name: 'Heading 2' }).click()
  await expect.poll(text).toBe('## one  two')
  await pick('Find and replace')
  await expect(page.locator('.cm-search input').first()).toBeFocused()
  await saved(page)
  expect((await stored(page, id)).content).toBe('## one  two\n\nlast')
})

test('an equation is drawn, read with the pointer and computed again when zooming', async ({ page }) => {
  await note(page, '```plot\naspect: equal\nx: -5..5\nx^2 + y^2 = r^2 "ring"\ny = sin(x+y)\nr = 3 [1..4]\n```')
  const figure = preview(page).locator('[data-kind=plot]')
  const curves = figure.locator('path.curve')
  await expect(curves).toHaveCount(2)
  const before = await curves.first().getAttribute('d')
  expect(before!.match(/M/g)!.length).toBeGreaterThan(50)
  expect((await curves.nth(1).getAttribute('d'))!.match(/M/g)!.length).toBeGreaterThan(50)
  const [x, y] = before!.match(/^M([\d.]+),([\d.]+)/)!.slice(1).map(Number)
  const box = (await figure.locator('[data-stage] svg').boundingBox())!
  await page.mouse.move(box.x + x, box.y + y)
  await expect(figure.locator('.figure-readout')).toContainText('ring')
  await figure.getByRole('slider', { name: 'r' }).focus()
  await page.keyboard.press('End')
  await expect(curves.first()).not.toHaveAttribute('d', before!)
  await figure.getByRole('button', { name: 'Zoom in' }).click()
  await expect(curves.first()).toBeAttached()
})

test('a slider changes the plot and filling the window works for it too', async ({ page }) => {
  await note(page, '```plot\ny: -5..5\ny = a x\na = 1 [0..4]\n```')
  const figure = preview(page).locator('[data-kind=plot]')
  const curve = figure.locator('path.curve')
  const before = await curve.getAttribute('d')
  await figure.getByRole('slider', { name: 'a' }).focus()
  await page.keyboard.press('End')
  await expect(figure).toContainText('a = 4')
  expect(await curve.getAttribute('d')).not.toBe(before)
  await figure.getByRole('button', { name: 'Fill window' }).click()
  await expect(page.getByRole('dialog').locator('path.curve')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('a mistake keeps the last good picture and leaves the rest alone', async ({ page }) => {
  await note(page, '# Top\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\n$\\frac{1}$\n\n```plot\ny = nope(x)\n```\n\n```chart\ntype: bar\n```\n\nlast line\n\n```mermaid\nflowchart LR\n  X --> Y[')
  const diagrams = preview(page).locator('[data-kind=diagram]')
  await expect(diagrams.nth(0).locator('.node')).toHaveCount(2)
  await expect(diagrams.nth(1)).toContainText('cannot be drawn yet')
  await expect(diagrams.nth(1)).toContainText('line 2')
  await expect(preview(page).locator('.math-error')).toBeVisible()
  await expect(preview(page).locator('[data-kind=plot]')).toContainText('Line 1: “nope” is not known')
  await expect(preview(page).locator('[data-kind=chart]')).toContainText('header row')
  await expect(preview(page)).toContainText('last line')
  await type(page, 'Z]')
  await expect(diagrams.nth(1).locator('.node')).toHaveCount(2)
  await type(page, ' -->|')
  await expect(diagrams.nth(1)).toContainText('last picture that worked')
  await expect(diagrams.nth(1).locator('.node')).toHaveCount(2)
})

test('diagrams that did not change are not drawn again', async ({ page }) => {
  await note(page, '```mermaid\nflowchart LR\n  A --> B\n```\n\ntext')
  const node = preview(page).locator('[data-kind=diagram] [data-stage] > svg')
  await expect(node.locator('.node')).toHaveCount(2)
  await node.evaluate((e) => ((e as any).marked = (e.firstElementChild as any).marked = true))
  await type(page, ' and more')
  await expect(preview(page)).toContainText('text and more')
  await page.keyboard.press('ControlOrMeta+Home')
  await page.keyboard.insertText('# New first line\n\n')
  await expect(preview(page).locator('h1')).toBeVisible()
  expect(await node.evaluate((e) => (e as any).marked && (e.firstElementChild as any).marked)).toBe(true)
})

test.describe(() => {
  // The refused save is part of the plan, and browsers log it.
  test.use({ allowed: [/status of 409/] })
  test('two tabs never overwrite each other without asking', async ({ page, context }) => {
    const { id, title } = await note(page, 'start')
    const other = await context.newPage()
    await other.goto(`/n/${id}`)
    await expect(editor(other)).toHaveText('start')
    await type(page, ' one')
    await saved(page)
    await expect.poll(async () => (await stored(page, id)).content).toBe('start one')
    // The second tab did not get the focus event, so it still has the old text.
    await type(other, ' two')
    const dialog = other.getByRole('dialog', { name: /changed somewhere else/ })
    await expect(dialog).toBeVisible()
    expect((await stored(page, id)).content).toBe('start one')
    await dialog.getByRole('tab', { name: 'Saved version' }).click()
    await expect(dialog).toContainText('start one')
    await dialog.getByRole('button', { name: 'Keep both' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(editor(other)).toHaveText('start one')
    const found = await (await page.request.get(`/api/search?q=${encodeURIComponent(title)}`)).json()
    const copy = found.results.find((n: any) => n.title === `${title} (my version)`)
    expect((await stored(page, copy.id)).content).toBe('start two')

    await type(page, ' three')
    await expect.poll(async () => (await stored(page, id)).content).toBe('start one three')
    await type(other, ' four')
    await dialog.getByRole('button', { name: 'Overwrite with yours' }).click()
    await expect.poll(async () => (await stored(page, id)).content).toBe('start one four')
  })
})
test.describe(() => {
  // The failed save is part of the plan.
  test.use({ allowed: [/status of 503/] })
  test('text survives a failed save and a crash, and is saved later', async ({ page, context }) => {
    const { id } = await note(page, 'start')
    let down = true
    await context.route('**/api/notes/*', (route) => (down && route.request().method() === 'PATCH' ? route.fulfill({ status: 503, json: { error: { code: 'down', message: 'Down for a moment.' } } }) : route.continue()))
    await type(page, ' unsent')
    await expect(page.getByRole('button', { name: 'Not saved. Retry' })).toBeVisible()
    // A second page has the same storage and nothing else, like the browser after a crash.
    const again = await context.newPage()
    await again.goto(`/n/${id}`)
    await expect(editor(again)).toHaveText('start unsent')
    const retry = again.getByRole('button', { name: 'Not saved. Retry' })
    await expect(retry).toBeVisible()
    expect((await stored(page, id)).content).toBe('start')
    down = false
    await retry.click()
    await saved(again)
    expect((await stored(page, id)).content).toBe('start unsent')
  })
})

test('scripts in Markdown, links, diagrams and plots do nothing', async ({ page }) => {
  const attack = [
    '<script>window.hacked = 1</script>', '<img src="x:y" onerror="window.hacked = 1">', '<svg onload="window.hacked = 1"><script>window.hacked = 1</script></svg>',
    '<iframe srcdoc="<script>parent.hacked = 1</script>"></iframe>', '<a href="javascript:window.hacked = 1">raw link</a>', '[md link](javascript:window.hacked=1)', '[[javascript:window.hacked=1]]',
    '<a href="java&#10;script:window.hacked=1">split link</a>', '<form action="https://evil.example"><input name="q"><button>go</button></form>', '<style>body { display: none }</style>', '<p style="position:fixed;inset:0">over</p>',
    '<img src="https://evil.example/pixel.png">', '![pixel](https://evil.example/pixel.png)', '<video poster="https://evil.example/p.png" src="https://evil.example/v.mp4"></video>', '<math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=1 onerror=window.hacked=1&gt;">',
    '```mermaid\nflowchart LR\n  A["<img src=x onerror=window.hacked=1>"] --> B[b]\n  click B href "javascript:window.hacked=1"\n```', '```mermaid\n%%{init: {"securityLevel": "loose", "themeCSS": "* { display: none }"}}%%\nflowchart LR\n  C --> D\n  click C call alert(1)\n```',
    '```plot\ny = constructor.constructor("window.hacked = 1")()\n```', '```plot\ntitle: <img src=x onerror=window.hacked=1>\ny = x "<script>window.hacked = 1</script>"\n```', '```chart\ntype: bar\nA,<img src=x onerror=window.hacked=1>\n<b onclick=window.hacked=1>x</b>,1\n```',
    '$\\href{javascript:window.hacked=1}{x}$ $\\htmlData{x=1}{y}$', '```"><img src=x onerror=window.hacked=1>\ncode\n```', 'the end',
  ].join('\n\n')
  await note(page, attack)
  await expect(preview(page)).toContainText('the end')
  await expect(preview(page).locator('[data-kind=diagram] .node').first()).toBeVisible()
  await expect(preview(page).locator('[data-kind=plot] path.curve')).toBeVisible()
  for (const text of ['raw link', 'split link', 'md link', 'over']) await preview(page).getByText(text).first().click()
  await page.waitForTimeout(500)
  expect(await page.evaluate(() => (window as any).hacked)).toBeUndefined()
  const bad = await preview(page).evaluate((root) =>
    [...root.querySelectorAll('*')].filter((e) => /^(script|iframe|form|style|object|embed)$/i.test(e.tagName) || [...e.attributes].some((a) => /^on/i.test(a.name) || (/^(href|src|xlink:href|action)$/i.test(a.name) && /^\s*javascript:/i.test(a.value)))).map((e) => e.outerHTML.slice(0, 120)))
  expect(bad).toEqual([])
  await expect(preview(page).locator('.external-image')).toHaveCount(2)
})

test('notes can be created, found, pinned, deleted and brought back', async ({ page }) => {
  const { title } = await note(page, 'the word zebrafish is here')
  const row = page.getByRole('button', { name: new RegExp(`^${title}`) })
  await page.getByLabel('Search notes').fill('ZEBRAFISH')
  await expect(page.locator('mark', { hasText: 'zebrafish' }).first()).toBeVisible()
  await page.getByLabel('Clear search').click()
  await page.getByRole('button', { name: `Actions for ${title}` }).click()
  await page.getByRole('menuitem', { name: 'Pin to top' }).click()
  await page.getByRole('button', { name: `Actions for ${title}` }).click()
  await expect(page.getByRole('menuitem', { name: 'Unpin' })).toBeVisible()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await expect(row).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(row).toBeVisible()
  await expect(editor(page)).toContainText('zebrafish')
  await page.keyboard.press('Alt+n')
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('')
  await expect(page.getByLabel('Title', { exact: true })).toBeFocused()
  await page.keyboard.press('ControlOrMeta+k')
  await page.keyboard.type(title)
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue(title)
})

test('an image fills the window, zooms and can be saved', async ({ page }) => {
  const png = Buffer.from(await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 800, height: 400 })
    canvas.getContext('2d')!.fillRect(0, 0, 400, 400)
    return canvas.toDataURL('image/png').split(',')[1]
  }), 'base64')
  const { url } = await (await page.request.post('/api/attachments?name=half.png', { data: png, headers: { 'Content-Type': 'image/png' } })).json()
  await note(page, `Look:\n\n![half](${url})\n\n[![linked](${url})](https://example.com)`)
  const image = preview(page).getByAltText('half')
  await expect(preview(page).getByAltText('linked')).not.toHaveAttribute('data-zoom')
  await image.click()
  const dialog = page.getByRole('dialog')
  const large = dialog.getByAltText('half')
  await expect(large).toBeVisible()
  const width = async () => (await large.boundingBox())!.width
  expect(await width()).toBeCloseTo(1440 - 32, 0)
  expect(await dialog.boundingBox()).toEqual({ x: 0, y: 0, width: 1440, height: 900 })
  await page.keyboard.press('+')
  await expect.poll(width).toBeCloseTo((1440 - 32) * 1.25, 0)
  await dialog.getByRole('button', { name: 'More for this image' }).click()
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Download image' }).click()])
  expect(download.suggestedFilename()).toBe('half.png')
  expect(readFileSync(await download.path()).equals(png)).toBe(true)
  await expect(page.getByRole('menu')).toHaveCount(0) // while it closes, Escape belongs to the menu
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(image).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(large).toBeVisible()
})

test('a pasted image is uploaded and shown, an SVG is refused', async ({ page }) => {
  await note(page)
  await editor(page).click()
  const paste = (type: string, name: string, data: string) =>
    editor(page).evaluate((element, [type, name, data]) => {
      const transfer = new DataTransfer()
      transfer.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name, { type }))
      element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))
    }, [type, name, data])
  await paste('image/png', 'dot.png', 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==')
  const image = preview(page).getByAltText('dot')
  await expect(image).toBeVisible()
  expect(await image.evaluate((e: HTMLImageElement) => e.naturalWidth)).toBe(1)
  await paste('image/svg+xml', 'bad.svg', btoa('<svg/>'))
  await expect(page.getByText('“bad.svg” cannot be added.')).toBeVisible()
})

test('.md files go in and out', async ({ page }) => {
  await note(page, 'x')
  await page.locator('input[type=file][accept^=".md"]').setInputFiles({ name: 'Imported plan.md', mimeType: 'text/markdown', buffer: Buffer.from('# Plan\n\nÄ and 日本') })
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Imported plan')
  await page.getByRole('button', { name: 'Actions for this note' }).click()
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Download .md' }).click()])
  expect(download.suggestedFilename()).toBe('Imported plan.md')
  expect(readFileSync(await download.path(), 'utf8')).toBe('# Plan\n\nÄ and 日本')
})

test('figures download as SVG and PNG that need nothing else', async ({ page }) => {
  await note(page, '```mermaid\nflowchart LR\n  A[Start] --> B[End]\n```\n\n```plot\ntitle: T\ny = x\n```\n\n```chart\ntype: pie\nA,B\nx,1\ny,2\n```')
  for (const kind of ['diagram', 'plot', 'chart']) {
    const figure = preview(page).locator(`[data-kind=${kind}]`)
    await expect(figure.locator('[data-stage] svg').first()).toBeVisible()
    for (const type of ['SVG', 'PNG']) {
      await figure.getByRole('button', { name: `More for this ${kind}` }).click()
      const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: `Download ${type}` }).click()])
      const bytes = readFileSync(await download.path())
      if (type === 'PNG') expect(bytes.subarray(1, 4).toString()).toBe('PNG')
      else {
        expect(bytes.toString()).toContain('font/woff2;base64')
        expect(bytes.toString()).not.toMatch(/var\(--|href="http/)
      }
      expect(bytes.length).toBeGreaterThan(3000)
    }
  }
})

test('editor and preview scroll together, and the outline jumps', async ({ page }) => {
  await note(page, Array.from({ length: 60 }, (_, i) => `## Part ${i}\n\nSome text for this part.\n`).join('\n'))
  const pane = page.locator('.preview-scroll')
  await editor(page).hover()
  await page.mouse.wheel(0, 2500)
  await expect.poll(() => pane.evaluate((e) => e.scrollTop)).toBeGreaterThan(500)
  await page.getByRole('button', { name: 'Outline' }).click()
  await page.getByRole('navigation', { name: 'Outline' }).getByRole('button', { name: 'Part 40', exact: true }).click()
  const heading = preview(page).getByRole('heading', { name: /^Part 40/ })
  await expect(heading).toBeInViewport()
  await expect(page.locator('.cm-line', { hasText: '## Part 40' })).toBeInViewport()
})

test('a note of 100 KB stays quick to type in', async ({ page }) => {
  const part = '## Heading\n\nSome *text* with a [link](https://example.com), `code` and [[Welcome]].\n\n- [ ] a task\n- another line\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n'
  await note(page, part.repeat(Math.ceil(100_000 / part.length)) + '```mermaid\nflowchart LR\n A --> B\n```\n\nend')
  await expect(preview(page)).toContainText('end', { timeout: 15_000 })
  await editor(page).click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.waitForTimeout(1500) // opening the note is not what is measured
  await page.evaluate(() => {
    const w = window as any
    w.slow = []
    new PerformanceObserver((list) => w.slow.push(...list.getEntries().map((e) => e.duration))).observe({ entryTypes: ['longtask'] })
  })
  const start = Date.now()
  await page.keyboard.type(' typing goes on', { delay: 60 })
  const took = Date.now() - start
  await expect(preview(page)).toContainText('typing goes on')
  const slow: number[] = await page.evaluate(() => (window as any).slow)
  test.info().annotations.push({ type: 'long tasks (ms)', description: slow.map(Math.round).join(', ') || 'none' })
  console.log(`100 KB note: 15 keys at 60 ms took ${took} ms; long tasks: ${slow.map(Math.round).join(', ') || 'none'}`)
  expect(took).toBeLessThan(3000)
  expect(Math.max(0, ...slow)).toBeLessThan(300)
})

test('the theme is kept and diagrams follow it', async ({ page }) => {
  await note(page, '```mermaid\nflowchart LR\n  A --> B\n```')
  const shape = preview(page).locator('.node rect').first()
  const light = await shape.getAttribute('fill')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitemradio', { name: 'Dark' }).click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await expect.poll(() => shape.getAttribute('fill')).not.toBe(light)
  await page.reload()
  await expect(page.locator('html')).toHaveClass(/dark/)
})

test('on a phone there is one panel at a time and nothing is cut off', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await note(page, 'some text\n\n| a | b | c | d | e | f |\n|---|---|---|---|---|---|\n| a long cell | a long cell | a long cell | a long cell | a long cell | x |')
  expect(await width(page, 'Editor')).toBe(390)
  await page.getByRole('radio', { name: 'Preview only' }).click()
  await expect.poll(() => width(page, 'Preview panel')).toBe(390)
  await expect(preview(page)).toContainText('some text')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await page.getByRole('button', { name: 'Notes list' }).click()
  await expect(page.getByLabel('Search notes')).toBeVisible()
})

test.describe(() => {
  // The 401 is part of the plan.
  test.use({ allowed: [/status of 401/] })
  test('the user comes from the API and a 401 is handled in one place', async ({ page }) => {
    await note(page, 'x')
    await expect(page.getByTestId('user-name')).toHaveText('Local user')
    await page.route('**/api/notes/*', (route) => route.fulfill({ status: 401, json: { error: { code: 'unauthorized', message: 'Sign in first.' } } }))
    await type(page, 'y')
    await expect(page.getByRole('alertdialog', { name: 'You are signed out' })).toBeVisible()
  })
})

test('the API documentation loads from this server only', async ({ page }) => {
  await page.goto('/api/docs')
  await expect(page.getByRole('heading', { name: 'Markdown Notes API' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'List notes' }).first()).toBeVisible()
  await page.waitForTimeout(1500)
})
