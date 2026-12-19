import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import { installTabServer } from './lib/tabServer.js';
import SourceWorkspace from './components/views/SourceWorkspace.jsx';
import '@stagecraft/react/styles.css';
import './host.css';

// A static build has no dev middleware: its /api is answered in the tab.
const tabOnly = installTabServer(window, import.meta.env);

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {new URLSearchParams(window.location.search).get('mode') === 'source' ? <SourceWorkspace /> : <App tabOnly={tabOnly} />}
  </React.StrictMode>
);
