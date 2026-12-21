// Exports the Figma design file's text styles as the snapshot in type.json.
//
// Figma is the design source of truth; tests/type-ramp.test.js checks that the editor chrome uses only these
// sizes. Refresh it after changing a text style in Figma: run this file as Figma plugin code (the Figma MCP
// `use_figma` tool, or a development plugin in the design file), then write what it returns to
// docs/figma/type.json. Figma's REST API serves styles only with their published library, so there is no CLI.
const px = (value) => (value.unit === 'PIXELS' ? value.value : null);

const styles = {};
for (const style of await figma.getLocalTextStylesAsync()) {
  styles[style.name] = {
    family: style.fontName.family,
    weight: style.fontName.style,
    size: style.fontSize,
    lineHeight: px(style.lineHeight),
    letterSpacing: style.letterSpacing.unit === 'PERCENT' ? `${style.letterSpacing.value / 100}em` : `${style.letterSpacing.value}px`,
    textCase: style.textCase,
    description: style.description,
  };
}
return { styles };
