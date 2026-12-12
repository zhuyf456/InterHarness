// The page's colours for the scripts that draw (stack.js, hero.js, method.js, viewer.js). They are defined once, as
// CSS variables in site.css (:root); this reads them from the computed style, so a script repeats no colour of its
// own and follows the accent (--accent). Read when asked, not when the module loads, so the style sheet is
// there; kept once read.
const seen = new Map();
let probe = null;
// [r, g, b, a]: r, g, b 0 to 255, a 0 to 1. Any colour CSS knows, as the canvas parses it
export function rgba(name) {
  if (!seen.has(name)) {
    const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    probe ??= document.createElement("canvas").getContext("2d");
    probe.fillStyle = "#000";
    if (value) probe.fillStyle = value;
    else console.warn(`palette: no colour ${name} in site.css`);
    const s = probe.fillStyle;                            // "#rrggbb", or "rgba(r, g, b, a)" where it is see-through
    seen.set(name, s[0] === "#" ? [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)).concat(1) : s.match(/[\d.]+/g).map(Number));
  }
  return seen.get(name);
}
export const rgb = (name) => rgba(name).slice(0, 3);
// 0xrrggbb, for three.js
export const hex = (name) => { const [r, g, b] = rgba(name); return (r << 16) | (g << 8) | b; };
// the variable as CSS has it, for a canvas or an element's style ("rgba(…)" where it is see-through)
export const css = (name) => { const [r, g, b, a] = rgba(name); return a < 1 ? `rgba(${r},${g},${b},${a})` : `rgb(${r},${g},${b})`; };
