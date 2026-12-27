import type { MistakeType } from '../src/core/types'
/** 手作り局面。[説明, FEN, 指した手, 最善手, 相手の応手, 期待する種類(含まれるべきもの)] */
export type Case = [string, string, string, string, string, MistakeType]
export const positives: Case[] = [
  ['守られたポーンをクイーンで取る', 'r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3', 'h5e5', 'f1c4', 'c6e5', 'HANGING'],
  ['ナイトの利きにクイーンを出す', 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2', 'd8g5', 'b8c6', 'f3g5', 'HANGING'],
  ['当たりのナイトを放置', 'rnbqkbnr/ppp1pppp/8/8/3pP3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 0 3', 'a2a3', 'c3e2', 'd4c3', 'HANGING'],
  ['守りのある所へルークを入れる', '3r2k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', 'd1d7', 'd1d8', 'd8d7', 'HANGING'],
  ['ビショップをポーンの利きに置く', 'r1bqkbnr/pppp1pp1/2n4p/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4', 'c4e6', 'd2d4', 'd7e6', 'HANGING'],
  ['守りはあるが安い駒に取られる', 'rn1qkbnr/ppp1pppp/8/3p1b2/3P4/8/PPP1PPPP/RNBQKBNR w KQkq - 2 3', 'd1d3', 'c1f4', 'f5d3', 'HANGING'],
  ['タダのクイーンを取らない', 'rnb1kbnr/pppp1ppp/8/4p1q1/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', 'd2d3', 'f3g5', 'g5d8', 'MISSED_FREE'],
  ['タダのクイーンを取らない(黒・王手)', 'r1bqkbnr/pppp1ppp/2n5/4Q3/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 0 3', 'f8e7', 'c6e5', 'e5g7', 'MISSED_FREE'],
  ['タダのルークを取らない', '3r2k1/3R1ppp/8/8/8/8/5PPP/6K1 b - - 0 1', 'h7h6', 'd8d7', 'd7d8', 'MISSED_FREE'],
  ['ポーンでナイトを取らない', 'rnbqkb1r/pppppppp/8/8/4n3/3P4/PPP2PPP/RNBQKBNR w KQkq - 0 3', 'g1f3', 'd3e4', 'e4f6', 'MISSED_FREE'],
  ['ポーンでビショップを取らない', 'r1bqkbnr/pppp1pp1/2n1B2p/4p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 1 4', 'a7a6', 'd7e6', 'e6b3', 'MISSED_FREE'],
  ['フールズメイト', 'rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2', 'g2g4', 'e2e4', 'd8h4', 'ALLOWED_MATE1'],
  ['スカラーズメイトを見落とす', 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3', 'g8f6', 'g7g6', 'h5f7', 'ALLOWED_MATE1'],
  ['バックランク(白)', '3r2k1/5ppp/8/8/8/8/R4PPP/6K1 w - - 0 1', 'a2a7', 'h2h3', 'd8d1', 'ALLOWED_MATE1'],
  ['バックランク(黒)', '6k1/r4ppp/8/8/8/8/5PPP/3R2K1 b - - 0 1', 'a7a2', 'h7h6', 'd1d8', 'ALLOWED_MATE1'],
  ['クイーンとルークの詰み筋', '6k1/5ppp/8/8/8/8/1q3PPP/3QR1K1 b - - 0 1', 'b2a2', 'h7h6', 'd1d8', 'ALLOWED_MATE1'],
  ['フールズメイトを逃す', 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2', 'd7d5', 'd8h4', 'd2d3', 'MISSED_MATE1'],
  ['スカラーズメイトを逃す', 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4', 'd2d3', 'h5f7', 'f6h5', 'MISSED_MATE1'],
  ['バックランクを逃す(白)', '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', 'g2g3', 'd1d8', 'h7h6', 'MISSED_MATE1'],
  ['バックランクを逃す(黒)', '3r2k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1', 'h7h6', 'd8d1', 'g2g3', 'MISSED_MATE1'],
  ['クイーンの詰みを逃す', '7k/8/6K1/8/8/8/8/1Q6 w - - 0 1', 'b1c1', 'b1b8', 'h8g8', 'MISSED_MATE1'],
]
/** ミスではない手。[説明, FEN, 指した手, 最善手, 相手の応手] */
export const negatives: [string, string, string, string, string][] = [
  ['クイーンの対等な交換', 'rnbqkbnr/ppp2ppp/8/4p3/4P3/8/PPP2PPP/RNBQKBNR w KQkq - 0 4', 'd1d8', 'd1d8', 'e8d8'],
  ['守られた駒は当たっていても問題ない', 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2', 'b8c6', 'b8c6', 'f1b5'],
  ['初手 e4', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'e2e4', 'e2e4', 'e7e5'],
  ['守られたポーンを取らないのは正しい', 'r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3', 'f1c4', 'g1f3', 'g7g6'],
  ['タダの駒を取った', 'rnb1kbnr/pppp1ppp/8/4p1q1/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', 'f3g5', 'f3g5', 'd7d5'],
  ['別の手でも1手詰みにした', '4k3/R7/8/8/8/8/8/1R2K3 w - - 0 1', 'b1b8', 'b1b8', ''],
]
