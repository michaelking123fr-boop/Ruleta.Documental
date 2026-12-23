import { ArchiveCase, VideoFormat } from '../data/cases';
import { clamp, computeRouletteState } from './timeline';

export interface RenderOptions {
  cases: ArchiveCase[];
  winnerIndex: number;
  tSec: number;
  durationSec: number;
  format: VideoFormat;
  cardPhotos: Record<string, HTMLCanvasElement | null>;
  bgPhoto: HTMLCanvasElement | null;
  bgVisible: boolean;
  bgOpacity: number; // 0..1 (default ~0.35)
}

export function getCanvasDimensions(format: VideoFormat): { width: number; height: number } {
  return format === '9:16'
    ? { width: 1080, height: 1920 }
    : { width: 1920, height: 1080 };
}

/**
 * Converts an uploaded HTMLImageElement into a pre-baked grayscale offscreen canvas
 * so B&W tone renders identically across all browsers and MediaRecorder exports.
 */
export function bakeGrayscaleImage(img: HTMLImageElement, maxSide = 1280): HTMLCanvasElement {
  const natW = img.naturalWidth || img.width || 1;
  const natH = img.naturalHeight || img.height || 1;
  const scale = Math.min(1, maxSide / Math.max(natW, natH));
  const w = Math.max(1, Math.round(natW * scale));
  const h = Math.max(1, Math.round(natH * scale));

  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  ctx.drawImage(img, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  // Luminance grayscale with gentle archival S-curve contrast
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const centered = (lum / 255 - 0.5) * 1.12 + 0.5;
    const v = clamp(Math.round(centered * 255), 10, 240);
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
  }
  ctx.putImageData(imgData, 0, 0);
  return c;
}

// Cached lightweight textures generated once per session
let cachedGrainCanvas: HTMLCanvasElement | null = null;
let cachedPaperCanvas: HTMLCanvasElement | null = null;
const cachedSpotlightMap: Record<string, HTMLCanvasElement> = {};

function getGrainTexture(): HTMLCanvasElement {
  if (cachedGrainCanvas) return cachedGrainCanvas;
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  const img = ctx.createImageData(size, size);
  const d = img.data;
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < d.length; i += 4) {
    const v = Math.floor(rand() * 255);
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  cachedGrainCanvas = c;
  return c;
}

function getAgedPaperTexture(): HTMLCanvasElement {
  if (cachedPaperCanvas) return cachedPaperCanvas;
  const w = 256;
  const h = 384;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  // Base aged gray paper gradient
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#D2D2CC');
  grad.addColorStop(0.55, '#C4C4BE');
  grad.addColorStop(1, '#B3B3AC');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle paper fibers and speckles
  let seed = 4201;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 650; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = 0.5 + rand() * 1.4;
    const dark = rand() > 0.45;
    ctx.fillStyle = dark
      ? `rgba(20,20,20,${(0.02 + rand() * 0.045).toFixed(3)})`
      : `rgba(245,245,240,${(0.03 + rand() * 0.05).toFixed(3)})`;
    ctx.fillRect(x, y, r, r);
  }

  for (let i = 0; i < 36; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const len = 8 + rand() * 24;
    const ang = rand() * Math.PI;
    ctx.strokeStyle = `rgba(30,30,30,${(0.02 + rand() * 0.035).toFixed(3)})`;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  }

  // Gentle edge darkening
  const vig = ctx.createRadialGradient(w / 2, h / 2, w * 0.25, w / 2, h / 2, h * 0.62);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(12,12,12,0.18)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  cachedPaperCanvas = c;
  return c;
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  zoom = 1,
  alignY = 0.5
): void {
  const sw = source.width;
  const sh = source.height;
  if (!sw || !sh) return;

  const targetRatio = dw / dh;
  const srcRatio = sw / sh;
  let cropW = sw;
  let cropH = sh;

  if (srcRatio > targetRatio) {
    cropW = sh * targetRatio;
  } else {
    cropH = sw / targetRatio;
  }

  cropW /= zoom;
  cropH /= zoom;

  const sx = (sw - cropW) * 0.5;
  const sy = (sh - cropH) * alignY;
  ctx.drawImage(source, sx, sy, cropW, cropH, dx, dy, dw, dh);
}

function getSpotlightTexture(w: number, h: number): HTMLCanvasElement {
  const key = `${w}x${h}`;
  if (cachedSpotlightMap[key]) return cachedSpotlightMap[key];

  const isVertical = h > w;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  const coneTopW = w * 0.14;
  const coneBotW = isVertical ? w * 1.15 : w * 0.78;

  const beamGrad = ctx.createLinearGradient(0, 0, 0, h * 0.92);
  beamGrad.addColorStop(0, 'rgba(237,237,232,0.16)');
  beamGrad.addColorStop(0.42, 'rgba(237,237,232,0.075)');
  beamGrad.addColorStop(0.85, 'rgba(237,237,232,0.015)');
  beamGrad.addColorStop(1, 'rgba(0,0,0,0)');

  // Pre-bake feathered conical beam ONCE (zero per-frame blur cost!)
  ctx.save();
  try {
    ctx.filter = `blur(${isVertical ? 48 : 54}px)`;
  } catch {
    // Fallback gracefully if filter unsupported
  }
  ctx.fillStyle = beamGrad;
  ctx.beginPath();
  ctx.moveTo(w * 0.5 - coneTopW / 2, -60);
  ctx.lineTo(w * 0.5 + coneTopW / 2, -60);
  ctx.lineTo(w * 0.5 + coneBotW / 2, h * 0.92);
  ctx.lineTo(w * 0.5 - coneBotW / 2, h * 0.92);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Soft overhead radial pool illumination
  const coneGrad = ctx.createRadialGradient(
    w * 0.5,
    -h * 0.04,
    10,
    w * 0.5,
    h * 0.44,
    Math.max(w, h) * 0.62
  );
  coneGrad.addColorStop(0, 'rgba(237,237,232,0.22)');
  coneGrad.addColorStop(0.32, 'rgba(237,237,232,0.085)');
  coneGrad.addColorStop(0.68, 'rgba(237,237,232,0.02)');
  coneGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = coneGrad;
  ctx.fillRect(0, 0, w, h);

  cachedSpotlightMap[key] = c;
  return c;
}

function wrapAllLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const test = current ? `${current} ${word}` : word;
    if (!current || ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Fits the verified case sentence cleanly inside 1–2 lines without ever cutting words.
 */
function fitFactLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  startFontSize: number,
  minFontSize: number
): { fontSize: number; lines: string[] } {
  let fontSize = startFontSize;
  while (fontSize >= minFontSize) {
    ctx.font = `400 ${fontSize}px "Special Elite", "Courier New", monospace`;
    const lines = wrapAllLines(ctx, text, maxWidth);
    if (lines.length <= 2 && lines.every((ln) => ctx.measureText(ln).width <= maxWidth)) {
      return { fontSize, lines };
    }
    fontSize -= 1;
  }
  ctx.font = `400 ${minFontSize}px "Special Elite", "Courier New", monospace`;
  return { fontSize: minFontSize, lines: wrapAllLines(ctx, text, maxWidth) };
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) {
        const rest = words.slice(i).join(' ');
        current = rest;
        break;
      }
    }
  }
  if (current) lines.push(current);

  if (lines.length > maxLines) {
    lines.length = maxLines;
  }
  const lastIdx = lines.length - 1;
  if (lastIdx >= 0 && ctx.measureText(lines[lastIdx]).width > maxWidth + 6) {
    let s = lines[lastIdx];
    while (s.length > 1 && ctx.measureText(`${s}…`).width > maxWidth) {
      s = s.slice(0, -1).trimEnd();
    }
    lines[lastIdx] = `${s}…`;
  }
  return lines;
}

function drawSilhouettePlaceholder(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  // Deep archival plate
  const bg = ctx.createLinearGradient(x, y, x, y + h);
  bg.addColorStop(0, '#222222');
  bg.addColorStop(0.55, '#191919');
  bg.addColorStop(1, '#111111');
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, w, h);

  // Subtle horizontal height lines inside the portrait window
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  ctx.strokeStyle = 'rgba(184,184,184,0.09)';
  ctx.lineWidth = Math.max(1, w * 0.004);
  for (let i = 1; i < 6; i++) {
    const ly = y + (h * i) / 6;
    ctx.beginPath();
    ctx.moveTo(x, ly);
    ctx.lineTo(x + w, ly);
    ctx.stroke();
  }

  // Subtle radial glow behind silhouette
  const glow = ctx.createRadialGradient(
    x + w * 0.5,
    y + h * 0.42,
    w * 0.05,
    x + w * 0.5,
    y + h * 0.42,
    w * 0.55
  );
  glow.addColorStop(0, 'rgba(184,184,184,0.16)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x, y, w, h);

  // Monochrome silhouette bust
  const cx = x + w * 0.5;
  const headR = w * 0.175;
  const headY = y + h * 0.36;

  ctx.fillStyle = '#0C0C0C';
  // Shoulders
  ctx.beginPath();
  ctx.ellipse(cx, y + h * 0.94, w * 0.39, h * 0.31, 0, Math.PI, Math.PI * 2);
  ctx.lineTo(cx + w * 0.39, y + h + 4);
  ctx.lineTo(cx - w * 0.39, y + h + 4);
  ctx.closePath();
  ctx.fill();

  // Neck
  ctx.fillRect(cx - headR * 0.36, headY + headR * 0.65, headR * 0.72, h * 0.18);

  // Head
  ctx.beginPath();
  ctx.ellipse(cx, headY, headR * 0.88, headR * 1.06, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle rim highlight on head & shoulders
  ctx.strokeStyle = 'rgba(237,237,232,0.18)';
  ctx.lineWidth = Math.max(1.2, w * 0.005);
  ctx.beginPath();
  ctx.ellipse(cx, headY, headR * 0.88, headR * 1.06, 0, Math.PI * 1.12, Math.PI * 1.88);
  ctx.stroke();

  // Crisp question mark centered in head silhouette
  ctx.fillStyle = '#EDEDE8';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${Math.round(w * 0.23)}px "Oswald", Impact, sans-serif`;
  ctx.fillText('?', cx, headY + w * 0.01);

  ctx.restore();
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawArchiveCard(
  ctx: CanvasRenderingContext2D,
  item: ArchiveCase,
  photo: HTMLCanvasElement | null,
  cx: number,
  cy: number,
  baseW: number,
  baseH: number,
  scale: number,
  brightness: number,
  darkenAmount: number,
  isHighlighted: boolean
): void {
  const w = baseW * scale;
  const h = baseH * scale;
  const x = cx - w / 2;
  const y = cy - h / 2;
  const pad = w * 0.068;
  const cornerR = Math.max(4, w * 0.022);

  ctx.save();

  // Grounded depth shadow so center card separates strongly from background & neighbors
  ctx.shadowColor = isHighlighted ? 'rgba(0,0,0,0.88)' : 'rgba(0,0,0,0.68)';
  ctx.shadowBlur = isHighlighted ? 44 * scale : 24 * scale;
  ctx.shadowOffsetY = isHighlighted ? 18 * scale : 10 * scale;

  // Paper body
  drawRoundedRect(ctx, x, y, w, h, cornerR);
  ctx.fillStyle = '#C4C4BE';
  ctx.fill();

  // Reset shadow for crisp internal details
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, cornerR);
  ctx.clip();

  // Aged paper texture
  const paper = getAgedPaperTexture();
  ctx.drawImage(paper, x, y, w, h);

  // Subtle top archival bar + case code
  const headerH = h * 0.105;
  ctx.fillStyle = '#1E1E1E';
  ctx.font = `400 ${Math.round(w * 0.072)}px "Special Elite", "Courier New", monospace`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(item.code, x + pad, y + headerH * 0.56);

  // Subtle archive filing notch / mark on right
  ctx.textAlign = 'right';
  ctx.fillStyle = '#4A4A4A';
  ctx.font = `400 ${Math.round(w * 0.048)}px "Special Elite", "Courier New", monospace`;
  ctx.fillText('CLASIF.', x + w - pad, y + headerH * 0.57);

  // Thin rule under header
  ctx.strokeStyle = 'rgba(42,42,42,0.45)';
  ctx.lineWidth = Math.max(1, w * 0.004);
  ctx.beginPath();
  ctx.moveTo(x + pad, y + headerH);
  ctx.lineTo(x + w - pad, y + headerH);
  ctx.stroke();

  // Uniform portrait window
  const photoY = y + headerH + h * 0.028;
  const photoW = w - pad * 2;
  const photoH = h * 0.64;

  ctx.fillStyle = '#121212';
  ctx.fillRect(x + pad, photoY, photoW, photoH);

  if (photo) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + pad, photoY, photoW, photoH);
    ctx.clip();
    drawCoverImage(ctx, photo, x + pad, photoY, photoW, photoH, 1.03, 0.22);
    // Subtle aged inner vignette on photo
    const pv = ctx.createRadialGradient(
      x + w * 0.5,
      photoY + photoH * 0.45,
      photoW * 0.2,
      x + w * 0.5,
      photoY + photoH * 0.5,
      photoH * 0.68
    );
    pv.addColorStop(0, 'rgba(0,0,0,0)');
    pv.addColorStop(1, 'rgba(12,12,12,0.34)');
    ctx.fillStyle = pv;
    ctx.fillRect(x + pad, photoY, photoW, photoH);
    ctx.restore();
  } else {
    drawSilhouettePlaceholder(ctx, x + pad, photoY, photoW, photoH);
  }

  // Thin crisp frame around photo
  ctx.strokeStyle = '#2A2A2A';
  ctx.lineWidth = Math.max(1.2, w * 0.006);
  ctx.strokeRect(x + pad, photoY, photoW, photoH);

  // Bottom name plate
  const footerTop = photoY + photoH + h * 0.02;
  const footerBottom = y + h - h * 0.028;
  const footerCenterY = (footerTop + footerBottom) * 0.5;
  const maxNameW = w - pad * 2.1;

  ctx.fillStyle = '#141414';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  let nameFontSize = Math.round(w * 0.115);
  ctx.font = `700 ${nameFontSize}px "Oswald", Impact, sans-serif`;
  let nameText = item.name.toUpperCase();
  let lines = wrapTextLines(ctx, nameText, maxNameW, 2);

  // Step down slightly if 2 lines look tight
  if (lines.length === 2) {
    nameFontSize = Math.round(w * 0.09);
    ctx.font = `700 ${nameFontSize}px "Oswald", Impact, sans-serif`;
    lines = wrapTextLines(ctx, nameText, maxNameW, 2);
  }
  while (
    lines.length > 0 &&
    nameFontSize > Math.round(w * 0.068) &&
    lines.some((ln) => ctx.measureText(ln).width > maxNameW)
  ) {
    nameFontSize -= 2;
    ctx.font = `700 ${nameFontSize}px "Oswald", Impact, sans-serif`;
    lines = wrapTextLines(ctx, nameText, maxNameW, 2);
  }

  const lineH = nameFontSize * 1.06;
  const totalNameH = lines.length * lineH;
  let lineY = footerCenterY - totalNameH / 2 + lineH / 2;
  for (const ln of lines) {
    ctx.fillText(ln, cx, lineY);
    lineY += lineH;
  }

  // Subtle brightness/dim veil to keep central card luminous and distant cards receding
  if (brightness < 0.999) {
    const shade = clamp(1 - brightness, 0, 0.72);
    ctx.fillStyle = `rgba(12,12,12,${shade.toFixed(3)})`;
    ctx.fillRect(x, y, w, h);
  }

  // Strong immediate darkening after reveal for non-winning cards
  if (darkenAmount > 0.001) {
    ctx.fillStyle = `rgba(12,12,12,${(darkenAmount * 0.84).toFixed(3)})`;
    ctx.fillRect(x, y, w, h);
  }

  // Slight luminous paper sheen on center card
  if (isHighlighted && darkenAmount < 0.05) {
    ctx.fillStyle = 'rgba(237,237,232,0.065)';
    ctx.fillRect(x, y, w, h);
  }

  ctx.restore();

  // Crisp outer paper border
  drawRoundedRect(ctx, x, y, w, h, cornerR);
  ctx.strokeStyle = isHighlighted ? '#EDEDE8' : 'rgba(184,184,184,0.45)';
  ctx.lineWidth = isHighlighted ? Math.max(2, w * 0.009) : Math.max(1, w * 0.005);
  ctx.stroke();

  ctx.restore();
}

function drawBackground(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  bgPhoto: HTMLCanvasElement | null,
  bgVisible: boolean,
  bgOpacity: number
): void {
  const isVertical = h > w;

  // Base deep charcoal black
  ctx.fillStyle = '#0C0C0C';
  ctx.fillRect(0, 0, w, h);

  if (bgPhoto && bgVisible && bgOpacity > 0.005) {
    ctx.save();
    ctx.globalAlpha = clamp(bgOpacity, 0, 0.75);
    // Slight zoom (1.08x) to crop out corner marks
    drawCoverImage(ctx, bgPhoto, 0, 0, w, h, 1.08, 0.5);
    ctx.restore();

    // Soft dark veil so typography & cards remain crisp and legible
    const veil = ctx.createLinearGradient(0, 0, 0, h);
    veil.addColorStop(0, 'rgba(12,12,12,0.72)');
    veil.addColorStop(0.45, 'rgba(12,12,12,0.38)');
    veil.addColorStop(0.75, 'rgba(12,12,12,0.58)');
    veil.addColorStop(1, 'rgba(12,12,12,0.88)');
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, w, h);
  } else {
    // Rich archival fallback texture: subtle radial base + faint height lines & vertical archive bars
    const bgGlow = ctx.createRadialGradient(w * 0.5, h * 0.36, 40, w * 0.5, h * 0.45, Math.max(w, h) * 0.72);
    bgGlow.addColorStop(0, '#222222');
    bgGlow.addColorStop(0.55, '#131313');
    bgGlow.addColorStop(1, '#0C0C0C');
    ctx.fillStyle = bgGlow;
    ctx.fillRect(0, 0, w, h);

    // Subtle vertical archive bars / prison-line motif
    const barCount = isVertical ? 9 : 15;
    ctx.fillStyle = 'rgba(237,237,232,0.018)';
    for (let i = 0; i < barCount; i++) {
      const bx = (w / barCount) * i + w / (barCount * 2) - (isVertical ? 8 : 10);
      ctx.fillRect(bx, 0, isVertical ? 16 : 20, h);
    }
  }

  // Faint mugshot-style height chart lines (drawn lightly over both photo and fallback)
  const lineStart = Math.round(h * 0.14);
  const lineEnd = Math.round(h * 0.86);
  const majorStep = Math.round(h * (isVertical ? 0.062 : 0.088));
  ctx.save();
  ctx.strokeStyle = 'rgba(184,184,184,0.085)';
  ctx.fillStyle = 'rgba(184,184,184,0.22)';
  ctx.lineWidth = 1;
  ctx.font = `400 ${Math.round(isVertical ? 20 : 18)}px "Special Elite", "Courier New", monospace`;
  ctx.textBaseline = 'middle';

  let markCm = 200;
  for (let y = lineStart; y <= lineEnd; y += majorStep) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();

    // Minor half-step line
    const midY = y + majorStep / 2;
    if (midY < lineEnd) {
      ctx.strokeStyle = 'rgba(184,184,184,0.038)';
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(w, midY);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(184,184,184,0.085)';
    }

    // Subtle measurement labels along outer edges
    if (markCm >= 80) {
      ctx.textAlign = 'left';
      ctx.fillText(`${markCm}`, Math.round(w * 0.032), y - 2);
      ctx.textAlign = 'right';
      ctx.fillText(`${markCm}`, Math.round(w * 0.968), y - 2);
    }
    markCm -= 10;
  }
  ctx.restore();

  // Soft diffused conical spotlight (cached offscreen for fast, smooth rendering & export)
  ctx.drawImage(getSpotlightTexture(w, h), 0, 0);
}

function drawFilmTexture(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  tSec: number,
  flicker: number
): void {
  // Subtle fine grain (<= 8% opacity) via fast cached pattern transform
  const grain = getGrainTexture();
  const pattern = ctx.createPattern(grain, 'repeat');
  if (pattern) {
    ctx.save();
    ctx.globalAlpha = 0.055;
    ctx.globalCompositeOperation = 'source-over';
    const stepIdx = Math.floor(tSec * 18);
    const offX = (stepIdx * 73) % grain.width;
    const offY = (stepIdx * 131) % grain.height;
    ctx.translate(-offX, -offY);
    ctx.fillStyle = pattern;
    ctx.fillRect(offX, offY, w, h);
    ctx.restore();
  }

  // Sparse thin vertical archival scratches (only 2 subtle lines)
  ctx.save();
  const s1 = ((Math.sin(Math.floor(tSec * 6) * 1.7) * 0.5 + 0.5) * 0.72 + 0.14) * w;
  const s1Alpha = (Math.sin(tSec * 5.2) * 0.5 + 0.5) * 0.065;
  if (s1Alpha > 0.015) {
    ctx.strokeStyle = `rgba(237,237,232,${s1Alpha.toFixed(3)})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(s1, 0);
    ctx.lineTo(s1 + 2, h);
    ctx.stroke();
  }

  const s2 = ((Math.cos(Math.floor(tSec * 4) * 2.9) * 0.5 + 0.5) * 0.7 + 0.15) * w;
  const s2Alpha = (Math.cos(tSec * 3.8 + 1.4) * 0.5 + 0.5) * 0.05;
  if (s2Alpha > 0.015) {
    ctx.strokeStyle = `rgba(184,184,184,${s2Alpha.toFixed(3)})`;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(s2, h * 0.05);
    ctx.lineTo(s2 - 3, h * 0.92);
    ctx.stroke();
  }
  ctx.restore();

  // Soft edge vignette
  ctx.save();
  const vig = ctx.createRadialGradient(
    w * 0.5,
    h * 0.48,
    Math.min(w, h) * 0.34,
    w * 0.5,
    h * 0.5,
    Math.max(w, h) * 0.72
  );
  vig.addColorStop(0, 'rgba(12,12,12,0)');
  vig.addColorStop(0.7, 'rgba(12,12,12,0.22)');
  vig.addColorStop(1, 'rgba(12,12,12,0.68)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();

  // Nearly imperceptible luminance flicker (<= 3%)
  if (Math.abs(flicker) > 0.001) {
    ctx.save();
    ctx.fillStyle = flicker > 0
      ? `rgba(237,237,232,${(flicker * 0.9).toFixed(4)})`
      : `rgba(12,12,12,${(-flicker * 0.9).toFixed(4)})`;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
}

export function renderRouletteFrame(
  ctx: CanvasRenderingContext2D,
  options: RenderOptions
): void {
  const {
    cases,
    winnerIndex,
    tSec,
    durationSec,
    format,
    cardPhotos,
    bgPhoto,
    bgVisible,
    bgOpacity,
  } = options;

  const { width: w, height: h } = getCanvasDimensions(format);
  const isVertical = h > w;
  const n = cases.length;

  const frame = computeRouletteState(tSec, durationSec, winnerIndex, n);

  // 1. Background + height lines + conical spotlight
  drawBackground(ctx, w, h, bgPhoto, bgVisible, bgOpacity);

  // Layout geometry tuned cleanly for zero overlap on both 9:16 and 16:9
  const titleTopY = isVertical ? h * 0.105 : h * 0.075;
  const archFont = isVertical ? 54 : 38;
  const mistFont = isVertical ? 156 : 112;

  const cardBaseW = isVertical ? 320 : 250;
  const cardBaseH = isVertical ? 458 : 356;
  const carouselCenterY = isVertical ? h * 0.455 : h * 0.47;
  const baseCardGap = isVertical ? 344 : 292;
  const pushAmount = isVertical ? 56 : 44;

  // 2. Title: "ARCHIVO DE" small in bone white, "MISTERIOS" large in #B3121B (ONLY place red appears!)
  ctx.save();
  ctx.globalAlpha = frame.titleAlpha;
  ctx.translate(w * 0.5, titleTopY + archFont * 1.4);
  ctx.scale(frame.titleScale, frame.titleScale);
  ctx.translate(-w * 0.5, -(titleTopY + archFont * 1.4));

  // Strong subtle dark drop shadow & outline for legibility over any background
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  ctx.font = `600 ${archFont}px "Oswald", Impact, sans-serif`;
  ctx.letterSpacing = `${isVertical ? 10 : 9}px`;
  ctx.lineWidth = 6;
  ctx.strokeStyle = 'rgba(12,12,12,0.85)';
  ctx.strokeText('ARCHIVO DE', w * 0.5, titleTopY);
  ctx.fillStyle = '#EDEDE8';
  ctx.fillText('ARCHIVO DE', w * 0.5, titleTopY);

  const mistY = titleTopY + archFont + (isVertical ? 4 : 0);
  ctx.font = `700 ${mistFont}px "Oswald", Impact, sans-serif`;
  ctx.letterSpacing = `${isVertical ? 6 : 8}px`;
  ctx.shadowColor = 'rgba(0,0,0,0.9)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  ctx.lineWidth = 10;
  ctx.strokeStyle = 'rgba(12,12,12,0.92)';
  ctx.strokeText('MISTERIOS', w * 0.5, mistY);
  ctx.fillStyle = '#B3121B'; // Strictly reserved ONLY for "MISTERIOS"
  ctx.fillText('MISTERIOS', w * 0.5, mistY);

  ctx.letterSpacing = '0px';
  ctx.restore();

  // Subtle decorative divider line beneath title
  ctx.save();
  ctx.globalAlpha = frame.titleAlpha * 0.45;
  const divY = mistY + mistFont + (isVertical ? 18 : 10);
  const divHalf = isVertical ? 190 : 210;
  ctx.strokeStyle = '#B8B8B8';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(w * 0.5 - divHalf, divY);
  ctx.lineTo(w * 0.5 + divHalf, divY);
  ctx.stroke();
  ctx.restore();

  // 3. Carousel cards (draw back-to-front so center card is always on top!)
  const centerIdxInt = Math.round(frame.carouselPosition);
  const windowHalf = isVertical ? 3 : 4;

  interface CardSlot {
    offset: number;
    caseIdx: number;
    d: number;
    absD: number;
    cx: number;
    scale: number;
    brightness: number;
    darkenAmount: number;
    isCenter: boolean;
  }

  const slots: CardSlot[] = [];
  for (let off = -windowHalf; off <= windowHalf; off++) {
    const slotVirtual = centerIdxInt + off;
    const caseIdx = ((slotVirtual % n) + n) % n;
    const d = slotVirtual - frame.carouselPosition;
    const absD = Math.abs(d);

    // Smooth focus curve: 1.18x at center, tapers cleanly to 0.85x away from center
    const focusRaw = clamp(1 - absD / 1.12, 0, 1);
    const focus = focusRaw * focusRaw * (3 - 2 * focusRaw);

    let scale = 0.85 + (1.18 - 0.85) * focus;
    const isCenter = absD < 0.35;

    if (frame.isRevealed && isCenter) {
      scale += frame.winnerScaleBoost;
    }

    // Gently push neighboring cards outward so central card never collides/overlaps
    const pushFactor = Math.min(absD, 1.35);
    let xOff = d * baseCardGap + Math.sign(d) * pushFactor * pushAmount;
    if (frame.isRevealed && !isCenter) {
      xOff += Math.sign(d) * (frame.revealProgress * (isVertical ? 28 : 34));
    }

    const brightness = 0.54 + 0.46 * focus;
    const darkenAmount = frame.isRevealed && !isCenter ? frame.otherCardsDim : 0;

    slots.push({
      offset: off,
      caseIdx,
      d,
      absD,
      cx: w * 0.5 + xOff,
      scale,
      brightness,
      darkenAmount,
      isCenter,
    });
  }

  // Sort back-to-front by absolute distance descending
  slots.sort((a, b) => b.absD - a.absD);

  for (const s of slots) {
    // Skip cards completely offscreen
    const halfSpan = (cardBaseW * s.scale) * 0.65;
    if (s.cx + halfSpan < -40 || s.cx - halfSpan > w + 40) continue;

    const item = cases[s.caseIdx];
    const photo = cardPhotos[item.id] ?? null;
    drawArchiveCard(
      ctx,
      item,
      photo,
      s.cx,
      carouselCenterY,
      cardBaseW,
      cardBaseH,
      s.scale,
      s.brightness,
      s.darkenAmount,
      s.isCenter && s.absD < 0.28
    );
  }

  // 4. White selection frame around center slot + white downward triangle above it
  const frameBaseScale = 1.18 + (frame.isRevealed ? frame.winnerScaleBoost : 0);
  const framePadX = isVertical ? 18 : 16;
  const framePadY = isVertical ? 18 : 16;
  const frameW = cardBaseW * frameBaseScale + framePadX * 2;
  const frameH = cardBaseH * frameBaseScale + framePadY * 2;
  const frameX = w * 0.5 - frameW / 2;
  const frameY = carouselCenterY - frameH / 2;

  ctx.save();
  const frameBorderAlpha = 0.88 + frame.framePulse * 0.12;
  ctx.strokeStyle = `rgba(237,237,232,${frameBorderAlpha.toFixed(3)})`;
  ctx.lineWidth = isVertical ? 6 : 5;
  ctx.shadowColor = frame.isRevealed
    ? 'rgba(237,237,232,0.45)'
    : `rgba(237,237,232,${(0.18 + frame.framePulse * 0.2).toFixed(3)})`;
  ctx.shadowBlur = frame.isRevealed ? 28 : 16;
  drawRoundedRect(ctx, frameX, frameY, frameW, frameH, 14);
  ctx.stroke();

  // Sharp archival outer corner ticks on the selection frame
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.lineWidth = isVertical ? 8 : 6;
  const tick = isVertical ? 28 : 22;
  const co = -8;
  // Top-left
  ctx.beginPath();
  ctx.moveTo(frameX + co, frameY + co + tick);
  ctx.lineTo(frameX + co, frameY + co);
  ctx.lineTo(frameX + co + tick, frameY + co);
  // Top-right
  ctx.moveTo(frameX + frameW - co - tick, frameY + co);
  ctx.lineTo(frameX + frameW - co, frameY + co);
  ctx.lineTo(frameX + frameW - co, frameY + co + tick);
  // Bottom-left
  ctx.moveTo(frameX + co, frameY + frameH - co - tick);
  ctx.lineTo(frameX + co, frameY + frameH - co);
  ctx.lineTo(frameX + co + tick, frameY + frameH - co);
  // Bottom-right
  ctx.moveTo(frameX + frameW - co - tick, frameY + frameH - co);
  ctx.lineTo(frameX + frameW - co, frameY + frameH - co);
  ctx.lineTo(frameX + frameW - co, frameY + frameH - co - tick);
  ctx.stroke();

  // White downward triangle indicator directly above center frame
  const triW = isVertical ? 48 : 38;
  const triH = isVertical ? 34 : 26;
  const triBottomY = frameY - (isVertical ? 14 : 12);
  ctx.fillStyle = '#EDEDE8';
  ctx.shadowColor = 'rgba(0,0,0,0.85)';
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.moveTo(w * 0.5, triBottomY);
  ctx.lineTo(w * 0.5 - triW / 2, triBottomY - triH);
  ctx.lineTo(w * 0.5 + triW / 2, triBottomY - triH);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 5. Gentle archival film overlay (grain <=8%, 2 sparse scratches, vignette, flicker <=3%)
  // Drawn BEFORE the reveal text so the dark veil / vignette can NEVER dim or hide the reveal copy.
  drawFilmTexture(ctx, w, h, tSec, frame.flicker);

  // 6. TOPMOST LAYER: Reveal information block (75% to 100% T), guaranteed ABOVE dark veils & vignette
  const winner = cases[winnerIndex];
  if (frame.isRevealed) {
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = clamp(frame.infoAlpha, 0, 1);

    // Subtle lower dark backdrop gradient UNDER text only (ensures maximum legibility)
    const scrimTop = frameY + frameH + (isVertical ? 8 : 4);
    const scrimGrad = ctx.createLinearGradient(0, scrimTop, 0, h);
    scrimGrad.addColorStop(0, 'rgba(12,12,12,0)');
    scrimGrad.addColorStop(0.28, 'rgba(12,12,12,0.52)');
    scrimGrad.addColorStop(1, 'rgba(12,12,12,0.78)');
    ctx.fillStyle = scrimGrad;
    ctx.fillRect(0, scrimTop, w, h - scrimTop);

    const maxTextW = isVertical ? w * 0.88 : w * 0.76;
    const infoTopY = frameY + frameH + (isVertical ? 50 : 24) + frame.infoOffsetY;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;

    // Reset letterSpacing explicitly so fonts align consistently across all browsers
    if ('letterSpacing' in ctx) {
      (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '0px';
    }

    // Winner Name (Oswald bold, bone white #EDEDE8, crisp dark shadow + outline)
    let winnerNameSize = isVertical ? 82 : 60;
    const upperName = winner.name.toUpperCase();
    ctx.font = `700 ${winnerNameSize}px "Oswald", Impact, sans-serif`;
    while (winnerNameSize > (isVertical ? 48 : 38) && ctx.measureText(upperName).width > maxTextW) {
      winnerNameSize -= 2;
      ctx.font = `700 ${winnerNameSize}px "Oswald", Impact, sans-serif`;
    }

    ctx.shadowColor = 'rgba(0,0,0,0.95)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 5;
    ctx.lineWidth = isVertical ? 8 : 6;
    ctx.strokeStyle = 'rgba(12,12,12,0.95)';
    ctx.strokeText(upperName, w * 0.5, infoTopY);
    ctx.fillStyle = '#EDEDE8';
    ctx.fillText(upperName, w * 0.5, infoTopY);

    // Case code + Year / Place (Special Elite, centered cleanly)
    const metaY = infoTopY + winnerNameSize + (isVertical ? 14 : 8);
    const metaLine = `${winner.code} · ${winner.meta}`;
    let metaSize = isVertical ? 30 : 24;
    ctx.font = `400 ${metaSize}px "Special Elite", "Courier New", monospace`;
    while (metaSize > (isVertical ? 20 : 16) && ctx.measureText(metaLine).width > maxTextW) {
      metaSize -= 1;
      ctx.font = `400 ${metaSize}px "Special Elite", "Courier New", monospace`;
    }

    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 3;
    ctx.lineWidth = isVertical ? 6 : 4;
    ctx.strokeStyle = 'rgba(12,12,12,0.95)';
    ctx.strokeText(metaLine, w * 0.5, metaY);
    ctx.fillStyle = '#EDEDE8';
    ctx.fillText(metaLine, w * 0.5, metaY);

    // Thin horizontal separator in bone white/light gray
    const sepY = metaY + metaSize + (isVertical ? 22 : 12);
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.strokeStyle = 'rgba(237,237,232,0.48)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(w * 0.5 - (isVertical ? 116 : 124), sepY);
    ctx.lineTo(w * 0.5 + (isVertical ? 116 : 124), sepY);
    ctx.stroke();

    // Verified sentence (1–2 lines max, auto-fitted so NO word is ever cut!)
    const { fontSize: factSize, lines: factLines } = fitFactLines(
      ctx,
      winner.fact,
      maxTextW,
      isVertical ? 32 : 26,
      isVertical ? 20 : 17
    );
    const factY = sepY + (isVertical ? 24 : 14);
    ctx.font = `400 ${factSize}px "Special Elite", "Courier New", monospace`;
    ctx.shadowColor = 'rgba(0,0,0,0.95)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 3;
    ctx.lineWidth = isVertical ? 6 : 4;
    ctx.strokeStyle = 'rgba(12,12,12,0.95)';

    const factLineH = factSize * 1.44;
    for (let i = 0; i < factLines.length; i++) {
      const ly = factY + i * factLineH;
      ctx.strokeText(factLines[i], w * 0.5, ly);
      ctx.fillStyle = '#EDEDE8';
      ctx.fillText(factLines[i], w * 0.5, ly);
    }

    ctx.restore();
  } else {
    // Subtle suspense cue before reveal (no competing clutter)
    const hintAlpha = (1 - clamp((frame.tNorm - 0.65) / 0.08, 0, 1)) * 0.58 * frame.titleAlpha;
    if (hintAlpha > 0.05) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = hintAlpha;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.font = `400 ${isVertical ? 26 : 21}px "Special Elite", "Courier New", monospace`;
      ctx.fillStyle = '#B8B8B8';
      ctx.shadowColor = 'rgba(0,0,0,0.9)';
      ctx.shadowBlur = 10;
      const label =
        frame.tNorm < 0.07 ? 'PREPARANDO ARCHIVO…' : 'SELECCIONANDO EXPEDIENTE…';
      ctx.fillText(label, w * 0.5, frameY + frameH + (isVertical ? 64 : 36));
      ctx.restore();
    }
  }
}
