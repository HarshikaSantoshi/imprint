import type { MotifId } from './types';

export function drawMotif(
  ctx: CanvasRenderingContext2D,
  id: MotifId,
  x: number,
  y: number,
  size: number,
  rot: number,
  color: string,
  alpha = 1,
): void {
  const s = size;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (id) {
    case 'dot': {
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.78, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'tick': {
      ctx.lineWidth = Math.max(1.2, s * 0.42);
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.lineTo(0, s);
      ctx.stroke();
      break;
    }
    case 'sweep': {
      ctx.beginPath();
      ctx.moveTo(-s * 0.95, s * 0.55);
      ctx.quadraticCurveTo(-s * 0.1, -s * 1.15, s * 0.95, -s * 0.55);
      ctx.quadraticCurveTo(s * 0.1, s * 1.0, -s * 0.95, s * 0.55);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'triangle': {
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.lineTo(s * 0.94, s * 0.72);
      ctx.lineTo(-s * 0.94, s * 0.72);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'square': {
      ctx.beginPath();
      ctx.rect(-s * 0.78, -s * 0.78, s * 1.56, s * 1.56);
      ctx.fill();
      break;
    }
    case 'rings': {
      ctx.lineWidth = Math.max(1.2, s * 0.26);
      ctx.beginPath();
      ctx.arc(-s * 0.34, 0, s * 0.58, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(s * 0.34, 0, s * 0.58, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'wave': {
      ctx.lineWidth = Math.max(1.2, s * 0.3);
      ctx.beginPath();
      const steps = 28;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const px = -s * 1.25 + t * s * 2.5;
        const py = Math.sin(t * Math.PI * 4) * s * 0.48;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      break;
    }
    case 'diamond': {
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.lineTo(s * 0.8, 0);
      ctx.lineTo(0, s);
      ctx.lineTo(-s * 0.8, 0);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'spark': {
      const p = s * 0.16;
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.quadraticCurveTo(p, -p, s, 0);
      ctx.quadraticCurveTo(p, p, 0, s);
      ctx.quadraticCurveTo(-p, p, -s, 0);
      ctx.quadraticCurveTo(-p, -p, 0, -s);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'petal': {
      ctx.beginPath();
      ctx.moveTo(0, s * 0.95);
      ctx.bezierCurveTo(-s * 1.3, s * 0.05, -s * 0.78, -s * 0.98, 0, -s * 0.28);
      ctx.bezierCurveTo(s * 0.78, -s * 0.98, s * 1.3, s * 0.05, 0, s * 0.95);
      ctx.closePath();
      ctx.fill();
      break;
    }
  }
  ctx.restore();
}
