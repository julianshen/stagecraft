import React from 'react';
import { lineSpacingOf, textTypeStyle } from '@stagecraft/core/lib/elements.js';

// A run on the page: its type, and what only a run has. A raised or lowered one takes no part in its line's height.
const runCss = (run) => ({
  ...textTypeStyle(run), textAlign: undefined, lineHeight: run.raise ? 0 : 'inherit',
  textDecoration: [run.underline && 'underline', run.strike && 'line-through'].filter(Boolean).join(' ') || 'none',
  ...(run.highlight && { background: run.highlight }),
  ...(run.raise && { position: 'relative', top: -run.raise }), // (vertical-align could make the line higher)
});
// Formatted text (core lib/richText.js). A paragraph's own font size is its smallest run's, so that its lines are as
// high as the type on them; its bullet stands in the room before the first line and takes none from it.
// `line` is more style for each paragraph.
export default function TextParagraphs({ paragraphs, line }) {
  return (
    <div style={{ width: '100%', minWidth: 0 }}>
      {paragraphs.map((p, i) => (
        <div key={i} style={{ fontSize: p.size, textAlign: p.align ?? 'left', lineHeight: lineSpacingOf(p), paddingLeft: p.left, textIndent: p.firstLine, paddingTop: p.before, paddingBottom: p.after, ...line }}>
          {p.label && (
            <span style={{ ...textTypeStyle(p.runs[0]), textDecoration: 'none', lineHeight: 'inherit', textAlign: 'left', whiteSpace: 'nowrap', display: 'inline-block', boxSizing: 'border-box', minWidth: p.hanging, paddingRight: p.gap, marginLeft: -p.hanging }}>
              {p.label}
            </span>
          )}
          {p.runs.map((run, k) => <span key={k} style={runCss(run)}>{run.text || <br />}</span>)}
          {p.runs.at(-1).text.endsWith('\n') && <br />}{/* the line after it, which a page leaves out at the end of a block */}
        </div>
      ))}
    </div>
  );
}
