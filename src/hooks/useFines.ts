import { useCallback, useEffect, useState } from 'react';
import { useAuthSession } from '../features/auth/AuthSessionContext';
import type { Fine, Payment } from '../features/payment/payment.types';
import {
  loadCachedFines,
  loadCachedPayments,
  subscribeToFines,
  subscribeToPayments,
} from '../services/paymentService';

type ListState<T> = {
  uid: string | null;
  data: T[];
  loading: boolean;
  error: string | null;
  fromCache: boolean;
};

type PublicListState<T> = Omit<ListState<T>, 'uid'> & {
  retry: () => void;
};

export type UseFinesResult = PublicListState<Fine>;
export type UsePaymentsResult = PublicListState<Payment>;

function usePraktikanAuth(): { uid: string | null; authLoading: boolean } {
  const authSession = useAuthSession();
  const authLoading = !authSession || authSession.status === 'loading';
  const uid = authSession?.status === 'authenticated' && authSession.profile.role === 'praktikan'
    ? authSession.profile.uid
    : null;
  return { uid, authLoading };
}

function useCachedList<T>(
  uid: string | null,
  authLoading: boolean,
  load: (uid: string) => Promise<T[]>,
  subscribe: (
    uid: string,
    onData: (items: T[]) => void,
    onError: (message: string) => void,
  ) => () => void,
): PublicListState<T> {
  const [state, setState] = useState<ListState<T>>({
    uid,
    data: [],
    loading: Boolean(uid),
    error: null,
    fromCache: false,
  });
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!uid) return undefined;

    let active = true;

    void load(uid).then((cached) => {
      if (!active || cached.length === 0) return;
      setState((previous) => (
        previous.uid === uid && previous.data.length > 0
          ? previous
          : { uid, data: cached, loading: false, error: null, fromCache: true }
      ));
    });

    const unsubscribe = subscribe(
      uid,
      (items) => {
        if (!active) return;
        setState({ uid, data: items, loading: false, error: null, fromCache: false });
      },
      (message) => {
        if (!active) return;
        setState((previous) => (
          previous.uid === uid
            ? { ...previous, loading: false, error: message }
            : { uid, data: [], loading: false, error: message, fromCache: false }
        ));
      },
    );

    return () => {
      active = false;
      unsubscribe();
    };
  }, [load, reloadKey, subscribe, uid]);

  const retry = useCallback(() => {
    setState((previous) => (
      previous.uid === uid
        ? { ...previous, loading: previous.data.length === 0, error: null }
        : { uid, data: [], loading: Boolean(uid), error: null, fromCache: false }
    ));
    setReloadKey((value) => value + 1);
  }, [uid]);

  if (!uid) {
    return { data: [], loading: authLoading, error: null, fromCache: false, retry };
  }
  if (state.uid !== uid) {
    return { data: [], loading: true, error: null, fromCache: false, retry };
  }
  return { ...state, retry };
}

export function useFines(): UseFinesResult {
  const { uid, authLoading } = usePraktikanAuth();
  return useCachedList<Fine>(uid, authLoading, loadCachedFines, subscribeToFines);
}

export function usePayments(): UsePaymentsResult {
  const { uid, authLoading } = usePraktikanAuth();
  return useCachedList<Payment>(uid, authLoading, loadCachedPayments, subscribeToPayments);
}

export function useFine(fineId: string | null): Fine | undefined {
  const fines = useFines();
  if (!fineId) return undefined;
  return fines.data.find((fine) => fine.id === fineId);
}

export function usePayment(paymentId: string | null): Payment | undefined {
  const payments = usePayments();
  if (!paymentId) return undefined;
  return payments.data.find((payment) => payment.id === paymentId);
}
