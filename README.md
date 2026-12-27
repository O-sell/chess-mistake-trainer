# ミス復習

自分の終わったチェスの対局を解析し、自分のミスから問題を作って復習する個人用Webアプリです。
サーバーはなく、棋譜の取得・解析・保存はすべてスマホのブラウザの中で行います。

> **このアプリ自体の学習効果は検証されていません。** 下の研究は設計の参考であり、効果の証明ではありません。

## 使い方
1. 公開したURLをスマホのChromeで開き、メニューから「ホーム画面に追加」を選びます。
2. chess.com のユーザー名を入れ、「新しい対局を取り込む」を押します。
   自動で取り込めないときは「ファイルから取り込む」で、chess.com公式の月別PGNを保存して選びます。
3. 解析が終わったら「復習を始める」を押します。
4. 記録はスマホの中だけにあります。「設定」からときどきバックアップを保存してください。

## フェアプレー
- 終了した対局だけを取り込みます。進行中の対局を取得・解析・表示する機能はありません。
- 対局画面と連動する機能(拡張機能、オーバーレイなど)は作りません。

## 開発
```
npm ci
npm run dev      # 開発サーバー
npm test         # 単体テスト(本物のStockfishを使う)
npm run lint
npm run build && npm run e2e   # スマホ幅375pxでの通しテスト
```
`main` に push すると、テストのあと GitHub Pages に公開されます(Settings → Pages → Source を「GitHub Actions」にしておく)。

閾値、解析時間、復習枚数は `src/core/config.ts` で変更できます。

| 場所 | 内容 |
|---|---|
| `src/core` | 分類、簡易SEE、解析、FSRS(画面に依存しない) |
| `src/data` | chess.com の取得、IndexedDB への保存、解析ジョブ |
| `src/ui` | 画面 |

### 判定ルール(Phase 1)
勝率の変換式は `src/core/winprob.ts` にあります。1手に複数が当てはまるときは、上から優先して問題にします。

| 種類 | 条件 |
|---|---|
| MISSED_MATE1 | 1手詰みがあったのに指さなかった |
| ALLOWED_MATE1 | 相手に1手詰みを許し、かつ避ける手があった |
| HANGING | 勝率が10ポイント以上低下し、SEEで駒損になり、エンジンの読み筋でもその駒が取られる |
| MISSED_FREE | 勝率が10ポイント以上低下し、エンジンの最善手がSEEで得をする駒取りだった |

1手詰み系は、すでに大差の局面でも学ぶ価値があるため、勝率の低下幅を問いません。

### 仕様上の制限
- ブラウザからは User-Agent を変更できないため、chess.com への連絡先は付きません。
- ETag / Last-Modified による再検証は、ブラウザのHTTPキャッシュに任せています。
- 解析はアプリを開いている間だけ進みます。

## 研究との対応
| 機能 | 参考にした研究 |
|---|---|
| 自分で考えてから答えを見る(検索練習) | Roediger & Karpicke 2006 |
| 間隔をあけた復習(分散学習) | Dunlosky et al. 2013 |
| 種類を混ぜた出題(Phase 3で対応) | Brunmair & Richter 2019 |
| 実戦の手と正解の比較 | Southwick et al. 2026(観察研究。要旨にある約3.6倍の学習効率は、意図的練習に近い活動全体の値で、ゲームレビュー単独の値ではない) |
| タダ取られ確認ドリル(Phase 2で対応) | Chase & Simon 1973、Gobet & Simon 1996 に基づく仮説 |

## 使用しているもの
| 名前 | ライセンス |
|---|---|
| [Stockfish.js 19.0.2](https://github.com/nmrugg/stockfish.js/tree/v19.0.2)(無改変。全文は `engine/Copying.txt` として同梱) | GPL-3.0 |
| chess.js | BSD-2-Clause |
| ts-fsrs、cm-chessboard | MIT |
| Dexie | Apache-2.0 |
| 駒画像(Cburnett、Rfc1394 作。shaack により改変) | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
