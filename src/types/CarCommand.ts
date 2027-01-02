// The commands that the web UI can send; TeslaFleetApi.ts translates them for the Fleet API.
export const CAR_COMMANDS = ['wake_up', 'charge_start', 'charge_stop', 'trunk_rear', 'trunk_front'] as const;
export type CarCommand = (typeof CAR_COMMANDS)[number];
export const isTrunkCommand = (command: CarCommand): boolean => command === 'trunk_rear' || command === 'trunk_front';
