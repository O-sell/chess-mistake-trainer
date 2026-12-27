import type { Color, Game } from '../core/types'

export class FetchError extends Error {}
export interface HttpDeps {
  fetch: typeof fetch
  sleep: (ms: number) => Promise<void>
}
const browserDeps: HttpDeps = {
  fetch: (...a) => fetch(...a),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
}
const MAX_RETRIES = 5
/** 応答を読めない通信エラーは、待っても直らないことが多いので早めに諦める */
const MAX_NETWORK_RETRIES = 3
const BASE = 'https://api.chess.com/pub/player/'

/**
 * 429・5xx・通信エラーは指数バックオフで再試行する。
 * cache: 'no-cache' により、ETag / Last-Modified を使った再検証はブラウザのHTTPキャッシュが行う。
 * (自前で If-None-Match を付けるとCORSのプリフライトが必要になるため。User-Agentはブラウザでは変更できない)
 */
export async function getJson(url: string, deps: HttpDeps = browserDeps): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    let res: Response | null = null
    try {
      res = await deps.fetch(url, { cache: 'no-cache', signal: AbortSignal.timeout(30_000) })
    } catch {
      // 429の応答にCORSヘッダーがないと、ここに通信エラーとして現れる
    }
    if (res?.ok) return res.json()
    if (res?.status === 404) throw new FetchError('ユーザーが見つかりません。ユーザー名を確認してください。')
    if (res && res.status !== 429 && res.status < 500) throw new FetchError(`chess.comが応答を拒否しました(${res.status})。下の「ファイルから取り込む」を使ってください。`)
    if (attempt >= (res ? MAX_RETRIES : MAX_NETWORK_RETRIES)) {
      throw new FetchError(res?.status === 429
        ? 'chess.comの回数制限に達しました。数分待ってからやり直してください。'
        : 'chess.comから自動で取得できませんでした。通信状況を確認するか、下の「ファイルから取り込む」を使ってください。')
    }
    const retryAfter = Number(res?.headers.get('retry-after')) * 1000
    await deps.sleep(Math.min(60_000, Math.max(retryAfter || 0, 1000 * 2 ** attempt)))
  }
}

interface ApiPlayer { username: string; rating: number; result: string }
export interface ApiGame {
  url?: string; uuid?: string; pgn?: string; time_class?: string; time_control?: string
  end_time?: number; rules?: string; white?: ApiPlayer; black?: ApiPlayer
}
const DRAWS = ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient']

/** フェアプレー: 終了時刻と確定した結果の両方がある対局だけを「終了」とみなす */
export function isFinished(g: ApiGame): boolean {
  return !!g.end_time && !!g.white?.result && !!g.black?.result && !!g.pgn && /\[Result "(1-0|0-1|1\/2-1\/2)"\]/.test(g.pgn)
}

export function toGame(g: ApiGame, username: string): Game | null {
  if (!isFinished(g) || g.rules !== 'chess') return null
  const me = username.toLowerCase()
  const color: Color | null =
    g.white!.username.toLowerCase() === me ? 'w' : g.black!.username.toLowerCase() === me ? 'b' : null
  const siteGameId = g.uuid ?? g.url
  if (!color || !siteGameId) return null
  const [mine, opp] = color === 'w' ? [g.white!, g.black!] : [g.black!, g.white!]
  return {
    site: 'chess.com', siteGameId, timeClass: g.time_class ?? 'unknown', timeControl: g.time_control ?? '',
    color, result: mine.result === 'win' ? 'win' : DRAWS.includes(mine.result) ? 'draw' : 'loss',
    myRating: mine.rating, oppRating: opp.rating, pgn: g.pgn!, playedAt: g.end_time! * 1000, analyzedAt: null,
  }
}

export interface SyncStore {
  addGames(games: Game[]): Promise<number>
  getFetchedAt(month: string): Promise<number | null>
  setFetchedAt(month: string, at: number): Promise<void>
}

/** 直近 months か月(今月を含む)を直列に取得する。新しく追加した対局数を返す */
export async function syncChessCom(
  username: string, months: number, now: number, store: SyncStore,
  deps: HttpDeps = browserDeps, onProgress?: (text: string) => void,
): Promise<number> {
  if (!/^[A-Za-z0-9_-]{2,50}$/.test(username)) throw new FetchError('ユーザー名の形式が正しくありません。')
  const user = username.toLowerCase()
  const d = new Date(now)
  const oldest = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - months + 1, 1)).toISOString().slice(0, 7).replace('-', '/')
  onProgress?.('対局の一覧を取得しています')
  const list = (await getJson(`${BASE}${user}/games/archives`, deps)) as { archives?: string[] }
  const targets = (list.archives ?? [])
    .map((u) => /\/games\/(\d{4}\/\d{2})$/.exec(u)?.[1])
    .filter((m): m is string => !!m && m >= oldest)
    .sort()
  let added = 0
  for (const month of targets) {
    const [y, m] = month.split('/').map(Number)
    const settled = Date.UTC(y!, m!, 2) // 翌月2日。これ以降に取得済みなら内容はもう変わらない
    const key = `${user}:${month}`
    if (((await store.getFetchedAt(key)) ?? 0) >= settled) continue
    onProgress?.(`${month} の対局を取得しています`)
    const body = (await getJson(`${BASE}${user}/games/${month}`, deps)) as { games?: ApiGame[] }
    added += await store.addGames((body.games ?? []).map((g) => toGame(g, user)).filter((g) => g !== null))
    await store.setFetchedAt(key, now)
  }
  return added
}
