// Minimal ambient declaration — mammoth ships no types and @types/mammoth does
// not exist on npm. Covers only the surface lib/ingest/extract-docx.ts uses.
declare module "mammoth" {
  interface MammothInput {
    buffer?: Buffer;
    path?: string;
    arrayBuffer?: ArrayBuffer;
  }
  interface MammothMessage {
    type: string;
    message: string;
  }
  interface MammothResult {
    value: string;
    messages: MammothMessage[];
  }
  interface MammothOptions {
    styleMap?: string | string[];
    includeDefaultStyleMap?: boolean;
  }
  export function convertToHtml(
    input: MammothInput,
    options?: MammothOptions
  ): Promise<MammothResult>;
  export function extractRawText(input: MammothInput): Promise<MammothResult>;
  const _default: {
    convertToHtml: typeof convertToHtml;
    extractRawText: typeof extractRawText;
  };
  export default _default;
}
