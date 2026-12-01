// API base for GitHub Pages (https://www.scottkirvan.com/GOMAC/tourguide/).
// A blank string means same-origin, which the backend serves at /config.js on :8092.
window.GOMAC_TOURGUIDE_API_BASE =
  typeof window.GOMAC_TOURGUIDE_API_BASE === "string"
    ? window.GOMAC_TOURGUIDE_API_BASE
    : "https://theflea.tail6388a4.ts.net:8092";
