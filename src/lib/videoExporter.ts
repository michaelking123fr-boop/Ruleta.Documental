import { ArchiveCase, SoundMap, VideoFormat } from '../data/cases';
import {
  ensureAudioRunning,
  getAudioContext,
  scheduleFullSoundtrack,
} from './audioEngine';
import { getCanvasDimensions, renderRouletteFrame } from './canvasRenderer';
import { computeTotalSteps, getStartIndexForWinner } from './timeline';

export interface ExportParams {
  cases: ArchiveCase[];
  winnerIndex: number;
  durationSec: number;
  format: VideoFormat;
  cardPhotos: Record<string, HTMLCanvasElement | null>;
  bgPhoto: HTMLCanvasElement | null;
  bgVisible: boolean;
  bgOpacity: number;
  sounds: SoundMap;
  onProgress?: (progress: number) => void;
  signal?: AbortSignal;
}

export interface ExportResult {
  blob: Blob;
  url: string;
  extension: 'mp4' | 'webm';
  mimeType: string;
  fileName: string;
}

function pickBestMimeType(): { mimeType: string; extension: 'mp4' | 'webm' } {
  const candidates: Array<{ mimeType: string; extension: 'mp4' | 'webm' }> = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', extension: 'mp4' },
    { mimeType: 'video/mp4;codecs=avc1,mp4a.40.2', extension: 'mp4' },
    { mimeType: 'video/mp4', extension: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', extension: 'webm' },
    { mimeType: 'video/webm', extension: 'webm' },
  ];

  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: '', extension: 'webm' };
  }

  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }
  return { mimeType: '', extension: 'webm' };
}

export async function exportRouletteVideo(params: ExportParams): Promise<ExportResult> {
  const {
    cases,
    winnerIndex,
    durationSec,
    format,
    cardPhotos,
    bgPhoto,
    bgVisible,
    bgOpacity,
    sounds,
    onProgress,
    signal,
  } = params;

  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Tu navegador no admite la grabación de video directa.');
  }

  // Ensure fonts are loaded before first exported frame
  if (document.fonts) {
    await Promise.allSettled([
      document.fonts.load('700 82px "Oswald"'),
      document.fonts.load('600 54px "Oswald"'),
      document.fonts.load('400 32px "Special Elite"'),
    ]);
    await document.fonts.ready;
  }

  const { width, height } = getCanvasDimensions(format);
  const offCanvas = document.createElement('canvas');
  offCanvas.width = width;
  offCanvas.height = height;
  const ctx = offCanvas.getContext('2d');
  if (!ctx) {
    throw new Error('No se pudo inicializar el lienzo de exportación.');
  }

  // Render frame 0 before capture starts
  renderRouletteFrame(ctx, {
    cases,
    winnerIndex,
    tSec: 0,
    durationSec,
    format,
    cardPhotos,
    bgPhoto,
    bgVisible,
    bgOpacity,
  });

  // Prepare Web Audio stream destination so video + audio are muxed into ONE file
  const audioCtx = getAudioContext();
  await ensureAudioRunning(audioCtx);
  const audioDest = audioCtx.createMediaStreamDestination();

  // Video track at smooth 30 fps
  const videoStream = offCanvas.captureStream(30);
  const combinedStream = new MediaStream([
    ...videoStream.getVideoTracks(),
    ...audioDest.stream.getAudioTracks(),
  ]);

  const { mimeType, extension } = pickBestMimeType();
  const recorderOptions: MediaRecorderOptions = mimeType
    ? {
        mimeType,
        videoBitsPerSecond: 6_000_000,
        audioBitsPerSecond: 128_000,
      }
    : {
        videoBitsPerSecond: 6_000_000,
        audioBitsPerSecond: 128_000,
      };

  const recorder = new MediaRecorder(combinedStream, recorderOptions);
  const chunks: BlobPart[] = [];

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      chunks.push(ev.data);
    }
  };

  const stoppedPromise = new Promise<void>((resolve, reject) => {
    recorder.onstop = () => resolve();
    recorder.onerror = () => reject(new Error('Error durante la codificación del video.'));
  });

  const startIndex = getStartIndexForWinner(winnerIndex, cases.length);
  const totalSteps = computeTotalSteps(winnerIndex, startIndex, cases.length, durationSec);

  // Start recording first, then schedule audio slightly ahead (+25ms built into scheduler)
  recorder.start(100);
  const audioHandle = scheduleFullSoundtrack(audioCtx, audioDest, sounds, durationSec, totalSteps, 0);

  let rafId = 0;
  let aborted = false;

  const onAbort = () => {
    aborted = true;
    cancelAnimationFrame(rafId);
    audioHandle.stop();
    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
  };

  if (signal) {
    if (signal.aborted) {
      onAbort();
      throw new Error('Exportación cancelada.');
    }
    signal.addEventListener('abort', onAbort, { once: true });
  }

  const startWallMs = performance.now();
  const targetMs = durationSec * 1000;

  await new Promise<void>((resolve) => {
    const tick = () => {
      if (aborted) {
        resolve();
        return;
      }
      const elapsedMs = performance.now() - startWallMs;
      const elapsedSec = Math.min(durationSec, elapsedMs / 1000);

      renderRouletteFrame(ctx, {
        cases,
        winnerIndex,
        tSec: elapsedSec,
        durationSec,
        format,
        cardPhotos,
        bgPhoto,
        bgVisible,
        bgOpacity,
      });

      onProgress?.(Math.min(1, elapsedMs / targetMs));

      if (elapsedMs < targetMs) {
        rafId = requestAnimationFrame(tick);
      } else {
        // Explicitly paint final exact frame at durationSec so reveal text is guaranteed in tail
        renderRouletteFrame(ctx, {
          cases,
          winnerIndex,
          tSec: durationSec,
          durationSec,
          format,
          cardPhotos,
          bgPhoto,
          bgVisible,
          bgOpacity,
        });
        setTimeout(() => resolve(), 80);
      }
    };
    rafId = requestAnimationFrame(tick);
  });

  if (signal) {
    signal.removeEventListener('abort', onAbort);
  }

  if (aborted) {
    for (const tr of combinedStream.getTracks()) tr.stop();
    throw new Error('Exportación cancelada.');
  }

  audioHandle.stop();
  if (recorder.state === 'recording') {
    try {
      recorder.requestData();
    } catch {
      // Ignore if browser doesn't require explicit flush
    }
    recorder.stop();
  }
  await stoppedPromise;

  // Release stream tracks cleanly
  for (const tr of combinedStream.getTracks()) {
    tr.stop();
  }

  const finalMime = recorder.mimeType || mimeType || `video/${extension}`;
  const blob = new Blob(chunks, { type: finalMime });
  const url = URL.createObjectURL(blob);

  const safeSlug = cases[winnerIndex].id.replace(/[^a-z0-9-]+/gi, '-').toLowerCase();
  const fileName = `archivo-misterios-${safeSlug}-${format.replace(':', 'x')}-${durationSec}s.${extension}`;

  onProgress?.(1);

  return {
    blob,
    url,
    extension,
    mimeType: finalMime,
    fileName,
  };
}
