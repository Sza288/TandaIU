import { collection, onSnapshot } from 'firebase/firestore';
import { useEffect, useState } from 'react';

import { db } from '../lib/firebase';
import { getCallableErrorMessage, type AslabCourse } from '../services/aslabService';

type CourseCatalogState = {
  uid: string;
  data: AslabCourse[];
  error: string | null;
};

export function useAslabCourseCatalog(uid: string | null | undefined) {
  const [state, setState] = useState<CourseCatalogState | null>(null);

  useEffect(() => {
    if (!uid) return undefined;

    const unsubscribe = onSnapshot(
      collection(db, 'courseCatalog'),
      (snapshot) => {
        const data: AslabCourse[] = snapshot.docs
          .map((item) => {
            const raw = item.data();
            const semester = typeof raw.semester === 'number' ? raw.semester : 1;
            const semesterParity: 'ganjil' | 'genap' =
              raw.semesterParity === 'genap' || raw.semesterParity === 'ganjil'
                ? raw.semesterParity
                : semester % 2 === 1
                  ? 'ganjil'
                  : 'genap';
            return {
              id: typeof raw.courseId === 'string' && raw.courseId.trim()
                ? raw.courseId.trim()
                : item.id,
              name: typeof raw.name === 'string' && raw.name.trim()
                ? raw.name.trim()
                : item.id,
              semester,
              semesterParity,
            };
          })
          .sort((a, b) => a.semester - b.semester || a.name.localeCompare(b.name, 'id'));
        setState({ uid, data, error: null });
      },
      (error) => {
        setState({
          uid,
          data: [],
          error: getCallableErrorMessage(error, 'Katalog mata kuliah'),
        });
      },
    );

    return unsubscribe;
  }, [uid]);

  const current = uid && state?.uid === uid ? state : null;
  return {
    data: current?.data ?? [],
    error: current?.error ?? null,
    loading: Boolean(uid) && !current,
  };
}
