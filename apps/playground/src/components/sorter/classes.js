// Class strings the grid and the outline share, so the two Sorter modes cannot drift apart.
export const SORTER_ROOT = 'sorter h-full overflow-y-auto bg-secondary p-7';
export const SECTION_LABEL = 'm-0 font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground';
// The grid's column count drives keyboard movement, so it sits beside the class that lays the columns out.
export const GRID_COLUMNS = 4;
export const SORTER_GRID = 'sorter-grid grid grid-cols-4 gap-5';
// A card or outline row is a button; reset it so its own utilities lay it out, and ring it for the keyboard.
export const CARD_BUTTON = 'control-reset focus-ring block w-full border-solid text-left';
