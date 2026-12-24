import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import EditorShell from '../../components/EditorShell';
import { ErrorNote, Icon, SectionLabel, StatTile } from '../../components/ui';
import {
  analyzeAudio,
  closeAudioContext,
  decodeArrayBuffer,
  getAudioContext,
  type AudioBufferLike,
  type AudioFeatures,
} from '../../engine/analyze/audio';
import { makeSampleSound } from '../../engine/analyze/samples';
import { buildSoundprintData, formatTime } from '../../engine/analyze/printData';
import type { RenderSettings } from '../../engine/types';
import { STUDIO_META, type StudioProps } from '../meta';
import { withAlpha } from '../../engine/palettes';

let waveColorsCache: { accent: string; ink: string; at: number } | null = null;

function waveColors(): { accent: string; ink: string } {
  const now = performance.now();
  if (waveColorsCache && now - waveColorsCache.at < 400) {
    return { accent: waveColorsCache.accent, ink: waveColorsCache.ink };
  }
  const cs = getComputedStyle(document.documentElement);
  const accent = cs.getPropertyValue('--accent').trim() || '#B4502E';
  const ink = cs.getPropertyValue('--ink').trim() || '#23201B';
  waveColorsCache = { accent, ink, at: now };
  return { accent, ink };
}

function LiveWave({ analyser, active }: { analyser: AnalyserNode | null; active: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!active || !analyser) return;
    let raf = 0;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const data = new Uint8Array(analyser.fftSize);

    const draw = () => {
      raf = requestAnimationFrame(draw);
      const wrap = canvas.parentElement;
      if (!wrap) return;
      const w = Math.max(60, wrap.clientWidth);
      const h = 64;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(w * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const colors = waveColors();
      ctx.strokeStyle = withAlpha(colors.ink, 0.16);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      ctx.stroke();

      analyser.getByteTimeDomainData(data);
      ctx.strokeStyle = colors.accent;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      const step = w / data.length;
      for (let i = 0; i < data.length; i++) {
        const v = (data[i] - 128) / 128;
        const x = i * step;
        const y = h / 2 + v * h * 0.46;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [active, analyser]);

  return (
    <div className="live-wave">
      <canvas ref={canvasRef} />
    </div>
  );
}

interface SoundprintProps extends StudioProps {
  active?: boolean;
}

export default function Soundprint({ onBack, onGalleryOpen, onSave, active = true }: SoundprintProps) {
  const meta = STUDIO_META.soundprint;
  const [settings, setSettings] = useState<RenderSettings>({
    styleId: 'strands',
    paletteId: 'dusk',
    formatId: 'square',
    bgMode: 'paper',
    frameMode: 'art',
    density: 1,
    ink: 1,
    variation: 0,
  });
  const [features, setFeatures] = useState<AudioFeatures | null>(null);
  const [source, setSource] = useState('');
  const [status, setStatus] = useState<'idle' | 'recording' | 'processing'>('idle');
  const [error, setError] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const [playing, setPlaying] = useState(false);
  const [playable, setPlayable] = useState(false);

  const streamRef = useRef<MediaStream | null>(null);
  const mediaSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const playbackRef = useRef<{ source: AudioBufferSourceNode } | null>(null);
  const audioBufferRef = useRef<AudioBuffer | null>(null);
  const mountedRef = useRef(true);
  const wasActiveRef = useRef(false);
  const startingRef = useRef(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<number | null>(null);
  const startRef = useRef(0);
  const elapsedRef = useRef(0);

  const data = useMemo(() => (features ? buildSoundprintData(features) : null), [features]);

  const releasePlayback = useCallback(() => {
    const current = playbackRef.current;
    playbackRef.current = null;
    if (!current) return;
    try {
      current.source.onended = null;
      current.source.stop();
    } catch {
      /* already stopped */
    }
    try {
      current.source.disconnect();
    } catch {
      /* already disconnected */
    }
  }, []);

  const stopPlayback = useCallback(() => {
    releasePlayback();
    setPlaying(false);
  }, [releasePlayback]);

  const toPlaybackBuffer = useCallback((buffer: AudioBufferLike): AudioBuffer | null => {
    try {
      if (typeof AudioBuffer !== 'undefined' && buffer instanceof AudioBuffer) return buffer;
      const ac = getAudioContext();
      const channels = Math.max(1, buffer.numberOfChannels || 1);
      const out = ac.createBuffer(channels, Math.max(1, buffer.length), buffer.sampleRate);
      for (let c = 0; c < channels; c++) {
        out.copyToChannel(buffer.getChannelData(c), c);
      }
      return out;
    } catch {
      return null;
    }
  }, []);

  const cleanupRecording = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const rec = recorderRef.current;
    recorderRef.current = null;
    if (rec) {
      rec.ondataavailable = null;
      rec.onerror = null;
      rec.onstop = null;
      try {
        if (rec.state !== 'inactive') rec.stop();
      } catch {
        /* recorder already stopped */
      }
    }
    chunksRef.current = [];
    if (mediaSourceRef.current) {
      try {
        mediaSourceRef.current.disconnect();
      } catch {
        /* already disconnected */
      }
      mediaSourceRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (mountedRef.current) setAnalyser(null);
  }, []);

  const finishBuffer = useCallback(
    async (label: string, buffer: AudioBufferLike) => {
      cleanupRecording();
      setStatus('processing');
      releasePlayback();
      setPlaying(false);
      await new Promise((r) => setTimeout(r, 40));
      if (!mountedRef.current || !wasActiveRef.current) return;
      try {
        const f = analyzeAudio(buffer);
        const playback = toPlaybackBuffer(buffer);
        audioBufferRef.current = playback;
        setPlayable(playback !== null);
        setFeatures(f);
        setSource(label);
        setError('');
      } catch {
        audioBufferRef.current = null;
        setPlayable(false);
        setError('Could not read that audio — it may be empty or corrupt.');
      }
      setStatus('idle');
    },
    [cleanupRecording, releasePlayback, toPlaybackBuffer],
  );

  const startPlayback = useCallback(async () => {
    const buffer = audioBufferRef.current;
    if (!buffer) return;
    releasePlayback();
    try {
      const ac = getAudioContext();
      if (ac.state === 'suspended') await ac.resume().catch(() => undefined);
      const source = ac.createBufferSource();
      source.buffer = buffer;
      source.connect(ac.destination);
      source.onended = () => {
        if (playbackRef.current?.source === source) {
          playbackRef.current = null;
          if (mountedRef.current) setPlaying(false);
        }
      };
      playbackRef.current = { source };
      setPlaying(true);
      source.start();
    } catch {
      playbackRef.current = null;
      setPlaying(false);
    }
  }, [releasePlayback]);

  const stopActiveSources = useCallback(() => {
    cleanupRecording();
    releasePlayback();
    if (mountedRef.current) {
      setPlaying(false);
      setStatus('idle');
      setElapsed(0);
      elapsedRef.current = 0;
    }
  }, [cleanupRecording, releasePlayback]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cleanupRecording();
      releasePlayback();
      audioBufferRef.current = null;
      closeAudioContext();
    };
  }, [cleanupRecording, releasePlayback]);

  useEffect(() => {
    if (active) {
      wasActiveRef.current = true;
      return;
    }
    if (!wasActiveRef.current) return;
    wasActiveRef.current = false;
    stopActiveSources();
    closeAudioContext();
  }, [active, stopActiveSources]);

  const startRecording = async () => {
    if (startingRef.current) return;
    setError('');
    if (typeof MediaRecorder === 'undefined') {
      setError('Recording is not supported in this browser. Upload an audio file instead.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Microphone capture is not available here. Upload an audio file instead.');
      return;
    }
    startingRef.current = true;
    cleanupRecording();
    releasePlayback();
    setPlaying(false);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current || !wasActiveRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      const ac = getAudioContext();
      if (ac.state === 'suspended') {
        await ac.resume().catch(() => undefined);
      }
      if (!mountedRef.current || !wasActiveRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        if (streamRef.current === stream) streamRef.current = null;
        return;
      }
      const src = ac.createMediaStreamSource(stream);
      const an = ac.createAnalyser();
      an.fftSize = 1024;
      an.smoothingTimeConstant = 0.55;
      src.connect(an);
      mediaSourceRef.current = src;
      setAnalyser(an);

      chunksRef.current = [];
      const rec = new MediaRecorder(stream);
      recorderRef.current = rec;
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onerror = () => {
        if (!mountedRef.current) return;
        setError('Recording failed. Please try again, or upload a file.');
        cleanupRecording();
        setStatus('idle');
      };
      rec.onstop = async () => {
        if (!mountedRef.current || !wasActiveRef.current) return;
        const chunks = chunksRef.current;
        chunksRef.current = [];
        const label = `Recording · ${formatTime(elapsedRef.current)}`;
        cleanupRecording();
        try {
          const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
          if (blob.size < 64) {
            setError('That recording was too short to read. Try a few seconds more.');
            setStatus('idle');
            return;
          }
          const ab = await blob.arrayBuffer();
          const buf = await decodeArrayBuffer(ab);
          await finishBuffer(label, buf);
        } catch {
          if (mountedRef.current && wasActiveRef.current) {
            setError("Couldn't decode that recording. Try uploading an audio file instead.");
            setStatus('idle');
          }
        }
      };
      startRef.current = performance.now();
      elapsedRef.current = 0;
      setElapsed(0);
      timerRef.current = window.setInterval(() => {
        const e = (performance.now() - startRef.current) / 1000;
        elapsedRef.current = e;
        setElapsed(e);
      }, 100);
      rec.start(250);
      setStatus('recording');
    } catch (err) {
      cleanupRecording();
      if (!mountedRef.current || !wasActiveRef.current) return;
      const name = (err as DOMException)?.name ?? '';
      if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
        setError(
          'Microphone access was denied. Allow it in your browser settings, or upload an audio file instead.',
        );
      } else if (name === 'NotFoundError' || name === 'OverconstrainedError') {
        setError('No microphone was found. Upload an audio file instead.');
      } else {
        setError('Could not start recording. Check your microphone and try again.');
      }
      setStatus('idle');
    } finally {
      startingRef.current = false;
    }
  };

  const stopRecording = () => {
    try {
      recorderRef.current?.stop();
    } catch {
      cleanupRecording();
      setStatus('idle');
    }
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    if (file.size === 0) {
      setError('That file is empty.');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setError('That file is larger than 20 MB. Try a shorter clip.');
      return;
    }
    cleanupRecording();
    releasePlayback();
    setPlaying(false);
    setStatus('processing');
    try {
      const ab = await file.arrayBuffer();
      const buf = await decodeArrayBuffer(ab);
      await finishBuffer(file.name, buf);
    } catch {
      if (mountedRef.current && wasActiveRef.current) {
        setError("Couldn't decode that file. Try a WAV, MP3, M4A, OGG or WebM audio clip.");
        setStatus('idle');
      }
    }
  };

  const loadSample = async () => {
    setError('');
    cleanupRecording();
    releasePlayback();
    setPlaying(false);
    await finishBuffer('Synthesized sample · in-browser', makeSampleSound(11));
  };

  const recording = status === 'recording';

  const controls = (
    <>
      <SectionLabel>Source</SectionLabel>
      <div className="source-row">
        {recording ? (
          <button type="button" className="btn btn-record btn-recording" onClick={stopRecording}>
            <span className="rec-square" aria-hidden="true" /> Stop · {formatTime(elapsed)}
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-record"
            onClick={startRecording}
            disabled={status === 'processing'}
          >
            <Icon name="mic" size={15} /> Record
          </button>
        )}
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => fileInputRef.current?.click()}
          disabled={recording || status === 'processing'}
        >
          <Icon name="upload" size={15} /> Upload audio
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={loadSample}
          disabled={recording || status === 'processing'}
        >
          <Icon name="wave" size={15} /> Use sample
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="audio/*,.wav,.mp3,.m4a,.ogg,.webm,.flac"
          onChange={onFile}
          hidden
        />
      </div>
      {features && (
        <div className="source-row">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => (playing ? stopPlayback() : void startPlayback())}
            disabled={!playable}
          >
            <Icon name={playing ? 'pause' : 'play'} size={15} /> {playing ? 'Stop playback' : 'Play sound'}
          </button>
        </div>
      )}

      {recording && (
        <div className="recording-box">
          <div className="recording-row">
            <span className="rec-dot" aria-hidden="true" />
            <span className="mono-note">Listening · {formatTime(elapsed)}</span>
          </div>
          <LiveWave analyser={analyser} active={recording} />
          <p className="hint">Nothing is uploaded — the analysis happens in this tab.</p>
        </div>
      )}

      {status === 'processing' && !recording && <div className="processing-note">Reading the sound…</div>}
      <ErrorNote>{error}</ErrorNote>

      {features && (
        <div className="feature-block">
          <SectionLabel>Measured</SectionLabel>
          <div className="stat-grid">
            <StatTile value={formatTime(features.duration)} label="Duration" />
            <StatTile
              value={`${Math.round(features.stats.intensity * 100)}%`}
              label="Energy"
            />
            <StatTile
              value={`${(features.stats.brightnessHz / 1000).toFixed(1)}k`}
              label="Brightness"
            />
            <StatTile value={features.stats.onsetCount} label="Onsets" />
            <StatTile
              value={`${Math.round(features.stats.variation * 100)}%`}
              label="Variation"
            />
          </div>
          <p className="source-note">
            <Icon name="wave" size={13} /> {source}
          </p>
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
      waitingText="Record or upload a sound to leave its print"
      onBack={onBack}
      onGalleryOpen={onGalleryOpen}
      onSaveToGallery={onSave}
    />
  );
}
