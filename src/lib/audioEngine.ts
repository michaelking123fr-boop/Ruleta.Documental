import { SoundKey, SoundMap } from '../data/cases';
import { computeTickTimes, TIMELINE } from './timeline';

let sharedAudioCtx: AudioContext | null = null;
let sharedNoiseBuffer: AudioBuffer | null = null;

export function getAudioContext(): AudioContext {
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

export async function ensureAudioRunning(ctx: AudioContext): Promise<void> {
  if (ctx.state === 'suspended') {
    await ctx.resume();
  }
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (sharedNoiseBuffer && sharedNoiseBuffer.sampleRate === ctx.sampleRate) {
    return sharedNoiseBuffer;
  }
  const len = Math.floor(ctx.sampleRate * 2.5);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  sharedNoiseBuffer = buf;
  return buf;
}

export async function decodeAudioFile(file: File): Promise<AudioBuffer> {
  const ctx = getAudioContext();
  await ensureAudioRunning(ctx);
  const arrayBuf = await file.arrayBuffer();
  return await ctx.decodeAudioData(arrayBuf.slice(0));
}

function playBuffer(
  ctx: AudioContext,
  dest: AudioNode,
  buffer: AudioBuffer,
  when: number,
  gainValue: number,
  opts?: { loop?: boolean; stopAt?: number; fadeOutSec?: number }
): AudioBufferSourceNode {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = Boolean(opts?.loop);

  const g = ctx.createGain();
  g.gain.setValueAtTime(gainValue, when);
  if (opts?.stopAt && opts.fadeOutSec) {
    const fadeStart = Math.max(when, opts.stopAt - opts.fadeOutSec);
    g.gain.setValueAtTime(gainValue, fadeStart);
    g.gain.exponentialRampToValueAtTime(0.0001, opts.stopAt);
  }

  src.connect(g);
  g.connect(dest);
  src.start(when);
  if (opts?.stopAt) {
    src.stop(opts.stopAt + 0.02);
  }
  return src;
}

/**
 * 1. Giro: dry vintage wheel tick (crisp woody mechanical snap)
 */
function synthTick(ctx: AudioContext, dest: AudioNode, when: number, volume = 0.55): void {
  // High-passed short transient click
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);

  const hp = ctx.createBiquadFilter();
  hp.type = 'bandpass';
  hp.frequency.setValueAtTime(2400, when);
  hp.Q.setValueAtTime(2.6, when);

  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.001, when);
  ng.gain.linearRampToValueAtTime(volume * 0.72, when + 0.002);
  ng.gain.exponentialRampToValueAtTime(0.0001, when + 0.028);

  noise.connect(hp);
  hp.connect(ng);
  ng.connect(dest);
  noise.start(when, Math.random() * 0.8, 0.05);

  // Dry wooden ratchet knock
  const osc = ctx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(920, when);
  osc.frequency.exponentialRampToValueAtTime(240, when + 0.022);

  const og = ctx.createGain();
  og.gain.setValueAtTime(0.001, when);
  og.gain.linearRampToValueAtTime(volume * 0.5, when + 0.0015);
  og.gain.exponentialRampToValueAtTime(0.0001, when + 0.026);

  osc.connect(og);
  og.connect(dest);
  osc.start(when);
  osc.stop(when + 0.032);
}

/**
 * 2. Ambiente: very low vintage film projector hum + gentle shutter rattle
 */
function synthAmbience(
  ctx: AudioContext,
  dest: AudioNode,
  when: number,
  durationSec: number,
  volume = 0.12
): () => void {
  const stopAt = when + durationSec;
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.0001, when);
  master.gain.linearRampToValueAtTime(volume, when + 0.25);
  master.gain.setValueAtTime(volume, Math.max(when + 0.26, stopAt - 0.3));
  master.gain.exponentialRampToValueAtTime(0.0001, stopAt + 0.02);
  master.connect(dest);

  // Soft filtered hiss / projector tape floor
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);
  noise.loop = true;

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(680, when);
  bp.Q.setValueAtTime(0.8, when);

  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.55, when);

  noise.connect(bp);
  bp.connect(ng);
  ng.connect(master);

  // Subtle 60Hz mechanical hum
  const hum = ctx.createOscillator();
  hum.type = 'sine';
  hum.frequency.setValueAtTime(58, when);
  const hg = ctx.createGain();
  hg.gain.setValueAtTime(0.28, when);
  hum.connect(hg);
  hg.connect(master);

  // Very soft 18fps shutter flutter LFO on noise gain
  const lfo = ctx.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.setValueAtTime(18, when);
  const lg = ctx.createGain();
  lg.gain.setValueAtTime(0.16, when);
  lfo.connect(lg);
  lg.connect(ng.gain);

  noise.start(when);
  hum.start(when);
  lfo.start(when);

  noise.stop(stopAt + 0.05);
  hum.stop(stopAt + 0.05);
  lfo.stop(stopAt + 0.05);

  return () => {
    try {
      noise.stop();
      hum.stop();
      lfo.stop();
      master.disconnect();
    } catch {
      // Ignore already stopped nodes
    }
  };
}

/**
 * 3. Frenado: mechanical gear deceleration creak/rattle
 */
function synthBrake(ctx: AudioContext, dest: AudioNode, when: number, volume = 0.28): void {
  const dur = 0.72;
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(420, when);
  bp.frequency.exponentialRampToValueAtTime(160, when + dur);
  bp.Q.setValueAtTime(4.5, when);

  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.0001, when);
  ng.gain.linearRampToValueAtTime(volume * 0.45, when + 0.14);
  ng.gain.exponentialRampToValueAtTime(0.0001, when + dur);

  noise.connect(bp);
  bp.connect(ng);
  ng.connect(dest);
  noise.start(when, 0.2, dur + 0.04);

  // Low gear groan
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(92, when);
  osc.frequency.exponentialRampToValueAtTime(42, when + dur);

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(220, when);

  const og = ctx.createGain();
  og.gain.setValueAtTime(0.0001, when);
  og.gain.linearRampToValueAtTime(volume * 0.35, when + 0.18);
  og.gain.exponentialRampToValueAtTime(0.0001, when + dur);

  osc.connect(lp);
  lp.connect(og);
  og.connect(dest);
  osc.start(when);
  osc.stop(when + dur + 0.04);
}

/**
 * 4. Selección: solid metal latch click
 */
function synthLatch(ctx: AudioContext, dest: AudioNode, when: number, volume = 0.55): void {
  const clicks = [0, 0.042];
  clicks.forEach((offset, i) => {
    const t = when + offset;
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(i === 0 ? 1480 : 880, t);
    osc.frequency.exponentialRampToValueAtTime(i === 0 ? 420 : 210, t + 0.045);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(i === 0 ? 1800 : 1200, t);
    bp.Q.setValueAtTime(3.2, t);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(volume * (i === 0 ? 0.55 : 0.4), t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);

    osc.connect(bp);
    bp.connect(g);
    g.connect(dest);
    osc.start(t);
    osc.stop(t + 0.06);

    const noise = ctx.createBufferSource();
    noise.buffer = getNoiseBuffer(ctx);
    const nhp = ctx.createBiquadFilter();
    nhp.type = 'bandpass';
    nhp.frequency.setValueAtTime(3100, t);
    nhp.Q.setValueAtTime(1.8, t);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.001, t);
    ng.gain.linearRampToValueAtTime(volume * 0.42, t + 0.001);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.032);
    noise.connect(nhp);
    nhp.connect(ng);
    ng.connect(dest);
    noise.start(t, Math.random() * 0.5, 0.04);
  });
}

/**
 * 5. Revelación: deep, punchy, dry cinematic low boom
 */
function synthRevealBoom(ctx: AudioContext, dest: AudioNode, when: number, volume = 0.92): void {
  // Primary sub-bass drop (tight & weighty)
  const sub = ctx.createOscillator();
  sub.type = 'sine';
  sub.frequency.setValueAtTime(118, when);
  sub.frequency.exponentialRampToValueAtTime(42, when + 0.14);
  sub.frequency.exponentialRampToValueAtTime(29, when + 0.95);

  const sg = ctx.createGain();
  sg.gain.setValueAtTime(0.001, when);
  sg.gain.linearRampToValueAtTime(volume * 0.95, when + 0.01);
  sg.gain.exponentialRampToValueAtTime(volume * 0.48, when + 0.24);
  sg.gain.exponentialRampToValueAtTime(0.0001, when + 1.15);

  sub.connect(sg);
  sg.connect(dest);
  sub.start(when);
  sub.stop(when + 1.2);

  // Mid-low body punch
  const body = ctx.createOscillator();
  body.type = 'triangle';
  body.frequency.setValueAtTime(160, when);
  body.frequency.exponentialRampToValueAtTime(48, when + 0.18);

  const bodyLp = ctx.createBiquadFilter();
  bodyLp.type = 'lowpass';
  bodyLp.frequency.setValueAtTime(340, when);
  bodyLp.frequency.exponentialRampToValueAtTime(95, when + 0.35);

  const bg = ctx.createGain();
  bg.gain.setValueAtTime(0.001, when);
  bg.gain.linearRampToValueAtTime(volume * 0.55, when + 0.006);
  bg.gain.exponentialRampToValueAtTime(0.0001, when + 0.42);

  body.connect(bodyLp);
  bodyLp.connect(bg);
  bg.connect(dest);
  body.start(when);
  body.stop(when + 0.46);

  // Dry low-filtered impact burst
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);

  const nlp = ctx.createBiquadFilter();
  nlp.type = 'lowpass';
  nlp.frequency.setValueAtTime(620, when);
  nlp.frequency.exponentialRampToValueAtTime(110, when + 0.28);

  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.001, when);
  ng.gain.linearRampToValueAtTime(volume * 0.5, when + 0.004);
  ng.gain.exponentialRampToValueAtTime(0.0001, when + 0.34);

  noise.connect(nlp);
  nlp.connect(ng);
  ng.connect(dest);
  noise.start(when, 0.1, 0.38);
}

/**
 * 6. Sello (opcional): crisp stamp thump on paper
 */
function synthStamp(ctx: AudioContext, dest: AudioNode, when: number, volume = 0.5): void {
  // Paper slap transient
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(1350, when);
  bp.Q.setValueAtTime(1.2, when);

  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.001, when);
  ng.gain.linearRampToValueAtTime(volume * 0.58, when + 0.002);
  ng.gain.exponentialRampToValueAtTime(0.0001, when + 0.065);

  noise.connect(bp);
  bp.connect(ng);
  ng.connect(dest);
  noise.start(when, 0.6, 0.08);

  // Heavy wooden rubber stamp thud
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(210, when);
  osc.frequency.exponentialRampToValueAtTime(68, when + 0.075);

  const og = ctx.createGain();
  og.gain.setValueAtTime(0.001, when);
  og.gain.linearRampToValueAtTime(volume * 0.62, when + 0.003);
  og.gain.exponentialRampToValueAtTime(0.0001, when + 0.095);

  osc.connect(og);
  og.connect(dest);
  osc.start(when);
  osc.stop(when + 0.11);
}

export function triggerSingleSound(
  key: SoundKey,
  sounds: SoundMap,
  ctx?: AudioContext,
  dest?: AudioNode,
  when?: number
): void {
  const slot = sounds[key];
  if (!slot.enabled) return;

  const targetCtx = ctx ?? getAudioContext();
  if (!ctx && targetCtx.state === 'suspended') {
    void targetCtx.resume();
  }
  const targetDest = dest ?? targetCtx.destination;
  const t = when ?? targetCtx.currentTime;

  if (slot.buffer) {
    const vol = key === 'ambience' ? 0.22 : key === 'reveal' ? 0.92 : 0.68;
    playBuffer(targetCtx, targetDest, slot.buffer, t, vol, {
      loop: false,
      stopAt: key === 'ambience' ? t + 2.2 : undefined,
      fadeOutSec: key === 'ambience' ? 0.4 : undefined,
    });
    return;
  }

  switch (key) {
    case 'tick':
      synthTick(targetCtx, targetDest, t);
      break;
    case 'ambience':
      synthAmbience(targetCtx, targetDest, t, 2.0, 0.18);
      break;
    case 'brake':
      synthBrake(targetCtx, targetDest, t);
      break;
    case 'latch':
      synthLatch(targetCtx, targetDest, t);
      break;
    case 'reveal':
      synthRevealBoom(targetCtx, targetDest, t);
      break;
    case 'stamp':
      synthStamp(targetCtx, targetDest, t);
      break;
  }
}

export interface ScheduledTimelineHandle {
  stop: () => void;
}

/**
 * Deterministically schedules the entire soundtrack for durationSec starting at startTime.
 * Used identically for live playback AND MediaRecorder audio capture so audio & visuals stay synced.
 */
export function scheduleFullSoundtrack(
  ctx: AudioContext,
  dest: AudioNode,
  sounds: SoundMap,
  durationSec: number,
  totalSteps: number,
  startOffsetSec = 0
): ScheduledTimelineHandle {
  const now = ctx.currentTime + 0.025;
  const activeNodes: Array<{ stop: () => void }> = [];

  const master = ctx.createGain();
  master.gain.setValueAtTime(0.95, now);
  // Gentle soft limiter via dynamics compressor to avoid clipping when reveal + stamp overlap
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.setValueAtTime(-6, now);
  comp.knee.setValueAtTime(12, now);
  comp.ratio.setValueAtTime(4, now);
  comp.attack.setValueAtTime(0.003, now);
  comp.release.setValueAtTime(0.15, now);

  master.connect(comp);
  comp.connect(dest);

  // Subtle silent bed node so MediaRecorder keeps audio stream active throughout [0..durationSec]
  const keepAlive = ctx.createOscillator();
  const keepGain = ctx.createGain();
  keepGain.gain.setValueAtTime(0.00001, now);
  keepAlive.connect(keepGain);
  keepGain.connect(master);
  keepAlive.start(now);
  keepAlive.stop(now + Math.max(0.1, durationSec - startOffsetSec) + 0.15);
  activeNodes.push(keepAlive);

  // 1. Ambience across full clip
  if (sounds.ambience.enabled) {
    const rem = Math.max(0.1, durationSec - startOffsetSec);
    if (sounds.ambience.buffer) {
      const src = playBuffer(ctx, master, sounds.ambience.buffer, now, 0.16, {
        loop: true,
        stopAt: now + rem,
        fadeOutSec: 0.35,
      });
      activeNodes.push(src);
    } else {
      const stopAmb = synthAmbience(ctx, master, now, rem, 0.14);
      activeNodes.push({ stop: stopAmb });
    }
  }

  // 2. Exact mathematical tick per card crossing
  if (sounds.tick.enabled) {
    const tickTimes = computeTickTimes(durationSec, totalSteps);
    for (const t of tickTimes) {
      if (t < startOffsetSec) continue;
      const when = now + (t - startOffsetSec);
      if (sounds.tick.buffer) {
        const src = playBuffer(ctx, master, sounds.tick.buffer, when, 0.56);
        activeNodes.push(src);
      } else {
        synthTick(ctx, master, when, 0.56);
      }
    }
  }

  // 3. Frenado (deceleration gear creak)
  const brakeT = TIMELINE.BRAKE_AT * durationSec;
  if (sounds.brake.enabled && brakeT >= startOffsetSec) {
    const when = now + (brakeT - startOffsetSec);
    if (sounds.brake.buffer) {
      activeNodes.push(playBuffer(ctx, master, sounds.brake.buffer, when, 0.42));
    } else {
      synthBrake(ctx, master, when, 0.3);
    }
  }

  // 4. Selección (metal latch click during suspense settle)
  const latchT = TIMELINE.LATCH_AT * durationSec;
  if (sounds.latch.enabled && latchT >= startOffsetSec) {
    const when = now + (latchT - startOffsetSec);
    if (sounds.latch.buffer) {
      activeNodes.push(playBuffer(ctx, master, sounds.latch.buffer, when, 0.65));
    } else {
      synthLatch(ctx, master, when, 0.58);
    }
  }

  // 5. Revelación (heavy low boom synced cleanly at 75% T)
  const revealT = TIMELINE.REVEAL_AT * durationSec;
  if (sounds.reveal.enabled && revealT >= startOffsetSec) {
    const when = now + (revealT - startOffsetSec);
    if (sounds.reveal.buffer) {
      activeNodes.push(playBuffer(ctx, master, sounds.reveal.buffer, when, 0.94));
    } else {
      synthRevealBoom(ctx, master, when, 0.94);
    }
  }

  // 6. Sello (opcional, right after reveal impact)
  const stampT = TIMELINE.STAMP_AT * durationSec;
  if (sounds.stamp.enabled && stampT >= startOffsetSec) {
    const when = now + (stampT - startOffsetSec);
    if (sounds.stamp.buffer) {
      activeNodes.push(playBuffer(ctx, master, sounds.stamp.buffer, when, 0.55));
    } else {
      synthStamp(ctx, master, when, 0.52);
    }
  }

  return {
    stop: () => {
      try {
        master.gain.cancelScheduledValues(ctx.currentTime);
        master.gain.setValueAtTime(master.gain.value, ctx.currentTime);
        master.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.03);
      } catch {
        // Ignore ramp errors
      }
      for (const n of activeNodes) {
        try {
          n.stop();
        } catch {
          // Ignore already stopped nodes
        }
      }
      setTimeout(() => {
        try {
          master.disconnect();
          comp.disconnect();
        } catch {
          // Ignore disconnect errors
        }
      }, 60);
    },
  };
}
