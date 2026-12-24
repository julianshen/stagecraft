import { EMU_PER_PX } from './units.js';
import { resolvePreset } from '../vendor/officeview/drawing/geometry.ts';
import { paintGeometry } from '../vendor/officeview/drawing/paint.ts';
import { layoutTextBody } from '../vendor/officeview/drawing/text-layout.ts';
import { createTextBodyMeasurer, paintTextBody } from '../vendor/officeview/drawing/text-paint.ts';
import { canvasFont } from '../canvas/paint.js';
import { createMeasureCache } from '../text/measureCache.js';
import { hexToRgb } from '@stagecraft/core/lib/color.js';
const environments=new WeakMap();
function state(environment) {
 const s=environments.get(environment);
 if(!s||s.disposed)throw Error('CANONICAL_ENVIRONMENT_DISPOSED');
 return s;
}
function cached(map,key,limit,create) {
 if(map.has(key)){const value=map.get(key);map.delete(key);map.set(key,value);return value;}
 const value=create();map.set(key,value);
 if(map.size>limit)map.delete(map.keys().next().value);
 return value;
}
export function createCanonicalPaintEnvironment({cacheLimit=128}={}) {
 if(!Number.isInteger(cacheLimit)||cacheLimit<1||cacheLimit>512)throw Error('INVALID_CANONICAL_CACHE_LIMIT');
 const s={layouts:new Map(),geometries:new Map(),measures:createMeasureCache(),layoutBuilds:0,disposed:false,epoch:0,limit:cacheLimit};
 const environment={get fontEpoch(){return s.epoch;},invalidateFonts(){state(environment);s.epoch++;s.layouts.clear();s.measures.clear();},dispose(){s.disposed=true;s.layouts.clear();s.geometries.clear();s.measures.clear();},getStats(){const m=s.measures.stats();return {layoutEntries:s.layouts.size,geometryEntries:s.geometries.size,layoutBuilds:s.layoutBuilds,measureEntries:m.entries,measureHits:m.hits,measureMisses:m.misses,disposed:s.disposed};}};
 environments.set(environment,s);return Object.freeze(environment);
}
/** Use the exact text layout and font stack used by the canonical canvas painter. */
export function layoutCanonicalTextBody(ctx,body,width,height,theme,measure=createTextBodyMeasurer(ctx,canvasFont)) {
 return layoutTextBody(body,width,height,measure,theme);
}
/** First-line CSS metrics for an in-place textarea aligned to canonical canvas ink. */
export function canonicalInlineTextMetrics(ctx,body,width,height,theme) {
 const lines=layoutCanonicalTextBody(ctx,body,width,height,theme).lines;
 const line=lines[0],last=lines.at(-1);
 if(!line||![line.height,line.baseline].every(Number.isFinite))return null;
 return { baselinePx:line.baseline, lineHeightPx:line.height, firstLineTopPx:line.y, lastLineBottomPx:last.y+last.height };
}
/** Local pixels; the stage owns placement and center rotation. */
export function paintCanonicalNode(ctx,node,environment,{omitText=false}={}) {
 const s=state(environment),{width,height}=node.frame,{shape,fill,text}=node.paint;
 ctx.save();
 try {
  const stroke=node.paint.stroke;
  if(shape&&(fill||stroke?.kind==='solid')) {
   const adjust=node.paint.adjust;
   const geometry=cached(s.geometries,JSON.stringify([shape,width,height,adjust??null]),s.limit,()=>resolvePreset(shape,width,height,adjust));
   const style={issues:[]};
   if(fill)style.fill={kind:'solid',color:{...hexToRgb(fill),a:1}};
   if(stroke?.kind==='solid')style.line={width:stroke.widthEmu/EMU_PER_PX,fill:{kind:'solid',color:{...hexToRgb(stroke.color),a:1}}};
   paintGeometry(ctx,geometry,style,width,height);
  }
  if(text&&!omitText) {
   const key=node.paint.layoutKey;
   const layout=cached(s.layouts,key,s.limit,()=>{s.layoutBuilds++;return layoutCanonicalTextBody(ctx,text.body,width,height,text.theme,s.measures.measurer(ctx,canvasFont));});
   paintTextBody(text.body,ctx,0,0,width,height,canvasFont,text.theme,{layout});
  }
 }finally{ctx.restore();}
}
export function paintCanonicalScene(ctx,scene,environment) {
 state(environment);ctx.save();
 try {
  ctx.fillStyle=scene.background;ctx.fillRect(0,0,scene.width,scene.height);
  for(const node of scene.nodes){const f=node.frame;ctx.save();try{ctx.translate(f.x+f.width/2,f.y+f.height/2);ctx.rotate(f.rotation*Math.PI/180);ctx.translate(-f.width/2,-f.height/2);paintCanonicalNode(ctx,node,environment);}finally{ctx.restore();}}
 }finally{ctx.restore();}
}
