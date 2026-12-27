import { Chess } from 'chess.js'
import { uci } from './see'

export interface Ply { ply: number; fenBefore: string; fenAfter: string; uci: string; clockMs: number | null }

export function parseClock(comment: string | undefined): number | null {
  const m = /\[%clk (\d+):(\d+):(\d+(?:\.\d+)?)\]/.exec(comment ?? '')
  return m ? Math.round((Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000) : null
}

export function parsePgn(pgn: string): Ply[] {
  const chess = new Chess()
  chess.loadPgn(pgn)
  const comments = new Map(chess.getComments().map((c) => [c.fen, c.comment]))
  return chess.history({ verbose: true }).map((m, i) => ({
    ply: i + 1, fenBefore: m.before, fenAfter: m.after, uci: uci(m),
    clockMs: parseClock(comments.get(m.after)),
  }))
}
