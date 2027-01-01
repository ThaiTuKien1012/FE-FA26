import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { SessionBoundary } from './features/auth/components/SessionBoundary';
import { prepareDocument } from './i18n/LanguageProvider';
import './index.css';

prepareDocument();
createRoot(document.getElementById('root')!).render(<SessionBoundary><App /></SessionBoundary>);
