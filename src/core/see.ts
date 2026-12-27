import { Chess, type Move } from 'chess.js'

export const PIECE_VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 }
export const uci = (m: Move) => m.from + m.to + (m.promotion ?? '')
export const toMove = (u: string) => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] })

const captureValue = (m: Move) =>
  PIECE_VALUE[m.captured!]! + (m.promotion ? PIECE_VALUE[m.promotion]! - 1 : 0)

/** sq での取り合いを最善に続けたときの、手番側の駒得(取らない選択もできるので0以上) */
function exchange(chess: Chess, sq: string): number {
  const caps = chess.moves({ verbose: true }).filter((m) => m.captured && m.to === sq)
  if (!caps.length) return 0
  // 一番安い駒から取る。合法手だけを使うのでピンやX線も正しく扱われる
  caps.sort((a, b) => PIECE_VALUE[a.piece]! - PIECE_VALUE[b.piece]! || captureValue(b) - captureValue(a))
  const m = caps[0]!
  chess.move(m)
  const gain = captureValue(m) - exchange(chess, sq)
  chess.undo()
  return Math.max(0, gain)
}

export interface FreeCapture { uci: string; square: string; piece: string; gain: number }

/**
 * 手番側が取って得をする駒の一覧(簡易SEE)。
 * 守りのない駒と、守られていても交換すると相手が損する駒の両方を含む。
 */
export function freeCaptures(fen: string, minGain = 1): FreeCapture[] {
  const chess = new Chess(fen)
  const out: FreeCapture[] = []
  for (const m of chess.moves({ verbose: true })) {
    if (!m.captured) continue
    chess.move(m)
    const gain = captureValue(m) - exchange(chess, m.to)
    chess.undo()
    if (gain >= minGain) {
      // アンパッサンでは取られる駒のマスが移動先と異なる
      const square = m.isEnPassant() ? m.to[0]! + m.from[1]! : m.to
      out.push({ uci: uci(m), square, piece: m.captured, gain })
    }
  }
  return out.sort((a, b) => b.gain - a.gain)
}

export function mateInOne(fen: string): string[] {
  return new Chess(fen).moves({ verbose: true }).filter((m) => m.san.endsWith('#')).map(uci)
}

export function legalMoves(fen: string): string[] {
  return new Chess(fen).moves({ verbose: true }).map(uci)
}

export function fenAfter(fen: string, move: string): string {
  const c = new Chess(fen)
  c.move(toMove(move))
  return c.fen()
}

export function san(fen: string, move: string): string {
  return new Chess(fen).move(toMove(move)).san
}
