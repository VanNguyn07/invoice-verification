import { createContext, useContext, useEffect, useState } from 'react';
import { authService } from '../services/auth.service';
const Context = createContext(null);
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null),
    [loading, setLoading] = useState(true),
    [setup, setSetup] = useState(false),
    [error, setError] = useState('');
  async function initialize() {
    setLoading(true);
    setError('');
    try {
      const status = await authService.status();
      setSetup(status.setupRequired);
      if (!status.setupRequired) {
        try {
          setUser((await authService.me()).user);
        } catch (e) {
          if (e.status !== 401) throw e;
        }
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void initialize();
    const expired = () => setUser(null);
    window.addEventListener('smartbill:unauthorized', expired);
    return () => window.removeEventListener('smartbill:unauthorized', expired);
  }, []);
  async function login(body, mode = setup ? 'setup' : 'login') {
    setError('');
    const result = await authService.login(body, mode);
    setUser(result.user);
    setSetup(false);
  }
  async function logout() {
    await authService.logout();
    setUser(null);
  }
  return (
    <Context.Provider value={{ user, loading, setup, error, login, logout, reload: initialize }}>
      {children}
    </Context.Provider>
  );
}
export const useAuth = () => useContext(Context);
