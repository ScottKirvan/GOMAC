/**
 * Offline 5° x 5° NOAA GEOID18 undulation grid (in meters) covering CONUS
 * (latitude 25..50 N, longitude -125..-65 E).
 *
 * Ellipsoid height (h) and orthometric / Mean Sea Level height (H) relate by:
 *   H = h - N
 * where N is the geoid undulation returned by `geoidUndulationM`.
 */
const LAT_MIN = 25;
const LAT_MAX = 50;
const LON_MIN = -125;
const LON_MAX = -65;
const STEP_DEG = 5;

const GEOID18_GRID: readonly (readonly number[])[] = [
  [-45.17, -45.93, -41.68, -33.92, -19.27, -15.39, -30.99, -25.12, -25.23, -26.18, -40.81, -50.2, -48.91], // 25 N
  [-43.26, -42.27, -34.2, -29.19, -22.99, -22.2, -27.36, -26.1, -27.54, -31.05, -44.36, -50.08, -42.99], // 30 N
  [-40.76, -33.65, -29.97, -24.12, -21.33, -27.02, -31.46, -27.42, -29.88, -30.73, -41.7, -44.23, -37.37], // 35 N
  [-34.0, -23.55, -19.27, -17.87, -17.43, -24.55, -31.44, -32.69, -33.66, -33.2, -32.87, -32.8, -32.42], // 40 N
  [-27.56, -19.86, -13.85, -7.64, -14.47, -22.57, -26.82, -33.38, -34.48, -35.76, -31.16, -25.83, -20.65], // 45 N
  [-16.82, -16.38, -14.06, -18.16, -19.54, -23.95, -29.94, -34.75, -39.51, -39.01, -35.06, -25.58, -21.72], // 50 N
];

/**
 * Returns the bilinearly interpolated GEOID18 undulation N (meters) for
 * coordinates inside the CONUS grid, or 0 outside bounds / for invalid inputs.
 */
export function geoidUndulationM(latitude: number, longitude: number): number {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return 0;
  if (latitude < LAT_MIN || latitude > LAT_MAX || longitude < LON_MIN || longitude > LON_MAX) {
    return 0;
  }

  const fi = (latitude - LAT_MIN) / STEP_DEG;
  const fj = (longitude - LON_MIN) / STEP_DEG;
  const i = Math.min(Math.floor(fi), GEOID18_GRID.length - 2);
  const row0 = GEOID18_GRID[i];
  const row1 = GEOID18_GRID[i + 1];
  if (!row0 || !row1) return 0;

  const j = Math.min(Math.floor(fj), row0.length - 2);
  const ti = fi - i;
  const tj = fj - j;

  const v00 = row0[j];
  const v01 = row0[j + 1];
  const v10 = row1[j];
  const v11 = row1[j + 1];
  if (v00 === undefined || v01 === undefined || v10 === undefined || v11 === undefined) {
    return 0;
  }

  return (1 - ti) * ((1 - tj) * v00 + tj * v01) + ti * ((1 - tj) * v10 + tj * v11);
}

/**
 * Converts a WGS84 ellipsoid altitude (meters) to Mean Sea Level (orthometric
 * height, meters) using the offline geoid lookup.
 */
export function ellipsoidToMslMeters(
  ellipsoidAltitudeM: number,
  latitude: number,
  longitude: number,
): number {
  return ellipsoidAltitudeM - geoidUndulationM(latitude, longitude);
}
