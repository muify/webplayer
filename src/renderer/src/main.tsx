import { createRoot } from 'react-dom/client';
import { installWebMuifyApi } from '../../web/install';
import App from './App';
import './styles/index.css';

installWebMuifyApi();

const container = document.getElementById('root');
if (!container) throw new Error('Root container missing');

createRoot(container).render(<App />);
