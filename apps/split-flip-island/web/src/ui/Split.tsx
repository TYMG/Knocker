// Two columns on an iPad in landscape or a computer (900px up), one column below (Matt, Nov 6:
// the rule of three). On a phone and an iPad in portrait everything keeps its phone order:
// `left` then `right`, or `phone` when the one-column order mixes the two.
import type { ReactNode } from 'react';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import { useTheme } from '@mui/material/styles';
import useMediaQuery from '@mui/material/useMediaQuery';

export function useTwoColumns(from: 'md' | 'lg' = 'md') {
  return useMediaQuery(useTheme().breakpoints.up(from));
}

export default function Split({ left, right, phone, spacing = 3, ratio = '1.15fr 1fr', from = 'md' }: { left: ReactNode; right: ReactNode; phone?: ReactNode; spacing?: number; ratio?: string; /** 'lg' (1200px up) for a side that needs more room, like a wide table. */ from?: 'md' | 'lg' }) {
  const two = useTwoColumns(from);
  if (!two) return <Stack spacing={spacing}>{phone ?? <>{left}{right}</>}</Stack>;
  const [a, b] = ratio.split(' ');
  return (
    <Box data-testid="two-columns" sx={{ display: 'grid', gridTemplateColumns: `minmax(0, ${a}) minmax(0, ${b})`, columnGap: 4, alignItems: 'start' }}>
      <Stack spacing={spacing} sx={{ minWidth: 0 }}>{left}</Stack>
      <Stack spacing={spacing} sx={{ minWidth: 0 }}>{right}</Stack>
    </Box>
  );
}
