// A slide in the slide show with pictures that move (docs/CANVAS-EDITOR.md, K7.3): the browser plays them, each over a
// canvas that draws what is behind it and under one that draws what is in front.
import { Fragment, useMemo, useRef, useState } from 'react';
import { dropShadowCss, objectFitOf } from '@stagecraft/core/lib/elements.js';
import { pictureLayers } from '@stagecraft/renderer/canvas/pictureLayers.js';
import { sharedPaintEnv } from '@stagecraft/renderer/canvas/assets.js';
import { useSceneAssets } from '../../hooks/useSceneAssets.js';
import { useSlideScene } from '../../hooks/useSlideScene.js';
import { mayMove } from '../../lib/movingPictures.js';
import { SceneCanvas, slideLabel, useShown } from './SlideCanvas.jsx';

/** The props are SlideCanvas's; `align` places the slide in room it does not fill, as SlidePicture's. */
export function PlayingSlide({ slide, deck, sectionName, num, total, align = 'start', style }) {
  const env = sharedPaintEnv, boxRef = useRef(null);
  const scene = useSlideScene(slide, { deck, sectionName, num, total }, env);
  const shown = useShown(boxRef, scene);
  const [failed, setFailed] = useState([]); // pictures the browser could not load: the canvas draws their placeholder
  const [layers, painted] = useMemo(() => {
    const plays = (node) => node.kind === 'image' && mayMove(node.src) && !failed.includes(node.src);
    return [pictureLayers(scene, plays), { ...scene, nodes: scene.nodes.filter((node) => !plays(node)) }];
  }, [scene, failed]);
  const assetsRev = useSceneAssets(painted, env, shown.cssW, shown.near); // only theirs: a slow moving picture holds up nothing else
  return (
    <div role="img" aria-label={slideLabel(scene, slide)}
      style={{ width: '100%', height: '100%', containerType: 'size', display: 'grid', placeItems: align, ...style }}>
      <div ref={boxRef} style={{ position: 'relative', background: scene.background, overflow: 'hidden', containerType: 'inline-size', width: `min(100cqw, ${(100 * scene.w) / scene.h}cqh)`, aspectRatio: `${scene.w} / ${scene.h}` }}>
        {layers.map(({ scene: part, pictures }, i) => (
          <Fragment key={i}>
            {part.nodes.length > 0 && <SceneCanvas scene={part} env={env} shown={shown} assetsRev={assetsRev} />}
            {pictures.map((node, j) => <Picture key={j} node={node} slideW={scene.w} onError={() => setFailed((known) => [...known, node.src])} />)}
          </Fragment>
        ))}
      </div>
    </div>
  );
}

// A picture node as the painter places it, in the slide's own px: a length is so much of the slide's width.
function Picture({ node, slideW, onError }) {
  const px = (v) => `${(100 * v) / slideW}cqw`;
  const { shadow } = node;
  return (
    <img src={node.src} alt="" draggable={false} decoding="sync" onError={onError}
      style={{
        position: 'absolute', left: px(node.x), top: px(node.y), width: px(node.w), height: px(node.h), maxWidth: 'none',
        objectFit: objectFitOf(node), opacity: node.opacity,
        transform: `rotate(${node.rot}deg) scale(${node.sx}, ${node.sy})`,
        ...(shadow && { filter: dropShadowCss(shadow, px) }),
      }} />
  );
}
