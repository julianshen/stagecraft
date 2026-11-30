import { findObjectInSlide } from '@stagecraft/core/document';

export function findInlineEditRun(document, edit) {
  const slide = edit && document?.slides?.find(item => item.id === edit.slideId);
  const object = edit && findObjectInSlide(slide, edit.objectId);
  return object?.text?.paragraphs?.flatMap(paragraph => paragraph.runs ?? []).find(run => run.id === edit.runId) ?? null;
}
