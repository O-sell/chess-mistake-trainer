import { expect, test, type Page } from '@playwright/test'

const game = (id: string, moves: string, end: number, over = {}) => ({
  uuid: id, time_class: 'rapid', time_control: '600', end_time: end, rules: 'chess',
  pgn: `[Event "t"]\n[Result "0-1"]\n\n${moves} 0-1`,
  white: { username: 'student1', rating: 200, result: 'checkmated' }, black: { username: 'opp', rating: 220, result: 'win' }, ...over,
})
const now = new Date()
const month = now.toISOString().slice(0, 7).replace('-', '/')
const GAMES = [
  game('g1', '1. f3 {[%clk 0:09:58]} e5 {[%clk 0:09:57]} 2. g4 {[%clk 0:09:50]} Qh4# {[%clk 0:09:50]}', now.getTime() / 1000 - 100),
  game('g2', '1. e4 e5 2. Qh5 Nc6 3. Qxe5+ Nxe5 4. d4 Nc6', now.getTime() / 1000 - 200),
  game('live', '1. e4 e5', 0, { end_time: undefined }),
]
async function mockApi(page: Page) {
  const headers = { 'access-control-allow-origin': '*' }
  await page.route('https://api.chess.com/**', (r) => r.fulfill(r.request().url().endsWith('/archives')
    ? { headers, json: { archives: [`https://api.chess.com/pub/player/student1/games/${month}`] } }
    : { headers, json: { games: GAMES } }))
}
async function start(page: Page) {
  await mockApi(page)
  await page.goto('/')
  await page.getByLabel('chess.com のユーザー名').fill('Student1')
  await page.getByRole('button', { name: 'はじめる' }).tap()
  await page.getByRole('button', { name: '新しい対局を取り込む' }).tap()
}
/** 横にはみ出さず、操作部品が画面内にあって指で押せる大きさであること */
async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  for (const b of await page.locator('button:visible, input:visible').all()) {
    const box = (await b.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(375.5)
    expect(box.height).toBeGreaterThanOrEqual(44)
  }
}
const tapSquare = (page: Page, sq: string) => page.locator(`#board .square[data-square="${sq}"]`).tap({ force: true })
const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/${name}.png` })

test('取り込み → 解析 → 復習 → 対局一覧 → 設定', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await start(page)
  await expect(page.locator('#due')).toHaveText('2', { timeout: 40_000 })
  await fits(page); await shot(page, 'home')

  await page.getByRole('button', { name: '復習を始める' }).tap()
  await expect(page.locator('#prompt')).toBeVisible()
  // 解答前に答えを見せない
  await expect(page.locator('#panel')).toHaveText('わからない')
  await expect(page.locator('#board .arrow')).toHaveCount(0)
  await fits(page); await shot(page, 'question')

  // 1枚目: 盤面をタップして、詰みを許さない e2-e4 を指す(フールズメイトの局面)
  await expect(page.locator('#prompt')).toContainText('詰まされない')
  await tapSquare(page, 'e2')
  await tapSquare(page, 'e4')
  await expect(page.locator('.verdict')).toHaveText('正解です')
  await expect(page.locator('dl')).toContainText('g4')
  await expect(page.locator('#panel')).toContainText('Qh4# で詰まされます')
  await expect(page.locator('.suggested')).toContainText('簡単')
  await fits(page); await shot(page, 'answer')
  await page.locator('.suggested').tap()

  // 2枚目: わからない
  await expect(page.locator('#prompt')).toContainText('駒を損しない')
  await page.getByRole('button', { name: 'わからない' }).tap()
  await expect(page.locator('.verdict')).toHaveText('不正解です')
  await expect(page.locator('#panel')).toContainText('Nxe5 で e5 のクイーンを取られ')
  await page.locator('.suggested').tap()
  await expect(page.locator('#app')).toContainText('今出せる復習はありません')
  await fits(page)

  await page.locator('#nav').getByText('対局').tap()
  await expect(page.locator('.games li')).toHaveCount(2) // 進行中の対局は入らない
  await expect(page.locator('.games')).toContainText('タダ取られ 1')
  await fits(page); await shot(page, 'games')

  await page.locator('#nav').getByText('設定').tap()
  await expect(page.getByRole('heading', { name: '設定' })).toBeVisible()
  await fits(page); await shot(page, 'settings')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'バックアップを保存' }).tap()
  const path = await (await download).path()
  page.on('dialog', (d) => d.accept())
  await page.locator('#restore').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: (await import('node:fs')).readFileSync(path) })
  await expect(page.getByRole('status')).toHaveText('復元しました。')

  await page.locator('#nav').getByText('ホーム').tap()
  await page.getByRole('button', { name: '新しい対局を取り込む' }).tap()
  await expect(page.locator('#app')).toContainText('未解析の対局: 0局')
  await page.locator('#nav').getByText('対局').tap()
  await expect(page.locator('.games li')).toHaveCount(2)
  expect(errors).toEqual([])
})

test('Stockfishを読み込めないと、分かりやすいエラーを出す', async ({ page }) => {
  await page.route('**/engine/*.js', (r) => r.fulfill({ status: 404, body: '' }))
  await start(page)
  await expect(page.getByRole('alert')).toContainText('Stockfish', { timeout: 15_000 })
  await expect(page.getByRole('button', { name: '解析を続ける' })).toBeVisible()
})

test('解析の進み具合が表示され、エンジンが途中で落ちても続く', async ({ page }) => {
  // 最初のエンジンだけ、少し解析したところで落とす
  await page.addInitScript(() => {
    const Original = window.Worker
    let n = 0
    window.Worker = class extends Original {
      constructor(url: string | URL) {
        super(url)
        if (++n === 1) setTimeout(() => { this.terminate(); this.dispatchEvent(new ErrorEvent('error', { message: 'crash' })) }, 2500)
      }
    }
  })
  await start(page)
  await expect(page.getByRole('status').first()).toContainText(/解析中: \d \/ 2局目/, { timeout: 15_000 })
  await expect(page.locator('#due')).toHaveText('2', { timeout: 40_000 })
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('自動取得を拒否されても、PGNファイルから取り込める', async ({ page }) => {
  await start(page) // 先に正常なモックで起動し、以後の通信を拒否に切り替える
  await expect(page.locator('#due')).toHaveText('2', { timeout: 40_000 })
  await page.route('https://api.chess.com/**', (r) => r.fulfill({ status: 403, body: 'challenge' }))
  await page.getByRole('button', { name: '新しい対局を取り込む' }).tap()
  await expect(page.getByRole('alert')).toContainText('ファイルから取り込む', { timeout: 20_000 })
  await expect(page.getByRole('link', { name: `${month} を保存` })).toHaveAttribute('href', `https://api.chess.com/pub/player/student1/games/${month}/pgn`)
  await fits(page); await shot(page, 'file-import')
  const pgn = `[Event "Live Chess"]\n[White "student1"]\n[Black "opp"]\n[Result "0-1"]\n[WhiteElo "200"]\n[BlackElo "210"]\n[TimeControl "600"]\n[EndDate "2026.12.27"]\n[EndTime "08:00:49"]\n[Link "https://www.chess.com/game/live/file-1"]\n\n1. e4 e5 2. Bc4 Nc6 3. Bxf7+ Kxf7 0-1\n`
  await page.locator('#pgn').setInputFiles({ name: 'm.pgn', mimeType: 'application/vnd.chess-pgn', buffer: Buffer.from(pgn) })
  await expect(page.locator('#app')).toContainText('未解析の対局: 0局', { timeout: 40_000 })
  await page.locator('#nav').getByText('対局').tap()
  await expect(page.locator('.games li')).toHaveCount(3)
})

test.describe('オフライン', () => {
  test.use({ serviceWorkers: 'allow' })
  test('一度開けば、通信なしでも起動できる', async ({ page, context }) => {
    await page.goto('/')
    await page.evaluate(() => navigator.serviceWorker.ready)
    await page.reload()
    await context.setOffline(true)
    await page.reload()
    await expect(page.getByRole('heading', { name: 'ミス復習' })).toBeVisible()
    expect(await page.evaluate(async () => (await fetch('engine/stockfish-19-lite-single.wasm')).ok)).toBe(true)
  })
})
