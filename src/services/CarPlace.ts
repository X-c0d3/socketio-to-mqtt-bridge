import axios from 'axios';
import https from 'https';
import { createPlaceFinder } from './PlaceFinder';
import { ReverseAnswer } from '../types/Place';

const REQUEST_GAP_MS = 1100; // Nominatim allows one request per second
// TeslaFleetApi.ts turns certificate checks off for all of Axios; the car's position needs them.
const httpsAgent = new https.Agent({ rejectUnauthorized: true });

export const carPlace = createPlaceFinder(async ({ lat, lng }, layer) => {
  if (layer === 'poi') await new Promise((resolve) => setTimeout(resolve, REQUEST_GAP_MS));
  const response = await axios.get<ReverseAnswer>('https://nominatim.openstreetmap.org/reverse', {
    params: { format: 'jsonv2', lat, lon: lng, layer, zoom: layer === 'poi' ? 18 : 17, 'accept-language': 'th,en' },
    headers: { 'User-Agent': 'home-dashboard/1.0' },
    timeout: 8000,
    httpsAgent,
  });
  return response.data;
});
