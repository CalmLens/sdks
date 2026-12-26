import { Markup } from "./ServerHtml";

const SVG_NS = "http://www.w3.org/2000/svg";

const WORDMARK_GLYPHS = [
  {
    x: 0,
    d: "M387 -12Q282 -12 204 35Q126 81 83 166Q40 250 40 363Q40 476 84 561Q128 645 208 692Q288 739 393 739Q477 739 545 708Q612 677 657 621Q701 564 714 487H593Q574 555 520 593Q466 630 389 630Q319 630 267 598Q215 565 187 505Q158 445 158 364Q158 283 187 223Q216 163 268 130Q320 97 389 97Q466 97 522 135Q578 173 597 237H716Q701 162 656 106Q610 50 541 19Q472 -12 387 -12Z",
  },
  {
    x: 741,
    d: "M210 -13Q132 -13 88 29Q43 71 43 138Q43 206 91 247Q138 287 225 294L376 306V318Q376 356 362 379Q348 401 324 411Q300 421 268 421Q211 421 180 398Q149 375 149 333H57Q57 386 84 425Q110 463 159 485Q208 506 273 506Q337 506 384 484Q430 461 456 416Q481 371 481 303V0H388L378 76Q361 36 315 12Q269 -13 210 -13ZM244 70Q305 70 341 107Q377 143 377 205V232L263 222Q203 217 178 196Q152 175 152 143Q152 106 176 88Q200 70 244 70Z",
  },
  { x: 1282, d: "M175 0H67V740H175Z" },
  {
    x: 1524,
    d: "M173 0H66V491H164L177 402L164 413Q179 451 220 479Q260 506 319 506Q384 506 426 472Q468 437 483 380H464Q475 437 521 472Q566 506 631 506Q718 506 766 457Q814 407 814 321V0H707V294Q707 349 680 379Q652 408 605 408Q573 408 548 394Q523 380 509 353Q494 325 494 285V0H387V295Q387 350 360 379Q332 408 285 408Q253 408 228 394Q202 379 188 352Q173 325 173 285Z",
  },
  { x: 2398, d: "M196 727V0H83V727ZM102 0V104H507V0Z" },
  {
    x: 2918,
    d: "M282 -13Q209 -13 154 20Q98 53 67 112Q35 170 35 246Q35 323 66 381Q96 439 151 473Q206 506 278 506Q350 506 403 476Q455 445 485 390Q514 334 514 259V223L92 222L94 292H406Q406 349 372 383Q337 416 278 416Q233 416 202 397Q170 378 154 341Q137 303 137 249Q137 165 175 121Q212 77 284 77Q336 77 370 97Q404 117 414 156H515Q498 77 437 32Q375 -13 282 -13Z",
  },
  {
    x: 3468,
    d: "M173 0H66V491H164L174 422Q198 462 241 484Q283 506 335 506Q429 506 476 451Q522 396 522 302V0H415V277Q415 344 385 376Q354 408 303 408Q242 408 208 369Q173 329 173 263Z",
  },
  {
    x: 4044,
    d: "M27 146H129Q130 111 155 91Q180 71 224 71Q270 71 295 89Q320 107 320 136Q320 158 307 173Q294 187 258 196L170 216Q105 232 73 265Q40 298 40 355Q40 402 65 436Q89 469 132 488Q175 506 230 506Q285 506 326 487Q367 467 390 432Q413 397 413 349H311Q310 384 288 404Q266 424 226 424Q187 424 165 407Q143 389 143 359Q143 314 210 297L298 277Q360 263 391 232Q422 200 422 144Q422 97 397 61Q371 25 326 6Q281 -13 221 -13Q132 -13 80 31Q27 75 27 146Z",
  },
] as const;

const svgEl = <K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Record<string, string>,
): SVGElementTagNameMap[K] => {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
};

/** Builds the combined CalmLens emblem and wordmark SVG for widget branding. */
export const createBrandLogo = (part = "brand-logo"): SVGSVGElement =>
  drawBrandLogo<SVGElement>(svgEl, part) as SVGSVGElement;

/** The same logo, for a server's HTML. */
export const brandLogoMarkup = (part = "brand-logo"): Markup =>
  drawBrandLogo((tag, attributes) => new Markup(tag, attributes), part);

function drawBrandLogo<N extends { append(...nodes: N[]): void }>(
  make: (tag: "svg" | "g" | "path" | "circle", attributes: Record<string, string>) => N,
  part: string,
): N {
  const svg = make("svg", {
    viewBox: "0 0 496 76",
    fill: "currentColor",
    focusable: "false",
    preserveAspectRatio: "xMinYMid meet",
    "aria-hidden": "true",
    ...(part ? { "data-cl-part": part } : {}),
  });

  const emblem = make("g", { transform: "translate(0 -9) scale(.92)" });
  emblem.append(
    make("path", { d: "M12 48a38 38 0 0 1 76 0H76a26 26 0 0 0-52 0H12Z" }),
    make("circle", { cx: "50", cy: "38", r: "8" }),
    make("path", {
      d: "M10 56h80C87 78 70 92 50 92S13 78 10 56Zm15 11c5 9 14 14 25 14s20-5 25-14H25Z",
      "fill-rule": "evenodd",
    }),
  );

  const wordmark = make("g", { transform: "translate(104 69) scale(.0865 -.0865)" });
  for (const glyph of WORDMARK_GLYPHS) {
    wordmark.append(make("path", { transform: `translate(${glyph.x})`, d: glyph.d }));
  }

  svg.append(emblem, wordmark);
  return svg;
}
