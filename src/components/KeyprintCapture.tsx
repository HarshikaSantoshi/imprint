import { useMemo, useRef, useState } from 'react'
import {
  KEY_SAMPLE_TEXT,
  keyClass,
  keystrokesToFeatures,
  sampleKeyEvents,
  type KeyEvent,
} from '../studios/keyprint'
import { median, type Features } from '../core/signature'

interface Props {
  onFeatures: (f: Features | null) => void
}

const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'])

export default function KeyprintCapture({ onFeatures }: Props) {
  const [text, setText] = useState('')
  const [count, setCount] = useState(0)
  const eventsRef = useRef<KeyEvent[]>([])

  const emit = (events: KeyEvent[]) => {
    setCount(events.length)
    onFeatures(keystrokesToFeatures(events))
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey || MODIFIERS.has(e.key)) return
    eventsRef.current = [...eventsRef.current, { key: e.key, code: e.code, t: performance.now() }]
    emit(eventsRef.current)
  }

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setText(e.target.value)
    if (e.target.value === '') {
      eventsRef.current = []
      emit([])
    }
  }

  const reset = () => {
    eventsRef.current = []
    setText('')
    emit([])
  }

  const useSample = () => {
    const events = sampleKeyEvents()
    eventsRef.current = events
    setText(KEY_SAMPLE_TEXT)
    emit(events)
  }

  const rhythm = useMemo(() => {
    const ev = eventsRef.current
    const deltas: number[] = []
    for (let i = 1; i < ev.length; i++) {
      deltas.push(Math.min(1600, Math.max(35, ev[i].t - ev[i - 1].t)))
    }
    return deltas.length ? Math.round(median(deltas)) : null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count])

  const oddKeys = useMemo(() => {
    const ev = eventsRef.current
    return ev.filter((e) => keyClass(e.key) === 1 || keyClass(e.key) === 3).length
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count])

  return (
    <div className="capture-panel">
      <p className="capture-blurb">
        Type a phrase in your own rhythm. Your pauses become the peaks, your
        speed becomes the tempo, and each key leaves a mark where your fingers
        travelled.
      </p>
      <textarea
        className="type-area"
        rows={3}
        value={text}
        placeholder="Type a phrase that means something to you…"
        onKeyDown={handleKeyDown}
        onChange={handleChange}
        spellCheck={false}
      />
      <div className="capture-actions">
        <span className="capture-stats label">
          {count > 0 ? `${count} keys · ${rhythm ?? '—'} ms median` : 'Awaiting keystrokes'}
          {oddKeys > 0 ? ` · ${oddKeys} punctuation` : ''}
        </span>
        <button type="button" className="btn btn-small" onClick={reset} disabled={!count && !text}>
          Reset
        </button>
        <button type="button" className="btn" onClick={useSample}>
          Use sample typing
        </button>
      </div>
      <p className="capture-note">
        Keystroke timing and key positions are read locally while you type;
        nothing is transmitted, stored or sent anywhere.
      </p>
    </div>
  )
}
