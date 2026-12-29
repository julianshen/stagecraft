import { ScopedPortal } from '../../ui/portal.jsx';
import FormatBar from './FormatBar.jsx';

/**
 * The format bar of a field open on the slide (`field`, useSlideTyping's), over `anchor`; none for one that cannot be
 * formatted. `style` is what the text it formats has, and `format(name, change)` changes it, `change` as styleRange takes it.
 */
export default function FieldFormatBar({ field: { draft, barProps }, style, format, ...rest }) {
  if (draft.plain) return null;
  return (
    <ScopedPortal>
      <FormatBar {...barProps} {...rest} style={style} onToggle={(name) => format(name, () => ({ [name]: !style[name] }))}
        onStep={(by) => format('fontSize', ({ fontSize }) => ({ fontSize: Math.max(1, fontSize + by) }))} onColor={(color) => format('color', () => ({ color }))} />
    </ScopedPortal>
  );
}
