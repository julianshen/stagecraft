import React from 'react';
import Konva from 'konva/lib/Core.js';
import KonvaSurfaceShell from '../../packages/react/src/konva/KonvaSurfaceShell.jsx';
import { stageViewportLayout } from '../../packages/react/src/konva/stageViewportLayout.js';
import '../../packages/react/src/styles/ui.css';
import '../../packages/react/src/styles/presentation-scope.css';
import '../../packages/react/src/styles/presentation-slides.css';

const controlsStyle = document.createElement('style');
controlsStyle.textContent = '.stagecraft-bench-host .stagecraft-konva-controls { display:none !important; }';
document.head.appendChild(controlsStyle);

export function BenchKonvaSurface({ viewportSize: _viewportSize, scrollContainerRef: _scrollRef, ...props }) {
  return <KonvaSurfaceShell {...props} />;
}

export function createKonvaShellBenchMount({ width, height, scene, zoom }) {
  const host = document.createElement('div');
  host.className = 'stagecraft-bench-host';
  Object.assign(host.style, {
    position: 'fixed', top: '0', left: '0', width: `${width}px`, height: `${height}px`,
    margin: '0', padding: '0', overflow: 'hidden',
  });
  document.body.appendChild(host);
  const layout = stageViewportLayout(zoom, scene, { width, height });
  return {
    host,
    layout,
    get viewport() { return host.querySelector('.stagecraft-konva-scroll-viewport'); },
    get paper() { return host.querySelector('.stagecraft-konva-paper'); },
    get stage() { return Konva.stages.find(candidate => host.contains(candidate.content)); },
    remove() { host.remove(); },
  };
}
