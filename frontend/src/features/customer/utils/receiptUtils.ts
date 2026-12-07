// frontend/src/features/customer/utils/receiptUtils.ts
import type { ReservationRecord } from '../services/reservationService';

export interface ReceiptStatusMeta {
  kicker: string;
  headline: string;
  subline: string;
  accentHex: string;
  badgeBg: string;
}

export function getReservationReceiptStatusMeta(
  record: ReservationRecord,
  referenceNowMs: number = Date.now()
): ReceiptStatusMeta {
  const isExpiredTime =
    record.status !== 'completed' &&
    record.status !== 'cancelled' &&
    new Date(record.expiresAt).getTime() < referenceNowMs;

  if (record.status === 'completed') {
    const pickedAt = record.collectedAt || record.createdAt;
    const pickedStr = new Date(pickedAt).toLocaleDateString([], {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    return {
      kicker: 'PICKED UP AT PHARMACY',
      headline: 'Purchase & Pickup Receipt',
      subline: `Collected on ${pickedStr}`,
      accentHex: '#0A7E51',
      badgeBg: 'rgba(10, 126, 81, 0.14)',
    };
  }

  if (record.status === 'cancelled') {
    return {
      kicker: 'HOLD CANCELLED',
      headline: 'Cancelled Reservation Receipt',
      subline: 'This pickup hold is no longer active',
      accentHex: '#B4232F',
      badgeBg: 'rgba(180, 35, 47, 0.12)',
    };
  }

  if (record.status === 'expired' || isExpiredTime) {
    return {
      kicker: 'HOLD EXPIRED',
      headline: 'Expired Reservation Receipt',
      subline: '2-hour hold window has ended',
      accentHex: '#B45309',
      badgeBg: 'rgba(180, 83, 9, 0.12)',
    };
  }

  const expiresTime = new Date(record.expiresAt).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
  return {
    kicker: 'PICKUP HOLD CONFIRMED',
    headline: 'Reservation Receipt',
    subline: `Hold valid until ${expiresTime} (2 hours)`,
    accentHex: '#0A7E51',
    badgeBg: 'rgba(10, 126, 81, 0.14)',
  };
}

/**
 * Formats a reservation record into a concise plain-text receipt (fallback).
 */
export function buildReservationReceiptText(record: ReservationRecord): string {
  const meta = getReservationReceiptStatusMeta(record);
  return [
    meta.kicker,
    meta.headline,
    '',
    `PICKUP CONFIRMATION CODE: ${record.pickupCode.split('').join(' ')}`,
    meta.subline,
    '',
    `Receipt ID:   ${record.id}`,
    `Pharmacy:     ${record.pharmacyName}`,
    `Medicine:     ${record.medicineName}`,
    `Quantity:     ${record.quantity} unit(s)`,
    `Pickup Name:  ${record.customerName || 'Valued Customer'}`,
  ].join('\n');
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function triggerFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Renders ONLY the Reservation Receipt portion onto a crisp 2x PNG canvas
 * matching the on-screen receipt card and downloads it.
 */
export function downloadReservationReceipt(record: ReservationRecord): void {
  const safeCode = (record.pickupCode || record.id).replace(/[^a-zA-Z0-9_-]/g, '');
  const meta = getReservationReceiptStatusMeta(record);
  const canvas = document.createElement('canvas');
  const width = 560;
  const height = 436;
  const scale = 2;
  canvas.width = width * scale;
  canvas.height = height * scale;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    const blob = new Blob([buildReservationReceiptText(record)], {
      type: 'text/plain;charset=utf-8',
    });
    triggerFileDownload(blob, `MediFind-Receipt-${safeCode}.txt`);
    return;
  }

  ctx.scale(scale, scale);

  // Clean white card background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  const pad = 24;
  const innerWidth = width - pad * 2;

  // Header badge + status kicker + receipt title
  const circleCx = pad + 21;
  const circleCy = pad + 21;
  ctx.fillStyle = meta.badgeBg;
  ctx.beginPath();
  ctx.arc(circleCx, circleCy, 21, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = meta.accentHex;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(circleCx, circleCy, 10, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(circleCx - 4.5, circleCy + 0.5);
  ctx.lineTo(circleCx - 1, circleCy + 4);
  ctx.lineTo(circleCx + 5, circleCy - 3);
  ctx.stroke();

  ctx.fillStyle = meta.accentHex;
  ctx.font = '700 11px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(meta.kicker, pad + 54, pad + 15);

  ctx.fillStyle = '#172B3A';
  ctx.font = '800 20px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(meta.headline, pad + 54, pad + 38);

  // Dashed confirmation code box
  const codeBoxY = pad + 60;
  const codeBoxH = 122;
  ctx.fillStyle = '#F6FAFC';
  drawRoundedRect(ctx, pad, codeBoxY, innerWidth, codeBoxH, 14);
  ctx.fill();

  ctx.save();
  ctx.strokeStyle = '#176B87';
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 4]);
  drawRoundedRect(ctx, pad, codeBoxY, innerWidth, codeBoxH, 14);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#172B3A';
  ctx.font = '700 11px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('PICKUP CONFIRMATION CODE', width / 2, codeBoxY + 30);

  const spacedCode = (record.pickupCode || '----').split('').join(' ');
  ctx.fillStyle = '#176B87';
  ctx.font = '800 32px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(spacedCode, width / 2, codeBoxY + 72);

  ctx.fillStyle = '#5A6E7C';
  ctx.font = '500 12px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(meta.subline, width / 2, codeBoxY + 100);

  // Details summary box
  const detailsY = codeBoxY + codeBoxH + 18;
  const detailsH = 178;
  ctx.fillStyle = '#F8FBFD';
  drawRoundedRect(ctx, pad, detailsY, innerWidth, detailsH, 10);
  ctx.fill();
  ctx.strokeStyle = '#D5E2EA';
  ctx.lineWidth = 1;
  drawRoundedRect(ctx, pad, detailsY, innerWidth, detailsH, 10);
  ctx.stroke();

  const rows: Array<{ label: string; value: string; mono?: boolean }> = [
    { label: 'Receipt ID:', value: record.id, mono: true },
    { label: 'Pharmacy:', value: record.pharmacyName },
    { label: 'Medicine:', value: record.medicineName },
    { label: 'Quantity:', value: `${record.quantity} unit(s)` },
    { label: 'Pickup Name:', value: record.customerName || 'Valued Customer' },
  ];

  rows.forEach((row, idx) => {
    const y = detailsY + 32 + idx * 31;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#5A6E7C';
    ctx.font = '500 13px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText(row.label, pad + 16, y);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#172B3A';
    ctx.font = row.mono
      ? '700 12px ui-monospace, SFMono-Regular, Menlo, monospace'
      : '700 13px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText(row.value, width - pad - 16, y, innerWidth - 135);
  });

  canvas.toBlob((blob) => {
    if (!blob) {
      const fallback = new Blob([buildReservationReceiptText(record)], {
        type: 'text/plain;charset=utf-8',
      });
      triggerFileDownload(fallback, `MediFind-Receipt-${safeCode}.txt`);
      return;
    }
    triggerFileDownload(blob, `MediFind-Receipt-${safeCode}.png`);
  }, 'image/png');
}
