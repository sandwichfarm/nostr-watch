import { ScenePacing } from '../../../../apps/web/src/watch/pacing.ts';
import { traceRun } from '../../../../apps/web/src/watch/preferences.ts';
import { type Panel, present, scenes } from '../../../../apps/web/src/watch/presentation.ts';
import { GroupRotation, groupDuration } from '../../../../apps/web/src/watch/rotation.ts';
import { kinds, type Frame, type Kind, type Scene } from '../../../../apps/web/src/watch/scene.ts';
import type { Showing } from '../../../../apps/web/src/watch/programme.ts';
import type { Network } from './network.ts';
import type { Settings } from './settings.ts';

export class Playback {
  panel?: Panel;
  cursor = 0;
  playing = true;
  flat: boolean;
  trace: 'fibre' | 'projectile';
  groups: string[] = [];
  private left: number;
  private elapsed = 0;
  private duration = Infinity;
  private away = 0;
  private settle = 0;
  private after?: Kind;
  private rotation?: GroupRotation;
  private pacing: ScenePacing;
  private first = true;

  constructor(readonly data: Network, private settings: Settings, private render: (reset: boolean) => void) {
    this.flat = settings.projection === 'map';
    this.trace = settings.traces === 'fibre' ? 'fibre' : 'projectile';
    this.left = traceRun(settings);
    this.pacing = new ScenePacing(settings);
    for (const _ of data.recent) this.pacing.record();
  }

  get kind(): Scene { return this.panel?.kind ?? 'overview'; }
  get chosen() { return this.panel?.rows[this.cursor]; }
  get progress() { return this.rotation?.progress(this.elapsed) ?? this.elapsed / this.duration; }
  get director() { return this.data.programme.director; }

  frame(): Frame {
    const start = Math.floor(this.cursor / 5) * 5;
    return {
      kind: this.kind,
      rows: this.panel?.rows.slice(start, start + 5) ?? [],
      chosen: this.chosen ?? null, monitor: this.panel?.monitor ?? null,
      accent: scenes[this.kind].color, flat: this.flat,
      versionPoints: this.panel?.versionPoints ?? [],
    };
  }

  configure(next: Settings) {
    const old = this.settings;
    const elapsed = this.elapsed / this.duration;
    const progress = this.progress;
    this.settings = next;
    this.pacing.configure(next);
    if (this.panel) {
      this.rotation?.resize(next.sceneMultiplier / old.sceneMultiplier);
      this.duration = this.grouped() ? groupDuration(this.panel.rows.length, next)
        : this.duration * next.sceneMultiplier / old.sceneMultiplier;
      this.elapsed = this.duration * elapsed;
      this.plan(progress);
    }
    if (next.projection !== old.projection) this.flat = next.projection === 'auto' ? scenes[this.kind].flat : next.projection === 'map';
    if (next.traces !== 'auto') this.trace = next.traces;
    if (next.traces !== old.traces || next.traceMax !== old.traceMax || next.traceMin !== old.traceMin)
      this.left = traceRun(next);
    this.render(false);
  }

  private grouped() { return this.kind === 'checks' || this.kind === 'sweep'; }

  private plan(progress?: number) {
    const r = this.rotation;
    if (r) this.groups = r.plan(this.director.groups(r.kind), this.duration, this.elapsed, this.settings, progress);
  }

  private group(showing: Showing) {
    const seed = showing.kind === 'version' ? { ...this.data.seed, relays: this.data.relays() } : this.data.seed;
    this.panel = present(seed, showing, this.settings.batchSize);
    this.cursor = this.elapsed = 0;
    this.duration = this.grouped() ? groupDuration(this.panel.rows.length, this.settings)
      : this.pacing.seconds(showing.kind, this.panel.rows.length, this.director.count(showing.kind));
    if (this.rotation) {
      this.rotation.shown.add(showing.key);
      this.plan();
    } else {
      this.groups = this.grouped() ? this.data.programme.groups(showing.kind) : [];
    }
    this.render(true);
  }

  private start(showing?: Showing) {
    const next = showing?.kind ?? 'overview';
    if (next !== this.kind) {
      if (this.panel) {
        this.after = this.panel.kind;
        this.director.flush(this.panel.kind);
      }
      if (this.settings.projection === 'auto') this.flat = scenes[next].flat;
      if (showing && this.settings.traces === 'auto') {
        if (!this.left) this.flipTrace();
        this.left--;
      }
    }
    this.rotation = undefined;
    this.first = false;
    this.settle = 0;
    if (!showing) {
      this.elapsed = this.cursor = this.away = 0;
      this.duration = Infinity;
      this.groups = [];
      this.panel = undefined;
      this.render(true);
      return;
    }
    if (!showing.replay && (showing.kind === 'checks' || showing.kind === 'sweep')) {
      const budget = this.pacing.seconds(showing.kind, this.settings.batchSize, this.director.count(showing.kind));
      this.rotation = new GroupRotation(showing.kind, budget);
    }
    this.group(showing);
  }

  go(kind: Scene) {
    if (kind === 'overview') {
      this.playing = false;
      this.start();
      return;
    }
    const key = kind === 'checks' || kind === 'sweep' ? this.director.groups(kind)[0]?.key : undefined;
    this.start(this.data.programme.show(kind, key, this.settings.batchSize));
  }

  satellite(index: number) {
    const local = this.panel?.rows.findIndex(row => !row.geo) ?? -1;
    if (local >= 0) return this.select(local);
    const group = this.data.programme.satellite(index);
    if (!group) return;
    this.playing = false;
    this.start(group);
  }

  flipTrace() {
    this.trace = this.trace === 'fibre' ? 'projectile' : 'fibre';
    this.left = traceRun(this.settings);
  }

  page(delta: number) {
    if (!this.panel || this.groups.length < 2) return;
    const order = this.groups;
    const index = (order.indexOf(this.panel.key) + delta + order.length) % order.length;
    this.group(this.data.programme.show(this.panel.kind, order[index], this.settings.batchSize));
    this.groups = order;
  }

  skip(delta: number) {
    const index = this.panel ? kinds.indexOf(this.panel.kind) : delta > 0 ? -1 : 0;
    this.go(kinds[(index + delta + kinds.length) % kinds.length]);
  }

  select(index: number) {
    if (!this.panel?.rows[index]) return;
    this.playing = false;
    this.cursor = index;
    this.elapsed = this.duration * index / this.panel.rows.length;
    this.render(false);
  }

  record() { this.pacing.record(); }

  refresh() {
    if (this.panel && !this.panel.rows.length && this.director.count(this.panel.kind)) this.go(this.panel.kind);
    else if (!this.rotation && this.panel && this.grouped()) this.groups = this.data.programme.groups(this.panel.kind);
    else this.plan();
  }

  tick(seconds: number) {
    if (!this.playing) return;
    this.elapsed += seconds;
    if (!this.panel) {
      const next = this.director.next(this.after);
      // A fresh launch only needs the collection window. Later overviews
      // retain their full cooldown, including during sustained traffic.
      if (next && (this.settle += seconds) >= this.settings.settleSeconds &&
        (this.first || this.elapsed >= this.settings.overviewMinimum)) this.go(next);
      return;
    }
    this.away += seconds;
    if (this.elapsed >= this.duration) {
      const key = this.rotation?.finish(this.duration);
      if (key !== undefined) {
        this.group(this.data.programme.show(this.panel.kind, key, this.settings.batchSize));
        return;
      }
      const next = this.director.next(this.panel.kind);
      if (next && next !== this.kind && (!this.settings.overviewInterval || this.away < this.settings.overviewInterval))
        this.go(next);
      else this.start();
      return;
    }
    const index = Math.floor(this.elapsed / this.duration * this.panel.rows.length);
    if (index !== this.cursor) {
      this.cursor = index;
      this.render(false);
    }
  }
}
