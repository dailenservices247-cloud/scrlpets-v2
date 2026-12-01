import { safeExternalFetch } from "@/lib/security/safe-external-fetch";

export type UsGeocodeInput = {
  city?: string | null;
  stateCode?: string | null;
  postalCode?: string | null;
};

export type UsGeocodeResult = {
  latitude: number;
  longitude: number;
  city?: string;
  stateCode?: string;
  source: "zip5" | "city_state" | "zip3" | "external";
};

// State & DC centroids for deterministic offline fallback.
const STATE_CENTROIDS: Record<string, [number, number]> = {
  AL: [32.806671, -86.79113],
  AK: [61.370716, -152.404419],
  AZ: [33.729759, -111.431221],
  AR: [34.969704, -92.373123],
  CA: [36.116203, -119.681564],
  CO: [39.059811, -105.311104],
  CT: [41.597782, -72.755371],
  DE: [39.318523, -75.507141],
  DC: [38.907192, -77.036871],
  FL: [27.766279, -81.686783],
  GA: [33.040619, -83.643074],
  HI: [21.094318, -157.498337],
  ID: [44.240459, -114.478828],
  IL: [40.349457, -88.986137],
  IN: [39.849426, -86.258278],
  IA: [42.011539, -93.210526],
  KS: [38.5266, -96.726486],
  KY: [37.66814, -84.670067],
  LA: [31.169546, -91.867805],
  ME: [44.693947, -69.381927],
  MD: [39.063946, -76.802101],
  MA: [42.230171, -71.530106],
  MI: [43.326618, -84.536095],
  MN: [45.694454, -93.900192],
  MS: [32.741646, -89.678696],
  MO: [38.456085, -92.288368],
  MT: [46.921925, -110.454353],
  NE: [41.12537, -98.268082],
  NV: [38.313515, -117.055374],
  NH: [43.452492, -71.563896],
  NJ: [40.298904, -74.521011],
  NM: [34.840515, -106.248482],
  NY: [42.165726, -74.948051],
  NC: [35.630066, -79.806419],
  ND: [47.528912, -99.784012],
  OH: [40.388783, -82.764915],
  OK: [35.565342, -96.928917],
  OR: [44.572021, -122.070938],
  PA: [40.590752, -77.209755],
  RI: [41.680893, -71.51178],
  SC: [33.856892, -80.945007],
  SD: [44.299782, -99.438828],
  TN: [35.747845, -86.692345],
  TX: [31.054487, -97.563461],
  UT: [40.150032, -111.862434],
  VT: [44.045876, -72.710686],
  VA: [37.769337, -78.169968],
  WA: [47.400902, -121.490494],
  WV: [38.491226, -80.954453],
  WI: [44.268543, -89.616508],
  WY: [42.755966, -107.30249],
};

// High-signal city centroids for instant offline precision.
const CITY_STATE_CENTROIDS: Record<string, [number, number]> = {
  "columbus,OH": [39.9612, -82.9988],
  "cleveland,OH": [41.4993, -81.6944],
  "cincinnati,OH": [39.1031, -84.512],
  "austin,TX": [30.2672, -97.7431],
  "dallas,TX": [32.7767, -96.797],
  "houston,TX": [29.7604, -95.3698],
  "san antonio,TX": [29.4241, -98.4936],
  "new york,NY": [40.7128, -74.006],
  "los angeles,CA": [34.0522, -118.2437],
  "san diego,CA": [32.7157, -117.1611],
  "san francisco,CA": [37.7749, -122.4194],
  "chicago,IL": [41.8781, -87.6298],
  "miami,FL": [25.7617, -80.1918],
  "orlando,FL": [28.5383, -81.3792],
  "tampa,FL": [27.9506, -82.4572],
  "atlanta,GA": [33.749, -84.388],
  "seattle,WA": [47.6062, -122.3321],
  "denver,CO": [39.7392, -104.9903],
  "phoenix,AZ": [33.4484, -112.074],
  "nashville,TN": [36.1627, -86.7816],
  "charlotte,NC": [35.2271, -80.8431],
  "detroit,MI": [42.3314, -83.0458],
  "minneapolis,MN": [44.9778, -93.265],
  "boston,MA": [42.3601, -71.0589],
  "philadelphia,PA": [39.9526, -75.1652],
  "portland,OR": [45.5152, -122.6784],
};

// Specific common 5-digit ZIP codes + 3-digit prefix -> State resolution.
const ZIP5_CENTROIDS: Record<string, { lat: number; lon: number; city: string; stateCode: string }> = {
  "10001": { lat: 40.7506, lon: -73.9972, city: "New York", stateCode: "NY" },
  "30303": { lat: 33.7525, lon: -84.3915, city: "Atlanta", stateCode: "GA" },
  "33101": { lat: 25.7743, lon: -80.1937, city: "Miami", stateCode: "FL" },
  "43215": { lat: 39.965, lon: -83.0054, city: "Columbus", stateCode: "OH" },
  "44114": { lat: 41.5055, lon: -81.6813, city: "Cleveland", stateCode: "OH" },
  "60601": { lat: 41.8864, lon: -87.6186, city: "Chicago", stateCode: "IL" },
  "75201": { lat: 32.7876, lon: -96.7985, city: "Dallas", stateCode: "TX" },
  "77002": { lat: 29.7568, lon: -95.3677, city: "Houston", stateCode: "TX" },
  "78701": { lat: 30.2713, lon: -97.7426, city: "Austin", stateCode: "TX" },
  "80202": { lat: 39.7525, lon: -104.9995, city: "Denver", stateCode: "CO" },
  "90012": { lat: 34.0614, lon: -118.2385, city: "Los Angeles", stateCode: "CA" },
  "98101": { lat: 47.6101, lon: -122.3344, city: "Seattle", stateCode: "WA" },
};

const ZIP3_TO_STATE: Array<[number, number, string]> = [
  [5, 5, "NY"],
  [10, 27, "MA"],
  [28, 29, "RI"],
  [30, 38, "NH"],
  [39, 49, "ME"],
  [50, 59, "VT"],
  [60, 69, "CT"],
  [70, 89, "NJ"],
  [100, 149, "NY"],
  [150, 196, "PA"],
  [197, 199, "DE"],
  [200, 200, "DC"],
  [201, 201, "VA"],
  [202, 205, "DC"],
  [206, 219, "MD"],
  [220, 246, "VA"],
  [247, 268, "WV"],
  [270, 289, "NC"],
  [290, 299, "SC"],
  [300, 319, "GA"],
  [320, 349, "FL"],
  [350, 369, "AL"],
  [370, 385, "TN"],
  [386, 397, "MS"],
  [398, 399, "GA"],
  [400, 427, "KY"],
  [430, 459, "OH"],
  [460, 479, "IN"],
  [480, 499, "MI"],
  [500, 528, "IA"],
  [530, 549, "WI"],
  [550, 567, "MN"],
  [570, 577, "SD"],
  [580, 588, "ND"],
  [590, 599, "MT"],
  [600, 629, "IL"],
  [630, 658, "MO"],
  [660, 679, "KS"],
  [680, 693, "NE"],
  [700, 714, "LA"],
  [716, 729, "AR"],
  [730, 749, "OK"],
  [750, 799, "TX"],
  [800, 816, "CO"],
  [820, 831, "WY"],
  [832, 838, "ID"],
  [840, 847, "UT"],
  [850, 865, "AZ"],
  [870, 884, "NM"],
  [885, 885, "TX"],
  [889, 898, "NV"],
  [900, 961, "CA"],
  [967, 968, "HI"],
  [970, 979, "OR"],
  [980, 994, "WA"],
  [995, 999, "AK"],
];

function stateForZip3(zip3: number): string | null {
  for (const [lo, hi, st] of ZIP3_TO_STATE) {
    if (zip3 >= lo && zip3 <= hi) return st;
  }
  return null;
}

export function normalizeUsZip(raw: string | null | undefined): string | null {
  const m = raw?.trim().match(/^(\d{5})(?:-\d{4})?$/);
  return m ? m[1] : null;
}

export function normalizeUsStateCode(raw: string | null | undefined): string | null {
  const code = raw?.trim().toUpperCase();
  if (!code || !/^[A-Z]{2}$/.test(code)) return null;
  return STATE_CENTROIDS[code] ? code : null;
}

/**
 * Resolves US postal codes or city/state pairs strictly server-side into approximate coordinates
 * so client browsers never run third-party map SDK calls or leak raw location tokens.
 */
export async function geocodeUsLocation(input: UsGeocodeInput): Promise<UsGeocodeResult | null> {
  const zip5 = normalizeUsZip(input.postalCode);
  const cleanCity = input.city?.trim() || null;
  const cleanState = normalizeUsStateCode(input.stateCode);

  if (zip5) {
    const exact = ZIP5_CENTROIDS[zip5];
    if (exact) {
      return {
        latitude: exact.lat,
        longitude: exact.lon,
        city: cleanCity ?? exact.city,
        stateCode: cleanState ?? exact.stateCode,
        source: "zip5",
      };
    }

    if (process.env.NODE_ENV !== "test") {
      try {
        const res = await safeExternalFetch(`https://api.zippopotam.us/us/${zip5}`, {
          timeoutMs: 1500,
          maxBytes: 16_384,
          headers: { Accept: "application/json" },
        });
        if (res.ok) {
          const data = JSON.parse(res.text) as {
            places?: Array<{
              latitude?: string;
              longitude?: string;
              "place name"?: string;
              "state abbreviation"?: string;
            }>;
          };
          const first = data.places?.[0];
          const lat = first?.latitude ? Number(first.latitude) : NaN;
          const lon = first?.longitude ? Number(first.longitude) : NaN;
          if (Number.isFinite(lat) && Number.isFinite(lon)) {
            return {
              latitude: lat,
              longitude: lon,
              city: cleanCity ?? first?.["place name"] ?? undefined,
              stateCode: cleanState ?? first?.["state abbreviation"] ?? undefined,
              source: "external",
            };
          }
        }
      } catch {
        // Fall through cleanly to offline deterministic centroid table.
      }
    }

    const prefixState = stateForZip3(Number(zip5.slice(0, 3)));
    const resolvedState = cleanState ?? prefixState;
    if (resolvedState && STATE_CENTROIDS[resolvedState]) {
      const [lat, lon] = STATE_CENTROIDS[resolvedState];
      return {
        latitude: lat,
        longitude: lon,
        city: cleanCity ?? undefined,
        stateCode: resolvedState,
        source: "zip3",
      };
    }
  }

  if (cleanCity && cleanState) {
    const cityKey = `${cleanCity.toLowerCase()},${cleanState}`;
    const cityCoord = CITY_STATE_CENTROIDS[cityKey];
    if (cityCoord) {
      return {
        latitude: cityCoord[0],
        longitude: cityCoord[1],
        city: cleanCity,
        stateCode: cleanState,
        source: "city_state",
      };
    }
    const stateCoord = STATE_CENTROIDS[cleanState];
    if (stateCoord) {
      return {
        latitude: stateCoord[0],
        longitude: stateCoord[1],
        city: cleanCity,
        stateCode: cleanState,
        source: "city_state",
      };
    }
  }

  if (cleanState && STATE_CENTROIDS[cleanState]) {
    const [lat, lon] = STATE_CENTROIDS[cleanState];
    return {
      latitude: lat,
      longitude: lon,
      stateCode: cleanState,
      source: "city_state",
    };
  }

  return null;
}
