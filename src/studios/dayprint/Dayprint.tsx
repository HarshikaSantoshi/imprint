import { useMemo, useRef, useState } from 'react';
import EditorShell from '../../components/EditorShell';
import { SectionLabel, StatTile } from '../../components/ui';
import MiniMotif from '../../components/MiniMotif';
import {
  CATEGORIES,
  CATEGORY_MAP,
  MOODS,
  SAMPLE_DAY,
  SAMPLE_MOOD,
  analyzeDay,
  formatMinutes,
  type CategoryId,
  type DayActivity,
  type MoodId,
} from '../../engine/analyze/day';
import { buildDayprintData } from '../../engine/analyze/printData';
import type { RenderSettings } from '../../engine/types';
import { STUDIO_META, type StudioProps } from '../meta';

function newId(): string {
  return `a${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
}

export default function Dayprint({ onBack, onGalleryOpen, onSave }: StudioProps) {
  const meta = STUDIO_META.dayprint;
  const [settings, setSettings] = useState<RenderSettings>({
    styleId: 'fluid',
    paletteId: 'terracotta',
    formatId: 'square',
    bgMode: 'paper',
    frameMode: 'art',
    density: 1,
    ink: 1,
    variation: 0,
  });
  const [activities, setActivities] = useState<DayActivity[]>(SAMPLE_DAY);
  const [mood, setMood] = useState<MoodId>(SAMPLE_MOOD);
  const nextFocusRef = useRef(false);

  const valid = useMemo(
    () => activities.some((a) => a.name.trim().length > 0 && a.minutes > 0),
    [activities],
  );
  const features = useMemo(() => analyzeDay({ activities, mood }), [activities, mood]);
  const data = useMemo(
    () => (valid ? buildDayprintData(features, mood) : null),
    [valid, features, mood],
  );

  const patchActivity = (id: string, patch: Partial<DayActivity>) => {
    setActivities((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  };

  const addActivity = () => {
    setActivities((prev) => [
      ...prev,
      { id: newId(), name: '', minutes: 30, category: 'work' },
    ]);
    nextFocusRef.current = true;
  };

  const removeActivity = (id: string) => {
    setActivities((prev) => prev.filter((a) => a.id !== id));
  };

  const stats = features.stats;
  const entries = Object.entries(stats.categoryMinutes).sort((a, b) => b[1] - a[1]);
  const topThread = entries.length > 0 ? CATEGORY_MAP[entries[0][0] as CategoryId]?.label ?? '—' : '—';

  const controls = (
    <>
      <SectionLabel>Mood of the day</SectionLabel>
      <div className="mood-grid" role="radiogroup" aria-label="Mood">
        {MOODS.map((m) => (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={mood === m.id}
            className={`mood-chip ${mood === m.id ? 'active' : ''}`}
            onClick={() => {
              setMood(m.id);
              setSettings((s) => ({ ...s, paletteId: m.palette }));
            }}
          >
            {m.label}
          </button>
        ))}
      </div>
      <p className="hint">Mood shapes the energy and restlessness of the composition, and suggests an ink.</p>

      <SectionLabel>Activities</SectionLabel>
      <div className="activity-list">
        {activities.map((a) => (
          <div key={a.id} className="activity-row">
            <MiniMotif
              motif={CATEGORY_MAP[a.category]?.motif ?? 'square'}
              colorIndex={CATEGORY_MAP[a.category]?.colorIndex ?? 0}
              paletteId={settings.paletteId}
            />
            <input
              type="text"
              className="activity-name"
              value={a.name}
              placeholder="What did you do?"
              onChange={(e) => patchActivity(a.id, { name: e.target.value })}
              aria-label="Activity name"
            />
            <input
              type="number"
              className="activity-min"
              min={5}
              max={720}
              step={5}
              value={a.minutes}
              onChange={(e) =>
                patchActivity(a.id, { minutes: Math.max(0, Math.min(720, Number(e.target.value) || 0)) })
              }
              aria-label="Minutes"
            />
            <select
              className="activity-cat"
              value={a.category}
              onChange={(e) => patchActivity(a.id, { category: e.target.value as CategoryId })}
              aria-label="Category"
            >
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-ghost btn-icon activity-remove"
              onClick={() => removeActivity(a.id)}
              aria-label={`Remove ${a.name || 'activity'}`}
            >
              ×
            </button>
          </div>
        ))}
      </div>
      <div className="source-row">
        <button type="button" className="btn btn-ghost" onClick={addActivity}>
          + Add activity
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => {
            setActivities(SAMPLE_DAY);
            setMood(SAMPLE_MOOD);
          }}
        >
          Load sample day
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => setActivities([])}
          disabled={activities.length === 0}
        >
          Clear
        </button>
      </div>
      <p className="source-note">{formatMinutes(stats.totalMinutes)} tracked across {stats.count} activities</p>

      {valid && (
        <div className="feature-block">
          <SectionLabel>Measured</SectionLabel>
          <div className="stat-grid">
            <StatTile value={formatMinutes(stats.totalMinutes)} label="Tracked" />
            <StatTile value={stats.count} label="Activities" />
            <StatTile
              value={stats.longestMinutes ? formatMinutes(stats.longestMinutes) : '—'}
              label="Longest"
            />
            <StatTile value={topThread} label="Top thread" />
          </div>
        </div>
      )}
    </>
  );

  return (
    <EditorShell
      studio={meta}
      data={data}
      settings={settings}
      onSettingsChange={(patch) => setSettings((s) => ({ ...s, ...patch }))}
      controls={controls}
      waitingText="Log a few hours of your day to leave its print"
      onBack={onBack}
      onGalleryOpen={onGalleryOpen}
      onSaveToGallery={onSave}
    />
  );
}
