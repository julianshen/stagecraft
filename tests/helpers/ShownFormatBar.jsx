import React, { useRef } from 'react';
import FormatBar from '../../packages/react/src/components/editor/FormatBar.jsx';

/** The bar over text that is typed in, bold, for what it looks like. */
export default function ShownFormatBar() {
  const anchor = useRef(null), bar = useRef(null), nothing = () => {};
  return (
    <>
      <div ref={anchor} style={{ fontSize: 24 }}>Heading</div>
      <FormatBar anchor={anchor} barRef={bar} style={{ bold: true, fontSize: 24 }} onToggle={nothing} onStep={nothing} onColor={nothing} />
    </>
  );
}
