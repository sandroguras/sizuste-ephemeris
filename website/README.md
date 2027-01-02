# Sizuste public website mockup

[Download the standalone page](index.html?raw=1) and open the saved HTML in a browser. Select a planet, step through 2027, download a day or year of data as CSV, or copy the corresponding Node example. Positions are sampled daily at 00:00 TT. The radial spacing is illustrative.

![Sizuste almanac on desktop](preview.jpg)

Run `node website/generate.mjs` from the repository root to refresh the embedded positions after changing the engine. The page works offline and makes no requests until you follow an external link.

## Logo options

Open [the comparison page](logos/index.html) locally and select any of the four SVGs to preview it at header size. The almanac uses [Comet](letters/comet.svg) in its header and favicon.

![Meridian, Eclipse, Solstice and Transit](logos/options.png)

## Letter S studies

Open [the S gallery](letters/index.html) in a browser with the SVG files alongside it. Choose a mark to try it in the header and browser tab. Comet is option 05.

![Polaris, Equinox, Kepler, Parallax, Comet and Sundial](letters/options.png)

The standalone page embeds the Latin variable face from @fontsource-variable/manrope 6.0.1. Its SIL Open Font License and copyright are included in the page. No font server is required. Run `node website/check.mjs` with Chrome installed for width, offline, keyboard, logo and CSV checks.
