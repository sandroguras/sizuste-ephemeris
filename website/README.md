# Sizuste public website mockup

[Download the standalone page](index.html?raw=1) and open the saved HTML in a browser. Select a planet, step through 2027, download a day or year of data as CSV, or copy the corresponding Node example. Positions are sampled daily at 00:00 TT. The radial spacing is illustrative.

![Sizuste almanac on desktop](preview.jpg)

Run `node website/generate.mjs` from the repository root to refresh the embedded positions after changing the engine. The page works offline and makes no requests until you follow an external link.
