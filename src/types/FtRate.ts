// The fuel charge (Ft) of homes, and the first and last month it is for.
export interface FtRate {
  rate: number; // THB per kWh
  from: string; // YYYY-MM
  to: string;
}
