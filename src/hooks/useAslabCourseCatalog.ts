import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';

import {
  getAslabCourseCatalog,
  getCallableErrorMessage,
  type AslabCourse,
} from '../services/aslabService';

type CourseCatalogState = {
  uid: string;
  data: AslabCourse[];
  error: string | null;
};

export function useAslabCourseCatalog(uid: string | null | undefined) {
  const [state, setState] = useState<CourseCatalogState | null>(null);

  useFocusEffect(useCallback(() => {
    if (!uid) return undefined;
    let active = true;
    void getAslabCourseCatalog().then((data) => {
      if (active) setState({ uid, data, error: null });
    }).catch((error: unknown) => {
      if (active) setState({
        uid,
        data: [],
        error: getCallableErrorMessage(error, 'Katalog mata kuliah'),
      });
    });
    return () => {
      active = false;
    };
  }, [uid]));

  const current = uid && state?.uid === uid ? state : null;
  return {
    data: current?.data ?? [],
    error: current?.error ?? null,
    loading: Boolean(uid) && !current,
  };
}
