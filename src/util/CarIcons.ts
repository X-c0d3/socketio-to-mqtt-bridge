export interface CarIcons {
  isLocked: boolean;
  isPluggedIn: boolean;
  // Null when TeslaMate does not know. It shows an icon only for an open door, for all doors together.
  doorsOpen: boolean | null;
  windowsOpen: boolean | null;
  sentryMode: boolean | null;
  climateOn: boolean | null;
}

// From the tooltips of the icons beside the car's name on the TeslaMate page.
export const readCarIcons = (tooltips: string[]): CarIcons => {
  const shown = (name: string): boolean => tooltips.some((tooltip) => tooltip.toLowerCase() === name);
  // The lock icon is there as soon as TeslaMate has any state of the car; without it, a missing icon says nothing.
  const known = shown('locked') || shown('unlocked');
  const read = (name: string): boolean | null => (shown(name) ? true : known ? false : null);
  return {
    isLocked: shown('locked'),
    isPluggedIn: shown('plugged in'),
    doorsOpen: read('doors open'),
    windowsOpen: read('windows open'),
    sentryMode: read('sentry mode'),
    climateOn: read('preconditioning'),
  };
};
