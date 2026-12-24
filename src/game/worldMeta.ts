export const WORLD = {
  half: 900,
  playHalf: 886,
  roadHalf: 6,
  roads: [-360, -240, -120, 0, 120, 240, 360],
  slabSize: 108,
  slabInset: 6,
  slabH: 0.28,
  ruralSlabH: 0.22,
  trailLift: 0.12,
  innerH: 0.34,
  metersPerUnit: 5,
  loreAreaKm2: 81.0,
} as const;

export const VIEW = {
  far: 1050,
  skyRadius: 700,
  fadeStart: 130,
  fadeEnd: 210,
  detailFadeStart: 65,
  detailFar: 110,
  decalFadeStart: 70,
  decalFar: 120,
  signFadeStart: 90,
  signFar: 175,
  artFadeStart: 60,
  artFar: 110,
  labelFadeStart: 110,
  labelFar: 170,
  vehicleFadeStart: 110,
  vehicleFadeEnd: 170,
  vehicleFar: 200,
  roadCarFar: 230,
} as const;

/** Separated green bike lanes along the East-West boulevard (z = 0), strictly stopping clear of every station platform, 4-track apron, and K1 rail crossing. */
export const BIKE_LANE = {
  zMin: 4.65,
  zMax: 5.75,
  rideZ: 5.2,
  segments: [
    [-312, -210],
    [-150, -34],
    [34, 150],
    [210, 312],
    [368, 452],
  ] as readonly (readonly [number, number])[],
} as const;

