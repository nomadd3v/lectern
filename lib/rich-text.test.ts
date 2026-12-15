// Unit tests for rich text.
import { describe, expect, it } from "vitest";
import {
  RICH_TEXT_JSON_MAX_CHARS,
  RICH_TEXT_SIZES,
  sanitizeRichText,
  sanitizeStyle,
  toPlainText,
} from "@/lib/rich-text";

const text = (t: string, format = 0, style = "") => ({ type: "text", text: t, format, style, mode: "normal", detail: 0, version: 1 });
const para = (...children: unknown[]) => ({ type: "paragraph", children, direction: "ltr", format: "", indent: 0, version: 1 });
const doc = (...children: unknown[]) => ({ root: { type: "root", children, direction: "ltr", format: "", indent: 0, version: 1 } });
const run = (d: unknown) => sanitizeRichText(JSON.stringify(d));

describe("sanitizeStyle", () => {
  it("keeps only whitelisted font sizes", () => {
    for (const s of RICH_TEXT_SIZES) {
      if (s.value) expect(sanitizeStyle(`font-size: ${s.value};`)).toBe(`font-size: ${s.value};`);
    }
    expect(sanitizeStyle("font-size: 99px;")).toBe("");
    expect(sanitizeStyle("")).toBe("");
    expect(sanitizeStyle(5)).toBe("");
  });
  it("drops url(), background and other declarations but keeps a valid size beside them", () => {
    expect(sanitizeStyle("background: url(https://evil.test/x.png)")).toBe("");
    expect(sanitizeStyle("position: fixed; font-size: 1.25rem; color: red")).toBe("font-size: 1.25rem;");
    expect(sanitizeStyle("font-size: 1.25rem url(x)")).toBe("");
  });
});

describe("sanitizeRichText", () => {
  it("accepts a normal document and derives plain text", () => {
    const r = run(doc(para(text("Hello ", 1), text("world", 10, "font-size: 1.25rem;")), para(text("second"))));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.text).toBe("Hello world\nsecond");
  });
  it("strips format bits other than bold/italic/underline and rebuilds the node", () => {
    const r = run(doc(para({ ...text("x", 1 | 4 | 16 | 64), onclick: "evil()" })));
    expect(r.ok).toBe(true);
    if (r.ok) {
      const t = (r.doc.root.children[0] as { children: Record<string, unknown>[] }).children[0];
      expect(t.format).toBe(1);
      expect(t).not.toHaveProperty("onclick");
    }
  });
  it("sanitizes malicious style down to the allowed font size", () => {
    const r = run(doc(para(text("x", 0, "background-image: url(//evil/x); font-size: 0.875rem; position:absolute"))));
    expect(r.ok && JSON.stringify(r.doc)).toContain('"style":"font-size: 0.875rem;"');
    expect(r.ok && JSON.stringify(r.doc)).not.toContain("url");
  });
  it("rejects unknown node types anywhere in the tree", () => {
    expect(run(doc({ type: "link", url: "javascript:alert(1)", children: [text("a")] })).ok).toBe(false);
    expect(run(doc(para({ type: "link", url: "https://x.test", children: [text("a")] }))).ok).toBe(false);
    expect(run(doc({ type: "image", src: "x" })).ok).toBe(false);
  });
  it("rejects wrongly placed nodes and malformed shapes", () => {
    expect(run(doc(text("loose text"))).ok).toBe(false);
    expect(run({ root: { type: "paragraph", children: [] } }).ok).toBe(false);
    expect(run({}).ok).toBe(false);
    expect(sanitizeRichText("not json").ok).toBe(false);
    expect(sanitizeRichText(42).ok).toBe(false);
  });
  it("rejects an oversize payload", () => {
    const big = JSON.stringify(doc(para(text("a".repeat(RICH_TEXT_JSON_MAX_CHARS)))));
    const r = sanitizeRichText(big);
    expect(r.ok).toBe(false);
  });
  it("rejects absurd nesting depth", () => {
    let list: unknown = { type: "list", listType: "bullet", children: [{ type: "listitem", children: [text("x")] }] };
    for (let i = 0; i < 10; i++) list = { type: "list", listType: "bullet", children: [{ type: "listitem", children: [list] }] };
    expect(run(doc(list)).ok).toBe(false);
  });
  it("yields empty derived text for empty / whitespace-only documents", () => {
    for (const d of [doc(para()), doc(para(text("   ")), para()), doc()]) {
      const r = run(d);
      expect(r.ok && r.text).toBe("");
    }
  });
  it("derives list items one per line, including nested lists and line breaks", () => {
    const li = (...c: unknown[]) => ({ type: "listitem", value: 1, children: c });
    const list = (type: string, ...items: unknown[]) => ({ type: "list", listType: type, tag: "ul", start: 1, children: items });
    const d = doc(
      para(text("a"), { type: "linebreak", version: 1 }, text("b")),
      list("number", li(text("one")), li(list("bullet", li(text("nested")))), li(text("two")))
    );
    expect(toPlainText(d)).toBe("a\nb\none\nnested\ntwo");
  });
  it("toPlainText is empty for an invalid document", () => {
    expect(toPlainText({ nope: true })).toBe("");
  });
});
