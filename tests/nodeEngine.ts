import { createRequire } from 'node:module'
import { Engine } from '../src/core/engine'

const load = createRequire(import.meta.url)('stockfish')

export const startNodeEngine = () => Engine.start(() => {
  let cb: (l: string) => void = () => undefined
  const sf = load('lite-single', (l: string) => cb(l))
  return {
    send: (c) => sf.processCommand(c), onLine: (f) => { cb = f }, onError: () => undefined,
    close: () => sf.terminate(),
  }
})
