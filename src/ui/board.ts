import { Chess } from 'chess.js'
import { Chessboard, INPUT_EVENT_TYPE } from 'cm-chessboard/src/Chessboard.js'
import { ARROW_TYPE, Arrows } from 'cm-chessboard/src/extensions/arrows/Arrows.js'
import { MARKER_TYPE, Markers } from 'cm-chessboard/src/extensions/markers/Markers.js'
import { PromotionDialog } from 'cm-chessboard/src/extensions/promotion-dialog/PromotionDialog.js'
import 'cm-chessboard/assets/chessboard.css'
import 'cm-chessboard/assets/extensions/arrows/arrows.css'
import 'cm-chessboard/assets/extensions/markers/markers.css'
import 'cm-chessboard/assets/extensions/promotion-dialog/promotion-dialog.css'

/** 1手だけ指せる盤面。onMove は1回しか呼ばれない */
export function createBoard(el: HTMLElement, fen: string, onMove: (uci: string) => void) {
  const turn = fen.split(' ')[1]
  const chess = new Chess(fen)
  const board = new Chessboard(el, {
    position: fen, orientation: turn, assetsUrl: new URL('board/', document.baseURI).href,
    style: { cssClass: 'default', pieces: { file: 'pieces/standard.svg' }, animationDuration: 150 },
    extensions: [
      { class: Markers, props: { autoMarkers: MARKER_TYPE.square } }, { class: Arrows }, { class: PromotionDialog },
    ],
  })
  let done = false
  const finish = (uci: string) => {
    if (done) return
    done = true
    board.disableMoveInput()
    onMove(uci)
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- ライブラリに型定義がない
  board.enableMoveInput((e: any) => {
    if (e.type === INPUT_EVENT_TYPE.moveInputStarted) {
      const moves = chess.moves({ square: e.squareFrom, verbose: true })
      board.addLegalMovesMarkers(moves)
      return moves.length > 0
    }
    if (e.type === INPUT_EVENT_TYPE.validateMoveInput) {
      const m = chess.moves({ verbose: true }).filter((x) => x.from === e.squareFrom && x.to === e.squareTo)
      if (!m.length) return false
      if (!m[0]!.promotion) {
        // ライブラリが入力の後始末を終えてから採点する
        setTimeout(() => finish(e.squareFrom + e.squareTo))
        return true
      }
      setTimeout(() => board.showPromotionDialog(e.squareTo, turn, (r: { piece?: string }) => {
        if (r.piece) finish(e.squareFrom + e.squareTo + r.piece[1])
        else board.setPosition(fen)
      }))
      return true
    }
    if (e.type === INPUT_EVENT_TYPE.moveInputCanceled || e.type === INPUT_EVENT_TYPE.moveInputFinished) board.removeLegalMovesMarkers()
    return undefined
  }, turn)
  return {
    reveal(good: string, played: string) {
      done = true
      board.disableMoveInput()
      board.removeMarkers()
      board.setPosition(fen)
      board.addArrow(ARROW_TYPE.danger, played.slice(0, 2), played.slice(2, 4))
      board.addArrow(ARROW_TYPE.success, good.slice(0, 2), good.slice(2, 4))
    },
    destroy: () => board.destroy(),
  }
}
