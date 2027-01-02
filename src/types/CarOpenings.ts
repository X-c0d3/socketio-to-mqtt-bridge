export const CAR_CORNERS = ['driverFront', 'driverRear', 'passengerFront', 'passengerRear'] as const;
export type CarCorner = (typeof CAR_CORNERS)[number];

// True is open; null is unknown.
export interface CarOpenings {
  doors: Record<CarCorner, boolean | null>;
  windows: Record<CarCorner, boolean | null>;
  trunk: boolean | null;
  frunk: boolean | null;
}
