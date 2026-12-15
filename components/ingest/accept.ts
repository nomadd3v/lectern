// Client-side accept dispatcher: maps a reviewed item + its chosen type to the
// matching accept-lane server action. The instructor-reviewed artifact
// (previews/title/author already in the ItemUi/ClassifiedItem) is what lands —
// review-gating means the human-approved artifact is authoritative.

import { acceptSyllabus, acceptQuiz, acceptReading, acceptLesson } from "@/lib/actions/ingest-accept";
import type { ClassifiedItem } from "@/lib/actions/ingest";
import type { ItemUi } from "@/components/ingest/review-card";

type FileMeta = { mimeType: string; sizeBytes: number };
export type AcceptLink = { label: string; href: string };
export type AcceptOutcome = { ok: boolean; message?: string; links?: AcceptLink[] };

export async function runAccept(
  courseId: string,
  item: ClassifiedItem,
  state: ItemUi,
  meta: FileMeta | undefined
): Promise<AcceptOutcome> {
  switch (state.selectedType) {
    case "syllabus": {
      // Lazy lanes: an absent preview means the fetch hasn't landed (Accept is
      // gated in the card; this is the belt-and-braces check).
      if (!item.previews.syllabus?.length) {
        return { ok: false, message: "No lessons detected to add." };
      }
      const res = await acceptSyllabus({
        courseId,
        lessons: item.previews.syllabus,
        sourceText: item.text,
      });
      if (res.error) return { ok: false, message: res.error };
      const parts = [`Added ${res.added} lesson${res.added === 1 ? "" : "s"} as drafts`];
      if (res.skipped)
        parts.push(`skipped ${res.skipped} you already have`);
      return {
        ok: true,
        message: `${parts.join(", ")}.`,
        links: [
          {
            label: "Open the lessons outline →",
            href: `/courses/${courseId}/manage/lessons`,
          },
        ],
      };
    }
    case "quiz": {
      if (!item.previews.quiz) {
        return { ok: false, message: "Still reading the questions — try again in a moment." };
      }
      const res = await acceptQuiz({
        courseId,
        title: state.title,
        questions: item.previews.quiz.questions,
      });
      const quizLinks = res.quizId
        ? [
            {
              label: "Review this quiz in the builder →",
              href: `/courses/${courseId}/manage/quizzes/${res.quizId}`,
            },
          ]
        : undefined;
      if (res.error) return { ok: false, message: res.error, links: quizLinks };
      if (res.duplicate) {
        return {
          ok: true,
          message: "Already accepted — this quiz exists in your course.",
          links: quizLinks,
        };
      }
      const extra = res.dropped
        ? ` (${res.dropped} need finishing in the builder)`
        : "";
      return {
        ok: true,
        message: `Created a draft quiz with ${res.inserted} question${res.inserted === 1 ? "" : "s"}${extra} — publish it from the builder when it's ready.`,
        links: quizLinks,
      };
    }
    case "reading": {
      const res = await acceptReading({
        courseId,
        title: state.title,
        author: state.author.trim() || undefined,
        storagePath: item.storagePath,
        url: item.url,
        filename: item.filename,
        mimeType: meta?.mimeType,
        sizeBytes: meta?.sizeBytes,
        copyrighted: state.copyrighted,
      });
      if (res.error) return { ok: false, message: res.error };
      if (res.duplicate) {
        return {
          ok: true,
          message: "Already accepted — this reading is in your Resources library.",
        };
      }
      return {
        ok: true,
        message: "Added to your Resources library.",
        links: [
          {
            label: "Open Resources →",
            href: `/courses/${courseId}/manage/resources`,
          },
        ],
      };
    }
    case "lesson": {
      // A polished layout (design pass) is the instructor-reviewed artifact —
      // it lands instead of the raw extraction.
      const markdown = state.polishedMd ?? state.condensedMd ?? item.text;
      // Instructor-picked photos ride along with their source pages so the
      // server can weave them after matching placeholders.
      const images = (state.selectedImages ?? [])
        .map((path) => {
          const meta = item.images?.find((im) => im.path === path);
          return meta ? { path, page: meta.page } : { path };
        });
      const res = await acceptLesson({
        courseId,
        title: state.title,
        markdown,
        images: images.length > 0 ? images : undefined,
        copyrighted: state.copyrighted,
      });
      if (res.error) return { ok: false, message: res.error };

      // A polished lesson whose placeholders point at "the original document"
      // needs that document reachable: auto-attach the source file to the
      // course Resources (spec: ingest-design-pass.md). Duplicate-safe —
      // acceptReading's same-title guard makes re-accepts a no-op.
      let attachedSource = false;
      if (
        state.polishedMd?.includes("Printed activity — see") &&
        item.storagePath &&
        !res.duplicate
      ) {
        const attach = await acceptReading({
          courseId,
          title: `${state.title} (original document)`,
          storagePath: item.storagePath,
          filename: item.filename,
          mimeType: meta?.mimeType,
          sizeBytes: meta?.sizeBytes,
        });
        attachedSource = !attach.error;
      }
      if (res.duplicate) {
        return {
          ok: true,
          message: "Already accepted — a lesson with this title exists.",
          links: res.lessonId
            ? [
                {
                  label: "Open the lesson →",
                  href: `/courses/${courseId}/manage/lessons/${res.lessonId}`,
                },
              ]
            : undefined,
        };
      }
      return {
        ok: true,
        message: `Created a ${state.polishedMd ? "polished " : state.condensedMd ? "study-notes " : ""}draft lesson.${
          attachedSource ? " The original document was added to Resources." : ""
        }`,
        links: res.lessonId
          ? [
              {
                label: "Open the draft lesson →",
                href: `/courses/${courseId}/manage/lessons/${res.lessonId}`,
              },
            ]
          : undefined,
      };
    }
  }
}
