import { CAR_CORNERS, CarCorner, CarOpenings } from '../types/CarOpenings';

const TOPIC_NAMES: Record<CarCorner, string> = {
  driverFront: 'driver_front', driverRear: 'driver_rear', passengerFront: 'passenger_front', passengerRear: 'passenger_rear',
};

// What is open on the car, from the topics that TeslaMate publishes below teslamate/cars/<id>.
// Its page shows only whether any door is open. TeslaMate retains the values and sends them on a change,
// so a value has no age; `clear` forgets them when the broker is lost.
export const createCarOpenings = (getBase: () => string) => {
  const values = new Map<string, boolean>();
  const read = (name: string): boolean | null => values.get(name) ?? null;
  const names = [
    ...CAR_CORNERS.flatMap((corner) => [`${TOPIC_NAMES[corner]}_door_open`, `${TOPIC_NAMES[corner]}_window_open`]),
    'trunk_open', 'frunk_open',
  ];
  const corners = (part: 'door' | 'window') =>
    Object.fromEntries(CAR_CORNERS.map((corner) => [corner, read(`${TOPIC_NAMES[corner]}_${part}_open`)])) as Record<CarCorner, boolean | null>;

  return {
    topics: (): string[] => names.map((name) => `${getBase()}/${name}`),
    // Returns false for a topic that is not one of these.
    record: (topic: string, message: string): boolean => {
      const base = getBase();
      const name = topic.slice(base.length + 1);
      if (!topic.startsWith(`${base}/`) || !names.includes(name)) return false;
      if (message === 'true' || message === 'false') values.set(name, message === 'true');
      else values.delete(name); // TeslaMate does not know
      return true;
    },
    clear: (): void => values.clear(),
    get: (): CarOpenings => ({ doors: corners('door'), windows: corners('window'), trunk: read('trunk_open'), frunk: read('frunk_open') }),
  };
};
