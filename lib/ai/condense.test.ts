// Unit tests for condense.
import { describe, expect, it } from "vitest";
import { SimulatedProvider } from "./simulated";
import { condenseChunkTask, ModelOutputError, type AskFn } from "./model-tasks";
import { MODEL_INPUT_CHARS, readFraction } from "./limits";
import { parse } from "../editor/parse";
import { serialize } from "../editor/serialize";

const chunk = `welcome everybody glad you are here today we are in genesis 1:26-27 and walton argues that image bearing is functional.

heiser reads the divine council in psalm 82:1 differently and we will come back to that next week.`;

describe("simulated condenseChunk", () => {
  it("is deterministic, keeps scripture references, and round-trips the dialect", async () => {
    const p = new SimulatedProvider();
    const a = await p.condenseChunk(chunk);
    const b = await p.condenseChunk(chunk);
    expect(a).toEqual(b);
    expect(a.markdown).toContain("Genesis 1:26-27");
    expect(a.markdown).toContain("Psalm 82:1");
    expect(serialize(parse(a.markdown))).toBe(a.markdown);
  });

  it("returns empty markdown for a chunk with nothing to keep", async () => {
    expect((await new SimulatedProvider().condenseChunk("ok. um.")).markdown).toBe("");
  });
});

describe("condenseChunkTask", () => {
  const ask = (blocks: unknown): AskFn =>
    (async () => ({ blocks })) as unknown as AskFn;

  it("serializes valid blocks and salvages loose ones", async () => {
    const out = await condenseChunkTask(
      ask([
        { type: "h2", md: "Image of God" },
        { type: "ul", items: ["Walton: functional reading"] },
        { type: "callout", variant: "scripture", md: "Genesis 1:26-27" },
      ]),
      chunk
    );
    expect(out.markdown).toContain("## Image of God");
    expect(out.markdown).toContain("Walton: functional reading");
  });

  it("treats an empty block list as a housekeeping-only chunk", async () => {
    expect((await condenseChunkTask(ask([]), chunk)).markdown).toBe("");
  });

  it("rejects garbage and over-long output", async () => {
    await expect(condenseChunkTask(ask([{ nope: 1 }]), chunk)).rejects.toBeInstanceOf(ModelOutputError);
    await expect(
      condenseChunkTask(ask([{ type: "p", md: "x".repeat(5_000) }]), "short chunk")
    ).rejects.toBeInstanceOf(ModelOutputError);
  });
});

describe("readFraction", () => {
  it("is 100 under the clamp and a whole percent over it", () => {
    expect(readFraction(MODEL_INPUT_CHARS)).toBe(100);
    expect(readFraction(MODEL_INPUT_CHARS * 2)).toBe(50);
    expect(readFraction(MODEL_INPUT_CHARS * 4)).toBe(25);
  });
});
