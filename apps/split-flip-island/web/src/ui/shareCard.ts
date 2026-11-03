// Share cards (Matt, Nov 3): a ready-to-post picture for a big moment, sized for Stories and Reels
// (1080 x 1920), handed to the phone's own share sheet so the player picks Instagram, TikTok or
// Threads. No social media API and no app review. Where the share sheet can't take a file (most
// desktops), the picture downloads instead.
import { colors } from '../theme';

export interface ShareCard {
  /** Small line at the top, e.g. "Season high". */
  kicker: string;
  /** The big words, e.g. the team name. */
  title: string;
  /** One or two lines under the picture, e.g. "1,234,560 on Godzilla". */
  lines: string[];
  /** A score photo, a team photo or the champions' photo. Same-site or data: addresses only. */
  photo?: string;
  /** The league's account and hashtag, from League setup. */
  handle: string;
  hashtag: string;
  /** The file name, without .png. */
  name: string;
}

const W = 1080;
const H = 1920;
const DISPLAY = "'Bungee', Impact, 'Arial Black', sans-serif";
const BODY = "'Atkinson Hyperlegible', system-ui, sans-serif";

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** Shrinks the font until the text fits the width, from `size` down to `min`. */
function fit(ctx: CanvasRenderingContext2D, text: string, font: (px: number) => string, size: number, min: number, width: number) {
  let px = size;
  ctx.font = font(px);
  while (px > min && ctx.measureText(text).width > width) { px -= 4; ctx.font = font(px); }
  return px;
}

/** Splits text into lines no wider than `width` at the current font. */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) { out.push(line); line = word; } else line = next;
  }
  if (line) out.push(line);
  return out;
}

/** Draws the card. Exported for the tests. */
export async function drawShareCard(card: ShareCard): Promise<Blob> {
  try { await Promise.all([document.fonts.load(`80px ${DISPLAY}`), document.fonts.load(`40px ${BODY}`)]); } catch { /* fallback fonts */ }
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  // Black page with a lime and coral glow, the app's Blacklight look.
  ctx.fillStyle = colors.black;
  ctx.fillRect(0, 0, W, H);
  const glow = (x: number, y: number, r: number, c: string) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, c);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  };
  glow(140, 180, 700, 'rgba(204,255,0,0.22)');
  glow(980, 1700, 800, 'rgba(255,97,107,0.25)');
  ctx.strokeStyle = colors.coral;
  ctx.lineWidth = 12;
  ctx.strokeRect(36, 36, W - 72, H - 72);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const inner = W - 200;

  // League name and the moment.
  ctx.fillStyle = colors.paleYellow;
  ctx.font = `44px ${DISPLAY}`;
  ctx.fillText('SPLIT FLIPPER ISLAND', W / 2, 170);
  ctx.fillStyle = colors.lime;
  fit(ctx, card.kicker.toUpperCase(), (px) => `${px}px ${DISPLAY}`, 72, 40, inner);
  ctx.fillText(card.kicker.toUpperCase(), W / 2, 280);

  // Work out the words first, so the picture gets whatever room is left above the footer.
  ctx.font = `bold 52px ${BODY}`;
  const details = card.lines.flatMap((t) => wrap(ctx, t, inner).slice(0, 3));
  const titlePx = fit(ctx, card.title, (px) => `${px}px ${DISPLAY}`, 104, 64, inner * 2);
  ctx.font = `${titlePx}px ${DISPLAY}`;
  const titles = wrap(ctx, card.title, inner).slice(0, 3);
  const words = 150 + titles.length * titlePx * 1.1 + 30 + details.length * 66;
  const bottom = H - 280; // the footer starts below this

  // The picture: a square team photo stays square, a wide score photo gets a 4:3 frame.
  let y = 340;
  const img = card.photo ? await loadImage(card.photo) : null;
  if (img && img.width && img.height) {
    const fw = W - 160, fx = 80;
    const want = Math.round(fw * Math.min(1, Math.max(0.75, img.height / img.width)));
    const fh = Math.max(400, Math.min(want, bottom - y - words));
    const scale = Math.max(fw / img.width, fh / img.height);
    const sw = fw / scale, sh = fh / scale;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(fx, y, fw, fh, 32);
    ctx.clip();
    ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, fx, y, fw, fh);
    ctx.restore();
    ctx.strokeStyle = colors.lime;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.roundRect(fx, y, fw, fh, 32);
    ctx.stroke();
    y += fh + 150;
  } else {
    y = 700;
  }

  // The big words: the team, at most three lines.
  ctx.fillStyle = colors.paleYellow;
  ctx.font = `${titlePx}px ${DISPLAY}`;
  for (const line of titles) {
    ctx.fillText(line, W / 2, y);
    y += titlePx * 1.1;
  }

  // The details.
  y += 30;
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold 52px ${BODY}`;
  for (const line of details) {
    ctx.fillText(line, W / 2, y);
    y += 66;
  }

  // Footer: the league's account, hashtag and site.
  ctx.fillStyle = colors.coral;
  ctx.font = `bold 48px ${BODY}`;
  const tags = [card.handle, card.hashtag].filter(Boolean).join('   ');
  if (tags) ctx.fillText(tags, W / 2, H - 200);
  ctx.fillStyle = colors.sand;
  ctx.font = `40px ${BODY}`;
  ctx.fillText(typeof location === 'undefined' ? 'knckr.com' : location.host, W / 2, H - 130);

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not make the picture.'))), 'image/png'));
}

/**
 * Makes the card and opens the share sheet. Returns what happened, for the toast:
 * 'shared', 'downloaded', or 'cancelled' (the player closed the share sheet).
 */
export async function shareCard(card: ShareCard): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const blob = await drawShareCard(card);
  const file = new File([blob], `${card.name}.png`, { type: 'image/png' });
  const text = [card.hashtag, card.handle].filter(Boolean).join(' ');
  if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text });
      return 'shared';
    } catch (err) {
      if ((err as Error).name === 'AbortError') return 'cancelled';
      // Some browsers refuse the share after the picture took a moment to draw: download instead.
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'downloaded';
}
