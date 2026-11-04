// A real, scannable QR code (Nov 4, for check-in by QR): a machine sticker, the bar TV, the
// check-in poster. `to` is a path in the app; the code holds the full web address.
import { useMemo } from 'react';
import Box from '@mui/material/Box';
import qrcode from 'qrcode-generator';

/** The full address a path opens, on whatever site the app is served from. */
export const fullAddress = (to: string) => (typeof window !== 'undefined' ? new URL(to, window.location.origin).href : to);

export default function CodeBox({ to, size = 120 }: { to: string; size?: number }) {
  const { n, path } = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(fullAddress(to));
    qr.make();
    const count = qr.getModuleCount();
    let d = '';
    for (let y = 0; y < count; y++) for (let x = 0; x < count; x++) if (qr.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    return { n: count, path: d };
  }, [to]);
  return (
    <Box role="img" aria-label={`Code that opens ${to}`} data-to={to} sx={{ width: size, height: size, p: `${size / 14}px`, bgcolor: '#ffffff', borderRadius: 1, flexShrink: 0 }}>
      <svg viewBox={`0 0 ${n} ${n}`} width="100%" height="100%" shapeRendering="crispEdges">
        <path d={path} fill="#000000" />
      </svg>
    </Box>
  );
}
