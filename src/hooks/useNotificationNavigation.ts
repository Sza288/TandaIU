import {
  addNotificationResponseReceivedListener,
  clearLastNotificationResponse,
  getLastNotificationResponse,
  type NotificationResponse,
} from 'expo-notifications';
import { router, type Href } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { useAuthSession } from '../features/auth/AuthSessionContext';
import { configureNotificationHandler } from '../features/notification/notificationForegroundHandler';
import { resolveNotificationNavigation } from '../features/notification/notificationRoute';

export function useNotificationNavigation(): void {
  const session = useAuthSession();
  const status = session?.status ?? 'loading';
  const role = session?.status === 'authenticated' ? session.profile.role : null;

  const statusRef = useRef(status);
  const roleRef = useRef(role);
  const previousStatusRef = useRef(status);
  const pendingResponse = useRef<NotificationResponse | null>(null);
  const handledIds = useRef<Set<string>>(new Set());

  useEffect(() => {
    statusRef.current = status;
    roleRef.current = role;
  }, [role, status]);

  const processResponse = useCallback((response: NotificationResponse) => {
    const identifier = response.notification.request.identifier;
    if (handledIds.current.has(identifier)) return;

    const decision = resolveNotificationNavigation({
      data: response.notification.request.content.data,
      role: roleRef.current,
      isAuthenticated: statusRef.current === 'authenticated',
    });

    if (decision.kind === 'defer') {
      pendingResponse.current = response;
      return;
    }

    pendingResponse.current = null;
    if (decision.kind !== 'navigate') {
      handledIds.current.add(identifier);
      return;
    }

    try {
      router.push(decision.href as Href);
      handledIds.current.add(identifier);
      clearLastNotificationResponse();
    } catch {
      // Biarkan tidak ditandai handled agar dapat dicoba ulang bila navigator belum siap.
    }
  }, []);

  // Pasang listener satu kali saat mount agar tidak subscribe ulang tiap role/status berubah.
  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;

    configureNotificationHandler();

    const subscription = addNotificationResponseReceivedListener((response) => {
      processResponse(response);
    });

    const lastResponse = getLastNotificationResponse();
    if (lastResponse) {
      processResponse(lastResponse);
    }

    return () => subscription.remove();
  }, [processResponse]);

  // Jalankan tap yang tertunda segera setelah login selesai; bersihkan hanya saat logout eksplisit.
  useEffect(() => {
    if (Platform.OS !== 'android') return;

    const prevStatus = previousStatusRef.current;
    previousStatusRef.current = status;

    if (status === 'authenticated') {
      const deferred = pendingResponse.current;
      if (deferred) {
        processResponse(deferred);
      }
    } else if (prevStatus === 'authenticated' && status === 'unauthenticated') {
      pendingResponse.current = null;
    } else if (status === 'error') {
      pendingResponse.current = null;
    }
  }, [processResponse, role, status]);
}
