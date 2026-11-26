import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { setActionToken } from '../services/api';

export function useActionGuard() {
  const { user } = useAuth();
  const [guardModal, setGuardModal] = useState({
    isOpen: false,
    actionType: 'edit', // 'edit' | 'delete'
    resourceName: '',
    resourceId: '',
    resourceTitle: '',
    onAuthorized: null
  });

  const runGuardedAction = ({ actionType = 'edit', resourceName = '', resourceId = '', resourceTitle = '', onAuthorized }) => {
    // Admin has full direct execution authority
    if (user?.role === 'admin') {
      if (onAuthorized) onAuthorized(null);
      return;
    }

    // Non-admin triggers the Manager Action Authorization Modal
    setGuardModal({
      isOpen: true,
      actionType,
      resourceName,
      resourceId,
      resourceTitle,
      onAuthorized: (token) => {
        if (token) setActionToken(token);
        if (onAuthorized) onAuthorized(token);
      }
    });
  };

  const closeGuardModal = () => {
    setGuardModal(prev => ({ ...prev, isOpen: false }));
  };

  return {
    guardModal,
    runGuardedAction,
    closeGuardModal,
    isAdmin: user?.role === 'admin'
  };
}
