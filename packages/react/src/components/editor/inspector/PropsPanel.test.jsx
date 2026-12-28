import { describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { act, render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PropsPanel from './PropsPanel.jsx';
import { DEFAULT_SHADOW, DEFAULT_GRADIENT } from '@stagecraft/core/lib/elements.js';

// Distinct x/y/w/h so getByDisplayValue('0'|'100') uniquely hits angle/opacity.
const el = { id: 'e1', type: 'text', x: 120, y: 140, w: 300, h: 80, content: 'Old', rot: 0, opacity: 100 };

describe('PropsPanel', () => {
  it('prompts to select when nothing is selected', () => {
    render(<PropsPanel selected={null} setSelected={vi.fn()} />);
    expect(screen.getByText(/Select an element/i)).toBeInTheDocument();
  });

  it('shows a multi-selection message when more than one element is selected', () => {
    render(<PropsPanel selected={null} setSelected={vi.fn()} count={3} />);
    expect(screen.getByText(/3 elements selected/i)).toBeInTheDocument();
  });

  it('edits the text content of a text element', async () => {
    const setSelected = vi.fn();
    render(<PropsPanel selected={el} setSelected={setSelected} />);
    const area = screen.getByDisplayValue('Old');
    await userEvent.type(area, '!');
    expect(setSelected).toHaveBeenCalledWith(expect.objectContaining({ content: 'Old!' }));
  });

  it('binds angle and opacity to the element', () => {
    const setSelected = vi.fn();
    render(<PropsPanel selected={el} setSelected={setSelected} />);
    fireEvent.change(screen.getByDisplayValue('0'), { target: { value: '90' } });   // ANGLE
    expect(setSelected).toHaveBeenCalledWith(expect.objectContaining({ rot: 90 }));
    fireEvent.change(screen.getByDisplayValue('100'), { target: { value: '40' } }); // OPACITY
    expect(setSelected).toHaveBeenCalledWith(expect.objectContaining({ opacity: 40 }));
  });

  it('clamps opacity to 0–100', () => {
    const setSelected = vi.fn();
    render(<PropsPanel selected={el} setSelected={setSelected} />);
    fireEvent.change(screen.getByDisplayValue('100'), { target: { value: '500' } });
    expect(setSelected).toHaveBeenCalledWith(expect.objectContaining({ opacity: 100 }));
  });

  it('binds a shape\'s fill color', () => {
    const setSelected = vi.fn();
    render(<PropsPanel selected={{ id: 'r', type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#000000' }} setSelected={setSelected} />);
    fireEvent.change(screen.getByLabelText('Fill color'), { target: { value: '#abcdef' } });
    expect(setSelected).toHaveBeenCalledWith(expect.objectContaining({ fill: '#abcdef' }));
  });

  it('labels a text element\'s ink "Text colour" (not Fill) and binds it to `color`', () => {
    const setSelected = vi.fn();
    render(<PropsPanel selected={{ ...el, color: '#112233' }} setSelected={setSelected} />);
    expect(screen.getByRole('heading', { name: 'Text colour' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Fill color')).not.toBeInTheDocument();
    const input = screen.getByLabelText('Text color');
    expect(input.value).toBe('#112233');
    fireEvent.change(input, { target: { value: '#abcdef' } });
    expect(setSelected).toHaveBeenCalledWith(expect.objectContaining({ color: '#abcdef' }));
    expect(setSelected.mock.calls[0][0]).not.toHaveProperty('fill');
  });

  it('shows the default ink for a colour-less text element', () => {
    render(<PropsPanel selected={el} setSelected={vi.fn()} />);
    expect(screen.getByLabelText('Text color').value).toBe('#15171c');
  });

  it('normalizes the fill into a lowercase 6-digit hex for the color input', () => {
    const shorthand = { id: 'r', type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#ABC' };
    const { rerender } = render(<PropsPanel selected={shorthand} setSelected={vi.fn()} />);
    expect(screen.getByLabelText('Fill color').value).toBe('#aabbcc');
    rerender(<PropsPanel selected={{ ...shorthand, fill: 'oklch(0.6 0.1 200)' }} setSelected={vi.fn()} />);
    expect(screen.getByLabelText('Fill color').value).toBe('#4f46e5'); // non-hex → fallback
  });

  it('hides the Content field for non-text elements', () => {
    render(<PropsPanel selected={{ id: 'r', type: 'rect', x: 0, y: 0, w: 100, h: 100 }} setSelected={vi.fn()} />);
    expect(screen.queryByText('Content')).not.toBeInTheDocument();
  });

  it('sets an image\'s fit with PowerPoint\'s Fill / Fit / Stretch', async () => {
    const setSelected = vi.fn();
    const img = { id: 'i', type: 'image', x: 0, y: 0, w: 100, h: 100, src: 'data:image/png;base64,AA==' };
    render(<PropsPanel selected={img} setSelected={setSelected} />);
    expect(screen.getByRole('button', { name: 'Fill' })).toHaveClass('active'); // absent fit = cover
    await userEvent.click(screen.getByRole('button', { name: 'Fit' }));
    expect(setSelected).toHaveBeenLastCalledWith(expect.objectContaining({ fit: 'contain' }));
    await userEvent.click(screen.getByRole('button', { name: 'Stretch' }));
    expect(setSelected).toHaveBeenLastCalledWith(expect.objectContaining({ fit: 'stretch' }));
  });

  it('shows no fit control on a non-image element', () => {
    render(<PropsPanel selected={el} setSelected={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Stretch' })).not.toBeInTheDocument();
  });

  it('hides the Fill control for an image element (an image has no colour fill)', () => {
    render(<PropsPanel selected={{ id: 'i', type: 'image', x: 0, y: 0, w: 300, h: 200, src: 'data:image/png;base64,AAA' }} setSelected={vi.fn()} />);
    expect(screen.queryByLabelText('Fill color')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Fill' })).not.toBeInTheDocument(); // (the Fill *fit* button is a different control)
    // geometry controls still apply to an image
    expect(screen.getByText('POS')).toBeInTheDocument();
  });

  it('binds the stroke colour and width, seeding the co-dependent field so an outline actually shows', () => {
    const setSelected = vi.fn();
    const rect = { id: 'r', type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#abc' }; // no stroke yet
    render(<PropsPanel selected={rect} setSelected={setSelected} />);
    // Setting a colour on an unstroked shape seeds a 1px width (else hasVisibleStroke stays false → nothing renders).
    fireEvent.change(screen.getByLabelText('Stroke color'), { target: { value: '#123456' } });
    expect(setSelected).toHaveBeenCalledWith(expect.objectContaining({ stroke: '#123456', strokeWidth: 1 }));
    // Setting a positive width on an uncoloured shape seeds black.
    fireEvent.change(screen.getByLabelText('Stroke width'), { target: { value: '3' } });
    expect(setSelected).toHaveBeenCalledWith(expect.objectContaining({ strokeWidth: 3, stroke: '#000000' }));
  });

  it('shows the Stroke control for box shapes and clip polygons — hidden for the line, text, and images', () => {
    const rect = { id: 'r', type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#abc' };
    const { rerender } = render(<PropsPanel selected={rect} setSelected={vi.fn()} />);
    expect(screen.getByLabelText('Stroke color')).toBeInTheDocument();
    // a clip polygon now strokes too (via an SVG outline overlay) → the control shows
    rerender(<PropsPanel selected={{ id: 't', type: 'triangle', x: 0, y: 0, w: 100, h: 100, fill: '#abc' }} setSelected={vi.fn()} />);
    expect(screen.getByLabelText('Stroke color')).toBeInTheDocument();
    for (const type of ['line', 'text', 'image']) {
      rerender(<PropsPanel selected={{ id: 'x', type, x: 0, y: 0, w: 100, h: 100, fill: '#abc', content: 'c', src: 'data:image/png;base64,A' }} setSelected={vi.fn()} />);
      expect(screen.queryByLabelText('Stroke color')).not.toBeInTheDocument();
    }
  });

  it('toggles a drop shadow on/off (seeding the default) and edits its fields', () => {
    const setSelected = vi.fn();
    const rect = { id: 'r', type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#abc' }; // no shadow
    const { rerender } = render(<PropsPanel selected={rect} setSelected={setSelected} />);
    expect(screen.queryByLabelText('Shadow color')).not.toBeInTheDocument(); // fields hidden until enabled
    fireEvent.click(screen.getByLabelText('Shadow'));                        // toggle on → seed the default
    expect(setSelected).toHaveBeenCalledWith(expect.objectContaining({ shadow: DEFAULT_SHADOW }));
    // With a shadow present, the fields edit it.
    rerender(<PropsPanel selected={{ ...rect, shadow: { color: '#000000', blur: 16, x: 0, y: 8 } }} setSelected={setSelected} />);
    fireEvent.change(screen.getByLabelText('Shadow color'), { target: { value: '#ff0000' } });
    expect(setSelected).toHaveBeenCalledWith(expect.objectContaining({ shadow: { color: '#ff0000', blur: 16, x: 0, y: 8 } }));
    fireEvent.change(screen.getByLabelText('Shadow blur'), { target: { value: '24' } });
    expect(setSelected).toHaveBeenCalledWith(expect.objectContaining({ shadow: { color: '#000000', blur: 24, x: 0, y: 8 } }));
  });

  it('toggling the shadow off removes it', () => {
    const setSelected = vi.fn();
    render(<PropsPanel selected={{ id: 'r', type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#abc', shadow: { color: '#000', blur: 16, x: 0, y: 8 } }} setSelected={setSelected} />);
    fireEvent.click(screen.getByLabelText('Shadow'));
    expect(setSelected).toHaveBeenCalledWith(expect.objectContaining({ shadow: undefined }));
  });

  it('toggles a gradient fill on/off (seeding the default) and edits its stops + angle', () => {
    const setSelected = vi.fn();
    const rect = { id: 'r', type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#abc' }; // no gradient
    const { rerender } = render(<PropsPanel selected={rect} setSelected={setSelected} />);
    expect(screen.queryByLabelText('Gradient from')).not.toBeInTheDocument(); // fields hidden until enabled
    fireEvent.click(screen.getByLabelText('Gradient'));                       // toggle on → seed the default
    expect(setSelected).toHaveBeenCalledWith(expect.objectContaining({ gradient: DEFAULT_GRADIENT }));
    rerender(<PropsPanel selected={{ ...rect, gradient: { from: '#4f46e5', to: '#06b6d4', angle: 135 } }} setSelected={setSelected} />);
    fireEvent.change(screen.getByLabelText('Gradient to'), { target: { value: '#00ff00' } });
    expect(setSelected).toHaveBeenCalledWith(expect.objectContaining({ gradient: { from: '#4f46e5', to: '#00ff00', angle: 135 } }));
    fireEvent.change(screen.getByLabelText('Gradient angle'), { target: { value: '45' } });
    expect(setSelected).toHaveBeenCalledWith(expect.objectContaining({ gradient: { from: '#4f46e5', to: '#06b6d4', angle: 45 } }));
  });

  it('toggling the gradient off removes it', () => {
    const setSelected = vi.fn();
    render(<PropsPanel selected={{ id: 'r', type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#abc', gradient: { from: '#000', to: '#fff', angle: 90 } }} setSelected={setSelected} />);
    fireEvent.click(screen.getByLabelText('Gradient'));
    expect(setSelected).toHaveBeenCalledWith(expect.objectContaining({ gradient: undefined }));
  });

  it('shows a malformed persisted gradient for correction (mounted, no uncontrolled-input warning)', () => {
    // A gate-bypassing PUT/MCP write can persist a gradient missing `angle` (or
    // with a non-hex stop). Keep it shown so the user can fix it — toggling-on
    // must not overwrite their other valid stop — and fall back the angle input
    // to '' so it never mounts as value={undefined}. (Canvas/export still paint
    // the solid fill until the gradient is renderable.)
    render(<PropsPanel selected={{ id: 'r', type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#abc', gradient: { from: '#000', to: '#fff' } }} setSelected={vi.fn()} />);
    expect(screen.getByLabelText('Gradient')).toBeChecked();
    expect(screen.getByLabelText('Gradient from')).toBeInTheDocument();
    expect(screen.getByLabelText('Gradient angle')).toHaveValue(null); // missing angle → '' (number input reads null), not undefined
  });

  it('hides the gradient control for non-shapes (text uses fill as ink, image has none)', () => {
    render(<PropsPanel selected={{ id: 't', type: 'text', x: 0, y: 0, w: 100, h: 40, content: 'A' }} setSelected={vi.fn()} />);
    expect(screen.queryByLabelText('Gradient')).not.toBeInTheDocument();
  });

  it('binds font size and family for a text element', () => {
    const setSelected = vi.fn();
    render(<PropsPanel selected={el} setSelected={setSelected} />);
    fireEvent.change(screen.getByDisplayValue('48'), { target: { value: '64' } }); // SIZE (default 48)
    expect(setSelected).toHaveBeenCalledWith(expect.objectContaining({ fontSize: 64 }));
    fireEvent.change(screen.getByLabelText('Font family'), { target: { value: 'Georgia' } });
    expect(setSelected).toHaveBeenCalledWith(expect.objectContaining({ fontFamily: 'Georgia' }));
  });

  it('toggles bold / italic / underline for a text element', () => {
    const setSelected = vi.fn();
    render(<PropsPanel selected={el} setSelected={setSelected} />);
    fireEvent.click(screen.getByLabelText('Bold'));
    expect(setSelected).toHaveBeenCalledWith(expect.objectContaining({ bold: true }));
    fireEvent.click(screen.getByLabelText('Italic'));
    expect(setSelected).toHaveBeenCalledWith(expect.objectContaining({ italic: true }));
    fireEvent.click(screen.getByLabelText('Underline'));
    expect(setSelected).toHaveBeenCalledWith(expect.objectContaining({ underline: true }));
  });

  it('toggles an active style off (bold → not bold)', () => {
    const setSelected = vi.fn();
    render(<PropsPanel selected={{ ...el, bold: true }} setSelected={setSelected} />);
    fireEvent.click(screen.getByLabelText('Bold'));
    expect(setSelected).toHaveBeenCalledWith(expect.objectContaining({ bold: false }));
  });

  it('binds text alignment', () => {
    const setSelected = vi.fn();
    render(<PropsPanel selected={el} setSelected={setSelected} />);
    fireEvent.click(screen.getByTitle('Align center'));
    expect(setSelected).toHaveBeenCalledWith(expect.objectContaining({ align: 'center' }));
  });

  it('binds line spacing for a text element (a preset dropdown — avoids the decimal-typing trap)', () => {
    const setSelected = vi.fn();
    render(<PropsPanel selected={el} setSelected={setSelected} />);
    fireEvent.change(screen.getByLabelText('Line spacing'), { target: { value: '1.5' } });
    expect(setSelected).toHaveBeenCalledWith(expect.objectContaining({ lineSpacing: 1.5 }));
  });

  it('shows a persisted non-preset line spacing in the dropdown (so it is not blank)', () => {
    render(<PropsPanel selected={{ ...el, lineSpacing: 1.3 }} setSelected={vi.fn()} />);
    expect(screen.getByLabelText('Line spacing').value).toBe('1.3'); // dynamically added as an option
  });

  it('shows a stroke control and no fill control for a path element', () => {
    // A freehand path is stroked, not filled — its colour lives in `stroke`.
    const path = { id: 'p', type: 'path', x: 0, y: 0, w: 100, h: 100, points: [[0, 0], [1, 1]], stroke: '#15171C', strokeWidth: 2 };
    render(<PropsPanel selected={path} setSelected={vi.fn()} />);
    expect(screen.getByLabelText('Stroke color')).toBeInTheDocument();
    expect(screen.queryByLabelText('Fill color')).toBeNull();
  });

  it('edits a path stroke colour and width', () => {
    const setSelected = vi.fn();
    const path = { id: 'p', type: 'path', x: 0, y: 0, w: 100, h: 100, points: [[0, 0], [1, 1]], stroke: '#15171C', strokeWidth: 2 };
    render(<PropsPanel selected={path} setSelected={setSelected} />);
    fireEvent.change(screen.getByLabelText('Stroke color'), { target: { value: '#abcdef' } });
    expect(setSelected).toHaveBeenCalledWith(expect.objectContaining({ stroke: '#abcdef' }));
    fireEvent.change(screen.getByLabelText('Stroke width'), { target: { value: '5' } });
    expect(setSelected).toHaveBeenCalledWith(expect.objectContaining({ strokeWidth: 5 }));
  });

  it('binds the stroke dash style (solid clears the field)', () => {
    const setSelected = vi.fn();
    const rect = { id: 'r', type: 'rect', x: 0, y: 0, w: 50, h: 50, fill: '#abc', stroke: '#000', strokeWidth: 2 };
    render(<PropsPanel selected={rect} setSelected={setSelected} />);
    fireEvent.change(screen.getByLabelText('Stroke dash'), { target: { value: 'dashed' } });
    expect(setSelected).toHaveBeenLastCalledWith(expect.objectContaining({ strokeDash: 'dashed' }));
    fireEvent.change(screen.getByLabelText('Stroke dash'), { target: { value: 'solid' } });
    expect(setSelected.mock.calls.at(-1)[0].strokeDash).toBeUndefined(); // solid → cleared, not stored
  });
});

describe('PropsPanel — imported text typography', () => {
  it('shows an imported font family that is not in the preset list', () => {
    render(<PropsPanel selected={{ ...el, fontFamily: 'Segoe UI' }} setSelected={vi.fn()} />);
    expect(screen.getByLabelText('Font family').value).toBe('Segoe UI');
  });

  it('sets the vertical anchor (top / middle / bottom), defaulting to middle', () => {
    const setSelected = vi.fn();
    render(<PropsPanel selected={el} setSelected={setSelected} />);
    expect(screen.getByTitle('Anchor middle').className).toContain('active');
    fireEvent.click(screen.getByTitle('Anchor top'));
    expect(setSelected).toHaveBeenCalledWith(expect.objectContaining({ valign: 'top' }));
  });
  // A size set inline beats every rule, so the 16 px rule for fields on a touch screen could not replace it
  // and Safari would zoom the page on focus.
  it('sizes its number fields with a class, not inline', () => {
    const rect = { id: 'r', type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#000000', strokeWidth: 2, shadow: { ...DEFAULT_SHADOW }, gradient: { ...DEFAULT_GRADIENT } };
    render(<PropsPanel selected={rect} setSelected={vi.fn()} />);
    const fields = screen.getAllByRole('spinbutton');
    expect(fields.map((f) => f.getAttribute('aria-label'))).toEqual(expect.arrayContaining(['Gradient angle', 'Stroke width']));
    for (const field of fields) {
      expect(field.style.fontSize, field.getAttribute('aria-label')).toBe('');
      expect(field.className, field.getAttribute('aria-label')).toContain('text-[12.5px]');
    }
  });
});

describe('PropsPanel — a text box with formatted text', () => {
  const rich = { ...el, content: 'Old', color: '#000000', paragraphs: [{ runs: [{ text: 'O', bold: true, color: '#ff0000' }, { text: 'ld' }] }] };
  it('takes new words into the formatting they are typed in', () => {
    const setSelected = vi.fn();
    render(<PropsPanel selected={rich} setSelected={setSelected} />);
    const area = screen.getByDisplayValue('Old');
    fireEvent.change(area, { target: { value: 'Older' } });
    expect(setSelected).toHaveBeenLastCalledWith({ ...rich, content: 'Older', paragraphs: [{ runs: [rich.paragraphs[0].runs[0], { text: 'lder' }] }] });
  });
  it('makes it plain when the formatted words are all typed over', () => {
    const setSelected = vi.fn();
    const { container } = render(<PropsPanel selected={{ ...rich, paragraphs: [{ runs: [{ text: '' }] }, { runs: [{ text: 'x', bold: true }] }], content: '\nx' }} setSelected={setSelected} />);
    fireEvent.change(container.querySelector('textarea'), { target: { value: '' } });
    expect(setSelected.mock.lastCall[0].content).toBe('');
    expect(setSelected.mock.lastCall[0]).not.toHaveProperty('paragraphs');
  });
  it('brings formatted words back as they were with the browser\'s undo, but not over formatting changed since', () => {
    let set;
    const Held = () => { const [selected, setSelected] = useState(rich); set = setSelected; return <PropsPanel selected={selected} setSelected={setSelected} />; };
    const { container } = render(<Held />);
    const area = container.querySelector('textarea');
    const type = (value, inputType) => fireEvent.input(area, { target: { value }, inputType });
    let now;
    const read = () => { act(() => set((el) => { now = el; return el; })); return now; };
    type('ld', 'deleteContentBackward');
    expect(read()).not.toHaveProperty('paragraphs');
    type('Old', 'historyUndo');
    expect(read()).toEqual(rich);
    type('ld', 'historyRedo');
    act(() => set((el) => ({ ...el, paragraphs: [{ runs: [{ text: 'ld', italic: true }] }] })));
    type('Old', 'historyUndo');
    expect(read().paragraphs).toEqual([{ runs: [{ text: 'Old', italic: true }] }]);
  });
  it('sets a type field for all of its text', async () => {
    const setSelected = vi.fn();
    render(<PropsPanel selected={rich} setSelected={setSelected} />);
    fireEvent.change(screen.getByLabelText('Text color'), { target: { value: '#00ff00' } });
    expect(setSelected).toHaveBeenLastCalledWith({ ...rich, color: '#00ff00', paragraphs: [{ runs: [{ text: 'O', bold: true }, { text: 'ld' }] }] });
    await userEvent.click(screen.getByRole('button', { name: 'Bold' }));
    expect(setSelected.mock.lastCall[0]).toMatchObject({ bold: true, paragraphs: [{ runs: [{ text: 'O', color: '#ff0000' }, { text: 'ld' }] }] });
  });
});
