// Unit tests for docx html.
import { describe, expect, it } from "vitest";
import { sanitizeDocxHtml, isDocx } from "./docx-html";

describe("sanitizeDocxHtml", () => {
  it("keeps document structure", () => {
    const out = sanitizeDocxHtml("<h1>T</h1><p>a <strong>b</strong></p><table><tr><td colspan=\"2\">x</td></tr></table>");
    expect(out).toContain("<h1>T</h1>");
    expect(out).toContain("<strong>b</strong>");
    expect(out).toContain('colspan="2"');
  });
  it("strips scripts, handlers, styles and js links", () => {
    const out = sanitizeDocxHtml(
      '<p onclick="x()" style="color:red">hi</p><script>alert(1)</script><a href="javascript:alert(1)">l</a><iframe src="//e"></iframe><svg onload="x"></svg>',
    );
    expect(out).not.toMatch(/script|onclick|style=|javascript:|iframe|svg|onload/i);
    expect(out).toContain("hi");
  });
  it("only allows inline data images and safe links", () => {
    const out = sanitizeDocxHtml(
      '<img src="https://evil/x.png"><img src="data:image/png;base64,AAAA" alt="a"><a href="https://ok.test">k</a>',
    );
    expect(out).not.toContain("evil");
    expect(out).toContain("data:image/png;base64,AAAA");
    expect(out).toContain('rel="noopener noreferrer"');
  });
  it("detects docx by mime or name", () => {
    expect(isDocx(null, "a.DOCX")).toBe(true);
    expect(isDocx(null, "a.doc")).toBe(false);
  });
});
