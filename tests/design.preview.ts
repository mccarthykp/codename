import { expect, test } from '@playwright/test'
import watchlist from '../apps/api/internal/agent/testdata/supplier-watchlist.json' with { type: 'json' }
import { checkPillPadding } from './pills'
import { accessibilityIssues } from './accessibility'

test.beforeEach(async ({page}) => {
  await page.goto('./')
  await expect(page.getByRole('heading', {name:'Supplier performance'})).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
})

test('the same components support discovery, list, dashboard and detail views', async ({page}) => {
  const stage = page.getByRole('region', {name:'Module preview'})
  const table = stage.getByRole('table', {name:'Supplier breakdown'})
  await expect(table.getByRole('row')).toHaveCount(5)
  await expect(stage.locator('.ui-metric strong')).toHaveText(['$145,500', '7 days', '92.5%'])
  await stage.getByRole('searchbox').fill('tAndEM')
  await expect(table.getByRole('row')).toHaveCount(2)
  await stage.getByRole('combobox', {name:/Filter/}).selectOption('At risk')
  await expect(stage.getByRole('status')).toHaveText('No matching records')
  await stage.getByRole('searchbox').clear()
  await expect(table.locator('tbody tr')).toHaveCount(1)
  await stage.getByRole('combobox', {name:/Filter/}).selectOption('')
  await stage.getByRole('combobox', {name:/Sort/}).selectOption('totalSpend:asc')
  await expect(table.locator('tbody tr').first()).toContainText('Northern Tooling')
  await page.getByRole('button', {name:'Edit JSON'}).click()
  const editor = page.getByRole('textbox', {name:'Module specification'})
  const data = JSON.parse(await editor.inputValue())
  data.module.name = 'Delivery review'
  data.module.layout.type = 'list'
  data.module.layout.sections.shift()
  await editor.fill(JSON.stringify(data))
  await page.getByRole('button', {name:'Preview changes'}).click()
  await expect(stage.getByRole('heading', {name:'Delivery review'})).toBeVisible()
  await expect(stage.locator('.ui-metric')).toHaveCount(0)
  await expect(table.locator('tbody tr')).toHaveCount(4)
  await page.getByRole('combobox', {name:'Example',exact:true}).selectOption('detail')
  await expect(stage.locator('dl')).toContainText('PO-1042')
  await expect(stage.getByRole('listitem')).toHaveCount(2)
  await page.getByLabel('Data access').selectOption('none')
  await expect(stage.getByRole('alert')).toContainText('does not have access')
  await expect(stage.locator('dl, .ui-activity')).toHaveCount(0)
  await page.getByLabel('Data access').selectOption('sample')
  await expect(stage.locator('dl')).toContainText('PO-1042')
})

test('the server watchlist fixture renders with report totals independent of table filters', async ({page}) => {
  await page.getByRole('button', {name:'Edit JSON'}).click()
  await page.getByRole('textbox', {name:'Module specification'}).fill(JSON.stringify(watchlist))
  await page.getByRole('button', {name:'Preview changes'}).click()
  const stage = page.getByRole('region', {name:'Module preview'})
  await expect(stage.getByRole('heading', {name:'Supplier watchlist'})).toBeVisible()
  const table = stage.getByRole('table', {name:'Delivery risk'})
  await expect(table.locator('tbody tr')).toHaveCount(4)
  await stage.getByRole('combobox', {name:/Filter/}).selectOption('At risk')
  await expect(table.locator('tbody tr')).toHaveCount(1)
  await expect(table.locator('tbody tr')).toContainText('Northern Tooling')
  await expect(stage.locator('.ui-metric strong')).toHaveText(['$145,500', '7 days', '92.5%'])
  await page.getByLabel('Data access').selectOption('none')
  await expect(stage.getByRole('alert')).toContainText('does not have access')
  await expect(stage.locator('.ui-metric, table')).toHaveCount(0)
})

test('untrusted module proposals fail closed without invoking operations', async ({page}) => {
  await page.getByRole('button', {name:'Edit JSON'}).click()
  const editor = page.getByRole('textbox', {name:'Module specification'})
  const original = await editor.inputValue()
  const spec = JSON.parse(original)
  const base = spec.module
  const [grid, table] = base.layout.sections
  const replace = (change: Record<string, unknown>) => JSON.stringify({...spec,module:{...base,...change}})
  const layout = (...sections: unknown[]) => replace({layout:{type:'dashboard', sections}})
  const requests: string[] = []
  page.on('request', request => {if (['xhr', 'fetch'].includes(request.resourceType())) requests.push(request.url())})
  for (const bad of [
    '{', '{}', ' '.repeat(16385), '[]', '{"__proto__":{"permissions":["*"]}}',
    JSON.stringify({...spec, schemaVersion:2}), JSON.stringify({...spec,designSystemVersion:'0.1.0'}),
    replace({style:{color:'red'}}), replace({className:'hidden'}), replace({tenantId:'other'}),
    replace({name:'<script>alert(1)</script>'}), replace({name:'\u202Etest'}), replace({name:'   '}),
    replace({query:'SELECT name FROM employees'}), replace({actions:['approve']}),
    replace({requiredPermissions:['suppliers.read']}), replace({requiredPermissions:[...base.requiredPermissions, 'purchases.read']}),
    replace({requiredPermissions:[base.requiredPermissions[0],base.requiredPermissions[0]]}),
    replace({layout:{type:'detail',sections:[]}}),
    layout(grid, grid, table), layout({...grid,children:Array(5).fill(grid.children[0])}, table),
    layout({...table,dataSource:'__proto__'}), layout({...table,dataSource:'purchases.summary'}),
    layout({...table,columns:[{field:'name',label:'Supplier',format:'currency'}]}),
    layout({...table,columns:[{field:'email',label:'Email'}]}),
    layout({...table,columns:[table.columns[0],{...table.columns[0],label:'Another'}]}),
    layout({...table,columns:table.columns.slice(0,-1)}),
    layout({type:'iframe',src:'https://example.invalid'}),
  ]) {
    await editor.fill(bad)
    await page.getByRole('button', {name:'Preview changes'}).click()
    await expect(page.getByRole('alert'), bad.slice(0, 80)).toBeVisible()
    await expect(page.locator('.ui-module, iframe')).toHaveCount(0)
  }
  expect(requests).toEqual([])
  await page.getByRole('button', {name:'Reset'}).click()
  await expect(editor).toHaveValue(original)
  await expect(page.locator('.ui-module')).toBeVisible()
})

test('long registered labels wrap without splitting numeric table values', async ({page}) => {
  await page.setViewportSize({width: 1024, height: 900})
  await page.getByRole('button', {name:'Edit JSON'}).click()
  const editor = page.getByRole('textbox', {name:'Module specification'})
  const spec = JSON.parse(await editor.inputValue())
  const [metrics, table] = spec.module.layout.sections
  spec.module.name = 'W'.repeat(60)
  spec.module.description = 'M'.repeat(160)
  table.title = 'W'.repeat(72)
  metrics.children.forEach((item: {label:string}, i: number) => { item.label = i + 'M'.repeat(47) })
  table.columns.forEach((column: {label:string}, i: number) => { column.label = i + 'M'.repeat(39) })
  await editor.fill(JSON.stringify(spec))
  await page.getByRole('button', {name:'Preview changes'}).click()
  await page.getByRole('button', {name:'Close editor'}).click()
  await expect(page.getByRole('table', {name:table.title})).toBeVisible()
  for (const [width, scale] of [[1024,100],[1920,200],[320,200]]) {
    await page.setViewportSize({width, height:900})
    await page.evaluate(size => { document.documentElement.style.fontSize = size + '%' }, scale)
    await expect.poll(() => page.locator('.ui-module, .ui-table, .ui-metric, .ui-card')
      .evaluateAll(nodes => nodes.filter(node => node.scrollWidth > node.clientWidth + 1).map(node => node.className))
    ).toEqual([])
    const amounts = page.locator('td.numeric .money')
    await expect(amounts).toHaveCount(4)
    expect(await amounts.evaluateAll(nodes => nodes.every(node => node.getClientRects().length === 1))).toBe(true)
  }
})

test('component preview reflows inside the selected pane and at 200% text', async ({page}) => {
  const bounds = () => page.evaluate(() => {
    const elements = document.querySelectorAll<HTMLElement>('.studio, .ui-module, .ui-card, .ui-table, .ui-metric strong, .ui-record dd, .ui-filter-bar')
    return Array.from(elements).filter(el => el.scrollWidth - el.clientWidth > 1).map(el => el.className)
  })
  await expect(page.getByLabel('Density').locator('option')).toHaveText(['Standard','Compact'])
  for (const density of ['Compact','Standard']) {
    await page.getByLabel('Density').selectOption(density)
    for (const size of ['fit','tablet','phone']) {
      await page.getByLabel('Canvas').selectOption(size)
      await expect.poll(bounds).toEqual([])
      if (size === 'phone') {
        await expect(page.locator('.ui-table tbody tr').first()).toHaveCSS('display','grid')
        const cards = await page.locator('.ui-metric').evaluateAll(cards => cards.map(el => el.getBoundingClientRect().top))
        expect(new Set(cards).size).toBe(3)
      }
    }
  }
  await page.addStyleTag({content:'html {font-size:200%}'})
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({width, height:800})
    for (const mode of ['dashboard', 'detail']) {
      await page.getByRole('combobox', {name:'Example',exact:true}).selectOption(mode)
      await expect.poll(bounds).toEqual([])
    }
  }
})

test('the component library shares control states, reflows and restores modal focus', async ({page}) => {
  await page.getByRole('combobox', {name:'Example',exact:true}).selectOption('library')
  const preview = page.getByRole('region', {name:'Module preview'})
  await expect(preview.getByRole('heading', {name:'Component library'})).toBeVisible()
  const hold = preview.getByRole('button',{name:'Hold',exact:true})
  await checkPillPadding(preview.locator('[data-pill], .ui-count'))
  await expect(hold).toHaveCSS('border-radius','999px')
  await hold.click()
  await expect(preview.getByRole('status')).toContainText('On hold')
  await preview.getByRole('button',{name:'Approve'}).click()
  await expect(preview.getByRole('status')).toContainText('Approved')
  const part = preview.getByLabel('Part name')
  await part.click()
  await expect(part).toHaveCSS('outline-style', 'none')
  for (const [target, outline] of [
    [preview.getByRole('spinbutton', {name:'Quantity'}), 'solid'],
    [preview.getByRole('combobox', {name:'Unit'}), 'solid'],
    [preview.getByRole('textbox', {name:'Note'}), 'solid'],
  ] as const) {
    await page.keyboard.press('Tab')
    await expect(target).toBeFocused()
    await expect(target).toHaveCSS('outline-style', outline)
    await expect(preview.getByRole('form',{name:'Sample order'})).toHaveCSS('outline-style','none')
  }
  await part.fill('Stainless fasteners')
  await preview.getByRole('button',{name:'Add one'}).click()
  await expect(preview.getByRole('status')).toHaveText('Stainless fasteners · 25 pieces · Approved')
  const discard = preview.getByRole('button',{name:'Discard',exact:true})
  await discard.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(discard).toBeFocused()
  await discard.click()
  await dialog.getByRole('button',{name:'Discard'}).click()
  await expect(preview.getByRole('status')).toHaveText('Valve body · 24 pieces · Draft')
  await page.getByLabel('Density').selectOption('Compact')
  await page.addStyleTag({content:'html {font-size:200%}'})
  for (const width of [320, 390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({width,height:800})
    await expect.poll(() => page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>(
      'body,.studio,.library,.library-grid,.library-grid .ui-card,.library-tags,.library-grid dl,.library-grid form',
    )).filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className))).toEqual([])
  }
})

test('preview examples pass automated accessibility checks @chromium-layout', async ({page}) => {
  const issues: string[] = []
  for (const [width,theme] of [[1440,'light'],[390,'dark']] as const) {
    await page.setViewportSize({width,height:900})
    await page.getByLabel('Theme').selectOption(theme)
    for (const id of ['dashboard','detail','library']) {
      await page.getByRole('combobox', {name:'Example',exact:true}).selectOption(id)
      issues.push(...(await accessibilityIssues(page)).map(issue => [width,id,issue].join(' ')))
    }
  }
  expect(issues).toEqual([])
})
