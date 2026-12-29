/**
 * Minimal element builder for SVG.
 *
 * Exists because there is no framework here (ADR 0004) and the ported components are dense
 * nested markup. Without it the port becomes an unreadable wall of `setAttribute` calls.
 *
 * ⚠️ Attribute names are **real SVG attribute names**, not the camelCase JSX spellings the
 * source components use: `stroke-width`, not `strokeWidth`; `text-anchor`, not `textAnchor`.
 * A camelCase name is not an error — it sets an attribute the renderer ignores, so the element
 * simply appears unstyled with nothing logged. This is the single easiest mistake to make when
 * porting from TSX, which is why the specs assert on rendered attribute names.
 */

export const SVG_NS = "http://www.w3.org/2000/svg";

const CAMEL_CASE_SVG_ATTRIBUTES = [
  "viewBox",
  "stdDeviation",
  "maskUnits",
  "gradientUnits",
  "startOffset",
  "preserveAspectRatio",
  "gradientTransform",
  "patternUnits",
  "patternContentUnits",
  "patternTransform",
  "clipPathUnits",
  "maskContentUnits",
  "textLength",
  "lengthAdjust",
  "spreadMethod",
  "filterUnits",
  "primitiveUnits",
  "markerUnits",
  "markerWidth",
  "markerHeight",
  "refX",
  "refY",
  "baseFrequency",
  "numOctaves",
  "stitchTiles",
  "surfaceScale",
  "specularConstant",
  "specularExponent",
  "diffuseConstant",
  "kernelMatrix",
  "kernelUnitLength",
  "targetX",
  "targetY",
  "edgeMode",
  "tableValues",
  "xChannelSelector",
  "yChannelSelector",
  "limitingConeAngle",
  "pointsAtX",
  "pointsAtY",
  "pointsAtZ",
  "attributeName",
  "attributeType",
  "calcMode",
  "keyTimes",
  "keySplines",
  "repeatCount",
  "repeatDur",
  "zoomAndPan",
  "systemLanguage",
  "requiredExtensions",
  "requiredFeatures",
  "externalResourcesRequired",
  "preserveAlpha",
  "baseProfile",
  "contentScriptType",
  "contentStyleType",
] as const;

export type ValidCamelCaseSvgAttribute = (typeof CAMEL_CASE_SVG_ATTRIBUTES)[number];

export const VALID_CAMEL_CASE_SVG_ATTRIBUTES: ReadonlySet<string> = new Set(
  CAMEL_CASE_SVG_ATTRIBUTES
);

export type SvgAttributeValue = string | number | undefined;

export type SvgAttributes<
  T extends Record<string, SvgAttributeValue> = Record<string, SvgAttributeValue>,
> = {
  [K in keyof T]: string extends K
    ? SvgAttributeValue
    : K extends string
      ? K extends Lowercase<K> | ValidCamelCaseSvgAttribute
        ? SvgAttributeValue
        : never
      : never;
};

export type SvgChild = Node | string;

const JSX_ATTRIBUTE_SUGGESTIONS: Record<string, string> = {
  className: "class",
  htmlFor: "for",
  tabIndex: "tabindex",
};

function suggestSvgAttributeName(name: string): string {
  return (
    JSX_ATTRIBUTE_SUGGESTIONS[name] ??
    name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase()
  );
}

/**
 * Build an SVG element. `undefined` attribute values are skipped, so optional attributes can be
 * passed inline without a conditional spread. String children become text nodes.
 *
 * Rejects non-allowlisted attribute keys containing uppercase letters at both compile time and
 * runtime so JSX camelCase spellings (`strokeWidth`, `textAnchor`) fail loudly instead of
 * silently setting ignored attributes.
 */
export function svg<
  K extends keyof SVGElementTagNameMap,
  T extends Record<string, SvgAttributeValue> = Record<string, SvgAttributeValue>,
>(
  tag: K,
  attributes: T & SvgAttributes<T> = {} as T & SvgAttributes<T>,
  children: SvgChild[] = []
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG_NS, tag);

  for (const [name, value] of Object.entries(attributes)) {
    if (/[A-Z]/.test(name) && !VALID_CAMEL_CASE_SVG_ATTRIBUTES.has(name)) {
      throw new Error(
        `Invalid SVG attribute "${name}" on <${tag}>: use real SVG attribute "${suggestSvgAttributeName(name)}" instead of JSX camelCase.`
      );
    }
    if (value === undefined) continue;
    element.setAttribute(name, String(value));
  }

  if (children.length > 0) {
    element.append(...children);
  }

  return element;
}
