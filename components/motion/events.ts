/** The hero and other sections open the header's dialogs through window events. */
export const SEARCH_EVENT = "mm:search";
export const CITY_EVENT = "mm:city";
export const openSearch = () => window.dispatchEvent(new CustomEvent(SEARCH_EVENT));
export const openCity = () => window.dispatchEvent(new CustomEvent(CITY_EVENT));
