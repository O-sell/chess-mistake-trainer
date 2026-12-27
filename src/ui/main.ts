import './style.css'
import { config } from '../core/config'
import { san } from '../core/see'
import { buildQueue, schedule, suggestRating, type RatingValue } from '../core/srs'
import type { Card, MistakeType } from '../core/types'
import { runAnalysis, pendingGames } from '../data/analysisJob'
import { syncChessCom } from '../data/chesscom'
import { gamesFromPgn, monthlyPgnLinks } from '../data/pgnImport'
import { AppDb, exportBackup, getSetting, importBackup, recordReview, seenToday, setSetting, syncStore } from '../data/db'
import { createBoard } from './board'
import { getEngine } from './browserEngine'
import { explain, LABEL, PROMPT } from './explain'

const db = new AppDb()
const app = document.querySelector<HTMLElement>('#app')!
const nav = document.querySelector<HTMLElement>('#nav')!

type Child = Node | string | null | false
function h(tag: string, attrs: Record<string, unknown> = {}, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener)
    else if (typeof v === 'boolean') el.toggleAttribute(k, v)
    else el.setAttribute(k, String(v))
  }
  el.append(...children.filter((c): c is Node | string => !!c))
  return el
}
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

// ---- 取得と解析(画面を移動しても続く) ----
const job = { running: false, cancel: false, text: '', ratio: 0, error: '', }
let paintJob = () => undefined as void

async function work(sync: boolean) {
  if (job.running) return
  Object.assign(job, { running: true, cancel: false, text: '準備しています', ratio: 0, error: '' })
  void render()
  // 解析は画面がついている間だけ進むため、自動消灯を止める(対応していなければ何もしない)
  let lock: WakeLockSentinel | undefined
  const keepAwake = async () => {
    if (document.visibilityState !== 'visible') return
    try { lock = await navigator.wakeLock?.request('screen') } catch { /* 省電力中などは取得できない */ }
  }
  // 別のアプリに移ると解除されるため、戻ってきたら取り直す
  document.addEventListener('visibilitychange', keepAwake)
  await keepAwake()
  try {
    if (sync) {
      const user = (await getSetting<string>(db, 'chesscom'))!
      const added = await syncChessCom(user, config.fetchMonths, Date.now(), syncStore(db), undefined, (t) => { job.text = t; paintJob() })
      job.text = `新しい対局: ${added}局`
      paintJob()
    }
    if ((await pendingGames(db, config.timeClasses)).length) {
      const r = await runAnalysis(db, await getEngine(), config, (p) => {
        job.text = `解析中: ${p.game} / ${p.games}局目`
        job.ratio = p.done / p.total
        paintJob()
      }, () => job.cancel)
      if (r.failed) job.error = `${r.failed}局は棋譜を読み取れなかったため、飛ばしました。`
    }
  } catch (e) {
    job.error = message(e)
  } finally {
    job.running = false
    document.removeEventListener('visibilitychange', keepAwake)
    await lock?.release().catch(() => undefined)
    if (view === 'home' || view === 'games') void render()
  }
}

// ---- 画面 ----
type View = 'home' | 'review' | 'games' | 'settings'
let view: View = 'home'
let cleanup = () => undefined as void
let renderId = 0
const TABS: [View, string][] = [['home', 'ホーム'], ['review', '復習'], ['games', '対局'], ['settings', '設定']]

async function queue(): Promise<Card[]> {
  const now = Date.now()
  return buildQueue(await db.cards.toArray(), await seenToday(db, now), now, config.review)
}

async function go(v: View) {
  view = v
  await render()
  scrollTo(0, 0)
}

async function render() {
  const id = ++renderId
  const screen = await { home, review, games, settings }[view]()
  if (id !== renderId) return // 描画を待つ間に別の画面へ移った
  cleanup()
  cleanup = screen.cleanup ?? (() => undefined)
  app.replaceChildren(...screen.nodes)
  screen.mounted?.()
  nav.replaceChildren(...TABS.map(([v, t]) =>
    h('button', { onclick: () => go(v), ...(v === view ? { 'aria-current': 'page' } : {}) }, t)))
}
interface Screen { nodes: Node[]; mounted?: () => void; cleanup?: () => void }

function usernameForm(current: string, submit: string): HTMLElement {
  const input = h('input', { id: 'user', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false', required: true, pattern: '[A-Za-z0-9_\\-]{2,50}', value: current }) as HTMLInputElement
  return h('form', {
    onsubmit: async (e: Event) => {
      e.preventDefault()
      await setSetting(db, 'chesscom', input.value.trim())
      await go('home')
    },
  }, h('label', { for: 'user' }, 'chess.com のユーザー名'), input, h('button', { class: 'primary' }, submit))
}

/** 自動取得が chess.com 側で拒否されたときの予備の経路 */
function fileImport(user: string, open: boolean): HTMLElement {
  const status = h('p', { role: 'status' })
  const file = h('input', { type: 'file', id: 'pgn', multiple: true, accept: '.pgn,application/vnd.chess-pgn,application/x-chess-pgn,text/plain,application/octet-stream' }) as HTMLInputElement
  file.addEventListener('change', async () => {
    const picked = [...(file.files ?? [])]
    if (!picked.length) return
    try {
      const found = (await Promise.all(picked.map((f) => f.text()))).flatMap((t) => gamesFromPgn(t, user))
      if (!found.length) throw new Error(`${user} の終了した対局が見つかりませんでした。`)
      const added = await syncStore(db).addGames(found)
      if (added) void work(false)
      else status.textContent = '新しい対局はありませんでした。'
    } catch (e) { status.textContent = message(e) }
    file.value = ''
  })
  return h('details', { open }, h('summary', {}, 'ファイルから取り込む'),
    h('p', {}, '自動で取り込めないときは、月ごとの棋譜を保存してから選んでください。'),
    h('div', { class: 'row' }, ...monthlyPgnLinks(user, config.fetchMonths, Date.now()).map(({ month, url }) =>
      h('a', { class: 'button', href: url, target: '_blank', rel: 'noopener' }, `${month} を保存`))),
    h('label', { for: 'pgn' }, '保存した棋譜ファイル'), file, status)
}

async function home(): Promise<Screen> {
  const user = await getSetting<string>(db, 'chesscom')
  if (!user) {
    return { nodes: [h('h1', {}, 'ミス復習'), h('p', {}, '終わった対局を解析して、自分のミスから問題を作ります。'), usernameForm('', 'はじめる')] }
  }
  const [q, pending, total] = [await queue(), (await pendingGames(db, config.timeClasses)).length, await db.cards.count()]
  const text = h('p', { role: 'status' })
  const bar = h('progress', { max: 1 }) as HTMLProgressElement
  const paint = () => { text.textContent = job.text; bar.value = job.ratio }
  return {
    // 前の画面の後始末が済んでから登録する(先に登録すると後始末で消される)
    mounted: () => { paintJob = paint; paint() },
    nodes: [
      h('h1', {}, 'ミス復習'),
      h('section', {},
        h('p', { class: 'big' }, h('strong', { id: 'due' }, String(q.length)), ' 枚'),
        h('p', {}, q.length ? '今日の復習が残っています。' : total ? '今出せる復習はありません。' : 'まだ問題がありません。対局を取り込んでください。'),
        q.length > 0 && h('button', { class: 'primary', onclick: () => go('review') }, '復習を始める')),
      h('section', {},
        h('h2', {}, '対局の取り込みと解析'),
        h('p', {}, `未解析の対局: ${pending}局(ラピッドのみ)`),
        job.running && text, job.running && bar,
        !!job.error && h('p', { class: 'error', role: 'alert' }, job.error),
        job.running
          ? h('button', { onclick: (e: Event) => { job.cancel = true; (e.target as HTMLButtonElement).disabled = true } }, '止める')
          : h('div', { class: 'row' },
            h('button', { onclick: () => work(true) }, '新しい対局を取り込む'),
            pending > 0 && h('button', { onclick: () => work(false) }, '解析を続ける')),
        h('p', { class: 'note' }, '解析はこのアプリを開いている間だけ進みます。途中で閉じても、続きから再開できます。'),
        !job.running && fileImport(user, !!job.error)),
    ],
    cleanup: () => { paintJob = () => undefined },
  }
}

const RATINGS: [RatingValue, string][] = [[1, 'もう一度'], [2, '難しい'], [3, 'できた'], [4, '簡単']]
function interval(ms: number): string {
  const min = Math.round(ms / 60_000)
  if (min < 60) return `${Math.max(1, min)}分後`
  return min < 1440 ? `${Math.round(min / 60)}時間後` : `${Math.round(min / 1440)}日後`
}

async function review(): Promise<Screen> {
  const q = await queue()
  const card = q[0]
  if (!card) {
    const next = await db.cards.orderBy('dueAt').filter((c) => c.introducedAt !== null && c.dueAt > Date.now()).first()
    return {
      nodes: [h('h1', {}, '復習'), h('p', {}, '今出せる復習はありません。'),
        next ? h('p', {}, `次の復習は約${interval(next.dueAt - Date.now())}です。`) : '' as unknown as Node,
        h('button', { onclick: () => go('home') }, 'ホームに戻る')].filter(Boolean),
    }
  }
  const mistake = (await db.mistakes.get(card.mistakeId!))!
  const played = (await db.moves.get(mistake.moveId))!.moveUci
  const boardEl = h('div', { id: 'board' })
  const panel = h('div', { id: 'panel' })
  let board: ReturnType<typeof createBoard>
  let started = 0

  const answer = (uci: string | null) => {
    const responseMs = Math.round(performance.now() - started)
    const correct = uci !== null && card.solutionUciList.includes(uci)
    const suggested = suggestRating(correct, responseMs, config.review)
    const good = correct ? uci! : card.solutionUciList[0]!
    board.reveal(good, played)
    const now = Date.now()
    const others = card.solutionUciList.filter((m) => m !== good).slice(0, 4).map((m) => san(card.fen, m))
    panel.replaceChildren(
      h('p', { class: correct ? 'verdict ok' : 'verdict ng', role: 'status' }, correct ? '正解です' : '不正解です'),
      h('dl', {},
        h('dt', {}, '正解の手'), h('dd', { class: 'ok' }, san(card.fen, good) + (others.length ? `(ほかに ${others.join('、')})` : '')),
        ...(uci && !correct ? [h('dt', {}, '今の解答'), h('dd', {}, san(card.fen, uci))] : []),
        h('dt', {}, '実戦の手'), h('dd', { class: 'ng' }, san(card.fen, played))),
      h('p', {}, explain(card.fen, played, mistake)),
      h('p', { class: 'note' }, '次に出す時期を選んでください。枠の付いたものが自動提案です。'),
      h('div', { class: 'ratings' }, ...RATINGS.map(([r, label]) => h('button', {
        class: r === suggested ? 'suggested' : '',
        onclick: async (e: Event) => {
          (e.currentTarget as HTMLElement).parentElement!.querySelectorAll('button').forEach((b) => { b.disabled = true })
          await recordReview(db, card, { answeredUci: uci, correct, responseMs, rating: r }, Date.now())
          await go('review')
        },
      }, label, h('small', {}, interval(schedule(card.fsrsState, r, now).dueAt - now))))))
  }
  panel.append(h('button', { onclick: () => answer(null) }, 'わからない'))
  return {
    nodes: [
      h('p', { class: 'note' }, `残り ${q.length}枚 ・ ${card.fen.split(' ')[1] === 'w' ? '白' : '黒'}番`),
      h('p', { id: 'prompt' }, PROMPT[card.theme]), boardEl, panel,
    ],
    mounted: () => { board = createBoard(boardEl, card.fen, answer); started = performance.now() },
    cleanup: () => board?.destroy(),
  }
}

async function games(): Promise<Screen> {
  const list = (await db.games.orderBy('playedAt').reverse().toArray()).filter((g) => config.timeClasses.includes(g.timeClass)).slice(0, 100)
  const items = await Promise.all(list.map(async (g) => {
    const ids = (await db.moves.where('[gameId+ply]').between([g.id!, 0], [g.id!, Infinity]).primaryKeys()) as number[]
    const counts = new Map<MistakeType, number>()
    for (const m of await db.mistakes.where('moveId').anyOf(ids).toArray()) counts.set(m.type, (counts.get(m.type) ?? 0) + 1)
    return h('li', {},
      h('span', {}, `${new Date(g.playedAt).toLocaleDateString('ja-JP')} ${g.color === 'w' ? '白' : '黒'} ${{ win: '勝ち', loss: '負け', draw: '引き分け' }[g.result]}`),
      h('span', { class: 'note' }, `自分 ${g.myRating} / 相手 ${g.oppRating}`),
      h('span', { class: 'note' }, !g.analyzedAt ? '未解析' : counts.size ? [...counts].map(([t, n]) => `${LABEL[t]} ${n}`).join('、') : '対象のミスなし'))
  }))
  return { nodes: [h('h1', {}, '対局'), items.length ? h('ul', { class: 'games' }, ...items) : h('p', {}, 'まだ対局がありません。')] }
}

async function settings(): Promise<Screen> {
  const status = h('p', { role: 'status' })
  const file = h('input', { type: 'file', id: 'restore', accept: 'application/json,.json' }) as HTMLInputElement
  file.addEventListener('change', async () => {
    const f = file.files?.[0]
    if (!f) return
    if (job.running) { status.textContent = '解析を止めてから復元してください。'; file.value = ''; return }
    if (!confirm('今のデータをすべて消して、バックアップの内容に置き換えます。よろしいですか？')) { file.value = ''; return }
    try { await importBackup(db, await f.text()); status.textContent = '復元しました。' } catch (e) { status.textContent = message(e) }
    file.value = ''
  })
  return {
    nodes: [
      h('h1', {}, '設定'),
      h('section', {}, usernameForm((await getSetting<string>(db, 'chesscom')) ?? '', '保存')),
      h('section', {}, h('h2', {}, 'バックアップ'),
        h('p', {}, '記録はこのスマホの中だけにあります。ブラウザのデータを消すと失われるため、ときどき保存してください。'),
        h('button', {
          onclick: async () => {
            const url = URL.createObjectURL(new Blob([await exportBackup(db, Date.now())], { type: 'application/json' }))
            h('a', { href: url, download: `chess-backup-${new Date().toLocaleDateString('sv-SE')}.json` }).click()
            setTimeout(() => URL.revokeObjectURL(url), 10_000)
          },
        }, 'バックアップを保存'),
        h('label', { for: 'restore' }, 'バックアップから復元'), file, status),
      h('section', {}, h('h2', {}, 'このアプリについて'),
        h('p', {}, '終了した対局だけを扱います。対局中は使わないでください。学習効果は検証されていません。'),
        h('p', { class: 'note' }, '解析: Stockfish.js 19(',
          h('a', { href: './engine/Copying.txt' }, 'GPL-3.0'), '、', h('a', { href: 'https://github.com/nmrugg/stockfish.js/tree/v19.0.2' }, 'ソース'),
          ')。盤面: cm-chessboard(MIT)。駒: Cburnett ほか(',
          h('a', { href: 'https://creativecommons.org/licenses/by-sa/3.0/' }, 'CC BY-SA 3.0'), ')。'),
        h('p', { class: 'note' }, `版: ${__BUILD__}`)),
    ],
  }
}

void navigator.storage?.persist?.()
render().catch((e) => app.replaceChildren(h('p', { class: 'error', role: 'alert' }, `起動できませんでした: ${message(e)}`)))
