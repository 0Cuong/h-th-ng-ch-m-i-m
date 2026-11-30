import { useContext } from 'react';
import { AppContext, type AppContextValue } from './app-context-value';

export function useApp(): AppContextValue {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp phải được gọi bên trong AppProvider');
  }
  return context;
}
