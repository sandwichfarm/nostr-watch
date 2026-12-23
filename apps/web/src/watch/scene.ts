import type { Geo, Station } from './model.ts'

export const kinds = ['checks', 'sweep', 'init', 'update', 'version'] as const
export type Kind = (typeof kinds)[number]
export type Scene = Kind | 'overview'

export interface Marker extends Station {
  tone: string // six-digit hex with leading #
}
/** A monitor's own measured open RTT for this relay, separate from the table median. */
export interface ReportMarker extends Marker {
  ms: number | null
}

export interface Row {
  url: string
  name: string
  geo: Geo | null
  network: string
  cc: string | null
  ms: number | null
  monitors: ReportMarker[]
}
export interface Frame {
  kind: Scene
  rows: Row[]
  chosen: Row | null
  monitor: Marker | null
  accent: string
  flat: boolean
  versionPoints: Geo[]
}
export interface EarthOptions {
  root: HTMLElement
  points: Geo[]
  monitors: Marker[]
  onSelect: (row: Row) => void
  onSatellite: (index: number) => void
}
