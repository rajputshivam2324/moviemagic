// The cities kept warm by cron, with what both sources need to find them.
export interface CitySeed {
  slug: string;
  name: string;
  lat: number;
  lng: number;
  pvrNames: string[];
  districtKey: string;
}

export const NCR_SLUG = "delhi-ncr";
/** cinemaInfo.city / PVR city names that make up Delhi NCR */
export const NCR_CITIES = ["Delhi", "New Delhi", "Gurgaon", "Gurugram", "Noida", "Greater Noida", "Noida Ext.", "Ghaziabad", "Faridabad"];
/** District city pages that are folded into Delhi NCR instead of listed again */
export const NCR_DISTRICT_KEYS = ["delhi-ncr", "new-delhi", "delhi", "gurgaon", "gurugram", "noida", "greater-noida", "ghaziabad", "faridabad"];

export const POPULAR: CitySeed[] = [
  { slug: NCR_SLUG, name: "Delhi NCR", lat: 28.6139, lng: 77.209, pvrNames: ["Delhi", "Gurgaon", "Gurugram", "Noida", "Greater Noida", "Noida Ext.", "Ghaziabad", "Faridabad"], districtKey: "delhi-ncr" },
  { slug: "mumbai", name: "Mumbai", lat: 19.076, lng: 72.8777, pvrNames: ["Mumbai"], districtKey: "mumbai" },
  { slug: "bengaluru", name: "Bengaluru", lat: 12.9716, lng: 77.5946, pvrNames: ["Bengaluru", "Bangalore"], districtKey: "bengaluru" },
  { slug: "hyderabad", name: "Hyderabad", lat: 17.385, lng: 78.4867, pvrNames: ["Hyderabad"], districtKey: "hyderabad" },
  { slug: "chennai", name: "Chennai", lat: 13.0827, lng: 80.2707, pvrNames: ["Chennai"], districtKey: "chennai" },
  { slug: "pune", name: "Pune", lat: 18.5204, lng: 73.8567, pvrNames: ["Pune"], districtKey: "pune" },
  { slug: "kolkata", name: "Kolkata", lat: 22.5726, lng: 88.3639, pvrNames: ["Kolkata"], districtKey: "kolkata" },
  { slug: "ahmedabad", name: "Ahmedabad", lat: 23.0225, lng: 72.5714, pvrNames: ["Ahmedabad"], districtKey: "ahmedabad" },
  { slug: "jaipur", name: "Jaipur", lat: 26.9124, lng: 75.7873, pvrNames: ["Jaipur"], districtKey: "jaipur" },
  { slug: "lucknow", name: "Lucknow", lat: 26.8467, lng: 80.9462, pvrNames: ["Lucknow"], districtKey: "lucknow" },
];
