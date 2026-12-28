export interface Pos { lat: number; lng: number; acc: number | null }

/** The phone's position right now, or null if the worker refuses / it takes too long. */
export function getPosition(timeoutMs = 8000): Promise<Pos | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy ?? null }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 30000 },
    );
  });
}

export const mapLink = (lat: number, lng: number) => `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`;

/** A distance stored in metres, shown the US way: "160 ft", "0.9 mi". */
export function fmtDist(m: number | null | undefined) {
  if (m == null) return '';
  const ft = Math.round((m * 3.28084) / 10) * 10;
  return ft < 1000 ? `${ft} ft` : `${(m / 1609.344).toFixed(1)} mi`;
}
