export interface HistoryPoint {
  at: number;
  pvKw: number | null; // into the inverter; includes battery power when a DC-coupled charger feeds it
  panelKw: number | null; // from the panels alone, when MaxSky reports it
  gridKw: number | null; // negative when importing
  carKw: number | null;
  batterySoc: number | null; // %
  batteryKw: number | null; // positive when charging
}

const INTERVAL_MS = 60000;
const MAX_POINTS = 24 * 60;

// One point per minute for the last 24 hours, in memory only.
export class History {
  private points: HistoryPoint[] = [];

  add(point: HistoryPoint): void {
    const last = this.points[this.points.length - 1];
    if (last && point.at - last.at < INTERVAL_MS) return;
    this.points.push(point);
    if (this.points.length > MAX_POINTS) this.points.shift();
  }

  all(): HistoryPoint[] {
    return this.points;
  }
}

export const history = new History();
