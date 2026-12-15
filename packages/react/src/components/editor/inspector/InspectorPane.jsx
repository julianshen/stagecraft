import React from 'react';
import InspectorBody from './InspectorBody.jsx';

// Full tab names: the docked pane, and the Edit sheet and drawer below the wide layout, have room for them.
export const INSPECTOR_LABELS = Object.freeze({ design: 'Design', props: 'Properties', data: 'Data', notes: 'Notes', anim: 'Animate' });

export default function InspectorPane(props) {
  return (
    <aside className="rightpane">
      {/* Keep the keyboard outline visible inside the pane’s clipped overflow. */}
      <InspectorBody labels={INSPECTOR_LABELS} {...props} tabFocusClass="focus-ring-inset" />
    </aside>
  );
}
