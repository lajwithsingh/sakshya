import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';

import en from '../i18n/en.json';
import { App } from './App.tsx';
import { WorkspaceRoot } from './screens/WorkspaceRoot.tsx';
import './styles.css';
import './workspace.css';
import './clinic.css';

document.title = en.appName;
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    void updateSW(true);
  },
});

const root = document.getElementById('root');
if (root === null) throw new Error('Application root is missing');

createRoot(root).render(
  <StrictMode>
    {location.pathname.startsWith('/family/')?<App/>:<WorkspaceRoot/>}
  </StrictMode>,
);
