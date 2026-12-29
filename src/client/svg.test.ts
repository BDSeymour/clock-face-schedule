import { describe, expect, it } from "vitest";
import { SVG_NS, type SvgAttributes, VALID_CAMEL_CASE_SVG_ATTRIBUTES, svg } from "./svg";

describe("svg", () => {
  it("creates elements in the SVG namespace", () => {
    const circle = svg("circle");

    expect(circle.namespaceURI).toBe(SVG_NS);
    expect(circle).toBeInstanceOf(SVGElement);
  });

  it.each([
    ["stroke-width", 1.5, "1.5"],
    ["text-anchor", "middle", "middle"],
    ["dominant-baseline", "central", "central"],
    ["font-weight", 700, "700"],
    ["r", 0, "0"],
    ["data-testid", "dial-arc", "dial-arc"],
    ["aria-label", "Analog clock", "Analog clock"],
  ])("sets %s, stringifying the value", (name, value, expected) => {
    expect(svg("circle", { [name]: value }).getAttribute(name)).toBe(expected);
  });

  it.each([
    ["svg", "viewBox", "0 0 600 600"],
    ["feGaussianBlur", "stdDeviation", "2"],
    ["mask", "maskUnits", "userSpaceOnUse"],
    ["linearGradient", "gradientUnits", "userSpaceOnUse"],
    ["textPath", "startOffset", "50%"],
  ] as const)("permits allowlisted SVG camelCase attribute %s[%s]", (tag, name, value) => {
    expect(VALID_CAMEL_CASE_SVG_ATTRIBUTES.has(name)).toBe(true);
    expect(svg(tag, { [name]: value }).getAttribute(name)).toBe(value);
  });

  it.each([
    ["strokeWidth", 2, "stroke-width"],
    ["fontSize", 14, "font-size"],
    ["textAnchor", "middle", "text-anchor"],
    ["dominantBaseline", "central", "dominant-baseline"],
    ["fillOpacity", 0.5, "fill-opacity"],
    ["className", "ring", "class"],
    ["tabIndex", 0, "tabindex"],
  ])(
    "throws a helpful error for JSX camelCase attribute %s, suggesting %s",
    (badName, value, suggested) => {
      expect(() => svg("circle", { [badName]: value })).toThrow(
        new RegExp(`${badName}.*${suggested}`)
      );
    }
  );

  it("throws even when a JSX camelCase attribute value is undefined", () => {
    const attrs: Record<string, string | number | undefined> = { strokeWidth: undefined };
    expect(() => svg("line", attrs)).toThrow(/strokeWidth.*stroke-width/);
  });

  it("enforces kebab-case at the type level while allowing kebab-case, data-*, aria-*, and SVG camelCase", () => {
    const valid = svg("svg", {
      viewBox: "0 0 100 100",
      "data-testid": "ok",
      "aria-label": "ok",
      "stroke-width": 2,
    });
    expect(valid.getAttribute("viewBox")).toBe("0 0 100 100");

    // @ts-expect-error JSX camelCase attribute rejected at compile time
    const badAttrs: SvgAttributes<{ strokeWidth: number }> = { strokeWidth: 2 };
    expect(badAttrs).toBeDefined();

    // @ts-expect-error JSX camelCase attribute rejected on svg() call
    expect(() => svg("text", { textAnchor: "middle" })).toThrow(/textAnchor.*text-anchor/);
    // @ts-expect-error JSX camelCase attribute rejected on svg() call
    expect(() => svg("text", { fontSize: 12 })).toThrow(/fontSize.*font-size/);
    // @ts-expect-error JSX camelCase attribute rejected on svg() call
    expect(() => svg("g", { className: "x" })).toThrow(/className.*class/);
  });

  it("skips undefined attributes so optional ones need no conditional spread", () => {
    const line = svg("line", { stroke: undefined, "stroke-width": 2 });

    expect(line.hasAttribute("stroke")).toBe(false);
    expect(line.getAttribute("stroke-width")).toBe("2");
  });

  it("appends string children as text", () => {
    expect(svg("text", {}, ["12"]).textContent).toBe("12");
  });

  it("appends element children in order", () => {
    const group = svg("g", {}, [svg("circle"), svg("line")]);

    expect([...group.children].map((child) => child.tagName)).toEqual(["circle", "line"]);
  });
});
