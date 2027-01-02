export interface SavedPlace {
  name: string;
  lat: number;
  lng: number;
}

// `active` and `solar` are positions in the list.
export interface Places {
  list: SavedPlace[];
  active: number; // the distance of the car is measured from here
  solar: number; // the home with the solar panels; charging is controlled only here
  radiusM: number; // the car counts as being at a place within this many metres
  whileParked: boolean; // also measure and show the distance of a parked car
}
