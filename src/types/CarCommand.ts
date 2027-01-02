// The Fleet API names of the commands that the web UI can send.
export const CAR_COMMANDS = ['wake_up', 'charge_start', 'charge_stop'] as const;
export type CarCommand = (typeof CAR_COMMANDS)[number];
