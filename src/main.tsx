import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { GoogleOAuthProvider } from '@react-oauth/google';
import { GoogleAuthProvider } from './context/GoogleAuthContext';
import { ToastProvider } from './components/Toast';
import App from './App';
import './index.css';

// Replace with your OAuth 2.0 Client ID from Google Cloud Console
const GOOGLE_CLIENT_ID =
  localStorage.getItem('screendrop_client_id') || import.meta.env.VITE_GOOGLE_CLIENT_ID || '';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
      <GoogleAuthProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </GoogleAuthProvider>
    </GoogleOAuthProvider>
  </StrictMode>
);
