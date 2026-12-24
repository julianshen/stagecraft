// Exports the Figma design file's Color variables as the snapshot in colors.json.
//
// Figma is the design source of truth; tests/figma-colors.browser.test.jsx checks the shipped stylesheets
// against this snapshot. Refresh it after changing a colour in Figma: run this file as Figma plugin code
// (the Figma MCP `use_figma` tool, or a development plugin in the design file), then write what it returns
// to docs/figma/colors.json. Figma's Variables REST endpoint needs an Enterprise plan, so there is no CLI.
//
// Each variable's Web code syntax names the CSS custom property that carries it. Values are 8-bit hex,
// which is exact: Figma stores colours in steps of 1/255.
const collection = (await figma.variables.getLocalVariableCollectionsAsync()).find((c) => c.name === 'Color');
if (!collection) throw new Error('No variable collection named "Color"');

const hex = ({ r, g, b, a = 1 }) => `#${[r, g, b, ...(a < 1 ? [a] : [])].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;

// An alias into another collection resolves in that collection's mode of the same name (its Dark for our Dark),
// or its default mode where it has none.
async function resolve(value, modeName) {
  if (value?.type !== 'VARIABLE_ALIAS') return value;
  const target = await figma.variables.getVariableByIdAsync(value.id);
  const owner = await figma.variables.getVariableCollectionByIdAsync(target.variableCollectionId);
  const mode = owner.modes.find((m) => m.name === modeName)?.modeId ?? owner.defaultModeId;
  return resolve(target.valuesByMode[mode], modeName);
}

const tokens = {};
for (const id of collection.variableIds) {
  const variable = await figma.variables.getVariableByIdAsync(id);
  const css = variable.codeSyntax?.WEB?.match(/^var\((--[\w-]+)\)$/)?.[1];
  if (!css) throw new Error(`${variable.name} has no Web code syntax of the form var(--name)`);
  const entry = { css };
  for (const mode of collection.modes) entry[mode.name.toLowerCase()] = hex(await resolve(variable.valuesByMode[mode.modeId], mode.name));
  tokens[variable.name] = entry;
}
return { collection: collection.name, modes: collection.modes.map((m) => m.name.toLowerCase()), tokens };
