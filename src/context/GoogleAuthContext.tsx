import { createContext, useContext, useState, useCallback, useRef, useEffect, type ReactNode } from 'react';
import { useGoogleLogin, googleLogout } from '@react-oauth/google';

interface UserInfo {
  name: string;
  email: string;
  picture: string;
}

interface GoogleAuthContextType {
  accessToken: string | null;
  accessTokenRef: React.RefObject<string | null>;
  user: UserInfo | null;
  login: () => void;
  logout: () => void;
  isLoading: boolean;
  tokenExpiry: number | null;
}

const GoogleAuthContext = createContext<GoogleAuthContextType | null>(null);

export const useGoogleAuth = () => {
  const ctx = useContext(GoogleAuthContext);
  if (!ctx) throw new Error('useGoogleAuth must be inside GoogleAuthProvider');
  return ctx;
};

export function GoogleAuthProvider({ children }: { children: ReactNode }) {
  const [tokenExpiry, setTokenExpiry] = useState<number | null>(() => {
    const expiry = localStorage.getItem('google_token_expiry');
    return expiry ? Number(expiry) : null;
  });

  const [accessToken, setAccessToken] = useState<string | null>(() => {
    const token = localStorage.getItem('google_access_token');
    const expiry = localStorage.getItem('google_token_expiry');
    if (token && expiry && Date.now() < Number(expiry)) {
      return token;
    }
    // Clean up if expired
    localStorage.removeItem('google_access_token');
    localStorage.removeItem('google_token_expiry');
    localStorage.removeItem('google_user');
    return null;
  });

  // Ref that always points to the latest access token — used by hooks to avoid stale closures
  const accessTokenRef = useRef<string | null>(accessToken);
  accessTokenRef.current = accessToken;

  const [user, setUser] = useState<UserInfo | null>(() => {
    const cachedUser = localStorage.getItem('google_user');
    const expiry = localStorage.getItem('google_token_expiry');
    if (cachedUser && expiry && Date.now() < Number(expiry)) {
      try {
        return JSON.parse(cachedUser);
      } catch {
        return null;
      }
    }
    return null;
  });
  const [isLoading, setIsLoading] = useState(false);

  const logout = useCallback(() => {
    googleLogout();
    setAccessToken(null);
    setUser(null);
    setTokenExpiry(null);
    localStorage.removeItem('google_access_token');
    localStorage.removeItem('google_token_expiry');
    localStorage.removeItem('google_user');
  }, []);

  const loginFn = useGoogleLogin({
    flow: 'implicit',
    scope: 'https://www.googleapis.com/auth/drive.file',
    onSuccess: async (res) => {
      const expiryTime = Date.now() + (res.expires_in ?? 3600) * 1000;
      setAccessToken(res.access_token);
      setTokenExpiry(expiryTime);
      localStorage.setItem('google_access_token', res.access_token);
      localStorage.setItem('google_token_expiry', String(expiryTime));

      try {
        const r = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
          headers: { Authorization: `Bearer ${res.access_token}` },
        });
        const info = await r.json();
        const userInfo = { name: info.name, email: info.email, picture: info.picture };
        setUser(userInfo);
        localStorage.setItem('google_user', JSON.stringify(userInfo));
      } catch {
        // user info optional
      }
      setIsLoading(false);
    },
    onError: () => setIsLoading(false),
  });

  const login = useCallback(() => {
    setIsLoading(true);
    loginFn();
  }, [loginFn]);

  // Keep the latest login fn + email available to the refresh timer without re-arming it every render.
  const loginFnRef = useRef(loginFn);
  loginFnRef.current = loginFn;
  const emailRef = useRef<string | undefined>(user?.email);
  emailRef.current = user?.email;

  // Silently renew the Drive token ~5 min before it expires — no popup, no interruption.
  // prompt:'' means Google returns a fresh 1-hour token with no UI while the session is still valid,
  // so a recording can run far past the old 1-hour hard stop. onSuccess resets tokenExpiry → this re-arms.
  useEffect(() => {
    if (!tokenExpiry) return;
    const msUntilRefresh = tokenExpiry - Date.now() - 5 * 60 * 1000;
    const timer = setTimeout(() => {
      loginFnRef.current({ prompt: '', hint: emailRef.current });
    }, Math.max(0, msUntilRefresh));
    return () => clearTimeout(timer);
  }, [tokenExpiry]);

  return (
    <GoogleAuthContext.Provider value={{ accessToken, accessTokenRef, user, login, logout, isLoading, tokenExpiry }}>
      {children}
    </GoogleAuthContext.Provider>
  );
}
