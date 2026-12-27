import type { Game } from '../core/types'
import { toGame, type ApiGame } from './chesscom'

/** chess.com の区分: 持ち時間 + 40手分の加算が 3分未満=bullet、10分未満=blitz、以上=rapid */
export function timeClassOf(tc: string): string {
  if (tc.includes('/')) return 'daily'
  const [base, inc] = tc.split('+').map(Number)
  const sec = base! + 40 * (inc ?? 0)
  return !Number.isFinite(sec) || !tc ? 'unknown' : sec < 180 ? 'bullet' : sec < 600 ? 'blitz' : 'rapid'
}

/** chess.com が配布する月別PGN(複数の対局)を読む。終了していない対局はAPI経由と同じ判定で除く */
export function gamesFromPgn(text: string, username: string): Game[] {
  return text.replace(/\r/g, '').split(/\n(?=\[Event )/).map((pgn): Game | null => {
    const tag = (n: string) => new RegExp(`^\\[${n} "([^"]*)"\\]`, 'm').exec(pgn)?.[1]
    const id = /^https:\/\/www\.chess\.com\/game\/.+\/([^/]+)$/.exec(tag('Link') ?? '')?.[1]
    const [white, black, result, date, time] = ['White', 'Black', 'Result', 'EndDate', 'EndTime'].map(tag)
    if (!id || !white || !black || !date || !time) return null
    const end = Date.parse(`${date.replaceAll('.', '-')}T${time}Z`)
    const res = (win: string) => (result === '1/2-1/2' ? 'agreed' : result === win ? 'win' : result === '*' ? '' : 'lose')
    const g: ApiGame = {
      uuid: id, pgn: pgn.trim(), end_time: Number.isNaN(end) ? undefined : end / 1000,
      time_control: tag('TimeControl') ?? '', time_class: timeClassOf(tag('TimeControl') ?? ''),
      rules: tag('Variant') ? 'variant' : 'chess',
      white: { username: white, rating: Number(tag('WhiteElo')), result: res('1-0') },
      black: { username: black, rating: Number(tag('BlackElo')), result: res('0-1') },
    }
    return toGame(g, username)
  }).filter((g) => g !== null)
}

/** 今月から遡った months か月分の、公式PGNのダウンロード先 */
export function monthlyPgnLinks(username: string, months: number, now: number): { month: string; url: string }[] {
  const d = new Date(now)
  return Array.from({ length: months }, (_, i) => {
    const month = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)).toISOString().slice(0, 7).replace('-', '/')
    return { month, url: `https://api.chess.com/pub/player/${encodeURIComponent(username.toLowerCase())}/games/${month}/pgn` }
  })
}
