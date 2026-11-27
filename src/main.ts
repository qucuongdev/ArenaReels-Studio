import './styles/studio.css';
import { mountStudioApp } from './studio/studioApp.ts';

const root = document.getElementById('app');
if (!root) {
  throw new Error('Root element #app not found');
}

mountStudioApp(root);
