import React, { createContext, useContext, useState, useCallback } from 'react';
import type { Toast } from '../types';

interface ToastContextType {
  toasts: Toast[];
  addToast: (type: Toast['type'], message: string) => void;
  removeToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextType | null>(null);

interface ToastProviderProps {
  children: React.ReactNode;
}

export function ToastProvider({ children }: ToastProviderProps) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const addToast = useCallback((type: Toast['type'], message: string) => {
    const id = Math.random().toString(36).slice(2);
    const toast: Toast = { id, type, message };
    setToasts((prev) => [...prev, toast]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const value = { toasts, addToast, removeToast };

  return (
    React.createElement(ToastContext.Provider, { value },
      React.createElement(React.Fragment, null,
        children,
        React.createElement('div', { className: 'toast-container', role: 'region', 'aria-live': 'polite' },
          toasts.map((toast) =>
            React.createElement('div', { key: toast.id, className: `toast toast-${toast.type}`, role: 'alert' },
              toast.message
            )
          )
        )
      )
    )
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used within ToastProvider');
  return context;
}
