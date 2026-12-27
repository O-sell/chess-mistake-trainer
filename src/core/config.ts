/** 閾値はすべてここで変更できる。 */
export const config = {
  engine: {
    /** 1局面あたりの思考時間(ms)。depth を入れると固定深さが優先される */
    movetimeMs: 300,
    depth: undefined as number | undefined,
    /** カードの正解手を確定するための、全合法手を比べる深い探索(ms) */
    cardMovetimeMs: 1500,
  },
  classify: {
    /** この勝率(ポイント)以上落ちた手をミスとする。1手詰み系には適用しない */
    minWinprobDrop: 10,
    /** タダ取りとみなす最小の駒得(ポーン=1) */
    minGain: 1,
    /** 1手詰み系の重大度の下限(勝率低下が小さくても重大とみなす) */
    mateSeverityFloor: 50,
  },
  cards: { maxPerGame: 3, toleranceWinprob: 3 },
  review: { dailyLimit: 20, dailyNew: 5, easyMs: 10_000, goodMs: 30_000 },
  /** 問題化(解析)する時間区分 */
  timeClasses: ['rapid'],
  fetchMonths: 3,
}
export type Config = typeof config
