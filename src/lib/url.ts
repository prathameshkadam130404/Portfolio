/**
 * Paths inside the site. The site is served from a sub-path on GitHub Pages ('/Portfolio/'), so a
 * link or a fetched model must never start with a bare '/'. Vite replaces import.meta.env.BASE_URL
 * at build time, so this works in .astro templates and in the browser bundles alike.
 */

/** The site's base path, always ending in one slash: '/' locally, '/Portfolio/' when deployed. */
export const base = import.meta.env.BASE_URL.replace(/\/?$/, '/');

/** A path inside the site: href('lab/acr/'), href('models/gateway.glb'), href('#contact'). */
export const href = (path: string) => base + path.replace(/^\//, '');
