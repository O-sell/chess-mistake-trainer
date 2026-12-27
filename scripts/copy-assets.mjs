// node_modules から配信用の素材(エンジンと盤面)を public/ に写す
import { cpSync, mkdirSync } from 'node:fs'
const copy = (from, to) => cpSync(`node_modules/${from}`, `public/${to}`, { recursive: true })
mkdirSync('public/engine', { recursive: true })
for (const f of ['bin/stockfish-19-lite-single.js', 'bin/stockfish-19-lite-single.wasm', 'Copying.txt']) copy(`stockfish/${f}`, `engine/${f.split('/').pop()}`)
// staunty.svg は非商用限定(CC BY-NC-SA)なので含めない
copy('cm-chessboard/assets/pieces/standard.svg', 'board/pieces/standard.svg')
for (const f of ['markers/markers.svg', 'arrows/arrows.svg']) copy(`cm-chessboard/assets/extensions/${f}`, `board/extensions/${f}`)
