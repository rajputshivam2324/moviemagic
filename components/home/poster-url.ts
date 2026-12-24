/** Same-origin copy of a poster through the image optimiser, so WebGL may read it. */
export const optimised = (url: string) => `/_next/image?url=${encodeURIComponent(url)}&w=1080&q=75`;

/** Some listings only carry a wide still; those are laid out differently. */
export const isPortrait = (url: string | null): url is string => !!url && !/landscape/i.test(url);

/** BookMyShow poster URLs burn a star rating and vote count into the art
 *  through URL transforms. Ask for the plain portrait instead. */
export const cleanPoster = (url: string) =>
  url.includes("bmscdn.com") && /portrait/i.test(url)
    ? url.replace(/\/tr:[^/]*l-text[^/]*\//, "/tr:w-1000,h-1500/")
    : url;

/** A 32px copy, for soft floods of colour. */
export const tiny = (url: string) => `/_next/image?url=${encodeURIComponent(url)}&w=32&q=75`;
