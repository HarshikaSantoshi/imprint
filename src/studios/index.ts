import type { ArtSettings } from '../core/render'
import type { Features } from '../core/signature'
import { sampleSoundFeatures } from './soundprint'
import { sampleKeyFeatures } from './keyprint'
import { sampleDayFeatures } from './dayprint'
import { sampleWordFeatures } from './wordprint'

export type StudioId = 'soundprint' | 'keyprint' | 'dayprint' | 'wordprint'

export interface StudioMeta {
  id: StudioId
  index: string
  name: string
  medium: string
  tagline: string
  blurb: string
  inputNote: string
  /** false while in phase-2 prototyping; landing shows a quiet note */
  ready: boolean
  sampleFeatures: () => Features
  /** settings used for the landing-page entrance previews */
  previewSettings: Partial<ArtSettings>
}

export const STUDIOS: StudioMeta[] = [
  {
    id: 'soundprint',
    index: '01',
    name: 'Soundprint',
    medium: 'Microphone · 8 seconds',
    tagline: 'The room, held still.',
    blurb:
      'Give the studio eight seconds of your world — a hum, a voice, a street. The frequency shape of that moment becomes rings, ribbons or a measured grid.',
    inputNote: 'Nothing is recorded. Only averaged frequency numbers are kept, and they never leave this page.',
    ready: true,
    sampleFeatures: sampleSoundFeatures,
    previewSettings: { style: 'orbit', paletteId: 'terracotta' },
  },
  {
    id: 'keyprint',
    index: '02',
    name: 'Keyprint',
    medium: 'Keystrokes · a phrase',
    tagline: 'Your hands, in your rhythm.',
    blurb:
      'Type a phrase and let the studio read your cadence — the pauses, the speed, the paths your fingers travel across the keyboard.',
    inputNote: 'Keystroke timing and key positions are used locally; nothing is transmitted or stored.',
    ready: true,
    sampleFeatures: sampleKeyFeatures,
    previewSettings: { style: 'geometry', paletteId: 'slate' },
  },
  {
    id: 'dayprint',
    index: '03',
    name: 'Dayprint',
    medium: 'A date · a word',
    tagline: 'A day, drawn from the calendar.',
    blurb:
      'Choose a date and give it one word. Day-of-year, weekday and the digits of the date are folded into a calendar constellation.',
    inputNote: 'Pure arithmetic — no capture, no permissions.',
    ready: false,
    sampleFeatures: sampleDayFeatures,
    previewSettings: { style: 'orbit', paletteId: 'ochre' },
  },
  {
    id: 'wordprint',
    index: '04',
    name: 'Wordprint',
    medium: 'A word · a phrase',
    tagline: 'Letters, taken literally.',
    blurb:
      'A single word becomes form: letter values set the measure, vowel and consonant shapes set the tone. Every word draws its own portrait.',
    inputNote: 'Text is analysed locally, character by character. It is never sent anywhere.',
    ready: false,
    sampleFeatures: sampleWordFeatures,
    previewSettings: { style: 'flow', paletteId: 'madder' },
  },
]

export function getStudio(id: string): StudioMeta | undefined {
  return STUDIOS.find((s) => s.id === id)
}
