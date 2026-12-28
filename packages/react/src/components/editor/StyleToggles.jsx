import Icon from '../ui/Icon.jsx';
import { segClass, segButtonClass, segButtonActiveClass } from '../ui/Primitives.jsx';
import { cn } from '../../ui/utils.js';
import { commandById, tooltip } from '../../lib/commands.js';

/** The styles that are on or off, by their name on a run: each has a command, `text.<name>`. */
export const TOGGLES = ['bold', 'italic', 'underline'];

/** The buttons of those: `style` says which are on, `onToggle(name)` switches one, and `withKeys` names their shortcuts, where they work. Other props go on each button. */
export default function StyleToggles({ style, onToggle, withKeys = false, ...rest }) {
  return (
    <div className={cn(segClass, 'box-border')}>
      {TOGGLES.map((name) => {
        const id = `text.${name}`, { label, icon } = commandById(id);
        return (
          <button key={name} {...rest} className={cn(segButtonClass, 'focus-ring', style[name] && segButtonActiveClass)} aria-label={label} aria-pressed={Boolean(style[name])}
            title={withKeys ? tooltip(label, id) : undefined} onClick={() => onToggle(name)}>
            <Icon name={icon} size={12} />
          </button>
        );
      })}
    </div>
  );
}
