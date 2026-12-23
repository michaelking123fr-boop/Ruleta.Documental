import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Download,
  Eye,
  EyeOff,
  Play,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Film,
  X,
} from 'lucide-react';
import {
  ARCHIVE_CASES,
  createInitialSoundMap,
  SOUND_DEFS,
  SoundKey,
  SoundMap,
  VideoFormat,
} from './data/cases';
import {
  decodeAudioFile,
  ensureAudioRunning,
  getAudioContext,
  ScheduledTimelineHandle,
  scheduleFullSoundtrack,
  triggerSingleSound,
} from './lib/audioEngine';
import {
  bakeGrayscaleImage,
  getCanvasDimensions,
  renderRouletteFrame,
} from './lib/canvasRenderer';
import { computeTotalSteps, getStartIndexForWinner, TIMELINE } from './lib/timeline';
import { exportRouletteVideo, ExportResult } from './lib/videoExporter';

interface UploadedPhotoEntry {
  canvas: HTMLCanvasElement;
  previewUrl: string;
  fileName: string;
}

function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    img.src = url;
  });
}

export default function App() {
  // Core roulette controls (defaults per user request: 6s, 9:16 vertical, manual winner)
  const [winnerIndex, setWinnerIndex] = useState<number>(0);
  const [durationSec, setDurationSec] = useState<number>(6);
  const [format, setFormat] = useState<VideoFormat>('9:16');

  // Optional thematic background
  const [bgPhoto, setBgPhoto] = useState<UploadedPhotoEntry | null>(null);
  const [bgVisible, setBgVisible] = useState<boolean>(true);
  const [bgOpacity, setBgOpacity] = useState<number>(0.35);

  // Per-case photos
  const [cardPhotos, setCardPhotos] = useState<Record<string, UploadedPhotoEntry | null>>({});

  // Audio slots (default synthesized via Web Audio; optional custom MP3/WAV per slot)
  const [sounds, setSounds] = useState<SoundMap>(() => createInitialSoundMap());

  // Playback & timeline state
  const [currentTimeSec, setCurrentTimeSec] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  // Export state
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportProgress, setExportProgress] = useState<number>(0);
  const [lastExport, setLastExport] = useState<ExportResult | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const playStartWallRef = useRef<number>(0);
  const playStartOffsetRef = useRef<number>(0);
  const audioHandleRef = useRef<ScheduledTimelineHandle | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);

  const photoInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const soundInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const bgInputRef = useRef<HTMLInputElement | null>(null);

  // Keep a lookup map of HTMLCanvasElement per case id for renderer
  const drawFrame = useCallback(
    (tSec: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dims = getCanvasDimensions(format);
      if (canvas.width !== dims.width || canvas.height !== dims.height) {
        canvas.width = dims.width;
        canvas.height = dims.height;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const photoMap: Record<string, HTMLCanvasElement | null> = {};
      for (const item of ARCHIVE_CASES) {
        photoMap[item.id] = cardPhotos[item.id]?.canvas ?? null;
      }

      renderRouletteFrame(ctx, {
        cases: ARCHIVE_CASES,
        winnerIndex,
        tSec,
        durationSec,
        format,
        cardPhotos: photoMap,
        bgPhoto: bgPhoto?.canvas ?? null,
        bgVisible,
        bgOpacity,
      });
    },
    [bgOpacity, bgPhoto, bgVisible, cardPhotos, durationSec, format, winnerIndex]
  );

  // Redraw preview whenever settings change or timeline is scrubbed (when paused)
  useEffect(() => {
    if (!isPlaying) {
      drawFrame(currentTimeSec);
    }
  }, [currentTimeSec, drawFrame, isPlaying]);

  // Ensure Google Fonts (Oswald & Special Elite) paint crisply once loaded
  useEffect(() => {
    let active = true;
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (active && !isPlaying) {
          drawFrame(currentTimeSec);
        }
      });
    }
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [format]);

  const stopPlayback = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioHandleRef.current) {
      audioHandleRef.current.stop();
      audioHandleRef.current = null;
    }
    setIsPlaying(false);
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopPlayback();
      exportAbortRef.current?.abort();
    };
  }, [stopPlayback]);

  // Revoke last export URL when replaced or unmounted
  useEffect(() => {
    return () => {
      if (lastExport?.url) {
        URL.revokeObjectURL(lastExport.url);
      }
    };
  }, [lastExport]);

  const handlePlay = async () => {
    if (isPlaying) {
      stopPlayback();
      return;
    }
    setFeedbackError(null);

    const startOffset = currentTimeSec >= durationSec - 0.05 ? 0 : currentTimeSec;
    playStartOffsetRef.current = startOffset;

    try {
      const ctx = getAudioContext();
      await ensureAudioRunning(ctx);
      const startIdx = getStartIndexForWinner(winnerIndex, ARCHIVE_CASES.length);
      const totalSteps = computeTotalSteps(
        winnerIndex,
        startIdx,
        ARCHIVE_CASES.length,
        durationSec
      );
      audioHandleRef.current = scheduleFullSoundtrack(
        ctx,
        ctx.destination,
        sounds,
        durationSec,
        totalSteps,
        startOffset
      );
    } catch {
      // Allow silent visual playback if browser blocks audio context
    }

    playStartWallRef.current = performance.now();
    setIsPlaying(true);

    const step = () => {
      const elapsedSec =
        playStartOffsetRef.current + (performance.now() - playStartWallRef.current) / 1000;
      const clamped = Math.min(durationSec, elapsedSec);
      drawFrame(clamped);
      setCurrentTimeSec(clamped);

      if (elapsedSec < durationSec) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        rafRef.current = null;
        if (audioHandleRef.current) {
          audioHandleRef.current.stop();
          audioHandleRef.current = null;
        }
        setIsPlaying(false);
      }
    };

    rafRef.current = requestAnimationFrame(step);
  };

  const handleScrub = (val: number) => {
    if (isPlaying) stopPlayback();
    setCurrentTimeSec(val);
  };

  const handleCardPhotoUpload = async (caseId: string, file: File | undefined) => {
    if (!file) return;
    setFeedbackError(null);
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await loadImageElement(objectUrl);
      const baked = bakeGrayscaleImage(img, 960);
      setCardPhotos((prev) => {
        const old = prev[caseId];
        if (old?.previewUrl) URL.revokeObjectURL(old.previewUrl);
        return {
          ...prev,
          [caseId]: {
            canvas: baked,
            previewUrl: objectUrl,
            fileName: file.name,
          },
        };
      });
    } catch {
      URL.revokeObjectURL(objectUrl);
      setFeedbackError('No se pudo cargar esa imagen. Prueba con JPG, PNG o WebP.');
    }
  };

  const handleClearCardPhoto = (caseId: string) => {
    setCardPhotos((prev) => {
      const old = prev[caseId];
      if (old?.previewUrl) URL.revokeObjectURL(old.previewUrl);
      return { ...prev, [caseId]: null };
    });
    const inp = photoInputRefs.current[caseId];
    if (inp) inp.value = '';
  };

  const handleBgPhotoUpload = async (file: File | undefined) => {
    if (!file) return;
    setFeedbackError(null);
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await loadImageElement(objectUrl);
      const baked = bakeGrayscaleImage(img, 1920);
      setBgPhoto((prev) => {
        if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
        return {
          canvas: baked,
          previewUrl: objectUrl,
          fileName: file.name,
        };
      });
      setBgVisible(true);
    } catch {
      URL.revokeObjectURL(objectUrl);
      setFeedbackError('No se pudo cargar la imagen de fondo.');
    }
  };

  const handleClearBgPhoto = () => {
    setBgPhoto((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
    if (bgInputRef.current) bgInputRef.current.value = '';
  };

  const handleSoundUpload = async (key: SoundKey, file: File | undefined) => {
    if (!file) return;
    setFeedbackError(null);
    try {
      const buffer = await decodeAudioFile(file);
      setSounds((prev) => ({
        ...prev,
        [key]: {
          ...prev[key],
          enabled: true,
          fileName: file.name,
          buffer,
        },
      }));
    } catch {
      setFeedbackError('No se pudo leer ese audio. Usa un archivo MP3 o WAV válido.');
    }
  };

  const handleClearSound = (key: SoundKey) => {
    setSounds((prev) => ({
      ...prev,
      [key]: {
        ...prev[key],
        fileName: null,
        buffer: null,
      },
    }));
    const inp = soundInputRefs.current[key];
    if (inp) inp.value = '';
  };

  const handleToggleSound = (key: SoundKey) => {
    setSounds((prev) => ({
      ...prev,
      [key]: {
        ...prev[key],
        enabled: !prev[key].enabled,
      },
    }));
  };

  const triggerDownload = (result: ExportResult) => {
    const a = document.createElement('a');
    a.href = result.url;
    a.download = result.fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleExport = async () => {
    if (isExporting) {
      exportAbortRef.current?.abort();
      return;
    }

    stopPlayback();
    setFeedbackError(null);
    setExportProgress(0);
    setIsExporting(true);

    const controller = new AbortController();
    exportAbortRef.current = controller;

    const photoMap: Record<string, HTMLCanvasElement | null> = {};
    for (const item of ARCHIVE_CASES) {
      photoMap[item.id] = cardPhotos[item.id]?.canvas ?? null;
    }

    try {
      const result = await exportRouletteVideo({
        cases: ARCHIVE_CASES,
        winnerIndex,
        durationSec,
        format,
        cardPhotos: photoMap,
        bgPhoto: bgPhoto?.canvas ?? null,
        bgVisible,
        bgOpacity,
        sounds,
        onProgress: (p) => setExportProgress(p),
        signal: controller.signal,
      });

      setLastExport(result);
      triggerDownload(result);
      setCurrentTimeSec(durationSec);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo exportar el video.';
      if (msg !== 'Exportación cancelada.') {
        setFeedbackError(msg);
      }
    } finally {
      setIsExporting(false);
      exportAbortRef.current = null;
    }
  };

  const winner = ARCHIVE_CASES[winnerIndex];
  const uploadedCount = ARCHIVE_CASES.filter((c) => Boolean(cardPhotos[c.id])).length;
  const revealSec = (TIMELINE.REVEAL_AT * durationSec).toFixed(2);

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden bg-[#0C0C0C] text-[#EDEDE8] flex flex-col">
      {/* Compact single-row monochrome studio header */}
      <header className="shrink-0 h-14 px-6 border-b border-[#2A2A2A] flex items-center justify-between gap-6">
        <h1 className="font-display text-lg font-semibold tracking-[0.14em] uppercase whitespace-nowrap shrink-0">
          Archivo de Misterios
        </h1>
        <div className="hidden sm:flex items-center gap-3 text-xs text-[#B8B8B8] tabular-nums whitespace-nowrap">
          <span>{format}</span>
          <span aria-hidden="true" className="text-[#6E6E6E]">·</span>
          <span>{durationSec} s</span>
          <span aria-hidden="true" className="text-[#6E6E6E]">·</span>
          <span>{uploadedCount}/7 fotos</span>
        </div>
      </header>

      {/* Main two-column workspace: Live Canvas Stage + Clean Scrollable Controls */}
      <main className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_420px]">
        {/* Left: Live preview stage */}
        <section className="flex flex-col items-center justify-between p-4 sm:p-6 min-h-0 border-b lg:border-b-0 lg:border-r border-[#2A2A2A] bg-[#0C0C0C]">
          {/* Responsive canvas frame sized strictly within viewport height */}
          <div className="flex-1 min-h-0 w-full flex items-center justify-center">
            <div
              className={`relative bg-[#0C0C0C] border border-[#2A2A2A] shadow-2xl overflow-hidden ${
                format === '9:16'
                  ? 'h-[62vh] lg:h-[calc(100vh-225px)] max-h-[820px] aspect-[9/16]'
                  : 'w-full max-w-[820px] max-h-[calc(100vh-225px)] aspect-[16/9]'
              }`}
            >
              <canvas
                ref={canvasRef}
                className="w-full h-full block"
                aria-label="Vista previa de la ruleta Archivo de Misterios"
              />
            </div>
          </div>

          {/* Minimal playback bar & primary actions */}
          <div className="w-full max-w-[760px] pt-4 shrink-0 space-y-3">
            {/* Timeline scrubber */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-[#B8B8B8] tabular-nums">
                <span>
                  {currentTimeSec.toFixed(2)} s / {durationSec.toFixed(2)} s
                </span>
                <button
                  type="button"
                  onClick={() => handleScrub(TIMELINE.REVEAL_AT * durationSec + 0.35)}
                  className="text-[#B8B8B8] hover:text-[#EDEDE8] underline underline-offset-4 transition-colors whitespace-nowrap"
                >
                  Ver revelación ({revealSec} s)
                </button>
              </div>
              <input
                type="range"
                min={0}
                max={durationSec}
                step={0.01}
                value={currentTimeSec}
                onChange={(e) => handleScrub(parseFloat(e.target.value))}
                className="archive-slider"
                aria-label="Posición de la línea de tiempo"
              />
            </div>

            {/* Action buttons */}
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={handlePlay}
                disabled={isExporting}
                className="h-10 px-6 bg-[#EDEDE8] text-[#0C0C0C] font-medium text-sm hover:bg-[#B8B8B8] disabled:opacity-40 transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isPlaying ? (
                  <>
                    <Square className="w-4 h-4 fill-current" />
                    Detener
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 fill-current" />
                    Reproducir
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleExport}
                className="h-10 px-6 bg-[#2A2A2A] text-[#EDEDE8] border border-[#6E6E6E] font-medium text-sm hover:bg-[#3A3A3A] transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isExporting ? (
                  <>
                    <X className="w-4 h-4" />
                    Cancelar ({Math.round(exportProgress * 100)} %)
                  </>
                ) : (
                  <>
                    <Film className="w-4 h-4" />
                    Exportar video
                  </>
                )}
              </button>

              {lastExport && !isExporting && (
                <button
                  type="button"
                  onClick={() => triggerDownload(lastExport)}
                  className="h-10 px-4 text-[#B8B8B8] hover:text-[#EDEDE8] text-xs inline-flex items-center gap-1.5 border border-[#2A2A2A] hover:border-[#6E6E6E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Descargar {lastExport.extension.toUpperCase()}
                </button>
              )}
            </div>

            {feedbackError && (
              <p className="text-center text-xs text-[#EDEDE8] bg-[#2A2A2A] px-3 py-2">
                {feedbackError}
              </p>
            )}
          </div>
        </section>

        {/* Right: Single clean scrollable control column (no extra tabs) */}
        <aside className="min-h-0 overflow-y-auto divide-y divide-[#2A2A2A] bg-[#0C0C0C]">
          {/* 1. Video settings: winner selector, duration, format */}
          <div className="p-5 space-y-4">
            <h2 className="font-display text-sm tracking-[0.12em] uppercase text-[#B8B8B8]">
              Ajustes
            </h2>

            {/* Manual winner selector */}
            <div className="space-y-1.5">
              <label
                htmlFor="winner-select"
                className="block text-xs text-[#B8B8B8]"
              >
                Ficha ganadora
              </label>
              <select
                id="winner-select"
                value={winnerIndex}
                onChange={(e) => {
                  const idx = Number(e.target.value);
                  setWinnerIndex(idx);
                  if (isPlaying) stopPlayback();
                }}
                className="w-full h-10 px-3 bg-[#171717] border border-[#2A2A2A] text-sm text-[#EDEDE8] focus:outline-none focus:border-[#EDEDE8] cursor-pointer"
              >
                {ARCHIVE_CASES.map((item, idx) => (
                  <option key={item.id} value={idx}>
                    {item.code} — {item.name}
                  </option>
                ))}
              </select>
              <p className="text-xs text-[#6E6E6E] leading-relaxed font-typewriter">
                {winner.meta}
              </p>
            </div>

            {/* Duration control */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="duration-slider" className="text-[#B8B8B8]">
                  Duración exacta
                </label>
                <span className="text-[#EDEDE8] tabular-nums">{durationSec} segundos</span>
              </div>
              <input
                id="duration-slider"
                type="range"
                min={4}
                max={12}
                step={1}
                value={durationSec}
                onChange={(e) => {
                  const d = Number(e.target.value);
                  if (isPlaying) stopPlayback();
                  setDurationSec(d);
                  setCurrentTimeSec((prev) => Math.min(prev, d));
                }}
                className="archive-slider"
              />
            </div>

            {/* Format segmented toggle */}
            <div className="space-y-1.5">
              <span className="block text-xs text-[#B8B8B8]">Formato</span>
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#171717] border border-[#2A2A2A]">
                {(['9:16', '16:9'] as VideoFormat[]).map((fmt) => {
                  const active = format === fmt;
                  return (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => {
                        if (isPlaying) stopPlayback();
                        setFormat(fmt);
                      }}
                      className={`h-9 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-[#EDEDE8] text-[#0C0C0C]'
                          : 'text-[#B8B8B8] hover:text-[#EDEDE8]'
                      }`}
                    >
                      {fmt === '9:16' ? 'Vertical 9:16' : 'Horizontal 16:9'}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 2. Optional thematic background */}
          <div className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm tracking-[0.12em] uppercase text-[#B8B8B8]">
                Fondo temático (opcional)
              </h2>
              <button
                type="button"
                onClick={() => setBgVisible((v) => !v)}
                disabled={!bgPhoto}
                title={bgVisible ? 'Ocultar fondo' : 'Mostrar fondo'}
                className="text-xs text-[#B8B8B8] hover:text-[#EDEDE8] disabled:opacity-35 inline-flex items-center gap-1.5 cursor-pointer"
              >
                {bgVisible ? (
                  <>
                    <Eye className="w-3.5 h-3.5" />
                    Visible
                  </>
                ) : (
                  <>
                    <EyeOff className="w-3.5 h-3.5" />
                    Oculto
                  </>
                )}
              </button>
            </div>

            <div className="flex items-center gap-3">
              <div className="w-16 h-11 shrink-0 bg-[#171717] border border-[#2A2A2A] overflow-hidden flex items-center justify-center">
                {bgPhoto ? (
                  <img
                    src={bgPhoto.previewUrl}
                    alt="Fondo temático"
                    referrerPolicy="no-referrer"
                    className={`w-full h-full object-cover grayscale transition-opacity ${
                      bgVisible ? 'opacity-100' : 'opacity-30'
                    }`}
                  />
                ) : (
                  <span className="text-[10px] text-[#6E6E6E] uppercase tracking-wider">
                    Archivo
                  </span>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <p className="text-xs text-[#EDEDE8] truncate">
                  {bgPhoto ? bgPhoto.fileName : 'Sin foto (textura y líneas de estatura)'}
                </p>
                <div className="flex items-center gap-2 mt-1.5">
                  <input
                    ref={bgInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleBgPhotoUpload(e.target.files?.[0])}
                  />
                  <button
                    type="button"
                    onClick={() => bgInputRef.current?.click()}
                    className="h-7 px-2.5 text-xs bg-[#171717] border border-[#2A2A2A] text-[#EDEDE8] hover:border-[#6E6E6E] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Upload className="w-3 h-3" />
                    {bgPhoto ? 'Cambiar' : 'Subir fondo'}
                  </button>
                  {bgPhoto && (
                    <button
                      type="button"
                      onClick={handleClearBgPhoto}
                      aria-label="Quitar fondo temático"
                      className="h-7 w-7 flex items-center justify-center text-[#6E6E6E] hover:text-[#EDEDE8] border border-[#2A2A2A] cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {bgPhoto && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="bg-opacity" className="text-[#B8B8B8]">
                    Opacidad del fondo
                  </label>
                  <span className="text-[#EDEDE8] tabular-nums">
                    {Math.round(bgOpacity * 100)} %
                  </span>
                </div>
                <input
                  id="bg-opacity"
                  type="range"
                  min={0.1}
                  max={0.65}
                  step={0.01}
                  value={bgOpacity}
                  onChange={(e) => setBgOpacity(parseFloat(e.target.value))}
                  className="archive-slider"
                />
              </div>
            )}
          </div>

          {/* 3. Photos per case (7 slots) */}
          <div className="p-5 space-y-3">
            <div className="flex items-baseline justify-between">
              <h2 className="font-display text-sm tracking-[0.12em] uppercase text-[#B8B8B8]">
                Fotos de las fichas
              </h2>
              <span className="text-xs text-[#6E6E6E] tabular-nums">
                {uploadedCount} de 7
              </span>
            </div>

            <div className="divide-y divide-[#1F1F1F]">
              {ARCHIVE_CASES.map((item, idx) => {
                const entry = cardPhotos[item.id] ?? null;
                const isWinner = idx === winnerIndex;
                return (
                  <div
                    key={item.id}
                    className="py-2.5 flex items-center gap-3 first:pt-1 last:pb-0"
                  >
                    <div
                      className={`w-10 h-12 shrink-0 bg-[#171717] border overflow-hidden flex items-center justify-center ${
                        isWinner ? 'border-[#EDEDE8]' : 'border-[#2A2A2A]'
                      }`}
                    >
                      {entry ? (
                        <img
                          src={entry.previewUrl}
                          alt={item.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover object-top grayscale"
                        />
                      ) : (
                        <span className="font-display text-base text-[#6E6E6E]">?</span>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-[#EDEDE8] truncate">
                        <span className="font-typewriter text-[#B8B8B8] mr-1.5">
                          {item.code}
                        </span>
                        {item.name}
                      </p>
                      <p className="text-[11px] text-[#6E6E6E] truncate mt-0.5">
                        {entry ? entry.fileName : 'Silueta con signo ?'}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <input
                        ref={(el) => {
                          photoInputRefs.current[item.id] = el;
                        }}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) =>
                          handleCardPhotoUpload(item.id, e.target.files?.[0])
                        }
                      />
                      <button
                        type="button"
                        onClick={() => photoInputRefs.current[item.id]?.click()}
                        className="h-8 px-2.5 text-xs bg-[#171717] border border-[#2A2A2A] text-[#EDEDE8] hover:border-[#6E6E6E] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                      >
                        <Upload className="w-3 h-3" />
                        {entry ? 'Cambiar' : 'Subir'}
                      </button>
                      {entry && (
                        <button
                          type="button"
                          onClick={() => handleClearCardPhoto(item.id)}
                          aria-label={`Quitar foto de ${item.name}`}
                          className="h-8 w-8 flex items-center justify-center text-[#6E6E6E] hover:text-[#EDEDE8] border border-[#2A2A2A] cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 4. Sound slots (6 slots: Web Audio synthesized by default + custom MP3/WAV upload) */}
          <div className="p-5 space-y-3">
            <div className="flex items-baseline justify-between">
              <h2 className="font-display text-sm tracking-[0.12em] uppercase text-[#B8B8B8]">
                Efectos de sonido
              </h2>
              <span className="text-xs text-[#6E6E6E]">MP3 / WAV o sintetizado</span>
            </div>

            <div className="divide-y divide-[#1F1F1F]">
              {SOUND_DEFS.map((def) => {
                const slot = sounds[def.key];
                return (
                  <div
                    key={def.key}
                    className="py-2.5 flex items-center gap-2.5 first:pt-1 last:pb-0"
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleSound(def.key)}
                      aria-label={slot.enabled ? `Silenciar ${def.label}` : `Activar ${def.label}`}
                      className={`h-8 w-8 shrink-0 flex items-center justify-center border transition-colors cursor-pointer ${
                        slot.enabled
                          ? 'border-[#6E6E6E] text-[#EDEDE8] bg-[#171717]'
                          : 'border-[#2A2A2A] text-[#6E6E6E] bg-transparent'
                      }`}
                    >
                      {slot.enabled ? (
                        <Volume2 className="w-3.5 h-3.5" />
                      ) : (
                        <VolumeX className="w-3.5 h-3.5" />
                      )}
                    </button>

                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-[#EDEDE8] truncate">{def.label}</p>
                      <p className="text-[11px] text-[#6E6E6E] truncate mt-0.5">
                        {slot.fileName ? slot.fileName : 'Sintetizado (Web Audio)'}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => triggerSingleSound(def.key, sounds)}
                        disabled={!slot.enabled}
                        className="h-8 px-2 text-[11px] text-[#B8B8B8] hover:text-[#EDEDE8] disabled:opacity-30 border border-[#2A2A2A] hover:border-[#6E6E6E] whitespace-nowrap cursor-pointer"
                      >
                        Probar
                      </button>

                      <input
                        ref={(el) => {
                          soundInputRefs.current[def.key] = el;
                        }}
                        type="file"
                        accept="audio/mpeg,audio/wav,audio/x-wav,audio/mp3,audio/*"
                        className="hidden"
                        onChange={(e) =>
                          handleSoundUpload(def.key, e.target.files?.[0])
                        }
                      />
                      <button
                        type="button"
                        onClick={() => soundInputRefs.current[def.key]?.click()}
                        title="Subir MP3 o WAV"
                        aria-label={`Subir audio para ${def.label}`}
                        className="h-8 w-8 flex items-center justify-center bg-[#171717] border border-[#2A2A2A] text-[#EDEDE8] hover:border-[#6E6E6E] cursor-pointer"
                      >
                        <Upload className="w-3 h-3" />
                      </button>

                      {slot.buffer && (
                        <button
                          type="button"
                          onClick={() => handleClearSound(def.key)}
                          title="Volver al sonido sintetizado"
                          aria-label={`Usar sintetizado para ${def.label}`}
                          className="h-8 w-8 flex items-center justify-center text-[#6E6E6E] hover:text-[#EDEDE8] border border-[#2A2A2A] cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </aside>
      </main>
    </div>
  );
}
