import { Engine } from '../core/engine'

let current: Promise<Engine> | null = null

/** エンジンは最初に必要になったときに1つだけ起動する。失敗したら次回やり直す */
export function getEngine(): Promise<Engine> {
  current ??= Engine.start(() => {
    const w = new Worker(new URL('engine/stockfish-19-lite-single.js', document.baseURI))
    return {
      send: (c) => w.postMessage(c),
      onLine: (cb) => { w.onmessage = (e) => String(e.data).split('\n').forEach(cb) },
      onError: (cb) => {
        w.onerror = (e) => { current = null; cb(new Error(e.message || 'Workerを起動できません')) }
      },
      close: () => w.terminate(),
    }
  }).catch((e) => { current = null; throw e })
  return current
}
