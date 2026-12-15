// Unit tests for vtt to text.
import { describe, expect, it } from "vitest";
import { vttToText } from "./vtt-to-text";

describe("vttToText", () => {
  it("strips the header, cue ids, timestamps and tags", () => {
    const vtt = `WEBVTT

1
00:00:00.000 --> 00:00:03.000
welcome to the class

2
00:00:03.000 --> 00:00:06.000 align:start
<v Speaker>today we read <c>genesis</c> 1
`;
    expect(vttToText(vtt)).toBe("welcome to the class today we read genesis 1");
  });

  it("collapses consecutive duplicate cue lines but keeps later repeats", () => {
    const vtt = `WEBVTT

00:00:00.000 --> 00:00:02.000
in the beginning

00:00:02.000 --> 00:00:04.000
in the beginning

00:00:04.000 --> 00:00:06.000
god created

00:00:06.000 --> 00:00:08.000
in the beginning
`;
    expect(vttToText(vtt)).toBe("in the beginning god created in the beginning");
  });

  it("skips NOTE/STYLE blocks and handles CRLF + BOM", () => {
    const vtt =
      "﻿WEBVTT\r\n\r\nNOTE this is a comment\r\nsecond note line\r\n\r\nSTYLE\r\n::cue { color: red }\r\n\r\n00:00:00.000 --> 00:00:02.000\r\nhello &amp; welcome\r\n";
    expect(vttToText(vtt)).toBe("hello & welcome");
  });

  it("joins into paragraphs of about N words", () => {
    const cues = Array.from(
      { length: 10 },
      (_, i) =>
        `00:00:${String(i).padStart(2, "0")}.000 --> 00:00:${String(i + 1).padStart(2, "0")}.000\nw${i} x${i} y${i}\n`
    ).join("\n");
    const out = vttToText(`WEBVTT\n\n${cues}`, 12);
    const paras = out.split("\n\n");
    expect(paras).toHaveLength(3);
    expect(paras[0].split(" ")).toHaveLength(12);
    expect(paras[2].split(" ")).toHaveLength(6);
  });

  it("returns empty text for a caption file with no cues", () => {
    expect(vttToText("WEBVTT\n")).toBe("");
  });
});
