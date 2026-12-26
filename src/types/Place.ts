export interface Position {
  lat: number;
  lng: number;
}

// Names around the car; an empty string means that the map has none.
export interface Place {
  road: string;
  near: string;
  area: string;
}

// The used part of a Nominatim answer; it holds only `error` where the map has nothing.
export interface ReverseAnswer {
  name?: string;
  lat?: string;
  lon?: string;
  address?: Record<string, string>;
}
