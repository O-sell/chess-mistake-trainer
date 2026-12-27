// テスト用の合成棋譜を作る(実在の人の対局は使わない)。使い方: node scripts/make-fixtures.mjs
import { createRequire } from 'node:module'
import { writeFileSync } from 'node:fs'
import { Chess } from 'chess.js'
let seed = 7
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
let cb = () => {}
const sf = createRequire(import.meta.url)('stockfish')('lite-single', (l) => cb(l))
const wait = (cmd, re) => new Promise((r) => { cb = (l) => { const m = re.exec(l); if (m) r(m) }; sf.processCommand(cmd) })
await wait('uci', /^uciok/)
const clk = (s) => `[%clk 0:${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(1).padStart(4, '0')}]`
for (let g = 1; g <= 10; g++) {
  const c = new Chess()
  const t = { w: 600, b: 600 }
  c.setHeader('Event', 'Synthetic'); c.setHeader('White', 'student'); c.setHeader('Black', 'opponent')
  while (!c.isGameOver() && c.history().length < 100) {
    const side = c.turn()
    if (rnd() < 0.3) { const ms = c.moves(); c.move(ms[Math.floor(rnd() * ms.length)]) }
    else {
      sf.processCommand(`position fen ${c.fen()}`)
      const [, m] = await wait('go depth 4', /^bestmove (\S+)/)
      c.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] })
    }
    t[side] -= 1 + rnd() * 9
    c.setComment(clk(t[side]))
  }
  c.setHeader('Result', c.isCheckmate() ? (c.turn() === 'w' ? '0-1' : '1-0') : c.isGameOver() ? '1/2-1/2' : '1-0')
  writeFileSync(new URL(`../tests/fixtures/game${String(g).padStart(2, '0')}.pgn`, import.meta.url), c.pgn() + '\n')
}
sf.terminate()
process.exit(0)
