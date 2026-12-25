// A deck's cover on its Home card: its first slide if asked for one (`picture`), else a tile in the deck's colour,
// which also stands in until the slide arrives and where there is none to draw.
import { Component, useEffect, useRef, useState } from 'react';
import SlidePicture from '@stagecraft/react/components/ui/SlidePicture.jsx';
import { useNearScreen } from '@stagecraft/react/lib/useNearScreen.js';
import { isDataImage } from '@stagecraft/core/lib/deckUtils.js';
import { COMPILED_LAYOUTS } from '@stagecraft/core/lib/slideLayouts.js';
import { getDeckCover } from '../lib/decksApi.js';

function Tile({ deck }) {
  return (
    <div style={{ width: '100%', height: '100%', background: deck.tint, position: 'relative', color: 'white', overflow: 'hidden' }}>
      <div style={{ position: 'absolute', bottom: 10, left: 12, fontFamily: 'var(--f-mono)', fontSize: 10, opacity: 0.6 }}>{deck.slides} slides</div>
      <div style={{ position: 'absolute', top: 10, right: 12, fontFamily: 'var(--f-mono)', fontSize: 10, opacity: 0.7 }}>{deck.cover}</div>
      <div style={{ position: 'absolute', bottom: 14, right: 14, width: 34, height: 34, borderRadius: '50%', border: '1.5px solid rgba(255,255,255,0.3)' }}/>
      <div style={{ position: 'absolute', bottom: 20, right: 24, width: 18, height: 18, borderRadius: '50%', background: 'rgba(255,255,255,0.8)' }}/>
      <div style={{ position: 'absolute', left: '10%', top: '45%', fontSize: 15, fontWeight: 600, letterSpacing: '-0.02em', color: 'white', lineHeight: 1.1, maxWidth: '65%' }}>{deck.name}</div>
    </div>
  );
}

// A slide an agent wrote badly must not take the whole library down with it.
class Guard extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

// A slide as Home may show it: without the pictures it would fetch from elsewhere, since looking through the library
// must not tell another site about it. A layout the canvas does not draw shows as HTML, whose fills can name a picture
// too, so there is none to show (null).
function safeSlide(slide) {
  if (slide?.layout !== 'blank' && !COMPILED_LAYOUTS.has(slide?.layout)) return null;
  if (!Array.isArray(slide.elements)) return slide;
  return { ...slide, elements: slide.elements.filter((el) => el?.type !== 'image' || isDataImage(el.src)) };
}

// The deck's cover once its card is `near` the screen, and again after each edit; null until then.
function useCover({ id, updatedAt }, near) {
  const [cover, setCover] = useState(null);
  const stamp = `${id} ${updatedAt}`;
  const wanted = near && cover?.stamp !== stamp;
  useEffect(() => {
    if (!wanted) return undefined;
    let live = true;
    getDeckCover(id).then((got) => { if (live) setCover({ ...got, slide: safeSlide(got.slide), stamp }); }, () => {}); // a failure leaves what is shown
    return () => { live = false; };
  }, [wanted, id, stamp]);
  return cover;
}

function FirstSlide({ deck, tile }) {
  const ref = useRef(null);
  const cover = useCover(deck, useNearScreen(ref));
  return (
    <div ref={ref} style={{ width: '100%', height: '100%' }}>
      {cover?.slide
        ? <Guard key={cover.stamp} fallback={tile}><SlidePicture slide={cover.slide} deck={cover.deck} sectionName={cover.slide.sectionName} num={1} total={cover.total}/></Guard>
        : tile}
    </div>
  );
}

export default function DeckCover({ deck, picture = false }) {
  const tile = <Tile deck={deck}/>;
  return picture ? <FirstSlide deck={deck} tile={tile}/> : tile;
}
