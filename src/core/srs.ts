import { createEmptyCard, fsrs, type Card as FsrsCard, type Grade } from 'ts-fsrs'
import type { Config } from './config'
import type { Card } from './types'

// fuzz(日数の揺らし)を切り、同じ入力なら必ず同じ期日になるようにする
const scheduler = fsrs({ enable_fuzz: false })
export type RatingValue = 1 | 2 | 3 | 4

const load = (json: string): FsrsCard => {
  const c = JSON.parse(json)
  return { ...c, due: new Date(c.due), last_review: c.last_review ? new Date(c.last_review) : undefined }
}
export const newState = (now: number) => JSON.stringify(createEmptyCard(new Date(now)))

export function schedule(state: string, rating: RatingValue, now: number): { fsrsState: string; dueAt: number } {
  const { card } = scheduler.next(load(state), new Date(now), rating as Grade)
  return { fsrsState: JSON.stringify(card), dueAt: card.due.getTime() }
}

/** 正誤と解答時間からの自動提案。1=Again 2=Hard 3=Good 4=Easy */
export function suggestRating(correct: boolean, responseMs: number, cfg: Config['review']): RatingValue {
  if (!correct) return 1
  if (responseMs <= cfg.easyMs) return 4
  return responseMs <= cfg.goodMs ? 3 : 2
}

export const startOfDay = (now: number) => new Date(now).setHours(0, 0, 0, 0)

/** 今出題できるカード。今日すでに解いたカードの再出題は、1日の上限に数えない */
export function buildQueue(cards: Card[], seenToday: Set<number>, now: number, cfg: Config['review']): Card[] {
  const today = startOfDay(now)
  const due = cards.filter((c) => c.introducedAt !== null && c.dueAt <= now).sort((a, b) => a.dueAt - b.dueAt)
  let room = Math.max(0, cfg.dailyLimit - seenToday.size)
  const again = due.filter((c) => seenToday.has(c.id!))
  const review = due.filter((c) => !seenToday.has(c.id!)).slice(0, room)
  room -= review.length
  const introduced = cards.filter((c) => c.introducedAt !== null && c.introducedAt >= today).length
  const fresh = cards.filter((c) => c.introducedAt === null)
    .slice(0, Math.min(room, Math.max(0, cfg.dailyNew - introduced)))
  return [...again, ...review, ...fresh]
}
