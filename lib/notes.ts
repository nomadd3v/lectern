/** Cap on one lesson note (matches the lesson_notes check constraint, migration 052). */
export const NOTE_MAX_CHARS = 50_000;

/** Cap on the serialized rich-text document (matches the body_json check, migration 054). */
export const NOTE_JSON_MAX_CHARS = 204_800;

export { isEditorDoc } from "@/lib/rich-text";
