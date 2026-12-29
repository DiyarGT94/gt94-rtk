// The field used in examples and rehearsals: open ground on the ITU Ayazağa campus, TM30 coordinates in metres.
export const SAMPLE = {
  cm: 30,
  field: [
    [417760, 4552560],
    [417905, 4552585],
    [417930, 4552470],
    [417850, 4552425],
    [417745, 4552455]
  ],
  zones: [
    [
      [417838, 4552505],
      [417856, 4552508],
      [417858, 4552492],
      [417840, 4552489]
    ]
  ]
};
export const P2 = (L) => L.map(([e, n]) => ({ e, n }));
