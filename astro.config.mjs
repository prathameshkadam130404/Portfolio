// @ts-check
import { defineConfig, fontProviders } from 'astro/config';

// https://astro.build/config
export default defineConfig({
  // GitHub Pages: the Portfolio repository serves the site at /Portfolio/ (links go through src/lib/url.ts).
  site: 'https://prathameshkadam130404.github.io',
  base: '/Portfolio',
  // Fonts are downloaded at build time and served from this site (no runtime Google requests).
  fonts: [
    {
      // Bluu Next (Jean-Baptiste Morizot, Velvetyne, SIL OFL 1.1; licence beside the files): a heavy,
      // inky serif for heads only. It ships one weight, so every weight the CSS asks for maps to it
      // and the browser never fakes a bolder one. Labels and small type use the body face.
      provider: fontProviders.local(),
      name: 'Bluu Next',
      cssVariable: '--font-display',
      fallbacks: ['Georgia', 'serif'],
      options: {
        variants: [
          { src: ['./src/assets/fonts/bluu-next/BluuNext-Bold.woff2'], weight: '100 900', style: 'normal' },
          { src: ['./src/assets/fonts/bluu-next/BluuNext-BoldItalic.woff2'], weight: '100 900', style: 'italic' },
        ],
      },
    },
    {
      provider: fontProviders.google(),
      name: 'Literata',
      cssVariable: '--font-body',
      weights: ['300 700'],
      styles: ['normal', 'italic'],
      fallbacks: ['Georgia', 'serif'],
    },

    // One type voice per 3D world, taken from what would be lettered in that world (docs §19.1).
    // Each world page loads only its own faces; the masthead keeps the site's two.
    {
      // ACR: a reference library. Catalogue cards, slips and citations are typed.
      provider: fontProviders.google(),
      name: 'Courier Prime',
      cssVariable: '--font-acr',
      weights: ['400', '700'],
      styles: ['normal', 'italic'],
      fallbacks: ['Courier New', 'monospace'],
    },
    {
      // ACR reading text: the card is typed, the book it points to is typeset.
      provider: fontProviders.google(),
      name: 'Libre Baskerville',
      cssVariable: '--font-acr-text',
      weights: ['400', '700'],
      styles: ['normal', 'italic'],
      fallbacks: ['Georgia', 'serif'],
    },
    {
      // MLOps: an aero engine. B612 was drawn for Airbus cockpit displays.
      provider: fontProviders.google(),
      name: 'B612',
      cssVariable: '--font-mlops',
      weights: ['400', '700'],
      styles: ['normal', 'italic'],
      fallbacks: ['Arial', 'sans-serif'],
    },
    {
      // MLOps title block and callout numbers.
      provider: fontProviders.google(),
      name: 'B612 Mono',
      cssVariable: '--font-mlops-mono',
      weights: ['400', '700'],
      styles: ['normal'],
      fallbacks: ['Consolas', 'Courier New', 'monospace'],
    },
    {
      // Governor: British railway signals. Cabin is drawn after Johnston (Underground Railway
      // signs, 1916) and Gill Sans (the LNER's lettering, 1929).
      provider: fontProviders.google(),
      name: 'Cabin',
      cssVariable: '--font-gov',
      weights: ['400 700'],
      styles: ['normal'],
      fallbacks: ['Gill Sans', 'Arial', 'sans-serif'],
    },
    {
      // Signal plates and lever badges: the narrow cut.
      provider: fontProviders.google(),
      name: 'Cabin Condensed',
      cssVariable: '--font-gov-cond',
      weights: ['500', '600', '700'],
      styles: ['normal'],
      fallbacks: ['Arial Narrow', 'Arial', 'sans-serif'],
    },
    {
      // Paper: an engraved sea chart. The modern face grew out of copperplate engraving;
      // roman for land, italic for water.
      provider: fontProviders.google(),
      name: 'Old Standard TT',
      cssVariable: '--font-paper',
      weights: ['400', '700'],
      styles: ['normal', 'italic'],
      fallbacks: ['Georgia', 'serif'],
    },
    {
      // Old Standard TT on Google Fonts has no Greek; this supplies rho in the same Didot manner.
      provider: fontProviders.google(),
      name: 'GFS Didot',
      cssVariable: '--font-paper-greek',
      weights: ['400'],
      styles: ['normal'],
      subsets: ['greek'],
      fallbacks: [],
      optimizedFallbacks: false,
    },
    {
      // Night Studio: hand lettering for the slate and the cards.
      provider: fontProviders.google(),
      name: 'Shantell Sans',
      cssVariable: '--font-studio',
      weights: ['300 800'],
      styles: ['normal'],
      fallbacks: ['Trebuchet MS', 'sans-serif'],
    },
    {
      // Night Studio reading text: a face drawn for news, for the press.
      provider: fontProviders.google(),
      name: 'Newsreader',
      cssVariable: '--font-studio-text',
      weights: ['300 700'],
      styles: ['normal', 'italic'],
      fallbacks: ['Georgia', 'serif'],
    },
    {
      // The gateway's night machine: a condensed display serif with the cut of brass instrument
      // plates and engraved dials, lit like the lamp in the orrery (docs §19.6).
      provider: fontProviders.google(),
      name: 'Instrument Serif',
      cssVariable: '--font-gateway',
      weights: ['400'],
      styles: ['normal', 'italic'],
      fallbacks: ['Georgia', 'serif'],
    },
    {
      // Its reading and label face: the same family's sans, plain enough for small sizes on black.
      provider: fontProviders.google(),
      name: 'Instrument Sans',
      cssVariable: '--font-gateway-text',
      weights: ['400 700'],
      styles: ['normal', 'italic'],
      fallbacks: ['Arial', 'sans-serif'],
    },
  ],
  // Strict CSP: Astro hashes its own scripts and styles; everything else is self-only.
  security: {
    csp: {
      directives: [
        "default-src 'none'",
        "img-src 'self' data: blob:", // blob: textures inside .glb models
        "font-src 'self'",
        "connect-src 'self' blob:",
        "base-uri 'none'",
        "form-action 'none'",
        "object-src 'none'",
      ],
    },
  },
});
