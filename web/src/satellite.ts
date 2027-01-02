import L from 'leaflet';

const TILES = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile';
const FULL_COVERAGE = 18; // closer photos exist only in some areas, mostly cities

// Closer in than that, the enlarged photo from the level above is shown at once, and the sharp one
// over it where there is one. Waiting for the answer first would leave gaps while the car drives.
const SatelliteLayer = L.GridLayer.extend({
  createTile(this: L.GridLayer, { x, y, z }: L.Coords, done: L.DoneCallback): HTMLElement {
    const tile = document.createElement('div');
    tile.style.overflow = 'hidden';
    const size = this.getTileSize().x;
    const levels = z > FULL_COVERAGE ? [FULL_COVERAGE, z] : [z];
    let waiting = levels.length;
    let shown = false;
    for (const level of levels) {
      const scale = 2 ** (z - level);
      const image = document.createElement('img');
      image.alt = '';
      image.referrerPolicy = 'strict-origin-when-cross-origin';
      Object.assign(image.style, {
        position: 'absolute',
        width: `${size * scale}px`,
        height: `${size * scale}px`,
        left: `${-(x % scale) * size}px`,
        top: `${-(y % scale) * size}px`,
      });
      image.onload = () => {
        waiting--;
        if (!shown) done(undefined, tile);
        shown = true;
      };
      image.onerror = () => {
        image.remove();
        if (--waiting === 0 && !shown) done(new Error('No satellite photo'), tile);
      };
      // Without blankTile=false a missing photo is a picture that says "Map data not yet available".
      image.src = `${TILES}/${level}/${Math.floor(y / scale)}/${Math.floor(x / scale)}?blankTile=false`;
      tile.append(image);
    }
    return tile;
  },
}) as unknown as new (options: L.GridLayerOptions) => L.GridLayer;

export const satelliteLayer = () =>
  new SatelliteLayer({ maxZoom: 19, attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics' });
