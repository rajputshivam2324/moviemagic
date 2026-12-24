// The same film arrives under several ids ("…-hindi" per channel, spelling
// variants). It is one national identity; show counts are per city.
const LANGS = "hindi|english|tamil|telugu|malayalam|kannada|punjabi|bengali|marathi|gujarati|bhojpuri|rajasthani|haryanvi|odia|assamese|urdu|japanese|korean";
const stripLang = (id: string) => id.replace(new RegExp(`-(${LANGS})$`), "");

const ALIASES: Record<string, string> = {
  "doraemon-the-movie-new-nobita-and-the-castle-of-t": "doraemon-the-movie-new-nobita-and-the-castle-of-the-undersea-devil",
  "doraemon-castle-of-the-undersea-devil": "doraemon-the-movie-new-nobita-and-the-castle-of-the-undersea-devil",
};

export const filmId = (movieId: string): string => {
  const stripped = stripLang(movieId);
  return ALIASES[stripped] ?? stripped;
};
